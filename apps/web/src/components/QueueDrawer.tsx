import React from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileDown,
  Loader2,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { triggerSingleFileDownload } from "../lib/api";
import { BackgroundAudioPlayer } from "./BackgroundAudioPlayer";

export const QueueDrawer: React.FC = () => {
  const {
    downloads,
    isQueueExpanded,
    setQueueExpanded,
    retryJob,
    removeJob,
    clearCompletedJobs,
    currentTrack,
  } = useApp();

  const activeJobs = downloads.filter((d) =>
    ["queued", "downloading", "converting", "tagging", "uploading"].includes(d.status)
  );
  const primaryJob = activeJobs[0];
  const recentJobs = downloads.slice(0, 30);

  if (downloads.length === 0 && !currentTrack) {
    return <BackgroundAudioPlayer />;
  }

  return (
    <div className="border-t border-white/10 bg-[#0b0d18] md:bg-[#0b0d18]/95 md:backdrop-blur-md z-30">
      {isQueueExpanded && (
        <div className="max-h-80 overflow-y-auto border-b border-zinc-800 p-4 space-y-2">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-white">
              Antrean Unduhan ({activeJobs.length} aktif / {downloads.length} total)
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void clearCompletedJobs()}
                className="text-xs px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors"
              >
                Bersihkan Selesai
              </button>
              <button
                type="button"
                onClick={() => setQueueExpanded(false)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {recentJobs.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">Belum ada antrean unduhan.</p>
          ) : (
            <div className="space-y-1.5">
              {recentJobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center gap-3 bg-zinc-900/80 border border-zinc-800/80 rounded-xl px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-100 truncate">
                        {job.title} — <span className="text-zinc-400">{job.artist}</span>
                      </span>
                      <span className="text-[11px] uppercase font-semibold text-zinc-400 shrink-0">
                        {job.output_format}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            job.status === "completed"
                              ? "bg-emerald-500"
                              : "bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-400"
                          }`}
                          style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                        {job.status === "completed" && "Selesai"}
                        {job.status === "queued" && "Menunggu"}
                        {job.status === "downloading" &&
                          `${Math.round(job.progress)}%${job.speed ? ` • ${job.speed}` : ""}${
                            job.eta ? ` • ETA ${job.eta}` : ""
                          }`}
                        {job.status === "converting" && "Konversi FFmpeg..."}
                        {job.status === "tagging" && "Embed Metadata..."}
                        {job.status === "uploading" && "Upload ke MinIO..."}
                        {job.status === "failed" && (job.error_message || "Gagal")}
                        {job.status === "cancelled" && "Dibatalkan"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {job.status === "completed" && (
                      <button
                        type="button"
                        onClick={() => triggerSingleFileDownload(job.id)}
                        className="p-1.5 rounded-lg text-emerald-400 hover:bg-zinc-800"
                        title="Download ke perangkat"
                      >
                        <FileDown className="w-4 h-4" />
                      </button>
                    )}
                    {(job.status === "failed" || job.status === "cancelled") && (
                      <button
                        type="button"
                        onClick={() => void retryJob(job.id)}
                        className="p-1.5 rounded-lg text-amber-400 hover:bg-zinc-800"
                        title="Coba lagi"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void removeJob(job.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                      title={
                        ["queued", "downloading", "converting", "tagging", "uploading"].includes(job.status)
                          ? "Batalkan"
                          : "Hapus"
                      }
                    >
                      {["queued", "downloading", "converting", "tagging", "uploading"].includes(job.status) ? (
                        <XCircle className="w-4 h-4" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Persistent Audio Player + Queue Toggle (min-w-0 + overflow-hidden prevents right-edge clipping) */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-3 min-w-0">
        {currentTrack ? (
          <div className="min-w-0 flex-1 overflow-hidden flex items-center">
            <BackgroundAudioPlayer />
          </div>
        ) : (
          <>
            <BackgroundAudioPlayer />
            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden text-xs text-zinc-300">
              {primaryJob ? (
                <>
                  <Loader2 className="w-4 h-4 text-rose-500 animate-spin shrink-0" />
                  <span className="truncate block">
                    Mengunduh <strong className="text-white">{primaryJob.title}</strong> (
                    {Math.round(primaryJob.progress)}%)
                    {activeJobs.length > 1 ? ` • +${activeJobs.length - 1} antrean` : ""}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate block">
                    Semua unduhan selesai ({downloads.filter((d) => d.status === "completed").length} lagu)
                  </span>
                </>
              )}
            </div>
          </>
        )}

        {downloads.length > 0 && (
          <button
            type="button"
            onClick={() => setQueueExpanded(!isQueueExpanded)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-medium text-zinc-200 transition-colors shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-rose-500" />
            <span>Antrean ({activeJobs.length})</span>
            {isQueueExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
};
