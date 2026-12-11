import React, { useState } from "react";
import {
  Disc3,
  HardDrive,
  Heart,
  History,
  Home,
  ListMusic,
  LogIn,
  Search,
  Settings,
  Smartphone,
  UserCheck,
  UserX,
} from "lucide-react";
import { useApp } from "../context/AppContext";

export const Sidebar: React.FC = () => {
  const { route, navigate, authStatus, setAuthModalOpen, setMobileModalOpen, downloads, offlineTracks } = useApp();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const activeCount = downloads.filter((d) =>
    ["queued", "downloading", "converting", "tagging", "uploading"].includes(d.status)
  ).length;

  const navItems = [
    { id: "home", label: "Beranda", icon: Home, active: route.name === "home" },
    { id: "search", label: "Cari & Eksplorasi", icon: Search, active: route.name === "search" },
    { id: "liked", label: "Liked Songs", icon: Heart, active: route.name === "liked" },
    {
      id: "playlists",
      label: "Koleksi Playlist",
      icon: ListMusic,
      active: route.name === "playlists" || route.name === "playlist",
    },
    {
      id: "offline",
      label: "Musik Offline",
      icon: HardDrive,
      active: route.name === "offline",
      badge: offlineTracks.length > 0 ? offlineTracks.length : undefined,
    },
    {
      id: "history",
      label: "Antrean & Riwayat",
      icon: History,
      active: route.name === "history",
      badge: activeCount > 0 ? activeCount : undefined,
    },
    { id: "settings", label: "Settings", icon: Settings, active: route.name === "settings" },
  ] as const;

  return (
    <aside className="w-64 shrink-0 bg-[#030303] border-r border-white/10 flex flex-col justify-between hidden md:flex">
      <div>
        <button
          type="button"
          onClick={() => navigate({ name: "home" })}
          className="w-full px-5 py-5 flex items-center gap-3 border-b border-white/10 text-left hover:bg-white/[0.02] transition-colors"
        >
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-rose-500 to-red-600 flex items-center justify-center shadow-lg shadow-rose-600/25 shrink-0">
            <Disc3 className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-base tracking-tight text-white">Music</div>
            <div className="text-[11px] text-zinc-400">Audio-Only Downloader</div>
          </div>
        </button>

        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate({ name: item.id })}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  item.active
                    ? "bg-white/10 text-white"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${item.active ? "text-white" : ""}`} />
                  {item.label}
                </span>
                {"badge" in item && item.badge ? (
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-white/10 space-y-2.5">
        <button
          type="button"
          onClick={() => setMobileModalOpen(true)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-medium text-zinc-200 transition-colors"
        >
          <Smartphone className="w-3.5 h-3.5 text-rose-500" />
          Install di HP (iOS / Android)
        </button>

        {authStatus?.connected ? (
          <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3 space-y-2.5">
            <div className="flex items-center gap-2.5">
              {authStatus.avatar_url && !avatarFailed ? (
                <img
                  src={authStatus.avatar_url}
                  alt={authStatus.account_name ?? "Avatar"}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {authStatus.account_name || "Akun Terhubung"}
                </div>
                <div className="text-[11px] text-emerald-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {authStatus.auth_method === "google_oauth" ? "Google OAuth" : "Terhubung"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full text-xs py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 transition-colors"
            >
              Kelola Koneksi Akun
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-zinc-300">
              {authStatus?.expired ? (
                <>
                  <UserX className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-amber-300 font-medium">Sesi Akun Kadaluarsa</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4 text-zinc-400 shrink-0" />
                  <span>Mode Guest (Tanpa Library)</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full text-xs font-semibold py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors"
            >
              {authStatus?.expired ? "Reconnect Akun" : "Hubungkan Akun YTM"}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
