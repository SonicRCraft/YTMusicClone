import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  CloudDownload,
  FolderPlus,
  HardDrive,
  Heart,
  ListMusic,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import type { OfflinePlaylist, OfflineTrackMeta, PlayableTrack } from "../lib/types";

type OfflineTab = "all" | "favorites" | "playlists";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export const OfflinePage: React.FC = () => {
  const {
    isOnline,
    offlineTracks,
    offlineVideoIds,
    offlinePlaylists,
    downloads,
    saveTrackOffline,
    removeTrackOffline,
    toggleFavoriteOffline,
    createLocalPlaylist,
    deleteLocalPlaylist,
    addToLocalPlaylist,
    removeFromLocalPlaylist,
    playTrack,
    currentTrack,
    isPlaying,
    setIsPlaying,
    toggleShuffle,
    shuffle,
  } = useApp();

  const [tab, setTab] = useState<OfflineTab>("all");
  const [selectedPlaylist, setSelectedPlaylist] = useState<OfflinePlaylist | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [syncingProgress, setSyncingProgress] = useState<{ done: number; total: number } | null>(null);

  const totalBytes = useMemo(
    () => offlineTracks.reduce((acc, t) => acc + (t.size_bytes || 0), 0),
    [offlineTracks]
  );

  const favoriteTracks = useMemo(
    () => offlineTracks.filter((t) => t.is_favorite),
    [offlineTracks]
  );

  const uncachedCompletedJobs = useMemo(() => {
    const seen = new Set<string>();
    return downloads.filter((d) => {
      if (d.status !== "completed" || offlineVideoIds.has(d.video_id) || seen.has(d.video_id)) {
        return false;
      }
      seen.add(d.video_id);
      return true;
    });
  }, [downloads, offlineVideoIds]);

  const toPlayable = (list: OfflineTrackMeta[]): PlayableTrack[] =>
    list.map((t) => ({
      video_id: t.video_id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      thumbnail_url: t.thumbnail_data_url || t.thumbnail_url,
      download_id: t.download_id,
    }));

  const handlePlayAll = (list: OfflineTrackMeta[], withShuffle = false) => {
    if (list.length === 0) return;
    if (withShuffle && !shuffle) toggleShuffle();
    const queue = toPlayable(list);
    playTrack(queue[0], queue);
  };

  const handleSyncAllFromMinio = async () => {
    if (uncachedCompletedJobs.length === 0 || syncingProgress) return;
    setSyncingProgress({ done: 0, total: uncachedCompletedJobs.length });
    for (let i = 0; i < uncachedCompletedJobs.length; i += 1) {
      const job = uncachedCompletedJobs[i];
      await saveTrackOffline(
        {
          video_id: job.video_id,
          title: job.title,
          artist: job.artist,
          album: job.album,
          thumbnail_url: job.thumbnail_url,
          download_id: job.id,
        },
        job.id
      );
      setSyncingProgress({ done: i + 1, total: uncachedCompletedJobs.length });
    }
    setSyncingProgress(null);
  };

  const activePlaylistObj = selectedPlaylist
    ? offlinePlaylists.find((p) => p.id === selectedPlaylist.id) ?? null
    : null;

  const activePlaylistTracks = useMemo(() => {
    if (!activePlaylistObj) return [];
    const byId = new Map(offlineTracks.map((t) => [t.video_id, t]));
    return activePlaylistObj.track_ids
      .map((id) => byId.get(id))
      .filter((t): t is OfflineTrackMeta => Boolean(t));
  }, [activePlaylistObj, offlineTracks]);

  const visibleTracks = tab === "favorites" ? favoriteTracks : offlineTracks;

  const renderTrackList = (list: OfflineTrackMeta[], inPlaylistId?: string) => {
    if (list.length === 0) {
      return (
        <div className="py-14 text-center space-y-2 text-sm text-zinc-400">
          <HardDrive className="w-8 h-8 mx-auto text-zinc-600" />
          <div>Belum ada lagu tersimpan di kategori ini.</div>
          <p className="text-xs text-zinc-500">
            Klik ikon awan/offline pada lagu mana saja atau gunakan tombol{" "}
            <strong className="text-zinc-300">Simpan dari MinIO ke Offline</strong> di atas.
          </p>
        </div>
      );
    }

    const queue = toPlayable(list);
    return (
      <div className="space-y-1.5">
        {list.map((track) => {
          const isCurrent = currentTrack?.video_id === track.video_id;
          const img = track.thumbnail_data_url || track.thumbnail_url;
          return (
            <div
              key={track.video_id}
              className="relative flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/5 transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  if (isCurrent) setIsPlaying(!isPlaying);
                  else
                    playTrack(
                      {
                        video_id: track.video_id,
                        title: track.title,
                        artist: track.artist,
                        album: track.album,
                        thumbnail_url: img,
                        download_id: track.download_id,
                      },
                      queue
                    );
                }}
                className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center"
              >
                {img ? (
                  <img
                    src={img}
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music className="w-5 h-5 text-zinc-500" />
                )}
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                  {isCurrent && isPlaying ? (
                    <Pause className="w-4 h-4 text-amber-400 fill-amber-400" />
                  ) : (
                    <Play className="w-4 h-4 text-white fill-white" />
                  )}
                </div>
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-semibold truncate ${isCurrent ? "text-rose-400" : "text-white"}`}>
                    {track.title}
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    Offline
                  </span>
                </div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">
                  {track.artist} • {formatBytes(track.size_bytes)}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleFavoriteOffline(track.video_id)}
                  className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-amber-400"
                  title="Favorit"
                >
                  <Heart className={`w-4 h-4 ${track.is_favorite ? "fill-rose-500 text-amber-400" : ""}`} />
                </button>

                {!inPlaylistId && offlinePlaylists.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setPlaylistMenuTrackId(playlistMenuTrackId === track.video_id ? null : track.video_id)
                      }
                      className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                      title="Masukkan ke Playlist Offline"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    {playlistMenuTrackId === track.video_id && (
                      <>
                        <div className="fixed inset-0 z-20" onClick={() => setPlaylistMenuTrackId(null)} />
                        <div className="absolute right-0 mt-1 w-48 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl py-1 z-30">
                          <div className="px-3 py-1 text-[10px] font-semibold uppercase text-zinc-500">
                            Tambah ke Playlist
                          </div>
                          {offlinePlaylists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                setPlaylistMenuTrackId(null);
                                void addToLocalPlaylist(pl.id, track.video_id);
                              }}
                              className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 truncate"
                            >
                              {pl.name}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {inPlaylistId ? (
                  <button
                    type="button"
                    onClick={() => void removeFromLocalPlaylist(inPlaylistId, track.video_id)}
                    className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-rose-400"
                    title="Keluarkan dari Playlist"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void removeTrackOffline(track.video_id)}
                    className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-rose-400"
                    title="Hapus dari Offline Perangkat"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Summary Card */}
      <div className="rounded-2xl bg-gradient-to-br from-emerald-950/40 via-zinc-900/70 to-zinc-950 border border-white/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
            <HardDrive className="w-3.5 h-3.5" />
            Mode Offline Perangkat (IndexedDB)
          </div>
          <h1 className="text-2xl font-bold text-white">Musik Offline Saya</h1>
          <p className="text-xs text-zinc-400">
            {offlineTracks.length} lagu tersimpan • {formatBytes(totalBytes)} — Dapat diputar kapan saja tanpa
            internet maupun server PC.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {offlineTracks.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => handlePlayAll(visibleTracks, false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Putar Semua
              </button>
              <button
                type="button"
                onClick={() => handlePlayAll(visibleTracks, true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Acak
              </button>
            </>
          )}

          {isOnline && uncachedCompletedJobs.length > 0 && (
            <button
              type="button"
              disabled={Boolean(syncingProgress)}
              onClick={() => void handleSyncAllFromMinio()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-60 text-xs font-semibold text-zinc-950 transition-colors"
            >
              {syncingProgress ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Menyimpan {syncingProgress.done}/{syncingProgress.total}...
                  </span>
                </>
              ) : (
                <>
                  <CloudDownload className="w-3.5 h-3.5" />
                  <span>Simpan {uncachedCompletedJobs.length} Lagu MinIO ke Offline</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2">
        {(
          [
            { id: "all", label: `Semua Lagu (${offlineTracks.length})` },
            { id: "favorites", label: `Favorit (${favoriteTracks.length})` },
            { id: "playlists", label: `Playlist Offline (${offlinePlaylists.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSelectedPlaylist(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === t.id
                ? "bg-white text-zinc-950"
                : "bg-white/10 hover:bg-white/15 text-zinc-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "playlists" ? (
        activePlaylistObj ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <button
                  type="button"
                  onClick={() => setSelectedPlaylist(null)}
                  className="text-xs text-zinc-400 hover:text-white mb-1"
                >
                  ← Semua Playlist Offline
                </button>
                <h2 className="text-xl font-bold text-white">{activePlaylistObj.name}</h2>
              </div>
              {activePlaylistTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => handlePlayAll(activePlaylistTracks)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Putar Playlist
                </button>
              )}
            </div>
            {renderTrackList(activePlaylistTracks, activePlaylistObj.id)}
          </div>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistName.trim()) return;
                void createLocalPlaylist(newPlaylistName);
                setNewPlaylistName("");
              }}
              className="flex gap-2 max-w-md"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Nama playlist offline baru..."
                className="flex-1 bg-zinc-900 border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-xs font-semibold text-zinc-950"
              >
                <FolderPlus className="w-4 h-4" />
                Buat
              </button>
            </form>

            {offlinePlaylists.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Belum ada playlist offline. Buat satu di atas lalu tambahkan lagu dari tab Semua Lagu!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {offlinePlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-white/[0.04] border border-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylist(pl)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="w-11 h-11 rounded-xl bg-white/10 text-zinc-200 flex items-center justify-center shrink-0">
                        <ListMusic className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{pl.name}</div>
                        <div className="text-xs text-zinc-400">{pl.track_ids.length} lagu</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteLocalPlaylist(pl.id)}
                      className="p-2 text-zinc-500 hover:text-rose-400"
                      title="Hapus Playlist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      ) : (
        renderTrackList(visibleTracks)
      )}
    </div>
  );
};
