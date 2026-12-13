from __future__ import annotations

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ytmusicapi import YTMusic

from app.core import database as db
from app.core.database import get_completed_video_ids, list_downloads
from app.models.schemas import (
    AlbumDetail,
    AlbumSummary,
    ArtistDetail,
    ArtistSummary,
    HomeCardItem,
    HomeFeedResponse,
    HomeShelf,
    MoodChip,
    MoodFeedResponse,
    PlaylistDetail,
    PlaylistSummary,
    SearchResponse,
    TrackItem,
)
from app.services import google_youtube_api

ALLOWED_SEARCH_FILTERS = {"songs", "albums", "artists", "playlists"}

_HOME_CACHE: dict[str, tuple[float, HomeFeedResponse]] = {}
_HOME_LOCK = threading.Lock()
_MOODS_CACHE: dict[str, Any] = {"ts": 0.0, "moods": None}
_CACHE_TTL_SEC = 900.0

INDONESIAN_MOODS: list[tuple[str, str, str]] = [
    ("Bersantai", "Chill", "chill lo-fi acoustic"),
    ("Senang", "Feel good", "feel good upbeat music"),
    ("Mengisi energi", "Energize", "energize upbeat hits"),
    ("Tidur", "Sleep", "sleep relaxing music"),
    ("Sedih", "Sad", "lagu galau sedih"),
    ("Perjalanan", "Commute", "commute road trip songs"),
    ("Romansa", "Romance", "romantic love songs"),
    ("Pesta", "Party", "party dance hits"),
    ("Fokus", "Focus", "focus instrumental study"),
    ("Olahraga", "Workout", "workout gym music"),
]


def invalidate_home_cache(user_id: str | None = None) -> None:
    """Clear cached Home/Mood feeds when auth credentials or library change."""
    if user_id:
        _HOME_CACHE.pop(f"user:{user_id}", None)
        return
    _HOME_CACHE.clear()
    _MOODS_CACHE["ts"] = 0.0
    _MOODS_CACHE["moods"] = None


def upgrade_thumbnail_url(url: str | None, size: int = 1000) -> str | None:
    """Upgrade Googleusercontent/yt3 thumbnail dimensions for crisp cover art."""
    if not url:
        return None
    if "googleusercontent.com" in url or "ggpht.com" in url:
        upgraded = re.sub(r"=w\d+-h\d+[^&\s]*", f"=w{size}-h{size}-l90-rj", url)
        if upgraded != url:
            return upgraded
        upgraded = re.sub(r"=s\d+[^&\s]*", f"=s{size}", url)
        return upgraded
    return url


def _pick_thumbnail(thumbnails: list[dict[str, Any]] | None, upgrade_size: int = 300) -> str | None:
    if not thumbnails or not isinstance(thumbnails, list):
        return None
    best = max(thumbnails, key=lambda t: (t.get("width") or 0) * (t.get("height") or 0))
    return upgrade_thumbnail_url(best.get("url"), size=upgrade_size)


def _join_artists(artists: list[dict[str, Any]] | None) -> str:
    if not artists:
        return "Unknown Artist"
    names = [a.get("name", "").strip() for a in artists if isinstance(a, dict) and a.get("name")]
    return ", ".join(names) if names else "Unknown Artist"


def _normalize_track(
    item: dict[str, Any],
    *,
    downloaded_ids: set[str],
    default_album: str | None = None,
    default_album_id: str | None = None,
    default_album_artist: str | None = None,
    default_year: str | None = None,
    default_thumbnail: str | None = None,
    track_number: int | None = None,
) -> TrackItem | None:
    video_id = item.get("videoId")
    if not video_id:
        return None

    album_obj = item.get("album")
    album_name = default_album
    album_id = default_album_id
    if isinstance(album_obj, dict):
        album_name = album_obj.get("name") or album_name
        album_id = album_obj.get("id") or album_id
    elif isinstance(album_obj, str):
        album_name = album_obj

    artist_str = _join_artists(item.get("artists"))
    if artist_str == "Unknown Artist" and default_album_artist:
        artist_str = default_album_artist

    thumb = _pick_thumbnail(item.get("thumbnails") or item.get("thumbnail"), upgrade_size=600) or default_thumbnail
    t_num = track_number if track_number is not None else item.get("trackNumber")
    year = item.get("year") or default_year

    return TrackItem(
        video_id=video_id,
        title=item.get("title") or "Untitled",
        artist=artist_str,
        album=album_name,
        album_id=album_id,
        album_artist=default_album_artist or artist_str,
        track_number=int(t_num) if isinstance(t_num, int) or (isinstance(t_num, str) and t_num.isdigit()) else None,
        release_year=str(year) if year else None,
        duration=item.get("duration") or item.get("length"),
        thumbnail_url=thumb,
        is_explicit=bool(item.get("isExplicit")),
        is_downloaded=video_id in downloaded_ids,
    )


def _normalize_album_summary(item: dict[str, Any]) -> AlbumSummary | None:
    browse_id = item.get("browseId") or item.get("id")
    if not browse_id:
        return None
    artist_str = _join_artists(item.get("artists"))
    return AlbumSummary(
        browse_id=browse_id,
        title=item.get("title") or "Untitled Album",
        artist=artist_str,
        year=str(item.get("year")) if item.get("year") else None,
        thumbnail_url=_pick_thumbnail(item.get("thumbnails"), upgrade_size=600),
        album_type=item.get("type"),
    )


def _normalize_artist_summary(item: dict[str, Any]) -> ArtistSummary | None:
    channel_id = item.get("browseId") or item.get("channelId")
    if not channel_id:
        return None
    return ArtistSummary(
        channel_id=channel_id,
        name=item.get("artist") or item.get("name") or item.get("title") or "Unknown Artist",
        subscribers=item.get("subscribers"),
        thumbnail_url=_pick_thumbnail(item.get("thumbnails"), upgrade_size=600),
    )


def _normalize_playlist_summary(item: dict[str, Any]) -> PlaylistSummary | None:
    playlist_id = item.get("playlistId") or item.get("browseId")
    if not playlist_id:
        return None
    if playlist_id.startswith("VL"):
        playlist_id = playlist_id[2:]
    author = item.get("author")
    if isinstance(author, list):
        author = _join_artists(author)
    elif isinstance(author, dict):
        author = author.get("name")
    count = item.get("itemCount") or item.get("count")
    try:
        track_count = int(str(count).split()[0]) if count is not None else None
    except (ValueError, IndexError):
        track_count = None
    return PlaylistSummary(
        playlist_id=playlist_id,
        title=item.get("title") or "Untitled Playlist",
        author=author,
        track_count=track_count,
        thumbnail_url=_pick_thumbnail(item.get("thumbnails"), upgrade_size=600),
        privacy=item.get("privacy"),
    )


def search_catalog(
    query: str,
    filter_name: str | None = None,
    limit: int = 30,
    user_id: str | None = None,
) -> SearchResponse:
    """Search YouTube Music catalog strictly excluding video items (audio/music only)."""
    normalized_filter = (filter_name or "").strip().lower() or None
    if normalized_filter == "all":
        normalized_filter = None
    if normalized_filter == "videos":
        raise ValueError("Filter 'videos' tidak didukung. Aplikasi ini khusus audio/lagu saja.")
    if normalized_filter and normalized_filter not in ALLOWED_SEARCH_FILTERS:
        raise ValueError(f"Filter pencarian tidak dikenal: {normalized_filter}")

    ytm = _get_public_ytm()
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    raw_results = ytm.search(query=query, filter=normalized_filter, limit=limit)

    songs: list[TrackItem] = []
    albums: list[AlbumSummary] = []
    artists: list[ArtistSummary] = []
    playlists: list[PlaylistSummary] = []

    for item in raw_results:
        if not isinstance(item, dict):
            continue
        rtype = (item.get("resultType") or "").lower()
        # Strictly exclude 'video' items even in unfiltered "All" searches
        if rtype == "video":
            continue

        if rtype == "song" or normalized_filter == "songs":
            track = _normalize_track(item, downloaded_ids=downloaded_ids)
            if track:
                songs.append(track)
        elif rtype == "album" or normalized_filter == "albums":
            album = _normalize_album_summary(item)
            if album:
                albums.append(album)
        elif rtype == "artist" or normalized_filter == "artists":
            artist = _normalize_artist_summary(item)
            if artist:
                artists.append(artist)
        elif rtype == "playlist" or normalized_filter == "playlists":
            playlist = _normalize_playlist_summary(item)
            if playlist:
                playlists.append(playlist)

    return SearchResponse(
        query=query,
        filter=normalized_filter or "all",
        songs=songs,
        albums=albums,
        artists=artists,
        playlists=playlists,
    )


def get_search_suggestions(query: str) -> list[str]:
    if not query.strip():
        return []
    ytm = _get_public_ytm()
    suggestions = ytm.get_search_suggestions(query)
    return [s for s in suggestions if isinstance(s, str)][:8]


def get_album_detail(browse_id: str, user_id: str | None = None) -> AlbumDetail:
    ytm = _get_public_ytm()
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    raw = ytm.get_album(browse_id)

    album_title = raw.get("title") or "Untitled Album"
    album_artist = _join_artists(raw.get("artists"))
    year = str(raw.get("year")) if raw.get("year") else None
    thumb = _pick_thumbnail(raw.get("thumbnails"), upgrade_size=600)

    tracks: list[TrackItem] = []
    for idx, t in enumerate(raw.get("tracks") or [], start=1):
        norm = _normalize_track(
            t,
            downloaded_ids=downloaded_ids,
            default_album=album_title,
            default_album_id=browse_id,
            default_album_artist=album_artist,
            default_year=year,
            default_thumbnail=thumb,
            track_number=idx,
        )
        if norm:
            tracks.append(norm)

    return AlbumDetail(
        browse_id=browse_id,
        title=album_title,
        artist=album_artist,
        year=year,
        track_count=len(tracks),
        duration=raw.get("duration"),
        thumbnail_url=thumb,
        description=raw.get("description"),
        tracks=tracks,
    )


def get_playlist_detail(
    playlist_id: str,
    limit: int = 300,
    user: dict[str, Any] | None = None,
) -> PlaylistDetail:
    user_id = str(user["id"]) if user else None
    downloaded_ids = get_completed_video_ids(user_id=user_id)

    if playlist_id.startswith("local-"):
        if not user_id:
            raise PermissionError("Silakan login untuk melihat playlist pribadi ini.")
        found = db.get_user_playlist(user_id, playlist_id)
        if not found:
            raise PermissionError("Playlist pribadi tidak ditemukan atau bukan milik Anda.")
        pl_row, track_rows = found
        tracks = [
            TrackItem(
                video_id=t["video_id"],
                title=t["title"],
                artist=t["artist"],
                album=t.get("album"),
                track_number=idx,
                duration=t.get("duration"),
                thumbnail_url=upgrade_thumbnail_url(t.get("thumbnail_url"), size=600),
                is_downloaded=t["video_id"] in downloaded_ids,
            )
            for idx, t in enumerate(track_rows, start=1)
        ]
        return PlaylistDetail(
            playlist_id=pl_row["id"],
            title=pl_row["title"],
            author=user.get("name") if user else "Koleksi Anda",
            track_count=len(tracks),
            thumbnail_url=pl_row.get("thumbnail_url") or (tracks[0].thumbnail_url if tracks else None),
            description=pl_row.get("description"),
            tracks=tracks,
        )

    ytm = _get_public_ytm()
    clean_id = playlist_id[2:] if playlist_id.startswith("VL") else playlist_id
    try:
        raw = ytm.get_playlist(clean_id, limit=limit)
    except Exception:
        if user and (user.get("google_access_token") or user.get("google_refresh_token")):
            return google_youtube_api.get_playlist_detail(clean_id, limit=limit, user=user)
        raise

    author_obj = raw.get("author")
    author = author_obj.get("name") if isinstance(author_obj, dict) else author_obj
    thumb = _pick_thumbnail(raw.get("thumbnails"), upgrade_size=600)

    tracks: list[TrackItem] = []
    for idx, t in enumerate(raw.get("tracks") or [], start=1):
        norm = _normalize_track(
            t,
            downloaded_ids=downloaded_ids,
            default_thumbnail=thumb,
            track_number=idx,
        )
        if norm:
            tracks.append(norm)

    return PlaylistDetail(
        playlist_id=clean_id,
        title=raw.get("title") or "Untitled Playlist",
        author=author,
        track_count=len(tracks),
        duration=raw.get("duration"),
        thumbnail_url=thumb,
        description=raw.get("description"),
        tracks=tracks,
    )


def get_artist_detail(channel_id: str, user_id: str | None = None) -> ArtistDetail:
    ytm = _get_public_ytm()
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    raw = ytm.get_artist(channel_id)

    artist_name = raw.get("name") or "Unknown Artist"
    thumb = _pick_thumbnail(raw.get("thumbnails"), upgrade_size=600)

    top_songs: list[TrackItem] = []
    songs_section = raw.get("songs") or {}
    for t in songs_section.get("results") or []:
        norm = _normalize_track(
            t,
            downloaded_ids=downloaded_ids,
            default_album_artist=artist_name,
        )
        if norm:
            top_songs.append(norm)

    albums: list[AlbumSummary] = []
    for a in (raw.get("albums") or {}).get("results") or []:
        norm = _normalize_album_summary(a)
        if norm:
            if norm.artist == "Unknown Artist":
                norm.artist = artist_name
            albums.append(norm)

    singles: list[AlbumSummary] = []
    for s in (raw.get("singles") or {}).get("results") or []:
        norm = _normalize_album_summary(s)
        if norm:
            if norm.artist == "Unknown Artist":
                norm.artist = artist_name
            singles.append(norm)

    return ArtistDetail(
        channel_id=channel_id,
        name=artist_name,
        description=raw.get("description"),
        subscribers=raw.get("subscribers"),
        thumbnail_url=thumb,
        top_songs=top_songs,
        albums=albums,
        singles=singles,
    )


def get_liked_songs(limit: int = 300, *, user: dict[str, Any]) -> PlaylistDetail:
    user_id = str(user["id"])
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    tracks: list[TrackItem] = []
    seen_ids: set[str] = set()

    for idx, row in enumerate(db.list_liked_tracks(user_id, limit=limit), start=1):
        vid = row["video_id"]
        if vid in seen_ids:
            continue
        seen_ids.add(vid)
        tracks.append(
            TrackItem(
                video_id=vid,
                title=row["title"],
                artist=row["artist"],
                album=row.get("album"),
                track_number=idx,
                duration=row.get("duration"),
                thumbnail_url=upgrade_thumbnail_url(row.get("thumbnail_url"), size=600),
                is_downloaded=vid in downloaded_ids,
            )
        )

    if user.get("google_access_token") or user.get("google_refresh_token"):
        try:
            g_liked = google_youtube_api.get_liked_songs(limit=min(limit, 200), user=user)
            for t in g_liked.tracks:
                if t.video_id in seen_ids:
                    continue
                seen_ids.add(t.video_id)
                tracks.append(t)
        except Exception:
            pass

    return PlaylistDetail(
        playlist_id="LM",
        title="Liked Songs",
        author=f"Koleksi {user.get('name') or 'Anda'}",
        track_count=len(tracks),
        thumbnail_url=tracks[0].thumbnail_url if tracks else None,
        description="Lagu-lagu yang Anda sukai secara pribadi.",
        tracks=tracks[:limit],
    )


def get_library_playlists(limit: int = 100, *, user: dict[str, Any]) -> list[PlaylistSummary]:
    user_id = str(user["id"])
    playlists: list[PlaylistSummary] = []

    for row in db.list_user_playlists(user_id):
        playlists.append(
            PlaylistSummary(
                playlist_id=row["id"],
                title=row["title"],
                author=user.get("name") or "Koleksi Anda",
                track_count=int(row.get("track_count") or 0),
                thumbnail_url=upgrade_thumbnail_url(row.get("resolved_thumbnail"), size=600),
                privacy="PRIVATE",
            )
        )

    if user.get("google_access_token") or user.get("google_refresh_token"):
        try:
            g_pls = google_youtube_api.get_my_playlists(limit=limit, user=user)
            playlists.extend(g_pls)
        except Exception:
            pass

    return playlists[:limit]


def get_library_albums(limit: int = 100, *, user: dict[str, Any]) -> list[AlbumSummary]:
    _ = (limit, user)
    return []


def get_track_lyrics(video_id: str) -> str | None:
    """Safely fetch song lyrics from YouTube Music when available."""
    try:
        ytm = _get_public_ytm()
        watch = ytm.get_watch_playlist(videoId=video_id)
        lyrics_id = watch.get("lyrics") if isinstance(watch, dict) else None
        if not lyrics_id:
            return None
        lyrics_data = ytm.get_lyrics(lyrics_id)
        if isinstance(lyrics_data, dict):
            text = lyrics_data.get("lyrics")
            return text.strip() if isinstance(text, str) and text.strip() else None
    except Exception:
        return None
    return None


def _get_public_ytm() -> YTMusic:
    return YTMusic(language="en", location="ID")


def _get_mood_chips() -> list[MoodChip]:
    now = time.monotonic()
    if _MOODS_CACHE["moods"] is not None and (now - _MOODS_CACHE["ts"]) < _CACHE_TTL_SEC:
        return _MOODS_CACHE["moods"]

    params_by_title: dict[str, str] = {}
    try:
        ytm = _get_public_ytm()
        cats = ytm.get_mood_categories()
        if isinstance(cats, dict):
            for group in cats.values():
                if not isinstance(group, list):
                    continue
                for m in group:
                    if isinstance(m, dict) and m.get("title") and m.get("params"):
                        params_by_title[str(m["title"]).strip().lower()] = str(m["params"])
    except Exception:
        pass

    chips = [
        MoodChip(
            label=label,
            params=params_by_title.get(yt_title.lower()),
            query=fallback_query,
        )
        for label, yt_title, fallback_query in INDONESIAN_MOODS
    ]
    _MOODS_CACHE["ts"] = now
    _MOODS_CACHE["moods"] = chips
    return chips


def _downloaded_tracks_list(limit: int = 16, user_id: str | None = None) -> list[TrackItem]:
    if not user_id:
        return []
    items: list[TrackItem] = []
    for row in list_downloads(user_id=user_id, status="completed", limit=limit):
        vid = row.get("video_id")
        if not vid:
            continue
        items.append(
            TrackItem(
                video_id=vid,
                title=row.get("title") or "Untitled",
                artist=row.get("artist") or "Unknown Artist",
                album=row.get("album"),
                album_artist=row.get("album_artist"),
                track_number=row.get("track_number"),
                release_year=row.get("release_year"),
                duration=row.get("duration"),
                thumbnail_url=upgrade_thumbnail_url(row.get("thumbnail_url"), size=600),
                is_downloaded=True,
            )
        )
    return items


def _refresh_downloaded_flags(resp: HomeFeedResponse, downloaded_ids: set[str]) -> HomeFeedResponse:
    for group in (resp.listen_again, resp.quick_picks, resp.forgotten_favorites):
        for t in group:
            t.is_downloaded = t.video_id in downloaded_ids
    for shelf in resp.shelves:
        for card in shelf.items:
            if card.track is not None:
                card.track.is_downloaded = card.track.video_id in downloaded_ids
    return resp


def _parse_home_sections_into_feed(
    raw_sections: list[dict[str, Any]],
    *,
    downloaded_ids: set[str],
    initial_listen: list[TrackItem],
) -> tuple[list[TrackItem], list[TrackItem], list[TrackItem], list[HomeShelf]]:
    listen_again: list[TrackItem] = list(initial_listen)
    seen_listen: set[str] = {t.video_id for t in listen_again}
    quick_picks: list[TrackItem] = []
    seen_quick: set[str] = set()
    forgotten_favorites: list[TrackItem] = []
    seen_forgotten: set[str] = set()
    shelves: list[HomeShelf] = []

    for idx, section in enumerate(raw_sections or []):
        if not isinstance(section, dict):
            continue
        sec_title = str(section.get("title") or "").strip()
        contents = section.get("contents") or []
        if not sec_title or not isinstance(contents, list):
            continue

        lower_title = sec_title.lower()
        is_listen_sec = any(k in lower_title for k in ("listen again", "dengarkan lagi"))
        is_quick_sec = any(k in lower_title for k in ("quick picks", "mix lagu", "song mixes"))
        is_forgotten_sec = any(k in lower_title for k in ("forgotten favorites", "favorit yang terlupakan"))

        cards: list[HomeCardItem] = []
        for item in contents:
            if not isinstance(item, dict):
                continue

            if item.get("videoId"):
                if (
                    item.get("views")
                    and not item.get("album")
                    and not (is_listen_sec or is_quick_sec or is_forgotten_sec or "song" in lower_title or "mix" in lower_title)
                ):
                    continue
                track = _normalize_track(item, downloaded_ids=downloaded_ids)
                if not track:
                    continue

                if is_listen_sec:
                    if track.video_id not in seen_listen and len(listen_again) < 16:
                        seen_listen.add(track.video_id)
                        listen_again.append(track)
                    continue
                if is_forgotten_sec:
                    if track.video_id not in seen_forgotten and len(forgotten_favorites) < 16:
                        seen_forgotten.add(track.video_id)
                        forgotten_favorites.append(track)
                    continue
                if is_quick_sec:
                    if track.video_id not in seen_quick and len(quick_picks) < 24:
                        seen_quick.add(track.video_id)
                        quick_picks.append(track)
                    continue

                if track.video_id not in seen_quick and len(quick_picks) < 24:
                    seen_quick.add(track.video_id)
                    quick_picks.append(track)
                cards.append(
                    HomeCardItem(
                        kind="song",
                        id=track.video_id,
                        title=track.title,
                        subtitle=track.artist,
                        thumbnail_url=track.thumbnail_url,
                        track=track,
                    )
                )
            elif item.get("playlistId"):
                pl = _normalize_playlist_summary(item)
                if pl:
                    cards.append(
                        HomeCardItem(
                            kind="playlist",
                            id=pl.playlist_id,
                            title=pl.title,
                            subtitle=pl.author or (f"{pl.track_count} lagu" if pl.track_count else "Playlist"),
                            thumbnail_url=pl.thumbnail_url,
                        )
                    )
            elif item.get("browseId"):
                bid = str(item["browseId"])
                if bid.startswith("UC"):
                    ar = _normalize_artist_summary(item)
                    if ar:
                        cards.append(
                            HomeCardItem(
                                kind="artist",
                                id=ar.channel_id,
                                title=ar.name,
                                subtitle=ar.subscribers or "Artist",
                                thumbnail_url=ar.thumbnail_url,
                            )
                        )
                else:
                    al = _normalize_album_summary(item)
                    if al:
                        sub_parts = [p for p in (al.album_type or "Album", al.artist) if p]
                        cards.append(
                            HomeCardItem(
                                kind="album",
                                id=al.browse_id,
                                title=al.title,
                                subtitle=" • ".join(sub_parts),
                                thumbnail_url=al.thumbnail_url,
                            )
                        )

        if cards:
            shelves.append(
                HomeShelf(
                    id=f"shelf-{idx}",
                    title=sec_title,
                    layout="square_cards",
                    items=cards[:15],
                )
            )

    return listen_again, quick_picks, forgotten_favorites, shelves


def _fetch_seed_radio_and_related(seed_video_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    ytm = _get_public_ytm()
    try:
        watch = ytm.get_watch_playlist(videoId=seed_video_id, radio=True, limit=14)
    except Exception:
        return [], []
    if not isinstance(watch, dict):
        return [], []
    radio_tracks = [t for t in (watch.get("tracks") or []) if isinstance(t, dict) and t.get("videoId") != seed_video_id]
    rel_sections: list[dict[str, Any]] = []
    related_id = watch.get("related")
    if related_id:
        try:
            rel = ytm.get_song_related(related_id)
            if isinstance(rel, list):
                rel_sections = [s for s in rel if isinstance(s, dict)]
        except Exception:
            rel_sections = []
    return radio_tracks, rel_sections


def _history_rows_to_tracks(rows: list[dict[str, Any]], downloaded_ids: set[str]) -> list[TrackItem]:
    return [
        TrackItem(
            video_id=r["video_id"],
            title=r.get("title") or "Untitled",
            artist=r.get("artist") or "Unknown Artist",
            album=r.get("album"),
            duration=r.get("duration"),
            thumbnail_url=upgrade_thumbnail_url(r.get("thumbnail_url"), size=600),
            is_downloaded=r["video_id"] in downloaded_ids,
        )
        for r in rows
        if r.get("video_id")
    ]


def _build_google_oauth_home(
    moods: list[MoodChip],
    downloaded_ids: set[str],
    user: dict[str, Any],
) -> HomeFeedResponse:
    """Build personalized YouTube Music Beranda seeded from user's top-played songs, likes & playlists."""
    user_id = str(user["id"])
    top_played = _history_rows_to_tracks(db.list_top_played_tracks(user_id, limit=16), downloaded_ids)
    recent_played = _history_rows_to_tracks(db.list_recent_played_tracks(user_id, limit=10), downloaded_ids)
    forgotten_played = _history_rows_to_tracks(db.list_forgotten_played_tracks(user_id, limit=10), downloaded_ids)

    lm_tracks: list[TrackItem] = []
    try:
        lm_tracks = get_liked_songs(limit=30, user=user).tracks
    except Exception:
        lm_tracks = []

    playlist_tracks: list[TrackItem] = []
    try:
        my_pls = get_library_playlists(limit=8, user=user)
        non_empty = [p for p in my_pls if (p.track_count or 0) > 0 and p.playlist_id != "LM"][:2]
        for pl in non_empty:
            try:
                detail = get_playlist_detail(pl.playlist_id, limit=15, user=user)
                playlist_tracks.extend(detail.tracks)
            except Exception:
                continue
    except Exception:
        pass

    dl_tracks = _downloaded_tracks_list(limit=12, user_id=user_id)

    # 1. Dengarkan lagi: prioritize most-played & recently-played songs, then likes/playlists/downloads
    listen_again: list[TrackItem] = []
    seen_listen: set[str] = set()
    for t in [*top_played[:8], *recent_played[:6], *lm_tracks[:6], *playlist_tracks[:4], *dl_tracks[:4]]:
        if t.video_id in seen_listen:
            continue
        seen_listen.add(t.video_id)
        listen_again.append(t)
        if len(listen_again) >= 14:
            break

    # 2. Pick up to 4 diverse seeds prioritizing user's most-listened songs first
    seeds: list[str] = []
    for candidate_pool in (top_played[:4], lm_tracks[:3], playlist_tracks[:3], dl_tracks[:3]):
        for t in candidate_pool:
            if t.video_id not in seeds:
                seeds.append(t.video_id)
                break
    for t in [*top_played, *lm_tracks, *playlist_tracks, *dl_tracks]:
        if len(seeds) >= 4:
            break
        if t.video_id not in seeds:
            seeds.append(t.video_id)

    seed_results: list[tuple[list[dict[str, Any]], list[dict[str, Any]]]] = []
    if seeds:
        with ThreadPoolExecutor(max_workers=min(4, len(seeds))) as pool:
            seed_results = list(pool.map(_fetch_seed_radio_and_related, seeds))

    # 3. Mix lagu (interleave personalized radio tracks from all seeds)
    quick_picks: list[TrackItem] = []
    seen_quick: set[str] = set()
    seed_set = set(seeds)
    per_seed_tracks: list[list[TrackItem]] = []
    for raw_radio, _ in seed_results:
        normed: list[TrackItem] = []
        for item in raw_radio:
            tr = _normalize_track(item, downloaded_ids=downloaded_ids)
            if tr and tr.video_id not in seed_set:
                normed.append(tr)
        per_seed_tracks.append(normed)

    max_len = max((len(lst) for lst in per_seed_tracks), default=0)
    for pos in range(max_len):
        for lst in per_seed_tracks:
            if pos < len(lst):
                tr = lst[pos]
                if tr.video_id not in seen_quick:
                    seen_quick.add(tr.video_id)
                    quick_picks.append(tr)
                    if len(quick_picks) >= 24:
                        break
        if len(quick_picks) >= 24:
            break

    # 4. Personalized Shelves from get_song_related (Playlists, Albums, Similar Artists)
    rec_playlists: list[HomeCardItem] = []
    seen_pls: set[str] = set()
    rec_albums: list[HomeCardItem] = []
    seen_albums: set[str] = set()
    sim_artists: list[HomeCardItem] = []
    seen_artists: set[str] = set()

    for _, rel_sections in seed_results:
        for sec in rel_sections:
            title = str(sec.get("title") or "").lower()
            contents = sec.get("contents") or []
            if not isinstance(contents, list):
                continue

            for item in contents:
                if not isinstance(item, dict):
                    continue
                if "playlist" in title or item.get("playlistId"):
                    pl = _normalize_playlist_summary(item)
                    if pl and pl.playlist_id not in seen_pls:
                        seen_pls.add(pl.playlist_id)
                        rec_playlists.append(
                            HomeCardItem(
                                kind="playlist",
                                id=pl.playlist_id,
                                title=pl.title,
                                subtitle=pl.author or "Playlist Rekomendasi",
                                thumbnail_url=pl.thumbnail_url,
                            )
                        )
                elif "similar artist" in title or (item.get("browseId", "").startswith("UC")):
                    ar = _normalize_artist_summary(item)
                    if ar and ar.channel_id not in seen_artists:
                        seen_artists.add(ar.channel_id)
                        sim_artists.append(
                            HomeCardItem(
                                kind="artist",
                                id=ar.channel_id,
                                title=ar.name,
                                subtitle=ar.subscribers or "Artis Serupa",
                                thumbnail_url=ar.thumbnail_url,
                            )
                        )
                elif item.get("browseId"):
                    al = _normalize_album_summary(item)
                    if al and not al.browse_id.startswith("UC") and al.browse_id not in seen_albums:
                        seen_albums.add(al.browse_id)
                        rec_albums.append(
                            HomeCardItem(
                                kind="album",
                                id=al.browse_id,
                                title=al.title,
                                subtitle=al.artist,
                                thumbnail_url=al.thumbnail_url,
                            )
                        )

    shelves: list[HomeShelf] = []
    if rec_playlists:
        shelves.append(
            HomeShelf(
                id="personalized-playlists",
                title="Playlist rekomendasi untuk kamu",
                layout="square_cards",
                items=rec_playlists[:15],
            )
        )
    if rec_albums:
        shelves.append(
            HomeShelf(
                id="personalized-albums",
                title="Album & rilisan terkait",
                layout="square_cards",
                items=rec_albums[:15],
            )
        )
    if sim_artists:
        shelves.append(
            HomeShelf(
                id="similar-artists",
                title="Artis serupa dengan seleramu",
                layout="square_cards",
                items=sim_artists[:15],
            )
        )

    # 5. Favorit yang terlupakan (older frequently-played or library tracks not in listen_again)
    forgotten: list[TrackItem] = []
    seen_forg: set[str] = set()
    for t in [*forgotten_played, *reversed(playlist_tracks), *reversed(lm_tracks), *reversed(dl_tracks)]:
        if t.video_id in seen_listen or t.video_id in seen_forg:
            continue
        seen_forg.add(t.video_id)
        forgotten.append(t)
        if len(forgotten) >= 12:
            break

    return HomeFeedResponse(
        personalized_source="google_oauth",
        moods=moods,
        listen_again=listen_again[:14],
        quick_picks=quick_picks[:24],
        forgotten_favorites=forgotten,
        shelves=shelves,
    )


def get_home_feed(
    force_refresh: bool = False,
    user: dict[str, Any] | None = None,
) -> HomeFeedResponse:
    """Build YouTube Music-style Home feed per user (Google OAuth / Email user / Guest)."""
    user_id = str(user["id"]) if user else None
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    has_google = bool(user and (user.get("google_access_token") or user.get("google_refresh_token")))
    cache_key = f"user:{user_id}" if user_id else "guest"

    now = time.monotonic()
    cached = _HOME_CACHE.get(cache_key)
    if not force_refresh and cached is not None and (now - cached[0]) < _CACHE_TTL_SEC:
        return _refresh_downloaded_flags(cached[1], downloaded_ids)

    moods = _get_mood_chips()

    if user is not None and (
        has_google
        or db.list_top_played_tracks(user_id or "", limit=1)
        or db.list_liked_tracks(user_id or "", limit=1)
        or downloaded_ids
    ):
        resp = _build_google_oauth_home(moods, downloaded_ids, user=user)
    else:
        with _HOME_LOCK:
            cached_again = _HOME_CACHE.get(cache_key)
            if not force_refresh and cached_again is not None and (time.monotonic() - cached_again[0]) < _CACHE_TTL_SEC:
                return _refresh_downloaded_flags(cached_again[1], downloaded_ids)
            pub_ytm = _get_public_ytm()
            try:
                raw_home = pub_ytm.get_home(limit=3)
            except Exception:
                raw_home = []
            dl_initial = _downloaded_tracks_list(limit=8, user_id=user_id)
            listen_again, quick_picks, forgotten, shelves = _parse_home_sections_into_feed(
                raw_home if isinstance(raw_home, list) else [],
                downloaded_ids=downloaded_ids,
                initial_listen=dl_initial,
            )
            if len(listen_again) < 8:
                for tr in quick_picks:
                    if tr.video_id not in {t.video_id for t in listen_again}:
                        listen_again.append(tr)
                        if len(listen_again) >= 10:
                            break
            resp = HomeFeedResponse(
                personalized_source="guest",
                moods=moods,
                listen_again=listen_again[:12],
                quick_picks=quick_picks[:16],
                forgotten_favorites=forgotten[:10],
                shelves=shelves[:4],
            )

    _HOME_CACHE[cache_key] = (time.monotonic(), resp)
    return resp


def warm_guest_home_cache() -> None:
    """Pre-warm the guest home cache in the background on startup."""
    try:
        get_home_feed(force_refresh=False, user=None)
    except Exception:
        pass


def get_mood_feed(label: str, params: str | None = None, query: str | None = None) -> MoodFeedResponse:
    """Fetch songs and playlists for a selected Mood chip."""
    playlists: list[PlaylistSummary] = []
    if params:
        try:
            ytm = _get_public_ytm()
            raw_pls = ytm.get_mood_playlists(params)
            for item in raw_pls or []:
                if isinstance(item, dict):
                    norm = _normalize_playlist_summary(item)
                    if norm:
                        playlists.append(norm)
        except Exception:
            pass

    search_q = (query or label).strip()
    song_res = search_catalog(query=search_q, filter_name="songs", limit=18)
    if not playlists:
        pl_res = search_catalog(query=search_q, filter_name="playlists", limit=10)
        playlists = pl_res.playlists

    return MoodFeedResponse(
        label=label,
        songs=song_res.songs,
        playlists=playlists[:12],
    )


def get_track_radio(
    video_id: str,
    limit: int = 20,
    mood: str | None = None,
    exclude_ids: set[str] | None = None,
    user_id: str | None = None,
) -> list[TrackItem]:
    """Fetch related / Up-Next Radio tracks from YouTube Music watch playlist."""
    ytm = _get_public_ytm()
    downloaded_ids = get_completed_video_ids(user_id=user_id)
    seen: set[str] = {video_id}
    if exclude_ids:
        seen.update(item.strip() for item in exclude_ids if item and item.strip())

    fetch_limit = min(max(limit + len(seen) + 5, 25), 50)
    watch = ytm.get_watch_playlist(videoId=video_id, radio=True, limit=fetch_limit)
    raw_items = (watch.get("tracks") or []) if isinstance(watch, dict) else []

    seed_artist = ""
    if raw_items and isinstance(raw_items[0], dict):
        artists = raw_items[0].get("artists") or []
        if isinstance(artists, list) and artists and isinstance(artists[0], dict):
            seed_artist = str(artists[0].get("name") or "").strip()

    radio_tracks: list[TrackItem] = []
    local_seen = set(seen)
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        vid = item.get("videoId")
        if not vid or vid in local_seen:
            continue
        local_seen.add(vid)
        norm = _normalize_track(item, downloaded_ids=downloaded_ids)
        if norm:
            radio_tracks.append(norm)

    normalized_mood = (mood or "").strip().lower()
    if normalized_mood in {"familiar", "discover", "chill", "energetic"}:
        extra_tracks: list[TrackItem] = []
        mood_queries = {
            "familiar": f"{seed_artist} top hits" if seed_artist else "top hits music",
            "discover": f"{seed_artist} mix indie similar" if seed_artist else "new indie music mix",
            "chill": f"{seed_artist} chill acoustic" if seed_artist else "chill acoustic music",
            "energetic": f"{seed_artist} energetic remix upbeat" if seed_artist else "energetic upbeat hits",
        }
        try:
            searched = search_catalog(mood_queries[normalized_mood], filter_type="songs", limit=limit)
            for track in searched.get("songs", []):
                if track.video_id not in seen:
                    extra_tracks.append(track)
        except Exception:
            extra_tracks = []

        ordered_base = list(radio_tracks)
        if normalized_mood == "discover" and len(ordered_base) > 3:
            ordered_base = ordered_base[len(ordered_base) // 2 :] + ordered_base[: len(ordered_base) // 2]

        merged: list[TrackItem] = []
        merged_ids = set(seen)
        for track in extra_tracks + ordered_base:
            if track.video_id in merged_ids:
                continue
            merged_ids.add(track.video_id)
            merged.append(track)
            if len(merged) >= limit:
                break
        return merged

    return radio_tracks[:limit]
