from __future__ import annotations

import re
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Iterator

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse

from app.core.database import get_completed_video_ids, get_download, list_downloads
from app.models.schemas import (
    BatchDownloadRequest,
    BatchEnqueueResponse,
    DownloadJob,
    DownloadRequest,
    ZipExportRequest,
)
from app.services import auth_service, minio_service
from app.services.download_manager import download_manager
from app.services.tagger import sanitize_filename_part

router = APIRouter(prefix="/api", tags=["downloads"])

AUDIO_MIME_TYPES = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".opus": "audio/ogg",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
}

RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


def _iter_minio_chunks(resp, chunk_size: int = 65536) -> Iterator[bytes]:
    try:
        for chunk in resp.stream(chunk_size):
            yield chunk
    finally:
        try:
            resp.close()
        finally:
            resp.release_conn()


def _parse_range_header(range_header: str, total_size: int) -> tuple[int, int] | None:
    match = RANGE_RE.match(range_header.strip())
    if not match or total_size <= 0:
        return None
    start_s, end_s = match.groups()
    if not start_s and not end_s:
        return None
    if not start_s:
        suffix = int(end_s)
        start = max(0, total_size - suffix)
        end = total_size - 1
    else:
        start = int(start_s)
        end = int(end_s) if end_s else total_size - 1
    if start >= total_size or start > end:
        return None
    end = min(end, total_size - 1)
    return start, end


@router.post("/downloads", response_model=DownloadJob)
def enqueue_single_download(
    payload: DownloadRequest,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> DownloadJob:
    return download_manager.enqueue(payload, user_id=user["id"])


@router.post("/downloads/batch", response_model=BatchEnqueueResponse)
def enqueue_batch_download(
    payload: BatchDownloadRequest,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> BatchEnqueueResponse:
    return download_manager.enqueue_batch(payload, user_id=user["id"])


@router.get("/downloads/queue", response_model=list[DownloadJob])
def get_download_queue(
    status: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> list[DownloadJob]:
    return [DownloadJob(**row) for row in list_downloads(user_id=user["id"], status=status, limit=limit)]


@router.get("/downloads/downloaded-ids", response_model=list[str])
def get_downloaded_video_ids(
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> list[str]:
    return sorted(get_completed_video_ids(user_id=user["id"]))


@router.get("/events/downloads")
async def stream_download_events(
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> StreamingResponse:
    return StreamingResponse(
        download_manager.subscribe(user_id=user["id"]),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/downloads/{job_id}/retry", response_model=DownloadJob)
def retry_download(
    job_id: str,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> DownloadJob:
    job = download_manager.retry(job_id, user_id=user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Item antrean tidak ditemukan.")
    return job


@router.delete("/downloads/{job_id}")
def remove_or_cancel_download(
    job_id: str,
    delete_file: bool = Query(default=False),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    job = get_download(job_id, user_id=user["id"])
    if delete_file and job and minio_service.is_minio_path(job.get("file_path")):
        try:
            minio_service.delete_object(job["file_path"])
        except Exception:
            pass
    ok = download_manager.cancel_or_delete(job_id, user_id=user["id"])
    if not ok:
        raise HTTPException(status_code=404, detail="Item antrean tidak ditemukan.")
    return {"ok": True}


@router.post("/downloads/clear-completed")
def clear_completed_downloads(
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, int]:
    cleared = download_manager.clear_completed(user_id=user["id"])
    return {"cleared": cleared}


@router.get("/downloads/{job_id}/file")
def download_audio_file(
    job_id: str,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
):
    job = get_download(job_id, user_id=user["id"])
    if not job or job["status"] != "completed" or not job.get("file_path"):
        raise HTTPException(status_code=404, detail="File audio belum tersedia.")

    raw_path = str(job["file_path"])
    if minio_service.is_minio_path(raw_path):
        try:
            total_size, _ = minio_service.stat_object(raw_path)
            resp = minio_service.get_object_stream(raw_path)
        except Exception as exc:
            raise HTTPException(status_code=404, detail=f"Objek MinIO tidak ditemukan: {exc}") from exc

        _, key = minio_service.parse_minio_path(raw_path)
        filename = Path(key).name
        return StreamingResponse(
            _iter_minio_chunks(resp),
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Content-Length": str(total_size),
            },
        )

    file_path = Path(raw_path)
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File tidak ditemukan di disk.")

    return FileResponse(
        path=str(file_path),
        filename=file_path.name,
        media_type="application/octet-stream",
    )


@router.get("/downloads/{job_id}/stream")
def stream_downloaded_audio(
    job_id: str,
    request: Request,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
):
    """Stream completed audio file (MinIO or local) with HTTP Range support for mobile/iOS background playback."""
    job = get_download(job_id, user_id=user["id"])
    if not job or job["status"] != "completed" or not job.get("file_path"):
        raise HTTPException(status_code=404, detail="File audio belum tersedia.")

    raw_path = str(job["file_path"])
    if minio_service.is_minio_path(raw_path):
        try:
            total_size, obj_mime = minio_service.stat_object(raw_path)
        except Exception as exc:
            raise HTTPException(status_code=404, detail=f"Objek MinIO tidak ditemukan: {exc}") from exc

        _, key = minio_service.parse_minio_path(raw_path)
        mime = AUDIO_MIME_TYPES.get(Path(key).suffix.lower(), obj_mime or "audio/mpeg")
        range_header = request.headers.get("range")

        if range_header:
            parsed = _parse_range_header(range_header, total_size)
            if parsed is None:
                raise HTTPException(
                    status_code=416,
                    detail="Requested range not satisfiable",
                    headers={"Content-Range": f"bytes */{total_size}"},
                )
            start, end = parsed
            length = end - start + 1
            resp = minio_service.get_object_stream(raw_path, offset=start, length=length)
            return StreamingResponse(
                _iter_minio_chunks(resp),
                status_code=206,
                media_type=mime,
                headers={
                    "Accept-Ranges": "bytes",
                    "Content-Range": f"bytes {start}-{end}/{total_size}",
                    "Content-Length": str(length),
                },
            )

        resp = minio_service.get_object_stream(raw_path)
        return StreamingResponse(
            _iter_minio_chunks(resp),
            status_code=200,
            media_type=mime,
            headers={
                "Accept-Ranges": "bytes",
                "Content-Length": str(total_size),
            },
        )

    file_path = Path(raw_path)
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File tidak ditemukan di disk.")

    mime = AUDIO_MIME_TYPES.get(file_path.suffix.lower(), "audio/mpeg")
    return FileResponse(
        path=str(file_path),
        media_type=mime,
        headers={"Accept-Ranges": "bytes"},
    )


@router.post("/downloads/zip")
def export_downloads_zip(
    payload: ZipExportRequest,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> StreamingResponse:
    items: list[tuple[str, str]] = []
    seen_names: set[str] = set()

    for job_id in payload.download_ids:
        job = get_download(job_id, user_id=user["id"])
        if not job or job["status"] != "completed" or not job.get("file_path"):
            continue
        raw_path = str(job["file_path"])
        if minio_service.is_minio_path(raw_path):
            _, key = minio_service.parse_minio_path(raw_path)
            base_path = Path(key)
        else:
            fp = Path(raw_path)
            if not fp.exists():
                continue
            base_path = fp

        arcname = base_path.name
        if arcname in seen_names:
            arcname = f"{base_path.stem} ({job_id[:6]}){base_path.suffix}"
        seen_names.add(arcname)
        items.append((raw_path, arcname))

    if not items:
        raise HTTPException(status_code=404, detail="Tidak ada file audio valid untuk dikemas menjadi ZIP.")

    tmp_spool = tempfile.SpooledTemporaryFile(max_size=10 * 1024 * 1024)
    with zipfile.ZipFile(tmp_spool, mode="w", compression=zipfile.ZIP_STORED) as zf:
        for raw_path, arcname in items:
            if minio_service.is_minio_path(raw_path):
                resp = minio_service.get_object_stream(raw_path)
                try:
                    data = resp.read()
                finally:
                    resp.close()
                    resp.release_conn()
                zf.writestr(arcname, data)
            else:
                zf.write(raw_path, arcname=arcname)
    tmp_spool.seek(0)

    def iter_zip():
        try:
            while True:
                chunk = tmp_spool.read(65536)
                if not chunk:
                    break
                yield chunk
        finally:
            tmp_spool.close()

    safe_zip = sanitize_filename_part(payload.archive_name.replace(".zip", ""), "ytmusic-downloads") + ".zip"
    return StreamingResponse(
        iter_zip(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{safe_zip}"'},
    )
