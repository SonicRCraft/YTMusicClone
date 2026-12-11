export type AudioFormat = "mp3" | "m4a" | "opus" | "flac";
export type OutputMode = "local" | "browser";
export type StorageBackend = "minio" | "local";

export interface AuthStatus {
  connected: boolean;
  mode: "account" | "guest";
  auth_method: "google_oauth" | "cookies" | "guest";
  expired: boolean;
  account_name: string | null;
  account_handle: string | null;
  avatar_url: string | null;
  has_cookies_file: boolean;
  google_client_configured: boolean;
  error: string | null;
}

export interface GoogleOAuthConfigStatus {
  configured: boolean;
  client_id_preview: string | null;
}

export interface GoogleOAuthStartResponse {
  device_code: string;
  user_code: string;
  verification_url: string;
  verification_url_complete: string;
  expires_in: int_or_num;
  interval: number;
}

type int_or_num = number;

export interface GoogleOAuthPollResponse {
  status: "pending" | "authorized" | "failed";
  auth: AuthStatus | null;
  error: string | null;
}

export interface NetworkInfo {
  lan_ip: string;
  port: number;
  lan_url: string;
  localhost_url: string;
}

export interface PlayableTrack {
  video_id: string;
  title: string;
  artist: string;
  album?: string | null;
  duration?: string | null;
  thumbnail_url?: string | null;
  download_id?: string | null;
}

export type UpNextMoodId = "all" | "familiar" | "discover" | "chill" | "energetic";

export interface TrackItem {
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  album_id: string | null;
  album_artist: string | null;
  track_number: number | null;
  release_year: string | null;
  duration: string | null;
  thumbnail_url: string | null;
  is_explicit: boolean;
  is_downloaded: boolean;
}

export interface AlbumSummary {
  browse_id: string;
  title: string;
  artist: string;
  year: string | null;
  thumbnail_url: string | null;
  album_type: string | null;
}

export interface ArtistSummary {
  channel_id: string;
  name: string;
  subscribers: string | null;
  thumbnail_url: string | null;
}

export interface PlaylistSummary {
  playlist_id: string;
  title: string;
  author: string | null;
  track_count: number | null;
  thumbnail_url: string | null;
  privacy: string | null;
}

export interface SearchResponse {
  query: string;
  filter: string;
  songs: TrackItem[];
  albums: AlbumSummary[];
  artists: ArtistSummary[];
  playlists: PlaylistSummary[];
}

export interface AlbumDetail {
  browse_id: string;
  title: string;
  artist: string;
  year: string | null;
  track_count: number;
  duration: string | null;
  thumbnail_url: string | null;
  description: string | null;
  tracks: TrackItem[];
}

export interface PlaylistDetail {
  playlist_id: string;
  title: string;
  author: string | null;
  track_count: number;
  duration: string | null;
  thumbnail_url: string | null;
  description: string | null;
  tracks: TrackItem[];
}

export interface ArtistDetail {
  channel_id: string;
  name: string;
  description: string | null;
  subscribers: string | null;
  thumbnail_url: string | null;
  top_songs: TrackItem[];
  albums: AlbumSummary[];
  singles: AlbumSummary[];
}

export type DownloadStatus =
  | "queued"
  | "downloading"
  | "converting"
  | "tagging"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled";

export interface DownloadJob {
  id: string;
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  album_artist: string | null;
  track_number: number | null;
  release_year: string | null;
  duration: string | null;
  thumbnail_url: string | null;
  output_format: AudioFormat | string;
  bitrate: string;
  status: DownloadStatus;
  progress: number;
  speed: string | null;
  eta: string | null;
  file_path: string | null;
  file_size: number | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface BatchEnqueueResponse {
  enqueued: DownloadJob[];
  skipped_count: number;
}

export interface SettingsModel {
  output_format: AudioFormat;
  bitrate: string;
  storage_backend: StorageBackend;
  download_dir: string;
  filename_template: string;
  max_concurrent: number;
  skip_duplicates: boolean;
  embed_lyrics: boolean;
  output_mode: OutputMode;
}

export interface SystemHealth {
  status: string;
  ffmpeg_available: boolean;
  ffmpeg_path: string | null;
  yt_dlp_version: string;
  ytmusicapi_version: string;
  storage_backend: StorageBackend;
  minio_configured: boolean;
  minio_connected: boolean;
  minio_endpoint: string | null;
  minio_console_url: string | null;
  minio_bucket: string | null;
  minio_error: string | null;
}

export interface MoodChip {
  label: string;
  params: string | null;
  query: string;
}

export interface HomeCardItem {
  kind: "song" | "album" | "playlist" | "artist";
  id: string;
  title: string;
  subtitle: string;
  thumbnail_url: string | null;
  track: TrackItem | null;
}

export interface HomeShelf {
  id: string;
  title: string;
  subtitle: string | null;
  layout: "wide_cards" | "square_cards" | "song_grid";
  items: HomeCardItem[];
}

export interface HomeFeedResponse {
  personalized_source: "ytm_cookies" | "google_oauth" | "guest";
  moods: MoodChip[];
  listen_again: TrackItem[];
  quick_picks: TrackItem[];
  forgotten_favorites: TrackItem[];
  shelves: HomeShelf[];
}

export interface MoodFeedResponse {
  label: string;
  songs: TrackItem[];
  playlists: PlaylistSummary[];
}

export type RepeatMode = "off" | "all" | "one";

export interface TrackLyricsResponse {
  video_id: string;
  lyrics: string | null;
}

export interface TrackRadioResponse {
  video_id: string;
  tracks: TrackItem[];
}

export interface OfflineTrackMeta {
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: string | null;
  thumbnail_url: string | null;
  thumbnail_data_url: string | null;
  lyrics: string | null;
  mime_type: string;
  size_bytes: number;
  download_id: string | null;
  saved_at: string;
  is_favorite: boolean;
}

export interface OfflinePlaylist {
  id: string;
  name: string;
  track_ids: string[];
  created_at: string;
  updated_at: string;
}

export type RouteView =
  | { name: "home" }
  | { name: "search" }
  | { name: "liked" }
  | { name: "playlists" }
  | { name: "offline" }
  | { name: "album"; id: string }
  | { name: "playlist"; id: string }
  | { name: "artist"; id: string }
  | { name: "history" }
  | { name: "settings" };
