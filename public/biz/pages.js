// Galaxy Business pages: Home (what needs you today), My businesses, More, Staff tools.
import { h, getJson, postJson } from "/js/dialog.js";
import { mountStocks } from "/js/stocks.js";
import { mountInto, section, safeMount, loadCss } from "/biz/kit.js";

const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function greeting(me, biz) {
  const hr = new Date().getHours();
  const part = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  return h("div", { class: "biz-greet" }, h("h2", { text: `${part}, ${biz.name || me.username}` }), h("p", { text: "Here's what needs you today." }));
}

// ---- Home ----
export function homePage(page, { me, biz, toast }) {
  const ctx = { me, biz, toast, reload: () => { location.reload(); } };
  const grid = h("div", { class: "biz-grid" });
  const hero = h("div", { class: "biz-hero" },
    h("h2", { text: `Hire talent, sell your work, grow your company.` }),
    h("p", { text: `Welcome back, ${biz.name || me.username}. Find a builder for your next project, show off what you made, or open your store.` }),
    h("div", { class: "biz-actions" },
      h("a", { class: "btn btn-primary", href: "#/talent", text: "Find talent" }),
      h("a", { class: "btn btn-secondary", href: "#/projects/new", text: "Post a project" }),
      h("a", { class: "btn btn-secondary", href: "#/showcase", text: "Browse showcase" })));
  const strips = h("div", { class: "biz-strips" });
  page.append(hero, strips, greeting(me, biz), grid);
  const stops = [];
  // image-first strips from the marketplace modules; a missing one simply doesn't show
  mountInto(strips, "Popular in the showcase", "showcase", "showcaseStrip", ctx, { wide: true, hideIfEmpty: true });
  mountInto(strips, "Trending skills", "trust", "mountTrendingSkills", ctx, { hideIfEmpty: true });
  mountInto(strips, "Work that needs you", "gigs", "mountGigWidget", ctx, { wide: true, hideIfEmpty: true });
  mountInto(strips, "Companies hiring", "industry", "mountOpenings", ctx, { wide: true, hideIfEmpty: true });
  const add = async (...a) => { const s = await mountInto(grid, ...a); if (s) stops.push(s); };
  // all sections load side by side; a missing or failing one just doesn't show
  add("Today", "insights", "mountBriefing", ctx, { wide: true });
  add("Waiting on you", "money", "mountOrdersInbox", ctx, { hideIfEmpty: true });
  add("My jobs", "team", "mountMyJobs", ctx, { hideIfEmpty: true });
  add("Watchlist and alerts", "insights", "mountWatchlist", ctx);
  add("Your week", "insights", "mountDigest", ctx, { hideIfEmpty: true });
  return () => stops.forEach((s) => s());
}

// ---- My businesses ----
export function businessesPage(page, { toast }) {
  const host = h("div", { class: "biz-list-page" });
  const helperHost = h("div", { hidden: true });
  page.append(host, helperHost);
  const helper = mountStocks(helperHost, { toast, bare: true, tab: "none", keep: true });
  let alive = true;
  (async () => {
    let data;
    try { data = await getJson("/api/stocks"); } catch (e) { host.replaceChildren(h("p", { class: "sx-empty", text: e.message })); return; }
    if (!alive) return;
    const mine = (data.companies || []).filter((c) => ["founder", "cofounder", "employee"].includes(c.role));
    const r = data.rules || {};
    const roleName = { founder: "Founder", cofounder: "Co-Founder", employee: "Employee" };
    host.replaceChildren(
      h("div", { class: "biz-actions" },
        h("div", {}, h("b", { text: r.maxCompanies == null ? "Unlimited company slots" : `${r.companies} of ${r.maxCompanies} company slots used` }),
          h("div", { class: "text-3 small", text: r.maxCompanies == null ? "Start as many as you like." : "Galaxy+ has 3 and Galaxy Pro+ has 5. Extra slots are in the Store." })),
        h("button", { type: "button", class: "btn btn-primary", text: "Start a company", onclick: () => helper.found?.() })),
      mine.length ? h("div", { class: "biz-cards" }, ...mine.map((c) => h("a", { class: "biz-co", href: `#/m/${c.id}` },
        h("span", { class: "biz-co-ic", text: c.emoji || "🏢" }),
        h("div", { class: "biz-co-main" }, h("b", { text: c.name }), h("small", { text: `${c.ticker} · ${roleName[c.role]}${c.tier ? ` · ${c.tier}` : ""}` })),
        h("div", { class: "biz-co-side" }, h("b", { text: money(c.price) }), h("small", { class: c.change24 >= 0 ? "up" : "down", text: `${c.change24 >= 0 ? "+" : ""}${(c.change24 * 100).toFixed(1)}%` })),
        c.todo ? h("i", { class: "biz-dot", "aria-label": "Needs attention" }) : null)))
        : h("div", { class: "biz-empty" }, h("h2", { text: "No businesses yet" }), h("p", { text: "Start a company, or ask a Founder to hire you. Your workspace for each company lives here." })));
  })();
  return () => { alive = false; helper?.(); };
}

// ---- More ----
export function morePage(page, { me, biz, toast, isStaff, signOut, install, canInstall }) {
  const link = (title, sub, href) => h("a", { class: "biz-row", href }, h("div", {}, h("b", { text: title }), h("small", { text: sub })), h("span", { "aria-hidden": "true", text: "›" }));
  page.append(
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Explore" })), h("div", { class: "biz-list" },
      link("Notifications", "Invoices, applications and alerts", "#/inbox"),
      link("Activity and rankings", "Market activity, top sellers, top investors", "#/market-more"),
      link("Plans", "BIZ, BIZ+, BIZ Pro+, Studio and Creator", "#/plans"),
      isStaff ? link("Staff tools", "Verify, disputes, freeze, activity log", "#/admin") : null)),
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Grow" })), h("div", { class: "biz-list" },
      link("Extras", "Boosts, extra slots and proposal packs", "#/extras"),
      link("Sponsored spots", "Get featured on Showcase, Talent and Projects", "#/sponsor"),
      link("Referrals", "Earn when people you bring do business", "#/affiliate"),
      link("Hourly services and bookings", "Sell your time, manage bookings", "#/services"),
      link("Share gifts", "Gift shares to a friend", "#/gifts"),
      link("Trending skills", "What is being hired for this week", "#/trending"),
      link("Hiring fairs", "Fair weeks with featured roles", "#/fair"),
      link("Mentors", "Learn from experienced members", "#/mentors"),
      link("Find a co-founder", "Meet people to build with", "#/cofounders"))),
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Tools" })), h("div", { class: "biz-list" },
      link("My talent profile", "Services, portfolio and availability", "#/talent/me"),
      link("My purchases", "Orders, refunds and reorders", "#/purchases"),
      link("Saved replies", "Templates for proposals and messages", "#/templates"),
      link("Streaks", "Keep your habits going", "#/streaks"),
      link("Export my data", "Download sales, gigs, invoices and more", "#/exports"))),
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Settings" })), h("div", { class: "biz-list" },
      canInstall() ? h("button", { type: "button", class: "biz-row", onclick: install }, h("div", {}, h("b", { text: "Install the app" }), h("small", { text: "Add Galaxy Business to your home screen" }))) : null,
      h("div", { class: "biz-row static" }, h("div", {}, h("b", { text: "Alerts on this device" }), h("small", { text: "Get invoices, applications and price alerts as notifications" })), h("div", { id: "biz-push-slot" })),
      h("button", { type: "button", class: "biz-row", onclick: signOut }, h("div", {}, h("b", { text: "Sign out" }), h("small", { text: `Signed in with Galaxy ID as ${biz.name || me.username}` }))))));
  const slot = page.querySelector("#biz-push-slot");
  if (slot) safeMount(slot, "insights", "mountPushSettings", { me, biz, toast });
}

// ---- Market activity / rankings (the existing "More" section of the market) ----
export function marketMorePage(page, opts) {
  return mountStocks(page, { ...opts, tab: "more" });
}

// ---- Notifications ----
export function inboxPage(page, ctx) {
  const { card, body } = section("Notifications");
  page.append(card);
  loadCss("insights");
  safeMount(body, "insights", "mountInbox", ctx);
}

// ---- Staff tools ----
export function adminPage(page, { toast }) {
  const ctx = { toast };
  const stops = [];
  const { card, body } = section("Overview");
  page.append(card);
  (async () => {
    try {
      const d = await getJson("/api/biz/admin/overview");
      const log = h("div", { class: "biz-list" });
      const tickerIn = h("input", { class: "input", placeholder: "Ticker", "aria-label": "Ticker", maxlength: 6, style: "max-width:120px;text-transform:uppercase" });
      const reason = h("input", { class: "input", placeholder: "Reason (shown to the owners)", "aria-label": "Reason", maxlength: 200 });
      const act = async (unfreeze) => {
        try { const r = await postJson("/api/biz/admin/freeze", { ticker: tickerIn.value, reason: reason.value, unfreeze }); toast(r.message); page.replaceChildren(); adminPage(page, { toast }); }
        catch (e) { toast(e.message || "That didn't work."); }
      };
      const loadLog = async () => {
        const l = await getJson(`/api/biz/admin/log${tickerIn.value ? `?ticker=${encodeURIComponent(tickerIn.value)}` : ""}`);
        log.replaceChildren(...(l.items.length ? l.items.map((i) => h("div", { class: "biz-row static" }, h("div", {}, h("b", { text: `${i.ticker} · ${i.action}` }), h("small", { text: `${i.actor}${i.detail ? ` · ${i.detail}` : ""} · ${new Date(i.at).toLocaleString()}` })))) : [h("p", { class: "biz-soft", text: "Nothing logged yet." })]));
      };
      body.replaceChildren(
        h("div", { class: "biz-kpis" },
          h("div", { class: "biz-kpi" }, h("span", { text: "Active companies" }), h("b", { text: String(d.totals.active) }), h("small", { text: `${d.totals.private} private` })),
          h("div", { class: "biz-kpi" }, h("span", { text: "Frozen" }), h("b", { text: String(d.totals.frozen) }), h("small", { text: "staff stopped" })),
          h("div", { class: "biz-kpi" }, h("span", { text: "Traded in 24h" }), h("b", { text: money(d.totals.volume24) }), h("small", { text: "buy and sell" }))),
        h("h3", { class: "biz-h3", text: "Freeze or unfreeze a company" }),
        h("div", { class: "biz-form-row" }, tickerIn, reason, h("button", { type: "button", class: "btn btn-primary", text: "Freeze", onclick: () => act(false) }), h("button", { type: "button", class: "btn btn-secondary", text: "Unfreeze", onclick: () => act(true) })),
        d.frozen.length ? h("div", { class: "biz-list" }, ...d.frozen.map((f) => h("div", { class: "biz-row static" }, h("div", {}, h("b", { text: `${f.ticker} · ${f.name}` }), h("small", { text: f.reason }))))) : null,
        h("h3", { class: "biz-h3", text: "Activity log" }), h("button", { type: "button", class: "btn btn-secondary", text: "Show log (use the ticker box to filter)", onclick: loadLog }), log);
      loadLog();
    } catch (e) { body.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Staff only." })); }
  })();
  const rep = section("Verification and disputes");
  page.append(rep.card);
  loadCss("rep");
  safeMount(rep.body, "rep", "mountRepAdmin", ctx);
  const more = h("div", {}); page.append(more);
  mountInto(more, "Licenses and permits (government)", "industry", "mountLicenseAdmin", ctx, { wide: true });
  mountInto(more, "Gig disputes", "gigs", "mountGigsAdmin", ctx, { wide: true });
  mountInto(more, "Showcase reports", "showcase", "mountShowcaseAdmin", ctx, { wide: true });
  mountInto(more, "Plans and passes", "plans", "mountPlansAdmin", ctx, { wide: true });
  return () => stops.forEach((s) => s?.());
}
