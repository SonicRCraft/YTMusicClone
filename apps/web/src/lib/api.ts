import { apiUrl } from "./serverUrl";
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  AudioFormat,
  AuthSessionResponse,
  AuthStatus,
  BatchEnqueueResponse,
  DownloadJob,
  HomeFeedResponse,
  MoodFeedResponse,
  NetworkInfo,
  PlaylistDetail,
  PlaylistSummary,
  SearchResponse,
  SettingsModel,
  SystemHealth,
  TrackItem,
  TrackLyricsResponse,
  TrackRadioResponse,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) message = body.detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  // Auth
  getAuthStatus: () => request<AuthStatus>("/api/auth/status"),
  register: (payload: { name: string; email: string; password: string }) =>
    request<AuthSessionResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<AuthSessionResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () =>
    request<AuthStatus>("/api/auth/logout", {
      method: "POST",
    }),

  // Home, Moods, Search & Browse
  getHome: (refresh = false) =>
    request<HomeFeedResponse>(refresh ? "/api/home?refresh=true" : "/api/home"),
  getMoodFeed: (label: string, params?: string | null, query?: string | null) => {
    const sp = new URLSearchParams({ label });
    if (params) sp.set("params", params);
    if (query) sp.set("query", query);
    return request<MoodFeedResponse>(`/api/moods?${sp.toString()}`);
  },
  search: (q: string, filter: string = "all") => {
    const params = new URLSearchParams({ q });
    if (filter && filter !== "all") params.set("filter", filter);
    return request<SearchResponse>(`/api/search?${params.toString()}`);
  },
  suggestions: (q: string) => {
    const params = new URLSearchParams({ q });
    return request<string[]>(`/api/search/suggestions?${params.toString()}`);
  },
  getAlbum: (id: string) => request<AlbumDetail>(`/api/browse/album/${encodeURIComponent(id)}`),
  getPlaylist: (id: string) => request<PlaylistDetail>(`/api/browse/playlist/${encodeURIComponent(id)}`),
  getArtist: (id: string) => request<ArtistDetail>(`/api/browse/artist/${encodeURIComponent(id)}`),
  getTrackLyrics: (videoId: string) =>
    request<TrackLyricsResponse>(`/api/tracks/${encodeURIComponent(videoId)}/lyrics`),
  getTrackRadio: (videoId: string, limit = 20, mood?: string | null, exclude?: string[]) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (mood && mood !== "all") params.set("mood", mood);
    if (exclude && exclude.length > 0) params.set("exclude", exclude.slice(0, 30).join(","));
    return request<TrackRadioResponse>(`/api/tracks/${encodeURIComponent(videoId)}/radio?${params.toString()}`);
  },

  // Library
  getLikedSongs: () => request<PlaylistDetail>("/api/library/liked"),
  likeTrack: (track: { video_id: string; title: string; artist: string; album?: string | null; duration?: string | null; thumbnail_url?: string | null }) =>
    request<{ ok: boolean }>("/api/library/liked", {
      method: "POST",
      body: JSON.stringify(track),
    }),
  unlikeTrack: (videoId: string) =>
    request<{ ok: boolean }>(`/api/library/liked/${encodeURIComponent(videoId)}`, {
      method: "DELETE",
    }),
  getLibraryPlaylists: () => request<PlaylistSummary[]>("/api/library/playlists"),
  createPlaylist: (title: string, description?: string) =>
    request<PlaylistSummary>("/api/library/playlists", {
      method: "POST",
      body: JSON.stringify({ title, description }),
    }),
  deletePlaylist: (playlistId: string) =>
    request<{ ok: boolean }>(`/api/library/playlists/${encodeURIComponent(playlistId)}`, {
      method: "DELETE",
    }),
  addTrackToPlaylist: (
    playlistId: string,
    track: { video_id: string; title: string; artist: string; album?: string | null; duration?: string | null; thumbnail_url?: string | null }
  ) =>
    request<{ ok: boolean }>(`/api/library/playlists/${encodeURIComponent(playlistId)}/tracks`, {
      method: "POST",
      body: JSON.stringify(track),
    }),
  getLibraryAlbums: () => request<AlbumSummary[]>("/api/library/albums"),
  recordPlay: (track: {
    video_id: string;
    title: string;
    artist: string;
    album?: string | null;
    duration?: string | null;
    thumbnail_url?: string | null;
  }) =>
    request<{ ok: boolean; play_count: number }>("/api/library/history/play", {
      method: "POST",
      body: JSON.stringify(track),
    }),
  getTopPlayed: (limit = 20) =>
    request<TrackItem[]>(`/api/library/history/top?limit=${limit}`),

  // Downloads
  enqueueDownload: (
    track: TrackItem,
    overrides?: { output_format?: AudioFormat; bitrate?: string }
  ) =>
    request<DownloadJob>("/api/downloads", {
      method: "POST",
      body: JSON.stringify({
        video_id: track.video_id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        album_artist: track.album_artist,
        track_number: track.track_number,
        release_year: track.release_year,
        duration: track.duration,
        thumbnail_url: track.thumbnail_url,
        output_format: overrides?.output_format,
        bitrate: overrides?.bitrate,
      }),
    }),
  enqueueBatch: (
    tracks: TrackItem[],
    overrides?: { output_format?: AudioFormat; bitrate?: string; skip_duplicates?: boolean }
  ) =>
    request<BatchEnqueueResponse>("/api/downloads/batch", {
      method: "POST",
      body: JSON.stringify({
        tracks: tracks.map((t) => ({
          video_id: t.video_id,
          title: t.title,
          artist: t.artist,
          album: t.album,
          album_artist: t.album_artist,
          track_number: t.track_number,
          release_year: t.release_year,
          duration: t.duration,
          thumbnail_url: t.thumbnail_url,
        })),
        output_format: overrides?.output_format,
        bitrate: overrides?.bitrate,
        skip_duplicates: overrides?.skip_duplicates,
      }),
    }),
  getQueue: () => request<DownloadJob[]>("/api/downloads/queue"),
  retryDownload: (id: string) =>
    request<DownloadJob>(`/api/downloads/${encodeURIComponent(id)}/retry`, {
      method: "POST",
    }),
  cancelOrDeleteDownload: (id: string) =>
    request<{ ok: boolean }>(`/api/downloads/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  clearCompleted: () =>
    request<{ cleared: number }>("/api/downloads/clear-completed", {
      method: "POST",
    }),

  // Settings & Health
  getSettings: () => request<SettingsModel>("/api/settings"),
  updateSettings: (patch: Partial<SettingsModel>) =>
    request<SettingsModel>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  getHealth: () => request<SystemHealth>("/api/health"),
  getNetworkInfo: () => request<NetworkInfo>("/api/system/network"),
};

export function triggerSingleFileDownload(jobId: string): void {
  const link = document.createElement("a");
  link.href = apiUrl(`/api/downloads/${encodeURIComponent(jobId)}/file`);
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function triggerZipDownload(downloadIds: string[], archiveName = "ytmusic-downloads.zip"): Promise<void> {
  const res = await fetch(apiUrl("/api/downloads/zip"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ download_ids: downloadIds, archive_name: archiveName }),
  });
  if (!res.ok) {
    throw new Error("Gagal mengunduh arsip ZIP.");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = archiveName.endsWith(".zip") ? archiveName : `${archiveName}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
