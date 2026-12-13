import React, { useCallback, useState } from "react";
import { HardDrive, Heart, History, Home, ListMusic, Menu, Search, Settings, Smartphone, UserCheck, WifiOff, X } from "lucide-react";
import { ConnectionWizardModal } from "./components/ConnectionWizardModal";
import { MobileInstallModal } from "./components/MobileInstallModal";
import { MobileNav } from "./components/MobileNav";
import { NowPlayingOverlay } from "./components/NowPlayingOverlay";
import { QueueDrawer } from "./components/QueueDrawer";
import { SearchBar } from "./components/SearchBar";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { AppProvider, useApp } from "./context/AppContext";
import { api } from "./lib/api";
import type { SearchResponse } from "./lib/types";
import { ArtistPage } from "./pages/ArtistPage";
import { DetailPage } from "./pages/DetailPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { OfflinePage } from "./pages/OfflinePage";
import { PlaylistsPage } from "./pages/PlaylistsPage";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";

const AppShell: React.FC = () => {
  const {
    route,
    navigate,
    isOnline,
    searchQuery,
    searchFilter,
    setSearchFilter,
    authStatus,
    setAuthModalOpen,
    setMobileModalOpen,
  } = useApp();

  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [headerAvatarFailed, setHeaderAvatarFailed] = useState(false);

  const runSearch = useCallback(async (q: string, filter: string) => {
    if (!q.trim()) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const data = await api.search(q.trim(), filter);
      setSearchResults(data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Pencarian gagal.");
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const handleSubmitSearch = (q: string) => {
    void runSearch(q, searchFilter);
  };

  const handleChangeFilter = (nextFilter: string) => {
    setSearchFilter(nextFilter);
    if (searchQuery.trim()) {
      void runSearch(searchQuery, nextFilter);
    }
  };

  return (
    <div className="h-[100dvh] flex bg-[#07080f] text-zinc-100 overflow-hidden">
      <Sidebar />

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 md:hidden flex">
          <div className="w-64 bg-[#0b0d18] border-r border-white/10 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)] flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold bg-gradient-to-r from-violet-300 via-fuchsia-200 to-cyan-300 bg-clip-text text-transparent">
                  AuraMusic
                </span>
                <button type="button" onClick={() => setMobileNavOpen(false)} className="text-zinc-400">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-1">
                {[
                  { id: "home" as const, label: "Beranda", icon: Home },
                  { id: "search" as const, label: "Cari & Eksplorasi", icon: Search },
                  { id: "liked" as const, label: "Liked Songs", icon: Heart },
                  { id: "playlists" as const, label: "Koleksi Playlist", icon: ListMusic },
                  { id: "offline" as const, label: "Musik Offline", icon: HardDrive },
                  { id: "history" as const, label: "Antrean & Riwayat", icon: History },
                  { id: "settings" as const, label: "Settings", icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        navigate({ name: item.id });
                        setMobileNavOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-zinc-200 hover:bg-white/10"
                    >
                      <Icon className="w-4 h-4 text-violet-400" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setMobileModalOpen(true);
                }}
                className="w-full py-2 rounded-xl bg-white/10 border border-white/10 text-xs font-medium text-zinc-200 flex items-center justify-center gap-2"
              >
                <Smartphone className="w-3.5 h-3.5 text-violet-400" />
                Install di HP (iOS / Android)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setAuthModalOpen(true);
                }}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-xs font-semibold text-white shadow-lg shadow-violet-600/20"
              >
                {authStatus?.connected ? "Kelola Akun" : "Login / Daftar"}
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div
        className="flex-1 flex flex-col min-w-0 overflow-hidden"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 75% 42% at 15% 0%, rgba(124, 58, 237, 0.22), transparent 60%), radial-gradient(ellipse 55% 35% at 85% 0%, rgba(6, 182, 212, 0.14), transparent 55%)",
        }}
      >
        <header className="px-2.5 sm:px-6 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-2.5 sm:py-3 border-b border-white/[0.08] flex items-center gap-1.5 sm:gap-2.5 bg-[#07080f]/90 md:backdrop-blur-md">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="p-2 rounded-xl bg-white/10 text-zinc-300 md:hidden shrink-0"
            aria-label="Menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <SearchBar onSubmitSearch={handleSubmitSearch} />

          <button
            type="button"
            onClick={() => setMobileModalOpen(true)}
            className="hidden sm:inline-flex p-2 sm:px-3 sm:py-2 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-zinc-200 items-center gap-1.5 text-xs font-medium shrink-0"
            title="Install di iOS / Android (QR Code)"
          >
            <Smartphone className="w-4 h-4 text-violet-400" />
            <span className="hidden lg:inline">Install HP</span>
          </button>

          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className={`inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors shrink-0 ${
              authStatus?.connected
                ? "bg-white/[0.08] border-white/15 text-zinc-100 hover:bg-white/15"
                : "bg-white/10 border-white/10 text-zinc-200 hover:bg-white/15"
            }`}
          >
            {authStatus?.connected && authStatus.avatar_url && !headerAvatarFailed ? (
              <img
                src={authStatus.avatar_url}
                alt={authStatus.account_name ?? "Avatar"}
                referrerPolicy="no-referrer"
                onError={() => setHeaderAvatarFailed(true)}
                className="w-6 h-6 rounded-full object-cover"
              />
            ) : (
              <UserCheck className="w-4 h-4 text-emerald-400" />
            )}
            <span className="hidden sm:inline max-w-[130px] truncate">
              {authStatus?.connected ? authStatus.account_name || "Akun Aktif" : "Login Google"}
            </span>
          </button>
        </header>

        {!isOnline && (
          <div className="px-4 py-2 bg-amber-950/70 border-b border-amber-700/50 flex items-center justify-between gap-3 text-xs text-amber-200">
            <span className="flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Anda sedang Offline — Putar lagu yang tersimpan di perangkat.</span>
            </span>
            <button
              type="button"
              onClick={() => navigate({ name: "offline" })}
              className="px-3 py-1 rounded-full bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-100 shrink-0"
            >
              Buka Musik Offline
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-7 py-4 sm:py-5">
          <div className="max-w-7xl mx-auto">
            {route.name === "home" && <HomePage />}
            {route.name === "search" && (
              <SearchPage
                results={searchResults}
                loading={searchLoading}
                error={searchError}
                onChangeFilter={handleChangeFilter}
              />
            )}
            {route.name === "liked" && <DetailPage kind="liked" />}
            {route.name === "playlists" && <PlaylistsPage />}
            {route.name === "offline" && <OfflinePage />}
            {route.name === "album" && <DetailPage kind="album" id={route.id} />}
            {route.name === "playlist" && <DetailPage kind="playlist" id={route.id} />}
            {route.name === "artist" && <ArtistPage channelId={route.id} />}
            {route.name === "history" && <HistoryPage />}
            {route.name === "settings" && <SettingsPage />}
          </div>
        </main>

        <QueueDrawer />
        <MobileNav />
      </div>

      <NowPlayingOverlay />
      <ConnectionWizardModal />
      <MobileInstallModal />
      <ToastContainer />
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <AppShell />
  </AppProvider>
);

export default App;
