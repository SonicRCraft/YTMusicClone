from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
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


def is_postgres() -> bool:
    return bool(os.environ.get("DATABASE_HOST", "").strip())


def _pg_dsn() -> str:
    host = os.environ.get("DATABASE_HOST", "127.0.0.1").strip()
    port = os.environ.get("DATABASE_PORT", "5432").strip() or "5432"
    dbname = os.environ.get("DATABASE_NAME", "yt-clone").strip()
    user = os.environ.get("DATABASE_USER", "postgres").strip()
    password = os.environ.get("DATABASE_PASS", "").strip()
    return f"host={host} port={port} dbname={dbname} user={user} password={password}"


class _DBSession:
    """Thin unified wrapper over psycopg (PostgreSQL) and sqlite3."""

    def __init__(self, raw_conn: Any, pg: bool) -> None:
        self._conn = raw_conn
        self.pg = pg

    def _adapt(self, sql: str) -> str:
        if not self.pg:
            return sql
        return sql.replace("?", "%s")

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        return self._conn.execute(self._adapt(sql), params)

    def fetchone(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        cur = self.execute(sql, params)
        row = cur.fetchone()
        if row is None:
            return None
        return dict(row)

    def fetchall(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        cur = self.execute(sql, params)
        rows = cur.fetchall()
        return [dict(r) for r in rows]


@contextmanager
def get_conn() -> Iterator[_DBSession]:
    if is_postgres():
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(_pg_dsn(), row_factory=dict_row)
        try:
            yield _DBSession(conn, pg=True)
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return

    ensure_directories()
    with _DB_LOCK:
        conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield _DBSession(conn, pg=False)
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def init_db() -> None:
    """Initialize PostgreSQL/SQLite multi-user schema and recover interrupted jobs."""
    with get_conn() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                google_sub TEXT UNIQUE,
                email TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                avatar_url TEXT,
                password_hash TEXT,
                google_access_token TEXT,
                google_refresh_token TEXT,
                google_token_expires_at DOUBLE PRECISION,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        db.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)")

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS user_settings (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (user_id, key)
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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
                progress DOUBLE PRECISION DEFAULT 0,
                speed TEXT,
                eta TEXT,
                file_path TEXT,
                file_size BIGINT,
                error_message TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT
            )
            """
        )
        db.execute("CREATE INDEX IF NOT EXISTS idx_downloads_user_video ON downloads(user_id, video_id)")
        db.execute("CREATE INDEX IF NOT EXISTS idx_downloads_user_status ON downloads(user_id, status)")

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS user_liked_tracks (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT,
                duration TEXT,
                thumbnail_url TEXT,
                created_at TEXT NOT NULL,
                PRIMARY KEY (user_id, video_id)
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS user_playlists (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                description TEXT,
                thumbnail_url TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        db.execute("CREATE INDEX IF NOT EXISTS idx_user_playlists_user ON user_playlists(user_id)")

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS user_playlist_tracks (
                playlist_id TEXT NOT NULL REFERENCES user_playlists(id) ON DELETE CASCADE,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT,
                duration TEXT,
                thumbnail_url TEXT,
                position INTEGER NOT NULL,
                added_at TEXT NOT NULL,
                PRIMARY KEY (playlist_id, video_id)
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS user_play_history (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT,
                duration TEXT,
                thumbnail_url TEXT,
                play_count INTEGER NOT NULL DEFAULT 1,
                first_played_at TEXT NOT NULL,
                last_played_at TEXT NOT NULL,
                PRIMARY KEY (user_id, video_id)
            )
            """
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_play_history_user_top ON user_play_history(user_id, play_count DESC, last_played_at DESC)"
        )

        now = utc_now_iso()
        db.execute(
            """
            UPDATE downloads
            SET status = 'failed',
                error_message = 'Interrupted on server restart — click Retry',
                updated_at = ?
            WHERE status IN ('downloading', 'converting', 'tagging', 'uploading')
            """,
            (now,),
        )


# ==========================================
# Users & Sessions
# ==========================================


def get_user_by_id(user_id: str) -> dict[str, Any] | None:
    with get_conn() as db:
        return db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))


def get_user_by_email(email: str) -> dict[str, Any] | None:
    clean = email.strip().lower()
    with get_conn() as db:
        return db.fetchone("SELECT * FROM users WHERE email = ?", (clean,))


def get_user_by_google_sub(google_sub: str) -> dict[str, Any] | None:
    with get_conn() as db:
        return db.fetchone("SELECT * FROM users WHERE google_sub = ?", (google_sub,))


def create_user(
    *,
    email: str,
    name: str,
    password_hash: str | None = None,
    google_sub: str | None = None,
    avatar_url: str | None = None,
    google_access_token: str | None = None,
    google_refresh_token: str | None = None,
    google_token_expires_at: float | None = None,
) -> dict[str, Any]:
    user_id = str(uuid.uuid4())
    clean_email = email.strip().lower()
    clean_name = name.strip() or clean_email.split("@")[0]
    now = utc_now_iso()
    with get_conn() as db:
        db.execute(
            """
            INSERT INTO users (
                id, google_sub, email, name, avatar_url, password_hash,
                google_access_token, google_refresh_token, google_token_expires_at,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                google_sub,
                clean_email,
                clean_name,
                avatar_url,
                password_hash,
                google_access_token,
                google_refresh_token,
                google_token_expires_at,
                now,
                now,
            ),
        )
    user = get_user_by_id(user_id)
    assert user is not None
    return user


def upsert_google_user(
    *,
    google_sub: str,
    email: str,
    name: str,
    avatar_url: str | None,
    access_token: str,
    refresh_token: str | None,
    expires_at: float,
) -> dict[str, Any]:
    clean_email = email.strip().lower()
    now = utc_now_iso()
    existing = get_user_by_google_sub(google_sub) or get_user_by_email(clean_email)
    if existing:
        next_refresh = refresh_token or existing.get("google_refresh_token")
        with get_conn() as db:
            db.execute(
                """
                UPDATE users
                SET google_sub = ?,
                    name = ?,
                    avatar_url = COALESCE(?, avatar_url),
                    google_access_token = ?,
                    google_refresh_token = ?,
                    google_token_expires_at = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    google_sub,
                    name.strip() or existing["name"],
                    avatar_url,
                    access_token,
                    next_refresh,
                    expires_at,
                    now,
                    existing["id"],
                ),
            )
        updated = get_user_by_id(existing["id"])
        assert updated is not None
        return updated

    return create_user(
        email=clean_email,
        name=name,
        google_sub=google_sub,
        avatar_url=avatar_url,
        google_access_token=access_token,
        google_refresh_token=refresh_token,
        google_token_expires_at=expires_at,
    )


def update_user_google_tokens(
    user_id: str,
    *,
    access_token: str,
    expires_at: float,
    refresh_token: str | None = None,
) -> None:
    now = utc_now_iso()
    with get_conn() as db:
        db.execute(
            """
            UPDATE users
            SET google_access_token = ?,
                google_token_expires_at = ?,
                google_refresh_token = COALESCE(?, google_refresh_token),
                updated_at = ?
            WHERE id = ?
            """,
            (access_token, expires_at, refresh_token, now, user_id),
        )


def create_session(user_id: str, ttl_days: int = 30) -> str:
    import secrets

    token = secrets.token_urlsafe(32)
    now_dt = datetime.now(timezone.utc)
    expires_dt = now_dt + timedelta(days=ttl_days)
    with get_conn() as db:
        db.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (token, user_id, expires_dt.isoformat(), now_dt.isoformat()),
        )
    return token


def get_session_with_user(token: str) -> dict[str, Any] | None:
    if not token:
        return None
    with get_conn() as db:
        row = db.fetchone(
            """
            SELECT u.*, s.expires_at AS session_expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        )
    if not row:
        return None
    try:
        exp = datetime.fromisoformat(row["session_expires_at"])
        if exp <= datetime.now(timezone.utc):
            delete_session(token)
            return None
    except Exception:
        pass
    return row


def delete_session(token: str) -> None:
    if not token:
        return
    with get_conn() as db:
        db.execute("DELETE FROM sessions WHERE token = ?", (token,))


# ==========================================
# Per-User Settings
# ==========================================


def get_settings(user_id: str | None = None) -> dict[str, Any]:
    result = dict(DEFAULT_SETTINGS)
    if user_id:
        with get_conn() as db:
            rows = db.fetchall(
                "SELECT key, value FROM user_settings WHERE user_id = ?",
                (user_id,),
            )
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


def update_settings(patch: dict[str, Any], user_id: str) -> dict[str, Any]:
    allowed = set(DEFAULT_SETTINGS.keys())
    with get_conn() as db:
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
            db.execute(
                """
                INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
                ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
                """,
                (user_id, key, json.dumps(value)),
            )
    return get_settings(user_id=user_id)


# ==========================================
# Per-User Downloads
# ==========================================


def create_download(
    *,
    user_id: str,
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
    with get_conn() as db:
        db.execute(
            """
            INSERT INTO downloads (
                id, user_id, video_id, title, artist, album, album_artist,
                track_number, release_year, duration, thumbnail_url,
                output_format, bitrate, status, progress,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0.0, ?, ?)
            """,
            (
                job_id,
                user_id,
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
    job = get_download(job_id, user_id=user_id)
    assert job is not None
    return job


def update_download(job_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_download(job_id)
    fields["updated_at"] = utc_now_iso()
    assignments = ", ".join(f"{col} = ?" for col in fields.keys())
    values = list(fields.values()) + [job_id]
    with get_conn() as db:
        db.execute(f"UPDATE downloads SET {assignments} WHERE id = ?", values)
    return get_download(job_id)


def get_download(job_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    with get_conn() as db:
        if user_id:
            return db.fetchone(
                "SELECT * FROM downloads WHERE id = ? AND user_id = ?",
                (job_id, user_id),
            )
        return db.fetchone("SELECT * FROM downloads WHERE id = ?", (job_id,))


def list_downloads(
    *,
    user_id: str | None = None,
    status: str | None = None,
    limit: int = 200,
) -> list[dict[str, Any]]:
    with get_conn() as db:
        if user_id and status:
            return db.fetchall(
                "SELECT * FROM downloads WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, status, limit),
            )
        if user_id:
            return db.fetchall(
                "SELECT * FROM downloads WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            )
        if status:
            return db.fetchall(
                "SELECT * FROM downloads WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                (status, limit),
            )
        return db.fetchall("SELECT * FROM downloads ORDER BY created_at DESC LIMIT ?", (limit,))


def delete_download(job_id: str, user_id: str | None = None) -> bool:
    with get_conn() as db:
        if user_id:
            cur = db.execute("DELETE FROM downloads WHERE id = ? AND user_id = ?", (job_id, user_id))
        else:
            cur = db.execute("DELETE FROM downloads WHERE id = ?", (job_id,))
        return cur.rowcount > 0


def clear_completed(user_id: str) -> int:
    with get_conn() as db:
        cur = db.execute(
            "DELETE FROM downloads WHERE user_id = ? AND status IN ('completed', 'failed', 'cancelled')",
            (user_id,),
        )
        return cur.rowcount


def get_completed_video_ids(user_id: str | None = None) -> set[str]:
    if not user_id:
        return set()
    with get_conn() as db:
        rows = db.fetchall(
            "SELECT DISTINCT video_id FROM downloads WHERE user_id = ? AND status = 'completed'",
            (user_id,),
        )
    return {row["video_id"] for row in rows}


# ==========================================
# Per-User Liked Tracks & Custom Playlists
# ==========================================


def list_liked_tracks(user_id: str, limit: int = 300) -> list[dict[str, Any]]:
    with get_conn() as db:
        return db.fetchall(
            "SELECT * FROM user_liked_tracks WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
            (user_id, limit),
        )


def add_liked_track(user_id: str, track: dict[str, Any]) -> None:
    now = utc_now_iso()
    with get_conn() as db:
        db.execute(
            """
            INSERT INTO user_liked_tracks (
                user_id, video_id, title, artist, album, duration, thumbnail_url, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, video_id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                album = excluded.album,
                duration = excluded.duration,
                thumbnail_url = excluded.thumbnail_url
            """,
            (
                user_id,
                track["video_id"],
                track.get("title") or "Untitled",
                track.get("artist") or "Unknown Artist",
                track.get("album"),
                track.get("duration"),
                track.get("thumbnail_url"),
                now,
            ),
        )


def remove_liked_track(user_id: str, video_id: str) -> bool:
    with get_conn() as db:
        cur = db.execute(
            "DELETE FROM user_liked_tracks WHERE user_id = ? AND video_id = ?",
            (user_id, video_id),
        )
        return cur.rowcount > 0


def list_user_playlists(user_id: str) -> list[dict[str, Any]]:
    with get_conn() as db:
        return db.fetchall(
            """
            SELECT p.*,
                   COUNT(t.video_id) AS track_count,
                   COALESCE(p.thumbnail_url, MIN(t.thumbnail_url)) AS resolved_thumbnail
            FROM user_playlists p
            LEFT JOIN user_playlist_tracks t ON t.playlist_id = p.id
            WHERE p.user_id = ?
            GROUP BY p.id
            ORDER BY p.updated_at DESC
            """,
            (user_id,),
        )


def get_user_playlist(user_id: str, playlist_id: str) -> tuple[dict[str, Any], list[dict[str, Any]]] | None:
    with get_conn() as db:
        pl = db.fetchone(
            "SELECT * FROM user_playlists WHERE id = ? AND user_id = ?",
            (playlist_id, user_id),
        )
        if not pl:
            return None
        tracks = db.fetchall(
            "SELECT * FROM user_playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, added_at ASC",
            (playlist_id,),
        )
        return pl, tracks


def create_user_playlist(
    user_id: str,
    title: str,
    description: str | None = None,
    thumbnail_url: str | None = None,
) -> dict[str, Any]:
    pid = f"local-{uuid.uuid4()}"
    now = utc_now_iso()
    with get_conn() as db:
        db.execute(
            """
            INSERT INTO user_playlists (id, user_id, title, description, thumbnail_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (pid, user_id, title.strip(), description, thumbnail_url, now, now),
        )
        row = db.fetchone("SELECT * FROM user_playlists WHERE id = ?", (pid,))
        assert row is not None
        return row


def delete_user_playlist(user_id: str, playlist_id: str) -> bool:
    with get_conn() as db:
        cur = db.execute(
            "DELETE FROM user_playlists WHERE id = ? AND user_id = ?",
            (playlist_id, user_id),
        )
        return cur.rowcount > 0


def add_track_to_user_playlist(user_id: str, playlist_id: str, track: dict[str, Any]) -> bool:
    now = utc_now_iso()
    with get_conn() as db:
        pl = db.fetchone(
            "SELECT id FROM user_playlists WHERE id = ? AND user_id = ?",
            (playlist_id, user_id),
        )
        if not pl:
            return False
        pos_row = db.fetchone(
            "SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM user_playlist_tracks WHERE playlist_id = ?",
            (playlist_id,),
        )
        next_pos = int(pos_row["next_pos"]) if pos_row else 0
        db.execute(
            """
            INSERT INTO user_playlist_tracks (
                playlist_id, video_id, title, artist, album, duration, thumbnail_url, position, added_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(playlist_id, video_id) DO NOTHING
            """,
            (
                playlist_id,
                track["video_id"],
                track.get("title") or "Untitled",
                track.get("artist") or "Unknown Artist",
                track.get("album"),
                track.get("duration"),
                track.get("thumbnail_url"),
                next_pos,
                now,
            ),
        )
        db.execute(
            "UPDATE user_playlists SET updated_at = ? WHERE id = ?",
            (now, playlist_id),
        )
        return True


def remove_track_from_user_playlist(user_id: str, playlist_id: str, video_id: str) -> bool:
    with get_conn() as db:
        pl = db.fetchone(
            "SELECT id FROM user_playlists WHERE id = ? AND user_id = ?",
            (playlist_id, user_id),
        )
        if not pl:
            return False
        cur = db.execute(
            "DELETE FROM user_playlist_tracks WHERE playlist_id = ? AND video_id = ?",
            (playlist_id, video_id),
        )
        return cur.rowcount > 0


# ==========================================
# Per-User Play History & Recommendations
# ==========================================


def record_play_event(user_id: str, track: dict[str, Any]) -> int:
    now = utc_now_iso()
    video_id = str(track["video_id"]).strip()
    title = (track.get("title") or "Untitled").strip()
    artist = (track.get("artist") or "Unknown Artist").strip()
    album = track.get("album")
    duration = track.get("duration")
    thumbnail_url = track.get("thumbnail_url")

    with get_conn() as db:
        db.execute(
            """
            INSERT INTO user_play_history (
                user_id, video_id, title, artist, album, duration, thumbnail_url,
                play_count, first_played_at, last_played_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            ON CONFLICT(user_id, video_id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                album = COALESCE(excluded.album, user_play_history.album),
                duration = COALESCE(excluded.duration, user_play_history.duration),
                thumbnail_url = COALESCE(excluded.thumbnail_url, user_play_history.thumbnail_url),
                play_count = user_play_history.play_count + 1,
                last_played_at = excluded.last_played_at
            """,
            (user_id, video_id, title, artist, album, duration, thumbnail_url, now, now),
        )
        row = db.fetchone(
            "SELECT play_count FROM user_play_history WHERE user_id = ? AND video_id = ?",
            (user_id, video_id),
        )
    return int(row["play_count"]) if row else 1


def list_top_played_tracks(user_id: str, limit: int = 20) -> list[dict[str, Any]]:
    with get_conn() as db:
        return db.fetchall(
            """
            SELECT * FROM user_play_history
            WHERE user_id = ?
            ORDER BY play_count DESC, last_played_at DESC
            LIMIT ?
            """,
            (user_id, limit),
        )


def list_recent_played_tracks(user_id: str, limit: int = 20) -> list[dict[str, Any]]:
    with get_conn() as db:
        return db.fetchall(
            """
            SELECT * FROM user_play_history
            WHERE user_id = ?
            ORDER BY last_played_at DESC
            LIMIT ?
            """,
            (user_id, limit),
        )


def list_forgotten_played_tracks(user_id: str, limit: int = 14) -> list[dict[str, Any]]:
    with get_conn() as db:
        return db.fetchall(
            """
            SELECT * FROM user_play_history
            WHERE user_id = ?
            ORDER BY play_count DESC, last_played_at ASC
            LIMIT ?
            """,
            (user_id, limit),
        )
