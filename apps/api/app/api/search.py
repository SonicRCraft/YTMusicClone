from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.models.schemas import (
    AlbumDetail,
    ArtistDetail,
    HomeFeedResponse,
    MoodFeedResponse,
    PlaylistDetail,
    SearchResponse,
    TrackLyricsResponse,
    TrackRadioResponse,
)
from app.services import auth_service, ytmusic_service

router = APIRouter(prefix="/api", tags=["search"])


@router.get("/home", response_model=HomeFeedResponse)
def get_home_feed(
    refresh: bool = Query(default=False),
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> HomeFeedResponse:
    try:
        return ytmusic_service.get_home_feed(force_refresh=refresh, user=user)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat Beranda YouTube Music: {exc}") from exc


@router.get("/moods", response_model=MoodFeedResponse)
def get_mood_feed(
    label: str = Query(..., min_length=1),
    params: str | None = Query(default=None),
    query: str | None = Query(default=None),
) -> MoodFeedResponse:
    try:
        return ytmusic_service.get_mood_feed(label=label, params=params, query=query)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat mood '{label}': {exc}") from exc


@router.get("/search", response_model=SearchResponse)
def search_music(
    q: str = Query(..., min_length=1),
    filter: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=50),
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> SearchResponse:
    try:
        return ytmusic_service.search_catalog(
            query=q,
            filter_name=filter,
            limit=limit,
            user_id=user["id"] if user else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mencari di YouTube Music: {exc}") from exc


@router.get("/search/suggestions", response_model=list[str])
def search_suggestions(q: str = Query(..., min_length=1)) -> list[str]:
    try:
        return ytmusic_service.get_search_suggestions(q)
    except Exception:
        return []


@router.get("/browse/album/{browse_id}", response_model=AlbumDetail)
def browse_album(
    browse_id: str,
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> AlbumDetail:
    try:
        return ytmusic_service.get_album_detail(browse_id, user_id=user["id"] if user else None)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat detail album: {exc}") from exc


@router.get("/browse/playlist/{playlist_id}", response_model=PlaylistDetail)
def browse_playlist(
    playlist_id: str,
    limit: int = Query(default=300, ge=1, le=1000),
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> PlaylistDetail:
    try:
        return ytmusic_service.get_playlist_detail(playlist_id, limit=limit, user=user)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat detail playlist: {exc}") from exc


@router.get("/browse/artist/{channel_id}", response_model=ArtistDetail)
def browse_artist(
    channel_id: str,
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> ArtistDetail:
    try:
        return ytmusic_service.get_artist_detail(channel_id, user_id=user["id"] if user else None)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat profil artis: {exc}") from exc


@router.get("/tracks/{video_id}/lyrics", response_model=TrackLyricsResponse)
def get_track_lyrics(video_id: str) -> TrackLyricsResponse:
    return TrackLyricsResponse(
        video_id=video_id,
        lyrics=ytmusic_service.get_track_lyrics(video_id),
    )


@router.get("/tracks/{video_id}/radio", response_model=TrackRadioResponse)
def get_track_radio(
    video_id: str,
    limit: int = Query(default=20, ge=1, le=50),
    mood: str | None = Query(default=None),
    exclude: str | None = Query(default=None),
    user: dict[str, Any] | None = Depends(auth_service.get_current_user),
) -> TrackRadioResponse:
    try:
        exclude_ids = {part.strip() for part in exclude.split(",") if part.strip()} if exclude else None
        tracks = ytmusic_service.get_track_radio(
            video_id,
            limit=limit,
            mood=mood,
            exclude_ids=exclude_ids,
            user_id=user["id"] if user else None,
        )
        return TrackRadioResponse(video_id=video_id, tracks=tracks)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memuat radio lagu serupa: {exc}") from exc
