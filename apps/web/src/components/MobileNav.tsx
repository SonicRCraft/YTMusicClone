import React from "react";
import { HardDrive, Heart, History, Home, ListMusic, Search } from "lucide-react";
import { useApp } from "../context/AppContext";

export const MobileNav: React.FC = () => {
  const { route, navigate, downloads, offlineTracks } = useApp();
  const activeCount = downloads.filter((d) =>
    ["queued", "downloading", "converting", "tagging", "uploading"].includes(d.status)
  ).length;

  const items = [
    { id: "home" as const, label: "Beranda", icon: Home, active: route.name === "home" },
    { id: "search" as const, label: "Cari", icon: Search, active: route.name === "search" },
    { id: "offline" as const, label: "Offline", icon: HardDrive, active: route.name === "offline", badge: offlineTracks.length },
    {
      id: "playlists" as const,
      label: "Koleksi",
      icon: ListMusic,
      active: route.name === "playlists" || route.name === "playlist" || route.name === "liked",
    },
    { id: "history" as const, label: "Antrean", icon: History, active: route.name === "history", badge: activeCount },
  ];

  void Heart;

  return (
    <nav className="md:hidden border-t border-white/10 bg-[#0b0d18] grid grid-cols-5 pb-[env(safe-area-inset-bottom)]">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => navigate({ name: item.id })}
            className={`relative flex flex-col items-center justify-center py-2 text-[10px] font-medium transition-colors ${
              item.active ? "text-violet-300" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {item.active ? (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-gradient-to-r from-violet-400 to-cyan-400" />
            ) : null}
            <div className="relative">
              <Icon className="w-4 h-4" />
              {item.badge ? (
                <span className="absolute -top-1.5 -right-2.5 px-1 min-w-[14px] h-[14px] rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-[9px] flex items-center justify-center">
                  {item.badge}
                </span>
              ) : null}
            </div>
            <span className="mt-1">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
