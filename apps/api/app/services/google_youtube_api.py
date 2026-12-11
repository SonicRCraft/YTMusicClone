from __future__ import annotations

import json
import re
import time
from typing import Any

import httpx
from ytmusicapi import OAuthCredentials

from app.core.database import get_completed_video_ids
from app.models.schemas import PlaylistDetail, PlaylistSummary, TrackItem

YOUTUBE_DATA_API_BASE = "https://www.googleapis.com/youtube/v3"
ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def parse_iso8601_duration(iso: str | None) -> str | None:
    """Convert ISO-8601 duration (e.g. PT3M45S) into human M:SS / H:MM:SS string."""
    if not iso:
        return None
    match = ISO_DURATION_RE.match(iso.strip())
    if not match:
        return None
    hours = int(match.group(1) or 0)
    mins = int(match.group(2) or 0)
    secs = int(match.group(3) or 0)
    if hours > 0:
        return f"{hours}:{mins:02d}:{secs:02d}"
    return f"{mins}:{secs:02d}"


def clean_artist_name(channel_title: str | None) -> str:
    """Strip auto-generated ' - Topic' suffix from YouTube Music artist channels."""
    title = (channel_title or "").strip()
    if title.endswith(" - Topic"):
        title = title[: -len(" - Topic")].strip()
    return title or "Unknown Artist"


def _pick_best_thumbnail(thumbnails: dict[str, Any] | None) -> str | None:
    if not isinstance(thumbnails, dict):
        return None
    for key in ("maxres", "standard", "high", "medium", "default"):
        entry = thumbnails.get(key)
        if isinstance(entry, dict) and entry.get("url"):
            return str(entry["url"])
    return None


def get_valid_access_token(force_refresh: bool = False) -> str:
    """Read Google OAuth token from data/auth/oauth.json and refresh automatically if expiring."""
    from app.services import auth_service

    if not auth_service.OAUTH_JSON_PATH.exists():
        raise PermissionError("Token Google OAuth tidak ditemukan. Silakan login ulang.")

    token_data = json.loads(auth_service.OAUTH_JSON_PATH.read_text(encoding="utf-8"))
    access_token = str(token_data.get("access_token") or "")
    refresh_token = str(token_data.get("refresh_token") or "")
    expires_at = int(token_data.get("expires_at") or 0)

    if force_refresh or not access_token or time.time() >= (expires_at - 60):
        creds = auth_service.load_google_client_credentials()
        if not creds or not refresh_token:
            if access_token and not force_refresh:
                return access_token
            raise PermissionError("Refresh token Google OAuth tidak tersedia. Silakan login ulang.")

        cid, csec = creds
        fresh = OAuthCredentials(client_id=cid, client_secret=csec).refresh_token(refresh_token)
        if not isinstance(fresh, dict) or "access_token" not in fresh:
            raise PermissionError(f"Gagal memperbarui token Google: {fresh}")

        token_data["access_token"] = fresh["access_token"]
        token_data["expires_at"] = int(time.time()) + int(fresh.get("expires_in", 3600))
        if fresh.get("refresh_token"):
            token_data["refresh_token"] = fresh["refresh_token"]
        auth_service.OAUTH_JSON_PATH.write_text(json.dumps(token_data, indent=2), encoding="utf-8")
        access_token = str(token_data["access_token"])

    return access_token


def _yt_v3_get(endpoint: str, params: dict[str, Any]) -> dict[str, Any]:
    url = f"{YOUTUBE_DATA_API_BASE}/{endpoint.lstrip('/')}"
    token = get_valid_access_token(force_refresh=False)

    with httpx.Client(timeout=15.0) as client:
        resp = client.get(url, params=params, headers={"Authorization": f"Bearer {token}"})
        if resp.status_code == 401:
            token = get_valid_access_token(force_refresh=True)
            resp = client.get(url, params=params, headers={"Authorization": f"Bearer {token}"})

    if resp.status_code >= 400:
        try:
            err_json = resp.json()
            msg = err_json.get("error", {}).get("message") or resp.text
        except Exception:
            msg = resp.text
        raise RuntimeError(f"YouTube Data API v3 error ({resp.status_code}): {msg}")

    return resp.json()


def get_account_info() -> dict[str, str | None]:
    data = _yt_v3_get("channels", {"part": "snippet", "mine": "true"})
    items = data.get("items") or []
    if not items:
        return {
            "account_name": "Google Account",
            "account_handle": None,
            "avatar_url": None,
        }
    snippet = items[0].get("snippet") or {}
    return {
        "account_name": snippet.get("title") or "Google Account",
        "account_handle": snippet.get("customUrl"),
        "avatar_url": _pick_best_thumbnail(snippet.get("thumbnails")),
    }


def get_my_playlists(limit: int = 100) -> list[PlaylistSummary]:
    playlists: list[PlaylistSummary] = []
    page_token: str | None = None

    while len(playlists) < limit:
        params: dict[str, Any] = {
            "part": "snippet,contentDetails,status",
            "mine": "true",
            "maxResults": min(50, limit - len(playlists)),
        }
        if page_token:
            params["pageToken"] = page_token

        data = _yt_v3_get("playlists", params)
        for item in data.get("items") or []:
            pid = item.get("id")
            if not pid:
                continue
            snippet = item.get("snippet") or {}
            content = item.get("contentDetails") or {}
            status = item.get("status") or {}
            playlists.append(
                PlaylistSummary(
                    playlist_id=pid,
                    title=snippet.get("title") or "Untitled Playlist",
                    author=snippet.get("channelTitle"),
                    track_count=content.get("itemCount"),
                    thumbnail_url=_pick_best_thumbnail(snippet.get("thumbnails")),
                    privacy=status.get("privacyStatus"),
                )
            )

        page_token = data.get("nextPageToken")
        if not page_token:
            break

    return playlists


def _fetch_video_durations(video_ids: list[str]) -> dict[str, str]:
    durations: dict[str, str] = {}
    unique_ids = list(dict.fromkeys(v for v in video_ids if v))
    for i in range(0, len(unique_ids), 50):
        batch = unique_ids[i : i + 50]
        try:
            data = _yt_v3_get(
                "videos",
                {"part": "contentDetails", "id": ",".join(batch)},
            )
            for item in data.get("items") or []:
                vid = item.get("id")
                iso = (item.get("contentDetails") or {}).get("duration")
                parsed = parse_iso8601_duration(iso)
                if vid and parsed:
                    durations[vid] = parsed
        except Exception:
            continue
    return durations


def get_playlist_detail(playlist_id: str, limit: int = 300) -> PlaylistDetail:
    pl_meta = _yt_v3_get(
        "playlists",
        {"part": "snippet,contentDetails", "id": playlist_id},
    )
    pl_items = pl_meta.get("items") or []
    pl_snippet = pl_items[0].get("snippet", {}) if pl_items else {}

    raw_tracks: list[dict[str, Any]] = []
    page_token: str | None = None

    while len(raw_tracks) < limit:
        params: dict[str, Any] = {
            "part": "snippet,contentDetails",
            "playlistId": playlist_id,
            "maxResults": min(50, limit - len(raw_tracks)),
        }
        if page_token:
            params["pageToken"] = page_token

        data = _yt_v3_get("playlistItems", params)
        for item in data.get("items") or []:
            snippet = item.get("snippet") or {}
            res_id = snippet.get("resourceId") or {}
            video_id = res_id.get("videoId") or (item.get("contentDetails") or {}).get("videoId")
            title = snippet.get("title") or ""
            if not video_id or title in {"Deleted video", "Private video"}:
                continue
            raw_tracks.append(
                {
                    "video_id": video_id,
                    "title": title or "Untitled",
                    "artist": clean_artist_name(
                        snippet.get("videoOwnerChannelTitle") or snippet.get("channelTitle")
                    ),
                    "thumbnail_url": _pick_best_thumbnail(snippet.get("thumbnails")),
                }
            )

        page_token = data.get("nextPageToken")
        if not page_token:
            break

    durations = _fetch_video_durations([t["video_id"] for t in raw_tracks])
    downloaded_ids = get_completed_video_ids()

    tracks = [
        TrackItem(
            video_id=t["video_id"],
            title=t["title"],
            artist=t["artist"],
            track_number=idx,
            duration=durations.get(t["video_id"]),
            thumbnail_url=t["thumbnail_url"],
            is_downloaded=t["video_id"] in downloaded_ids,
        )
        for idx, t in enumerate(raw_tracks, start=1)
    ]

    return PlaylistDetail(
        playlist_id=playlist_id,
        title=pl_snippet.get("title") or "Untitled Playlist",
        author=pl_snippet.get("channelTitle"),
        track_count=len(tracks),
        thumbnail_url=_pick_best_thumbnail(pl_snippet.get("thumbnails"))
        or (tracks[0].thumbnail_url if tracks else None),
        description=pl_snippet.get("description"),
        tracks=tracks,
    )


def _get_music_rated_fallback(limit: int = 200) -> list[TrackItem]:
    """Fallback: fetch liked items filtered strictly to YouTube Music categoryId='10'."""
    downloaded_ids = get_completed_video_ids()
    tracks: list[TrackItem] = []
    page_token: str | None = None

    while len(tracks) < limit:
        params: dict[str, Any] = {
            "part": "snippet,contentDetails",
            "myRating": "like",
            "maxResults": 50,
        }
        if page_token:
            params["pageToken"] = page_token

        data = _yt_v3_get("videos", params)
        for item in data.get("items") or []:
            vid = item.get("id")
            if not vid:
                continue
            snippet = item.get("snippet") or {}
            if snippet.get("categoryId") != "10":
                continue
            content = item.get("contentDetails") or {}
            tracks.append(
                TrackItem(
                    video_id=vid,
                    title=snippet.get("title") or "Untitled",
                    artist=clean_artist_name(snippet.get("channelTitle")),
                    track_number=len(tracks) + 1,
                    duration=parse_iso8601_duration(content.get("duration")),
                    thumbnail_url=_pick_best_thumbnail(snippet.get("thumbnails")),
                    is_downloaded=vid in downloaded_ids,
                )
            )
            if len(tracks) >= limit:
                break

        page_token = data.get("nextPageToken")
        if not page_token:
            break

    return tracks


def get_liked_songs(limit: int = 200) -> PlaylistDetail:
    """Fetch user's YouTube Music Liked Music ('LM') playlist via YouTube Data API v3."""
    tracks: list[TrackItem] = []
    thumb: str | None = None

    try:
        lm_detail = get_playlist_detail("LM", limit=limit)
        tracks = lm_detail.tracks
        thumb = lm_detail.thumbnail_url
    except Exception:
        tracks = []

    if not tracks:
        tracks = _get_music_rated_fallback(limit=limit)
        thumb = tracks[0].thumbnail_url if tracks else None

    return PlaylistDetail(
        playlist_id="LM",
        title="Liked Songs",
        author="YouTube Music — Liked Music",
        track_count=len(tracks),
        thumbnail_url=thumb,
        description="Lagu-lagu yang Anda sukai di YouTube Music.",
        tracks=tracks,
    )
