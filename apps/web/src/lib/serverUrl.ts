const STORAGE_KEY = "ytm_server_url";
const DEFAULT_NATIVE_SERVER_URL = "http://192.168.0.100:8000";

export function isNativeMobile(): boolean {
  if (typeof window === "undefined") return false;
  const proto = window.location.protocol;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  return proto === "capacitor:" || proto === "ionic:";
}

export function isDesktopApp(): boolean {
  if (typeof window === "undefined") return false;
  const desk = (window as unknown as { ytmDesktop?: { isDesktop?: boolean } }).ytmDesktop;
  return Boolean(desk?.isDesktop);
}

export function getSavedServerUrl(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) || "").trim().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function setSavedServerUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, "");
  try {
    if (cleaned) {
      localStorage.setItem(STORAGE_KEY, cleaned);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getApiBaseUrl(): string {
  const saved = getSavedServerUrl();
  if (saved) return saved;
  if (isNativeMobile()) return DEFAULT_NATIVE_SERVER_URL;
  return "";
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalized}`;
}
