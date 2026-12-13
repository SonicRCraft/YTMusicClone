import React, { useState } from "react";
import {
  Check,
  CheckCircle2,
  CloudOff,
  Download,
  Loader2,
  MoreHorizontal,
  Music,
  Play,
  Radio,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import type { AudioFormat, PlayableTrack, TrackItem } from "../lib/types";

interface TrackRowProps {
  track: TrackItem;
  queue?: PlayableTrack[];
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  showAlbum?: boolean;
}

const FORMAT_OVERRIDES: Array<{ label: string; format: AudioFormat; bitrate: string }> = [
  { label: "MP3 (320 kbps)", format: "mp3", bitrate: "320" },
  { label: "M4A / AAC (Best)", format: "m4a", bitrate: "best" },
  { label: "OPUS (Native Best)", format: "opus", bitrate: "best" },
  { label: "FLAC (Lossy Source)", format: "flac", bitrate: "best" },
];

export const TrackRow: React.FC<TrackRowProps> = React.memo(({
  track,
  queue,
  selectable = false,
  selected = false,
  onToggleSelect,
  showAlbum = true,
}) => {
  const {
    downloadedVideoIds,
    offlineVideoIds,
    savingOfflineIds,
    saveTrackOffline,
    startRadioFromTrack,
    activeJobsByVideoId,
    enqueueTrack,
    currentTrack,
    isPlaying,
    setIsPlaying,
    playTrack,
    navigate,
  } = useApp();

  const [menuOpen, setMenuOpen] = useState(false);

  const activeJob = activeJobsByVideoId.get(track.video_id);
  const isDownloaded = track.is_downloaded || downloadedVideoIds.has(track.video_id);
  const isOffline = offlineVideoIds.has(track.video_id);
  const isSavingOffline = savingOfflineIds.has(track.video_id);
  const isCurrentTrack = currentTrack?.video_id === track.video_id;

  const handlePlayClick = () => {
    if (isCurrentTrack) {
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

  return (
    <div
      className={`group relative flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-2 sm:py-2.5 rounded-xl border transition-colors ${
        selected
          ? "bg-amber-950/20 border-amber-500/40"
          : "bg-[#121215]/70 hover:bg-[#18181c] border-white/[0.04] hover:border-white/10"
      }`}
    >
      {selectable ? (
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-white focus:ring-white/30 accent-white cursor-pointer shrink-0"
          aria-label={`Pilih ${track.title}`}
        />
      ) : null}

      <button
        type="button"
        onClick={handlePlayClick}
        className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-800 shrink-0 group/cover"
        title="Putar Audio (Background Ready)"
      >
        {track.thumbnail_url ? (
          <img
            src={track.thumbnail_url}
            alt={track.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-zinc-500">
            <Music className="w-5 h-5" />
          </div>
        )}
        <div
          className={`absolute inset-0 bg-black/55 flex items-center justify-center transition-opacity ${
            isCurrentTrack ? "opacity-100" : "opacity-0 group-hover/cover:opacity-100"
          }`}
        >
          {isCurrentTrack && isPlaying ? (
            <span className="eq-bars" aria-hidden="true">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </span>
          ) : (
            <Play className="w-4 h-4 text-white fill-white" />
          )}
        </div>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-zinc-100 truncate">{track.title}</span>
          {track.is_explicit ? (
            <span className="px-1.5 py-0.2 text-[10px] font-bold rounded bg-zinc-700 text-zinc-300 shrink-0">
              E
            </span>
          ) : null}
          {isOffline ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Offline
            </span>
          ) : isDownloaded && !activeJob ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              MinIO
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
          <span className="truncate">{track.artist}</span>
          {showAlbum && track.album ? (
            <>
              <span>•</span>
              {track.album_id ? (
                <button
                  type="button"
                  onClick={() => navigate({ name: "album", id: track.album_id! })}
                  className="truncate hover:text-zinc-200 hover:underline text-left"
                >
                  {track.album}
                </button>
              ) : (
                <span className="truncate">{track.album}</span>
              )}
            </>
          ) : null}
        </div>
      </div>

      {track.duration ? (
        <span className="hidden sm:inline-block text-xs text-zinc-500 tabular-nums shrink-0 mr-1">
          {track.duration}
        </span>
      ) : null}

      <div className="flex items-center gap-1.5 shrink-0">
        {activeJob ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#18181c] border border-white/10 text-xs font-medium text-amber-300 min-w-[92px] justify-center">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>
              {activeJob.status === "queued"
                ? "Queued"
                : activeJob.status === "converting"
                ? "Convert..."
                : activeJob.status === "tagging"
                ? "Tagging..."
                : activeJob.status === "uploading"
                ? "MinIO..."
                : `${Math.round(activeJob.progress)}%`}
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void enqueueTrack(track)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              isDownloaded
                ? "bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200 border border-white/[0.08]"
                : "bg-white hover:bg-zinc-200 text-zinc-950"
            }`}
            title={isDownloaded ? "Unduh ulang" : "Download Audio (1-Klik)"}
          >
            {isDownloaded ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isDownloaded ? "Unduh Lagi" : "Download"}</span>
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            title="Download As (pilih format)"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 mt-1 w-52 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl py-1 z-30">
                <button
                  type="button"
                  disabled={isSavingOffline}
                  onClick={() => {
                    setMenuOpen(false);
                    void saveTrackOffline({
                      video_id: track.video_id,
                      title: track.title,
                      artist: track.artist,
                      album: track.album,
                      thumbnail_url: track.thumbnail_url,
                    });
                  }}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-emerald-300 hover:bg-zinc-800 transition-colors"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  {isOffline ? "Perbarui Cache Offline" : "Simpan ke Offline Perangkat"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void startRadioFromTrack(
                      {
                        video_id: track.video_id,
                        title: track.title,
                        artist: track.artist,
                        album: track.album,
                        thumbnail_url: track.thumbnail_url,
                      },
                      true
                    );
                  }}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors border-b border-zinc-800"
                >
                  <Radio className="w-3.5 h-3.5 text-amber-400" />
                  Mulai Radio Lagu Serupa
                </button>
                <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Download Sebagai
                </div>
                {FORMAT_OVERRIDES.map((opt) => (
                  <button
                    key={opt.format}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void enqueueTrack(track, { output_format: opt.format, bitrate: opt.bitrate });
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
