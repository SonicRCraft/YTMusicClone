import React, { useEffect, useState } from "react";
import { ListMusic, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { PlaylistSummary } from "../lib/types";

export const PlaylistsPage: React.FC = () => {
  const { authStatus, setAuthModalOpen, navigate, pushToast } = useApp();
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);

  const loadPlaylists = () => {
    if (authStatus && !authStatus.connected) {
      setLoading(false);
      setError("Silakan masuk untuk melihat dan membuat koleksi playlist pribadi Anda.");
      return;
    }
    setLoading(true);
    setError(null);
    api
      .getLibraryPlaylists()
      .then((data) => setPlaylists(data))
      .catch((err) => setError(err instanceof Error ? err.message : "Gagal memuat playlist."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (authStatus !== null) {
      loadPlaylists();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus?.connected, authStatus?.user_id]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setCreating(true);
    try {
      await api.createPlaylist(title);
      setNewTitle("");
      setShowCreateForm(false);
      pushToast("success", `Playlist "${title}" dibuat.`);
      loadPlaylists();
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Gagal membuat playlist.");
    } finally {
      setCreating(false);
    }
  };

  const handleDeletePlaylist = async (e: React.MouseEvent, pl: PlaylistSummary) => {
    e.stopPropagation();
    try {
      await api.deletePlaylist(pl.playlist_id);
      setPlaylists((prev) => prev.filter((p) => p.playlist_id !== pl.playlist_id));
      pushToast("info", `Playlist "${pl.title}" dihapus.`);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Gagal menghapus playlist.");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-zinc-400 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-zinc-300" />
        <span className="text-sm">Memuat playlist akun Anda...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#121215] border border-white/10 flex items-center justify-center mx-auto text-zinc-300">
          <Lock className="w-5 h-5" />
        </div>
        <div className="text-sm text-zinc-300">{error}</div>
        {!authStatus?.connected && (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 text-xs font-semibold text-zinc-950"
          >
            Masuk / Daftar Akun
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Koleksi Playlist</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Playlist pribadi akun Anda (tersimpan di database aplikasi).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-zinc-200 text-xs font-semibold text-zinc-950 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Buat Playlist
        </button>
      </div>

      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreatePlaylist(e)}
          className="flex flex-col sm:flex-row gap-2 rounded-xl bg-[#121215] border border-white/[0.08] p-4"
        >
          <input
            type="text"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Nama playlist baru (mis. Favorit Kerja, Malam Santai)..."
            className="flex-1 rounded-lg bg-[#0a0a0c] border border-white/10 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-white/35"
          />
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-50 text-xs font-semibold text-zinc-950 shrink-0"
          >
            {creating ? "Menyimpan..." : "Simpan"}
          </button>
        </form>
      )}

      {playlists.length === 0 ? (
        <div className="py-16 text-center text-sm text-zinc-500">
          Belum ada playlist di akun ini. Klik <b>Buat Playlist</b> untuk mulai membuat.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {playlists.map((pl) => (
            <div
              key={pl.playlist_id}
              onClick={() =>
                pl.playlist_id === "LM"
                  ? navigate({ name: "liked" })
                  : navigate({ name: "playlist", id: pl.playlist_id })
              }
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pl.playlist_id === "LM"
                    ? navigate({ name: "liked" })
                    : navigate({ name: "playlist", id: pl.playlist_id });
                }
              }}
              className="group relative cursor-pointer text-left bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3 transition-colors"
            >
              {pl.playlist_id.startsWith("local-") && (
                <button
                  type="button"
                  onClick={(e) => void handleDeletePlaylist(e, pl)}
                  title="Hapus playlist"
                  className="absolute top-4 right-4 z-10 p-1.5 rounded-lg bg-black/65 text-zinc-300 hover:text-rose-400 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-2.5 flex items-center justify-center">
                {pl.thumbnail_url ? (
                  <img
                    src={pl.thumbnail_url}
                    alt={pl.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <ListMusic className="w-8 h-8 text-zinc-600" />
                )}
              </div>
              <div className="text-xs font-semibold text-zinc-100 truncate">{pl.title}</div>
              <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                {pl.track_count ? `${pl.track_count} lagu` : pl.author || "Playlist"}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
