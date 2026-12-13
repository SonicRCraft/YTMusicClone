from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core import database as db
from app.models.schemas import (
    AlbumSummary,
    CreatePlaylistRequest,
    PlaylistDetail,
    PlaylistSummary,
    TrackItem,
    UserTrackPayload,
)
from app.services import auth_service, ytmusic_service

router = APIRouter(prefix="/api/library", tags=["library"])


@router.get("/liked", response_model=PlaylistDetail)
def get_liked_songs(
    limit: int = Query(default=300, ge=1, le=1000),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> PlaylistDetail:
    try:
        return ytmusic_service.get_liked_songs(limit=limit, user=user)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil Liked Songs: {exc}") from exc


@router.post("/liked")
def like_track(
    payload: UserTrackPayload,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    db.add_liked_track(user["id"], payload.model_dump())
    ytmusic_service.invalidate_home_cache(user["id"])
    return {"ok": True}


@router.delete("/liked/{video_id}")
def unlike_track(
    video_id: str,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    removed = db.remove_liked_track(user["id"], video_id)
    ytmusic_service.invalidate_home_cache(user["id"])
    return {"ok": removed}


@router.get("/playlists", response_model=list[PlaylistSummary])
def get_my_playlists(
    limit: int = Query(default=100, ge=1, le=300),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> list[PlaylistSummary]:
    try:
        return ytmusic_service.get_library_playlists(limit=limit, user=user)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil daftar playlist: {exc}") from exc


@router.post("/playlists", response_model=PlaylistSummary)
def create_playlist(
    payload: CreatePlaylistRequest,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> PlaylistSummary:
    row = db.create_user_playlist(user["id"], payload.title, description=payload.description)
    return PlaylistSummary(
        playlist_id=row["id"],
        title=row["title"],
        author=user.get("name") or "Koleksi Anda",
        track_count=0,
        thumbnail_url=row.get("thumbnail_url"),
        privacy="PRIVATE",
    )


@router.delete("/playlists/{playlist_id}")
def delete_playlist(
    playlist_id: str,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    ok = db.delete_user_playlist(user["id"], playlist_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Playlist tidak ditemukan.")
    return {"ok": True}


@router.post("/playlists/{playlist_id}/tracks")
def add_track_to_playlist(
    playlist_id: str,
    payload: UserTrackPayload,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    ok = db.add_track_to_user_playlist(user["id"], playlist_id, payload.model_dump())
    if not ok:
        raise HTTPException(status_code=404, detail="Playlist tidak ditemukan.")
    return {"ok": True}


@router.delete("/playlists/{playlist_id}/tracks/{video_id}")
def remove_track_from_playlist(
    playlist_id: str,
    video_id: str,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, bool]:
    ok = db.remove_track_from_user_playlist(user["id"], playlist_id, video_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Lagu atau playlist tidak ditemukan.")
    return {"ok": True}


@router.post("/history/play")
def record_track_play(
    payload: UserTrackPayload,
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> dict[str, Any]:
    count = db.record_play_event(user["id"], payload.model_dump())
    ytmusic_service.invalidate_home_cache(user["id"])
    return {"ok": True, "play_count": count}


@router.get("/history/top", response_model=list[TrackItem])
def get_top_played(
    limit: int = Query(default=20, ge=1, le=100),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> list[TrackItem]:
    downloaded_ids = db.get_completed_video_ids(user_id=user["id"])
    rows = db.list_top_played_tracks(user["id"], limit=limit)
    return [
        TrackItem(
            video_id=r["video_id"],
            title=r["title"],
            artist=r["artist"],
            album=r.get("album"),
            duration=r.get("duration"),
            thumbnail_url=ytmusic_service.upgrade_thumbnail_url(r.get("thumbnail_url"), size=600),
            is_downloaded=r["video_id"] in downloaded_ids,
        )
        for r in rows
    ]


@router.get("/albums", response_model=list[AlbumSummary])
def get_my_albums(
    limit: int = Query(default=100, ge=1, le=300),
    user: dict[str, Any] = Depends(auth_service.require_current_user),
) -> list[AlbumSummary]:
    try:
        return ytmusic_service.get_library_albums(limit=limit, user=user)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil daftar album: {exc}") from exc
