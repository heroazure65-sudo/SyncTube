const CACHE_NAME = "synctube-shell-v85";
const APP_FILES = [
  "./index.html",
  "./privacy-policy.html",
  "./terms.html",
  "./styles.css",
  "./product-ui.css",
  "./turnstile.css",
  "./turnstile-config.js",
  "./motion-sounds.js",
  "./ambient-music.js",
  "./app.js",
  "./watchdog.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./assets/synctube-orbit-mark.webp",
  "./assets/synctube-orbit-mark.webp",
  "./assets/synctube-orbit-mark.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("synctube-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isCriticalModule = /\/(app\.js|firebase-config\.js|watchdog\.js)$/.test(url.pathname);
  const isAppShellAsset = /\/(index\.html|styles\.css|product-ui\.css|turnstile\.css|turnstile-config\.js|motion-sounds\.js)$/.test(url.pathname);

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  if (isCriticalModule || isAppShellAsset) {
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
