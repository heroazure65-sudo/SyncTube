const CACHE_NAME = "synctube-shell-v63";
const APP_FILES = [
  "./index.html",
  "./privacy-policy.html",
  "./terms.html",
  "./styles.css",
  "./product-ui.css",
  "./sakura-artwork-loader.js",
  "./assets/vendor/three.min.js",
  "./sakura-artwork.css",
  "./turnstile.css",
  "./turnstile-config.js",
  "./assets/sakura-artwork-part-01.b64",
  "./assets/sakura-artwork-part-02.b64",
  "./assets/sakura-artwork-part-03.b64",
  "./assets/sakura-artwork-part-04.b64",
  "./assets/sakura-artwork-part-05.b64",
  "./assets/sakura-artwork-part-06.b64",
  "./assets/sakura-artwork-part-07.b64",
  "./assets/sakura-artwork-part-08.b64",
  "./motion-sounds.js",
  "./app.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./assets/favicon.svg",
  "./assets/app-icon-192.png",
  "./assets/app-icon-512.png"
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

  const isCriticalModule = /\/(app\.js|firebase-config\.js)$/.test(url.pathname);
  const isAppShellAsset = /\/(index\.html|styles\.css|product-ui\.css|sakura-artwork-loader\.js|sakura-artwork\.css|assets\/vendor\/three\.min\.js|sakura-artwork-part-0[1-8]\.b64|turnstile\.css|turnstile-config\.js|motion-sounds\.js)$/.test(url.pathname);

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
