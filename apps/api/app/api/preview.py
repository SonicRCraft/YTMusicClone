from __future__ import annotations

import httpx
import yt_dlp
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.services.auth_service import get_cookies_file_path

router = APIRouter(prefix="/api", tags=["preview"])


def _resolve_audio_stream(video_id: str) -> tuple[str, str]:
    url = f"https://music.youtube.com/watch?v={video_id}"
    opts: dict[str, object] = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
    }
    cookies = get_cookies_file_path()
    if cookies and cookies.exists():
        opts["cookiefile"] = str(cookies)

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    stream_url = info.get("url")
    if not stream_url:
        raise RuntimeError("Audio stream URL tidak ditemukan.")

    ext = (info.get("ext") or "m4a").lower()
    mime = "audio/mp4" if ext in {"m4a", "mp4"} else "audio/webm" if ext == "webm" else "audio/mpeg"
    return stream_url, mime


@router.get("/preview/{video_id}")
async def stream_audio_preview(video_id: str, request: Request) -> StreamingResponse:
    try:
        stream_url, mime = _resolve_audio_stream(video_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat preview audio: {exc}") from exc

    forward_headers: dict[str, str] = {}
    range_header = request.headers.get("range")
    if range_header:
        forward_headers["Range"] = range_header

    client = httpx.AsyncClient(timeout=20.0, follow_redirects=True)
    req = client.build_request("GET", stream_url, headers=forward_headers)
    upstream = await client.send(req, stream=True)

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
