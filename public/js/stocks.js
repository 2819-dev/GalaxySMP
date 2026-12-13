// Stocks tab inside the Marketplace: browse companies and shops, buy and sell shares, start your own.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { quoteBuy, quoteSell, FOUNDER_SHARES, TOTAL_SHARES } from "/js/stock-math.js";

const NS = "http://www.w3.org/2000/svg";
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
      ...[["all", "All"], ["company", "Companies"], ["shop", "Shops"], ["mine", "My shares"]].map(([k, l]) =>
        h("button", { type: "button", class: "sx-chip", "aria-pressed": String(kind === k), text: l, onclick: () => { kind = k; draw(); } })),
      (() => {
        const s = h("select", { class: "input sx-sort", "aria-label": "Sort companies" },
          ...[["cap", "Biggest"], ["up", "Top gainers"], ["down", "Top losers"], ["vol", "Most traded"], ["new", "Newest"]].map(([k, l]) => h("option", { value: k, text: l })));
        s.value = sort;
        s.addEventListener("change", () => { sort = s.value; draw(); });
        return s;
      })());
    parts.push(filters);

    let list = data.companies.filter((c) => (kind === "all" ? true : kind === "mine" ? c.held : c.kind === kind));
    const by = { cap: (a, b) => b.marketCap - a.marketCap, up: (a, b) => b.change24 - a.change24, down: (a, b) => a.change24 - b.change24, vol: (a, b) => b.volume24 - a.volume24, new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt) };
    list = [...list].sort(by[sort]);
    if (!list.length) parts.push(h("p", { class: "sx-empty", text: kind === "mine" ? "You don't own any shares yet." : "No companies yet. Be the first to start one." }));
    else parts.push(h("div", { class: "sx-list" }, list.map(row)));
    root.replaceChildren(...parts);
  }

  function row(c) {
    const t = tone(c.change24);
    return h("button", { type: "button", class: "sx-row", onclick: () => detail(c.id) },
      h("div", { class: "sx-id" },
        h("span", { class: "sx-tick", text: c.ticker }),
        h("div", {}, h("b", { class: "sx-name", text: c.name }),
          h("span", { class: "sx-sub", text: `${c.kind === "shop" ? "Shop" : "Company"} by ${c.owner}${c.held ? ` · you own ${c.held.shares}` : ""}` }))),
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
    const sideBtns = ["buy", "sell"].map((s) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(s === "buy"), text: s === "buy" ? "Buy" : "Sell", onclick: () => { side = s; update(); } }));
    const owned = d.mine?.shares || 0;
    const sellCap = c.mine ? d.founderSellable : owned;
    const k = () => Math.max(1, Math.floor(Number(qty.value) || 1));
    const update = () => {
      sideBtns.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0) === (side === "buy"))));
      preview.className = "sx-prev";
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
    update();

    const chartVals = (d.chart.length ? d.chart.map((p) => p.p) : [c.price]);
    const extra = [];
    if (c.mine) {
      extra.push(h("button", { type: "button", class: "btn btn-secondary", text: "Pay a dividend", onclick: () => dividendDialog(c, id) }));
    }
    if (data.me?.canStaff) extra.push(h("button", { type: "button", class: "btn btn-secondary sx-danger", text: "Delist (staff)", onclick: () => delist(c) }));

    openDialog({
      title: `${c.name} (${c.ticker})`,
      body: h("div", { class: "form sx-sheet" },
        h("div", { class: "sx-head" }, h("b", { class: "sx-big", text: px(c.price) }), h("span", { class: `sx-chg sx-${t}`, text: `${pct(c.change24)} today` })),
        line(chartVals, 320, 90, `sx-chart sx-${t}`),
        c.description ? h("p", { class: "sx-desc", text: c.description }) : null,
        h("div", { class: "mk-facts" },
          fact("Market value", money(c.marketCap)), fact("Traded today", money(c.volume24)),
          fact("Founder", c.owner), fact("Shares for sale", `${c.pool} of ${c.total}`), fact("Company cash", money(c.reserve)),
          d.mine ? fact("You own", `${d.mine.shares} (${money(d.mine.cost)} paid)`) : null),
        h("div", { class: "sx-sides" }, ...sideBtns),
        field("How many shares?", qty), preview,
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
          if (side === "buy") {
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
        h("p", { class: "text-3 small", style: "margin:0", text: `You can't sell for ${r.lockDays} days and must always keep 30% of your shares. You can run up to ${r.maxCompanies} companies. If the game server is offline, it starts when the server is back.` })),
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
