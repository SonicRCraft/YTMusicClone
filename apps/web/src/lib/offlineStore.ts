import { api } from "./api";
import { apiUrl } from "./serverUrl";
import type { OfflinePlaylist, OfflineTrackMeta, PlayableTrack } from "./types";

const DB_NAME = "ytmusic_offline_v1";
const DB_VERSION = 1;
const TRACKS_STORE = "tracks";
const PLAYLISTS_STORE = "playlists";

export interface OfflineTrackRecord extends OfflineTrackMeta {
  audio_blob: Blob;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TRACKS_STORE)) {
        db.createObjectStore(TRACKS_STORE, { keyPath: "video_id" });
      }
      if (!db.objectStoreNames.contains(PLAYLISTS_STORE)) {
        db.createObjectStore(PLAYLISTS_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Gagal membuka IndexedDB offline."));
  });
}

function stripBlob(record: OfflineTrackRecord): OfflineTrackMeta {
  const { audio_blob: _blob, ...meta } = record;
  return meta;
}

export async function listOfflineTracksMeta(): Promise<OfflineTrackMeta[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readonly");
    const store = tx.objectStore(TRACKS_STORE);
    const items: OfflineTrackMeta[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        items.push(stripBlob(cursor.value as OfflineTrackRecord));
        cursor.continue();
      } else {
        items.sort((a, b) => b.saved_at.localeCompare(a.saved_at));
        resolve(items);
      }
    };
    req.onerror = () => reject(req.error ?? new Error("Gagal membaca daftar offline."));
  });
}

export async function getOfflineTrackBlob(videoId: string): Promise<{
  blob: Blob;
  mime_type: string;
  lyrics?: string | null;
  thumbnail_data_url?: string | null;
} | null> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readonly");
    const req = tx.objectStore(TRACKS_STORE).get(videoId);
    req.onsuccess = () => {
      const rec = req.result as OfflineTrackRecord | undefined;
      if (!rec || !rec.audio_blob) {
        resolve(null);
        return;
      }
      resolve({
        blob: rec.audio_blob,
        mime_type: rec.mime_type || "audio/mpeg",
        lyrics: rec.lyrics ?? null,
        thumbnail_data_url: rec.thumbnail_data_url ?? null,
      });
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveTrackToOffline(record: OfflineTrackRecord): Promise<OfflineTrackMeta> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readwrite");
    const req = tx.objectStore(TRACKS_STORE).put(record);
    req.onsuccess = () => resolve(stripBlob(record));
    req.onerror = () => reject(req.error ?? new Error("Gagal menyimpan lagu offline."));
  });
}

export async function deleteOfflineTrack(videoId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readwrite");
    tx.objectStore(TRACKS_STORE).delete(videoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function toggleOfflineFavorite(videoId: string): Promise<boolean> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readwrite");
    const store = tx.objectStore(TRACKS_STORE);
    const getReq = store.get(videoId);
    let nextVal = false;
    getReq.onsuccess = () => {
      const rec = getReq.result as OfflineTrackRecord | undefined;
      if (!rec) {
        resolve(false);
        return;
      }
      nextVal = !rec.is_favorite;
      rec.is_favorite = nextVal;
      store.put(rec);
    };
    tx.oncomplete = () => resolve(nextVal);
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, "readwrite");
    tx.objectStore(TRACKS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflinePlaylists(): Promise<OfflinePlaylist[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, "readonly");
    const req = tx.objectStore(PLAYLISTS_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as OfflinePlaylist[]) ?? [];
      list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function createOfflinePlaylist(name: string): Promise<OfflinePlaylist> {
  const db = await openOfflineDb();
  const now = new Date().toISOString();
  const playlist: OfflinePlaylist = {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || "Playlist Offline",
    track_ids: [],
    created_at: now,
    updated_at: now,
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, "readwrite");
    tx.objectStore(PLAYLISTS_STORE).put(playlist);
    tx.oncomplete = () => resolve(playlist);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOfflinePlaylist(id: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, "readwrite");
    tx.objectStore(PLAYLISTS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addTrackToOfflinePlaylist(playlistId: string, videoId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, "readwrite");
    const store = tx.objectStore(PLAYLISTS_STORE);
    const req = store.get(playlistId);
    req.onsuccess = () => {
      const pl = req.result as OfflinePlaylist | undefined;
      if (!pl) return;
      if (!pl.track_ids.includes(videoId)) {
        pl.track_ids = [...pl.track_ids, videoId];
        pl.updated_at = new Date().toISOString();
        store.put(pl);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeTrackFromOfflinePlaylist(playlistId: string, videoId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, "readwrite");
    const store = tx.objectStore(PLAYLISTS_STORE);
    const req = store.get(playlistId);
    req.onsuccess = () => {
      const pl = req.result as OfflinePlaylist | undefined;
      if (!pl) return;
      pl.track_ids = pl.track_ids.filter((id) => id !== videoId);
      pl.updated_at = new Date().toISOString();
      store.put(pl);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function fetchImageAsDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function fetchAndCacheTrackOffline(
  track: PlayableTrack,
  downloadId?: string | null,
  quality: "eco" | "high" = "eco"
): Promise<OfflineTrackMeta> {
  const effectiveDownloadId = downloadId ?? track.download_id ?? null;
  const audioUrl = effectiveDownloadId
    ? apiUrl(`/api/downloads/${encodeURIComponent(effectiveDownloadId)}/stream`)
    : apiUrl(`/api/preview/${encodeURIComponent(track.video_id)}?quality=${quality}`);

  const res = await fetch(audioUrl, { credentials: "include" });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh audio untuk offline (HTTP ${res.status}).`);
  }

  const audioBlob = await res.blob();
  if (!audioBlob || audioBlob.size === 0) {
    throw new Error("File audio kosong.");
  }

  if (typeof navigator !== "undefined" && navigator.storage?.persist) {
    void navigator.storage.persist().catch(() => undefined);
  }

  const [lyricsRes, thumbDataUrl] = await Promise.all([
    api.getTrackLyrics(track.video_id).catch(() => ({ video_id: track.video_id, lyrics: null })),
    fetchImageAsDataUrl(track.thumbnail_url),
  ]);

  const record: OfflineTrackRecord = {
    video_id: track.video_id,
    title: track.title,
    artist: track.artist,
    album: track.album ?? null,
    duration: null,
    thumbnail_url: track.thumbnail_url ?? null,
    thumbnail_data_url: thumbDataUrl,
    lyrics: lyricsRes.lyrics ?? null,
    mime_type: audioBlob.type || res.headers.get("content-type") || "audio/mpeg",
    size_bytes: audioBlob.size,
    download_id: effectiveDownloadId,
    saved_at: new Date().toISOString(),
    is_favorite: false,
    audio_blob: audioBlob,
  };

  return saveTrackToOffline(record);
}
