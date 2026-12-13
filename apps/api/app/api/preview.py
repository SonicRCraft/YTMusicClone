from __future__ import annotations

import asyncio
import time
from collections import OrderedDict
from typing import Literal

import httpx
import yt_dlp
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/api", tags=["preview"])

StreamQuality = Literal["eco", "normal", "high"]

_QUALITY_FORMAT_MAP: dict[StreamQuality, str] = {
    "eco": "bestaudio[abr<=70][ext=m4a]/bestaudio[abr<=70]/bestaudio[abr<=96]/worstaudio/bestaudio/best",
    "normal": "bestaudio[abr<=135][ext=m4a]/bestaudio[ext=m4a]/bestaudio/best",
    "high": "bestaudio[ext=m4a]/bestaudio/best",
}

_STREAM_CACHE_TTL_SEC = 15 * 60
_STREAM_CACHE_MAX_ITEMS = 500
_STREAM_CACHE: OrderedDict[tuple[str, StreamQuality], tuple[float, str, str]] = OrderedDict()
_INFLIGHT_LOCKS: dict[tuple[str, StreamQuality], asyncio.Lock] = {}


def _extract_stream_sync(video_id: str, quality: StreamQuality) -> tuple[str, str]:
    url = f"https://music.youtube.com/watch?v={video_id}"
    fmt = _QUALITY_FORMAT_MAP.get(quality, _QUALITY_FORMAT_MAP["eco"])
    opts: dict[str, object] = {
        "format": fmt,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    stream_url = info.get("url")
    if not stream_url:
        raise RuntimeError("Audio stream URL tidak ditemukan.")

    ext = (info.get("ext") or "m4a").lower()
    mime = "audio/mp4" if ext in {"m4a", "mp4"} else "audio/webm" if ext == "webm" else "audio/mpeg"
    return str(stream_url), mime


async def _resolve_audio_stream(
    video_id: str,
    quality: StreamQuality = "eco",
    *,
    force_refresh: bool = False,
) -> tuple[str, str]:
    key = (video_id, quality)
    now = time.monotonic()

    if not force_refresh:
        cached = _STREAM_CACHE.get(key)
        if cached is not None:
            expires_at, stream_url, mime = cached
            if expires_at > now:
                _STREAM_CACHE.move_to_end(key)
                return stream_url, mime
            _STREAM_CACHE.pop(key, None)

    lock = _INFLIGHT_LOCKS.setdefault(key, asyncio.Lock())
    async with lock:
        now = time.monotonic()
        if not force_refresh:
            cached = _STREAM_CACHE.get(key)
            if cached is not None:
                expires_at, stream_url, mime = cached
                if expires_at > now:
                    _STREAM_CACHE.move_to_end(key)
                    return stream_url, mime

        stream_url, mime = await asyncio.to_thread(_extract_stream_sync, video_id, quality)
        _STREAM_CACHE[key] = (time.monotonic() + _STREAM_CACHE_TTL_SEC, stream_url, mime)
        _STREAM_CACHE.move_to_end(key)
        while len(_STREAM_CACHE) > _STREAM_CACHE_MAX_ITEMS:
            _STREAM_CACHE.popitem(last=False)
        return stream_url, mime


@router.post("/preview/{video_id}/prefetch")
async def prefetch_audio_preview(
    video_id: str,
    quality: StreamQuality = Query(default="eco"),
) -> dict[str, bool]:
    try:
        await _resolve_audio_stream(video_id, quality=quality)
        return {"ok": True, "cached": True}
    except Exception:
        return {"ok": False, "cached": False}


@router.get("/preview/{video_id}")
async def stream_audio_preview(
    video_id: str,
    request: Request,
    quality: StreamQuality = Query(default="eco"),
) -> StreamingResponse:
    try:
        stream_url, mime = await _resolve_audio_stream(video_id, quality=quality)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat preview audio: {exc}") from exc

    forward_headers: dict[str, str] = {}
    range_header = request.headers.get("range")
    if range_header:
        forward_headers["Range"] = range_header

    client = httpx.AsyncClient(timeout=20.0, follow_redirects=True)
    req = client.build_request("GET", stream_url, headers=forward_headers)
    upstream = await client.send(req, stream=True)

    # Evict stale GoogleVideo URL once if upstream rejects with 403/410
    if upstream.status_code in {403, 410}:
        await upstream.aclose()
        _STREAM_CACHE.pop((video_id, quality), None)
        try:
            stream_url, mime = await _resolve_audio_stream(video_id, quality=quality, force_refresh=True)
            req = client.build_request("GET", stream_url, headers=forward_headers)
            upstream = await client.send(req, stream=True)
        except Exception:
            await client.aclose()
            raise HTTPException(status_code=502, detail="Stream preview tidak dapat diakses.")

    if upstream.status_code >= 400:
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=502, detail="Stream preview tidak dapat diakses.")

    resp_headers = {"Accept-Ranges": "bytes"}
    for h in ("content-length", "content-range"):
        if h in upstream.headers:
            resp_headers[h] = upstream.headers[h]

    async def body_iterator():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        body_iterator(),
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", mime),
        headers=resp_headers,
    )
