// DCM Daily service worker: app shell cached for offline use, data always tried fresh first.
const SHELL = "dcm-daily-shell-v2";
const DATA = "dcm-daily-data";
const FILES = ["./", "index.html", "styles.css", "app.js", "manifest.webmanifest", "icons/icon-192.png", "icons/apple-touch-icon.png", "glossary.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // audio, images, links go straight to network
  if (url.pathname.endsWith(".mp3")) return; // let the browser handle audio range requests itself
  if (url.pathname.endsWith("/data/latest.json")) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(DATA).then((c) => c.put("data/latest.json", copy));
        return res;
      }).catch(() => caches.match("data/latest.json", { ignoreSearch: true }))
    );
    return;
  }
  // Shell: network first so updates land quickly, cache when offline
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
