import React, { useEffect, useState } from "react";
import { ListMusic, Loader2, Lock } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { PlaylistSummary } from "../lib/types";

export const PlaylistsPage: React.FC = () => {
  const { authStatus, setAuthModalOpen, navigate } = useApp();
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getLibraryPlaylists()
      .then((data) => {
        if (!cancelled) setPlaylists(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Gagal memuat playlist.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authStatus?.connected]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-zinc-400 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
        <span className="text-sm">Memuat playlist akun Anda...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-rose-400">
          <Lock className="w-5 h-5" />
        </div>
        <div className="text-sm text-zinc-300">{error}</div>
        {!authStatus?.connected && (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
          >
            Hubungkan Akun YouTube Music
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">My Playlists</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Termasuk playlist Public, Unlisted, dan Private milik akun YouTube Music Anda.
          </p>
        </div>
      </div>

      {playlists.length === 0 ? (
        <div className="py-16 text-center text-sm text-zinc-500">Belum ada playlist di akun ini.</div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {playlists.map((pl) => (
            <button
              key={pl.playlist_id}
              type="button"
              onClick={() =>
                pl.playlist_id === "LM"
                  ? navigate({ name: "liked" })
                  : navigate({ name: "playlist", id: pl.playlist_id })
              }
              className="group text-left bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3 transition-colors"
            >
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
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
