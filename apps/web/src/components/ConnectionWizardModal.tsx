import React, { useState } from "react";
import { Disc3, Loader2, LogOut, X } from "lucide-react";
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
        pushToast("success", "Akun berhasil dibuat.");
      } else {
        await api.login({ email: email.trim(), password });
        pushToast("success", "Berhasil masuk.");
      }
      await refreshAuth();
      await refreshSettings();
      setPassword("");
      handleClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Autentikasi gagal.");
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
      pushToast("info", "Anda telah keluar.");
      handleClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-[380px] rounded-2xl bg-[#111114] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors"
          aria-label="Tutup"
        >
          <X className="w-4 h-4" />
        </button>

        {authStatus?.connected ? (
          <div className="space-y-5 pt-1">
            <div className="flex items-center gap-3.5">
              {authStatus.avatar_url ? (
                <img
                  src={authStatus.avatar_url}
                  alt={authStatus.account_name ?? "Avatar"}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border border-white/15 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-zinc-800 border border-white/10 text-zinc-100 flex items-center justify-center text-base font-semibold shrink-0">
                  {(authStatus.account_name || "U").slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-base font-semibold text-white truncate">
                  {authStatus.account_name || "Pengguna"}
                </div>
                {authStatus.account_email && (
                  <div className="text-xs text-zinc-400 truncate">{authStatus.account_email}</div>
                )}
              </div>
            </div>

            <div className="h-px bg-white/[0.07]" />

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLogout()}
              className="w-full h-11 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-white/10 text-sm font-medium text-zinc-200 flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              Keluar
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center text-center space-y-2 pt-1">
              <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                <Disc3 className="w-5 h-5 text-white" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-white">
                {tab === "login" ? "Masuk ke Nada" : "Buat Akun Baru"}
              </h2>
              <p className="text-xs text-zinc-400">
                Simpan playlist, riwayat putar, dan unduhan Anda.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            {authStatus?.google_oauth_enabled && (
              <>
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full h-11 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-white/10 text-zinc-100 font-medium text-sm flex items-center justify-center gap-2.5 transition-colors"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
                    />
                  </svg>
                  Lanjutkan dengan Google
                </button>

                <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                  <div className="h-px flex-1 bg-white/[0.08]" />
                  <span>atau</span>
                  <div className="h-px flex-1 bg-white/[0.08]" />
                </div>
              </>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              {tab === "register" && (
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap"
                  className="w-full h-11 rounded-lg bg-[#0a0a0c] border border-white/10 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35 transition-colors"
                />
              )}

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full h-11 rounded-lg bg-[#0a0a0c] border border-white/10 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35 transition-colors"
              />

              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min. 6 karakter)"
                className="w-full h-11 rounded-lg bg-[#0a0a0c] border border-white/10 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35 transition-colors"
              />

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-sm font-semibold text-zinc-950 flex items-center justify-center gap-2 transition-colors"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {tab === "register" ? "Buat Akun" : "Masuk"}
              </button>
            </form>

            <div className="text-center text-xs text-zinc-400 pt-1">
              {tab === "login" ? (
                <>
                  Belum punya akun?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setTab("register");
                      setErrorMsg(null);
                    }}
                    className="text-white font-medium hover:underline"
                  >
                    Daftar
                  </button>
                </>
              ) : (
                <>
                  Sudah punya akun?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setTab("login");
                      setErrorMsg(null);
                    }}
                    className="text-white font-medium hover:underline"
                  >
                    Masuk
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
