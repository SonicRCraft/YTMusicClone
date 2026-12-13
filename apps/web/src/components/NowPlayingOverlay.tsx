import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  CloudOff,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { getOfflineTrackBlob } from "../lib/offlineStore";
import type { TrackItem, UpNextMoodId } from "../lib/types";

type RightTab = "up_next" | "lyrics" | "related";

const UP_NEXT_MOODS: { id: UpNextMoodId; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "familiar", label: "Musik Populer" },
  { id: "discover", label: "Temukan Baru" },
  { id: "chill", label: "Santai" },
  { id: "energetic", label: "Enerjik" },
];

export const NowPlayingOverlay: React.FC = () => {
  const {
    isNowPlayingOpen,
    setNowPlayingOpen,
    currentTrack,
    playerQueue,
    currentTrackIndex,
    isPlaying,
    setIsPlaying,
    shuffle,
    toggleShuffle,
    autoPlay,
    toggleAutoPlay,
    dataSaver,
    toggleDataSaver,
    queueSourceLabel,
    isAutoQueueLoading,
    upNextMood,
    changeUpNextMood,
    repeatMode,
    cycleRepeatMode,
    playIndex,
    playNext,
    playPrevious,
    appendToQueue,
    removeFromQueue,
    startRadioFromTrack,
    playTrack,
    enqueueTrack,
    offlineVideoIds,
    savingOfflineIds,
    offlineTracks,
    saveTrackOffline,
    toggleFavoriteOffline,
    likedVideoIds,
    toggleLikeTrack,
    downloadedVideoIds,
    isOnline,
  } = useApp();

  const [tab, setTab] = useState<RightTab>("up_next");
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [related, setRelated] = useState<TrackItem[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);

  const currentOfflineMeta = currentTrack
    ? offlineTracks.find((t) => t.video_id === currentTrack.video_id)
    : undefined;
  const artwork = currentOfflineMeta?.thumbnail_data_url || currentTrack?.thumbnail_url || "";
  const isOfflineSaved = currentTrack ? offlineVideoIds.has(currentTrack.video_id) : false;
  const isSavingOffline = currentTrack ? savingOfflineIds.has(currentTrack.video_id) : false;
  const isMinioDone = currentTrack ? downloadedVideoIds.has(currentTrack.video_id) : false;

  // Load Lyrics (offline IndexedDB first, then API)
  useEffect(() => {
    if (!isNowPlayingOpen || !currentTrack || tab !== "lyrics") return;
    let cancelled = false;
    setLyricsLoading(true);

    const load = async () => {
      const cached = await getOfflineTrackBlob(currentTrack.video_id).catch(() => null);
      if (cached?.lyrics) {
        if (!cancelled) {
          setLyrics(cached.lyrics);
          setLyricsLoading(false);
        }
        return;
      }
      if (!isOnline) {
        if (!cancelled) {
          setLyrics(null);
          setLyricsLoading(false);
        }
        return;
      }
      try {
        const res = await api.getTrackLyrics(currentTrack.video_id);
        if (!cancelled) setLyrics(res.lyrics);
      } catch {
        if (!cancelled) setLyrics(null);
      } finally {
        if (!cancelled) setLyricsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isNowPlayingOpen, currentTrack, tab, isOnline]);

  // Load Related / Radio tracks when Related tab is selected
  useEffect(() => {
    if (!isNowPlayingOpen || !currentTrack || tab !== "related" || !isOnline) return;
    let cancelled = false;
    setRelatedLoading(true);
    api
      .getTrackRadio(currentTrack.video_id, 20)
      .then((res) => {
        if (!cancelled) setRelated(res.tracks);
      })
      .catch(() => {
        if (!cancelled) setRelated([]);
      })
      .finally(() => {
        if (!cancelled) setRelatedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isNowPlayingOpen, currentTrack, tab, isOnline]);

  if (!isNowPlayingOpen || !currentTrack) return null;

  return (
    <div className="fixed inset-0 z-40 bg-[#07080f] flex flex-col overflow-hidden">
      {/* Blurred Ambient Background (desktop only to keep mobile scrolling 60fps) */}
      {artwork ? (
        <div
          className="hidden sm:block absolute inset-0 opacity-20 blur-3xl scale-125 pointer-events-none"
          style={{
            backgroundImage: `url("${artwork}")`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-b from-violet-950/35 via-[#07080f]/90 to-[#07080f] pointer-events-none" />

      {/* Top Header */}
      <header className="relative z-10 px-3 sm:px-8 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3 sm:py-4 flex items-center justify-between gap-2 border-b border-white/10">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-medium text-white shrink-0"
        >
          <ChevronDown className="w-4 h-4" />
          Tutup
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={toggleDataSaver}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border transition-colors shrink-0 ${
              dataSaver
                ? "bg-sky-950/70 border-sky-500/40 text-sky-300"
                : "bg-white/10 hover:bg-white/15 border-white/10 text-zinc-300"
            }`}
            title="Mode Hemat Kuota (Streaming ringan ~48-64 kbps)"
          >
            {dataSaver ? "Hemat Kuota" : "HD Audio"}
          </button>

          <button
            type="button"
            disabled={isSavingOffline}
            onClick={() => void saveTrackOffline(currentTrack)}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors shrink-0 ${
              isOfflineSaved
                ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-300"
                : "bg-white/10 hover:bg-white/15 border-white/10 text-white"
            }`}
          >
            {isSavingOffline ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isOfflineSaved ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <CloudOff className="w-3.5 h-3.5" />
            )}
            <span>{isOfflineSaved ? "Offline" : "Simpan Offline"}</span>
          </button>

          {isOnline && (
            <button
              type="button"
              onClick={() =>
                void enqueueTrack({
                  video_id: currentTrack.video_id,
                  title: currentTrack.title,
                  artist: currentTrack.artist,
                  album: currentTrack.album ?? null,
                  album_id: null,
                  album_artist: currentTrack.artist,
                  track_number: null,
                  release_year: null,
                  duration: null,
                  thumbnail_url: currentTrack.thumbnail_url ?? null,
                  is_explicit: false,
                  is_downloaded: isMinioDone,
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-xs font-semibold text-white transition-all shadow-md shadow-violet-600/20 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isMinioDone ? "Unduh Ulang MinIO" : "Download ke MinIO"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Split Content */}
      <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-8 py-4 sm:py-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 items-start">
          {/* Left Panel: Cover Art & Transport */}
          <div className="lg:col-span-5 flex flex-col items-center text-center space-y-4 sm:space-y-5 lg:sticky lg:top-4">
            <div className="w-52 h-52 sm:w-72 sm:h-72 rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 shadow-2xl">
              {artwork ? (
                <img
                  src={artwork}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-zinc-600">
                  <ListMusic className="w-16 h-16" />
                </div>
              )}
            </div>

            <div className="space-y-1 max-w-sm w-full">
              <div className="flex items-center justify-center gap-2">
                <h2 className="text-xl font-bold text-white truncate">{currentTrack.title}</h2>
                <button
                  type="button"
                  onClick={() => {
                    if (isOnline) {
                      void toggleLikeTrack(currentTrack);
                    } else if (isOfflineSaved) {
                      void toggleFavoriteOffline(currentTrack.video_id);
                    }
                  }}
                  className="p-1 text-zinc-400 hover:text-rose-500 shrink-0"
                  title="Sukai Lagu"
                >
                  <Heart
                    className={`w-5 h-5 ${
                      likedVideoIds.has(currentTrack.video_id) || currentOfflineMeta?.is_favorite
                        ? "fill-rose-500 text-rose-500"
                        : ""
                    }`}
                  />
                </button>
              </div>
              <p className="text-sm text-zinc-400 truncate">
                {currentTrack.artist}
                {currentTrack.album ? ` • ${currentTrack.album}` : ""}
              </p>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`p-2 rounded-full ${shuffle ? "text-violet-400 bg-white/10" : "text-zinc-400 hover:text-white"}`}
                title="Shuffle"
              >
                <Shuffle className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={playPrevious}
                className="p-2.5 rounded-full text-zinc-200 hover:bg-white/10"
                title="Sebelumnya"
              >
                <SkipBack className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                className="w-14 h-14 rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-500 text-white hover:brightness-110 flex items-center justify-center shadow-xl shadow-violet-600/30 transition-transform active:scale-95"
              >
                {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => void playNext()}
                className="p-2.5 rounded-full text-zinc-200 hover:bg-white/10"
                title="Berikutnya"
              >
                <SkipForward className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={cycleRepeatMode}
                className={`p-2 rounded-full ${
                  repeatMode !== "off" ? "text-violet-400 bg-white/10" : "text-zinc-400 hover:text-white"
                }`}
                title={`Repeat: ${repeatMode}`}
              >
                {repeatMode === "one" ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
              </button>
            </div>

            {isOnline && (
              <button
                type="button"
                onClick={() => void startRadioFromTrack(currentTrack, false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white"
              >
                <Radio className="w-4 h-4 text-cyan-300" />
                Muat Lagu Serupa ke Antrean (Radio)
              </button>
            )}
          </div>

          {/* Right Panel: Up Next / Lyrics / Related */}
          <div className="lg:col-span-7 bg-white/[0.04] border border-white/10 rounded-2xl overflow-hidden">
            <div className="grid grid-cols-3 border-b border-white/10 text-xs font-semibold tracking-wider uppercase">
              {(
                [
                  { id: "up_next", label: `Berikutnya (${playerQueue.length})` },
                  { id: "lyrics", label: "Lirik" },
                  { id: "related", label: "Terkait" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`py-3.5 text-center border-b-2 transition-colors ${
                    tab === t.id
                      ? "border-violet-400 text-white bg-white/[0.04]"
                      : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="p-4 max-h-[60vh] overflow-y-auto">
              {tab === "up_next" && (
                <div className="space-y-3">
                  {/* Up Next Header: Diputar dari + Putar Otomatis toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-zinc-400">Diputar dari</div>
                      <div className="text-xs font-semibold text-white truncate">
                        {queueSourceLabel || `Mix ${currentTrack.title}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoPlay}
                      onClick={toggleAutoPlay}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 transition-colors shrink-0"
                      title="Otomatis putar lagu serupa berikutnya (AutoPlay)"
                    >
                      <span className="text-[11px] font-medium text-zinc-200">Putar otomatis</span>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                          autoPlay ? "bg-violet-500 justify-end" : "bg-zinc-600 justify-start"
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>
                  </div>

                  {/* Mood / Filter Chips matching YouTube Music */}
                  {isOnline && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                      {UP_NEXT_MOODS.map((chip) => {
                        const selected = upNextMood === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => void changeUpNextMood(chip.id)}
                            className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                              selected
                                ? "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-semibold"
                                : "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]"
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Queue list */}
                  <div className="space-y-1">
                    {playerQueue.map((item, idx) => {
                      const active = idx === currentTrackIndex;
                      return (
                        <div
                          key={`${item.video_id}-${idx}`}
                          className={`flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                            active ? "bg-white/10" : "hover:bg-white/[0.05]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => playIndex(idx)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                          >
                            <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-zinc-800">
                              {item.thumbnail_url ? (
                                <img
                                  src={item.thumbnail_url}
                                  alt={item.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : null}
                              {active && (
                                <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                                  <Volume2 className="w-4 h-4 text-white animate-pulse" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className={`text-xs font-semibold truncate ${active ? "text-white" : "text-zinc-100"}`}>
                                {item.title}
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate">{item.artist}</div>
                            </div>
                            {item.duration && (
                              <span className="text-[11px] text-zinc-400 tabular-nums shrink-0 pl-2">
                                {item.duration}
                              </span>
                            )}
                          </button>
                          {playerQueue.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeFromQueue(idx)}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 shrink-0"
                              title="Hapus dari antrean"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {isAutoQueueLoading && (
                    <div className="flex items-center justify-center gap-2 py-2.5 text-[11px] text-zinc-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                      Menyiapkan lagu berikutnya secara otomatis...
                    </div>
                  )}
                </div>
              )}

              {tab === "lyrics" && (
                <div className="py-4 px-2">
                  {lyricsLoading ? (
                    <div className="flex items-center justify-center py-12 text-zinc-400 gap-2 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                      Memuat lirik lagu...
                    </div>
                  ) : lyrics ? (
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-200">
                      {lyrics}
                    </pre>
                  ) : (
                    <div className="text-center py-12 text-xs text-zinc-500">
                      Lirik tidak tersedia untuk lagu ini{!isOnline ? " (Anda sedang offline)" : ""}.
                    </div>
                  )}
                </div>
              )}

              {tab === "related" && (
                <div className="space-y-1.5">
                  {!isOnline ? (
                    <div className="text-center py-12 text-xs text-zinc-500">
                      Hubungkan internet untuk memuat lagu terkait / radio.
                    </div>
                  ) : relatedLoading ? (
                    <div className="flex items-center justify-center py-12 text-zinc-400 gap-2 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                      Memuat lagu serupa dari YouTube Music...
                    </div>
                  ) : related.length === 0 ? (
                    <div className="text-center py-12 text-xs text-zinc-500">Belum ada rekomendasi terkait.</div>
                  ) : (
                    related.map((track) => {
                      const saved = offlineVideoIds.has(track.video_id);
                      return (
                        <div
                          key={track.video_id}
                          className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              playTrack(
                                {
                                  video_id: track.video_id,
                                  title: track.title,
                                  artist: track.artist,
                                  album: track.album,
                                  thumbnail_url: track.thumbnail_url,
                                },
                                related
                              )
                            }
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                          >
                            {track.thumbnail_url ? (
                              <img
                                src={track.thumbnail_url}
                                alt={track.title}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover shrink-0"
                              />
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-white truncate">{track.title}</div>
                              <div className="text-[11px] text-zinc-400 truncate">
                                {track.artist}
                                {track.duration ? ` • ${track.duration}` : ""}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              appendToQueue({
                                video_id: track.video_id,
                                title: track.title,
                                artist: track.artist,
                                album: track.album,
                                thumbnail_url: track.thumbnail_url,
                              })
                            }
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                            title="Tambah ke antrean putar"
                          >
                            <Plus className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void saveTrackOffline(track)}
                            className={`p-1.5 rounded-lg hover:bg-white/10 ${
                              saved ? "text-emerald-400" : "text-zinc-400 hover:text-white"
                            }`}
                            title={saved ? "Tersimpan Offline" : "Simpan Offline"}
                          >
                            {saved ? <Check className="w-4 h-4" /> : <CloudOff className="w-4 h-4" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => void enqueueTrack(track)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-violet-400 hover:bg-white/10"
                            title="Download ke MinIO"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
