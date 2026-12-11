from __future__ import annotations

import shutil
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
API_DIR = REPO_ROOT / "apps" / "api"
sys.path.insert(0, str(API_DIR))

from app.core.config import DATA_DIR, DEFAULT_DOWNLOAD_DIR  # noqa: E402
from app.core.database import get_conn, init_db, list_downloads, update_download, update_settings  # noqa: E402
from app.services import minio_service  # noqa: E402

AUDIO_CONTENT_TYPES = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".opus": "audio/ogg",
    ".flac": "audio/flac",
}


def main() -> None:
    init_db()
    conn_status = minio_service.check_connection()
    if not conn_status["connected"]:
        raise RuntimeError(f"Tidak dapat terhubung ke MinIO: {conn_status['error']}")

    print(f"Terhubung ke MinIO: {conn_status['endpoint']} (bucket: {conn_status['bucket']})")
    update_settings({"storage_backend": "minio"})

    # Reset any interrupted jobs back to queued so they finish into MinIO
    with get_conn() as conn:
        cur = conn.execute(
            """
            UPDATE downloads
            SET status = 'queued', error_message = NULL, progress = 0.0
            WHERE status IN ('downloading', 'converting', 'tagging', 'uploading')
               OR (status = 'failed' AND error_message LIKE 'Interrupted on server restart%')
            """
        )
        print(f"Jobs direset ke antrean (queued): {cur.rowcount}")

    migrated = 0
    missing = 0
    for job in list_downloads(status="completed", limit=10000):
        fp_str = job.get("file_path") or ""
        if not fp_str or minio_service.is_minio_path(fp_str):
            continue

        local_path = Path(fp_str)
        if not local_path.exists():
            missing += 1
            continue

        try:
            rel = local_path.relative_to(DEFAULT_DOWNLOAD_DIR)
            object_key = rel.as_posix()
        except ValueError:
            object_key = minio_service.build_object_key(
                "{Artist}/{Album}/{Track} - {Title}",
                job,
                local_path.suffix.lstrip(".") or job.get("output_format") or "mp3",
            )

        ctype = AUDIO_CONTENT_TYPES.get(local_path.suffix.lower(), "audio/mpeg")
        minio_uri, size = minio_service.upload_file(local_path, object_key, content_type=ctype)
        stat_size, _ = minio_service.stat_object(minio_uri)
        if stat_size != size:
            raise RuntimeError(f"Verifikasi ukuran gagal untuk {object_key}: {stat_size} != {size}")

        update_download(job["id"], file_path=minio_uri, file_size=size)
        local_path.unlink()
        migrated += 1

    # Upload any orphan audio files left in data/downloads
    orphan_uploaded = 0
    if DEFAULT_DOWNLOAD_DIR.exists():
        for file_path in list(DEFAULT_DOWNLOAD_DIR.rglob("*")):
            if file_path.is_file():
                rel = file_path.relative_to(DEFAULT_DOWNLOAD_DIR).as_posix()
                ctype = AUDIO_CONTENT_TYPES.get(file_path.suffix.lower(), "application/octet-stream")
                minio_uri, size = minio_service.upload_file(file_path, rel, content_type=ctype)
                stat_size, _ = minio_service.stat_object(minio_uri)
                if stat_size == size:
                    file_path.unlink()
                    orphan_uploaded += 1

        shutil.rmtree(DEFAULT_DOWNLOAD_DIR, ignore_errors=True)

    legacy_tmp = DATA_DIR / "tmp"
    if legacy_tmp.exists():
        shutil.rmtree(legacy_tmp, ignore_errors=True)

    print(
        f"Migrasi selesai: {migrated} lagu dari DB dipindahkan ke MinIO, "
        f"{orphan_uploaded} file tambahan diunggah, {missing} path hilang dilewati. "
        "Folder data/downloads dan data/tmp dibersihkan."
    )


if __name__ == "__main__":
    main()
