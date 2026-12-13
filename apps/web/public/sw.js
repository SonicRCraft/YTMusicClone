const CACHE_NAME = "ytmusic-dl-shell-v6";
const IMG_CACHE = "ytmusic-img-v1";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

async function precacheShellAndAssets() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL).catch(() => undefined);
  try {
    const res = await fetch("/", { cache: "no-cache" });
    if (res && res.ok) {
      await cache.put("/", res.clone());
      const html = await res.text();
      const assetMatches = html.match(/\/assets\/[^"'\s>]+\.(js|css)/g) || [];
      const uniqueAssets = [...new Set(assetMatches)];
      if (uniqueAssets.length > 0) {
        await cache.addAll(uniqueAssets).catch(() => undefined);
      }
    }
  } catch {
    // ignore offline install fallback
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShellAndAssets());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE_NAME, IMG_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function fetchWithTimeout(req, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    fetch(req)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Never intercept /api/ requests (SSE, Range streaming audio, or server downloads)
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // Cache cover art thumbnails for offline viewing & data savings
  if (
    url.hostname.endsWith("googleusercontent.com") ||
    url.hostname.endsWith("ggpht.com") ||
    url.hostname.endsWith("ytimg.com")
  ) {
    event.respondWith(
      caches.open(IMG_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req)
            .then((res) => {
              if (res && (res.status === 200 || res.type === "opaque")) {
                cache.put(req, res.clone()).catch(() => undefined);
              }
              return res;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // Cache-first for Vite hashed static assets so offline startup is instant
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        });
      })
    );
    return;
  }

  // Navigation requests: fast timeout fallback to cached "/" for instant offline launch
  if (req.mode === "navigate") {
    event.respondWith(
      fetchWithTimeout(req, 2500)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/", copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match("/").then((cached) => cached || caches.match(req)))
    );
    return;
  }

  // Other same-origin static files
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("/")))
  );
});
