import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckSquare, Download, Filter, Loader2, Lock, Music } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { AlbumDetail, PlaylistDetail, TrackItem } from "../lib/types";

interface DetailPageProps {
  kind: "album" | "playlist" | "liked";
  id?: string;
}

export const DetailPage: React.FC<DetailPageProps> = ({ kind, id }) => {
  const { enqueueBatchTracks, navigate, authStatus, setAuthModalOpen } = useApp();
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedIds(new Set());
    setFilterText("");

    const load = async () => {
      try {
        if (kind === "album" && id) {
          const data = await api.getAlbum(id);
          if (!cancelled) {
            setAlbum(data);
            setPlaylist(null);
          }
        } else if (kind === "playlist" && id) {
          const data = await api.getPlaylist(id);
          if (!cancelled) {
            setPlaylist(data);
            setAlbum(null);
          }
        } else if (kind === "liked") {
          const data = await api.getLikedSongs();
          if (!cancelled) {
            setPlaylist(data);
            setAlbum(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Gagal memuat daftar lagu.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [kind, id, authStatus?.connected]);

  const title = album?.title ?? playlist?.title ?? "Koleksi";
  const subtitle = album
    ? `${album.artist}${album.year ? ` • ${album.year}` : ""}`
    : playlist?.author ?? "YouTube Music";
  const artwork = album?.thumbnail_url ?? playlist?.thumbnail_url ?? null;
  const tracks: TrackItem[] = album?.tracks ?? playlist?.tracks ?? [];

  const filteredTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album ?? "").toLowerCase().includes(q)
    );
  }, [tracks, filterText]);

  const toggleSelect = (videoId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (selectedIds.size === filteredTracks.length && filteredTracks.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredTracks.map((t) => t.video_id)));
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-zinc-400 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
        <span className="text-sm">Memuat daftar lagu...</span>
      </div>
    );
  }

  if (error) {
    const needsAuth = kind === "liked" && !authStatus?.connected;
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-rose-400">
          <Lock className="w-5 h-5" />
        </div>
        <div className="text-sm text-zinc-300">{error}</div>
        {needsAuth ? (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
          >
            Hubungkan Akun YouTube Music
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {kind !== "liked" && (
        <button
          type="button"
          onClick={() => navigate({ name: kind === "playlist" && authStatus?.connected ? "playlists" : "search" })}
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </button>
      )}

      {/* Header Card */}
      <div className="flex flex-col sm:flex-row gap-5 items-start sm:items-end bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5">
        <div className="w-36 h-36 rounded-2xl overflow-hidden bg-zinc-800 shrink-0 shadow-xl">
          {artwork ? (
            <img src={artwork} alt={title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-600">
              <Music className="w-10 h-10" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
            {kind === "album" ? "Album" : kind === "liked" ? "Koleksi Pribadi" : "Playlist"}
          </div>
          <h1 className="text-2xl font-bold text-white truncate">{title}</h1>
          <p className="text-sm text-zinc-400">
            {subtitle} • {tracks.length} lagu
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => void enqueueBatchTracks(tracks)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
            >
              <Download className="w-4 h-4" />
              Download All ({tracks.length})
            </button>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  const chosen = tracks.filter((t) => selectedIds.has(t.video_id));
                  void enqueueBatchTracks(chosen);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white transition-colors"
              >
                <CheckSquare className="w-4 h-4 text-rose-400" />
                Download Selected ({selectedIds.size})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Multi-select Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Filter className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter lagu atau artis di daftar ini..."
            className="w-full bg-zinc-900 border border-zinc-800 focus:border-rose-500/70 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500"
          />
        </div>

        <button
          type="button"
          onClick={toggleSelectAllFiltered}
          className="text-xs px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors"
        >
          {selectedIds.size === filteredTracks.length && filteredTracks.length > 0
            ? "Batal Pilih Semua"
            : "Pilih Semua"}
        </button>
      </div>

      <div className="space-y-1">
        {filteredTracks.map((track) => (
          <TrackRow
            key={`${track.video_id}-${track.track_number ?? 0}`}
            track={track}
            queue={filteredTracks}
            selectable
            selected={selectedIds.has(track.video_id)}
            onToggleSelect={() => toggleSelect(track.video_id)}
            showAlbum={kind !== "album"}
          />
        ))}
      </div>
    </div>
  );
};
