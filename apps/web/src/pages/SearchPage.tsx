import React from "react";
import { Disc, Heart, ListMusic, Loader2, Music2, Search, User } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useApp } from "../context/AppContext";
import type { SearchResponse } from "../lib/types";

interface SearchPageProps {
  results: SearchResponse | null;
  loading: boolean;
  error: string | null;
  onChangeFilter: (filter: string) => void;
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "playlists", label: "Playlists" },
];

export const SearchPage: React.FC<SearchPageProps> = ({
  results,
  loading,
  error,
  onChangeFilter,
}) => {
  const { searchFilter, navigate, authStatus, setAuthModalOpen } = useApp();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => onChangeFilter(f.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              searchFilter === f.id
                ? "bg-white text-zinc-950"
                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800"
            }`}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto text-[11px] text-zinc-500">Mode Audio-Only (Tanpa Video)</span>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-zinc-400 gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
          <span className="text-sm">Mencari di katalog YouTube Music...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-rose-950/40 border border-rose-800/60 p-5 text-sm text-rose-200">
          {error}
        </div>
      ) : !results ? (
        <div className="py-12 space-y-8">
          <div className="max-w-xl mx-auto text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center mx-auto">
              <Search className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold text-white">Cari & Unduh Lagu Tanpa Copy-Paste Link</h1>
            <p className="text-sm text-zinc-400">
              Ketik judul lagu, artis, atau album pada kolom pencarian di atas, lalu klik tombol{" "}
              <strong className="text-zinc-200">Download</strong> untuk mengunduh audio lengkap dengan cover art &
              metadata.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl mx-auto">
            <button
              type="button"
              onClick={() => navigate({ name: "liked" })}
              className="flex items-center gap-3.5 p-4 rounded-2xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 text-left transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
                <Heart className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">Liked Songs</div>
                <div className="text-xs text-zinc-400">Unduh lagu-lagu yang Anda sukai di YTMusic</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: "playlists" })}
              className="flex items-center gap-3.5 p-4 rounded-2xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 text-left transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                <ListMusic className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">My Playlists</div>
                <div className="text-xs text-zinc-400">Akses playlist pribadi & Download All sekaligus</div>
              </div>
            </button>
          </div>

          {!authStatus?.connected && (
            <div className="max-w-2xl mx-auto rounded-2xl bg-zinc-900/60 border border-zinc-800 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="text-xs text-zinc-300">
                <strong className="text-white block text-sm mb-0.5">Belum menghubungkan akun YouTube Music?</strong>
                Hubungkan cookies akun Anda untuk mengakses Liked Songs, Playlist Private, dan kualitas audio akun
                Premium.
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white shrink-0 transition-colors"
              >
                Hubungkan Akun
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {results.songs.length === 0 &&
          results.albums.length === 0 &&
          results.artists.length === 0 &&
          results.playlists.length === 0 ? (
            <div className="text-center py-16 text-sm text-zinc-400">
              Tidak ada hasil lagu, album, artis, atau playlist untuk &ldquo;{results.query}&rdquo;.
            </div>
          ) : null}

          {results.songs.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Music2 className="w-4 h-4 text-rose-500" />
                <span>Songs</span>
                <span className="text-xs font-normal text-zinc-500">({results.songs.length})</span>
              </div>
              <div className="space-y-1">
                {results.songs.map((track) => (
                  <TrackRow key={track.video_id} track={track} />
                ))}
              </div>
            </section>
          )}

          {results.albums.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Disc className="w-4 h-4 text-rose-500" />
                <span>Albums</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {results.albums.map((album) => (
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
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {album.artist}
                      {album.year ? ` • ${album.year}` : ""}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.artists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <User className="w-4 h-4 text-rose-500" />
                <span>Artists</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {results.artists.map((artist) => (
                  <button
                    key={artist.channel_id}
                    type="button"
                    onClick={() => navigate({ name: "artist", id: artist.channel_id })}
                    className="group text-center bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3.5 transition-colors"
                  >
                    <div className="w-24 h-24 mx-auto rounded-full overflow-hidden bg-zinc-800 mb-2.5">
                      {artist.thumbnail_url ? (
                        <img
                          src={artist.thumbnail_url}
                          alt={artist.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : null}
                    </div>
                    <div className="text-xs font-semibold text-zinc-100 truncate">{artist.name}</div>
                    {artist.subscribers ? (
                      <div className="text-[11px] text-zinc-400 truncate mt-0.5">{artist.subscribers}</div>
                    ) : null}
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.playlists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ListMusic className="w-4 h-4 text-rose-500" />
                <span>Playlists</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {results.playlists.map((pl) => (
                  <button
                    key={pl.playlist_id}
                    type="button"
                    onClick={() => navigate({ name: "playlist", id: pl.playlist_id })}
                    className="group text-left bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3 transition-colors"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-2.5">
                      {pl.thumbnail_url ? (
                        <img
                          src={pl.thumbnail_url}
                          alt={pl.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : null}
                    </div>
                    <div className="text-xs font-semibold text-zinc-100 truncate">{pl.title}</div>
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {pl.author || "YouTube Music"}
                      {pl.track_count ? ` • ${pl.track_count} lagu` : ""}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
