from __future__ import annotations

import os
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from minio import Minio

from app.services.tagger import sanitize_filename_part

MINIO_PREFIX = "minio://"


def get_minio_config() -> dict[str, Any]:
    endpoint_raw = os.environ.get("MINIO_ENDPOINT", "").strip()
    console_url = os.environ.get("MINIO_CONSOLE_URL", "").strip() or None
    access_key = os.environ.get("MINIO_ACCESS_KEY", "").strip()
    secret_key = os.environ.get("MINIO_SECRET_KEY", "").strip()
    bucket = os.environ.get("MINIO_BUCKET", "yt-music").strip() or "yt-music"

    secure = False
    host_port = endpoint_raw
    if endpoint_raw.startswith(("http://", "https://")):
        parsed = urlparse(endpoint_raw)
        secure = parsed.scheme == "https"
        host_port = parsed.netloc

    return {
        "endpoint_raw": endpoint_raw,
        "host_port": host_port,
        "secure": secure,
        "console_url": console_url,
        "access_key": access_key,
        "secret_key": secret_key,
        "bucket": bucket,
    }


def is_configured() -> bool:
    cfg = get_minio_config()
    return bool(cfg["host_port"] and cfg["access_key"] and cfg["secret_key"] and cfg["bucket"])


def is_minio_path(file_path: str | None) -> bool:
    return bool(file_path and file_path.startswith(MINIO_PREFIX))


def format_minio_path(bucket: str, object_key: str) -> str:
    clean_key = object_key.lstrip("/")
    return f"{MINIO_PREFIX}{bucket}/{clean_key}"


def parse_minio_path(file_path: str) -> tuple[str, str]:
    if not is_minio_path(file_path):
        raise ValueError(f"Not a MinIO path: {file_path}")
    rest = file_path[len(MINIO_PREFIX) :]
    if "/" not in rest:
        raise ValueError(f"Invalid MinIO URI: {file_path}")
    bucket, key = rest.split("/", 1)
    return bucket, key


def build_object_key(template: str, metadata: dict[str, Any], ext: str) -> str:
    """Render sanitized S3/MinIO object key from template (e.g. Artist/Album/01 - Title.mp3)."""
    artist = sanitize_filename_part(metadata.get("artist"), "Unknown Artist")
    album_artist = sanitize_filename_part(metadata.get("album_artist") or metadata.get("artist"), artist)
    album = sanitize_filename_part(metadata.get("album"), "Singles")
    title = sanitize_filename_part(metadata.get("title"), "Untitled")
    year = sanitize_filename_part(metadata.get("release_year"), "0000")
    track_num = metadata.get("track_number")
    track_str = f"{int(track_num):02d}" if isinstance(track_num, int) and track_num > 0 else "00"

    safe_template = (template or "{Artist}/{Album}/{Track} - {Title}").replace("\\", "/")
    raw_segments = [seg for seg in safe_template.split("/") if seg.strip() and seg.strip() not in {".", ".."}]
    if not raw_segments:
        raw_segments = ["{Artist} - {Title}"]

    replacements = {
        "{Artist}": artist,
        "{AlbumArtist}": album_artist,
        "{Album}": album,
        "{Title}": title,
        "{Track}": track_str,
        "{Year}": year,
    }

    rendered_segments: list[str] = []
    for seg in raw_segments:
        value = seg
        for token, rep in replacements.items():
            value = value.replace(token, rep)
        rendered_segments.append(sanitize_filename_part(value, "Track"))

    clean_ext = ext.lstrip(".").lower()
    rendered_segments[-1] = f"{rendered_segments[-1]}.{clean_ext}"
    return "/".join(rendered_segments)


def get_client() -> Minio:
    cfg = get_minio_config()
    if not is_configured():
        raise RuntimeError("MinIO belum dikonfigurasi di .env (MINIO_ENDPOINT / ACCESS_KEY / SECRET_KEY).")
    return Minio(
        cfg["host_port"],
        access_key=cfg["access_key"],
        secret_key=cfg["secret_key"],
        secure=cfg["secure"],
    )


def ensure_bucket(client: Minio, bucket: str) -> None:
    if not client.bucket_exists(bucket):
        client.make_bucket(bucket)


def upload_file(
    local_path: Path,
    object_key: str,
    *,
    content_type: str = "audio/mpeg",
    bucket: str | None = None,
) -> tuple[str, int]:
    cfg = get_minio_config()
    target_bucket = bucket or cfg["bucket"]
    client = get_client()
    ensure_bucket(client, target_bucket)
    size = local_path.stat().st_size
    client.fput_object(
        target_bucket,
        object_key.lstrip("/"),
        str(local_path),
        content_type=content_type,
    )
    return format_minio_path(target_bucket, object_key), size


def stat_object(file_path: str) -> tuple[int, str]:
    bucket, key = parse_minio_path(file_path)
    client = get_client()
    st = client.stat_object(bucket, key)
    return int(st.size or 0), str(st.content_type or "application/octet-stream")


def get_object_stream(file_path: str, offset: int = 0, length: int = 0):
    bucket, key = parse_minio_path(file_path)
    client = get_client()
    return client.get_object(bucket, key, offset=offset, length=length)


def delete_object(file_path: str) -> bool:
    if not is_minio_path(file_path):
        return False
    bucket, key = parse_minio_path(file_path)
    client = get_client()
    client.remove_object(bucket, key)
    return True


def check_connection() -> dict[str, Any]:
    cfg = get_minio_config()
    base = {
        "configured": is_configured(),
        "connected": False,
        "endpoint": cfg["endpoint_raw"] or None,
        "console_url": cfg["console_url"],
        "bucket": cfg["bucket"],
        "error": None,
    }
    if not base["configured"]:
        base["error"] = "MinIO belum dikonfigurasi di .env"
        return base

    try:
        import urllib3

        cfg = get_minio_config()
        http_client = urllib3.PoolManager(
            timeout=urllib3.Timeout(connect=2.0, read=5.0),
            retries=False,
        )
        client = Minio(
            cfg["host_port"],
            access_key=cfg["access_key"],
            secret_key=cfg["secret_key"],
            secure=cfg["secure"],
            http_client=http_client,
        )
        ensure_bucket(client, cfg["bucket"])
        base["connected"] = True
        return base
    except Exception as exc:
        base["error"] = str(exc)
        return base
