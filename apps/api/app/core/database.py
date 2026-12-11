from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from app.core.config import DB_PATH, DEFAULT_DOWNLOAD_DIR, ensure_directories

_DB_LOCK = threading.RLock()

DEFAULT_SETTINGS: dict[str, Any] = {
    "output_format": "mp3",
    "bitrate": "320",
    "storage_backend": "minio",
    "download_dir": str(DEFAULT_DOWNLOAD_DIR),
    "filename_template": "{Artist}/{Album}/{Track} - {Title}",
    "max_concurrent": 2,
    "skip_duplicates": True,
    "embed_lyrics": True,
    "output_mode": "local",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    ensure_directories()
    with _DB_LOCK:
        conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()


def init_db() -> None:
    """Initialize SQLite schema, seed defaults, and recover interrupted jobs."""
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT,
                album_artist TEXT,
                track_number INTEGER,
                release_year TEXT,
                duration TEXT,
                thumbnail_url TEXT,
                output_format TEXT NOT NULL,
                bitrate TEXT NOT NULL,
                status TEXT NOT NULL,
                progress REAL DEFAULT 0,
                speed TEXT,
                eta TEXT,
                file_path TEXT,
                file_size INTEGER,
                error_message TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_downloads_video_id ON downloads(video_id)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status)"
        )

        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )

        conn.execute(
            """
            INSERT INTO settings (key, value) VALUES ('storage_backend', '"minio"')
            ON CONFLICT(key) DO UPDATE SET value = '"minio"'
            """
        )

        now = utc_now_iso()
        conn.execute(
            """
            UPDATE downloads
            SET status = 'failed',
                error_message = 'Interrupted on server restart — click Retry',
                updated_at = ?
            WHERE status IN ('downloading', 'converting', 'tagging', 'uploading')
            """,
            (now,),
        )


def get_settings() -> dict[str, Any]:
    result = dict(DEFAULT_SETTINGS)
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        for row in rows:
            try:
                result[row["key"]] = json.loads(row["value"])
            except Exception:
                result[row["key"]] = row["value"]

    try:
        mc = int(result.get("max_concurrent", 2))
    except (TypeError, ValueError):
        mc = 2
    result["max_concurrent"] = max(1, min(3, mc))
    result["storage_backend"] = "minio"
    return result


def update_settings(patch: dict[str, Any]) -> dict[str, Any]:
    allowed = set(DEFAULT_SETTINGS.keys())
    with get_conn() as conn:
        for key, value in patch.items():
            if key not in allowed or value is None:
                continue
            if key == "max_concurrent":
                value = max(1, min(3, int(value)))
            if key == "output_format":
                value = str(value).lower()
                if value not in {"mp3", "m4a", "opus", "flac"}:
                    raise ValueError(f"Unsupported output_format: {value}")
            if key == "output_mode":
                value = str(value).lower()
                if value not in {"local", "browser"}:
                    raise ValueError(f"Unsupported output_mode: {value}")
            if key == "storage_backend":
                value = str(value).lower()
                if value != "minio":
                    raise ValueError(
                        "Penyimpanan lagu hanya diizinkan ke MinIO Object Storage (tidak disimpan di repository)."
                    )
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (key, json.dumps(value)),
            )
    return get_settings()


def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)


def create_download(
    *,
    video_id: str,
    title: str,
    artist: str,
    album: str | None = None,
    album_artist: str | None = None,
    track_number: int | None = None,
    release_year: str | None = None,
    duration: str | None = None,
    thumbnail_url: str | None = None,
    output_format: str = "mp3",
    bitrate: str = "320",
) -> dict[str, Any]:
    job_id = str(uuid.uuid4())
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO downloads (
                id, video_id, title, artist, album, album_artist,
                track_number, release_year, duration, thumbnail_url,
                output_format, bitrate, status, progress,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0.0, ?, ?)
            """,
            (
                job_id,
                video_id,
                title,
                artist,
                album,
                album_artist,
                track_number,
                release_year,
                duration,
                thumbnail_url,
                output_format,
                bitrate,
                now,
                now,
            ),
        )
    job = get_download(job_id)
    assert job is not None
    return job


def update_download(job_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_download(job_id)
    fields["updated_at"] = utc_now_iso()
    assignments = ", ".join(f"{col} = ?" for col in fields.keys())
    values = list(fields.values()) + [job_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE downloads SET {assignments} WHERE id = ?", values)
    return get_download(job_id)


def get_download(job_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM downloads WHERE id = ?", (job_id,)).fetchone()
    return _row_to_dict(row)


def list_downloads(status: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    with get_conn() as conn:
        if status:
            rows = conn.execute(
                "SELECT * FROM downloads WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                (status, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM downloads ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [dict(r) for r in rows]


def delete_download(job_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM downloads WHERE id = ?", (job_id,))
        return cur.rowcount > 0


def clear_completed() -> int:
    with get_conn() as conn:
        cur = conn.execute(
            "DELETE FROM downloads WHERE status IN ('completed', 'failed', 'cancelled')"
        )
        return cur.rowcount


def get_completed_video_ids() -> set[str]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT DISTINCT video_id FROM downloads WHERE status = 'completed'"
        ).fetchall()
    return {row["video_id"] for row in rows}
