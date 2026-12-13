import React, { useEffect, useState } from "react";
import { CheckCircle2, Cpu, Database, ExternalLink, Loader2, Save, Server, Smartphone, UserCheck, XCircle } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { getApiBaseUrl, getSavedServerUrl, setSavedServerUrl } from "../lib/serverUrl";
import type { AudioFormat, OutputMode, SettingsModel, SystemHealth } from "../lib/types";

const TEMPLATE_PRESETS = [
  { label: "Terstruktur (Artist / Album / Track - Title)", value: "{Artist}/{Album}/{Track} - {Title}" },
  { label: "Flat (Artist - Title)", value: "{Artist} - {Title}" },
  { label: "Folder Artist (Artist / Title)", value: "{Artist}/{Title}" },
];

export const SettingsPage: React.FC = () => {
  const { settings, updateSettingsState, authStatus, setAuthModalOpen, setMobileModalOpen, pushToast, dataSaver, toggleDataSaver } = useApp();
  const [form, setForm] = useState<SettingsModel | null>(settings);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getSavedServerUrl() || getApiBaseUrl());

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  useEffect(() => {
    api
      .getHealth()
      .then(setHealth)
      .catch(() => null);
  }, []);

  const handleSaveServerUrl = () => {
    setSavedServerUrl(serverUrlInput);
    pushToast("success", "Alamat server disimpan. Memuat ulang koneksi...");
    window.setTimeout(() => window.location.reload(), 400);
  };

  if (!form) {
    return (
      <div className="max-w-xl space-y-5 py-6">
        <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Server className="w-4 h-4 text-rose-500" />
            <span>Koneksi Server (Untuk Aplikasi Android / iOS)</span>
          </div>
          <p className="text-xs text-zinc-400">
            Masukkan alamat server PC Anda di Wi-Fi yang sama (contoh: <code>http://192.168.0.100:8000</code>).
          </p>
          <div className="flex gap-2">
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="http://192.168.0.100:8000"
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-100"
            />
            <button
              type="button"
              onClick={handleSaveServerUrl}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
            >
              Simpan
            </button>
          </div>
        </div>
        <div className="flex items-center justify-center py-8 text-zinc-400 gap-2 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-rose-500" />
          <span>Menghubungkan ke server...</span>
        </div>
      </div>
    );
  }

  const previewFilename = form.filename_template
    .replaceAll("{Artist}", "Daft Punk")
    .replaceAll("{AlbumArtist}", "Daft Punk")
    .replaceAll("{Album}", "Random Access Memories")
    .replaceAll("{Track}", "01")
    .replaceAll("{Title}", "Give Life Back to Music")
    .replaceAll("{Year}", "2013");

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings(form);
      updateSettingsState(updated);
      pushToast("success", "Pengaturan berhasil disimpan.");
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Gagal menyimpan pengaturan.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">Settings</h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Atur format audio default (audio-only), direktori penyimpanan, antrean paralel, dan akun YouTube Music.
        </p>
      </div>

      {/* Account Card */}
      <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">
              {authStatus?.connected
                ? `Terhubung: ${authStatus.account_name ?? "YouTube Music"}`
                : "Mode Guest (Akun Belum Terhubung)"}
            </div>
            <div className="text-xs text-zinc-400">
              {authStatus?.connected
                ? "Cookies & headers aktif untuk pencarian personal, Library, dan stream audio."
                : "Hubungkan cookies akun YouTube Music untuk mengakses Liked Songs & Playlist Pribadi."}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white shrink-0"
        >
          {authStatus?.connected ? "Kelola Akun" : "Hubungkan Akun"}
        </button>
      </div>

      {/* Mobile PWA Card */}
      <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Install di HP (iOS & Android PWA)</div>
            <div className="text-xs text-zinc-400">
              Buka lewat Wi-Fi LAN dengan QR Code, pasang ke Home Screen, dan putar musik di belakang layar.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileModalOpen(true)}
          className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white shrink-0"
        >
          Buka QR & Panduan
        </button>
      </div>

      {/* Data Saver Card */}
      <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-white">Mode Hemat Kuota (Streaming Online)</div>
          <div className="text-xs text-zinc-400">
            Memutar audio bitrate ringan (~48–64 kbps M4A) agar loading jauh lebih cepat di HP dan hemat hingga ~60% kuota.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={dataSaver}
          onClick={toggleDataSaver}
          className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 flex items-center ${
            dataSaver ? "bg-emerald-500 justify-end" : "bg-zinc-700 justify-start"
          }`}
        >
          <span className="w-5 h-5 rounded-full bg-white shadow" />
        </button>
      </div>

      {/* Native Server URL Card (Mobile App) */}
      <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Server className="w-4 h-4 text-rose-500" />
          <div className="text-sm font-semibold text-white">Koneksi Server (Untuk Aplikasi Android / iOS)</div>
        </div>
        <p className="text-xs text-zinc-400">
          Kosongkan untuk akses browser lokal/PC, atau isi IP LAN server PC Anda saat memakai aplikasi Android/iOS
          (contoh: <code className="text-zinc-200">http://192.168.0.100:8000</code>).
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={serverUrlInput}
            onChange={(e) => setServerUrlInput(e.target.value)}
            placeholder="http://192.168.0.100:8000"
            className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-100"
          />
          <button
            type="button"
            onClick={handleSaveServerUrl}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white shrink-0"
          >
            Simpan URL Server
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Format Audio Default</span>
            <select
              value={form.output_format}
              onChange={(e) => {
                const fmt = e.target.value as AudioFormat;
                setForm({
                  ...form,
                  output_format: fmt,
                  bitrate: fmt === "mp3" ? "320" : "best",
                });
              }}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100"
            >
              <option value="mp3">MP3 (Kompatibilitas Universal)</option>
              <option value="m4a">M4A / AAC (Hemat Ruang & Mendukung 256kbps Premium)</option>
              <option value="opus">OPUS (Native Best Quality Tanpa Transcode Ulang)</option>
              <option value="flac">FLAC (Lossless Container — Sumber Tetap Lossy)</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Kualitas / Bitrate</span>
            <select
              value={form.bitrate}
              onChange={(e) => setForm({ ...form, bitrate: e.target.value })}
              disabled={form.output_format === "opus" || form.output_format === "flac"}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100 disabled:opacity-50"
            >
              {form.output_format === "mp3" ? (
                <>
                  <option value="320">320 kbps (Tertinggi)</option>
                  <option value="192">192 kbps (Seimbang)</option>
                  <option value="128">128 kbps (Ringan)</option>
                </>
              ) : (
                <option value="best">Best Available</option>
              )}
            </select>
          </label>
        </div>

        <div className="rounded-xl bg-zinc-950/80 border border-zinc-800 px-3.5 py-3 flex items-start gap-3">
          <Database className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <div className="font-semibold text-zinc-100">
              Penyimpanan Hasil Unduhan: MinIO Object Storage (Wajib Aktif)
            </div>
            <div className="text-zinc-400">
              Semua lagu diunggah langsung ke bucket{" "}
              <code className="text-zinc-200">{health?.minio_bucket || "yt-music"}</code>
              {health?.minio_endpoint ? (
                <>
                  {" "}
                  (<code className="text-zinc-300">{health.minio_endpoint}</code>)
                </>
              ) : null}{" "}
              dan tidak pernah disimpan ke dalam repository.
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Template Struktur Folder & Nama File</span>
            <input
              type="text"
              value={form.filename_template}
              onChange={(e) => setForm({ ...form, filename_template: e.target.value })}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100 font-mono"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setForm({ ...form, filename_template: preset.value })}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500">
            Contoh hasil: <code className="text-zinc-300">{previewFilename}.{form.output_format}</code>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Mode Output Unduhan</span>
            <select
              value={form.output_mode}
              onChange={(e) => setForm({ ...form, output_mode: e.target.value as OutputMode })}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100"
            >
              <option value="local">Simpan di MinIO (Server)</option>
              <option value="browser">Simpan di MinIO + Auto-Download ke Browser (Cocok untuk LAN/HP)</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Unduhan Paralel Maksimal (1–3)</span>
            <select
              value={form.max_concurrent}
              onChange={(e) => setForm({ ...form, max_concurrent: Number(e.target.value) })}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100"
            >
              <option value={1}>1 (Paling Aman Anti Rate-Limit)</option>
              <option value={2}>2 (Direkomendasikan)</option>
              <option value={3}>3 (Tercepat)</option>
            </select>
          </label>
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.skip_duplicates}
              onChange={(e) => setForm({ ...form, skip_duplicates: e.target.checked })}
              className="w-4 h-4 accent-rose-600 rounded"
            />
            Lewati otomatis lagu yang sudah pernah diunduh saat menjalankan Download All
          </label>

          <label className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.embed_lyrics}
              onChange={(e) => setForm({ ...form, embed_lyrics: e.target.checked })}
              className="w-4 h-4 accent-rose-600 rounded"
            />
            Sematkan lirik ke metadata file audio jika tersedia di YouTube Music
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Simpan Pengaturan
        </button>
      </form>

      {health && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-zinc-100">
                <Database className="w-4 h-4 text-rose-500" />
                <span>MinIO Object Storage</span>
              </div>
              {health.minio_connected ? (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Terhubung ({health.minio_bucket})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                  <XCircle className="w-3.5 h-3.5" />
                  Terputus
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-zinc-400">
              <div>
                Endpoint: <code className="text-zinc-200">{health.minio_endpoint || "-"}</code>
              </div>
              <div>
                Bucket: <code className="text-zinc-200">{health.minio_bucket || "-"}</code>
              </div>
            </div>

            {health.minio_error && (
              <div className="text-rose-400 text-[11px]">{health.minio_error}</div>
            )}

            {health.minio_console_url && (
              <a
                href={health.minio_console_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka MinIO Console
              </a>
            )}
          </div>

          <div className="rounded-2xl bg-zinc-900/40 border border-zinc-800/80 p-4 space-y-2 text-xs text-zinc-400">
            <div className="flex items-center gap-2 font-semibold text-zinc-200">
              <Cpu className="w-4 h-4 text-rose-500" />
              Diagnostik Sistem
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className={`w-3.5 h-3.5 ${health.ffmpeg_available ? "text-emerald-400" : "text-rose-400"}`} />
                <span>FFmpeg: {health.ffmpeg_available ? "Tersedia" : "Tidak Ditemukan"}</span>
              </div>
              <div>yt-dlp: <code className="text-zinc-200">{health.yt_dlp_version}</code></div>
              <div>ytmusicapi: <code className="text-zinc-200">{health.ytmusicapi_version}</code></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
