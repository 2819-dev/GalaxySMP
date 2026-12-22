// Galaxy Business app service worker: makes the app installable, keeps the app shell and the pages you last looked at
// available offline, and shows notifications. Pages and scripts are fetched fresh when you're online (so updates arrive
// right away) and fall back to the last copy offline. A short list of read-only data (your companies, portfolio, today's
// briefing) is also kept on this device so the app still opens without internet. It is wiped when you sign out.
const CACHE = "biz-shell-v19";
const DATA = "biz-data-v1";
const SHELL = ["/", "/biz/theme.js", "/biz/app.js", "/biz/profile.js", "/biz/pages.js", "/biz/workspace.js", "/biz/kit.js", "/biz/biz.css", "/biz/look.css", "/biz/delight.js", "/biz/linked.js", "/biz/linked.css", "/biz/tools.js", "/biz/mall.js", "/biz/mall.css", "/biz/commerce.js", "/biz/monetize.js", "/biz/plans.js", "/biz/trust.js", "/biz/social.js", "/biz/images.js", "/biz/logos.js", "/biz/logo-render.js", "/biz/logo-editor.js", "/biz/logo-ideas.js", "/biz/logo-pixels.js", "/biz/logo-upload.js", "/biz/logo-icons.js", "/biz/logos.css", "/js/company-form.js", "/js/entity-math.js", "/css/style.css", "/css/premium.css"];
const READABLE = [/^\/api\/me$/, /^\/api\/biz\/me$/, /^\/api\/stocks$/, /^\/api\/stocks\/\d+$/, /^\/api\/stocks\/\d+\/business$/, /^\/api\/b2b$/,
  /^\/api\/biz\/(briefing|watchlist|portfolio-insights|digest|search|admin\/overview)$/, /^\/api\/biz\/\d+\/(rep|investor|insights)$/, /^\/api\/inbox$/];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE && k !== DATA) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", (e) => { if (e.data === "clear-data") e.waitUntil(caches.delete(DATA)); });

self.addEventListener("fetch", (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    if (!READABLE.some((r) => r.test(url.pathname))) return;   // everything else is never kept
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(DATA)).put(new Request(url.pathname + url.search), res.clone());
        return res;
      } catch {
        const hit = await caches.match(new Request(url.pathname + url.search), { cacheName: DATA });
        return hit || new Response(JSON.stringify({ ok: false, error: "You're offline." }), { status: 503, headers: { "Content-Type": "application/json" } });
      }
    })());
    return;
  }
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

// ---- notifications ----
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(data.title || "Galaxy Business", {
    body: data.body || "", icon: "/biz/icon-192.png?v=2", badge: "/biz/icon-192.png?v=2", tag: data.tag || undefined, renotify: Boolean(data.tag), data: { url: data.url || "/" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let url = new URL(event.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) url = new URL("/", self.location.origin);
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); if ("navigate" in w) await w.navigate(url.href).catch(() => {}); return; }
    }
    await self.clients.openWindow(url.href);
  })());
});
