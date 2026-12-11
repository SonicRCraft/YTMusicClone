from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

from dotenv import load_dotenv

API_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = Path(__file__).resolve().parents[4]

load_dotenv(REPO_ROOT / ".env")

DATA_DIR = Path(os.environ.get("YTM_DATA_DIR", str(REPO_ROOT / "data")))
AUTH_DIR = DATA_DIR / "auth"
DB_PATH = DATA_DIR / "app.db"
DEFAULT_DOWNLOAD_DIR = DATA_DIR / "downloads"
TEMP_DOWNLOAD_DIR = Path(tempfile.gettempdir()) / "ytmusic-dl-tmp"
BIN_DIR = DATA_DIR / "bin"
WEB_DIST_DIR = REPO_ROOT / "apps" / "web" / "dist"


def ensure_directories() -> None:
    """Ensure local runtime directories exist without creating local download cache inside repo."""
    for folder in (DATA_DIR, AUTH_DIR, TEMP_DOWNLOAD_DIR, BIN_DIR):
        folder.mkdir(parents=True, exist_ok=True)


def ensure_ffmpeg() -> str | None:
    """Resolve FFmpeg binary path, provisioning from imageio-ffmpeg if absent on PATH."""
    ensure_directories()

    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg

    binary_name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    local_ffmpeg = BIN_DIR / binary_name
    if local_ffmpeg.exists():
        return str(local_ffmpeg)

    try:
        import imageio_ffmpeg

        bundled = Path(imageio_ffmpeg.get_ffmpeg_exe())
        if bundled.exists():
            shutil.copy2(bundled, local_ffmpeg)
            return str(local_ffmpeg)
    except Exception:
        return None

    return None
