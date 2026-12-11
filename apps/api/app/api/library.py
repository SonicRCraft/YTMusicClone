from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.models.schemas import AlbumSummary, PlaylistDetail, PlaylistSummary
from app.services import ytmusic_service

router = APIRouter(prefix="/api/library", tags=["library"])


@router.get("/liked", response_model=PlaylistDetail)
def get_liked_songs(limit: int = Query(default=300, ge=1, le=1000)) -> PlaylistDetail:
    try:
        return ytmusic_service.get_liked_songs(limit=limit)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil Liked Songs: {exc}") from exc


@router.get("/playlists", response_model=list[PlaylistSummary])
def get_my_playlists(limit: int = Query(default=100, ge=1, le=300)) -> list[PlaylistSummary]:
    try:
        return ytmusic_service.get_library_playlists(limit=limit)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil daftar playlist: {exc}") from exc


@router.get("/albums", response_model=list[AlbumSummary])
def get_my_albums(limit: int = Query(default=100, ge=1, le=300)) -> list[AlbumSummary]:
    try:
        return ytmusic_service.get_library_albums(limit=limit)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil daftar album: {exc}") from exc
