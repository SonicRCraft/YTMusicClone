import React, { useMemo, useState } from "react";
import { Archive, Check, CloudOff, Database, FileDown, FolderOpen, Loader2, Pause, Play, RotateCcw, Search, Trash2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import { triggerSingleFileDownload, triggerZipDownload } from "../lib/api";
import type { PlayableTrack } from "../lib/types";

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "-";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export const HistoryPage: React.FC = () => {
  const {
    downloads,
    retryJob,
    removeJob,
    clearCompletedJobs,
    pushToast,
    playTrack,
    currentTrack,
    isPlaying,
    setIsPlaying,
    offlineVideoIds,
    savingOfflineIds,
    saveTrackOffline,
  } = useApp();
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [zipping, setZipping] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return downloads;
    return downloads.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.artist.toLowerCase().includes(q) ||
        (d.album ?? "").toLowerCase().includes(q)
    );
  }, [downloads, query]);

  const completedPlayableQueue: PlayableTrack[] = useMemo(
    () =>
      filtered
        .filter((d) => d.status === "completed")
        .map((d) => ({
          video_id: d.video_id,
          title: d.title,
          artist: d.artist,
          album: d.album,
          thumbnail_url: d.thumbnail_url,
          download_id: d.id,
        })),
    [filtered]
  );

  const completedSelected = useMemo(
    () => filtered.filter((d) => selectedIds.has(d.id) && d.status === "completed"),
    [filtered, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDownloadZip = async () => {
    if (completedSelected.length === 0) return;
    setZipping(true);
    try {
      await triggerZipDownload(
        completedSelected.map((d) => d.id),
        "ytmusic-collection.zip"
      );
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Gagal membuat ZIP.");
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Queue & Download History</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Pantau antrean aktif, lokasi file tersimpan, atau unduh ulang ke perangkat lewat browser.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {completedSelected.length > 0 && (
            <button
              type="button"
              disabled={zipping}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors"
            >
              <Archive className="w-3.5 h-3.5" />
              Unduh ZIP ({completedSelected.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void clearCompletedJobs()}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-300"
          >
            Bersihkan Selesai/Gagal
          </button>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari di riwayat unduhan..."
          className="w-full bg-zinc-900 border border-zinc-800 focus:border-rose-500/70 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-zinc-500">Belum ada riwayat unduhan.</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((job) => (
            <div
              key={job.id}
              className="flex flex-col sm:flex-row sm:items-center gap-3 bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-3.5"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {job.status === "completed" ? (
                  <input
                    type="checkbox"
                    checked={selectedIds.has(job.id)}
                    onChange={() => toggleSelect(job.id)}
                    className="w-4 h-4 accent-rose-600 rounded cursor-pointer shrink-0"
                  />
                ) : (
                  <div className="w-4 shrink-0" />
                )}

                {job.thumbnail_url ? (
                  <img
                    src={job.thumbnail_url}
                    alt={job.title}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-lg object-cover shrink-0"
                  />
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white truncate">{job.title}</span>
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase rounded bg-zinc-800 text-zinc-300">
                      {job.output_format}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 truncate">
                    {job.artist}
                    {job.album ? ` • ${job.album}` : ""}
                    {job.file_size ? ` • ${formatBytes(job.file_size)}` : ""}
                  </div>
                  {job.file_path && (
                    <div className="text-[11px] text-zinc-500 truncate mt-0.5 flex items-center gap-1.5">
                      {job.file_path.startsWith("minio://") ? (
                        <>
                          <Database className="w-3 h-3 shrink-0 text-sky-400" />
                          <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 font-semibold text-[10px]">
                            MinIO
                          </span>
                          <span className="truncate">{job.file_path.replace("minio://", "")}</span>
                        </>
                      ) : (
                        <>
                          <FolderOpen className="w-3 h-3 shrink-0" />
                          <span className="truncate">{job.file_path}</span>
                        </>
                      )}
                    </div>
                  )}
                  {job.error_message && (
                    <div className="text-[11px] text-rose-400 mt-0.5">{job.error_message}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                    job.status === "completed"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : job.status === "failed" || job.status === "cancelled"
                      ? "bg-rose-500/15 text-rose-400"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {job.status === "downloading" ? `${Math.round(job.progress)}%` : job.status}
                </span>

                {job.status === "completed" && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentTrack?.download_id === job.id) {
                          setIsPlaying(!isPlaying);
                        } else {
                          playTrack(
                            {
                              video_id: job.video_id,
                              title: job.title,
                              artist: job.artist,
                              album: job.album,
                              thumbnail_url: job.thumbnail_url,
                              download_id: job.id,
                            },
                            completedPlayableQueue
                          );
                        }
                      }}
                      className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-rose-400"
                      title="Putar lagu (Background Ready)"
                    >
                      {currentTrack?.download_id === job.id && isPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={savingOfflineIds.has(job.video_id)}
                      onClick={() =>
                        void saveTrackOffline(
                          {
                            video_id: job.video_id,
                            title: job.title,
                            artist: job.artist,
                            album: job.album,
                            thumbnail_url: job.thumbnail_url,
                            download_id: job.id,
                          },
                          job.id
                        )
                      }
                      className={`p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 ${
                        offlineVideoIds.has(job.video_id) ? "text-emerald-400" : "text-zinc-300"
                      }`}
                      title={
                        offlineVideoIds.has(job.video_id)
                          ? "Tersimpan Offline di Perangkat"
                          : "Simpan Offline di Perangkat"
                      }
                    >
                      {savingOfflineIds.has(job.video_id) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : offlineVideoIds.has(job.video_id) ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <CloudOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerSingleFileDownload(job.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100"
                      title="Unduh file ke perangkat"
                    >
                      <FileDown className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="hidden md:inline">Unduh</span>
                    </button>
                  </>
                )}

                {(job.status === "failed" || job.status === "cancelled") && (
                  <button
                    type="button"
                    onClick={() => void retryJob(job.id)}
                    className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400"
                    title="Ulangi"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void removeJob(job.id)}
                  className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-rose-400"
                  title="Hapus"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
