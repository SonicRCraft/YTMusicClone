import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronUp,
  CloudOff,
  Download,
  Loader2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { getOfflineTrackBlob } from "../lib/offlineStore";
import { apiUrl } from "../lib/serverUrl";

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

export const BackgroundAudioPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    setIsPlaying,
    shuffle,
    toggleShuffle,
    autoPlay,
    toggleAutoPlay,
    dataSaver,
    isOnline,
    pushToast,
    repeatMode,
    cycleRepeatMode,
    volume,
    setVolume,
    isMuted,
    toggleMute,
    setNowPlayingOpen,
    playNext,
    playPrevious,
    stopPlayer,
    offlineVideoIds,
    savingOfflineIds,
    saveTrackOffline,
    offlineTracks,
  } = useApp();

  const audioRef = useRef<HTMLAudioElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const lastSecRef = useRef<number>(-1);
  const lastPosSyncRef = useRef<number>(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playingFromOffline, setPlayingFromOffline] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);

  const isSavedOffline = currentTrack ? offlineVideoIds.has(currentTrack.video_id) : false;
  const isSavingOffline = currentTrack ? savingOfflineIds.has(currentTrack.video_id) : false;
  const offlineMeta = currentTrack
    ? offlineTracks.find((t) => t.video_id === currentTrack.video_id)
    : undefined;
  const artworkSrc = offlineMeta?.thumbnail_data_url || currentTrack?.thumbnail_url || "";

  // Sync volume & mute to <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
  }, [volume, isMuted]);

  // Resolve audio source offline-first (IndexedDB Blob -> MinIO/Local Stream -> YTM Preview Stream)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let cancelled = false;

    const loadTrack = async () => {
      if (!currentTrack) {
        audio.pause();
        audio.removeAttribute("src");
        audio.removeAttribute("data-track-key");
        audio.load();
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        setPlayingFromOffline(false);
        setCurrentTime(0);
        setDuration(0);
        return;
      }

      const qualityMode = dataSaver ? "eco" : "high";
      const trackKey = `${currentTrack.video_id}:${currentTrack.download_id ?? ""}:${
        isSavedOffline ? "offline" : qualityMode
      }`;

      if (audio.getAttribute("data-track-key") !== trackKey) {
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }

        let resolvedSrc = "";
        let fromOffline = false;
        try {
          const cached = await getOfflineTrackBlob(currentTrack.video_id);
          if (cached?.blob) {
            const objUrl = URL.createObjectURL(cached.blob);
            objectUrlRef.current = objUrl;
            resolvedSrc = objUrl;
            fromOffline = true;
          }
        } catch {
          // fallback to network
        }

        if (cancelled) return;

        if (!resolvedSrc) {
          if (!isOnline) {
            audio.pause();
            audio.removeAttribute("src");
            audio.removeAttribute("data-track-key");
            setIsBuffering(false);
            setIsPlaying(false);
            pushToast("info", `"${currentTrack.title}" belum tersimpan di Musik Offline.`);
            return;
          }
          resolvedSrc = currentTrack.download_id
            ? apiUrl(`/api/downloads/${encodeURIComponent(currentTrack.download_id)}/stream`)
            : apiUrl(`/api/preview/${encodeURIComponent(currentTrack.video_id)}?quality=${qualityMode}`);
        }

        setPlayingFromOffline(fromOffline);
        setIsBuffering(!fromOffline);
        audio.setAttribute("data-track-key", trackKey);
        audio.src = resolvedSrc;
        lastSecRef.current = 0;
        setCurrentTime(0);
        setDuration(0);
      }

      if (isPlaying) {
        void audio.play().catch(() => {
          setIsBuffering(false);
          setIsPlaying(false);
        });
      } else {
        audio.pause();
      }
    };

    void loadTrack();
    return () => {
      cancelled = true;
    };
  }, [currentTrack, dataSaver, isOnline, isPlaying, isSavedOffline, pushToast, setIsPlaying]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, []);

  // W3C Media Session API for Lock Screen controls (iOS, Android, Windows Media Overlay)
  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) return;

    const artwork: MediaImage[] = [];
    if (artworkSrc) {
      artwork.push({ src: artworkSrc, sizes: "512x512", type: "image/jpeg" });
    }
    artwork.push({ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" });

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "YTMusic Downloader",
        artwork,
      });
    } catch {
      // ignore on unsupported environments
    }

    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // unsupported action
      }
    };

    setHandler("play", () => {
      const audio = audioRef.current;
      if (audio) void audio.play().then(() => setIsPlaying(true)).catch(() => {});
    });
    setHandler("pause", () => {
      audioRef.current?.pause();
      setIsPlaying(false);
    });
    setHandler("previoustrack", () => playPrevious());
    setHandler("nexttrack", () => playNext());
    setHandler("seekbackward", (details) => {
      const audio = audioRef.current;
      if (audio) audio.currentTime = Math.max(0, audio.currentTime - (details.seekOffset ?? 10));
    });
    setHandler("seekforward", (details) => {
      const audio = audioRef.current;
      if (audio) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (details.seekOffset ?? 10));
    });
    setHandler("seekto", (details) => {
      const audio = audioRef.current;
      if (audio && typeof details.seekTime === "number") {
        audio.currentTime = details.seekTime;
      }
    });
  }, [currentTrack, artworkSrc, playNext, playPrevious, setIsPlaying]);

  useEffect(() => {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = currentTrack
        ? isPlaying
          ? "playing"
          : "paused"
        : "none";
    }
  }, [currentTrack, isPlaying]);

  const syncPositionState = () => {
    const audio = audioRef.current;
    if (!audio || !("mediaSession" in navigator) || !("setPositionState" in navigator.mediaSession)) {
      return;
    }
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(audio.currentTime, audio.duration),
        });
      } catch {
        // ignore invalid state
      }
    }
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const handleEnded = () => {
    if (repeatMode === "one" && audioRef.current) {
      audioRef.current.currentTime = 0;
      void audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }
    void playNext();
  };

  return (
    <>
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        onLoadStart={() => setIsBuffering(!playingFromOffline)}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsBuffering(false)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          syncPositionState();
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime || 0;
          const whole = Math.floor(t);
          if (whole !== lastSecRef.current) {
            lastSecRef.current = whole;
            setCurrentTime(t);
          }
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0 && Math.abs(d - duration) > 0.5) {
            setDuration(d);
          }
          const nowMs = Date.now();
          if (nowMs - lastPosSyncRef.current >= 2000) {
            lastPosSyncRef.current = nowMs;
            syncPositionState();
          }
        }}
        onEnded={handleEnded}
        className="hidden"
      />

      {currentTrack ? (
        <div className="relative w-full min-w-0">
          {/* Thin top progress indicator on mobile */}
          <div className="md:hidden absolute -top-2 left-0 right-0 h-0.5 bg-white/10 overflow-hidden rounded-full">
            <div
              className="h-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-400 transition-all duration-300"
              style={{ width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
            />
          </div>
        <div className="flex items-center justify-between gap-2 sm:gap-3 w-full min-w-0">
          {/* Left: Transport + Track Info (clickable to open Now Playing) */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={playPrevious}
                className="p-2 sm:p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10"
                title="Lagu Sebelumnya"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center transition-colors"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isBuffering ? (
                  <Loader2 className="w-4 h-4 animate-spin text-zinc-950" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void playNext()}
                className="p-2 sm:p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10"
                title="Lagu Berikutnya"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
              title="Buka Now Playing (Lirik, Antrean, Radio)"
            >
              {artworkSrc ? (
                <img
                  src={artworkSrc}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/10"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-white truncate group-hover:underline">
                    {currentTrack.title}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[9px] font-semibold uppercase shrink-0 ${
                      playingFromOffline
                        ? "bg-emerald-500/20 text-emerald-300"
                        : currentTrack.download_id
                        ? "bg-sky-500/20 text-sky-300"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {playingFromOffline ? "Offline" : currentTrack.download_id ? "MinIO" : "Stream"}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-400 truncate">{currentTrack.artist}</div>
              </div>
            </button>
          </div>

          {/* Center: Scrubber (desktop/tablet) */}
          <div className="hidden md:flex items-center gap-2 w-64 lg:w-80 shrink-0">
            <span className="text-[10px] text-zinc-500 tabular-nums w-8 text-right">{formatClock(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = val;
                setCurrentTime(val);
              }}
              className="flex-1 h-1 accent-violet-500 cursor-pointer"
              aria-label="Seek audio"
            />
            <span className="text-[10px] text-zinc-500 tabular-nums w-8">{formatClock(duration)}</span>
          </div>

          {/* Right: Premium Controls (Save Offline, Shuffle, Repeat, Volume, Expand, Close) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={isSavingOffline}
              onClick={() => void saveTrackOffline(currentTrack)}
              className={`p-1.5 rounded-lg transition-colors ${
                isSavedOffline
                  ? "text-emerald-400 hover:bg-white/10"
                  : "text-zinc-300 hover:text-white hover:bg-white/10"
              }`}
              title={isSavedOffline ? "Tersimpan Offline di Perangkat" : "Simpan ke Offline Perangkat"}
            >
              {isSavingOffline ? (
                <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
              ) : isSavedOffline ? (
                <Check className="w-4 h-4" />
              ) : (
                <CloudOff className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleAutoPlay}
              className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                autoPlay ? "text-violet-400 bg-white/10" : "text-zinc-500 hover:text-zinc-300 hover:bg-white/10"
              }`}
              title={autoPlay ? "Putar Otomatis (AutoPlay) Aktif" : "Putar Otomatis (AutoPlay) Nonaktif"}
            >
              <Radio className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Auto</span>
            </button>

            <button
              type="button"
              onClick={toggleShuffle}
              className={`hidden sm:inline-flex p-1.5 rounded-lg transition-colors ${
                shuffle ? "text-violet-400 bg-white/10" : "text-zinc-400 hover:text-white hover:bg-white/10"
              }`}
              title="Acak (Shuffle)"
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              className={`hidden sm:inline-flex p-1.5 rounded-lg transition-colors ${
                repeatMode !== "off" ? "text-violet-400 bg-white/10" : "text-zinc-400 hover:text-white hover:bg-white/10"
              }`}
              title={`Ulangi (${repeatMode})`}
            >
              {repeatMode === "one" ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>

            <div className="hidden lg:flex items-center gap-1.5 px-1.5">
              <button
                type="button"
                onClick={toggleMute}
                className="p-1 text-zinc-400 hover:text-white"
                title={isMuted ? "Bunyikan" : "Bisukan"}
              >
                {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-16 h-1 accent-white cursor-pointer"
                aria-label="Volume"
              />
            </div>

            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10"
              title="Layar Penuh (Lirik, Antrean & Radio)"
            >
              <ChevronUp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={stopPlayer}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
              title="Tutup Pemutar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        </div>
      ) : null}
    </>
  );
};

export { Download };
