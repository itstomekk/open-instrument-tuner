// Network first, so updates arrive at once. The saved copy is only for being offline.
const CACHE = "open-instrument-tuner-5";
const FILES = [
  "./", "style.css", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png",
  "fonts/instrument-sans-latin-wdth-normal.woff2",
  "js/app.js", "js/engine.js", "js/worklet.js", "js/dsp.js", "js/music.js", "js/draw.js", "js/instrument.js", "js/chords.js", "js/modes.js", "js/book.js",
  "js/vendor/pitchy.js", "js/vendor/fft.js",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("open-instrument-tuner-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
        }
        return response;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
