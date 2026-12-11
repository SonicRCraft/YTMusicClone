from __future__ import annotations

import socket

from typing import Any

import yt_dlp
import ytmusicapi
from fastapi import APIRouter, Depends, HTTPException, Request

from app.core.config import ensure_ffmpeg
from app.core.database import get_settings, update_settings
from app.models.schemas import NetworkInfo, SettingsModel, SettingsUpdate, SystemHealth
from app.services import auth_service, minio_service

router = APIRouter(prefix="/api", tags=["settings"])


def _detect_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(1.0)
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except Exception:
        pass
    try:
        hostname_ip = socket.gethostbyname(socket.gethostname())
        if hostname_ip and not hostname_ip.startswith("127."):
            return hostname_ip
    except Exception:
        pass
    return "127.0.0.1"


@router.get("/settings", response_model=SettingsModel)
def read_settings(user: dict[str, Any] | None = Depends(auth_service.get_current_user)) -> SettingsModel:
    return SettingsModel(**get_settings(user_id=user["id"] if user else None))


@router.put("/settings", response_model=SettingsModel)
def write_settings(
    payload: SettingsUpdate,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> SettingsModel:
    try:
        updated = update_settings(payload.model_dump(exclude_none=True), user_id=user["id"])
        return SettingsModel(**updated)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/health", response_model=SystemHealth)
def health_check() -> SystemHealth:
    ffmpeg_path = ensure_ffmpeg()
    ytdlp_ver = getattr(getattr(yt_dlp, "version", None), "__version__", "unknown")
    ytm_ver = getattr(ytmusicapi, "__version__", "unknown")
    cfg = get_settings()
    minio_info = minio_service.check_connection()
    return SystemHealth(
        status="ok",
        ffmpeg_available=bool(ffmpeg_path),
        ffmpeg_path=ffmpeg_path,
        yt_dlp_version=str(ytdlp_ver),
        ytmusicapi_version=str(ytm_ver),
        storage_backend=cfg.get("storage_backend", "minio"),
        minio_configured=bool(minio_info["configured"]),
        minio_connected=bool(minio_info["connected"]),
        minio_endpoint=minio_info["endpoint"],
        minio_console_url=minio_info["console_url"],
        minio_bucket=minio_info["bucket"],
        minio_error=minio_info["error"],
    )


@router.get("/system/network", response_model=NetworkInfo)
def get_network_info(request: Request) -> NetworkInfo:
    lan_ip = _detect_lan_ip()
    port = request.url.port or 8000
    return NetworkInfo(
        lan_ip=lan_ip,
        port=port,
        lan_url=f"http://{lan_ip}:{port}",
        localhost_url=f"http://127.0.0.1:{port}",
    )
