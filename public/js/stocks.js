// Stocks tab inside the Marketplace: browse companies and shops, buy and sell shares, start your own.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { quoteBuy, quoteSell, FOUNDER_SHARES, TOTAL_SHARES } from "/js/stock-math.js";

const NS = "http://www.w3.org/2000/svg";
const ROLE_NAMES = { founder: "Founder", cofounder: "Co-Founder", shareholder: "Shareholder" };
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
export function mountStocks(body, { toast }) {
  if (stopPrevious) { stopPrevious(); stopPrevious = null; }
  body.querySelectorAll(".sx").forEach((e) => e.remove());   // never two copies, even if the tab is drawn twice
  let data = null;
  let sort = "cap";
  let kind = "all";
  const root = h("div", { class: "sx" });
  body.append(root);

  async function load() {
    history = null;
    try { data = await getJson("/api/stocks"); } catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load the stock market." })); return; }
    draw();
  }

  function draw() {
    const me = data.me, pf = data.portfolio;
    const parts = [];
    parts.push(h("div", { class: "sx-top" },
      h("div", { class: "sx-pf" },
        h("div", {}, h("span", { class: "sx-k", text: "Your shares" }), h("b", { text: money(pf.value) })),
        h("div", {}, h("span", { class: "sx-k", text: "Invested" }), h("b", { text: money(pf.cost) })),
        h("div", {}, h("span", { class: "sx-k", text: "Profit / loss" }), h("b", { class: `sx-${tone(pf.pnl)}`, text: `${pf.pnl >= 0 ? "+" : "-"}${money(Math.abs(pf.pnl))}` }))),
      h("button", { type: "button", class: "btn btn-primary sx-new", text: "Start a company", onclick: foundDialog })));
    const m = data.market;
    if (m) parts.push(h("div", { class: "sx-index" },
      h("div", {}, h("span", { class: "sx-k", text: "Galaxy Market" }), h("b", { text: money(m.cap) }), h("span", { class: `sx-chg sx-${tone(m.change24)}`, text: `${pct(m.change24)} today` })),
      h("div", {}, h("span", { class: "sx-k", text: "Rising / falling" }), h("b", {}, h("span", { class: "sx-up", text: String(m.up) }), " / ", h("span", { class: "sx-down", text: String(m.down) }))),
      h("div", {}, h("span", { class: "sx-k", text: "Traded today" }), h("b", { text: money(m.volume24) })),
      h("div", {}, h("span", { class: "sx-k", text: "Companies" }), h("b", { text: String(m.companies) }))));
    parts.push(h("p", { class: "sx-note", text: "Prices move when people buy and sell. You can make money or lose it, and a 2% fee applies to every trade. Only invest what you can afford to lose." }));
    if (me && !me.linked) parts.push(h("p", { class: "sx-warn", text: "Link your Minecraft account first (Account > Link) to buy, sell or start a company." }));

    const orders = (data.orders || []).filter((o) => o.status === "pending" || o.status === "working" || (o.status !== "cancelled" && Date.now() - new Date(o.at) < 864e5));
    if (orders.length) {
      parts.push(h("div", { class: "sx-orders" }, h("b", { text: "Your recent actions" }),
        ...orders.map((o) => h("div", { class: `sx-order sx-o-${o.status}` },
          h("span", { text: o.status === "pending" || o.status === "working" ? `Waiting: ${o.what}` : `${o.status === "done" ? "Done" : "Didn't go through"}: ${o.what}${o.message ? ` – ${o.message}` : ""}` }),
          o.status === "pending" ? h("button", { type: "button", class: "sx-chip", text: "Cancel", onclick: async () => { try { await postJson(`/api/stocks/orders/${o.id}/cancel`, {}); } catch (e) { toast(e.message); } load(); } }) : null))));
    }
    const filters = h("div", { class: "sx-filters" },
      ...[["all", "All"], ["company", "Companies"], ["shop", "Shops"], ["mine", "My shares"], ["watch", "★ Watchlist"], ["history", "History"], ["leaders", "Top investors"]].map(([k, l]) =>
        h("button", { type: "button", class: "sx-chip", "aria-pressed": String(kind === k), text: l, onclick: () => { kind = k; draw(); } })),
      (() => {
        const s = h("select", { class: "input sx-sort", "aria-label": "Sort companies" },
          ...[["cap", "Biggest"], ["up", "Top gainers"], ["down", "Top losers"], ["vol", "Most traded"], ["new", "Newest"]].map(([k, l]) => h("option", { value: k, text: l })));
        s.value = sort;
        s.addEventListener("change", () => { sort = s.value; draw(); });
        return s;
      })());
    parts.push(filters);

    if (kind === "history") { parts.push(historyView()); root.replaceChildren(...parts); loadHistory(); return; }
    if (kind === "leaders") {
      parts.push(h("div", { class: "sx-holders sx-leaders" }, h("b", { text: "Top investors (value of their shares now)" }),
        ...(data.leaders?.length ? data.leaders.map((x, i) => h("div", {}, h("span", { text: `${i + 1}. ${x.name} · ${x.positions} ${x.positions === 1 ? "company" : "companies"}` }), h("span", { text: money(x.value) }))) : [h("p", { class: "sx-empty", text: "Nobody owns shares yet." })])));
      root.replaceChildren(...parts); return;
    }
    let list = data.companies.filter((c) => (kind === "all" ? true : kind === "mine" ? c.held : kind === "watch" ? c.watched : c.kind === kind));
    const by = { cap: (a, b) => b.marketCap - a.marketCap, up: (a, b) => b.change24 - a.change24, down: (a, b) => a.change24 - b.change24, vol: (a, b) => b.volume24 - a.volume24, new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt) };
    list = [...list].sort(by[sort]);
    if (!list.length) parts.push(h("p", { class: "sx-empty", text: kind === "mine" ? "You don't own any shares yet." : kind === "watch" ? "Your watchlist is empty. Open a company and tap Watch." : "No companies yet. Be the first to start one." }));
    else parts.push(h("div", { class: "sx-list" }, list.map(row)));
    root.replaceChildren(...parts);
  }

  let history = null;
  async function loadHistory() {
    if (history) return;
    try { history = await getJson("/api/stocks/history"); } catch (e) { toast(e.message); return; }
    if (kind === "history") draw();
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
    return h("button", { type: "button", class: "sx-row", onclick: () => detail(c.id) },
      h("div", { class: "sx-id" },
        h("span", { class: "sx-tick", text: `${c.watched ? "★ " : ""}${c.ticker}` }),
        h("div", {}, h("b", { class: "sx-name", text: c.name }),
          h("span", { class: "sx-sub", text: `${c.kind === "shop" ? "Shop" : "Company"} by ${c.owner}${c.held ? ` · ${ROLE_NAMES[c.role] || "Shareholder"}, ${c.held.shares} shares` : ""}` }))),
      line(c.spark || [c.price], 80, 30, `sx-spark sx-${t}`),
      h("div", { class: "sx-px" }, h("b", { text: px(c.price) }), h("span", { class: `sx-chg sx-${t}`, text: pct(c.change24) })));
  }

  async function detail(id) {
    let d;
    try { d = await getJson(`/api/stocks/${id}`); } catch (e) { toast(e.message); return; }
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
        const q = quoteBuy(c.reserve, c.pool, k());
        if (!q) { preview.textContent = `You can buy up to ${c.maxBuy} shares at a time.`; preview.classList.add("bad"); return; }
        preview.replaceChildren("You pay ", h("b", { text: moneyExact(q.total) }), ` (${moneyExact(q.fee)} fee). The price moves to ${px(q.price)}.`);
      } else {
        if (c.mine && d.founderLocked) { preview.textContent = "As the founder you can't sell for the first 3 days."; preview.classList.add("bad"); return; }
        const q = quoteSell(c.reserve, c.pool, k());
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
    const isMember = Boolean(d.mine) || c.mine;
    const extra = [watchBtn, isMember
      ? h("button", { type: "button", class: "btn btn-secondary", text: "Open community", onclick: () => communityDialog(c, id) })
      : h("p", { class: "sx-prev", style: "margin:0", text: "Own a share to join this company's community." })];
    if (c.mine) {
      extra.push(h("button", { type: "button", class: "btn btn-secondary", text: "Pay a dividend", onclick: () => dividendDialog(c, id) }));
    }
    if (data.me?.canStaff) extra.push(h("button", { type: "button", class: "btn btn-secondary sx-danger", text: "Delist (staff)", onclick: () => delist(c) }));

    openDialog({
      title: `${c.name} (${c.ticker})`,
      body: h("div", { class: "form sx-sheet" },
        h("div", { class: "sx-head" }, h("b", { class: "sx-big", text: px(c.price) }), h("span", { class: `sx-chg sx-${t}`, text: `${pct(c.change24)} today` })),
        chartBox, h("div", { class: "sx-ranges" }, ...rangeBtns),
        c.description ? h("p", { class: "sx-desc", text: c.description }) : null,
        h("div", { class: "mk-facts" },
          fact("Market value", money(c.marketCap)), fact("Traded today", money(c.volume24)),
          fact("All-time high", px(d.stats.high)), fact("All-time low", px(d.stats.low)),
          fact("Dividend yield (30 days)", d.stats.yield30 > 0 ? `${(d.stats.yield30 * 100).toFixed(1)}%` : "None"),
          fact("Founder", c.owner), fact("Shares for sale", `${c.pool} of ${c.total}`), fact("Company cash", money(c.reserve)),
          d.mine ? fact("You own", `${d.mine.shares} (${money(d.mine.cost)} paid)`) : null),
        h("div", { class: "sx-sides" }, ...sideBtns),
        field("Order", whenSel), field("How many shares?", qty), targetField, preview,
        extra.length ? h("div", { class: "sx-extra" }, ...extra) : null,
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
            const q = quoteBuy(c.reserve, c.pool, n);
            if (!q) throw new Error(`You can buy up to ${c.maxBuy} shares at a time.`);
            const r = await postJson(`/api/stocks/${id}/buy`, { shares: n, maxTotal: Math.ceil(q.total * 1.02) });
            toast(r.message || "Bought.");
          } else {
            const q = quoteSell(c.reserve, c.pool, n);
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

  // ---- the company's small community: a board for shareholders ----
  async function communityDialog(c, id) {
    let v;
    try { v = await getJson(`/api/stocks/${id}/community`); } catch (e) { toast(e.message); return; }
    const badge = (role) => h("span", { class: `sx-role sx-role-${role}`, text: ROLE_NAMES[role] });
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
        h("div", { class: "sx-posthead" }, h("b", { text: p.name }), badge(p.role), p.pinned ? h("span", { class: "text-3 small", text: "📌 pinned" }) : null, h("span", { class: "text-3 small", text: new Date(p.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) })),
        h("p", { text: p.body }),
        (p.mine || v.canModerate) || (v.canModerate && p.announcement) ? h("div", { class: "sx-postact" },
          v.canModerate && p.announcement ? h("button", { type: "button", class: "sx-link", text: p.pinned ? "Unpin" : "Pin", onclick: () => act(`/api/stocks/${id}/posts/${p.id}/pin`, { on: !p.pinned }) }) : null,
          h("button", { type: "button", class: "sx-link", text: "Delete", onclick: () => act(`/api/stocks/${id}/posts/${p.id}/delete`, {}) })) : null))
        : [h("p", { class: "sx-empty", text: "No posts yet. Start the conversation." })]));
      const cos = v.members.filter((m) => m.role === "cofounder").length;
      people.replaceChildren(
        v.description ? h("p", { class: "sx-desc", text: v.description }) : null,
        v.isFounder ? h("button", { type: "button", class: "btn btn-secondary", text: "Edit description", onclick: editAbout }) : null,
        ...v.members.map((m) => h("div", { class: "sx-person" }, h("span", {}, h("b", { text: m.name }), " ", badge(m.role)), h("span", { class: "text-3 small", text: `${m.shares} ${m.shares === 1 ? "share" : "shares"}` }),
          v.isFounder && m.role !== "founder" ? h("button", { type: "button", class: "sx-chip sx-mini", text: m.role === "cofounder" ? "Remove Co-Founder" : "Make Co-Founder", disabled: m.role !== "cofounder" && cos >= v.maxCofounders ? "" : null,
            onclick: () => act(`/api/stocks/${id}/members`, { name: m.name, role: m.role === "cofounder" ? "shareholder" : "cofounder" }) }) : null)));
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
        h("p", { class: "text-3 small", style: "margin:0", text: "Only people who own shares can see this board. Be kind: the company's Founder and Co-Founders can remove posts." })),
      actions: [{ label: "Close" }],
    });
    const timer = setInterval(() => { if (!dlg.dialog.isConnected) clearInterval(timer); else refresh(); }, 20000);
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
    const info = h("p", { class: "sx-prev" });
    const upd = () => {
      const cents = Math.round(Number(seed.value) * 100) || 0;
      info.replaceChildren("Your starting money of ", h("b", { text: moneyExact(cents) }), ` goes into the company. You keep ${FOUNDER_SHARES} of ${TOTAL_SHARES} shares and the other ${TOTAL_SHARES - FOUNDER_SHARES} go on sale. Starting price: `, h("b", { text: px(cents / (TOTAL_SHARES - FOUNDER_SHARES)) }), ".");
    };
    seed.addEventListener("input", upd); upd();
    openDialog({
      title: "Start a company",
      body: h("div", { class: "form" },
        field("Name", name), field("Ticker (3 to 5 capital letters)", ticker), field("Type", kindSel), field("Description", desc),
        field(`Starting money (${money(r.seedMin)} to ${money(r.seedMax)})`, seed), info,
        h("p", { class: "text-3 small", style: "margin:0", text: `You can't sell for ${r.lockDays} days and must always keep 30% of your shares. ${r.maxCompanies == null ? "You have unlimited company slots." : `You're using ${r.companies} of ${r.maxCompanies} company ${r.maxCompanies === 1 ? "slot" : "slots"}.`} If the game server is offline, it starts when the server is back.` })),
      actions: [{ label: "Cancel" }, { label: "Start", kind: "primary", onClick: async () => {
        const res = await postJson("/api/stocks", { name: name.value.trim(), ticker: ticker.value.trim().toUpperCase(), kind: kindSel.value, description: desc.value.trim(), seed: Math.round(Number(seed.value) * 100) });
        toast(res.message || "Started."); await load();
        if (res.id) detail(res.id);
      } }],
    });
  }

  load();
  const timer = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) load(); }, 30000);
  stopPrevious = () => clearInterval(timer);
  return stopPrevious;
}
