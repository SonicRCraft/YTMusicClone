import React, { useState } from "react";
import { CheckCircle2, Loader2, LogIn, LogOut, Mail, ShieldCheck, UserPlus, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { apiUrl } from "../lib/serverUrl";

type AuthModeTab = "login" | "register";

export const ConnectionWizardModal: React.FC = () => {
  const { isAuthModalOpen, setAuthModalOpen, authStatus, refreshAuth, refreshSettings, pushToast } = useApp();
  const [tab, setTab] = useState<AuthModeTab>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isAuthModalOpen) return null;

  const handleClose = () => {
    setErrorMsg(null);
    setAuthModalOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      if (tab === "register") {
        await api.register({ name: name.trim(), email: email.trim(), password });
        pushToast("success", "Akun baru berhasil dibuat dan masuk!");
      } else {
        await api.login({ email: email.trim(), password });
        pushToast("success", "Berhasil masuk ke akun Anda.");
      }
      await refreshAuth();
      await refreshSettings();
      setPassword("");
      handleClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memproses autentikasi.");
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = () => {
    window.location.href = apiUrl("/api/auth/google/login");
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await api.logout();
      await refreshAuth();
      await refreshSettings();
      pushToast("info", "Anda telah keluar dari akun.");
      handleClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div>
            <h2 className="text-base font-semibold text-white">
              {authStatus?.connected ? "Akun Saya" : "Masuk atau Daftar Akun"}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Setiap pengguna memiliki playlist, Liked Songs, dan riwayat unduhan masing-masing.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {authStatus?.connected ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4">
                {authStatus.avatar_url ? (
                  <img
                    src={authStatus.avatar_url}
                    alt={authStatus.account_name ?? "Avatar"}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border border-white/20 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">
                    {authStatus.account_name || "Pengguna"}
                  </div>
                  {authStatus.account_email && (
                    <div className="text-xs text-zinc-300 truncate">{authStatus.account_email}</div>
                  )}
                  <div className="text-[11px] text-emerald-300 mt-0.5">
                    {authStatus.auth_method === "google"
                      ? "Terhubung via Google Account"
                      : "Terhubung via Email & Password"}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLogout()}
                className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                Keluar (Logout)
              </button>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
                  {errorMsg}
                </div>
              )}

              {/* Standard Web Google OAuth Button */}
              {authStatus?.google_oauth_enabled ? (
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2.5 shadow-sm transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-rose-600" />
                  Lanjutkan dengan Google
                </button>
              ) : (
                <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 text-[11px] text-zinc-400 space-y-1">
                  <div className="font-medium text-zinc-300">Login Google OAuth belum diaktifkan admin</div>
                  <div>
                    Isi <code className="text-zinc-200">GOOGLE_CLIENT_ID</code> &amp;{" "}
                    <code className="text-zinc-200">GOOGLE_CLIENT_SECRET</code> (tipe <b>Web application</b>) di
                    server dengan Redirect URI:{" "}
                    <code className="text-zinc-200 break-all">
                      {authStatus?.google_redirect_uri || `${window.location.origin}/api/auth/google/callback`}
                    </code>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                <div className="h-px flex-1 bg-zinc-800" />
                <span>atau gunakan Email</span>
                <div className="h-px flex-1 bg-zinc-800" />
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setTab("login");
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    tab === "login" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("register");
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    tab === "register" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Daftar Baru
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                {tab === "register" && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-zinc-400">Nama Lengkap</span>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Nama Anda"
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-rose-500"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-400">Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-rose-500"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-400">Password</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-rose-500"
                  />
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : tab === "register" ? (
                    <UserPlus className="w-4 h-4" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  {tab === "register" ? "Buat Akun & Masuk" : "Masuk dengan Email"}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
