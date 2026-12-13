import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ListMusic,
  Loader2,
  Music2,
  Play,
  Radio,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { HomeCardItem, HomeFeedResponse, MoodChip, MoodFeedResponse, TrackItem } from "../lib/types";

const HOME_MEM_CACHE = new Map<string, HomeFeedResponse>();
const HOME_LS_KEY = "nada_home_cache_v1";

function readInitialHomeCache(): HomeFeedResponse | null {
  const mem = HOME_MEM_CACHE.get("latest");
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(HOME_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeFeedResponse;
    if (parsed && Array.isArray(parsed.quick_picks)) {
      HOME_MEM_CACHE.set("latest", parsed);
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeHomeCache(key: string, data: HomeFeedResponse): void {
  HOME_MEM_CACHE.set(key, data);
  HOME_MEM_CACHE.set("latest", data);
  try {
    localStorage.setItem(HOME_LS_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

interface CarouselControlsProps {
  onPrev: () => void;
  onNext: () => void;
  disablePrev?: boolean;
  disableNext?: boolean;
}

const CarouselArrows: React.FC<CarouselControlsProps> = ({
  onPrev,
  onNext,
  disablePrev = false,
  disableNext = false,
}) => (
  <div className="flex items-center gap-1.5 shrink-0">
    <button
      type="button"
      disabled={disablePrev}
      onClick={onPrev}
      className="w-8 h-8 rounded-full border border-white/15 bg-black/40 hover:bg-white/10 disabled:opacity-30 text-zinc-200 flex items-center justify-center transition-colors"
      aria-label="Geser ke kiri"
    >
      <ChevronLeft className="w-4 h-4" />
    </button>
    <button
      type="button"
      disabled={disableNext}
      onClick={onNext}
      className="w-8 h-8 rounded-full border border-white/15 bg-black/40 hover:bg-white/10 disabled:opacity-30 text-zinc-200 flex items-center justify-center transition-colors"
      aria-label="Geser ke kanan"
    >
      <ChevronRight className="w-4 h-4" />
    </button>
  </div>
);

export const HomePage: React.FC = () => {
  const {
    authStatus,
    setAuthModalOpen,
    navigate,
    playTrack,
    startRadioFromTrack,
    currentTrack,
    isPlaying,
    setIsPlaying,
    enqueueTrack,
    downloadedVideoIds,
    activeJobsByVideoId,
  } = useApp();

  const [home, setHome] = useState<HomeFeedResponse | null>(() => readInitialHomeCache());
  const [loading, setLoading] = useState<boolean>(() => readInitialHomeCache() === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mixPage, setMixPage] = useState(0);
  const [selectedMood, setSelectedMood] = useState<MoodChip | null>(null);
  const [moodData, setMoodData] = useState<MoodFeedResponse | null>(null);
  const [moodLoading, setMoodLoading] = useState(false);

  const listenScrollRef = useRef<HTMLDivElement>(null);
  const forgottenScrollRef = useRef<HTMLDivElement>(null);
  const shelfScrollRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const authKey =
    authStatus === null
      ? null
      : authStatus.connected
      ? `user:${authStatus.user_id ?? ""}:${authStatus.auth_method}`
      : "guest";

  const loadHome = async (forceRefresh = false, cacheKey = authKey || "guest") => {
    if (forceRefresh) setRefreshing(true);
    else if (!HOME_MEM_CACHE.has(cacheKey) && !home) setLoading(true);
    try {
      const res = await api.getHome(forceRefresh);
      writeHomeCache(cacheKey, res);
      setHome(res);
      setMixPage(0);
      setError(null);
    } catch (err) {
      if (!home) {
        setError(err instanceof Error ? err.message : "Gagal memuat Beranda.");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!authKey) return;
    const cached = HOME_MEM_CACHE.get(authKey);
    if (cached) {
      setHome(cached);
      setLoading(false);
    }
    void loadHome(false, authKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey]);

  const scrollRow = (el: HTMLDivElement | null, dir: -1 | 1) => {
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.75), behavior: "smooth" });
  };

  const handleSelectMood = async (mood: MoodChip) => {
    if (selectedMood?.label === mood.label) {
      setSelectedMood(null);
      setMoodData(null);
      return;
    }
    setSelectedMood(mood);
    setMoodLoading(true);
    try {
      const res = await api.getMoodFeed(mood.label, mood.params, mood.query);
      setMoodData(res);
    } catch {
      setMoodData({ label: mood.label, songs: [], playlists: [] });
    } finally {
      setMoodLoading(false);
    }
  };

  const handlePlaySong = (track: TrackItem, queue: TrackItem[]) => {
    if (currentTrack?.video_id === track.video_id) {
      setIsPlaying(!isPlaying);
    } else {
      playTrack(
        {
          video_id: track.video_id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          thumbnail_url: track.thumbnail_url,
        },
        queue
      );
    }
  };

  const handleOpenCard = (item: HomeCardItem) => {
    if (item.kind === "album") {
      navigate({ name: "album", id: item.id });
    } else if (item.kind === "playlist") {
      navigate({ name: "playlist", id: item.id });
    } else if (item.kind === "artist") {
      navigate({ name: "artist", id: item.id });
    } else if (item.kind === "song" && item.track) {
      handlePlaySong(item.track, [item.track]);
    }
  };

  const renderTrackCardCarousel = (
    tracks: TrackItem[],
    scrollRef: React.RefObject<HTMLDivElement | null>
  ) => (
    <div ref={scrollRef} className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory touch-pan-x pb-1">
      {tracks.map((track) => {
        const isCurrent = currentTrack?.video_id === track.video_id;
        const activeJob = activeJobsByVideoId.get(track.video_id);
        const isDone = track.is_downloaded || downloadedVideoIds.has(track.video_id);

        return (
          <div key={track.video_id} className="w-36 sm:w-44 md:w-48 shrink-0 snap-start group">
            <div className="relative aspect-square rounded-xl overflow-hidden bg-[#121215] border border-white/[0.07] group-hover:border-white/20 mb-2 transition-colors">
              {track.thumbnail_url ? (
                <img
                  src={track.thumbnail_url}
                  alt={track.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : null}

              <button
                type="button"
                onClick={() => handlePlaySong(track, tracks)}
                className="absolute inset-0 bg-black/20 group-hover:bg-black/45 flex items-center justify-center transition-colors"
                aria-label={`Putar ${track.title}`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    isCurrent && isPlaying
                      ? "bg-[#0a0a0c]/90 border border-amber-400/50 text-amber-400"
                      : "bg-black/65 text-white"
                  }`}
                >
                  {isCurrent && isPlaying ? (
                    <span className="eq-bars" aria-hidden="true">
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                    </span>
                  ) : (
                    <Play className="w-4 h-4 fill-white ml-0.5" />
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!activeJob) void enqueueTrack(track);
                }}
                title={isDone ? "Sudah diunduh ke MinIO (klik untuk unduh lagi)" : "Download Audio ke MinIO"}
                className={`absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                  activeJob
                    ? "bg-black/80 border-amber-400/60 text-amber-400"
                    : isDone
                    ? "bg-emerald-950/90 border-emerald-500/50 text-emerald-300"
                    : "bg-black/75 border-white/15 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-white hover:text-zinc-950"
                }`}
              >
                {activeJob ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isDone ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="text-sm font-medium text-zinc-100 line-clamp-2 leading-snug">
              {track.title}
            </div>
            <div className="text-xs text-zinc-400 truncate mt-0.5">
              {track.artist}
              {track.duration ? ` • ${track.duration}` : ""}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-8 w-24 rounded-lg bg-white/10 shrink-0" />
          ))}
        </div>
        <div className="space-y-3">
          <div className="h-6 w-48 rounded bg-white/10" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="w-44 aspect-square rounded-xl bg-white/10 shrink-0" />
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div className="h-6 w-40 rounded bg-white/10" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl bg-white/10" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !home) {
    return (
      <div className="rounded-2xl bg-rose-950/40 border border-rose-800/60 p-5 text-sm text-rose-200">
        {error ?? "Gagal memuat Beranda."}
      </div>
    );
  }

  const mixPageSize = 8;
  const totalMixPages = Math.max(1, Math.ceil(home.quick_picks.length / mixPageSize));
  const safeMixPage = Math.min(mixPage, totalMixPages - 1);
  const visibleMixTracks = home.quick_picks.slice(
    safeMixPage * mixPageSize,
    (safeMixPage + 1) * mixPageSize
  );

  const spotlightTrack = home.listen_again[0] || home.quick_picks[0] || null;
  const spotlightQueue = home.listen_again.length > 0 ? home.listen_again : home.quick_picks;

  return (
    <div className="space-y-8 pb-6">
      {/* Mood Filter Pills + Refresh */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 flex-1">
          {home.moods.map((mood) => {
            const active = selectedMood?.label === mood.label;
            return (
              <button
                key={mood.label}
                type="button"
                onClick={() => void handleSelectMood(mood)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? "bg-white text-zinc-950 font-semibold"
                    : "bg-[#121215] hover:bg-[#18181c] text-zinc-300 border border-white/[0.08]"
                }`}
              >
                {mood.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadHome(true)}
          title="Muat ulang rekomendasi Beranda"
          className="p-2 rounded-lg bg-[#121215] hover:bg-[#18181c] border border-white/[0.08] text-zinc-300 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-amber-400" : ""}`} />
        </button>
      </div>

      {/* Selected Mood Feed */}
      {selectedMood ? (
        <div className="space-y-7">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Mood & Aktivitas</div>
              <h2 className="text-2xl font-bold text-white">{selectedMood.label}</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedMood(null);
                setMoodData(null);
              }}
              className="px-3.5 py-1.5 rounded-lg border border-white/15 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              Kembali ke Beranda
            </button>
          </div>

          {moodLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400 gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-300" />
              <span className="text-sm">Memuat lagu untuk mood {selectedMood.label}...</span>
            </div>
          ) : moodData ? (
            <>
              {moodData.playlists.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-lg font-bold text-white">Playlist {selectedMood.label}</h3>
                  <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory touch-pan-x pb-1">
                    {moodData.playlists.map((pl) => (
                      <button
                        key={pl.playlist_id}
                        type="button"
                        onClick={() => navigate({ name: "playlist", id: pl.playlist_id })}
                        className="group w-40 sm:w-44 shrink-0 text-left"
                      >
                        <div className="aspect-square rounded-lg overflow-hidden bg-zinc-900 mb-2">
                          {pl.thumbnail_url ? (
                            <img
                              src={pl.thumbnail_url}
                              alt={pl.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : null}
                        </div>
                        <div className="text-sm font-semibold text-white truncate">{pl.title}</div>
                        <div className="text-xs text-zinc-400 truncate mt-0.5">{pl.author || "Playlist"}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {moodData.songs.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-white">Lagu Pilihan</h3>
                    <button
                      type="button"
                      onClick={() => handlePlaySong(moodData.songs[0], moodData.songs)}
                      className="px-3.5 py-1.5 rounded-full border border-white/15 hover:bg-white/10 text-xs font-semibold text-white"
                    >
                      Putar semua
                    </button>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
                    {moodData.songs.map((track) => (
                      <TrackRow key={track.video_id} track={track} queue={moodData.songs} />
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : null}
        </div>
      ) : (
        <>
          {/* 0. Compact Quick Play Strip */}
          {spotlightTrack && (
            <section className="rounded-xl bg-[#121215] border border-white/[0.08] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                {spotlightTrack.thumbnail_url ? (
                  <img
                    src={spotlightTrack.thumbnail_url}
                    alt={spotlightTrack.title}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0">
                    <Music2 className="w-6 h-6 text-zinc-400" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Pilihan Utama
                  </div>
                  <h1 className="text-base sm:text-lg font-semibold text-white truncate">
                    {spotlightTrack.title}
                  </h1>
                  <p className="text-xs text-zinc-400 truncate">
                    {spotlightTrack.artist}
                    {spotlightTrack.album ? ` • ${spotlightTrack.album}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePlaySong(spotlightTrack, spotlightQueue)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 text-xs font-semibold text-zinc-950 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-zinc-950" />
                  Putar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void startRadioFromTrack(
                      {
                        video_id: spotlightTrack.video_id,
                        title: spotlightTrack.title,
                        artist: spotlightTrack.artist,
                        album: spotlightTrack.album,
                        thumbnail_url: spotlightTrack.thumbnail_url,
                      },
                      true
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                >
                  <Radio className="w-3.5 h-3.5 text-amber-400" />
                  Radio Mix
                </button>
              </div>
            </section>
          )}

          {/* 1. Dengarkan lagi */}
          {home.listen_again.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-end justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {authStatus?.avatar_url ? (
                    <img
                      src={authStatus.avatar_url}
                      alt={authStatus.account_name ?? "Avatar"}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-white/10 text-zinc-200 flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 truncate">
                      {authStatus?.account_name || "Koleksi Anda"}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight">Dengarkan lagi</h2>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigate({ name: authStatus?.connected ? "liked" : "history" })}
                    className="px-3.5 py-1.5 rounded-full border border-white/15 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors"
                  >
                    Selengkapnya
                  </button>
                  <CarouselArrows
                    onPrev={() => scrollRow(listenScrollRef.current, -1)}
                    onNext={() => scrollRow(listenScrollRef.current, 1)}
                  />
                </div>
              </div>

              {renderTrackCardCarousel(home.listen_again, listenScrollRef)}
            </section>
          )}

          {/* 2. Mix lagu (Right below Dengarkan lagi, 4 rows x 2 cols per page) */}
          {home.quick_picks.length > 0 && (
            <section className="space-y-3.5 cv-auto">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Music2 className="w-5 h-5 text-amber-400" />
                  <h2 className="text-xl sm:text-2xl font-bold text-white">Mix lagu</h2>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePlaySong(home.quick_picks[0], home.quick_picks)}
                    className="px-4 py-1.5 rounded-full border border-white/15 hover:bg-white/10 text-xs font-semibold text-white transition-colors"
                  >
                    Putar semua
                  </button>
                  {totalMixPages > 1 && (
                    <CarouselArrows
                      onPrev={() => setMixPage((p) => Math.max(0, p - 1))}
                      onNext={() => setMixPage((p) => Math.min(totalMixPages - 1, p + 1))}
                      disablePrev={safeMixPage === 0}
                      disableNext={safeMixPage >= totalMixPages - 1}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
                {visibleMixTracks.map((track) => (
                  <TrackRow key={track.video_id} track={track} queue={home.quick_picks} />
                ))}
              </div>
            </section>
          )}

          {/* 3. Personalized Playlists / Albums / Similar Artists Shelves */}
          {home.shelves.map((shelf) => (
            <section key={shelf.id} className="space-y-3.5 cv-auto">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl sm:text-2xl font-bold text-white truncate">{shelf.title}</h2>
                <CarouselArrows
                  onPrev={() => scrollRow(shelfScrollRefs.current[shelf.id], -1)}
                  onNext={() => scrollRow(shelfScrollRefs.current[shelf.id], 1)}
                />
              </div>

              <div
                ref={(el) => {
                  shelfScrollRefs.current[shelf.id] = el;
                }}
                className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory touch-pan-x pb-1"
              >
                {shelf.items.map((item) => (
                  <button
                    key={`${shelf.id}-${item.kind}-${item.id}`}
                    type="button"
                    onClick={() => handleOpenCard(item)}
                    className="group w-40 sm:w-44 shrink-0 text-left"
                  >
                    <div
                      className={`relative aspect-square overflow-hidden bg-[#121215] border border-white/[0.07] group-hover:border-white/20 mb-2 transition-colors ${
                        item.kind === "artist" ? "rounded-full" : "rounded-xl"
                      }`}
                    >
                      {item.thumbnail_url ? (
                        <img
                          src={item.thumbnail_url}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-600">
                          <ListMusic className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <div className="w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center">
                          <Play className="w-4 h-4 fill-white ml-0.5" />
                        </div>
                      </div>
                    </div>

                    <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5">{item.subtitle}</div>
                  </button>
                ))}
              </div>
            </section>
          ))}

          {/* 4. Favorit yang terlupakan */}
          {home.forgotten_favorites.length > 0 && (
            <section className="space-y-3.5 cv-auto">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl sm:text-2xl font-bold text-white">Favorit yang terlupakan</h2>
                <CarouselArrows
                  onPrev={() => scrollRow(forgottenScrollRef.current, -1)}
                  onNext={() => scrollRow(forgottenScrollRef.current, 1)}
                />
              </div>
              {renderTrackCardCarousel(home.forgotten_favorites, forgottenScrollRef)}
            </section>
          )}

          {/* Subtle Personalization Status Note */}
          {home.personalized_source === "google_oauth" && (
            <div className="rounded-xl bg-[#121215] border border-white/[0.08] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-400">
              <span>
                Rekomendasi Beranda dipersonalisasi otomatis dari{" "}
                <strong className="text-zinc-200">Liked Music & riwayat putar</strong> akun Anda.
              </span>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="text-zinc-200 hover:text-white font-medium whitespace-nowrap text-left sm:text-right"
              >
                Kelola Akun →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
