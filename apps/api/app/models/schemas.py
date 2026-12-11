from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

AudioFormat = Literal["mp3", "m4a", "opus", "flac"]
OutputMode = Literal["local", "browser"]
StorageBackend = Literal["minio", "local"]


class AuthStatus(BaseModel):
    connected: bool
    mode: Literal["account", "guest"]
    auth_method: Literal["google_oauth", "cookies", "guest"] = "guest"
    expired: bool = False
    account_name: str | None = None
    account_handle: str | None = None
    avatar_url: str | None = None
    has_cookies_file: bool = False
    google_client_configured: bool = False
    error: str | None = None


class GoogleOAuthConfigStatus(BaseModel):
    configured: bool
    client_id_preview: str | None = None


class GoogleOAuthStartRequest(BaseModel):
    client_id: str | None = None
    client_secret: str | None = None


class GoogleOAuthStartResponse(BaseModel):
    device_code: str
    user_code: str
    verification_url: str
    verification_url_complete: str
    expires_in: int
    interval: int


class GoogleOAuthPollRequest(BaseModel):
    device_code: str = Field(..., min_length=4)


class GoogleOAuthPollResponse(BaseModel):
    status: Literal["pending", "authorized", "failed"]
    auth: AuthStatus | None = None
    error: str | None = None


class NetworkInfo(BaseModel):
    lan_ip: str
    port: int
    lan_url: str
    localhost_url: str


class AuthConnectCookiesRequest(BaseModel):
    cookies_txt: str = Field(..., min_length=10)


class AuthConnectHeadersRequest(BaseModel):
    raw_headers: str = Field(..., min_length=10)


class AuthImportBrowserRequest(BaseModel):
    browser: Literal["chrome", "edge", "firefox", "brave"]


class TrackItem(BaseModel):
    video_id: str
    title: str
    artist: str
    album: str | None = None
    album_id: str | None = None
    album_artist: str | None = None
    track_number: int | None = None
    release_year: str | None = None
    duration: str | None = None
    thumbnail_url: str | None = None
    is_explicit: bool = False
    is_downloaded: bool = False


class AlbumSummary(BaseModel):
    browse_id: str
    title: str
    artist: str
    year: str | None = None
    thumbnail_url: str | None = None
    album_type: str | None = None


class ArtistSummary(BaseModel):
    channel_id: str
    name: str
    subscribers: str | None = None
    thumbnail_url: str | None = None


class PlaylistSummary(BaseModel):
    playlist_id: str
    title: str
    author: str | None = None
    track_count: int | None = None
    thumbnail_url: str | None = None
    privacy: str | None = None


class SearchResponse(BaseModel):
    query: str
    filter: str
    songs: list[TrackItem] = Field(default_factory=list)
    albums: list[AlbumSummary] = Field(default_factory=list)
    artists: list[ArtistSummary] = Field(default_factory=list)
    playlists: list[PlaylistSummary] = Field(default_factory=list)


class AlbumDetail(BaseModel):
    browse_id: str
    title: str
    artist: str
    year: str | None = None
    track_count: int = 0
    duration: str | None = None
    thumbnail_url: str | None = None
    description: str | None = None
    tracks: list[TrackItem] = Field(default_factory=list)


class PlaylistDetail(BaseModel):
    playlist_id: str
    title: str
    author: str | None = None
    track_count: int = 0
    duration: str | None = None
    thumbnail_url: str | None = None
    description: str | None = None
    tracks: list[TrackItem] = Field(default_factory=list)


class ArtistDetail(BaseModel):
    channel_id: str
    name: str
    description: str | None = None
    subscribers: str | None = None
    thumbnail_url: str | None = None
    top_songs: list[TrackItem] = Field(default_factory=list)
    albums: list[AlbumSummary] = Field(default_factory=list)
    singles: list[AlbumSummary] = Field(default_factory=list)


class DownloadRequest(BaseModel):
    video_id: str = Field(..., min_length=5)
    title: str
    artist: str
    album: str | None = None
    album_artist: str | None = None
    track_number: int | None = None
    release_year: str | None = None
    duration: str | None = None
    thumbnail_url: str | None = None
    output_format: AudioFormat | None = None
    bitrate: str | None = None


class BatchDownloadRequest(BaseModel):
    tracks: list[DownloadRequest] = Field(..., min_length=1)
    output_format: AudioFormat | None = None
    bitrate: str | None = None
    skip_duplicates: bool | None = None


class DownloadJob(BaseModel):
    id: str
    video_id: str
    title: str
    artist: str
    album: str | None = None
    album_artist: str | None = None
    track_number: int | None = None
    release_year: str | None = None
    duration: str | None = None
    thumbnail_url: str | None = None
    output_format: str
    bitrate: str
    status: str
    progress: float = 0.0
    speed: str | None = None
    eta: str | None = None
    file_path: str | None = None
    file_size: int | None = None
    error_message: str | None = None
    created_at: str
    updated_at: str
    completed_at: str | None = None


class BatchEnqueueResponse(BaseModel):
    enqueued: list[DownloadJob]
    skipped_count: int = 0


class ZipExportRequest(BaseModel):
    download_ids: list[str] = Field(..., min_length=1)
    archive_name: str = "ytmusic-downloads.zip"


class SettingsModel(BaseModel):
    output_format: AudioFormat = "mp3"
    bitrate: str = "320"
    storage_backend: StorageBackend = "minio"
    download_dir: str
    filename_template: str = "{Artist}/{Album}/{Track} - {Title}"
    max_concurrent: int = Field(default=2, ge=1, le=3)
    skip_duplicates: bool = True
    embed_lyrics: bool = True
    output_mode: OutputMode = "local"


class SettingsUpdate(BaseModel):
    output_format: AudioFormat | None = None
    bitrate: str | None = None
    storage_backend: StorageBackend | None = None
    download_dir: str | None = None
    filename_template: str | None = None
    max_concurrent: int | None = Field(default=None, ge=1, le=3)
    skip_duplicates: bool | None = None
    embed_lyrics: bool | None = None
    output_mode: OutputMode | None = None


class SystemHealth(BaseModel):
    status: str
    ffmpeg_available: bool
    ffmpeg_path: str | None = None
    yt_dlp_version: str
    ytmusicapi_version: str
    storage_backend: StorageBackend = "minio"
    minio_configured: bool = False
    minio_connected: bool = False
    minio_endpoint: str | None = None
    minio_console_url: str | None = None
    minio_bucket: str | None = None
    minio_error: str | None = None


class MoodChip(BaseModel):
    label: str
    params: str | None = None
    query: str


class HomeCardItem(BaseModel):
    kind: Literal["song", "album", "playlist", "artist"]
    id: str
    title: str
    subtitle: str
    thumbnail_url: str | None = None
    track: TrackItem | None = None


class HomeShelf(BaseModel):
    id: str
    title: str
    subtitle: str | None = None
    layout: Literal["wide_cards", "square_cards", "song_grid"] = "square_cards"
    items: list[HomeCardItem] = Field(default_factory=list)


class HomeFeedResponse(BaseModel):
    personalized_source: Literal["ytm_cookies", "google_oauth", "guest"] = "guest"
    moods: list[MoodChip] = Field(default_factory=list)
    listen_again: list[TrackItem] = Field(default_factory=list)
    quick_picks: list[TrackItem] = Field(default_factory=list)
    forgotten_favorites: list[TrackItem] = Field(default_factory=list)
    shelves: list[HomeShelf] = Field(default_factory=list)


class MoodFeedResponse(BaseModel):
    label: str
    songs: list[TrackItem] = Field(default_factory=list)
    playlists: list[PlaylistSummary] = Field(default_factory=list)


class TrackLyricsResponse(BaseModel):
    video_id: str
    lyrics: str | None = None


class TrackRadioResponse(BaseModel):
    video_id: str
    tracks: list[TrackItem] = Field(default_factory=list)
