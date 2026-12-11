from __future__ import annotations

import asyncio
import json
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, AsyncGenerator

import yt_dlp

from app.core.config import TEMP_DOWNLOAD_DIR, ensure_directories, ensure_ffmpeg
from app.core.database import (
    clear_completed as db_clear_completed,
    create_download as db_create_download,
    delete_download as db_delete_download,
    get_completed_video_ids,
    get_download as db_get_download,
    get_settings,
    list_downloads as db_list_downloads,
    update_download as db_update_download,
    utc_now_iso,
)
from app.models.schemas import BatchDownloadRequest, BatchEnqueueResponse, DownloadJob, DownloadRequest
from app.services import minio_service
from app.services.tagger import fetch_cover_art, tag_audio_file
from app.services.ytmusic_service import get_track_lyrics

AUDIO_CONTENT_TYPES = {
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "opus": "audio/ogg",
    "flac": "audio/flac",
}


class DownloadCancelledError(Exception):
    """Raised inside yt-dlp hook when user cancels a queued/active job."""


def build_ytdlp_audio_options(
    *,
    output_template: str,
    output_format: str,
    bitrate: str,
    ffmpeg_path: str | None,
    cookies_file: Path | None,
    progress_hook: Any = None,
    postprocessor_hook: Any = None,
) -> dict[str, Any]:
    """Build strictly audio-only yt-dlp options (no video streams ever downloaded)."""
    fmt = output_format.lower()
    if fmt not in {"mp3", "m4a", "opus", "flac"}:
        fmt = "mp3"

    preferred_quality = "0"
    if fmt == "mp3":
        preferred_quality = bitrate if bitrate in {"128", "192", "320"} else "320"
    elif fmt == "m4a":
        preferred_quality = bitrate if bitrate in {"128", "192", "256"} else "0"

    opts: dict[str, Any] = {
        "format": "bestaudio/best",
        "noplaylist": True,
        "outtmpl": output_template,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": fmt,
                "preferredquality": preferred_quality,
            }
        ],
    }
    if ffmpeg_path:
        opts["ffmpeg_location"] = ffmpeg_path
    if cookies_file and cookies_file.exists():
        opts["cookiefile"] = str(cookies_file)
    if progress_hook is not None:
        opts["progress_hooks"] = [progress_hook]
    if postprocessor_hook is not None:
        opts["postprocessor_hooks"] = [postprocessor_hook]
    return opts


def _format_speed(speed_bps: float | None) -> str | None:
    if not speed_bps or speed_bps <= 0:
        return None
    if speed_bps >= 1024 * 1024:
        return f"{speed_bps / (1024 * 1024):.1f} MB/s"
    return f"{speed_bps / 1024:.0f} KB/s"


def _format_eta(eta_sec: float | int | None) -> str | None:
    if eta_sec is None:
        return None
    sec = max(0, int(eta_sec))
    mins, rem = divmod(sec, 60)
    return f"{mins}:{rem:02d}"


class DownloadManager:
    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._queue: asyncio.Queue[str] | None = None
        self._worker_tasks: list[asyncio.Task[Any]] = []
        self._executor: ThreadPoolExecutor | None = None
        self._cancelled_ids: set[str] = set()
        self._active_ids: set[str] = set()
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = {}
        self._running = False

    async def start(self) -> None:
        ensure_directories()
        self._loop = asyncio.get_running_loop()
        self._queue = asyncio.Queue()
        self._executor = ThreadPoolExecutor(max_workers=3, thread_name_prefix="ytm-dl")
        self._running = True

        # Re-enqueue any pending queued jobs from SQLite
        existing_queued = [j for j in db_list_downloads(status="queued", limit=500)]
        for job in reversed(existing_queued):
            await self._queue.put(job["id"])

        for idx in range(3):
            task = asyncio.create_task(self._worker_loop(idx), name=f"download-worker-{idx}")
            self._worker_tasks.append(task)

    async def stop(self) -> None:
        self._running = False
        for task in self._worker_tasks:
            task.cancel()
        for task in self._worker_tasks:
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._worker_tasks.clear()
        if self._executor is not None:
            self._executor.shutdown(wait=False, cancel_futures=True)
            self._executor = None
        self._queue = None

    def _emit_sync(self, user_id: str, event_type: str, payload: Any) -> None:
        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._broadcast_nowait, user_id, event_type, payload)

    def _broadcast_nowait(self, user_id: str, event_type: str, payload: Any) -> None:
        subs = self._subscribers.get(user_id)
        if not subs:
            return
        message = json.dumps({"type": event_type, "data": payload})
        dead: list[asyncio.Queue[str]] = []
        for sub in subs:
            try:
                sub.put_nowait(message)
            except asyncio.QueueFull:
                dead.append(sub)
        for sub in dead:
            subs.discard(sub)

    async def subscribe(self, user_id: str) -> AsyncGenerator[str, None]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=200)
        subs = self._subscribers.setdefault(user_id, set())
        subs.add(q)
        try:
            snapshot = [DownloadJob(**j).model_dump() for j in db_list_downloads(user_id=user_id, limit=200)]
            yield f"data: {json.dumps({'type': 'snapshot', 'data': snapshot})}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            subs.discard(q)
            if not subs:
                self._subscribers.pop(user_id, None)

    def enqueue(self, req: DownloadRequest, *, user_id: str) -> DownloadJob:
        settings = get_settings(user_id=user_id)
        fmt = (req.output_format or settings["output_format"]).lower()
        bitrate = req.bitrate or settings["bitrate"]

        job_dict = db_create_download(
            user_id=user_id,
            video_id=req.video_id,
            title=req.title,
            artist=req.artist,
            album=req.album,
            album_artist=req.album_artist,
            track_number=req.track_number,
            release_year=req.release_year,
            duration=req.duration,
            thumbnail_url=req.thumbnail_url,
            output_format=fmt,
            bitrate=bitrate,
        )
        job = DownloadJob(**job_dict)
        self._broadcast_nowait(user_id, "job_created", job.model_dump())
        if self._queue is not None:
            self._queue.put_nowait(job.id)
        return job

    def enqueue_batch(self, req: BatchDownloadRequest, *, user_id: str) -> BatchEnqueueResponse:
        settings = get_settings(user_id=user_id)
        skip_dups = settings["skip_duplicates"] if req.skip_duplicates is None else req.skip_duplicates
        existing_done = get_completed_video_ids(user_id=user_id) if skip_dups else set()

        enqueued: list[DownloadJob] = []
        skipped_count = 0
        seen_in_batch: set[str] = set()

        for track in req.tracks:
            if skip_dups and (track.video_id in existing_done or track.video_id in seen_in_batch):
                skipped_count += 1
                continue
            seen_in_batch.add(track.video_id)
            merged = track.model_copy(
                update={
                    "output_format": track.output_format or req.output_format,
                    "bitrate": track.bitrate or req.bitrate,
                }
            )
            enqueued.append(self.enqueue(merged, user_id=user_id))

        return BatchEnqueueResponse(enqueued=enqueued, skipped_count=skipped_count)

    def retry(self, job_id: str, *, user_id: str) -> DownloadJob | None:
        job_dict = db_get_download(job_id, user_id=user_id)
        if not job_dict:
            return None
        self._cancelled_ids.discard(job_id)
        updated = db_update_download(
            job_id,
            status="queued",
            progress=0.0,
            speed=None,
            eta=None,
            error_message=None,
        )
        if not updated:
            return None
        job = DownloadJob(**updated)
        self._broadcast_nowait(user_id, "job_updated", job.model_dump())
        if self._queue is not None:
            self._queue.put_nowait(job.id)
        return job

    def cancel_or_delete(self, job_id: str, *, user_id: str) -> bool:
        job_dict = db_get_download(job_id, user_id=user_id)
        if not job_dict:
            return False

        self._cancelled_ids.add(job_id)
        status = job_dict["status"]
        if status in {"queued", "downloading", "converting", "tagging", "uploading"}:
            updated = db_update_download(
                job_id,
                status="cancelled",
                speed=None,
                eta=None,
                error_message="Dibatalkan oleh pengguna.",
            )
            if updated:
                self._broadcast_nowait(user_id, "job_updated", DownloadJob(**updated).model_dump())
            return True

        deleted = db_delete_download(job_id, user_id=user_id)
        if deleted:
            self._broadcast_nowait(user_id, "job_deleted", {"id": job_id})
        return deleted

    def clear_completed(self, *, user_id: str) -> int:
        count = db_clear_completed(user_id=user_id)
        snapshot = [DownloadJob(**j).model_dump() for j in db_list_downloads(user_id=user_id, limit=200)]
        self._broadcast_nowait(user_id, "snapshot", snapshot)
        return count

    async def _worker_loop(self, worker_idx: int) -> None:
        while self._running and self._queue is not None:
            try:
                job_id = await self._queue.get()
            except asyncio.CancelledError:
                break

            try:
                # Enforce user-configured max_concurrent (1..3)
                while self._running:
                    max_conc = int(get_settings().get("max_concurrent", 2))
                    if len(self._active_ids) < max_conc or worker_idx == 0 and len(self._active_ids) == 0:
                        break
                    await asyncio.sleep(0.25)

                job = db_get_download(job_id)
                if not job or job["status"] != "queued" or job_id in self._cancelled_ids:
                    continue

                self._active_ids.add(job_id)
                loop = asyncio.get_running_loop()
                await loop.run_in_executor(self._executor, self._process_job_sync, job_id)
                # Polite delay to avoid YouTube rate-limits on batch queues
                await asyncio.sleep(0.8)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                updated = db_update_download(
                    job_id,
                    status="failed",
                    error_message=str(exc),
                )
                if updated:
                    self._emit_sync(updated["user_id"], "job_updated", DownloadJob(**updated).model_dump())
            finally:
                self._active_ids.discard(job_id)
                if self._queue is not None:
                    self._queue.task_done()

    def _process_job_sync(self, job_id: str) -> None:
        job = db_get_download(job_id)
        if not job or job_id in self._cancelled_ids:
            return

        user_id = str(job["user_id"])

        def emit_job(updated_row: dict[str, Any] | None) -> None:
            if updated_row:
                self._emit_sync(user_id, "job_updated", DownloadJob(**updated_row).model_dump())

        if not minio_service.is_configured():
            emit_job(
                db_update_download(
                    job_id,
                    status="failed",
                    speed=None,
                    eta=None,
                    error_message=(
                        "MinIO belum dikonfigurasi di .env. Penyimpanan lagu wajib ke MinIO agar tidak masuk ke repository."
                    ),
                )
            )
            return

        settings = get_settings(user_id=user_id)
        ffmpeg_path = ensure_ffmpeg()
        if not ffmpeg_path:
            raise RuntimeError("FFmpeg tidak ditemukan. Pastikan imageio-ffmpeg atau FFmpeg terpasang.")

        job_tmp_dir = TEMP_DOWNLOAD_DIR / job_id
        job_tmp_dir.mkdir(parents=True, exist_ok=True)
        out_format = job["output_format"].lower()
        bitrate = job["bitrate"]
        url = f"https://music.youtube.com/watch?v={job['video_id']}"

        last_emit = 0.0

        def progress_hook(d: dict[str, Any]) -> None:
            nonlocal last_emit
            if job_id in self._cancelled_ids:
                raise DownloadCancelledError("Cancelled by user")
            status = d.get("status")
            now = time.monotonic()
            if status == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                downloaded = d.get("downloaded_bytes") or 0
                pct = round(min(99.0, (downloaded / total) * 100.0), 1) if total > 0 else 0.0
                if now - last_emit >= 0.4:
                    last_emit = now
                    row = db_update_download(
                        job_id,
                        status="downloading",
                        progress=pct,
                        speed=_format_speed(d.get("speed")),
                        eta=_format_eta(d.get("eta")),
                    )
                    emit_job(row)
            elif status == "finished":
                row = db_update_download(
                    job_id,
                    status="converting",
                    progress=99.0,
                    speed=None,
                    eta=None,
                )
                emit_job(row)

        def postprocessor_hook(d: dict[str, Any]) -> None:
            if job_id in self._cancelled_ids:
                raise DownloadCancelledError("Cancelled by user")
            if d.get("status") == "started":
                row = db_update_download(job_id, status="converting", progress=99.0)
                emit_job(row)

        emit_job(db_update_download(job_id, status="downloading", progress=0.0, error_message=None))

        opts = build_ytdlp_audio_options(
            output_template=str(job_tmp_dir / "%(id)s.%(ext)s"),
            output_format=out_format,
            bitrate=bitrate,
            ffmpeg_path=ffmpeg_path,
            cookies_file=None,
            progress_hook=progress_hook,
            postprocessor_hook=postprocessor_hook,
        )

        # Download with one automatic retry on transient network error
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                if job_id in self._cancelled_ids:
                    raise DownloadCancelledError("Cancelled by user")
                with yt_dlp.YoutubeDL(opts) as ydl:
                    ydl.download([url])
                last_error = None
                break
            except DownloadCancelledError:
                shutil.rmtree(job_tmp_dir, ignore_errors=True)
                emit_job(
                    db_update_download(
                        job_id,
                        status="cancelled",
                        speed=None,
                        eta=None,
                        error_message="Dibatalkan oleh pengguna.",
                    )
                )
                return
            except Exception as exc:
                last_error = exc
                if attempt == 0:
                    time.sleep(2.0)

        if last_error is not None:
            shutil.rmtree(job_tmp_dir, ignore_errors=True)
            emit_job(
                db_update_download(
                    job_id,
                    status="failed",
                    speed=None,
                    eta=None,
                    error_message=str(last_error),
                )
            )
            return

        # Locate converted audio file
        produced_files = [p for p in job_tmp_dir.glob(f"*.{out_format}") if p.is_file()]
        if not produced_files:
            produced_files = [p for p in job_tmp_dir.iterdir() if p.is_file()]
        if not produced_files:
            shutil.rmtree(job_tmp_dir, ignore_errors=True)
            emit_job(
                db_update_download(
                    job_id,
                    status="failed",
                    error_message="File audio hasil konversi tidak ditemukan.",
                )
            )
            return

        audio_tmp = produced_files[0]
        emit_job(db_update_download(job_id, status="tagging", progress=99.5, speed=None, eta=None))

        cover_art = fetch_cover_art(job.get("thumbnail_url"))
        lyrics = get_track_lyrics(job["video_id"]) if settings.get("embed_lyrics", True) else None

        try:
            tag_audio_file(audio_tmp, job, cover_art=cover_art, lyrics=lyrics)
        except Exception:
            # Tagging failure shouldn't discard the downloaded audio file
            pass

        final_ext = audio_tmp.suffix.lstrip(".").lower() or out_format

        try:
            emit_job(db_update_download(job_id, status="uploading", progress=99.7, speed=None, eta=None))
            object_key = f"users/{user_id}/" + minio_service.build_object_key(
                settings["filename_template"],
                job,
                final_ext,
            )
            content_type = AUDIO_CONTENT_TYPES.get(final_ext, "audio/mpeg")
            try:
                stored_path, file_size = minio_service.upload_file(
                    audio_tmp,
                    object_key,
                    content_type=content_type,
                )
            except Exception as exc:
                emit_job(
                    db_update_download(
                        job_id,
                        status="failed",
                        speed=None,
                        eta=None,
                        error_message=f"Gagal upload ke MinIO: {exc}",
                    )
                )
                return
        finally:
            shutil.rmtree(job_tmp_dir, ignore_errors=True)

        completed_row = db_update_download(
            job_id,
            status="completed",
            progress=100.0,
            speed=None,
            eta=None,
            file_path=stored_path,
            file_size=file_size,
            completed_at=utc_now_iso(),
        )
        emit_job(completed_row)


download_manager = DownloadManager()
