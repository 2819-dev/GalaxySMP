// Galaxy Business: the standalone business app (biz.galaxymc.us). Sign in, discover companies, open full company
// profiles, run your own businesses, and work with other companies. It uses the same accounts and the same data as GalaxySMP.
import { h, getJson, postJson, field } from "/js/dialog.js";
import { toast } from "/js/site.js";
import { mountStocks } from "/js/stocks.js";
import { mountB2B } from "/js/company-b2b.js";
import { profilePage } from "/biz/profile.js";
import { workspacePage } from "/biz/workspace.js";
import { homePage, businessesPage, morePage, marketMorePage, inboxPage, adminPage } from "/biz/pages.js";
import { safeMount, loadCss } from "/biz/kit.js";
import { install as installDelight, prefs as delight } from "/biz/delight.js";
installDelight();

const app = document.getElementById("app");
const ICONS = {
  showcase: '<rect x="3" y="3" width="8" height="10" rx="2"/><rect x="13" y="3" width="8" height="6" rx="2"/><rect x="13" y="11" width="8" height="10" rx="2"/><rect x="3" y="15" width="8" height="6" rx="2"/>',
  talent: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  projects: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  shop: '<path d="M4 7h16l-1.5 12H5.5z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  discover: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  portfolio: '<path d="M3 17l5-5 4 4 8-9"/><path d="M15 7h5v5"/>',
  network: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>',
  mine: '<path d="M4 21V9l8-5 8 5v12"/><path d="M9 21v-6h6v6"/>',
  businesses: '<path d="M4 21V9l8-5 8 5v12"/><path d="M9 21v-6h6v6"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  plans: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
};
const svg = (name) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("class", "biz-ic"); s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[name]; return s; };

// top bar (desktop): the marketplace first. The phone bottom bar keeps five.
const NAV = [["home", "Home"], ["showcase", "Showcase"], ["talent", "Talent"], ["projects", "Projects"], ["discover", "Discover"], ["network", "Network"], ["portfolio", "Portfolio"], ["businesses", "My companies"], ["more", "More"]];
const TOP_NAV = ["home", "showcase", "talent", "projects", "discover", "network"];
const PHONE_NAV = ["home", "showcase", "projects", "businesses", "more"];
const PHONE_LABEL = { businesses: "Mine" };
// pages that live in their own module: route -> [file, css, export]
const MODULE_PAGES = { talent: ["talent", "talent", "mountTalent"], projects: ["gigs", "gigs", "mountProjects"], showcase: ["showcase", "showcase", "mountShowcase"], shop: ["commerce", "commerce", "mountStoreFeed"], collections: ["social", "social", "mountCollections"], contracts: ["social", "social", "mountMyContracts"], templates: ["social", "social", "mountTemplates"], exports: ["social", "social", "mountExports"], streaks: ["social", "social", "mountStreaks"], extras: ["monetize", "monetize", "mountExtrasShop"], affiliate: ["monetize", "monetize", "mountAffiliate"], sponsor: ["monetize", "monetize", "mountSponsoredBuy"], bookings: ["monetize", "monetize", "mountBookings"], services: ["monetize", "monetize", "mountBookingSetup"], gifts: ["monetize", "monetize", "mountShareGifts"], plans: ["plans", "plans", "mountPlans"], mentors: ["trust", "trust", "mountMentors"], cofounders: ["trust", "trust", "mountCofounders"], fair: ["trust", "trust", "mountFair"], trending: ["trust", "trust", "mountTrendingSkills"], purchases: ["commerce", "commerce", "mountMyPurchases"] };
const TITLES = { collections: "Collections", contracts: "Contracts", templates: "Saved replies", exports: "Export my data", streaks: "Streaks", extras: "Extras", affiliate: "Referrals", sponsor: "Sponsored spots", bookings: "Bookings", services: "My hourly services", gifts: "Share gifts", mentors: "Mentors", cofounders: "Find a co-founder", fair: "Hiring fair", trending: "Trending skills", showcase: "Showcase", talent: "Talent", projects: "Projects", shop: "Shop", purchases: "My purchases", home: "Home", discover: "Discover", portfolio: "Portfolio", businesses: "Businesses", network: "Network", more: "More", plans: "Plans", c: "Company", m: "Workspace", inbox: "Notifications", admin: "Staff tools", "market-more": "Activity and rankings" };
let me = null, biz = null, stop = null, deferredInstall = null;

// ---- theme ----
const theme = () => { try { return localStorage.getItem("biz_theme") || "light"; } catch { return "light"; } };
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "light" ? "#f5f6fb" : "#0b0e1a");
  try { localStorage.setItem("biz_theme", t); } catch { /* ignore */ }
}
applyTheme(theme());

// ---- install as an app ----
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; document.querySelectorAll(".biz-install").forEach((b) => { b.hidden = false; }); });
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
async function install() {
  if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; return; }
  toast(isIos() ? "Tap the Share button, then “Add to Home Screen”." : "Use your browser menu and choose “Install app” or “Add to Home Screen”.");
}
if ("serviceWorker" in navigator && location.hostname.startsWith("biz.")) navigator.serviceWorker.register("/sw.js").catch(() => {});

// ---- start ----
if (!location.hash || location.hash === "#/discover") { /* the app now opens on Home */ }
import("/biz/monetize.js").then((m) => m.captureRef?.()).catch(() => {});
async function boot() {
  // Coming back from Galaxy ID: swap the one-time code in the address for this app's own sign-in
  const back = /^#\/id\/([\w-]{20,100})$/.exec(location.hash);
  if (back) {
    history.replaceState(null, "", location.pathname + location.search + "#/home");
    try { await postJson("/api/id/exchange", { code: decodeURIComponent(back[1]) }); }
    catch (e) { signIn(e.message || "Couldn't sign you in. Try again."); return; }
  }
  let info = null;
  try { info = await getJson("/api/me"); } catch { /* signed out */ }
  if (!info?.user) { signIn(); return; }
  me = info.user;
  try { biz = await getJson("/api/biz/me"); } catch { biz = { tier: "free", tierName: "BIZ", perks: {}, tiers: {}, linked: false, name: me.username }; }
  shell();
  route();
  syncPush();
  import("/biz/social.js").then((m) => m.installQuickSwitch?.({ me, biz, toast })).catch(() => {});
  import("/biz/monetize.js").then((m) => m.claimStoredRef?.()).catch(() => {});
}

// Tell the server that this device's notifications belong to the Business app (keeps them apart from the GalaxySMP site's)
async function syncPush() {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) await postJson("/api/notify/subscribe", { subscription: sub.toJSON(), device: (navigator.userAgent.match(/iPhone|iPad|Android|Windows|Mac|Linux/) || ["Device"])[0], app: "biz" });
  } catch { /* best effort */ }
}

async function signOut() {
  try { await postJson("/api/auth/logout", {}); } catch { /* ignore */ }
  try { navigator.serviceWorker?.controller?.postMessage("clear-data"); await caches.delete("biz-data-v1"); } catch { /* ignore */ }
  location.hash = ""; location.reload();
}

function signIn(msg = "") {
  const main = /(^|\.)galaxymc\.us$/.test(location.hostname) ? "https://galaxymc.us" : "";
  app.replaceChildren(h("div", { class: "biz-auth" }, h("div", { class: "biz-auth-card" },
    h("img", { class: "biz-logo", src: "/biz/icon-192.png", alt: "", width: 44, height: 44 }),
    h("h1", { text: "Galaxy Business" }),
    h("p", { text: "Start a company, trade shares, hire a team and do business with other companies." }),
    msg ? h("p", { class: "form-error", role: "alert", text: msg }) : null,
    h("a", { class: "btn btn-primary", href: `${main}/id?to=biz`, text: "Sign in with Galaxy ID" }),
    h("p", { class: "text-3 small" }, "Already signed in on galaxymc.us? Tap the button and you are in. No account yet? Create one on ", h("a", { href: "https://galaxymc.us/community", text: "galaxymc.us" }), ". Your Galaxy+ or Galaxy Pro+ plan carries over as BIZ+ or BIZ Pro+."))));
}

function shell() {
  const tierCls = biz.tier === "pro" ? "pro" : biz.tier === "plus" ? "plus" : "";
  const links = NAV.filter(([k]) => TOP_NAV.includes(k)).map(([k, l]) => h("a", { class: "biz-pill", href: `#/${k}`, "data-r": k }, l));
  const tabs = NAV.filter(([k]) => PHONE_NAV.includes(k)).map(([k, l]) => h("a", { class: "biz-tab", href: `#/${k}`, "data-r": k }, svg(k), PHONE_LABEL[k] || l));
  const initial = (biz.name || me.username || "?").trim().charAt(0).toUpperCase();
  const installBtn = h("button", { type: "button", class: "biz-menu-item biz-install", text: "Install app", onclick: install, hidden: standalone() || !(deferredInstall || isIos()) });
  const menu = h("div", { class: "biz-menu", id: "biz-menu", hidden: true },
    h("div", { class: "biz-menu-head" }, h("b", { text: biz.name || me.username }), h("span", { class: `biz-tier ${tierCls}`, text: biz.tierName })),
    ...[["businesses", "My companies"], ["portfolio", "My portfolio"], ["talent/me", "My talent profile"], ["projects/my", "My work and projects"], ["shop", "Shop"], ["collections", "Collections"], ["contracts", "Contracts"], ["extras", "Extras"], ["purchases", "My purchases"], ["inbox", "Notifications"], ["plans", "Plans"], ["more", "Settings and more"]].map(([k, l]) => h("a", { class: "biz-menu-item", href: `#/${k}`, text: l })),
    installBtn,
    h("button", { type: "button", class: "biz-menu-item", id: "biz-hap", text: delight.haptics ? "Haptics: on" : "Haptics: off", onclick: (e) => { delight.haptics = !delight.haptics; e.target.textContent = delight.haptics ? "Haptics: on" : "Haptics: off"; } }),
    h("button", { type: "button", class: "biz-menu-item", text: delight.sounds ? "Sounds: on" : "Sounds: off", onclick: (e) => { delight.sounds = !delight.sounds; e.target.textContent = delight.sounds ? "Sounds: on" : "Sounds: off"; } }),
    h("button", { type: "button", class: "biz-menu-item", text: "Switch light and dark", onclick: () => applyTheme(theme() === "dark" ? "light" : "dark") }),
    h("button", { type: "button", class: "biz-menu-item", text: "Sign out", onclick: signOut }));
  const toggle = (e) => { e?.stopPropagation(); menu.hidden = !menu.hidden; };
  addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  addEventListener("hashchange", () => { menu.hidden = true; });
  const search = h("form", { class: "biz-search", role: "search", onsubmit: (e) => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) location.hash = `#/search/${encodeURIComponent(q)}`; } },
    svg("search"), h("input", { name: "q", type: "search", placeholder: "Search companies, talent and projects", "aria-label": "Search", autocomplete: "off", maxlength: 60 }));
  app.replaceChildren(h("div", { class: "biz-shell" },
    h("header", { class: "biz-top biz-topnav" },
      h("a", { class: "biz-brand", href: "#/home" }, h("img", { class: "biz-logo", src: "/biz/icon-192.png", alt: "", width: 30, height: 30 }), h("span", { class: "biz-brand-name", text: "Galaxy Business" })),
      h("nav", { class: "biz-pills", "aria-label": "Main" }, ...links),
      search,
      h("h1", { id: "biz-title", class: "biz-title-phone" }),
      h("span", { class: "biz-spacer" }),
      h("button", { type: "button", class: "biz-search-btn", "aria-label": "Search", onclick: () => import("/biz/social.js").then((m) => m.openQuickSwitch?.({ me, biz, toast })).catch(() => {}) }, svg("search")),
      h("a", { class: "btn btn-primary biz-cta", href: "#/projects/new", "aria-label": "Post a project" }, svg("plus"), h("span", { text: "Post a project" })),
      h("span", { id: "biz-bell-slot", class: "biz-bell-slot" }),
      h("div", { class: "biz-me" }, h("button", { type: "button", class: "biz-avatar-btn", "aria-label": "Account menu", onclick: toggle }, h("span", { class: "biz-avatar", text: initial })), menu)),
    h("div", { class: "biz-main" },
      h("div", { class: "biz-offline", id: "biz-offline", role: "status", hidden: true, text: "You're offline. You can read what you opened before, but changes are paused until you're back online." }),
      h("main", { class: "biz-page", id: "biz-page" })),
    h("nav", { class: "biz-bottom", "aria-label": "Main" }, ...tabs)));
  loadCss("insights");
  import("/biz/insights.js").then((m) => m.mountBell(document.getElementById("biz-bell-slot"), { me, biz, toast })).catch(() => {});   // no bell if the notifications module isn't there
  const syncOnline = () => { const o = document.getElementById("biz-offline"); if (o) o.hidden = navigator.onLine; };
  addEventListener("online", syncOnline); addEventListener("offline", syncOnline); syncOnline();
  if (!biz.linked) setTimeout(() => toast("Link your Minecraft account on galaxymc.us to trade and run companies."), 600);
}

// a page that lives in its own module; if the module is missing or fails the page says so calmly
async function modulePage(page, r, arg, ctx) {
  const [file, css, fn] = MODULE_PAGES[r];
  const host = h("div", { class: "biz-modpage" }, h("p", { class: "text-3", text: "Loading…" })); page.append(host);
  try {
    loadCss(css);
    const m = await import(`/biz/${file}.js`);
    let f = m[fn];
    if (r === "talent" && arg === "me" && m.mountMyTalent) f = m.mountMyTalent;
    if (!f) throw new Error("missing");
    host.replaceChildren();
    const out = await f(host, { ...ctx, arg: arg || "", go: (hash) => { location.hash = hash; } });
    stop = typeof out === "function" ? out : null;
  } catch { host.replaceChildren(h("p", { class: "sx-empty", text: "This page isn't available right now. Try again in a little while." })); }
}

// search across the app: companies and talent (both optional)
async function searchPage(page, q, ctx) {
  page.append(h("h2", { class: "biz-h2", text: `Results for “${q}”` }));
  const host = h("div", {}); page.append(host);
  try { const m = await import("/biz/rep.js"); loadCss("rep"); m.mountSearchFilters(host, { ...ctx, query: q, onOpen: (id) => { location.hash = `#/c/${id}`; } }); }
  catch { host.append(h("p", { class: "sx-empty", text: "Search isn't available right now." })); }
  const t = h("div", {}); page.append(h("h2", { class: "biz-h2", text: "Talent" }), t);
  try { const d = await getJson(`/api/biz/talent?q=${encodeURIComponent(q)}`); const list = d.talent || d.items || [];
    t.append(list.length ? h("div", { class: "biz-chips" }, ...list.slice(0, 12).map((x) => h("a", { class: "biz-chip", href: `#/talent/${x.xuid}`, text: x.name || x.headline || "Member" }))) : h("p", { class: "text-3", text: "No talent found." })); }
  catch { t.append(h("p", { class: "text-3", text: "No talent found." })); }
}

// ---- routes ----
function route() {
  stop?.(); stop = null;
  const [, r = "home", arg, arg2] = (location.hash || "#/home").split("/");
  const page = document.getElementById("biz-page");
  if (!page) return;
  const active = { talent: "talent", projects: "projects", showcase: "showcase", c: "discover", shop: "more", collections: "more", contracts: "more", templates: "more", exports: "more", streaks: "more", extras: "more", affiliate: "more", sponsor: "more", bookings: "more", services: "more", gifts: "more", mentors: "more", cofounders: "more", fair: "more", trending: "more", purchases: "more", search: "discover", m: "businesses", "market-more": "more", inbox: "more", admin: "more", plans: "more" }[r] || r;
  document.querySelectorAll("[data-r]").forEach((a) => a.setAttribute("aria-current", a.dataset.r === active ? "page" : "false"));
  document.getElementById("biz-title").textContent = TITLES[r] || "Home";
  page.replaceChildren();
  scrollTo(0, 0);
  const opts = { toast, bare: true, onOpen: (id) => { location.hash = `#/c/${id}`; } };
  const ctx = { me, biz, toast };
  if (MODULE_PAGES[r]) { modulePage(page, r, [arg, arg2].filter(Boolean).join("/"), ctx); return; }
  if (r === "search") { searchPage(page, decodeURIComponent(arg || ""), ctx); return; }
  if (r === "c") { stop = profilePage(page, { id: Number(arg), toast, biz }); return; }
  if (r === "m") { stop = workspacePage(page, { id: Number(arg), tab: arg2 || "overview", toast, biz, me }); return; }
  if (r === "home") { stop = homePage(page, ctx); return; }
  if (r === "businesses") { stop = businessesPage(page, ctx); return; }
  if (r === "network") { page.append(h("div", { class: "sx sx-bare" })); mountB2B(page.firstChild, { toast, openCompany: opts.onOpen }); return; }
  if (r === "plans") { plans(page); return; }
  if (r === "inbox") { inboxPage(page, ctx); return; }
  if (r === "admin") { stop = adminPage(page, ctx); return; }
  if (r === "market-more") { stop = marketMorePage(page, opts); return; }
  if (r === "more") { morePage(page, { ...ctx, isStaff: Boolean(me.owner || (me.perms || []).includes("manage_economy") || (me.perms || []).includes("admin_panel")), signOut, install, canInstall: () => !standalone() && Boolean(deferredInstall || isIos()) }); return; }
  if (r === "portfolio") {
    const top = h("div", { class: "biz-grid" }); page.append(top);
    import("/biz/kit.js").then(({ mountInto }) => mountInto(top, "Portfolio insights", "insights", "mountPortfolioInsights", ctx, { wide: true, hideIfEmpty: true }).then(() => mountInto(top, "Dividends I received", "invest", "mountMyDividends", ctx, { wide: true, hideIfEmpty: true })));
    const host = h("div", {}); page.append(host);
    stop = mountStocks(host, { ...opts, tab: "portfolio" });
    return;
  }
  if (r === "discover") {
    const top = h("div", {}); page.append(top);
    loadCss("rep");
    import("/biz/rep.js").then((m) => m.mountSearchFilters(top, { ...ctx, onOpen: opts.onOpen }))
      .catch(() => { stop = mountStocks(top, { ...opts, tab: "market" }); });   // the old market list if search can't load
    return;
  }
  location.hash = "#/home";
}
addEventListener("hashchange", () => { if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(() => route()); else route(); });

// ---- plans ----
function plans(page) {
  const T = biz.tiers || {};
  const rows = (t) => [
    [`${t.employees} employees`, true], [`${t.products} products and services`, true], [`${t.listings} business-board listings`, true], [`${t.jobs} open jobs`, true],
    [`Invoices up to $${(t.invoiceMax / 100).toLocaleString()}, ${t.invoiceFee ? `${t.invoiceFee * 100}% fee` : "no fee"}`, true],
    ["Brand cover colours and a contact line", t.brand], ["Custom accent colour, analytics and featured placement", t.analytics],
  ];
  const card = (key, blurb, via) => {
    const t = T[key]; if (!t) return null;
    return h("div", { class: `biz-plancard${biz.tier === key ? " current" : ""}` },
      h("span", { class: `biz-tier ${key === "pro" ? "pro" : key === "plus" ? "plus" : ""}`, text: biz.tier === key ? "Your plan" : t.name }),
      h("h3", { text: t.name }), h("p", { class: "text-2", style: "margin:0", text: blurb }),
      h("ul", {}, ...rows(t).map(([text, on]) => h("li", { class: on ? "" : "off", text }))),
      key !== "free" && biz.tier !== key && biz.tier !== "pro" ? h("a", { class: "btn btn-primary", href: "https://galaxymc.us/store", text: `Get ${via}` }) : null);
  };
  page.append(h("div", { class: "biz-hint" }, h("span", { text: "Signed in with Galaxy ID as " + (biz.name || me.username) + ". " }), h("button", { type: "button", class: "btn btn-secondary", style: "padding:4px 10px", text: "Sign out", onclick: signOut })),
    h("div", { class: "biz-hint" }, h("span", { text: "Your BIZ plan follows your Galaxy plan. Galaxy+ is BIZ+, and Galaxy Pro+ is BIZ Pro+." })),
    h("div", { class: "biz-plans" }, card("free", "Everything you need to start.", "BIZ"), card("plus", "More room, branding and lower fees.", "Galaxy+"), card("pro", "The full toolkit, with analytics and featured placement.", "Galaxy Pro+")));
}

boot();
