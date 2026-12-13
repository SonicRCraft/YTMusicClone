import React, { useEffect, useState } from "react";
import { ArrowLeft, Disc, Loader2, Music2, User } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { ArtistDetail } from "../lib/types";

interface ArtistPageProps {
  channelId: string;
}

export const ArtistPage: React.FC<ArtistPageProps> = ({ channelId }) => {
  const { navigate } = useApp();
  const [artist, setArtist] = useState<ArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getArtist(channelId)
      .then((data) => {
        if (!cancelled) setArtist(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Gagal memuat profil artis.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-zinc-400 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-zinc-300" />
        <span className="text-sm">Memuat profil artis...</span>
      </div>
    );
  }

  if (error || !artist) {
    return <div className="text-sm text-rose-300 py-10">{error ?? "Artis tidak ditemukan."}</div>;
  }

  return (
    <div className="space-y-8">
      <button
        type="button"
        onClick={() => navigate({ name: "search" })}
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali ke Pencarian
      </button>

      <div className="flex items-center gap-5 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5">
        <div className="w-24 h-24 rounded-full overflow-hidden bg-zinc-800 shrink-0">
          {artist.thumbnail_url ? (
            <img src={artist.thumbnail_url} alt={artist.name} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-500">
              <User className="w-8 h-8" />
            </div>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">Artist</div>
          <h1 className="text-2xl font-bold text-white truncate">{artist.name}</h1>
          {artist.subscribers ? <p className="text-xs text-zinc-400 mt-1">{artist.subscribers}</p> : null}
        </div>
      </div>

      {artist.top_songs.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Music2 className="w-4 h-4 text-amber-400" />
            <span>Top Songs</span>
          </div>
          <div className="space-y-1">
            {artist.top_songs.map((track) => (
              <TrackRow key={track.video_id} track={track} queue={artist.top_songs} />
            ))}
          </div>
        </section>
      )}

      {[
        { title: "Albums", items: artist.albums },
        { title: "Singles & EPs", items: artist.singles },
      ].map(
        (group) =>
          group.items.length > 0 && (
            <section key={group.title} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Disc className="w-4 h-4 text-amber-400" />
                <span>{group.title}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {group.items.map((album) => (
                  <button
                    key={album.browse_id}
                    type="button"
                    onClick={() => navigate({ name: "album", id: album.browse_id })}
                    className="group text-left bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3 transition-colors"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-2.5">
                      {album.thumbnail_url ? (
                        <img
                          src={album.thumbnail_url}
                          alt={album.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : null}
                    </div>
                    <div className="text-xs font-semibold text-zinc-100 truncate">{album.title}</div>
                    {album.year ? <div className="text-[11px] text-zinc-400 mt-0.5">{album.year}</div> : null}
                  </button>
                ))}
              </div>
            </section>
          )
      )}
    </div>
  );
};
