// Galaxy Government app service worker: makes the app installable and keeps the app shell for when you're offline.
// Pages and scripts are fetched fresh when you're online, so updates arrive right away. Records are never kept.
const CACHE = "ggov-shell-v5";
const SHELL = ["/", "/gov/app.js", "/gov/me.js", "/gov/companies.js", "/gov/desk.js", "/gov/budget.js", "/gov/start.js", "/gov/papers.js", "/gov/home.js", "/gov/art.js", "/img/gov/capitol.svg", "/gov/app.css", "/fonts/public-sans-var.woff2", "/fonts/merriweather-700.woff2", "/bank/app.css", "/js/government.js", "/js/gov-math.js", "/js/entity-math.js", "/js/stock-math.js", "/js/company-form.js", "/js/bank-icons.js", "/js/dialog.js", "/js/money.js", "/css/style.css", "/css/premium.css"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      return (await caches.match(req)) || (await caches.match("/")) || Response.error();
    }
  })());
});
