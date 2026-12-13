import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, triggerSingleFileDownload } from "../lib/api";
import {
  addTrackToOfflinePlaylist,
  createOfflinePlaylist,
  deleteOfflinePlaylist,
  deleteOfflineTrack,
  fetchAndCacheTrackOffline,
  listOfflinePlaylists,
  listOfflineTracksMeta,
  removeTrackFromOfflinePlaylist,
  toggleOfflineFavorite,
} from "../lib/offlineStore";
import { apiUrl } from "../lib/serverUrl";
import type {
  AudioFormat,
  AuthStatus,
  DownloadJob,
  OfflinePlaylist,
  OfflineTrackMeta,
  PlayableTrack,
  RepeatMode,
  RouteView,
  SettingsModel,
  TrackItem,
  UpNextMoodId,
} from "../lib/types";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info";
  text: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface AppContextValue {
  route: RouteView;
  navigate: (next: RouteView) => void;
  isOnline: boolean;
  authStatus: AuthStatus | null;
  refreshAuth: () => Promise<void>;
  isAuthModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  isMobileModalOpen: boolean;
  setMobileModalOpen: (open: boolean) => void;
  canInstallPwa: boolean;
  triggerPwaInstall: () => Promise<boolean>;
  settings: SettingsModel | null;
  refreshSettings: () => Promise<void>;
  updateSettingsState: (next: SettingsModel) => void;
  downloads: DownloadJob[];
  downloadedVideoIds: Set<string>;
  completedByVideoId: Map<string, DownloadJob>;
  activeJobsByVideoId: Map<string, DownloadJob>;
  enqueueTrack: (track: TrackItem, overrides?: { output_format?: AudioFormat; bitrate?: string }) => Promise<void>;
  enqueueBatchTracks: (tracks: TrackItem[]) => Promise<void>;
  retryJob: (jobId: string) => Promise<void>;
  removeJob: (jobId: string) => Promise<void>;
  clearCompletedJobs: () => Promise<void>;
  isQueueExpanded: boolean;
  setQueueExpanded: (open: boolean) => void;
  // Player & Premium controls
  playerQueue: PlayableTrack[];
  currentTrackIndex: number;
  currentTrack: PlayableTrack | null;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  shuffle: boolean;
  toggleShuffle: () => void;
  autoPlay: boolean;
  toggleAutoPlay: () => void;
  dataSaver: boolean;
  toggleDataSaver: () => void;
  queueSourceLabel: string;
  isAutoQueueLoading: boolean;
  upNextMood: UpNextMoodId;
  changeUpNextMood: (mood: UpNextMoodId) => Promise<void>;
  repeatMode: RepeatMode;
  cycleRepeatMode: () => void;
  volume: number;
  setVolume: (v: number) => void;
  isMuted: boolean;
  toggleMute: () => void;
  isNowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  playTrack: (track: PlayableTrack, queue?: PlayableTrack[]) => void;
  playIndex: (index: number) => void;
  appendToQueue: (track: PlayableTrack) => void;
  removeFromQueue: (index: number) => void;
  startRadioFromTrack: (track: PlayableTrack, playImmediately?: boolean) => Promise<void>;
  playNext: () => void;
  playPrevious: () => void;
  stopPlayer: () => void;
  // True Offline Storage (IndexedDB)
  offlineTracks: OfflineTrackMeta[];
  offlineVideoIds: Set<string>;
  savingOfflineIds: Set<string>;
  offlinePlaylists: OfflinePlaylist[];
  refreshOfflineLibrary: () => Promise<void>;
  saveTrackOffline: (track: PlayableTrack, downloadId?: string | null) => Promise<boolean>;
  removeTrackOffline: (videoId: string) => Promise<void>;
  toggleFavoriteOffline: (videoId: string) => Promise<void>;
  createLocalPlaylist: (name: string) => Promise<void>;
  deleteLocalPlaylist: (id: string) => Promise<void>;
  addToLocalPlaylist: (playlistId: string, videoId: string) => Promise<void>;
  removeFromLocalPlaylist: (playlistId: string, videoId: string) => Promise<void>;
  // Account Likes
  likedVideoIds: Set<string>;
  toggleLikeTrack: (track: PlayableTrack) => Promise<void>;
  // UI helpers
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage["type"], text: string) => void;
  dismissToast: (id: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchFilter: string;
  setSearchFilter: (f: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<RouteView>({ name: "home" });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  const [isMobileModalOpen, setMobileModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [settings, setSettings] = useState<SettingsModel | null>(null);
  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const [isQueueExpanded, setQueueExpanded] = useState(false);

  const [playerQueue, setPlayerQueue] = useState<PlayableTrack[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [autoPlay, setAutoPlay] = useState<boolean>(() => {
    try {
      return localStorage.getItem("ytm_autoplay") !== "false";
    } catch {
      return true;
    }
  });
  const [dataSaver, setDataSaver] = useState<boolean>(() => {
    try {
      return localStorage.getItem("ytm_data_saver") !== "false";
    } catch {
      return true;
    }
  });
  const [queueSourceLabel, setQueueSourceLabel] = useState("");
  const [isAutoQueueLoading, setIsAutoQueueLoading] = useState(false);
  const [upNextMood, setUpNextMood] = useState<UpNextMoodId>("all");
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [volume, setVolumeState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("ytm_volume"));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.9;
    } catch {
      return 0.9;
    }
  });
  const [isMuted, setIsMuted] = useState(false);
  const [isNowPlayingOpen, setNowPlayingOpen] = useState(false);

  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [savingOfflineIds, setSavingOfflineIds] = useState<Set<string>>(new Set());
  const [offlinePlaylists, setOfflinePlaylists] = useState<OfflinePlaylist[]>([]);
  const [likedVideoIds, setLikedVideoIds] = useState<Set<string>>(new Set());
  const recordedPlayKeyRef = useRef<string>("");

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState("all");

  const browserAutoDownloadedRef = useRef<Set<string>>(new Set());
  const autoCachedOfflineRef = useRef<Set<string>>(new Set());
  const settingsRef = useRef<SettingsModel | null>(null);
  settingsRef.current = settings;
  const dataSaverRef = useRef<boolean>(dataSaver);
  dataSaverRef.current = dataSaver;
  const playerQueueRef = useRef<PlayableTrack[]>([]);
  playerQueueRef.current = playerQueue;
  const currentTrackIndexRef = useRef<number>(-1);
  currentTrackIndexRef.current = currentTrackIndex;
  const autoPlaySeedRef = useRef<string | null>(null);
  const playRequestIdRef = useRef<number>(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastMessage["type"], text: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
      window.setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast]
  );

  const navigate = useCallback((next: RouteView) => {
    setRoute(next);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const triggerPwaInstall = useCallback(async () => {
    if (!deferredInstallPrompt) return false;
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
    return choice.outcome === "accepted";
  }, [deferredInstallPrompt]);

  const refreshOfflineLibrary = useCallback(async () => {
    try {
      const [tracks, pls] = await Promise.all([listOfflineTracksMeta(), listOfflinePlaylists()]);
      setOfflineTracks(tracks);
      setOfflinePlaylists(pls);
    } catch {
      // ignore indexedDB errors on unsupported contexts
    }
  }, []);

  useEffect(() => {
    void refreshOfflineLibrary();
  }, [refreshOfflineLibrary]);

  const refreshAuth = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        connected: false,
        mode: "guest",
        auth_method: "guest",
        user_id: null,
        account_name: null,
        account_email: null,
        avatar_url: null,
        google_oauth_enabled: false,
        google_redirect_uri: null,
        error: null,
      });
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const cfg = await api.getSettings();
      setSettings(cfg);
    } catch {
      // ignore offline settings fetch failure
    }
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const authErr = sp.get("auth_error");
    if (authErr) {
      pushToast("error", authErr);
      sp.delete("auth_error");
      const next = sp.toString();
      window.history.replaceState({}, "", next ? `${window.location.pathname}?${next}` : window.location.pathname);
    }
  }, [pushToast]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings, authStatus?.connected, authStatus?.user_id]);

  // Load liked song IDs per authenticated user
  useEffect(() => {
    if (!authStatus?.connected || !isOnline) {
      setLikedVideoIds(new Set());
      return;
    }
    api
      .getLikedSongs()
      .then((res) => setLikedVideoIds(new Set(res.tracks.map((t) => t.video_id))))
      .catch(() => undefined);
  }, [authStatus?.connected, authStatus?.user_id, isOnline]);

  // Real-time SSE listener for Download Queue (per authenticated user)
  useEffect(() => {
    if (!isOnline || !authStatus?.connected) {
      setDownloads([]);
      return;
    }
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      source = new EventSource(apiUrl("/api/events/downloads"), { withCredentials: true });
      source.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            type: "snapshot" | "job_created" | "job_updated" | "job_deleted";
            data: unknown;
          };

          if (payload.type === "snapshot" && Array.isArray(payload.data)) {
            const list = payload.data as DownloadJob[];
            for (const j of list) {
              if (j.status === "completed") {
                browserAutoDownloadedRef.current.add(j.id);
              }
            }
            setDownloads(list);
          } else if (payload.type === "job_created") {
            const job = payload.data as DownloadJob;
            setDownloads((prev) => [job, ...prev.filter((p) => p.id !== job.id)]);
          } else if (payload.type === "job_updated") {
            const job = payload.data as DownloadJob;
            setDownloads((prev) => {
              const exists = prev.some((p) => p.id === job.id);
              return exists ? prev.map((p) => (p.id === job.id ? job : p)) : [job, ...prev];
            });
            if (
              job.status === "completed" &&
              settingsRef.current?.output_mode === "browser" &&
              !browserAutoDownloadedRef.current.has(job.id)
            ) {
              browserAutoDownloadedRef.current.add(job.id);
              triggerSingleFileDownload(job.id);
            }
          } else if (payload.type === "job_deleted") {
            const { id } = payload.data as { id: string };
            setDownloads((prev) => prev.filter((p) => p.id !== id));
          }
        } catch {
          // ignore malformed SSE packet
        }
      };
      source.onerror = () => {
        source?.close();
        reconnectTimer = window.setTimeout(connect, 3500);
      };
    };

    connect();
    return () => {
      source?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [isOnline, authStatus?.connected, authStatus?.user_id]);

  const completedByVideoId = useMemo(() => {
    const map = new Map<string, DownloadJob>();
    for (const d of downloads) {
      if (d.status === "completed" && !map.has(d.video_id)) {
        map.set(d.video_id, d);
      }
    }
    return map;
  }, [downloads]);

  const downloadedVideoIds = useMemo(() => new Set(completedByVideoId.keys()), [completedByVideoId]);
  const offlineVideoIds = useMemo(
    () => new Set(offlineTracks.map((t) => t.video_id)),
    [offlineTracks]
  );

  const activeJobsByVideoId = useMemo(() => {
    const map = new Map<string, DownloadJob>();
    for (const d of downloads) {
      if (["queued", "downloading", "converting", "tagging", "uploading"].includes(d.status)) {
        if (!map.has(d.video_id)) map.set(d.video_id, d);
      }
    }
    return map;
  }, [downloads]);

  const currentTrack = useMemo(() => {
    if (currentTrackIndex < 0 || currentTrackIndex >= playerQueue.length) return null;
    const item = playerQueue[currentTrackIndex];
    if (item.download_id) return item;
    const completed = completedByVideoId.get(item.video_id);
    return completed ? { ...item, download_id: completed.id } : item;
  }, [currentTrackIndex, playerQueue, completedByVideoId]);

  // Record play history after 3 seconds of active playback for personalized recommendations
  useEffect(() => {
    if (!isPlaying || !isOnline || !authStatus?.connected || !currentTrack) return;
    const playKey = `${authStatus.user_id ?? ""}:${currentTrackIndex}:${currentTrack.video_id}`;
    if (recordedPlayKeyRef.current === playKey) return;

    const timer = window.setTimeout(() => {
      recordedPlayKeyRef.current = playKey;
      void api
        .recordPlay({
          video_id: currentTrack.video_id,
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album ?? null,
          duration: currentTrack.duration ?? null,
          thumbnail_url: currentTrack.thumbnail_url ?? null,
        })
        .catch(() => undefined);
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [authStatus?.connected, authStatus?.user_id, currentTrack, currentTrackIndex, isOnline, isPlaying]);

  const fetchAutoPlayTracks = useCallback(
    async (
      seedTrack: PlayableTrack,
      excludeIds: Set<string>,
      mood: UpNextMoodId = "all"
    ): Promise<PlayableTrack[]> => {
      if (isOnline) {
        try {
          const res = await api.getTrackRadio(
            seedTrack.video_id,
            20,
            mood,
            Array.from(excludeIds)
          );
          const remoteTracks: PlayableTrack[] = res.tracks
            .filter((t) => t.video_id && !excludeIds.has(t.video_id))
            .map((t) => ({
              video_id: t.video_id,
              title: t.title,
              artist: t.artist,
              album: t.album,
              duration: t.duration,
              thumbnail_url: t.thumbnail_url,
            }));
          if (remoteTracks.length > 0) return remoteTracks;
        } catch {
          // Fall back to offline library below
        }
      }

      const offlineCandidates = offlineTracks.filter(
        (t) => t.video_id && !excludeIds.has(t.video_id)
      );
      if (offlineCandidates.length === 0) return [];
      const copy = [...offlineCandidates];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.slice(0, 20).map((t) => ({
        video_id: t.video_id,
        title: t.title,
        artist: t.artist,
        album: t.album,
        duration: t.duration,
        thumbnail_url: t.thumbnail_data_url || t.thumbnail_url,
        download_id: t.download_id,
      }));
    },
    [isOnline, offlineTracks]
  );

  const playTrack = useCallback(
    (track: PlayableTrack, queue?: PlayableTrack[]) => {
      const reqId = ++playRequestIdRef.current;
      autoPlaySeedRef.current = null;
      setUpNextMood("all");

      if (queue && queue.length > 1) {
        const idx = queue.findIndex(
          (t) => t.video_id === track.video_id && (track.download_id ? t.download_id === track.download_id : true)
        );
        setPlayerQueue(queue);
        setCurrentTrackIndex(idx >= 0 ? idx : 0);
        setQueueSourceLabel(`Antrean Putar • ${queue.length} lagu`);
        setIsPlaying(true);
        return;
      }

      setPlayerQueue([track]);
      setCurrentTrackIndex(0);
      setQueueSourceLabel(
        `Mix ${track.title}${track.artist ? ` - ${track.artist}` : ""}`
      );
      setIsPlaying(true);

      if (!autoPlay) return;

      setIsAutoQueueLoading(true);
      void fetchAutoPlayTracks(track, new Set([track.video_id]), "all")
        .then((nextTracks) => {
          if (playRequestIdRef.current !== reqId || nextTracks.length === 0) return;
          setPlayerQueue((prev) => {
            const seen = new Set(prev.map((p) => p.video_id));
            const unique = nextTracks.filter((n) => !seen.has(n.video_id));
            return unique.length > 0 ? [...prev, ...unique] : prev;
          });
        })
        .finally(() => {
          if (playRequestIdRef.current === reqId) {
            setIsAutoQueueLoading(false);
          }
        });
    },
    [autoPlay, fetchAutoPlayTracks]
  );

  const playIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= playerQueue.length) return;
      setCurrentTrackIndex(index);
      setIsPlaying(true);
    },
    [playerQueue.length]
  );

  const appendToQueue = useCallback(
    (track: PlayableTrack) => {
      setPlayerQueue((prev) => {
        if (prev.length === 0) {
          setCurrentTrackIndex(0);
          setIsPlaying(true);
          return [track];
        }
        return [...prev, track];
      });
      pushToast("info", `Ditambahkan ke antrean putar: ${track.title}`);
    },
    [pushToast]
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      setPlayerQueue((prev) => prev.filter((_, i) => i !== index));
      setCurrentTrackIndex((curr) => {
        if (index < curr) return curr - 1;
        if (index === curr) return Math.min(curr, Math.max(0, playerQueue.length - 2));
        return curr;
      });
    },
    [playerQueue.length]
  );

  const startRadioFromTrack = useCallback(
    async (track: PlayableTrack, playImmediately = false) => {
      const reqId = ++playRequestIdRef.current;
      setIsAutoQueueLoading(true);
      try {
        const radioTracks = await fetchAutoPlayTracks(track, new Set([track.video_id]), upNextMood);
        if (playRequestIdRef.current !== reqId) return;
        if (playImmediately) {
          setUpNextMood("all");
          setPlayerQueue([track, ...radioTracks]);
          setCurrentTrackIndex(0);
          setQueueSourceLabel(
            `Radio ${track.title}${track.artist ? ` - ${track.artist}` : ""}`
          );
          setIsPlaying(true);
        } else {
          setPlayerQueue((prev) => {
            const existing = new Set(prev.map((p) => p.video_id));
            const uniqueNew = radioTracks.filter((r) => !existing.has(r.video_id));
            return prev.length > 0 ? [...prev, ...uniqueNew] : [track, ...uniqueNew];
          });
        }
        if (radioTracks.length > 0) {
          pushToast("success", `Radio dimuat: ${radioTracks.length} lagu serupa ditambahkan.`);
        }
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal memuat lagu radio.");
      } finally {
        if (playRequestIdRef.current === reqId) {
          setIsAutoQueueLoading(false);
        }
      }
    },
    [fetchAutoPlayTracks, pushToast, upNextMood]
  );

  const changeUpNextMood = useCallback(
    async (mood: UpNextMoodId) => {
      setUpNextMood(mood);
      if (!currentTrack) return;
      const reqId = ++playRequestIdRef.current;
      const idx = Math.max(0, currentTrackIndexRef.current);
      const kept = playerQueueRef.current.slice(0, idx + 1);
      const excludeIds = new Set(kept.map((t) => t.video_id));
      excludeIds.add(currentTrack.video_id);
      autoPlaySeedRef.current = null;
      setIsAutoQueueLoading(true);
      try {
        const nextTracks = await fetchAutoPlayTracks(currentTrack, excludeIds, mood);
        if (playRequestIdRef.current !== reqId) return;
        setPlayerQueue([...kept, ...nextTracks]);
      } finally {
        if (playRequestIdRef.current === reqId) {
          setIsAutoQueueLoading(false);
        }
      }
    },
    [currentTrack, fetchAutoPlayTracks]
  );

  useEffect(() => {
    if (!autoPlay || !currentTrack || repeatMode === "one") return;
    const remaining = playerQueue.length - 1 - currentTrackIndex;
    if (remaining >= 2) return;

    const key = `${currentTrack.video_id}:${upNextMood}:${playerQueue.length}:${isOnline ? "on" : "off"}`;
    if (autoPlaySeedRef.current === key) return;
    autoPlaySeedRef.current = key;

    const reqId = playRequestIdRef.current;
    const exclude = new Set(playerQueueRef.current.map((t) => t.video_id));
    setIsAutoQueueLoading(true);
    void fetchAutoPlayTracks(currentTrack, exclude, upNextMood)
      .then((more) => {
        if (playRequestIdRef.current !== reqId || more.length === 0) return;
        setPlayerQueue((prev) => {
          const seen = new Set(prev.map((t) => t.video_id));
          const unique = more.filter((t) => !seen.has(t.video_id));
          return unique.length > 0 ? [...prev, ...unique] : prev;
        });
      })
      .finally(() => {
        if (playRequestIdRef.current === reqId) {
          setIsAutoQueueLoading(false);
        }
      });
  }, [
    autoPlay,
    currentTrack,
    currentTrackIndex,
    fetchAutoPlayTracks,
    isOnline,
    playerQueue.length,
    repeatMode,
    upNextMood,
  ]);

  const playNext = useCallback(async () => {
    const queue = playerQueueRef.current;
    const currIdx = currentTrackIndexRef.current;
    if (queue.length === 0) return;

    if (shuffle && queue.length > 1) {
      let rand = Math.floor(Math.random() * queue.length);
      if (rand === currIdx) {
        rand = (rand + 1) % queue.length;
      }
      setCurrentTrackIndex(rand);
      setIsPlaying(true);
      return;
    }

    if (currIdx + 1 < queue.length) {
      setCurrentTrackIndex(currIdx + 1);
      setIsPlaying(true);
      return;
    }

    if (repeatMode === "all") {
      setCurrentTrackIndex(0);
      setIsPlaying(true);
      return;
    }

    if (autoPlay && currIdx >= 0 && queue[currIdx]) {
      const seed = queue[currIdx];
      const exclude = new Set(queue.map((t) => t.video_id));
      setIsAutoQueueLoading(true);
      try {
        const more = await fetchAutoPlayTracks(seed, exclude, upNextMood);
        if (more.length > 0) {
          const baseLen = playerQueueRef.current.length;
          setPlayerQueue((prev) => {
            const seen = new Set(prev.map((t) => t.video_id));
            const unique = more.filter((t) => !seen.has(t.video_id));
            return unique.length > 0 ? [...prev, ...unique] : prev;
          });
          setCurrentTrackIndex(baseLen);
          setIsPlaying(true);
          return;
        }
      } finally {
        setIsAutoQueueLoading(false);
      }
    }

    setIsPlaying(false);
  }, [autoPlay, fetchAutoPlayTracks, repeatMode, shuffle, upNextMood]);

  const playPrevious = useCallback(() => {
    if (playerQueue.length === 0) return;
    setCurrentTrackIndex((prev) => {
      if (prev > 0) return prev - 1;
      return repeatMode === "all" ? playerQueue.length - 1 : 0;
    });
    setIsPlaying(true);
  }, [playerQueue.length, repeatMode]);

  const stopPlayer = useCallback(() => {
    playRequestIdRef.current += 1;
    autoPlaySeedRef.current = null;
    setIsPlaying(false);
    setNowPlayingOpen(false);
    setCurrentTrackIndex(-1);
    setPlayerQueue([]);
    setQueueSourceLabel("");
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((v) => !v), []);
  const toggleAutoPlay = useCallback(() => {
    setAutoPlay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ytm_autoplay", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const toggleDataSaver = useCallback(() => {
    setDataSaver((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ytm_data_saver", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const cycleRepeatMode = useCallback(
    () => setRepeatMode((prev) => (prev === "off" ? "all" : prev === "all" ? "one" : "off")),
    []
  );
  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
    try {
      localStorage.setItem("ytm_volume", String(clamped));
    } catch {
      // ignore
    }
  }, []);
  const toggleMute = useCallback(() => setIsMuted((m) => !m), []);

  const saveTrackOffline = useCallback(
    async (track: PlayableTrack, downloadId?: string | null): Promise<boolean> => {
      setSavingOfflineIds((prev) => new Set(prev).add(track.video_id));
      try {
        const resolvedDownloadId = downloadId ?? track.download_id ?? completedByVideoId.get(track.video_id)?.id ?? null;
        await fetchAndCacheTrackOffline(track, resolvedDownloadId, dataSaverRef.current ? "eco" : "high");
        await refreshOfflineLibrary();
        pushToast("success", `Disimpan untuk mode Offline: ${track.title}`);
        return true;
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal menyimpan lagu ke penyimpanan offline.");
        return false;
      } finally {
        setSavingOfflineIds((prev) => {
          const next = new Set(prev);
          next.delete(track.video_id);
          return next;
        });
      }
    },
    [completedByVideoId, pushToast, refreshOfflineLibrary]
  );

  // Auto-cache newly completed downloads to IndexedDB so offline mode works 100% automatically
  useEffect(() => {
    if (!isOnline) return;
    for (const job of downloads) {
      if (job.status !== "completed" || autoCachedOfflineRef.current.has(job.video_id)) continue;
      if (offlineTracks.some((t) => t.video_id === job.video_id)) {
        autoCachedOfflineRef.current.add(job.video_id);
        continue;
      }
      autoCachedOfflineRef.current.add(job.video_id);
      void fetchAndCacheTrackOffline(
        {
          video_id: job.video_id,
          title: job.title,
          artist: job.artist,
          album: job.album,
          duration: job.duration,
          thumbnail_url: job.thumbnail_url,
          download_id: job.id,
        },
        job.id,
        dataSaverRef.current ? "eco" : "high"
      )
        .then(() => refreshOfflineLibrary())
        .catch(() => {
          autoCachedOfflineRef.current.delete(job.video_id);
        });
      break;
    }
  }, [downloads, isOnline, offlineTracks, refreshOfflineLibrary]);

  // Prefetch next queued track's stream URL on server for instant skip/transition
  useEffect(() => {
    if (!isOnline || currentTrackIndex < 0) return;
    const next = playerQueue[currentTrackIndex + 1];
    if (!next || next.download_id || offlineTracks.some((t) => t.video_id === next.video_id)) return;
    const quality = dataSaver ? "eco" : "high";
    void fetch(apiUrl(`/api/preview/${encodeURIComponent(next.video_id)}/prefetch?quality=${quality}`), {
      method: "POST",
    }).catch(() => undefined);
  }, [currentTrackIndex, dataSaver, isOnline, offlineTracks, playerQueue]);

  const removeTrackOffline = useCallback(
    async (videoId: string) => {
      await deleteOfflineTrack(videoId);
      await refreshOfflineLibrary();
      pushToast("info", "Lagu dihapus dari penyimpanan offline perangkat.");
    },
    [pushToast, refreshOfflineLibrary]
  );

  const toggleFavoriteOffline = useCallback(
    async (videoId: string) => {
      await toggleOfflineFavorite(videoId);
      await refreshOfflineLibrary();
    },
    [refreshOfflineLibrary]
  );

  const toggleLikeTrack = useCallback(
    async (track: PlayableTrack) => {
      if (!authStatus?.connected) {
        pushToast("info", "Silakan masuk (Login) terlebih dahulu untuk menyukai lagu.");
        setAuthModalOpen(true);
        return;
      }
      const alreadyLiked = likedVideoIds.has(track.video_id);
      try {
        if (alreadyLiked) {
          await api.unlikeTrack(track.video_id);
          setLikedVideoIds((prev) => {
            const next = new Set(prev);
            next.delete(track.video_id);
            return next;
          });
          pushToast("info", `Dihapus dari Liked Songs: ${track.title}`);
        } else {
          await api.likeTrack({
            video_id: track.video_id,
            title: track.title,
            artist: track.artist,
            album: track.album ?? null,
            duration: track.duration ?? null,
            thumbnail_url: track.thumbnail_url ?? null,
          });
          setLikedVideoIds((prev) => new Set(prev).add(track.video_id));
          pushToast("success", `Disukai: ${track.title}`);
        }
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal memperbarui Liked Songs.");
      }
    },
    [authStatus?.connected, likedVideoIds, pushToast]
  );

  const createLocalPlaylist = useCallback(
    async (name: string) => {
      await createOfflinePlaylist(name);
      await refreshOfflineLibrary();
      pushToast("success", `Playlist offline "${name}" dibuat.`);
    },
    [pushToast, refreshOfflineLibrary]
  );

  const deleteLocalPlaylist = useCallback(
    async (id: string) => {
      await deleteOfflinePlaylist(id);
      await refreshOfflineLibrary();
    },
    [refreshOfflineLibrary]
  );

  const addToLocalPlaylist = useCallback(
    async (playlistId: string, videoId: string) => {
      await addTrackToOfflinePlaylist(playlistId, videoId);
      await refreshOfflineLibrary();
      pushToast("success", "Lagu ditambahkan ke playlist offline.");
    },
    [pushToast, refreshOfflineLibrary]
  );

  const removeFromLocalPlaylist = useCallback(
    async (playlistId: string, videoId: string) => {
      await removeTrackFromOfflinePlaylist(playlistId, videoId);
      await refreshOfflineLibrary();
    },
    [refreshOfflineLibrary]
  );

  const enqueueTrack = useCallback(
    async (track: TrackItem, overrides?: { output_format?: AudioFormat; bitrate?: string }) => {
      if (!authStatus?.connected) {
        pushToast("info", "Silakan masuk (Login) terlebih dahulu untuk mengunduh lagu.");
        setAuthModalOpen(true);
        return;
      }
      try {
        await api.enqueueDownload(track, overrides);
        pushToast("success", `Ditambahkan ke antrean: ${track.title}`);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal menambahkan unduhan.");
      }
    },
    [authStatus?.connected, pushToast]
  );

  const enqueueBatchTracks = useCallback(
    async (tracks: TrackItem[]) => {
      if (!tracks.length) return;
      if (!authStatus?.connected) {
        pushToast("info", "Silakan masuk (Login) terlebih dahulu untuk mengunduh lagu.");
        setAuthModalOpen(true);
        return;
      }
      try {
        const res = await api.enqueueBatch(tracks);
        if (res.enqueued.length > 0) {
          pushToast(
            "success",
            `${res.enqueued.length} lagu masuk antrean` +
              (res.skipped_count > 0 ? ` (${res.skipped_count} duplikat dilewati)` : "")
          );
          setQueueExpanded(true);
        } else {
          pushToast("info", `Semua ${res.skipped_count} lagu sudah pernah diunduh (duplikat dilewati).`);
        }
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal memproses unduhan massal.");
      }
    },
    [pushToast]
  );

  const retryJob = useCallback(
    async (jobId: string) => {
      try {
        await api.retryDownload(jobId);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal mengulang unduhan.");
      }
    },
    [pushToast]
  );

  const removeJob = useCallback(
    async (jobId: string) => {
      try {
        await api.cancelOrDeleteDownload(jobId);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Gagal menghapus item.");
      }
    },
    [pushToast]
  );

  const clearCompletedJobs = useCallback(async () => {
    try {
      await api.clearCompleted();
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Gagal membersihkan riwayat selesai.");
    }
  }, [pushToast]);

  const value: AppContextValue = {
    route,
    navigate,
    isOnline,
    authStatus,
    refreshAuth,
    isAuthModalOpen,
    setAuthModalOpen,
    isMobileModalOpen,
    setMobileModalOpen,
    canInstallPwa: Boolean(deferredInstallPrompt),
    triggerPwaInstall,
    settings,
    refreshSettings,
    updateSettingsState: setSettings,
    downloads,
    downloadedVideoIds,
    completedByVideoId,
    activeJobsByVideoId,
    enqueueTrack,
    enqueueBatchTracks,
    retryJob,
    removeJob,
    clearCompletedJobs,
    isQueueExpanded,
    setQueueExpanded,
    playerQueue,
    currentTrackIndex,
    currentTrack,
    isPlaying,
    setIsPlaying,
    shuffle,
    toggleShuffle,
    autoPlay,
    toggleAutoPlay,
    dataSaver,
    toggleDataSaver,
    queueSourceLabel,
    isAutoQueueLoading,
    upNextMood,
    changeUpNextMood,
    repeatMode,
    cycleRepeatMode,
    volume,
    setVolume,
    isMuted,
    toggleMute,
    isNowPlayingOpen,
    setNowPlayingOpen,
    playTrack,
    playIndex,
    appendToQueue,
    removeFromQueue,
    startRadioFromTrack,
    playNext,
    playPrevious,
    stopPlayer,
    offlineTracks,
    offlineVideoIds,
    savingOfflineIds,
    offlinePlaylists,
    refreshOfflineLibrary,
    saveTrackOffline,
    removeTrackOffline,
    toggleFavoriteOffline,
    createLocalPlaylist,
    deleteLocalPlaylist,
    addToLocalPlaylist,
    removeFromLocalPlaylist,
    likedVideoIds,
    toggleLikeTrack,
    toasts,
    pushToast,
    dismissToast,
    searchQuery,
    setSearchQuery,
    searchFilter,
    setSearchFilter,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
