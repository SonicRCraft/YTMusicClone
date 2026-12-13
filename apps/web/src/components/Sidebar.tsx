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
    <aside className="w-60 shrink-0 bg-[#0e0e11] border-r border-white/[0.07] flex flex-col justify-between hidden md:flex">
      <div>
        <button
          type="button"
          onClick={() => navigate({ name: "home" })}
          className="w-full px-5 py-4 flex items-center gap-3 border-b border-white/[0.07] text-left hover:bg-white/[0.02] transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-white text-zinc-950 flex items-center justify-center shrink-0">
            <Disc3 className="w-4 h-4" />
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight text-white">Nada</div>
            <div className="text-[11px] text-zinc-500">Personal Audio</div>
          </div>
        </button>

        <nav className="p-3 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate({ name: item.id })}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  item.active
                    ? "bg-white/[0.09] text-white"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${item.active ? "text-amber-400" : ""}`} />
                  {item.label}
                </span>
                {"badge" in item && item.badge ? (
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded-md bg-white/10 text-zinc-200">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-white/[0.07] space-y-2.5">
        <button
          type="button"
          onClick={() => setMobileModalOpen(true)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors"
        >
          <Smartphone className="w-3.5 h-3.5 text-zinc-400" />
          Install di HP
        </button>

        {authStatus?.connected ? (
          <div className="rounded-xl bg-[#121215] border border-white/[0.08] p-3 space-y-2.5">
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
                <div className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {authStatus.account_name || "Akun Terhubung"}
                </div>
                <div className="text-[11px] text-zinc-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {authStatus.auth_method === "google" ? "Google" : "Email"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full text-xs py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200 transition-colors"
            >
              Kelola Akun
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-[#121215] border border-white/[0.08] p-3 space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Guest</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full text-xs font-semibold py-2 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 transition-colors"
            >
              Masuk / Daftar
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
