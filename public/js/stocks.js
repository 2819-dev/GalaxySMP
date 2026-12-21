// Stocks tab inside the Marketplace: browse companies and shops, buy and sell shares, start your own.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { quoteBuyAt, quoteSellAt, FOUNDER_SHARES, TOTAL_SHARES, INDUSTRIES, filingFee } from "/js/stock-math.js";
import { manageDialog } from "/js/company-manage.js";
import { mountB2B } from "/js/company-b2b.js";

const NS = "http://www.w3.org/2000/svg";
const ROLE_NAMES = { founder: "Founder", cofounder: "Co-Founder", employee: "Employee", shareholder: "Shareholder" };
const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const tone = (x) => (x > 0.0005 ? "up" : x < -0.0005 ? "down" : "flat");
const px = (cents) => (cents >= 100000 ? money(Math.round(cents)) : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: cents < 100 ? 3 : 2 })}`);

function line(values, w, hgt, cls) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`);
  svg.setAttribute("class", cls);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const v = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1, pad = 3;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(hgt - pad - ((y - lo) / span) * (hgt - pad * 2)).toFixed(1)}`);
  const path = document.createElementNS(NS, "polyline");
  path.setAttribute("points", pts.join(" "));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(path);
  return svg;
}

let stopPrevious = null;
// Options for the standalone Business app (biz.galaxymc.us): bare = no top bar or bottom bar (the app has its own), tab = which view to show,
// onOpen(id) = open a company page instead of the dialog, keep = a hidden helper that only provides .detail(id).
export function mountStocks(body, { toast, bare = false, tab: startTab = "market", onOpen = null, keep = false, channel = false }) {
  if (!keep && stopPrevious) { stopPrevious(); stopPrevious = null; }
  body.querySelectorAll(".sx").forEach((e) => e.remove());   // never two copies, even if the tab is drawn twice
  let data = null;
  let sort = "cap";
  let kind = "all";
  let tab = startTab;
  let more = "activity";
  let industry = "all";
  let query = "";
  const root = h("div", { class: `sx${bare ? " sx-bare" : ""}` });
  body.append(root);

  async function load() {
    history = null;
    offers = null;
    try { data = await getJson("/api/stocks"); } catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load the stock market." })); return; }
    draw();
  }

  function draw() {
    const pf = data.portfolio, m = data.market, mineCos = data.companies.filter((c) => ["founder", "cofounder", "employee"].includes(c.role));
    const parts = [];
    if (!bare) parts.push(h("header", { class: "sx-appbar" },
      h("button", { type: "button", class: "sx-back", "aria-label": "Back to channels", onclick: goBack }, h("span", { "aria-hidden": "true", text: "←" }), " Back"),
      h("h1", { text: ({ market: "Market", portfolio: "Portfolio", b2b: "Business to business", mine: "My companies", more: more === "leaders" ? "Top investors" : more === "rank" ? "Rankings" : "Activity" })[tab] }),
      channel ? h("a", { class: "sx-plus sx-getapp-mini", href: BIZ_APP, target: "_blank", rel: "noopener", "aria-label": "Get the Galaxy Business app", text: "App" })
        : h("button", { type: "button", class: "sx-plus", "aria-label": "Start a company", onclick: foundDialog, text: "＋" })));
    if (channel && (tab === "market" || tab === "portfolio")) parts.push(getAppBanner(mineCos.length));
    if (tab === "market" || tab === "portfolio") parts.push(h("div", { class: "sx-cards" },
      card("Your shares", money(pf.value), `${data.companies.filter((c) => c.held).length} positions`),
      card("Profit / loss", `${pf.pnl >= 0 ? "+" : "-"}${money(Math.abs(pf.pnl))}`, `${money(pf.cost)} invested`, tone(pf.pnl)),
      m ? card("Galaxy Market", money(m.cap), `${pct(m.change24)} today`, tone(m.change24)) : null));
    if (data.me && !data.me.linked) parts.push(h("p", { class: "sx-warn", text: "Link your Minecraft account first (Account > Link) to buy, sell or start a company." }));
    const tabs = channel ? [["market", "🏪", "Market"], ["portfolio", "💼", "Portfolio"], ["more", "☰", "More"]]
      : [["market", "🏪", "Market"], ["portfolio", "💼", "Portfolio"], ["b2b", "🤝", "B2B"], ["mine", "🏢", "Mine"], ["more", "☰", "More"]];
    const alert = mineCos.some((c) => c.todo);
    const view = h("div", { class: "sx-view" });
    parts.push(view);
    if (!bare) parts.push(h("nav", { class: "sx-nav", "aria-label": "Companies" }, ...tabs.map(([k, ic, l]) => h("button", { type: "button", class: "sx-nav-btn", "aria-current": String(tab === k), onclick: () => { tab = k; draw(); root.closest("#channel-panel")?.scrollTo?.(0, 0); } },
      h("span", { class: "sx-nav-ic", "aria-hidden": "true", text: ic }), h("span", { text: l }), k === "mine" && alert ? h("i", { class: "sx-dot", "aria-label": "Needs attention" }) : null))));
    root.replaceChildren(...parts);
    if (tab === "none") { root.replaceChildren(); return; }
    if (tab === "market") marketView(view);
    else if (tab === "portfolio") portfolioView(view);
    else if (tab === "mine") mineView(view, mineCos);
    else if (tab === "b2b") mountB2B(view, { toast, openCompany: open, refresh: load });
    else {
      view.append(h("div", { class: "sx-filters" }, ...[["activity", "Activity"], ["rank", "Rankings"], ["leaders", "Top investors"]].map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(more === k), text: l, onclick: () => { more = k; draw(); } }))));
      if (more === "activity") { activityView(view); loadHistory(); } else if (more === "rank") rankingsView(view); else leadersView(view);
    }
  }

  const BIZ_APP = "https://biz.galaxymc.us";
  function getAppBanner(mine) {
    return h("div", { class: "sx-getapp" },
      h("div", {}, h("b", { text: "Running a company?" }), h("span", { text: mine ? " Manage your team, invoices and payroll in the Galaxy Business app." : " Start one, hire a team, send invoices and do business in the Galaxy Business app." })),
      h("a", { class: "btn btn-primary", href: BIZ_APP, target: "_blank", rel: "noopener", text: "Get the business app" }));
  }

  function goBack() {
    if (document.body.classList.contains("cx-app")) document.getElementById("open-channels")?.click();
    else location.hash = "#chat";
  }

  const card = (label, value, sub, t) => h("div", { class: "sx-card" }, h("span", { class: "sx-k", text: label }), h("b", { class: t ? `sx-${t}` : "", text: value }), sub ? h("span", { class: `sx-sub ${t ? `sx-${t}` : ""}`, text: sub }) : null);

  function marketView(view) {
    const m = data.market;
    const search = h("input", { class: "input sx-search", type: "search", placeholder: "Search companies or tickers", "aria-label": "Search companies", value: query });
    const ind = h("select", { class: "input sx-sort", "aria-label": "Industry" }, h("option", { value: "all", text: "All industries" }), ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
    ind.value = industry;
    const srt = h("select", { class: "input sx-sort", "aria-label": "Sort companies" }, ...[["cap", "Biggest"], ["up", "Top gainers"], ["down", "Top losers"], ["vol", "Most traded"], ["new", "Newest"]].map(([k, l]) => h("option", { value: k, text: l })));
    srt.value = sort;
    const list = h("div", { class: "sx-list" });
    const paint = () => {
      const q = query.trim().toLowerCase();
      let rows = data.companies.filter((c) => (kind === "all" || c.kind === kind) && (industry === "all" || c.industry === industry) && (!q || c.name.toLowerCase().includes(q) || c.ticker.toLowerCase().includes(q) || c.owner.toLowerCase().includes(q)));
      const by = { cap: (a, b) => b.marketCap - a.marketCap, up: (a, b) => b.change24 - a.change24, down: (a, b) => a.change24 - b.change24, vol: (a, b) => b.volume24 - a.volume24, new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt) };
      rows = [...rows].sort(by[sort]);
      if (sort === "cap" && !q) rows = [...rows.filter((c) => c.tier === "pro"), ...rows.filter((c) => c.tier !== "pro")];   // BIZ Pro+ companies are featured first
      list.replaceChildren(...(rows.length ? rows.map(row) : [h("p", { class: "sx-empty", text: data.companies.length ? "Nothing matches. Try another search or filter." : "No companies yet. Be the first to start one." })]));
    };
    search.addEventListener("input", () => { query = search.value; paint(); });
    ind.addEventListener("change", () => { industry = ind.value; paint(); });
    srt.addEventListener("change", () => { sort = srt.value; paint(); });
    view.append(
      m ? h("div", { class: "sx-index" },
        h("div", {}, h("span", { class: "sx-k", text: "Rising / falling" }), h("b", {}, h("span", { class: "sx-up", text: String(m.up) }), " / ", h("span", { class: "sx-down", text: String(m.down) }))),
        h("div", {}, h("span", { class: "sx-k", text: "Traded today" }), h("b", { text: money(m.volume24) })),
        h("div", {}, h("span", { class: "sx-k", text: "Companies" }), h("b", { text: String(m.companies) }))) : null,
      h("div", { class: "sx-toolbar" }, search, h("div", { class: "sx-filters" },
        ...[["all", "All"], ["company", "Companies"], ["shop", "Shops"]].map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(kind === k), text: l, onclick: (e) => { kind = k; e.currentTarget.parentNode.querySelectorAll(".sx-chip").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); paint(); } })), ind, srt)),
      list,
      h("p", { class: "sx-note", text: "Prices move when people buy and sell. You can make money or lose it, and a 2% fee applies to every trade. Only invest what you can afford to lose." }));
    paint();
  }

  let offers = null;
  function portfolioView(view) {
    const held = data.companies.filter((c) => c.held).sort((a, b) => b.held.value - a.held.value);
    const watch = data.companies.filter((c) => c.watched && !c.held);
    const offerBox = h("div");
    const paintOffers = () => offerBox.replaceChildren(...(offers?.length ? [h("h3", { class: "sx-h", text: "Your exchange offers" }),
      h("div", { class: "sx-holders" }, ...offers.map((o) => offerRow(o, () => { offers = null; })))] : []));
    if (offers) paintOffers();
    else getJson("/api/exchange/mine").then((r) => { offers = r.offers || []; paintOffers(); }).catch(() => {});
    view.append(offerBox,
      h("h3", { class: "sx-h", text: "Your shares" }),
      held.length ? h("div", { class: "sx-list" }, held.map(row)) : h("p", { class: "sx-empty", text: "You don't own any shares yet. Open the Market tab to find a company." }),
      h("h3", { class: "sx-h", text: "★ Watchlist" }),
      watch.length ? h("div", { class: "sx-list" }, watch.map(row)) : h("p", { class: "sx-empty", text: "Open a company and tap Watch to follow its price here." }));
  }

  function mineView(view, mineCos) {
    const r = data.rules;
    view.append(
      h("div", { class: "sx-slots" },
        h("div", {}, h("b", { text: r.maxCompanies == null ? "Unlimited company slots" : `${r.companies} of ${r.maxCompanies} company slots used` }),
          h("span", { class: "text-3 small", text: r.maxCompanies == null ? "You can start as many as you like." : "Galaxy+ gets 3, Galaxy Pro+ gets 5. Extra slots are in the Store." })),
        h("button", { type: "button", class: "btn btn-primary", text: "Start a company", onclick: foundDialog })),
      mineCos.length ? h("div", { class: "sx-list" }, mineCos.map((c) => h("div", { class: "sx-mine" }, row(c),
        h("div", { class: "sx-mine-actions" },
          ["founder", "cofounder"].includes(c.role) ? h("button", { type: "button", class: "btn btn-primary", text: c.todo ? `Manage • ${[c.todo.applications ? `${c.todo.applications} new` : "", c.todo.payday ? "payday" : ""].filter(Boolean).join(", ")}` : "Manage", onclick: () => manageDialog({ id: c.id, toast, onChange: load }) }) : null,
          h("button", { type: "button", class: "btn btn-secondary", text: "Community", onclick: () => communityDialog(c, c.id) }))))) 
        : h("p", { class: "sx-empty", text: "You don't run or work at a company yet. Start one, or ask a Founder to hire you." }));
  }

  function activityView(view) {
    const orders = (data.orders || []).filter((o) => o.status === "pending" || o.status === "working" || (o.status !== "cancelled" && Date.now() - new Date(o.at) < 864e5));
    if (orders.length) {
      view.append(h("div", { class: "sx-orders" }, h("b", { text: "Your recent actions" }),
        ...orders.map((o) => h("div", { class: `sx-order sx-o-${o.status}` },
          h("span", { text: o.status === "pending" || o.status === "working" ? `Waiting: ${o.what}` : `${o.status === "done" ? "Done" : "Didn't go through"}: ${o.what}${o.message ? ` – ${o.message}` : ""}` }),
          o.status === "pending" ? h("button", { type: "button", class: "sx-chip", text: "Cancel", onclick: async () => { try { await postJson(`/api/stocks/orders/${o.id}/cancel`, {}); } catch (e) { toast(e.message); } load(); } }) : null))));
    }
    view.append(historyView());
  }

  async function rankingsView(view) {
    const box = h("div", { class: "sx-view" }, h("p", { class: "sx-empty", text: "Loading…" }));
    view.append(box);
    let r;
    try { r = await getJson("/api/b2b/rankings"); } catch (e) { box.replaceChildren(h("p", { class: "sx-empty", text: e.message })); return; }
    const section = (title, rows, fmt) => h("div", { class: "sx-holders sx-leaders" }, h("b", { text: title }),
      ...(rows.length ? rows.map((x, i) => h("div", {}, h("button", { type: "button", class: "sx-link", text: `${i + 1}. ${x.emoji ? `${x.emoji} ` : ""}${x.name} (${x.ticker})`, onclick: () => open(x.id) }), h("span", { text: fmt(x) }))) : [h("p", { class: "sx-empty", text: "Nothing here yet." })]));
    box.replaceChildren(
      section("Top sellers (paid invoices, 30 days)", r.sellers, (x) => `${money(x.total)} · ${x.count}`),
      section("Top rated (2+ reviews)", r.rated, (x) => `${"★".repeat(Math.round(x.avg))} ${x.avg.toFixed(1)} · ${x.count}`),
      section("Most followed", r.followed, (x) => `${x.count} following`));
  }

  function leadersView(view) {
    view.append(h("div", { class: "sx-holders sx-leaders" }, h("b", { text: "Top investors (value of their shares now)" }),
      ...(data.leaders?.length ? data.leaders.map((x, i) => h("div", {}, h("span", { text: `${i + 1}. ${x.name} · ${x.positions} ${x.positions === 1 ? "company" : "companies"}` }), h("span", { text: money(x.value) }))) : [h("p", { class: "sx-empty", text: "Nobody owns shares yet." })])));
  }

  let history = null;
  async function loadHistory() {
    if (history) return;
    try { history = await getJson("/api/stocks/history"); } catch (e) { toast(e.message); return; }
    if (tab === "more" && more === "activity") draw();
  }
  function historyView() {
    if (!history) return h("p", { class: "sx-empty", text: "Loading…" });
    if (!history.trades.length) return h("p", { class: "sx-empty", text: "No trades yet. Your buys, sells and dividends show up here." });
    const names = { buy: "Bought", sell: "Sold", found: "Started", dividend: "Dividend paid", delist: "Delisted" };
    return h("div", { class: "sx-holders sx-leaders" },
      history.dividends?.length ? h("div", { class: "sx-divs" }, h("b", { text: "Dividends you've received" }), ...history.dividends.map((d) => h("div", {}, h("span", { text: `${d.name} (${d.ticker})` }), h("span", { class: "sx-up", text: `+${money(d.cents)}` })))) : null,
      h("b", { text: "Your trades" }),
      ...history.trades.map((x) => h("div", {}, h("span", { text: `${names[x.side] || x.side}${x.shares ? ` ${x.shares}` : ""} · ${x.ticker} · ${new Date(x.at).toLocaleDateString()}` }), h("span", { text: money(x.cents) }))));
  }

  function row(c) {
    const t = tone(c.change24);
    const ind = (INDUSTRIES.find(([k]) => k === c.industry) || [0, ""])[1];
    return h("button", { type: "button", class: "sx-row", onclick: () => open(c.id) },
      h("div", { class: "sx-id" },
        h("span", { class: "sx-tick", text: `${c.watched ? "★ " : ""}${c.ticker}` }),
        h("div", {}, h("b", { class: "sx-name", text: `${c.visibility === "private" ? "🔒 " : ""}${c.emoji ? `${c.emoji} ` : ""}${c.name}` }),
          c.tagline ? h("span", { class: "sx-sub", text: c.tagline }) : null,
          h("span", { class: "sx-sub", text: `${c.kind === "shop" ? "Shop" : "Company"}${ind && c.industry !== "other" ? ` · ${ind}` : ""} by ${c.owner}` }),
          c.role ? h("span", { class: `sx-role sx-role-${c.role}`, text: c.role === "employee" && c.title ? c.title : ROLE_NAMES[c.role] }) : c.invited ? h("span", { class: "sx-role", text: "Invited" }) : null,
          c.tier === "pro" ? h("span", { class: "sx-role sx-role-pro", text: "BIZ Pro+ · Featured" }) : c.tier === "plus" ? h("span", { class: "sx-role sx-role-plus", text: "BIZ+" }) : null,
          c.held ? h("span", { class: "sx-sub", text: `${c.held.shares} shares · ${money(c.held.value)}` }) : null)),
      line(c.spark || [c.price], 80, 30, `sx-spark sx-${t}`),
      h("div", { class: "sx-px" }, h("b", { text: px(c.price) }), h("span", { class: `sx-chg sx-${t}`, text: pct(c.change24) })));
  }

  const open = (id) => (onOpen ? onOpen(id) : detail(id));
  async function detail(id) {
    let d;
    let bz = null;
    let xc = null;
    try { [d, bz, xc] = await Promise.all([getJson(`/api/stocks/${id}`), getJson(`/api/stocks/${id}/business`).catch(() => null), getJson(`/api/stocks/${id}/exchange`).catch(() => null)]); } catch (e) { toast(e.message); return; }
    const c = d.company;
    const t = tone(c.change24);
    const qty = h("input", { class: "input", type: "number", min: 1, max: 100, value: 1, inputmode: "numeric", "aria-label": "Number of shares" });
    const preview = h("p", { class: "sx-prev" });
    let side = "buy";
    let when = "now";   // now | limit | stop
    const sideBtns = ["buy", "sell"].map((s) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(s === "buy"), text: s === "buy" ? "Buy" : "Sell", onclick: () => { side = s; update(); } }));
    const owned = d.mine?.shares || 0;
    const sellCap = c.mine ? d.founderSellable : owned;
    const k = () => Math.max(1, Math.floor(Number(qty.value) || 1));
    const target = h("input", { class: "input", type: "number", min: 0.001, step: 0.01, inputmode: "decimal", "aria-label": "Price in dollars", value: (c.price / 100 * (side === "buy" ? 0.9 : 1.1)).toFixed(2) });
    const whenSel = h("select", { class: "input", "aria-label": "When" });
    const targetField = field("Trade when the price reaches ($ per share)", target);
    const setWhen = () => {
      whenSel.replaceChildren(h("option", { value: "now", text: "Now, at the current price" }), h("option", { value: "limit", text: side === "buy" ? "Limit buy: when it falls to my price" : "Limit sell: when it rises to my price" }),
        ...(side === "sell" ? [h("option", { value: "stop", text: "Stop-loss: sell if it falls to my price" })] : []));
      if (when === "stop" && side === "buy") when = "now";
      whenSel.value = when;
      targetField.hidden = when === "now";
    };
    whenSel.addEventListener("change", () => { when = whenSel.value; target.value = (c.price / 100 * (when === "limit" && side === "sell" ? 1.1 : when === "limit" ? 0.9 : 0.9)).toFixed(2); update(); });
    const update = () => {
      sideBtns.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0) === (side === "buy"))));
      setWhen();
      preview.className = "sx-prev";
      if (when !== "now") {
        const tp = Math.round(Number(target.value) * 100);
        const bad = !(tp >= 1) ? "Choose a price." : side === "buy" && tp >= c.price ? "A limit buy waits for the price to fall, so choose a price lower than now." : side === "sell" && when === "limit" && tp <= c.price ? "A limit sell waits for the price to rise, so choose a price higher than now." : when === "stop" && tp >= c.price ? "A stop-loss sells when the price falls, so choose a price lower than now." : null;
        if (bad) { preview.textContent = bad; preview.classList.add("bad"); return; }
        if (side === "sell" && k() > sellCap) { preview.textContent = `You can sell up to ${sellCap}.`; preview.classList.add("bad"); return; }
        preview.textContent = `${side === "buy" ? "Buys" : "Sells"} ${k()} ${k() === 1 ? "share" : "shares"} when the price ${side === "sell" && when === "limit" ? "reaches" : "falls to"} ${px(tp)}. It's checked every few minutes, lasts 30 days, and the normal 2% fee applies. Cancel it any time.`;
        return;
      }
      if (side === "buy") {
        const q = quoteBuyAt(c.reserve, c.pool, k(), c.scale || 1);
        if (!q) { preview.textContent = `You can buy up to ${c.maxBuy} shares at a time.`; preview.classList.add("bad"); return; }
        preview.replaceChildren("You pay ", h("b", { text: moneyExact(q.total) }), ` (${moneyExact(q.fee)} fee). The price moves to ${px(q.price)}.`);
      } else {
        if (c.mine && d.founderLocked) { preview.textContent = "As the founder you can't sell for the first 3 days."; preview.classList.add("bad"); return; }
        const q = quoteSellAt(c.reserve, c.pool, k(), c.scale || 1);
        if (k() > sellCap) { preview.textContent = c.mine ? `You must keep 30% of your company. You can sell up to ${sellCap}.` : `You own ${owned} ${owned === 1 ? "share" : "shares"}.`; preview.classList.add("bad"); return; }
        preview.replaceChildren("You get ", h("b", { text: moneyExact(q.net) }), ` (${moneyExact(q.fee)} fee). The price moves to ${px(q.price)}.`);
      }
    };
    qty.addEventListener("input", update);
    target.addEventListener("input", update);
    update();

    const chartVals = (d.chart.length ? d.chart.map((p) => p.p) : [c.price]);
    const chartBox = h("div", { class: "sx-chartbox" }, line(chartVals, 320, 90, `sx-chart sx-${t}`));
    const rangeBtns = [["1d", "1D"], ["1w", "1W"], ["1m", "1M"], ["all", "All"]].map(([r, l]) => h("button", { type: "button", class: "sx-chip sx-mini", "aria-pressed": String(r === d.range), text: l, onclick: async () => {
      try { const nd = await getJson(`/api/stocks/${id}?range=${r}`); const v = nd.chart.length ? nd.chart.map((p) => p.p) : [c.price]; chartBox.replaceChildren(line(v, 320, 90, `sx-chart sx-${tone(v[v.length - 1] - v[0])}`)); rangeBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === l))); } catch (e) { toast(e.message); }
    } }));
    let watched = Boolean(d.watched);
    const watchBtn = h("button", { type: "button", class: "btn btn-secondary", "aria-pressed": String(watched), text: watched ? "★ Watching" : "☆ Watch", onclick: async () => {
      try { await postJson(`/api/stocks/${id}/watch`, { on: !watched }); watched = !watched; watchBtn.textContent = watched ? "★ Watching" : "☆ Watch"; watchBtn.setAttribute("aria-pressed", String(watched)); load(); } catch (e) { toast(e.message); }
    } });
    const isMember = Boolean(d.mine) || c.mine || ["cofounder", "employee"].includes(data.companies.find((x) => x.id === id)?.role);
    const extra = [watchBtn, isMember
      ? h("button", { type: "button", class: "btn btn-secondary", text: "Open community", onclick: () => communityDialog(c, id) })
      : h("p", { class: "sx-prev", style: "margin:0", text: "Own a share to join this company's community." })];
    const myRole = data.companies.find((x) => x.id === id)?.role;
    if (!["founder", "cofounder"].includes(myRole) && c.visibility !== "private" && myPublic().length) {
      extra.push(h("button", { type: "button", class: "btn btn-secondary", text: "Send invoice", onclick: () => b2bQuick("invoice", c) }), h("button", { type: "button", class: "btn btn-secondary", text: "Partner up", onclick: () => b2bQuick("partner", c) }));
    }
    if (["founder", "cofounder"].includes(myRole)) extra.push(h("button", { type: "button", class: "btn btn-primary", text: "Manage company", onclick: () => manageDialog({ id, toast, onChange: load }) }));
    if (c.mine) {
      extra.push(h("button", { type: "button", class: "btn btn-secondary", text: "Pay a dividend", onclick: () => dividendDialog(c, id) }));
    }
    if (data.me?.canStaff) extra.push(h("button", { type: "button", class: "btn btn-secondary", text: "Settings (staff)", onclick: () => staffSettings(c) }),
      h("button", { type: "button", class: "btn btn-secondary sx-danger", text: "Delist (staff)", onclick: () => delist(c) }));

    openDialog({
      title: `${c.visibility === "private" ? "🔒 " : ""}${c.name} (${c.ticker})`,
      body: h("div", { class: "form sx-sheet" },
        h("div", { class: "sx-head" }, h("b", { class: "sx-big", text: px(c.price) }), h("span", { class: `sx-chg sx-${t}`, text: `${pct(c.change24)} today` })),
        chartBox, h("div", { class: "sx-ranges" }, ...rangeBtns),
        c.description ? h("p", { class: "sx-desc", text: c.description }) : null,
        bz?.profile && (bz.profile.tagline || bz.profile.location) ? h("p", { class: "sx-desc", text: [bz.profile.emoji, bz.profile.tagline, bz.profile.location ? `📍 ${bz.profile.location}` : ""].filter(Boolean).join(" · ") }) : null,
        h("div", { class: "mk-facts" },
          fact("Market value", money(c.marketCap)), fact("Traded today", money(c.volume24)),
          fact("All-time high", px(d.stats.high)), fact("All-time low", px(d.stats.low)),
          fact("Dividend yield (30 days)", d.stats.yield30 > 0 ? `${(d.stats.yield30 * 100).toFixed(1)}%` : "None"),
          fact("Profit sharing", c.profitShare > 0 ? `${c.profitShare}% of weekly sales to shareholders` : "None"),
          fact("Founder", c.owner), fact("Shares for sale", `${c.pool} of ${c.total}`), fact("Company cash", money(c.reserve)),
          d.mine ? fact("You own", `${d.mine.shares} (${money(d.mine.cost)} paid)`) : null),
        xc ? exchangeBlock(c, id, xc) : null,
        h("b", { class: "sx-h", text: "Trade with the market maker (instant)" }),
        h("div", { class: "sx-sides" }, ...sideBtns),
        field("Order", whenSel), field("How many shares?", qty), targetField, preview,
        extra.length ? h("div", { class: "sx-extra" }, ...extra) : null,
        bz?.products?.length ? h("div", { class: "sx-holders" }, h("b", { text: "Products and services" }),
          ...bz.products.map((x) => h("div", {}, h("span", { text: `${x.name}${x.note ? ` · ${x.note}` : ""}` }), h("span", { text: money(x.price) })))) : null,
        bz?.news?.length ? h("div", { class: "sx-holders" }, h("b", { text: "Company news" }),
          ...bz.news.slice(0, 3).map((n) => h("div", {}, h("span", { text: n.body }), h("span", { class: "text-3 small", text: new Date(n.at).toLocaleDateString() })))) : null,
        bz?.badges?.length ? h("div", { class: "sx-badges" }, ...bz.badges.map((b) => h("span", { class: "sx-badge", text: `${b.emoji} ${b.label}` }))) : null,
        bz ? ratingBlock(bz, id, myRole) : null,
        bz?.partners?.length ? h("div", { class: "sx-holders" }, h("b", { text: "Partners" }), ...bz.partners.map((x) => h("div", {}, h("button", { type: "button", class: "sx-link", text: `${x.emoji ? `${x.emoji} ` : ""}${x.name} (${x.ticker})`, onclick: () => detail(x.id) })))) : null,
        bz?.jobs?.length ? h("div", { class: "sx-holders" }, h("b", { text: "We're hiring" }),
          ...bz.jobs.map((j) => h("div", {}, h("span", { text: `${j.title} · ${money(j.wage)} / payday${j.description ? ` · ${j.description}` : ""}` }),
            j.applied ? h("span", { class: "text-3 small", text: j.applied === "accepted" ? "Hired" : j.applied === "declined" ? "Declined" : "Applied" })
              : bz.canApply ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Apply", onclick: () => applyDialog(id, j) }) : null))) : null,
        d.holders.length ? h("div", { class: "sx-holders" }, h("b", { text: "Biggest owners" }),
          ...d.holders.map((x) => h("div", {}, h("span", { text: `${x.name}${x.founder ? " (founder)" : ""}` }), h("span", { text: `${(x.pct * 100).toFixed(1)}%` })))) : null,
        d.recent.length ? h("div", { class: "sx-holders" }, h("b", { text: "Recent trades" }),
          ...d.recent.slice(0, 8).map((x) => h("div", {}, h("span", { text: `${x.name} ${x.side === "buy" ? "bought" : x.side === "sell" ? "sold" : x.side === "dividend" ? "got a dividend" : x.side}${x.shares ? ` ${x.shares}` : ""}` }), h("span", { text: money(x.cents) })))) : null,
        h("p", { class: "text-3 small", style: "margin:0", text: "Buying is paid from your in-game balance. If the game server is offline, your buy waits and goes through when it\u2019s back. Selling is paid to your balance even if the server is offline." })),
      actions: [{ label: "Close" }, {
        label: "Confirm", kind: "primary",
        onClick: async () => {
          if (!data.me?.linked) throw new Error("Link your Minecraft account first (Account > Link).");
          const n = k();
          if (when !== "now") {
            const type = side === "buy" ? "limit_buy" : when === "stop" ? "stop_loss" : "limit_sell";
            const r = await postJson(`/api/stocks/${id}/order`, { type, shares: n, price: Math.round(Number(target.value) * 100) });
            toast(r.message || "Order placed.");
          } else if (side === "buy") {
            const q = quoteBuyAt(c.reserve, c.pool, n, c.scale || 1);
            if (!q) throw new Error(`You can buy up to ${c.maxBuy} shares at a time.`);
            const r = await postJson(`/api/stocks/${id}/buy`, { shares: n, maxTotal: Math.ceil(q.total * 1.02) });
            toast(r.message || "Bought.");
          } else {
            const q = quoteSellAt(c.reserve, c.pool, n, c.scale || 1);
            if (n > sellCap || !q) throw new Error("You can't sell that many.");
            const r = await postJson(`/api/stocks/${id}/sell`, { shares: n, minNet: Math.floor(q.net * 0.98) });
            toast(r.message || "Sold.");
          }
          load();
        },
      }],
    });
  }

  const fact = (label, value) => h("div", {}, h("span", { text: label }), h("b", { text: String(value) }));

  // ---- the stock exchange: players trade with each other at prices they choose ----
  function exchangeBlock(c, id, x) {
    const bestAsk = x.asks[0], bestBid = x.bids[0];
    const level = (l, cls) => h("div", { class: `sx-book-row ${cls}` }, h("span", { text: px(l.price) }), h("span", { text: `${l.shares.toLocaleString("en-US")} ${l.shares === 1 ? "share" : "shares"}` }));
    const box = h("div", { class: "sx-xc" },
      h("b", { class: "sx-h", text: "Stock exchange: trade with players" }),
      h("p", { class: "sx-prev", style: "margin:0", text: "Players offer to buy or sell at their own price. When a buy price meets a sell price, they trade. Paid from and into your bank checking." }),
      h("div", { class: "mk-facts" },
        fact("Last exchange price", x.last == null ? "No trades yet" : px(x.last)),
        fact("Best buy offer", bestBid ? px(bestBid.price) : "None"),
        fact("Best sell offer", bestAsk ? px(bestAsk.price) : "None"),
        fact(x.shares24 ? `Traded today (${x.shares24} shares)` : "Traded today", x.shares24 ? money(x.volume24) : "Nothing")),
      x.asks.length || x.bids.length ? h("div", { class: "sx-book" },
        h("div", {}, h("span", { class: "sx-k", text: "Selling (cheapest first)" }), ...(x.asks.length ? x.asks.map((l) => level(l, "sx-down")) : [h("p", { class: "sx-empty", text: "Nobody is selling." })])),
        h("div", {}, h("span", { class: "sx-k", text: "Buying (highest first)" }), ...(x.bids.length ? x.bids.map((l) => level(l, "sx-up")) : [h("p", { class: "sx-empty", text: "Nobody is buying." })]))) : null,
      x.mine.length ? h("div", { class: "sx-holders" }, h("b", { text: "Your offers" }), ...x.mine.map((o) => offerRow(o, () => detail(id)))) : null,
      h("div", { class: "sx-extra" },
        h("button", { type: "button", class: "btn btn-primary", text: "Offer to buy", onclick: () => offerDialog(c, id, x, "bid") }),
        x.canSell > 0 ? h("button", { type: "button", class: "btn btn-secondary", text: "Offer to sell", onclick: () => offerDialog(c, id, x, "ask") }) : null),
      x.trades.length ? h("div", { class: "sx-holders" }, h("b", { text: "Exchange trades" }),
        ...x.trades.slice(0, 6).map((t) => h("div", {}, h("span", { text: `${t.buyer} bought ${t.shares} from ${t.seller}` }), h("span", { text: px(t.price) })))) : null);
    return box;
  }
  function offerRow(o, after) {
    return h("div", {}, h("span", { text: `${o.side === "ask" ? "Sell" : "Buy"} ${o.shares}${o.shares !== o.total ? ` of ${o.total}` : ""} ${o.ticker ? `${o.ticker} ` : ""}at ${px(o.price)}` }),
      h("button", { type: "button", class: "sx-chip sx-mini", text: "Cancel", onclick: async () => {
        try { const r = await postJson(`/api/exchange/offers/${o.id}/cancel`, {}); toast(r.message); } catch (e) { toast(e.message); }
        after?.(); load();
      } }));
  }
  function offerDialog(c, id, x, side) {
    const sell = side === "ask";
    const start = sell ? (x.bids[0]?.price || x.last || c.price) : (x.asks[0]?.price || x.last || c.price);
    const qty = h("input", { class: "input", id: "sx-xqty", type: "number", min: 1, max: sell ? x.canSell : undefined, value: 1, inputmode: "numeric" });
    const price = h("input", { class: "input", id: "sx-xprice", type: "number", min: 0.01, step: 0.01, inputmode: "decimal", value: (start / 100).toFixed(2) });
    const prev = h("p", { class: "sx-prev" });
    const upd = () => {
      const k = Math.max(1, Math.floor(Number(qty.value) || 1)), p = Math.round(Number(price.value) * 100);
      prev.className = "sx-prev";
      if (!(p >= 1)) { prev.textContent = "Choose a price."; prev.classList.add("bad"); return; }
      const total = k * p;
      if (sell) {
        if (k > x.canSell) { prev.textContent = x.founderLocked ? "Founders can't sell in the first days." : `You can offer up to ${x.canSell} shares${x.founderKeep ? ` (Founders keep ${x.founderKeep})` : ""}.`; prev.classList.add("bad"); return; }
        const fee = Math.floor((total * x.feeBp) / 10000);
        const now = x.bids[0] && x.bids[0].price >= p ? " Someone is already buying at that price or more, so some of it sells right away." : "";
        prev.textContent = `You get ${moneyExact(total - fee)} in your checking when it all sells${fee ? ` (${moneyExact(fee)} trading tax to ${x.government})` : ""}. The shares wait in the offer until then.${now}`;
      } else {
        if (total > x.checking) { prev.textContent = `That's ${moneyExact(total)}, and your checking has ${moneyExact(x.checking)}. Add money in #Bank first.`; prev.classList.add("bad"); return; }
        const now = x.asks[0] && x.asks[0].price <= p ? " Someone is already selling at that price or less, so some of it buys right away (and you pay their lower price)." : "";
        prev.textContent = `${moneyExact(total)} is held from your checking until it trades. If you cancel, it comes back.${now}`;
      }
    };
    qty.addEventListener("input", upd); price.addEventListener("input", upd); upd();
    openDialog({
      title: `${sell ? "Offer to sell" : "Offer to buy"} ${c.ticker}`,
      body: h("div", { class: "form sx-sheet" },
        field("How many shares?", qty), field("Your price ($ per share)", price), prev,
        h("p", { class: "text-3 small", style: "margin:0", text: `Offers last ${x.days} days. You can have ${x.maxOffers} open at once and cancel any time.${sell ? " Shares in an open offer don't get profit sharing." : ""}` })),
      actions: [{ label: "Cancel" }, { label: sell ? "Place sell offer" : "Place buy offer", kind: "primary", onClick: async () => {
        if (!data.me?.linked) throw new Error("Link your Minecraft account first (Account > Link).");
        const r = await postJson(`/api/stocks/${id}/offer`, { side, shares: Math.floor(Number(qty.value)), price: Math.round(Number(price.value) * 100) });
        toast(r.message || "Offer placed.");
        load(); detail(id);
      } }],
    });
  }

  // ---- the company's small community: a board for shareholders ----
  async function communityDialog(c, id) {
    let v;
    try { v = await getJson(`/api/stocks/${id}/community`); } catch (e) { toast(e.message); return; }
    const badge = (role, title) => h("span", { class: `sx-role sx-role-${role}`, text: role === "employee" && title ? title : ROLE_NAMES[role] });
    const feed = h("div", { class: "sx-feed" });
    const people = h("div", { class: "sx-people", hidden: true });
    const ann = h("input", { type: "checkbox", id: "sx-ann" });
    const msg = h("textarea", { class: "input sx-msg", rows: 2, maxlength: 280, placeholder: "Say something to your fellow shareholders", "aria-label": "Message" });
    const count = h("span", { class: "text-3 small", text: "0/280" });
    msg.addEventListener("input", () => { count.textContent = `${msg.value.length}/280`; });
    const tabs = ["Board", "Members"].map((l, i) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(i === 0), text: l, onclick: () => { tabs.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j))); feed.hidden = composer.hidden = i !== 0; people.hidden = i !== 1; } }));
    const act = async (path, body, okText) => { try { const r = await postJson(path, body); if (okText || r.message) toast(r.message || okText); await refresh(); } catch (e) { toast(e.message); } };
    const composer = h("div", { class: "sx-composer" }, msg,
      h("div", { class: "sx-compbar" }, count,
        v.canModerate ? h("label", { class: "check" }, ann, " Announcement") : null,
        h("button", { type: "button", class: "btn btn-primary", text: "Post", onclick: async () => {
          if (!msg.value.trim()) return;
          try { await postJson(`/api/stocks/${id}/posts`, { body: msg.value, announcement: ann.checked }); msg.value = ""; count.textContent = "0/280"; ann.checked = false; await refresh(); } catch (e) { toast(e.message); }
        } })));
    function render() {
      feed.replaceChildren(...(v.posts.length ? v.posts.map((p) => h("div", { class: `sx-post${p.announcement ? " sx-ann" : ""}` },
        h("div", { class: "sx-posthead" }, h("b", { text: p.name }), badge(p.role, p.title), p.pinned ? h("span", { class: "text-3 small", text: "📌 pinned" }) : null, h("span", { class: "text-3 small", text: new Date(p.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) })),
        h("p", { text: p.body }),
        (p.mine || v.canModerate) || (v.canModerate && p.announcement) ? h("div", { class: "sx-postact" },
          v.canModerate && p.announcement ? h("button", { type: "button", class: "sx-link", text: p.pinned ? "Unpin" : "Pin", onclick: () => act(`/api/stocks/${id}/posts/${p.id}/pin`, { on: !p.pinned }) }) : null,
          h("button", { type: "button", class: "sx-link", text: "Delete", onclick: () => act(`/api/stocks/${id}/posts/${p.id}/delete`, {}) })) : null))
        : [h("p", { class: "sx-empty", text: "No posts yet. Start the conversation." })]));
      const cos = v.members.filter((m) => m.role === "cofounder").length;
      people.replaceChildren(...[
        v.description ? h("p", { class: "sx-desc", text: v.description }) : null,
        v.isFounder ? h("button", { type: "button", class: "btn btn-secondary", text: "Edit description", onclick: editAbout }) : null,
        ...v.members.map((m) => h("div", { class: "sx-person" }, h("span", {}, h("b", { text: m.name }), " ", badge(m.role, m.title)), h("span", { class: "text-3 small", text: m.role === "employee" ? "Employee" : `${m.shares} ${m.shares === 1 ? "share" : "shares"}` }),
          v.isFounder && (m.role === "cofounder" || m.role === "shareholder") ? h("button", { type: "button", class: "sx-chip sx-mini", text: m.role === "cofounder" ? "Remove Co-Founder" : "Make Co-Founder", disabled: m.role !== "cofounder" && cos >= v.maxCofounders ? "" : null,
            onclick: () => act(`/api/stocks/${id}/members`, { name: m.name, role: m.role === "cofounder" ? "shareholder" : "cofounder" }) }) : null))].filter(Boolean));
    }
    function editAbout() {
      const inp = h("input", { class: "input", maxlength: 200, value: v.description || "" });
      openDialog({ title: "Company description", body: h("div", { class: "form" }, field("Description", inp)), actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { await postJson(`/api/stocks/${id}/about`, { description: inp.value }); await refresh(); } }] });
    }
    async function refresh() { try { v = await getJson(`/api/stocks/${id}/community`); render(); } catch (e) { toast(e.message); } }
    render();
    const dlg = openDialog({
      title: `${c.name} community`,
      body: h("div", { class: "form sx-community" }, h("div", { class: "sx-you" }, "You are a ", badge(v.role), ` of ${c.ticker}`), h("div", { class: "sx-filters" }, ...tabs), composer, feed, people,
        h("p", { class: "text-3 small", style: "margin:0", text: "Only shareholders and employees can see this board. Be kind: the company's Founder and Co-Founders can remove posts." })),
      actions: [{ label: "Close" }],
    });
    const timer = setInterval(() => { if (!dlg.dialog.isConnected) clearInterval(timer); else refresh(); }, 20000);
  }

  const stars = (n) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
  function ratingBlock(bz, id, myRole) {
    const box = h("div", { class: "sx-holders" }, h("b", { text: bz.rating.count ? `Reviews · ${stars(bz.rating.avg)} ${bz.rating.avg.toFixed(1)} (${bz.rating.count})${bz.followers ? ` · ${bz.followers} following` : ""}` : `Reviews${bz.followers ? ` · ${bz.followers} following` : ""}` }),
      ...bz.reviews.map((r) => h("div", { class: "sx-review" }, h("span", { text: `${stars(r.stars)} ${r.name}${r.body ? `: ${r.body}` : ""}` }), h("span", { class: "text-3 small", text: new Date(r.at).toLocaleDateString() }),
        r.reply ? h("p", { class: "sx-reply", text: `↳ Reply from the company: ${r.reply}` }) : null,
        ["founder", "cofounder"].includes(myRole) ? h("button", { type: "button", class: "sx-link", text: r.reply ? "Edit reply" : "Reply", onclick: () => replyDialog(id, r) }) : null)),
      !bz.rating.count ? h("p", { class: "text-3 small", style: "margin:0", text: "No reviews yet." }) : null,
      bz.canReview ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Write a review", onclick: () => reviewDialog(id) }) : null);
    return box;
  }
  function replyDialog(id, r) {
    const msg = h("input", { class: "input", maxlength: 140, value: r.reply || "", placeholder: "Reply to the customer" });
    openDialog({ title: `Reply to ${r.name}`, body: h("div", { class: "form" }, field("Your reply (leave empty to remove)", msg)),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { const x = await postJson(`/api/stocks/${id}/reviews/reply`, { name: r.name, body: msg.value }); toast(x.message); } }] });
  }
  // quick B2B actions from a company page: send it an invoice or ask it to partner
  const myPublic = () => data.companies.filter((c) => ["founder", "cofounder"].includes(c.role) && c.visibility === "public");
  function b2bQuick(kind, c) {
    const mineCos = myPublic().filter((x) => x.id !== c.id);
    if (!mineCos.length) { toast("You need a public company of your own to do this."); return; }
    const co = h("select", { class: "input" }, ...mineCos.map((x) => h("option", { value: x.id, text: `${x.name} (${x.ticker})` })));
    const amt = h("input", { class: "input", type: "number", min: 1, max: 5000, step: 0.01, inputmode: "decimal", placeholder: "Amount in dollars" });
    const note = h("input", { class: "input", maxlength: 100, placeholder: "What is it for?" });
    openDialog({ title: kind === "invoice" ? `Invoice ${c.name}` : `Partner with ${c.name}`,
      body: h("div", { class: "form" }, field("From your company", co), kind === "invoice" ? field("Amount", amt) : null, kind === "invoice" ? field("For", note) : null,
        h("p", { class: "text-3 small", style: "margin:0", text: kind === "invoice" ? "Their Founder pays from their in-game balance. You receive the amount minus a 1% fee." : "They need to accept. Partners are shown on both company pages." })),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
        const r = kind === "invoice" ? await postJson("/api/b2b/invoices", { fromId: Number(co.value), toTicker: c.ticker, amount: Math.round(Number(amt.value) * 100), note: note.value }) : await postJson("/api/b2b/partners", { fromId: Number(co.value), toTicker: c.ticker });
        toast(r.message);
      } }] });
  }

  function reviewDialog(id) {
    const st = h("select", { class: "input" }, ...[5, 4, 3, 2, 1].map((n) => h("option", { value: n, text: `${"★".repeat(n)}${"☆".repeat(5 - n)}` })));
    const msg = h("input", { class: "input", maxlength: 140, placeholder: "How was it? (optional)" });
    openDialog({ title: "Review this company", body: h("div", { class: "form" }, field("Rating", st), field("Comment", msg), h("p", { class: "text-3 small", style: "margin:0", text: "One review per company. You can change it later." })),
      actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/reviews`, { stars: Number(st.value), body: msg.value }); toast(r.message); } }] });
  }

  function applyDialog(id, j) {
    const msg = h("textarea", { class: "input", rows: 3, maxlength: 140, placeholder: "Tell them why you'd be great (optional)", "aria-label": "Message" });
    const answers = (j.questions || []).map((q) => h("textarea", { class: "input", rows: 2, maxlength: 200, "aria-label": q }));
    openDialog({ title: `Apply: ${j.title}`, body: h("div", { class: "form" }, ...(j.questions || []).map((q, i) => field(q, answers[i])), field("Message to the Founder", msg)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/jobs/apply`, { id: j.id, message: msg.value, answers: answers.map((a) => a.value) }); toast(r.message); } }] });
  }

  function dividendDialog(c, id) {
    const per = h("input", { class: "input", type: "number", min: 0.01, step: 0.01, value: 0.1, inputmode: "decimal" });
    openDialog({
      title: "Pay a dividend",
      body: h("div", { class: "form" },
        h("p", { class: "text-2", style: "margin:0", text: "Pay your shareholders a cash amount for each share they own. It comes out of your own balance. You can do this once a day." }),
        field("Dollars per share", per)),
      actions: [{ label: "Cancel" }, { label: "Pay", kind: "primary", onClick: async () => {
        const r = await postJson(`/api/stocks/${id}/dividend`, { perShare: Math.round(Number(per.value) * 100) });
        toast(r.message || "Paid."); load();
      } }],
    });
  }

  // Staff change any company's settings, with no filing fees (the owners see "Staff" in their log).
  function staffSettings(c) {
    const id = (k) => `sxs-${k}-${c.id}`;
    const opt = (pairs, cur) => pairs.map(([k, l]) => h("option", { value: k, text: l, selected: k === cur }));
    const name = h("input", { class: "input", id: id("name"), value: c.name, maxlength: 28 });
    const kind = h("select", { class: "input", id: id("kind") }, ...opt([["company", "Company"], ["shop", "Shop"]], c.kind === "shop" ? "shop" : "company"));
    const vis = h("select", { class: "input", id: id("vis") }, ...opt([["public", "Public: anyone can see it and buy shares"], ["private", "Private: only members and invited people"]], c.visibility || "public"));
    const ind = h("select", { class: "input", id: id("ind") }, ...opt(INDUSTRIES, c.industry || "other"));
    const desc = h("textarea", { class: "input", id: id("desc"), maxlength: 200, rows: 3 });
    desc.value = c.description || "";
    openDialog({
      title: `${c.name} settings (staff)`,
      body: h("div", { class: "form" }, field("Name", name), field("Type", kind), field("Visibility", vis), field("Industry", ind), field("Description", desc),
        h("p", { class: "hint", text: "No filing fees. The owners see \"Staff\" in their company log." })),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
        const r = await postJson("/api/biz/admin/company", { ticker: c.ticker, name: name.value, kind: kind.value, visibility: vis.value, industry: ind.value, description: desc.value });
        toast(r.message || "Saved."); load();
      } }],
    });
  }

  function delist(c) {
    openDialog({
      title: `Delist ${c.name}?`,
      body: h("p", { class: "text-2", style: "margin:0", text: "Trading stops and every shareholder is paid their share of the company's pool. This can't be undone." }),
      actions: [{ label: "Cancel" }, { label: "Delist", kind: "primary", onClick: async () => {
        const r = await postJson(`/api/stocks/${c.id}/delist`, {});
        toast(r.message || "Delisted."); load();
      } }],
    });
  }

  function foundDialog() {
    if (!data.me?.linked) { toast("Link your Minecraft account first (Account > Link)."); return; }
    const r = data.rules;
    if (r.maxCompanies != null && r.companies >= r.maxCompanies) {
      openDialog({ title: "No company slots left", body: h("div", { class: "form" },
        h("p", { class: "text-2", style: "margin:0", text: `You're running ${r.companies} of your ${r.maxCompanies} ${r.maxCompanies === 1 ? "company slot" : "company slots"}.` }),
        h("p", { class: "text-2", style: "margin:0", text: "Free players get 1 company, Galaxy+ gets 3 and Galaxy Pro+ gets 5. You can also buy extra slots in the Store from $1.00, with bundle deals." }),
        h("a", { class: "btn btn-primary", href: "/store", text: "Open the Store" })), actions: [{ label: "Close" }] });
      return;
    }
    const name = h("input", { class: "input", maxlength: 28, placeholder: "Star Bakery" });
    const ticker = h("input", { class: "input", maxlength: 5, placeholder: "STAR", autocapitalize: "characters" });
    const kindSel = h("select", { class: "input" }, h("option", { value: "company", text: "Company" }), h("option", { value: "shop", text: "Shop" }));
    const desc = h("input", { class: "input", maxlength: 200, placeholder: "What do you do? (optional)" });
    const seed = h("input", { class: "input", type: "number", min: r.seedMin / 100, max: r.seedMax / 100, step: 1, value: 1000, inputmode: "numeric" });
    const indSel = h("select", { class: "input" }, ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
    const visSel = h("select", { class: "input" }, h("option", { value: "public", text: "Public: anyone can find and buy shares" }), h("option", { value: "private", text: "Private: only people you invite" }));
    const info = h("p", { class: "sx-prev" });
    const upd = () => {
      const cents = Math.round(Number(seed.value) * 100) || 0;
      info.replaceChildren("Your starting money of ", h("b", { text: moneyExact(cents) }), " goes into the company. The filing fee is ", h("b", { text: moneyExact(filingFee(cents)) }), " (2%, minimum $50), so you pay ", h("b", { text: moneyExact(cents + filingFee(cents)) }), " in total. The fee isn't part of the company.", h("br"), ` You keep ${FOUNDER_SHARES} of ${TOTAL_SHARES} shares and the other ${TOTAL_SHARES - FOUNDER_SHARES} go on sale. Starting price: `, h("b", { text: px(cents / (TOTAL_SHARES - FOUNDER_SHARES)) }), ".");
    };
    seed.addEventListener("input", upd); upd();
    openDialog({
      title: "Start a company",
      body: h("div", { class: "form" },
        field("Name", name), field("Ticker (3 to 5 capital letters)", ticker), field("Type", kindSel), field("Industry", indSel), field("Who can see it?", visSel), field("Description", desc),
        field(`Starting money (${money(r.seedMin)} to ${money(r.seedMax)})`, seed), info,
        h("p", { class: "text-3 small", style: "margin:0", text: `You can't sell for ${r.lockDays} days and must always keep 30% of your shares. ${r.maxCompanies == null ? "You have unlimited company slots." : `You're using ${r.companies} of ${r.maxCompanies} company ${r.maxCompanies === 1 ? "slot" : "slots"}.`} If the game server is offline, it starts when the server is back.` })),
      actions: [{ label: "Cancel" }, { label: "Start", kind: "primary", onClick: async () => {
        const res = await postJson("/api/stocks", { name: name.value.trim(), ticker: ticker.value.trim().toUpperCase(), kind: kindSel.value, industry: indSel.value, visibility: visSel.value, description: desc.value.trim(), seed: Math.round(Number(seed.value) * 100) });
        toast(res.message || "Started."); await load();
        if (res.id) open(res.id);
      } }],
    });
  }

  const loaded = load();
  const timer = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) load(); }, 30000);
  const stop = () => clearInterval(timer);
  if (!keep) stopPrevious = stop;
  stop.detail = detail;
  stop.found = foundDialog;
  stop.ready = loaded;
  return stop;
}
