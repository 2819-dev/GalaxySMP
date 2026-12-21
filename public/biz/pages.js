// Galaxy Business pages: Settings (More), Activity and rankings, Notifications, Staff tools. Home, Network, Jobs and Companies are in linked.js.
import { h, getJson, postJson } from "/js/dialog.js";
import { mountStocks } from "/js/stocks.js";
import { mountInto, section, safeMount, loadCss } from "/biz/kit.js";

const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

// ---- More ----
export function morePage(page, { me, biz, toast, isStaff, signOut, install, canInstall }) {
  const link = (title, sub, href) => h("a", { class: "biz-row", href }, h("div", {}, h("b", { text: title }), h("small", { text: sub })), h("span", { "aria-hidden": "true", text: "›" }));
  page.append(
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Explore" })), h("div", { class: "biz-list" },
      link("Notifications", "Invoices, applications and alerts", "#/inbox"),
      link("Activity and rankings", "Market activity, top sellers, top investors", "#/market-more"),
      link("Plans", "BIZ, BIZ+, BIZ Pro+, Studio and Creator", "#/plans"),
      isStaff ? link("Staff tools", "Verify, disputes, freeze, activity log", "#/admin") : null)),
    h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Your account" })), h("div", { class: "biz-list" },
      link("My profile", "Headline, about, skills and experience", "#/in/me"),
      link("My shares", "Shares you own and dividends", "#/portfolio"),
      link("Logo maker", "Make a logo, or upload pictures for your signs in game", "#/logos"),
      link("My purchases", "Orders, refunds and reorders", "#/purchases"),
      link("Export my data", "Download your sales, invoices and more", "#/exports"))),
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
  const lic = section("Licenses and permits");
  lic.body.append(h("div", { class: "biz-list" }, h("a", { class: "biz-row", href: "https://galaxymc.us/staff#economy" }, h("div", {}, h("b", { text: "Open the Control Panel" }), h("small", { text: "Licenses and permits are approved in Control Panel > Economy" })), h("span", { "aria-hidden": "true", text: "›" }))));
  page.append(lic.card);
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
  mountInto(more, "Gig disputes", "gigs", "mountGigsAdmin", ctx, { wide: true });
  mountInto(more, "Showcase reports", "showcase", "mountShowcaseAdmin", ctx, { wide: true });
  mountInto(more, "Plans and passes", "plans", "mountPlansAdmin", ctx, { wide: true });
  return () => stops.forEach((s) => s?.());
}
