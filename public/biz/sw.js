// Galaxy Business app service worker: makes the app installable and keeps the app shell available offline.
// Pages and scripts are fetched fresh when you're online (so updates arrive right away) and fall back to the last copy offline.
const CACHE = "biz-shell-v1";
const SHELL = ["/", "/biz/app.js", "/biz/profile.js", "/biz/biz.css", "/css/style.css", "/css/premium.css"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;   // never cache data
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && (res.type === "basic")) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
      return res;
    } catch {
      return (await caches.match(req)) || (req.mode === "navigate" ? await caches.match("/") : null) || Response.error();
    }
  })());
});
