// #Marketplace: everything you can buy, sell and earn, organized like an app store.
//   Discover       shelves you swipe sideways: great deals, new in the Auction House, player shops, open jobs
//   Auction House  every listing, sort, price history, price alerts
//   Shops          players' shop chests, bought right here
//   Trades         offers to you, your offers, new offer
//   Jobs           post a job or do one for money
// One search box searches the Auction House and the shops. Tapping an item opens its page as a sheet.
// All text goes in with textContent, never as HTML.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { iconEl } from "/js/site.js";

const TABS = [["discover", "Discover"], ["auction", "Auction House"], ["shops", "Shops"], ["plots", "Plots"], ["trades", "Trades"], ["jobs", "Jobs"]];
const TILE_COLORS = ["#2457eb", "#8a4fd8", "#16a36b", "#d4532f", "#c48a12", "#1d8fb3", "#b8336a"];
const tileColor = (id) => TILE_COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE_COLORS.length];
const eachOf = (l) => l.price / Math.max(1, l.amount);
const dimName = (d) => ({ overworld: "Overworld", nether: "Nether", theend: "The End", the_end: "The End" })[String(d).toLowerCase()] || d || "Overworld";
const timeLeft = (exp) => {
  const s = Math.max(0, exp - Date.now() / 1000);
  const hrs = Math.floor(s / 3600);
  return hrs ? `${hrs}h ${Math.floor((s % 3600) / 60)}m left` : `${Math.floor(s / 60)}m left`;
};
const isDeal = (l) => l.market?.unit && eachOf(l) <= l.market.unit * 0.9;

let toast = () => {};

function tile(id, label, big) {
  const t = h("span", { class: `mk-icon${big ? " big" : ""}`, "aria-hidden": "true", text: String(label).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?" });
  t.style.background = `linear-gradient(145deg, ${tileColor(id)}, color-mix(in srgb, ${tileColor(id)} 55%, #0a0c1b))`;
  return t;
}
const pill = (text, onClick, disabled) => h("button", { class: "mk-pill", type: "button", text, disabled, onclick: (e) => { e.stopPropagation(); onClick(); } });

// ---------- the data (loaded once, refreshed every 30 seconds) ----------
const data = { ah: null, shops: null, jobs: null, trades: null, alerts: null, orders: null, ratings: null, plots: null };
async function loadAll() {
  const [ah, shops, jobs, trades, orders] = await Promise.all([
    getJson("/api/community/auction").catch(() => null), getJson("/api/shops").catch(() => null),
    getJson("/api/jobs").catch(() => null), getJson("/api/trades").catch(() => null), getJson("/api/market/orders").catch(() => null)]);
  const [ratings, plots] = await Promise.all([getJson("/api/market/ratings").catch(() => null), getJson("/api/market/plots").catch(() => null)]);
  Object.assign(data, { ah, shops, jobs, trades, orders, ratings, plots });
}

// ---------- Seller ratings (only buyers rate, once per purchase) and storefronts ----------
const ratingOf = (name) => data.ratings?.sellers?.[String(name || "").toLowerCase()] || null;
function ratingText(name) {
  const r = ratingOf(name);
  if (!r || r.up + r.down === 0) return "";
  return `👍 ${Math.round((r.up / (r.up + r.down)) * 100)}% (${r.up + r.down})`;
}
const withRating = (name) => { const t = ratingText(name); return t ? `${name} · ${t}` : name; };

function rateDialog(refresh) {
  const list = h("div", { class: "mk-list" });
  const draw = () => {
    const items = data.ratings?.toRate || [];
    list.replaceChildren(...(items.length ? items.map((p) => {
      const vote = async (good) => {
        try {
          const r = await postJson("/api/market/rate", { id: p.id, good });
          toast(r.message);
          data.ratings.toRate = data.ratings.toRate.filter((x) => x.id !== p.id);
          draw(); refresh();
        } catch (e) { toast(e.message); }
      };
      return h("div", { class: "mk-item" }, tile(p.label, p.label),
        h("div", { class: "mk-item-main" }, h("b", { text: `${p.amount}x ${p.label}` }),
          h("span", { text: `${p.seller || "A player"} · ${money(p.price)} · ${{ ah: "Auction House", shop: "Shop", order: "Buy order" }[p.kind] || ""}` })),
        h("div", { class: "mk-rate" },
          h("button", { class: "mk-pill", type: "button", "aria-label": "Good seller", text: "👍", onclick: () => vote(true) }),
          h("button", { class: "mk-pill", type: "button", "aria-label": "Bad experience", text: "👎", onclick: () => vote(false) })));
    }) : [h("p", { class: "text-3", style: "margin:12px", text: "All done. Thanks for helping other players find good sellers!" })]));
  };
  draw();
  openDialog({ title: "Rate your purchases",
    body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: "How was buying from each seller? Ratings show next to their name in the Marketplace." }), list),
    actions: [{ label: "Done" }] });
}

function storefront(name, refresh) {
  const ah = (data.ah?.listings || []).filter((l) => l.seller === name);
  const sh = (data.shops?.shops || []).filter((s) => s.owner === name);
  const r = ratingOf(name);
  const head = h("div", { class: "mk-sheet-top" }, tile(name, name, true),
    h("div", {}, h("b", { text: name }), h("span", { class: "text-3 small", text: r && r.up + r.down ? `👍 ${r.up}  ·  👎 ${r.down} from buyers` : "No ratings yet" })));
  const section = (title, rows) => (rows.length ? [h("h3", { class: "mk-sell-title", text: title }), h("div", { class: "mk-list" }, rows)] : []);
  const ahRows = ah.map((l) => row({ id: l.item, label: l.label, title: `${l.amount}x ${l.label}`, sub: timeLeft(l.expires), price: money(l.price), onOpen: () => ahSheet(l, refresh) }));
  const shRows = sh.map((s) => row({ id: s.item, label: s.name, title: s.name, sub: `${s.amount} for ${moneyExact(s.price)} · ${s.shop}`, price: money(s.price),
    off: s.stock < s.amount || s.mine, buyText: s.mine ? "Yours" : s.stock < s.amount ? "Sold out" : "Buy", onOpen: () => (s.stock < s.amount || s.mine ? null : shopSheet(s, refresh)) }));
  openDialog({ title: `${name}'s store`,
    body: h("div", { class: "form mk-sheet" }, head, ...section("Auction House", ahRows), ...section("Shop chests", shRows),
      !ahRows.length && !shRows.length ? h("p", { class: "text-3", style: "margin:0", text: "Nothing for sale right now." }) : null,
      h("a", { class: "ah-hist", href: `/player/${encodeURIComponent(name)}`, text: "View profile" })),
    actions: [{ label: "Close" }] });
}
const sellerLink = (name, refresh) => h("button", { class: "ah-hist", type: "button", text: `See ${name}'s store${ratingText(name) ? ` · ${ratingText(name)}` : ""}`, onclick: () => storefront(name, refresh) });

// ---------- Sell from the website: pick an item from your (live) inventory, then sell it to the Shop or list it ----------
async function sellSheet(refresh) {
  const body = h("div", { class: "form mk-sell" });
  const status = h("p", { class: "text-3 small", style: "margin:0", text: "Loading your inventory from the server…" });
  const grid = h("div", { class: "tr-inv" });
  const choice = h("div", { class: "mk-sell-choice", hidden: true });
  body.append(h("p", { class: "text-2", style: "margin:0", text: "Sell straight from your inventory. You need to be online in Minecraft: the item comes out of your inventory." }), status, grid, choice);
  const dlg = openDialog({ title: "Sell an item", body, actions: [{ label: "Close" }] });
  let inv;
  try { inv = await getJson("/api/market/inventory"); } catch (e) { status.textContent = e.message; return; }
  status.textContent = inv.items.length ? "Tap the item you want to sell." : "Your inventory is empty.";
  const pick = (it, btn) => {
    grid.querySelectorAll(".tr-slot").forEach((x) => x.setAttribute("aria-pressed", String(x === btn)));
    const market = (data.ah?.listings || []).find((l) => l.item === it.id && l.market?.unit)?.market;
    const price = h("input", { class: "input", id: "mk-sell-price", inputmode: "decimal", maxlength: 14, placeholder: "e.g. 500, 2.5k or 1m",
      value: market ? String(Math.round(market.unit * it.amount) / 100) : "" });
    const busy = (b) => { choice.querySelectorAll("button").forEach((x) => { x.disabled = b; }); };
    const go = async (payload) => {
      busy(true);
      try { const r = await postJson("/api/market/sell", { slot: it.slot, expectId: it.id, expectAmount: it.amount, ...payload }); toast(r.message || "Done."); dlg?.close?.(); refresh(); }
      catch (e) { toast(e.message); busy(false); }
    };
    choice.replaceChildren(
      h("h3", { class: "mk-sell-title", text: `${it.amount}x ${it.label}` }),
      it.shopEach ? h("div", { class: "mk-sell-opt" },
        h("div", {}, h("b", { text: "Sell to the Shop now" }), h("span", { text: `${money(it.shopEach)} each · paid instantly` })),
        h("button", { class: "btn btn-primary btn-sm", type: "button", text: `Sell for ${money(it.shopEach * it.amount)}`, onclick: () => go({ mode: "shop" }) }))
        : h("p", { class: "text-3 small", style: "margin:0", text: "The server Shop doesn't buy this item, but you can list it on the Auction House." }),
      h("div", { class: "mk-sell-opt col" },
        h("div", {}, h("b", { text: "List on the Auction House" }), h("span", { text: market ? `Usually sells for ${money(market.unit)} each. 5% fee when it sells.` : "Listed for 48 hours. 5% fee when it sells." })),
        h("div", { class: "mk-sell-row" }, price, h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "List it",
          onclick: () => { const c = toCents(price.value); if (!(c >= 100)) return toast("Enter a price of at least $1, like 500 or 2.5k."); go({ mode: "ah", price: c }); } }))));
    choice.hidden = false;
    choice.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };
  grid.replaceChildren(...inv.items.map((it) => {
    const b = h("button", { type: "button", class: "tr-slot", "aria-pressed": "false" },
      h("span", { class: "tr-slot-n", text: `${it.amount}x` }), h("b", { text: it.label }),
      h("span", { class: "text-3 small", text: it.enchants.length ? it.enchants.join(", ") : it.shopEach ? `Shop pays ${money(it.shopEach)} each` : "Auction House only" }));
    b.addEventListener("click", () => pick(it, b));
    return b;
  }));
}

// ---------- Buy orders ----------
function orderDialog(refresh, prefill = null) {
  const known = new Map();
  for (const l of data.ah?.listings || []) known.set(l.item, l.label);
  for (const s of data.shops?.shops || []) known.set(s.item, s.name);
  if (prefill) known.set(prefill.item, prefill.label);
  const options = h("datalist", { id: "mk-order-items" }, [...known].map(([, label]) => h("option", { value: label })));
  const item = h("input", { class: "input", id: "mk-order-item", list: "mk-order-items", maxlength: 80, placeholder: "e.g. Diamond", value: prefill?.label || "" });
  const want = h("input", { class: "input", id: "mk-order-want", type: "number", min: 1, max: 10000, value: 64, inputmode: "numeric" });
  const each = h("input", { class: "input", id: "mk-order-each", inputmode: "decimal", maxlength: 14, placeholder: "e.g. 90 or 2.5k" });
  const total = h("p", { class: "text-2 small", style: "margin:0" });
  const update = () => { const c = toCents(each.value), n = Math.floor(Number(want.value)); total.textContent = c > 0 && n > 0 ? `${money(c * n)} is held from your balance until the order is filled or cancelled.` : ""; };
  want.addEventListener("input", update); each.addEventListener("input", update);
  openDialog({
    title: "Post a buy order",
    body: h("div", { class: "form" },
      h("p", { class: "text-2", style: "margin:0", text: "Say what you want and what you'll pay for each one. Players sell to your order in game or here, and the items go into your inventory." }),
      options, field("Item", item), field("How many?", want), field("Price for each one", each), total),
    actions: [{ label: "Cancel" }, { label: "Post order", kind: "primary", onClick: async () => {
      const name = item.value.trim().toLowerCase();
      if (!name) throw new Error("Choose an item.");
      const hit = [...known].find(([id, label]) => label.toLowerCase() === name || id === name || id === `minecraft:${name.replace(/ /g, "_")}`);
      const id = hit ? hit[0] : `minecraft:${name.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
      const c = toCents(each.value);
      if (!(c > 0)) throw new Error("Enter a price for each one, like 90 or 2.5k.");
      const r = await postJson("/api/market/orders", { action: "create", item: id, label: hit ? hit[1] : item.value.trim(), want: Math.floor(Number(want.value)), each: c });
      toast(r.message || "Buy order posted."); refresh();
    } }],
  });
}
function orderRow(o, refresh) {
  const left = o.want - o.filled;
  const act = async (action) => {
    try { const r = await postJson("/api/market/orders", { action, id: o.id }); toast(r.message || "Done."); refresh(); } catch (e) { toast(e.message); }
  };
  const open = () => (o.mine
    ? openDialog({ title: "Cancel this buy order?", body: h("p", { class: "text-2", style: "margin:0", text: `You get back ${money(left * o.each)} for the ${left.toLocaleString()} not filled yet.` }),
      actions: [{ label: "Keep it" }, { label: "Cancel order", kind: "primary", onClick: () => act("cancel") }] })
    : openDialog({ title: `Sell ${o.label} to ${o.buyer}?`, body: h("p", { class: "text-2", style: "margin:0",
      text: `They want ${left.toLocaleString()} more at ${money(o.each)} each. Plain ${o.label} from your inventory is sold to them (up to ${left.toLocaleString()}), and you're paid right away. You need to be online in Minecraft.` }),
      actions: [{ label: "Cancel" }, { label: "Sell mine", kind: "primary", onClick: () => act("fill") }] }));
  return row({ id: o.item, label: o.label, title: o.label, sub: `${o.mine ? "Your order" : o.buyer} · wants ${left.toLocaleString()} more`,
    meta: h("span", { class: "mk-stock", text: `${o.filled.toLocaleString()} of ${o.want.toLocaleString()} filled` }),
    price: `${money(o.each)} each`, buyText: o.mine ? "Cancel" : "Sell", onOpen: open });
}

// ---------- item pages (sheets) ----------
function ahSheet(l, refresh) {
  const each = eachOf(l);
  const facts = h("div", { class: "mk-facts" },
    fact("Price", money(l.price)), fact("Each", money(each)), fact("Seller", l.seller), fact("Time left", timeLeft(l.expires).replace(" left", "")));
  const market = h("p", { class: "text-2 small", style: "margin:0" });
  if (l.market?.unit) {
    const r = each / l.market.unit;
    market.append(h("span", { class: `ah-deal ${r <= 0.9 ? "good" : r >= 1.15 ? "high" : "fair"}`, text: r <= 0.9 ? "Good price" : r >= 1.15 ? "Above average" : "Fair price" }),
      ` Usually ${money(l.market.unit)} each (last 30 days).`);
  } else market.textContent = "No recent sales of this item to compare with.";
  openDialog({
    title: `${l.amount}x ${l.label}`,
    body: h("div", { class: "form mk-sheet" },
      h("div", { class: "mk-sheet-top" }, tile(l.item, l.label, true), h("div", {}, h("b", { text: l.label }), h("span", { class: "text-3 small", text: "Auction House" }))),
      facts, l.enchants?.length ? h("p", { class: "text-2 small", style: "margin:0", text: `Enchantments: ${l.enchants.join(", ")}` }) : null, market,
      h("div", { class: "mk-links" },
        h("button", { class: "ah-hist", type: "button", text: "Price history", onclick: () => historyDialog(l) }),
        h("button", { class: "ah-hist", type: "button", text: "Alert me when cheaper", onclick: () => alertsDialog(l) })),
      sellerLink(l.seller, refresh),
      h("p", { class: "note small", style: "margin:0", text: "Paid with your in-game money. It goes straight into your inventory, so you must be online in Minecraft." })),
    actions: [{ label: "Close" }, {
      label: `Buy for ${money(l.price)}`, kind: "primary",
      onClick: async () => { const r = await postJson(`/api/community/auction/${l.id}/buy`, {}); toast(r.message || "Bought."); refresh(); },
    }],
  });
}
const fact = (k, v) => h("div", {}, h("span", { text: k }), h("b", { text: v }));

function shopSheet(s, refresh) {
  const me = data.shops?.me;
  if (!me?.linked) { toast("Link your Minecraft account first (Account > Link)."); return; }
  const max = Math.min(1000, Math.floor(s.stock / s.amount));
  const times = h("input", { class: "input", id: "mk-times", type: "number", min: 1, max, value: 1, inputmode: "numeric" });
  const total = h("p", { class: "sh-total" });
  const update = () => {
    const n = Math.max(1, Math.min(max, Math.floor(Number(times.value) || 1)));
    total.replaceChildren("You get ", h("b", { text: `${(n * s.amount).toLocaleString()}x ${s.name}` }), " for ", h("b", { text: moneyExact(n * s.price) }),
      me.balance != null && n * s.price > me.balance ? h("span", { class: "sh-warn", text: ` You have ${money(me.balance)}.` }) : "");
  };
  times.addEventListener("input", update);
  update();
  openDialog({
    title: s.name,
    body: h("div", { class: "form mk-sheet" },
      h("div", { class: "mk-sheet-top" }, tile(s.item, s.name, true), h("div", {}, h("b", { text: s.name }), h("span", { class: "text-3 small", text: `${s.shop} by ${s.owner}` }))),
      h("div", { class: "mk-facts" }, fact("Price", moneyExact(s.price)), fact("You get", `${s.amount}`), fact("In stock", s.stock.toLocaleString()),
        fact("Where", `${dimName(s.where.dim)} ${s.where.x}, ${s.where.z}`)),
      sellerLink(s.owner, refresh),
      field(`How many times? (up to ${max})`, times), total,
      h("p", { class: "text-3 small", style: "margin:0", text: "Paid from your in-game balance. The items go into your inventory (if you're offline, the next time you join)." })),
    actions: [{ label: "Close" }, {
      label: "Buy", kind: "primary",
      onClick: async () => {
        const n = Math.max(1, Math.min(max, Math.floor(Number(times.value) || 1)));
        const r = await postJson(`/api/shops/${s.id}/buy`, { times: n, price: s.price, amount: s.amount });
        toast(r.message || "Bought."); refresh();
      },
    }],
  });
}

async function historyDialog(l) {
  let d;
  try { d = await getJson(`/api/community/auction/history?item=${encodeURIComponent(l.item)}`); } catch (e) { toast(e.message); return; }
  const { lineChart } = await import("/js/charts.js");
  const body = h("div", { class: "ah-history" });
  if (!d.summary) body.append(h("p", { class: "text-2", style: "margin:0", text: "This item hasn't sold in the last 30 days, so there's no price history yet." }));
  else {
    body.append(h("div", { class: "ah-hist-stats" },
      h("div", {}, h("span", { text: "Average" }), h("b", { text: money(d.summary.avg) })),
      h("div", {}, h("span", { text: "Lowest" }), h("b", { text: money(d.summary.low) })),
      h("div", {}, h("span", { text: "Highest" }), h("b", { text: money(d.summary.high) })),
      h("div", {}, h("span", { text: "Sales" }), h("b", { text: String(d.summary.sales) }))));
    if (d.days.length > 1) body.append(lineChart({ title: "Average price each, last 30 days", points: d.days.map((x) => ({ label: x.day.slice(5), value: x.unit / 100, tip: [x.day, `${money(x.unit)} each · ${x.sales} sale${x.sales === 1 ? "" : "s"}`] })), format: (v) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}` }));
    body.append(h("p", { class: "text-3 small", style: "margin:8px 0 0", text: `This listing: ${money(eachOf(l))} each.` }));
  }
  openDialog({ title: `${l.label}: price history`, body, actions: [{ label: "Close" }] });
}

// Price alerts: a notification (website + in game) when an item is listed at or below your price (each).
const toCents = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "").replace(/k$/i, "e3").replace(/m$/i, "e6")) * 100);
async function alertsDialog(prefill = null) {
  let d;
  try { d = await getJson("/api/community/auction/alerts"); } catch (e) { toast(e.message); return; }
  if (!d.linked) {
    openDialog({ title: "Price alerts", body: h("p", { class: "text-2", style: "margin:0", text: "Join the server once first, so we know which Minecraft player you are." }), actions: [{ label: "Close" }] });
    return;
  }
  const list = h("div", { class: "ah-alerts" });
  const drawList = (alerts) => {
    data.alerts = alerts;
    list.replaceChildren(...(alerts.length ? alerts.map((a) => h("div", { class: "ah-alert" },
      h("div", {}, h("b", { text: a.label }), h("span", { class: "text-3 small", text: ` · ${money(a.maxEach)} each or less` })),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: async () => {
        try { drawList((await postJson("/api/community/auction/alerts", { remove: a.id })).alerts); } catch (e) { toast(e.message); }
      } })))
      : [h("p", { class: "text-3 small", style: "margin:0", text: "No price alerts yet." })]));
  };
  drawList(d.alerts);
  const known = new Map(d.items.map((x) => [x.item, x.label]));
  for (const l of data.ah?.listings || []) if (!known.has(l.item)) known.set(l.item, l.label);
  if (prefill) known.set(prefill.item, prefill.label);
  const options = h("datalist", { id: "ah-alert-items" }, [...known].map(([, label]) => h("option", { value: label })));
  const item = h("input", { class: "input", id: "ah-alert-item", list: "ah-alert-items", maxlength: 80, placeholder: "e.g. Diamond Sword", value: prefill?.label || "" });
  const price = h("input", { class: "input", id: "ah-alert-price", inputmode: "decimal", maxlength: 14, placeholder: "e.g. 500 or 2.5k",
    value: prefill ? String(Math.floor(eachOf(prefill)) / 100) : "" });
  openDialog({
    title: "Price alerts",
    body: h("div", { class: "form" },
      h("p", { class: "text-2", style: "margin:0", text: "Pick an item and the most you'd pay for each one. When someone lists it at or below that price, you get a notification here and in game." }),
      list, options,
      field("Item", item), field("Most you'd pay (each)", price, `Up to ${d.max} alerts. Setting an item again changes its price.`)),
    actions: [{ label: "Close" }, {
      label: "Add alert", kind: "primary",
      onClick: async () => {
        const name = item.value.trim().toLowerCase();
        const hit = [...known].find(([id, label]) => label.toLowerCase() === name || id === name || id === `minecraft:${name.replace(/ /g, "_")}`);
        const id = hit ? hit[0] : `minecraft:${name.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
        const cents = toCents(price.value);
        if (!name) throw new Error("Choose an item.");
        if (!(cents > 0)) throw new Error("Enter the most you'd pay for each one, like 500 or 2.5k.");
        const r = await postJson("/api/community/auction/alerts", { item: id, label: hit ? hit[1] : item.value.trim(), maxEach: cents });
        drawList(r.alerts);
        toast(r.forSale ? `Alert saved. ${r.forSale} already for sale at that price.` : "Alert saved. We'll let you know.");
        item.value = ""; price.value = "";
        return false;
      },
    }],
  });
}

// ---------- building blocks ----------
// A shelf: title, "See all", and cards you swipe sideways.
function shelf(title, sub, cards, seeAll) {
  if (!cards.length) return null;
  return h("section", { class: "mk-shelf" },
    h("div", { class: "mk-shelf-head" }, h("div", {}, h("h2", { text: title }), sub ? h("p", { text: sub }) : null),
      seeAll ? h("button", { class: "mk-see", type: "button", text: "See all", onclick: seeAll }) : null),
    h("div", { class: "mk-row", role: "list" }, cards));
}
function card({ id, label, title, sub, price, badge, onOpen, onBuy, buyText = "Buy", off }) {
  return h("article", { class: `mk-card${off ? " off" : ""}`, role: "listitem", tabindex: 0, onclick: onOpen,
    onkeydown: (e) => { if (e.key === "Enter") onOpen(); } },
    h("div", { class: "mk-card-top" }, tile(id, label, true), badge ? h("span", { class: `mk-badge ${badge[0]}`, text: badge[1] }) : null),
    h("b", { class: "mk-card-title", text: title }), h("span", { class: "mk-card-sub", text: sub }),
    h("div", { class: "mk-card-foot" }, h("span", { class: "mk-price", text: price }), onBuy ? pill(buyText, onBuy, off) : null));
}
// A row in a list (like an App Store search result).
function row({ id, label, title, sub, meta, price, onOpen, buyText = "Buy", off }) {
  return h("article", { class: `mk-item${off ? " off" : ""}`, tabindex: 0, onclick: onOpen, onkeydown: (e) => { if (e.key === "Enter") onOpen(); } },
    tile(id, label), h("div", { class: "mk-item-main" }, h("b", { text: title }), h("span", { text: sub }), meta || null),
    h("div", { class: "mk-item-end" }, h("span", { class: "mk-price", text: price }), pill(buyText, onOpen, off)));
}

// ---------- the Marketplace ----------
export function renderMarketplace(root, helpers) {
  toast = helpers.toast;
  const st = { tab: TABS.some(([k]) => k === helpers.sub) ? helpers.sub : "discover", q: "", ahSort: "new", shopSort: "name", ahView: "listings", plotView: "listings" };
  const balance = h("span", { class: "mk-balance" });
  const search = h("input", { class: "input mk-search", type: "search", placeholder: "Search items, shops and players", "aria-label": "Search the Marketplace", maxlength: 60 });
  const seg = h("div", { class: "mk-seg", role: "tablist", "aria-label": "Marketplace" });
  const body = h("div", { class: "mk-body" });
  const wrap = h("div", { class: "mk" },
    h("header", { class: "mk-head" }, h("div", {}, h("p", { class: "mk-eyebrow", text: "GalaxySMP" }), h("h1", { text: "Marketplace" })), balance),
    h("div", { class: "mk-searchbar" }, iconEl("search"), search), seg, body);
  root.append(wrap);

  let jobsTimer = null, tradesRefresh = null, drawn = null;
  const go = (tab) => {
    st.tab = tab;
    try { history.replaceState(history.state, "", `#marketplace${tab === "discover" ? "" : `/${tab}`}`); } catch { /* ignore */ }
    draw(true);
    root.scrollTop = 0;
  };
  for (const [k, label] of TABS) seg.append(h("button", { type: "button", role: "tab", "data-k": k, text: label, onclick: () => go(k) }));

  const refresh = async () => { await loadAll(); draw(false); };

  function draw(force) {
    seg.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.k === st.tab));
      if (b.dataset.k === st.tab && seg.scrollWidth > seg.clientWidth) seg.scrollTo({ left: b.offsetLeft - (seg.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
    });
    const bal = data.shops?.me?.balance;
    balance.textContent = bal != null ? money(bal) : "";
    balance.hidden = bal == null;
    balance.title = "Your in-game balance";
    search.closest(".mk-searchbar").hidden = st.tab === "trades" || st.tab === "jobs";
    // Trades and Jobs keep their own state, so they're only built when you open the tab.
    if (!force && (st.tab === "trades" || st.tab === "jobs") && drawn === st.tab) return;
    if (jobsTimer) { clearInterval(jobsTimer); jobsTimer = null; }
    tradesRefresh = null;
    drawn = st.tab;
    body.replaceChildren();
    if (st.tab === "trades") {
      import("/js/trades.js").then((m) => { tradesRefresh = m.mountTrades(body, { toast, start: helpers.tradeTab }); });
    } else if (st.tab === "jobs") {
      import("/js/community-jobs.js").then((m) => m.renderJobs(body, { toast, setTimer: (t) => { jobsTimer = t; } }));
    } else if (st.q && st.tab === "discover") body.append(results());
    else body.append(({ discover, auction: auctionTab, shops: shopsTab, plots: plotsTab })[st.tab]());
  }

  // Search results across the Auction House and the shops
  function results() {
    const q = st.q.toLowerCase();
    const ah = (data.ah?.listings || []).filter((l) => `${l.label} ${l.item} ${l.seller}`.toLowerCase().includes(q));
    const sh = (data.shops?.shops || []).filter((s) => `${s.name} ${s.item} ${s.owner} ${s.shop}`.toLowerCase().includes(q));
    const box = h("div", { class: "mk-results" });
    if (!ah.length && !sh.length) box.append(h("div", { class: "panel empty", text: "Nothing matches that. Try another name, or set a price alert in the Auction House." }));
    if (ah.length) box.append(h("h2", { class: "mk-h2", text: "Auction House" }), h("div", { class: "mk-list" }, ah.map(ahRow)));
    if (sh.length) box.append(h("h2", { class: "mk-h2", text: "Shops" }), h("div", { class: "mk-list" }, sh.map(shopRow)));
    return box;
  }
  const ahRow = (l) => row({ id: l.item, label: l.label, title: `${l.amount}x ${l.label}`, sub: `${withRating(l.seller)} · ${timeLeft(l.expires)}`,
    meta: isDeal(l) ? h("span", { class: "ah-deal good", text: "Good price" }) : l.enchants?.length ? h("span", { class: "mk-ench", text: l.enchants.join(", ") }) : null,
    price: money(l.price), onOpen: () => ahSheet(l, refresh) });
  const shopRow = (s) => {
    const out = s.stock < s.amount;
    return row({ id: s.item, label: s.name, title: s.name, sub: `${s.amount} for ${moneyExact(s.price)} · ${s.shop} by ${withRating(s.owner)}`,
      meta: h("span", { class: `mk-stock${out ? " none" : ""}`, text: out ? "Out of stock" : `${s.stock.toLocaleString()} in stock` }),
      price: money(s.price), buyText: s.mine ? "Yours" : out ? "Sold out" : "Buy", off: out || s.mine, onOpen: () => (out || s.mine ? null : shopSheet(s, refresh)) });
  };

  function discover() {
    const box = h("div", { class: "mk-discover" });
    if (!data.ah && !data.shops) { box.append(h("div", { class: "panel empty", text: "Loading the Marketplace…" })); return box; }
    // For you: things waiting on you
    const waiting = (data.trades?.trades || []).filter((t) => t.incoming && t.status === "pending").length;
    const myJobs = (data.jobs?.jobs || []).filter((j) => j.posterId === data.jobs.userId && j.status === "submitted").length;
    const chips = [
      waiting ? h("button", { class: "mk-chip hot", type: "button", onclick: () => go("trades") }, iconEl("handshake"), `${waiting} trade offer${waiting === 1 ? "" : "s"} for you`) : null,
      data.ratings?.toRate?.length ? h("button", { class: "mk-chip hot", type: "button", onclick: () => rateDialog(refresh) }, iconEl("star"),
        `Rate ${data.ratings.toRate.length} purchase${data.ratings.toRate.length === 1 ? "" : "s"}`) : null,
      myJobs ? h("button", { class: "mk-chip hot", type: "button", onclick: () => go("jobs") }, iconEl("briefcase"), `${myJobs} job${myJobs === 1 ? "" : "s"} to check`) : null,
      h("button", { class: "mk-chip", type: "button", onclick: () => sellSheet(refresh) }, iconEl("plus"), "Sell an item"),
      h("button", { class: "mk-chip", type: "button", onclick: () => alertsDialog() }, iconEl("bell"), "Price alerts"),
      h("button", { class: "mk-chip", type: "button", onclick: () => { helpers.tradeTab = "new"; go("trades"); } }, iconEl("handshake"), "Offer a trade"),
    ].filter(Boolean);
    box.append(h("div", { class: "mk-chips" }, chips));

    const listings = data.ah?.listings || [];
    const deals = listings.filter(isDeal).sort((a, b) => eachOf(a) / a.market.unit - eachOf(b) / b.market.unit).slice(0, 12);
    const ahCard = (l) => card({ id: l.item, label: l.label, title: `${l.amount}x ${l.label}`, sub: withRating(l.seller), price: money(l.price),
      badge: isDeal(l) ? ["good", `${Math.round((1 - eachOf(l) / l.market.unit) * 100)}% off`] : null, onOpen: () => ahSheet(l, refresh), onBuy: () => ahSheet(l, refresh) });
    const shopItems = (data.shops?.shops || []).filter((s) => s.stock >= s.amount && !s.mine).slice(0, 12);
    const openJobs = (data.jobs?.jobs || []).filter((j) => j.status === "open" && j.posterId !== data.jobs.userId).slice(0, 10);

    box.append(
      ...[shelf("Great deals", "Listed below what it usually sells for.", deals.map(ahCard), () => { st.ahSort = "deals"; go("auction"); }),
        shelf("New in the Auction House", `${listings.length} item${listings.length === 1 ? "" : "s"} for sale`, listings.slice(0, 12).map(ahCard), () => go("auction")),
        shelf("From player shops", "Buy from shop chests without walking to the Shop District.", shopItems.map((s) => card({ id: s.item, label: s.name, title: s.name,
          sub: `${s.amount} · ${s.owner}`, price: moneyExact(s.price), onOpen: () => shopSheet(s, refresh), onBuy: () => shopSheet(s, refresh) })), () => go("shops")),
        shelf("Players are buying", "Sell to a buy order and get paid right away.", (data.orders?.orders || []).filter((o) => !o.mine).slice(0, 12).map((o) => card({
          id: o.item, label: o.label, title: o.label, sub: `${o.buyer} wants ${(o.want - o.filled).toLocaleString()}`, price: `${money(o.each)} each`,
          onOpen: () => { st.ahView = "orders"; go("auction"); }, onBuy: () => orderRow(o, refresh).click(), buyText: "Sell" })), () => { st.ahView = "orders"; go("auction"); }),
        shelf("Jobs you can take", "Help another player and get paid.", openJobs.map((j) => card({ id: `job${j.id}`, label: j.title, title: j.title,
          sub: `Posted by ${j.poster}`, price: moneyExact(j.reward), onOpen: () => go("jobs"), onBuy: () => go("jobs"), buyText: "View" })), () => go("jobs"))].filter(Boolean),
      h("section", { class: "mk-hero", onclick: () => { helpers.tradeTab = "new"; go("trades"); } },
        h("div", {}, h("p", { class: "mk-eyebrow", text: "Trades" }), h("h2", { text: "Sell straight to a friend" }),
          h("p", { text: "Pick an item from your inventory, name your price, and they accept on the website or in game." })),
        h("span", { class: "mk-pill light", text: "New offer" })));
    if (!listings.length && !shopItems.length && !openJobs.length) {
      box.append(h("div", { class: "panel empty", text: "Nothing for sale yet. Sell something in game with /ah sell <price>, or open a shop chest in the Shop District." }));
    }
    return box;
  }

  function auctionTab() {
    const box = h("div", { class: "mk-tab" });
    const sorts = [["new", "Newest"], ["cheap", "Cheapest"], ["deals", "Best deals"]];
    const sortSeg = h("div", { class: "seg mk-subseg", role: "group", "aria-label": "Sort" },
      sorts.map(([k, label]) => h("button", { type: "button", "aria-pressed": String(st.ahSort === k), text: label, onclick: () => { st.ahSort = k; draw(true); } })));
    const alerts = h("button", { class: "btn btn-secondary btn-sm", type: "button", onclick: () => alertsDialog() }, iconEl("bell"), "Price alerts");
    const sell = h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => sellSheet(refresh) }, iconEl("plus"), "Sell");
    const nOrders = (data.orders?.orders || []).length;
    const view = h("div", { class: "seg mk-subseg", role: "group", "aria-label": "Auction House" },
      [["listings", "For sale"], ["orders", `Buy orders${nOrders ? ` (${nOrders})` : ""}`]].map(([k, label]) =>
        h("button", { type: "button", "aria-pressed": String(st.ahView === k), text: label, onclick: () => { st.ahView = k; draw(true); } })));
    box.append(h("div", { class: "mk-toolbar" }, view, h("div", { class: "mk-actions" }, alerts, sell)));
    const q = st.q.toLowerCase();
    if (st.ahView === "orders") {
      const orders = (data.orders?.orders || []).filter((o) => !q || `${o.label} ${o.item} ${o.buyer}`.toLowerCase().includes(q));
      box.append(h("div", { class: "mk-toolbar" }, h("p", { class: "text-3 small mk-lead", text: "Players who want to buy. Sell yours to an order and you're paid right away." }),
        h("button", { class: "btn btn-secondary btn-sm", type: "button", onclick: () => orderDialog(refresh) }, iconEl("plus"), "Post a buy order")),
        orders.length ? h("div", { class: "mk-list" }, orders.map((o) => orderRow(o, refresh)))
          : h("div", { class: "panel empty", text: q ? "No buy orders match that." : "No buy orders yet. Post one and players can sell to you." }));
      return box;
    }
    let list = (data.ah?.listings || []).filter((l) => !q || `${l.label} ${l.item} ${l.seller}`.toLowerCase().includes(q));
    if (st.ahSort === "cheap") list = [...list].sort((a, b) => a.price - b.price);
    if (st.ahSort === "deals") list = [...list].sort((a, b) => (a.market?.unit ? eachOf(a) / a.market.unit : 9) - (b.market?.unit ? eachOf(b) / b.market.unit : 9));
    box.append(h("div", { class: "mk-toolbar" }, sortSeg),
      h("p", { class: "text-3 small mk-lead", text: data.ah?.updated ? `${list.length} item${list.length === 1 ? "" : "s"} · sell yours in game with /ah sell <price>` : "Waiting for the Minecraft server to send its listings." }),
      list.length ? h("div", { class: "mk-list" }, list.map(ahRow)) : h("div", { class: "panel empty", text: q ? "Nothing matches that." : "Nothing is for sale right now." }));
    return box;
  }

  // ---------- Plots for sale or rent ----------
  function plotSheet(pl) {
    const rent = pl.type === "rent";
    const days = h("input", { class: "input", id: "mk-plot-days", type: "number", min: 1, max: pl.maxDays, value: Math.min(7, pl.maxDays), inputmode: "numeric" });
    const total = h("p", { class: "sh-total" });
    const upd = () => { const n = Math.max(1, Math.min(pl.maxDays, Math.floor(Number(days.value) || 1))); total.textContent = `${n} day${n === 1 ? "" : "s"}: ${moneyExact(n * pl.price)}`; };
    days.addEventListener("input", upd); upd();
    const busy = pl.rentedUntil && pl.rentedUntil * 1000 > Date.now();
    openDialog({
      title: pl.label,
      body: h("div", { class: "form mk-sheet" },
        h("div", { class: "mk-sheet-top" }, tile(`plot${pl.id}`, pl.label, true), h("div", {}, h("b", { text: pl.label }),
          h("span", { class: "text-3 small", text: `${pl.shop ? "Shop plot" : pl.apt ? "Apartment" : "Plot"} by ${pl.owner}${pl.agent ? ` · listed by agent ${pl.agent}` : ""}` }))),
        h("div", { class: "mk-facts" }, fact(rent ? "Per day" : "Price", money(pl.price)), fact("Size", `${pl.w} x ${pl.l}`), fact("Height", `${pl.h}`),
          pl.apt ? fact("Floor", `y=${pl.floor}`) : null,
          fact("Where", `${pl.dim} ${pl.x}, ${pl.z}`)),
        rent ? (busy ? h("p", { class: "note small", style: "margin:0", text: `Someone is renting it until ${new Date(pl.rentedUntil * 1000).toLocaleString()}.` })
          : h("div", {}, field(`How many days? (up to ${pl.maxDays})`, days), total)) : null,
        h("p", { class: "text-3 small", style: "margin:0", text: rent
          ? "You can build there as a Builder until your days run out. Then it goes back to the owner, builds and all. You need to be online in Minecraft."
          : pl.apt ? "It becomes yours: you get the Plot Manager and the owner's members are removed. You need to be online in Minecraft, and you can own one apartment."
            : "It becomes yours: you get the Plot Manager and the owner's members are removed. You need to be online in Minecraft, with room for another plot." }),
        h("button", { class: "ah-hist", type: "button", text: "Visit in game", onclick: () => import("/js/map-plot.js").then((m) => m.visit("plot", pl.id)) })),
      actions: [{ label: "Close" }, ...(pl.mine || busy ? [] : [{
        label: rent ? "Rent it" : `Buy for ${money(pl.price)}`, kind: "primary",
        onClick: async () => {
          const r = await postJson("/api/market/plots", { op: rent ? "rent" : "buy", id: pl.id, days: Number(days.value) || 1, price: pl.price });
          toast(r.message || "Done."); refresh();
        },
      }])],
    });
  }
  function plotsTab() {
    const box = h("div", { class: "mk-tab" });
    const q = st.q.toLowerCase();
    const waiting = (realty?.deals || []).filter((d) => d.status === "offered" && d.youAre === "agent").length;
    const view = h("div", { class: "seg mk-subseg", role: "group", "aria-label": "Plots" },
      [["listings", "For sale or rent"], ["agents", `Real estate agents${waiting ? ` (${waiting})` : ""}`]].map(([k, label]) =>
        h("button", { type: "button", "aria-pressed": String(st.plotView === k), text: label, onclick: () => { st.plotView = k; draw(true); } })));
    box.append(h("div", { class: "mk-toolbar" }, view));
    if (st.plotView === "agents") { box.append(agentsPanel()); return box; }
    const list = (data.plots?.plots || []).filter((p) => !q || `${p.label} ${p.owner} ${p.agent || ""}`.toLowerCase().includes(q));
    box.append(h("p", { class: "text-3 small mk-lead", text: "Plots players are selling or renting out. List your own from the Plot Manager in game (Sell or rent), or hire a real estate agent to do it for you." }),
      list.length ? h("div", { class: "mk-list" }, list.map((p) => {
        const busy = p.rentedUntil && p.rentedUntil * 1000 > Date.now();
        return row({ id: `plot${p.id}`, label: p.label, title: p.label,
          sub: `${p.shop ? "Shop plot" : p.apt ? `Apartment · floor y=${p.floor}` : "Plot"} · ${p.w} x ${p.l} · ${withRating(p.owner)}${p.agent ? ` · Agent: ${p.agent}` : ""}`,
          meta: h("span", { class: `mk-stock${busy ? " none" : ""}`, text: p.type === "rent" ? (busy ? "Rented right now" : `For rent · up to ${p.maxDays} days`) : "For sale" }),
          price: p.type === "rent" ? `${money(p.price)}/day` : money(p.price), buyText: p.mine ? "Yours" : p.type === "rent" ? "Rent" : "Buy",
          off: p.mine || busy, onOpen: () => plotSheet(p) });
      })) : h("div", { class: "panel empty", text: q ? "No plots match that." : "No plots are for sale or rent right now." }));
    return box;
  }

  // ---------- Real estate agents: hire one to sell or rent out your plot, or become one ----------
  let realty = null, realtyLoading = false;
  const loadRealty = async () => { realtyLoading = true; try { realty = await getJson("/api/realty"); } catch (e) { realty = { error: e.message }; } realtyLoading = false; if (st.tab === "plots") draw(true); };
  const realtyAct = async (path, body) => { const r = await postJson(path, body); toast(r.message || "Done."); realty = null; await loadRealty(); return r; };
  const pctText = (n) => `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
  function agentsPanel() {
    const box = h("div", { class: "mk-agents" });
    if (!realty) { if (!realtyLoading) loadRealty(); box.append(h("div", { class: "panel empty", text: "Loading…" })); return box; }
    if (realty.error) { box.append(h("div", { class: "panel empty", text: realty.error })); return box; }
    const r = realty, q = st.q.toLowerCase();
    box.append(h("p", { class: "text-3 small mk-lead", text: `Agents sell and rent out other players' plots and apartments for a commission, paid out of the price when it sells. Hire one for your plot, or get your license${r.licenseFee ? ` (${money(r.licenseFee)}, once, to ${r.government})` : ""} and earn as an agent.` }));
    // your deals
    const deals = r.deals || [];
    if (deals.length) {
      box.append(h("h3", { class: "mk-h", text: "Your deals" }), h("div", { class: "mk-list" }, ...deals.map(dealRow)));
    }
    // you as an agent
    box.append(h("h3", { class: "mk-h", text: "You as an agent" }), r.me
      ? h("div", { class: "panel mk-agent-me" },
        h("div", {}, h("b", { text: `${r.me.name} · ${pctText(r.me.commission)} commission${r.me.active ? "" : " · not taking clients"}` }),
          h("span", { class: "text-3 small", text: `${r.me.sales} sale${r.me.sales === 1 ? "" : "s"} · ${money(r.me.earned)} earned${r.me.bio ? ` · ${r.me.bio}` : ""}` })),
        h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Edit profile", onclick: () => agentDialog(r.me) }))
      : h("div", { class: "panel mk-agent-me" },
        h("span", { class: "text-3 small", text: r.linked ? "Become a licensed agent: plot owners hire you, you set the price and earn a commission on every sale or rental." : "Link your Minecraft account first (Account > Link)." }),
        r.linked ? h("button", { type: "button", class: "btn btn-primary btn-sm", text: "Become an agent", onclick: () => agentDialog(null) }) : null));
    // the directory
    const agents = (r.agents || []).filter((a) => !q || `${a.name} ${a.bio}`.toLowerCase().includes(q));
    box.append(h("h3", { class: "mk-h", text: "Licensed agents" }), agents.length ? h("div", { class: "mk-list" }, ...agents.map((a) => {
      const self = r.me && r.me.xuid === a.xuid;
      return row({ id: `agent${a.xuid}`, label: a.name, title: a.name,
        sub: [`${a.sales} sale${a.sales === 1 ? "" : "s"}`, `${money(a.earned)} earned`, a.deals ? `${a.deals} plot${a.deals === 1 ? "" : "s"} now` : "", a.bio].filter(Boolean).join(" · "),
        price: `${pctText(a.commission)}`, buyText: self ? "You" : "Hire", off: self, onOpen: () => { if (!self) hireDialog(a); } });
    })) : h("div", { class: "panel empty", text: q ? "No agents match that." : "No licensed agents yet. Be the first." }));
    return box;
  }
  function dealRow(d) {
    const live = d.status === "offered" || d.status === "active";
    const status = { offered: d.youAre === "agent" ? "Wants to hire you" : "Waiting for the agent", active: d.listing ? (d.listing.type === "sell" ? `For sale at ${money(d.listing.price)}` : `For rent at ${money(d.listing.price)}/day`) : "Active, not listed yet",
      sold: `Sold${d.lastSale ? ` for ${money(d.lastSale)}` : ""}`, ended: "Ended", declined: "Declined" }[d.status];
    const btns = [];
    if (d.status === "offered" && d.youAre === "agent") btns.push(pill("Accept", () => realtyAct(`/api/realty/deals/${d.id}`, { action: "accept" }).catch((e) => toast(e.message))),
      pill("Decline", () => realtyAct(`/api/realty/deals/${d.id}`, { action: "decline" }).catch((e) => toast(e.message))));
    if (d.status === "active") btns.push(pill(d.listing ? "Change price" : "List it", () => listDialog(d)));
    if (d.status === "active" && d.listing) btns.push(pill("Take off market", () => realtyAct(`/api/realty/deals/${d.id}`, { action: "unlist" }).catch((e) => toast(e.message))));
    if (live) btns.push(pill(d.status === "offered" && d.youAre === "owner" ? "Withdraw" : "End deal", () => realtyAct(`/api/realty/deals/${d.id}`, { action: "end" }).catch((e) => toast(e.message))));
    return h("article", { class: `mk-item${live ? "" : " off"}` }, tile(`plot${d.plotId}`, d.plot),
      h("div", { class: "mk-item-main" }, h("b", { text: d.plot }),
        h("span", { text: d.youAre === "agent" ? `Owner: ${d.owner} · your commission ${pctText(d.commission)}${d.earned ? ` · earned ${money(d.earned)}` : ""}` : `Agent: ${d.agent} · ${pctText(d.commission)} commission` }),
        h("span", { class: "mk-stock", text: status }), d.note && d.status === "offered" ? h("span", { class: "text-3 small", text: `"${d.note}"` }) : null),
      h("div", { class: "mk-item-end mk-deal-btns" }, ...btns));
  }
  function agentDialog(cur) {
    const fee = realty.licenseFee;
    const pct = h("input", { class: "input", id: "mk-ag-pct", type: "number", min: realty.commission.min, max: realty.commission.max, step: 0.5, value: cur ? cur.commission : realty.commission.default, inputmode: "decimal" });
    const bio = h("textarea", { class: "input", id: "mk-ag-bio", maxlength: 200, rows: 3, placeholder: "Why owners should hire you (areas you know, how fast you sell...)" });
    bio.value = cur?.bio || "";
    const active = h("input", { type: "checkbox", id: "mk-ag-on", checked: cur ? cur.active : true });
    openDialog({
      title: cur ? "Your agent profile" : "Become a real estate agent",
      body: h("div", { class: "form" },
        field(`Commission (% of the price, ${realty.commission.min} to ${realty.commission.max})`, pct),
        field("Your pitch", bio),
        cur ? h("label", { class: "check" }, active, " Taking new clients") : null,
        h("p", { class: "text-3 small", style: "margin:0", text: cur ? "A new commission applies to new deals; deals you already have keep theirs."
          : `${fee ? `The license costs ${money(fee)}, once, from your bank checking (it goes to ${realty.government}). ` : ""}Owners hire you for a plot; you list it at a price; when it sells or rents, your commission is paid to your balance in game.` })),
      actions: [{ label: "Cancel" }, { label: cur ? "Save" : fee ? `Pay ${money(fee)} and start` : "Start", kind: "primary",
        onClick: () => realtyAct("/api/realty/agent", { commission: Number(pct.value), bio: bio.value, active: cur ? active.checked : true }) }],
    });
  }
  function hireDialog(a) {
    if (!realty.linked) { toast("Link your Minecraft account first (Account > Link)."); return; }
    if (!realty.plots.length) { toast("You don't own a plot or apartment in the Overworld right now."); return; }
    const taken = new Set((realty.deals || []).filter((d) => d.youAre === "owner" && (d.status === "offered" || d.status === "active")).map((d) => d.plotId));
    const free = realty.plots.filter((p) => !taken.has(p.id));
    if (!free.length) { toast("All your plots already have an agent."); return; }
    const plot = h("select", { class: "input", id: "mk-hire-plot" }, ...free.map((p) => h("option", { value: p.id, text: `${p.label}${p.apt ? " (apartment)" : p.shop ? " (shop plot)" : ""}` })));
    const note = h("input", { class: "input", id: "mk-hire-note", maxlength: 200, placeholder: "e.g. I'd like about $50k, quick sale" });
    openDialog({
      title: `Hire ${a.name}`,
      body: h("div", { class: "form" }, field("Which plot?", plot), field("A note for the agent (optional)", note),
        h("p", { class: "text-3 small", style: "margin:0", text: `${a.name} takes ${pctText(a.commission)} of the price when it sells or rents, paid out of the price. Once they accept, they can list it, change the price and take it off the market. You can end the deal any time.` })),
      actions: [{ label: "Cancel" }, { label: "Send offer", kind: "primary", onClick: () => realtyAct("/api/realty/deals", { agent: a.xuid, plot: Number(plot.value), note: note.value }) }],
    });
  }
  function listDialog(d) {
    const kind = h("select", { class: "input", id: "mk-list-kind" }, h("option", { value: "sell", text: "Sell it" }), h("option", { value: "rent", text: "Rent it out (price per day)" }));
    kind.value = d.listing?.type || "sell";
    const price = h("input", { class: "input", id: "mk-list-price", type: "number", min: 1, step: 1, inputmode: "decimal", value: d.listing ? d.listing.price / 100 : "" , placeholder: "$" });
    const days = h("input", { class: "input", id: "mk-list-days", type: "number", min: 1, max: 30, value: d.listing?.maxDays || 7, inputmode: "numeric" });
    const daysField = field("The most days someone can rent it", days);
    const prev = h("p", { class: "text-3 small", style: "margin:0" });
    const upd = () => {
      daysField.hidden = kind.value !== "rent";
      const c = Math.round(Number(price.value) * 100);
      prev.textContent = c > 0 ? `Commission ${pctText(d.commission)}: ${moneyExact(Math.floor((c * d.commission) / 100))}${kind.value === "rent" ? " a day rented" : ""}. ${d.youAre === "agent" ? "The owner gets" : "You get"} the rest.` : "";
    };
    kind.addEventListener("change", upd); price.addEventListener("input", upd); upd();
    openDialog({
      title: `List ${d.plot}`,
      body: h("div", { class: "form" }, field("How", kind), field("Price ($)", price), daysField, prev),
      actions: [{ label: "Cancel" }, { label: "List it", kind: "primary", onClick: () => realtyAct(`/api/realty/deals/${d.id}`, { action: "list", kind: kind.value, price: Math.round(Number(price.value) * 100), days: Number(days.value) }) }],
    });
  }

  function shopsTab() {
    const box = h("div", { class: "mk-tab" });
    if (data.shops === null) { box.append(h("div", { class: "panel empty", text: "Shops couldn't be loaded." })); return box; }
    const sorts = [["name", "A to Z"], ["cheap", "Cheapest"], ["stock", "Most in stock"]];
    const sortSeg = h("div", { class: "seg mk-subseg", role: "group", "aria-label": "Sort" },
      sorts.map(([k, label]) => h("button", { type: "button", "aria-pressed": String(st.shopSort === k), text: label, onclick: () => { st.shopSort = k; draw(true); } })));
    const q = st.q.toLowerCase();
    let list = data.shops.shops.filter((s) => !q || `${s.name} ${s.item} ${s.owner} ${s.shop}`.toLowerCase().includes(q));
    if (st.shopSort === "cheap") list = [...list].sort((a, b) => a.price / a.amount - b.price / b.amount);
    if (st.shopSort === "stock") list = [...list].sort((a, b) => b.stock - a.stock);
    box.append(h("div", { class: "mk-toolbar" }, sortSeg,
        h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => sellSheet(refresh) }, iconEl("plus"), "Sell to the Shop")),
      h("p", { class: "text-3 small mk-lead", text: "Shop chests from Galaxy+ and Galaxy Pro+ members. Every one is still open in game in the Shop District." }),
      list.length ? h("div", { class: "mk-list" }, list.map(shopRow))
        : h("div", { class: "panel empty", text: data.shops.shops.length ? "No shops match that." : "No shops are listed right now. Check back soon, or visit the Shop District in game." }));
    return box;
  }

  let typing = null;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { st.q = search.value.trim(); draw(true); }, 120);
  });

  draw(true);
  refresh().then(() => draw(true));
  const timer = setInterval(() => {
    if (document.hidden || document.querySelector("dialog[open]")) return;
    if (st.tab === "trades") tradesRefresh?.();
    else if (st.tab !== "jobs") refresh();
  }, 30000);
  helpers.setCleanup?.(() => { clearInterval(timer); if (jobsTimer) clearInterval(jobsTimer); });
}
