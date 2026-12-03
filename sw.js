const scope = self.registration.scope;
const cachePrefix = "apex-life-shell:" + scope + ":";
const cacheName = cachePrefix + "2";
const appFiles = new Set([
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/styles.css",
  "css/extras.css",
  "css/appearance.css",
  "js/app.js",
  "js/modules.js",
  "js/weather.js",
  "js/appearance.js",
  "js/extras.js",
  "icons/apex-life-180.png",
  "icons/apex-life-192.png",
  "icons/apex-life-512.png"
].map(file => new URL(file, scope).href));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...appFiles].map(url => new Request(url, {cache: "reload"})))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const previous = keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName);
    await Promise.all(previous.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!appFiles.has(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(url.href);
    return cached || fetch(event.request);
  })());
});
