/* Granth student PWA service worker.
 * Network-first for pages (data must be fresh: attendance, fees). If offline, falls back to the last
 * cached copy of that page, so students can still see their ID card / QR at the gate with poor signal.
 * API responses and authenticated files are never cached. */
const CACHE = "granth-v1";
self.addEventListener("install", (e) => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  const isStatic = url.pathname.startsWith("/_next/static/");
  if (isStatic) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const c = res.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return res; })));
    return;
  }
  if (req.mode === "navigate" && url.pathname.includes("/student")) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const c = res.clone(); caches.open(CACHE).then((x) => x.put(req, c)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || new Response("<h1>You are offline</h1><p>Reconnect to load this page.</p>", { headers: { "content-type": "text/html" } }))));
  }
});
