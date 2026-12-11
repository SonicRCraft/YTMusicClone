import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Chrome,
  Cookie,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../context/AppContext";
import type { GoogleOAuthStartResponse } from "../lib/types";

type TabType = "google" | "cookies" | "headers" | "browser";

export const ConnectionWizardModal: React.FC = () => {
  const { isAuthModalOpen, setAuthModalOpen, authStatus, refreshAuth, pushToast } = useApp();
  const [tab, setTab] = useState<TabType>("google");

  // Google OAuth state
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [clientIdPreview, setClientIdPreview] = useState<string | null>(null);
  const [showCredForm, setShowCredForm] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [oauthSession, setOauthSession] = useState<GoogleOAuthStartResponse | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  // Cookie / Header state
  const [cookiesText, setCookiesText] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAuthModalOpen) {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      setOauthSession(null);
      setError(null);
      return;
    }

    api
      .getGoogleOAuthConfig()
      .then((cfg) => {
        setGoogleConfigured(cfg.configured);
        setClientIdPreview(cfg.client_id_preview);
        setShowCredForm(!cfg.configured);
      })
      .catch(() => null);
  }, [isAuthModalOpen]);

  // Poll Google Device Flow when user_code is active
  useEffect(() => {
    if (!oauthSession || !isAuthModalOpen) return;
    const intervalMs = Math.max(3000, (oauthSession.interval || 5) * 1000);

    const timer = window.setInterval(async () => {
      try {
        const res = await api.pollGoogleOAuth(oauthSession.device_code);
        if (res.status === "authorized") {
          window.clearInterval(timer);
          pollTimerRef.current = null;
          setOauthSession(null);
          await refreshAuth();
          pushToast("success", `Login Google berhasil: ${res.auth?.account_name ?? "YouTube Music"}`);
          setAuthModalOpen(false);
        } else if (res.status === "failed") {
          window.clearInterval(timer);
          pollTimerRef.current = null;
          setOauthSession(null);
          setError(res.error ?? "Otorisasi Google dibatalkan atau gagal.");
        }
      } catch {
        // retry on next tick
      }
    }, intervalMs);

    pollTimerRef.current = timer;
    return () => window.clearInterval(timer);
  }, [oauthSession, isAuthModalOpen, refreshAuth, pushToast, setAuthModalOpen]);

  if (!isAuthModalOpen) return null;

  const handleStartGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const payload =
        showCredForm || !googleConfigured
          ? { client_id: clientId, client_secret: clientSecret }
          : undefined;
      const started = await api.startGoogleOAuth(payload);
      setOauthSession(started);
      setGoogleConfigured(true);
      setShowCredForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memulai login Google.");
    } finally {
      setLoading(false);
    }
  };

  const handleCookiesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const status = await api.connectCookiesFile(file);
      await refreshAuth();
      pushToast("success", `Terhubung ke akun: ${status.account_name ?? "YouTube Music"}`);
      setAuthModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memvalidasi file cookies.");
    } finally {
      setLoading(false);
    }
  };

  const handleConnectCookiesText = async () => {
    if (!cookiesText.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const status = await api.connectCookiesText(cookiesText);
      await refreshAuth();
      pushToast("success", `Terhubung ke akun: ${status.account_name ?? "YouTube Music"}`);
      setAuthModalOpen(false);
      setCookiesText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memvalidasi cookies.");
    } finally {
      setLoading(false);
    }
  };

  const handleConnectHeaders = async () => {
    if (!headersText.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const status = await api.connectHeaders(headersText);
      await refreshAuth();
      pushToast("success", `Terhubung ke akun: ${status.account_name ?? "YouTube Music"}`);
      setAuthModalOpen(false);
      setHeadersText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memvalidasi request headers.");
    } finally {
      setLoading(false);
    }
  };

  const handleBrowserImport = async (browser: "chrome" | "edge" | "firefox" | "brave") => {
    setError(null);
    setLoading(true);
    try {
      const status = await api.importBrowser(browser);
      await refreshAuth();
      pushToast("success", `Berhasil impor sesi dari ${browser}: ${status.account_name ?? "YouTube Music"}`);
      setAuthModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Gagal mengimpor dari ${browser}.`);
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      await api.disconnectAuth();
      await refreshAuth();
      pushToast("info", "Koneksi akun YouTube Music diputuskan.");
      setAuthModalOpen(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Hubungkan Akun YouTube Music</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Login dengan Google (direkomendasikan) atau cookies.txt untuk mengakses Library & kualitas penuh.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {authStatus?.connected && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-950/40 border border-emerald-700/40 px-4 py-3">
              <div className="text-xs">
                <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    Akun Aktif: {authStatus.account_name || "YouTube Music"} (
                    {authStatus.auth_method === "google_oauth" ? "Google OAuth" : "Cookies"})
                  </span>
                </div>
                <div className="text-emerald-400/80 mt-0.5">
                  {authStatus.auth_method === "google_oauth" && !authStatus.has_cookies_file
                    ? "Opsional: Anda juga dapat menambahkan cookies.txt jika ingin stream audio 256kbps akun Premium."
                    : "Sesi aktif dan siap digunakan."}
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950 border border-zinc-700 hover:border-rose-700 text-xs font-medium text-rose-300 transition-colors shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Putuskan
              </button>
            </div>
          )}

          {/* Method Tabs */}
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setTab("google");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                tab === "google" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-rose-500" />
              Google
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("cookies");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                tab === "cookies" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Cookie className="w-3.5 h-3.5" />
              cookies.txt
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("headers");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                tab === "headers" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Headers
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("browser");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                tab === "browser" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Chrome className="w-3.5 h-3.5" />
              Browser
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-700/60 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {tab === "google" && (
            <div className="space-y-3.5">
              {!oauthSession ? (
                <>
                  <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 text-xs text-zinc-300 space-y-1.5">
                    <div className="font-semibold text-white">Login Resmi Menggunakan Akun Google (OAuth):</div>
                    <p className="text-zinc-400">
                      Cukup masukkan Google OAuth Client ID & Secret tipe <strong>TVs and Limited Input devices</strong>{" "}
                      sekali saja (gratis dari Google Cloud Console), lalu Anda bisa login langsung lewat halaman resmi
                      Google dari PC maupun HP.
                    </p>
                    <details className="pt-1 text-zinc-400">
                      <summary className="cursor-pointer text-rose-400 hover:underline font-medium">
                        Lihat panduan 3 langkah membuat Google OAuth Client (sekali seumur hidup)
                      </summary>
                      <ol className="list-decimal list-inside space-y-1 mt-2 text-[11px]">
                        <li>
                          Buka{" "}
                          <a
                            href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-400 underline"
                          >
                            Google Cloud Console → YouTube Data API v3
                          </a>{" "}
                          lalu klik <strong>Enable</strong>.
                        </li>
                        <li>
                          Buka menu <strong>Credentials → Create Credentials → OAuth client ID</strong>, pilih
                          Application type: <strong>TVs and Limited Input devices</strong>.
                        </li>
                        <li>Salin <strong>Client ID</strong> dan <strong>Client Secret</strong> ke kolom di bawah.</li>
                      </ol>
                    </details>
                  </div>

                  {googleConfigured && !showCredForm ? (
                    <div className="flex items-center justify-between rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="text-zinc-400">Client ID tersimpan: </span>
                        <code className="text-zinc-200">{clientIdPreview}</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCredForm(true)}
                        className="text-rose-400 hover:underline font-medium"
                      >
                        Ubah
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder="Google OAuth Client ID (xxxx.apps.googleusercontent.com)"
                        className="w-full rounded-xl bg-zinc-900 border border-zinc-800 focus:border-rose-500 focus:outline-none px-3.5 py-2.5 text-xs font-mono text-zinc-100"
                      />
                      <input
                        type="password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                        placeholder="Google OAuth Client Secret"
                        className="w-full rounded-xl bg-zinc-900 border border-zinc-800 focus:border-rose-500 focus:outline-none px-3.5 py-2.5 text-xs font-mono text-zinc-100"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={loading || ((showCredForm || !googleConfigured) && (!clientId.trim() || !clientSecret.trim()))}
                    onClick={() => void handleStartGoogleLogin()}
                    className="w-full py-2.5 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-50 text-xs font-semibold text-zinc-950 flex items-center justify-center gap-2 transition-colors"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4 text-rose-600" />}
                    Login dengan Google
                  </button>
                </>
              ) : (
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-5 text-center space-y-4">
                  <div className="text-xs text-zinc-300">
                    Masukkan kode di bawah ini pada halaman otorisasi Google, lalu klik <strong>Allow / Izinkan</strong>:
                  </div>

                  <div className="flex items-center justify-center gap-2">
                    <div className="px-5 py-3 rounded-xl bg-zinc-950 border border-zinc-700 text-2xl font-mono font-bold tracking-widest text-white">
                      {oauthSession.user_code}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(oauthSession.user_code);
                        setCodeCopied(true);
                        window.setTimeout(() => setCodeCopied(false), 2000);
                      }}
                      className="p-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                      title="Salin Kode"
                    >
                      {codeCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>

                  <a
                    href={oauthSession.verification_url_complete}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Buka Halaman Login Google
                  </a>

                  <div className="flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                    <span>Menunggu persetujuan dari akun Google Anda...</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setOauthSession(null)}
                    className="text-xs text-zinc-500 hover:text-zinc-300 underline"
                  >
                    Batalkan
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "cookies" && (
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 text-xs text-zinc-300 space-y-1.5">
                <div className="font-semibold text-white">Unggah atau Tempel cookies.txt:</div>
                <ol className="list-decimal list-inside space-y-1 text-zinc-400">
                  <li>
                    Login ke <code className="text-zinc-200">music.youtube.com</code> di browser Anda.
                  </li>
                  <li>
                    Ekspor cookies halaman tersebut dalam format Netscape menggunakan ekstensi{" "}
                    <span className="text-zinc-200">Get cookies.txt LOCALLY</span>.
                  </li>
                  <li>Unggah file <code className="text-zinc-200">cookies.txt</code> atau tempel isinya di bawah ini.</li>
                </ol>
              </div>

              <label className="flex items-center justify-center gap-2 w-full py-3 rounded-xl border border-dashed border-zinc-700 hover:border-rose-500/70 bg-zinc-900/40 hover:bg-zinc-900 text-xs font-medium text-zinc-200 cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-rose-500" />
                <span>Pilih File cookies.txt</span>
                <input type="file" accept=".txt" onChange={handleCookiesFile} className="hidden" />
              </label>

              <textarea
                rows={5}
                value={cookiesText}
                onChange={(e) => setCookiesText(e.target.value)}
                placeholder="# Netscape HTTP Cookie File&#10;.youtube.com	TRUE	/	TRUE	..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 focus:border-rose-500 focus:outline-none p-3 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
              />

              <button
                type="button"
                disabled={loading || !cookiesText.trim()}
                onClick={() => void handleConnectCookiesText()}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Simpan & Validasi Cookies
              </button>
            </div>
          )}

          {tab === "headers" && (
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 text-xs text-zinc-300 space-y-1.5">
                <div className="font-semibold text-white">Cara menyalin Request Headers dari DevTools:</div>
                <ol className="list-decimal list-inside space-y-1 text-zinc-400">
                  <li>
                    Buka <code className="text-zinc-200">music.youtube.com</code> (pastikan sudah login) dan tekan{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">F12</kbd>.
                  </li>
                  <li>
                    Buka tab <strong>Network</strong>, filter <code className="text-zinc-200">/browse</code>, lalu klik salah satu request.
                  </li>
                  <li>
                    Salin bagian <strong>Request Headers</strong> (yang berisi header <code className="text-zinc-200">Cookie: ...</code>) dan tempel di bawah.
                  </li>
                </ol>
              </div>

              <textarea
                rows={6}
                value={headersText}
                onChange={(e) => setHeadersText(e.target.value)}
                placeholder="Cookie: SAPISID=...; __Secure-3PAPISID=...&#10;User-Agent: Mozilla/5.0 ..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 focus:border-rose-500 focus:outline-none p-3 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
              />

              <button
                type="button"
                disabled={loading || !headersText.trim()}
                onClick={() => void handleConnectHeaders()}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Hubungkan via Headers
              </button>
            </div>
          )}

          {tab === "browser" && (
            <div className="space-y-3">
              <p className="text-xs text-zinc-400">
                Impor otomatis sesi <code className="text-zinc-200">music.youtube.com</code> dari browser yang terpasang di PC ini.
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                {(["chrome", "edge", "firefox", "brave"] as const).map((browser) => (
                  <button
                    key={browser}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleBrowserImport(browser)}
                    className="py-3 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-100 capitalize flex items-center justify-center gap-2 transition-colors"
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Chrome className="w-4 h-4 text-rose-500" />}
                    Import {browser}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
