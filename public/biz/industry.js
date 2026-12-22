// Galaxy Business industry pages (the server decides everything: src/routes/industry.js).
//   mountGoods(el, ctx)          workspace tab "Goods": warehouse, factories, wholesale (sell and buy)
//   mountLocations(el, ctx)      workspace tab "Locations": branches, franchising, franchises
//   mountLicenses(el, ctx)       workspace tab "Licenses": business licenses and permits
//   mountOpenings(el, ctx)       Home: companies hiring (apply with the job's form)
//   mountCompanyExtras(el, ctx)  company page: licenses, locations, open a franchise
//   mountLicenseAdmin(el, ctx)   Control Panel > Economy (public/js/staff.js): licenses and permits to decide
//   applyDialog(job, companyId, done)   the application form (also used by the company page)
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { LICENSES, LICENSE_DAYS } from "/js/industry-math.js";

function css() {
  for (const [k, href] of [["tm", "/biz/team.css"], ["ind", "/biz/industry.css"]]) {
    if (document.querySelector(`link[data-${k}]`)) continue;
    const l = h("link", { rel: "stylesheet", href }); l.dataset[k] = "1"; document.head.append(l);
  }
}
const chip = (text, cls = "") => h("span", { class: `tm-chip ${cls}`.trim(), text });
const empty = (text) => h("p", { class: "tm-empty", text });
const card = (title, aside, ...children) => h("section", { class: "bp-card tm-card" }, h("h2", {}, title, aside || null), ...children.flat().filter(Boolean));
const list = (rows) => h("div", { class: "tm-list" }, ...rows);
const row = (title, sub, ...right) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: title }), sub ? h("small", { text: sub }) : null)), right.length ? h("div", { class: "tm-btns" }, ...right.filter(Boolean)) : null);
const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind}`, text, onclick });
const fine = (text) => h("p", { class: "tm-fine", text });
const date = (iso) => (iso ? new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" }) : "");
const day = (iso) => new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
const pretty = (id) => String(id || "").replace(/^minecraft:/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const icon = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 28, height: 28, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v); s.innerHTML = '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'; return s; };
const input = (attrs) => h("input", { class: "input", ...attrs });
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const left = (iso) => { const s = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.ceil(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`; };
const STATUS = { pending: ["Waiting for the government", ""], active: ["Active", "ok"], lapsed: ["Ran out: renew it", "bad"], denied: ["Denied", "bad"], revoked: ["Revoked", "bad"], expired: ["Expired", "bad"],
  approved: ["Approved", "ok"], ended: ["Ended", ""], cancelled: ["Withdrawn", ""] };
const status = (s) => chip(...(STATUS[s] || [s, ""]));

// A workspace tab: loads /api/industry/:id, draws, and redraws after every action.
function tab(el, ctx, draw) {
  css();
  const cid = Number(ctx.company?.id);
  const toast = ctx.toast || (() => {});
  const root = h("div", { class: "tm ind" });
  el.append(root);
  let gone = false, timer = null;
  root.append(empty("Loading…"));
  const api = {
    cid, toast, data: null,
    async load() {
      try { api.data = await getJson(`/api/industry/${cid}`); }
      catch (e) { if (!gone) root.replaceChildren(h("div", { class: "tm-note bad" }, h("b", { text: "This isn't available right now." }), h("span", { text: e.message || "Try again in a moment." }), btn("Try again", api.load))); return; }
      if (!gone) root.replaceChildren(...draw(api).flat().filter(Boolean));
    },
    // strict: called from a dialog, so an error stays in the dialog
    async act(path, body = {}, strict = false) {
      try { const r = await postJson(path, body); toast(r.message || "Done."); await api.load(); return r; }
      catch (e) { if (strict) throw e; toast(e.message || "That didn't work."); return null; }
    },
    tick(ms) { clearTimeout(timer); timer = setTimeout(() => { if (!gone) api.load(); }, ms); },
  };
  api.load();
  return () => { gone = true; clearTimeout(timer); };
}

// ======================= Goods =======================
const goodsOk = (d) => d.lead || d.can.goods;   // leads, and job roles that run the goods
export function mountGoods(el, ctx) {
  return tab(el, ctx, (api) => {
    const d = api.data, R = d.rules, base = `/api/industry/${api.cid}`;
    const factoryOk = !d.required || d.held.includes("factory");
    const out = [];
    // the next order to finish refreshes the page
    const ends = d.factories.flatMap((f) => f.orders.map((o) => new Date(o.endsAt).getTime())).filter((t) => t > Date.now());
    if (ends.length) api.tick(Math.min(Math.max(2000, Math.min(...ends) - Date.now() + 1500), 60_000));

    out.push(card("Warehouse", chip(`${d.stock.length} item${d.stock.length === 1 ? "" : "s"}`),
      d.stock.length ? list(d.stock.map((s) => row(s.name, `${s.count.toLocaleString()} in stock`, goodsOk(d) ? btn("Sell wholesale", () => listDialog(api, s)) : null)))
        : empty("The warehouse is empty."),
      fine("Items go in and out in game: /business > your company > Goods. The team can put items in; the Founder and Co-Founders can take them out (for example to stock your shop chests). Factories use what's here and put what they make here.")));

    // factories
    const facs = d.factories.map((f) => {
      const busy = f.orders.length;
      return h("div", { class: "ind-factory" },
        h("div", { class: "ind-factory-head" }, h("div", {}, h("b", { text: f.name }), h("small", { text: `${f.made.toLocaleString()} items made · ${busy ? `${busy} order${busy === 1 ? "" : "s"}` : "idle"}` })),
          h("div", { class: "tm-btns" }, factoryOk && busy < R.maxQueue ? btn("Start an order", () => orderDialog(api, f), "primary") : null, d.isFounder && !busy ? btn("Close", () => closeFactory(api, f)) : null)),
        busy ? list(f.orders.map((o) => h("div", { class: "tm-row col" },
          h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `${o.out.toLocaleString()} ${pretty(o.item)}` }), h("small", { text: `${o.batches} × ${o.name} · ${o.running ? `ready in ${left(o.endsAt)}` : `starts in ${left(o.startsAt)}`} · by ${o.by}${o.repeat ? " · keeps making" : ""}` }))),
          o.running ? h("div", { class: "ind-bar", role: "progressbar", "aria-valuenow": String(Math.round(o.progress * 100)), "aria-valuemin": "0", "aria-valuemax": "100" }, h("i", { style: `width:${Math.round(o.progress * 100)}%` })) : null,
          goodsOk(d) ? h("div", { class: "tm-btns" }, btn(o.repeat ? "Stop repeating" : "Keep making", () => api.act(`${base}/orders/${o.id}/repeat`, { on: !o.repeat })), btn("Cancel", () => api.act(`${base}/orders/${o.id}/cancel`))) : null))) : null);
    });
    out.push(card("Factories", d.lead && factoryOk && d.factories.length < R.maxFactories ? btn(`Build a factory (${money(R.factoryPrice)})`, () => buildDialog(api), "primary") : null,
      !factoryOk ? h("div", { class: "tm-note" }, h("b", { text: "You need a Factory license" }), h("span", { text: "The government issues it. Apply in the Licenses tab, then build your first factory here." }), h("a", { class: "btn btn-primary", href: `#/m/${api.cid}/licenses`, text: "Open Licenses" })) : null,
      d.factories.length ? h("div", { class: "ind-factories" }, ...facs) : factoryOk ? empty("No factories yet. A factory turns raw materials into goods with a better yield than crafting, and no fuel.") : null,
      fine(`Orders finish on their own, even when nobody is online. Each employee whose job title says Factory Worker, Operator or Production makes your factories 15% faster (up to ${R.maxWorkers}).${d.workers ? ` You have ${d.workers}: +${Math.round(d.boost * 100)}% now.` : ""}`)));

    out.push(card("Recipes", null, h("div", { class: "ind-recipes" }, ...d.recipes.map((r) => h("div", { class: "ind-recipe" },
      h("small", { text: r.line }), h("b", { text: r.name }),
      h("span", { text: `${r.in.map(([i, n]) => `${n} ${pretty(i)}`).join(" + ")} → ${r.out[1]} ${pretty(r.out[0])}` }),
      h("small", { text: `${r.secs}s a batch` }))))));

    // wholesale
    const mine = d.listings.filter((l) => l.open);
    out.push(card("Your wholesale listings", d.lead ? btn("Shop wholesale", () => marketDialog(api), "primary") : null,
      mine.length ? list(mine.map((l) => row(`${l.left.toLocaleString()} ${l.itemName}`, `${moneyExact(l.unit)} each${l.minBuy > 1 ? ` · at least ${l.minBuy}` : ""} · ${l.sold.toLocaleString()} sold`, goodsOk(d) ? btn("Close", () => api.act(`${base}/wholesale/${l.id}/close`)) : null)))
        : empty("Nothing listed. Sell goods from your warehouse to shops: tap Sell wholesale next to an item."),
      fine("Shops buy with their company's bank account. The money goes into yours and the goods go into their warehouse.")));
    const wants = (d.wants || []).filter((w) => w.open);
    out.push(card("Your buy orders", goodsOk(d) ? h("span", { class: "tm-btns" }, btn("Sell to buy orders", () => wantedDialog(api)), wants.length < R.maxWants ? btn("Post a buy order", () => wantDialog(api), "primary") : null) : null,
      wants.length ? list(wants.map((w) => row(`${w.left.toLocaleString()} of ${w.want.toLocaleString()} ${w.itemName} wanted`, `${moneyExact(w.unit)} each · ${moneyExact(w.left * w.unit)} held · by ${w.by}`,
        w.left < w.want ? chip(`${(w.want - w.left).toLocaleString()} bought`, "ok") : null, goodsOk(d) ? btn("Close", () => api.act(`${base}/wanted/${w.id}/close`)) : null)))
        : empty("No buy orders. Post what you need and other companies sell it to you, even while you're offline."),
      fine("The money for a buy order is held from your company's bank account when you post it, so sellers are always paid. What isn't bought comes back when you close it.")));
    if (d.sales.length) out.push(card("Wholesale history", null, list(d.sales.map((s) => row(`${s.sold ? "Sold" : "Bought"} ${s.count.toLocaleString()} ${s.item}`, `${s.sold ? "to" : "from"} ${s.other || "a company"} · ${date(s.at)}`, chip(money(s.total), s.sold ? "ok" : ""))))));
    if (d.log.length) out.push(card("Warehouse log", null, list(d.log.slice(0, 20).map((l) => row(`${{ in: "In", out: "Out", made: "Made", used: "Used", listed: "Listed", returned: "Back", bought: "Bought", sold: "Sold" }[l.kind] || l.kind}: ${l.count.toLocaleString()} ${l.itemName}`, `${l.actor} · ${l.memo} · ${date(l.at)}`)))));
    return out;
  });
}
function buildDialog(api) {
  const R = api.data.rules;
  const name = input({ maxlength: 32, placeholder: "e.g. Northside Works" });
  openDialog({ title: "Build a factory", body: h("div", { class: "form" }, field("Name", name), h("p", { class: "text-2", style: "margin:0", text: `${moneyExact(R.factoryPrice)} comes out of the company's bank account and goes to the government. Up to ${R.maxFactories} factories.` })),
    actions: [{ label: "Cancel" }, { label: "Build", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/factories`, { name: name.value }, true) }] });
}
function closeFactory(api, f) {
  openDialog({ title: `Close ${f.name}?`, body: h("p", { class: "text-2", text: "The factory is gone for good. You don't get the building cost back." }),
    actions: [{ label: "Cancel" }, { label: "Close factory", kind: "danger", onClick: () => api.act(`/api/industry/${api.cid}/factories/${f.id}/close`, {}, true) }] });
}
function orderDialog(api, f) {
  const d = api.data;
  const have = new Map(d.stock.map((s) => [s.item, s.count]));
  const can = (r) => Math.min(d.rules.maxBatches, ...r.in.map(([i, n]) => Math.floor((have.get(i) || 0) / n)));
  const opts = d.recipes.map((r) => [r.id, `${r.line}: ${r.name}${can(r) ? ` (up to ${can(r)} batches)` : " (missing materials)"}`]);
  const first = d.recipes.find((r) => can(r) > 0) || d.recipes[0];
  const pick = select("ind-recipe", opts, first.id);
  const batches = input({ type: "number", min: 1, max: d.rules.maxBatches, value: String(Math.max(1, Math.min(8, can(first)))) });
  const info = h("p", { class: "text-2", style: "margin:0" });
  const show = () => {
    const r = d.recipes.find((x) => x.id === pick.value); const n = Math.max(1, Math.floor(Number(batches.value) || 1));
    const secs = Math.ceil((r.secs * n) / (1 + d.boost));
    info.textContent = `Uses ${r.in.map(([i, k]) => `${(k * n).toLocaleString()} ${pretty(i)} (have ${(have.get(i) || 0).toLocaleString()})`).join(" and ")}. Makes ${(r.out[1] * n).toLocaleString()} ${pretty(r.out[0])} in about ${Math.ceil(secs / 60)} min.`;
  };
  pick.addEventListener("change", show); batches.addEventListener("input", show); show();
  const repeat = h("input", { type: "checkbox" });
  openDialog({ title: `Start an order at ${f.name}`, body: h("div", { class: "form" }, field("Make", pick), field("Batches", batches, `1 to ${d.rules.maxBatches}`), info,
      h("label", { class: "ind-check" }, repeat, h("span", {}, h("b", { text: "Keep making this" }), h("small", { text: "When it finishes, the same order starts again by itself while the warehouse has the materials. You get a notification if it stops." })))),
    actions: [{ label: "Cancel" }, { label: "Start", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/factories/${f.id}/orders`, { recipe: pick.value, batches: Number(batches.value), repeat: repeat.checked }, true) }] });
}
function listDialog(api, s) {
  const count = input({ type: "number", min: 1, max: s.count, value: String(s.count) });
  const unit = input({ type: "number", min: 0.01, step: "0.01", value: "1" });
  const min = input({ type: "number", min: 1, value: "1" });
  openDialog({ title: `Sell ${s.name} wholesale`, body: h("div", { class: "form" }, field("How many", count, `You have ${s.count.toLocaleString()}.`), field("Price for one, in dollars", unit), field("Smallest order", min, "Shops must buy at least this many at once.")),
    actions: [{ label: "Cancel" }, { label: "List", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/wholesale`, { item: s.item, count: Number(count.value), unit: Math.round(Number(unit.value) * 100), minBuy: Number(min.value) }, true) }] });
}
async function marketDialog(api) {
  const q = input({ type: "search", placeholder: "Search items, like iron or bread", maxlength: 40 });
  const box = h("div", { class: "tm-list ind-market" }, empty("Loading…"));
  const load = async () => {
    try {
      const d = await getJson(`/api/industry/wholesale?q=${encodeURIComponent(q.value)}`);
      const rows = d.listings.filter((l) => l.seller.id !== api.cid);
      box.replaceChildren(...(rows.length ? rows.map((l) => row(`${l.itemName} · ${moneyExact(l.unit)} each`, `${l.seller.emoji ? `${l.seller.emoji} ` : ""}${l.seller.name} · ${l.left.toLocaleString()} left${l.minBuy > 1 ? ` · at least ${l.minBuy}` : ""}`, btn("Buy", () => buyDialog(api, l), "primary"))) : [empty("Nothing for sale right now.")]));
    } catch (e) { box.replaceChildren(empty(e.message || "Couldn't load.")); }
  };
  let t = null; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 300); });
  openDialog({ title: "Wholesale market", body: h("div", { class: "form" }, q, box, fine("Goods other companies sell in bulk. You pay from your company's bank account; they go into your warehouse.")), actions: [{ label: "Done" }] });
  load();
}
function buyDialog(api, l) {
  const n = input({ type: "number", min: l.minBuy, max: l.left, value: String(Math.min(l.left, Math.max(l.minBuy, 64))) });
  const total = h("p", { class: "text-2", style: "margin:0" });
  const show = () => { total.textContent = `Total: ${moneyExact(Math.max(0, Math.floor(Number(n.value) || 0)) * l.unit)} from your company's bank account.`; };
  n.addEventListener("input", show); show();
  openDialog({ title: `Buy ${l.itemName} from ${l.seller.name}`, body: h("div", { class: "form" }, field(`How many (${l.minBuy} to ${l.left.toLocaleString()})`, n), total),
    actions: [{ label: "Cancel" }, { label: "Buy", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/wholesale/buy`, { listing: l.id, count: Number(n.value) }, true) }] });
}

// every item a buy order can ask for: what the recipes use and make, and what's in the warehouse
function itemChoices(d) {
  const ids = new Set(d.stock.map((s) => s.item));
  for (const r of d.recipes) { for (const [i] of r.in) ids.add(i); ids.add(r.out[0]); }
  return [...ids].sort((a, b) => pretty(a).localeCompare(pretty(b))).map((i) => [i, pretty(i)]);
}
function wantDialog(api) {
  const choices = itemChoices(api.data);
  const item = select("ind-want-item", choices, choices[0]?.[0]);
  const count = input({ type: "number", min: 1, value: "64" }), unit = input({ type: "number", min: 0.01, step: "0.01", value: "1" });
  const total = h("p", { class: "text-2", style: "margin:0" });
  const show = () => { total.textContent = `${moneyExact(Math.max(0, Math.floor(Number(count.value) || 0)) * Math.round((Number(unit.value) || 0) * 100))} is held from your company's bank account now.`; };
  count.addEventListener("input", show); unit.addEventListener("input", show); show();
  openDialog({ title: "Post a buy order", body: h("div", { class: "form" }, field("Item", item), h("div", { class: "ind-two" }, field("How many", count), field("Price for one, in dollars", unit)), total,
      fine("Companies that have it sell to you from their warehouse. The goods land in yours.")),
    actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/wanted`, { item: item.value, count: Number(count.value), unit: Math.round(Number(unit.value) * 100) }, true) }] });
}
async function wantedDialog(api) {
  const have = new Map(api.data.stock.map((s) => [s.item, s.count]));
  const q = input({ type: "search", placeholder: "Search items, like iron or bread", maxlength: 40 });
  const box = h("div", { class: "tm-list ind-market" }, empty("Loading…"));
  const load = async () => {
    try {
      const d = await getJson(`/api/industry/wanted?q=${encodeURIComponent(q.value)}`);
      const rows = d.wants.filter((w) => w.buyer.id !== api.cid).sort((a, b) => (have.get(b.item) || 0 ? 1 : 0) - (have.get(a.item) || 0 ? 1 : 0));
      box.replaceChildren(...(rows.length ? rows.map((w) => row(`${w.itemName} · ${moneyExact(w.unit)} each`,
        `${w.buyer.emoji ? `${w.buyer.emoji} ` : ""}${w.buyer.name} wants ${w.left.toLocaleString()} · you have ${(have.get(w.item) || 0).toLocaleString()}`,
        have.get(w.item) ? btn("Sell", () => fillDialog(api, w, have.get(w.item)), "primary") : null)) : [empty("Nobody is asking for that right now.")]));
    } catch (e) { box.replaceChildren(empty(e.message || "Couldn't load.")); }
  };
  let t = null; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 300); });
  openDialog({ title: "Buy orders from other companies", body: h("div", { class: "form" }, q, box, fine("Sell from your warehouse straight into another company's buy order. You're paid into your company's bank account right away.")), actions: [{ label: "Done" }] });
  load();
}
function fillDialog(api, w, mine) {
  const max = Math.min(w.left, mine);
  const n = input({ type: "number", min: 1, max, value: String(max) });
  const total = h("p", { class: "text-2", style: "margin:0" });
  const show = () => { total.textContent = `You get ${moneyExact(Math.max(0, Math.floor(Number(n.value) || 0)) * w.unit)}.`; };
  n.addEventListener("input", show); show();
  openDialog({ title: `Sell ${w.itemName} to ${w.buyer.name}`, body: h("div", { class: "form" }, field(`How many (1 to ${max.toLocaleString()})`, n), total),
    actions: [{ label: "Cancel" }, { label: "Sell", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/wanted/${w.id}/fill`, { count: Number(n.value) }, true) }] });
}

// ======================= Locations =======================
export function mountLocations(el, ctx) {
  return tab(el, ctx, (api) => {
    const d = api.data, base = `/api/industry/${api.cid}`, out = [];
    if (d.brand) out.push(h("div", { class: "tm-note" }, h("b", { text: `A ${d.brand.name} franchise` }), h("span", { text: `Since ${date(d.brand.since)}. ${d.brand.royalty}% of what this company earns goes to ${d.brand.name}.` }),
      h("div", { class: "tm-btns" }, h("a", { class: "btn btn-secondary", href: `#/c/${d.brand.id}`, text: `Open ${d.brand.name}` }), d.isFounder ? btn("Stop being a franchise", () => openDialog({ title: "Stop being a franchise?", body: h("p", { class: "text-2", text: `You stop paying royalties and can't use the ${d.brand.name} name any more. You don't get the franchise fee back.` }), actions: [{ label: "Cancel" }, { label: "Stop", kind: "danger", onClick: () => api.act(`${base}/franchise/end`, {}, true) }] })) : null)));
    out.push(card("Branches", (d.lead || d.can.locations) && d.branches.length < d.rules.maxBranches ? btn("Open a branch", () => branchDialog(api), "primary") : null,
      d.branches.length ? list(d.branches.map((b) => row(b.name, [b.place, b.where ? `${b.where.x}, ${b.where.y}, ${b.where.z}` : "", b.manager ? `Manager: ${b.manager}` : "No manager"].filter(Boolean).join(" · "),
        d.lead || d.can.locations ? btn("Edit", () => branchDialog(api, b)) : null, d.lead || d.can.locations ? btn("Close", () => api.act(`${base}/branches/${b.id}/close`)) : null)))
        : empty("No branches yet. A branch is another place your company runs itself, like a second shop."),
      fine("Give each branch a manager from your team. In game you can open a branch where you stand.")));
    if (!d.brand) {
      const f = d.franchising, licOk = !d.required || d.held.includes("franchise");
      out.push(card("Franchising", d.isFounder ? btn(f.open ? "Change" : "Sell franchises", () => franchiseDialog(api), f.open ? "secondary" : "primary") : null,
        f.open ? h("p", { class: "text-2", style: "margin:0", text: `Open: ${f.royalty}% royalty, ${money(f.fee)} to open one.${f.pitch ? ` “${f.pitch}”` : ""}` })
          : h("p", { class: "text-2", style: "margin:0", text: licOk ? "Let other players open their own company as a franchise of yours. They pay a fee once and a royalty on everything they earn." : "To sell franchises you need a Franchising license from the government (Licenses tab)." }),
        d.franchiseApps.length ? list(d.franchiseApps.map((a) => h("div", { class: "tm-row col" },
          h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `${a.name} with ${a.company.name}` }), h("small", { text: [a.place, a.message, date(a.at)].filter(Boolean).join(" · ") }))),
          h("div", { class: "tm-btns" }, btn("Accept", () => api.act(`${base}/franchise/decide`, { app: a.id, accept: true }), "primary"), btn("Decline", () => api.act(`${base}/franchise/decide`, { app: a.id, accept: false })))))) : null,
        d.franchises.length ? h("div", {}, h("h3", { class: "biz-h3", text: `Your franchises · ${d.franchises.length}` }), list(d.franchises.map((x) => row(`${x.emoji ? `${x.emoji} ` : ""}${x.name}`, `${x.owner}${x.place ? ` · ${x.place}` : ""} · since ${date(x.since)}`,
          h("a", { class: "btn btn-secondary", href: `#/c/${x.id}`, text: "Open" }), d.lead ? btn("End", () => openDialog({ title: `End ${x.name}'s franchise?`, body: h("p", { class: "text-2", text: "They stop paying royalties and stop being part of your brand." }), actions: [{ label: "Cancel" }, { label: "End franchise", kind: "danger", onClick: () => api.act(`${base}/franchise/end`, { company: x.id }, true) }] })) : null)))) : null));
    }
    return out;
  });
}
function branchDialog(api, b = null) {
  const name = input({ maxlength: 40, placeholder: "e.g. Downtown", value: b?.name || "" });
  const place = input({ maxlength: 80, placeholder: "e.g. Spawn, next to the bank", value: b?.place || "" });
  const mgr = input({ maxlength: 32, placeholder: "A gamertag from your team (optional)", value: b?.manager || "" });
  openDialog({ title: b ? `Edit ${b.name}` : "Open a branch", body: h("div", { class: "form" }, field("Branch name", name), field("Where", place), field("Manager", mgr)),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/branches`, { id: b?.id, name: name.value, place: place.value, manager: mgr.value }, true) }] });
}
function franchiseDialog(api) {
  const f = api.data.franchising, R = api.data.rules;
  const open = select("ind-fr-open", [["1", "Open: players can apply"], ["0", "Closed to new franchises"]], f.open || !f.royalty ? "1" : "0");
  const royalty = input({ type: "number", min: 0, max: R.maxRoyalty, step: "0.5", value: String(f.royalty || 5) });
  const fee = input({ type: "number", min: 0, max: R.maxFranchiseFee / 100, step: "1", value: String(Math.round((f.fee || 0) / 100)) });
  const pitch = h("textarea", { class: "input", rows: 3, maxlength: 400, placeholder: "Why open one of yours? What do franchisees get?" }); pitch.value = f.pitch || "";
  openDialog({ title: "Franchising", body: h("div", { class: "form" }, field("Status", open), field("Royalty, in percent", royalty, `0 to ${R.maxRoyalty}% of everything a franchise earns, paid into your account automatically.`), field("Fee to open one, in dollars", fee, `Paid once, from the franchise's bank account to yours. Up to ${money(R.maxFranchiseFee)}.`), field("Pitch", pitch)),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/franchising`, { open: open.value === "1", royalty: Number(royalty.value), fee: Math.round(Number(fee.value) * 100), pitch: pitch.value }, true) }] });
}

// ======================= Licenses =======================
export function mountLicenses(el, ctx) {
  return tab(el, ctx, (api) => {
    const d = api.data, R = d.rules, base = `/api/industry/${api.cid}`, out = [];
    if (d.institution) out.push(h("div", { class: "tm-note" }, h("b", { text: "Banks, card networks and the government hold every license" }), h("span", { text: "They don't need to apply." })));
    else if (!d.required) out.push(h("div", { class: "tm-note" }, h("b", { text: "Licenses are switched off right now" }), h("span", { text: "Staff turned them off, so every business can run without one. You can still apply." })));
    const byKind = new Map();
    for (const l of d.licenses) if (!byKind.has(l.kind) || ["pending", "active", "lapsed"].includes(l.status)) byKind.set(l.kind, l);
    out.push(card("Business licenses", null,
      list(Object.entries(R.licenses).map(([k, L]) => {
        const l = byKind.get(k);
        const soon = l && !l.renewing && ["active", "lapsed"].includes(l.status) && new Date(l.expiresAt).getTime() - Date.now() < 10 * 864e5;
        const sub = l ? (l.status === "active" ? `Until ${date(l.expiresAt)}${l.renewing ? " · renewal waiting for approval" : ""}` : l.status === "pending" ? `Applied ${date(l.at)} by ${l.appliedBy}` : l.staffNote || `${l.status} ${date(l.decidedAt)}`) : L.blurb;
        return h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: L.name }), h("small", { text: `${sub} · ${money(L.fee)} for ${R.licenseDays} days` }))),
          h("div", { class: "tm-btns" }, l && !d.institution ? status(l.status) : d.institution ? status("active") : null,
            d.lead && !d.institution && (!l || ["denied", "revoked", "expired"].includes(l.status)) ? btn("Apply", () => applyLicense(api, k, L), "primary") : null,
            d.lead && (l?.status === "pending" || l?.renewing) ? btn(l.renewing ? "Take back renewal" : "Withdraw", () => api.act(`${base}/licenses/withdraw`, { id: l.id })) : null,
            d.lead && soon ? btn(`Renew (${money(L.fee)})`, () => api.act(`${base}/licenses/renew`, { kind: k }), "primary") : null));
      })),
      fine("Paying isn't enough: the owner approves every license and every renewal. The fee is held from the company's bank account until then, and you get it back if the answer is no. You can ask to renew in the last 10 days, or up to 7 days after it runs out.")));
    out.push(card("Your permits", null,
      d.permits.length ? list(d.permits.map((p) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `${p.kindName}: ${p.title}` }), h("small", { text: [p.startsOn === p.endsOn ? day(p.startsOn) : `${day(p.startsOn)} to ${day(p.endsOn)}`, p.place, p.where ? `${p.where.x}, ${p.where.y}, ${p.where.z}` : "", p.staffNote].filter(Boolean).join(" · ") }))),
        h("div", { class: "tm-btns" }, status(p.status), p.status === "pending" ? btn("Withdraw", () => api.act(`/api/industry/permits/${p.id}/withdraw`)) : null)))) : empty("No permits yet."),
      h("h3", { class: "biz-h3", text: d.lead ? "Apply for a permit" : "Kinds of permits" }),
      h("div", { class: "ind-kinds" }, ...Object.entries(R.permits).map(([k, P]) => h(d.lead ? "button" : "div", { class: "ind-kind", type: d.lead ? "button" : null, onclick: d.lead ? () => permitDialog(api, api.cid, () => api.load(), k) : null },
        h("b", { text: P.name }), h("small", { text: P.blurb }), h("small", { text: money(P.fee) })))),
      fine(`A permit is for the days you choose, up to ${R.permitMaxDays}. The fee is held until staff decide, and you get it back if they say no.`)));
    return out;
  });
}
// What you see instead of tools that need a license: what it is, where the application stands, and Apply.
// api = { cid, act }, lead = may apply
export function licenseGate(api, kind, state, lead) {
  const L = LICENSES[kind], waiting = state === "pending", out = state === "active" || state === "expired";
  return h("div", { class: "ind-gate" }, icon(),
    h("b", { text: waiting ? `Your ${L.name} license is waiting for approval` : out ? `Your ${L.name} license ran out` : `This needs a ${L.name} license` }),
    h("p", { text: waiting ? "Everything here opens as soon as the owner approves it. You'll get a notification."
      : `${state === "denied" ? "The last application was denied. " : state === "revoked" ? "The last license was revoked. " : ""}It costs ${money(L.fee)} for ${LICENSE_DAYS} days from the company's bank account, and the owner has to approve it. You get the money back if the answer is no.` }),
    waiting || !lead ? null : state === "active" ? h("a", { class: "btn btn-primary", href: `#/m/${api.cid}/licenses`, text: "Renew it" }) : btn("Apply for the license", () => applyLicense(api, kind, L), "primary"));
}
function applyLicense(api, kind, L) {
  const note = h("textarea", { class: "input", rows: 3, maxlength: 300, placeholder: "Tell the government about this business (optional)" });
  openDialog({ title: `Apply for a ${L.name} license`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `${L.blurb} ${moneyExact(L.fee)} is held from the company's bank account until the owner approves or denies it.` }), field("Note", note)),
    actions: [{ label: "Cancel" }, { label: "Apply", kind: "primary", onClick: () => api.act(`/api/industry/${api.cid}/licenses`, { kind, note: note.value }, true) }] });
}
// also used without a company (a player's own permit)
export function permitDialog(api, companyId, done, first = "event") {
  const kinds = api.data?.rules?.permits || {};
  const kind = select("ind-permit-kind", Object.entries(kinds).map(([k, P]) => [k, `${P.name} · ${money(P.fee)}`]), first);
  const title = input({ maxlength: 60, placeholder: "e.g. Grand opening party" });
  const details = h("textarea", { class: "input", rows: 3, maxlength: 500, placeholder: "What happens, how big, anything the government should know" });
  const place = input({ maxlength: 80, placeholder: "e.g. Town square at spawn" });
  const from = input({ type: "date", min: today(), max: plusDays(today(), 60), value: today() });
  const to = input({ type: "date", min: today(), value: today() });
  openDialog({ title: "Apply for a permit", body: h("div", { class: "form" }, field("Kind", kind), field("What it's for", title), field("Details", details), field("Where", place, "In game you can use where you stand."), field("From", from), field("To", to, "Up to 30 days.")),
    actions: [{ label: "Cancel" }, { label: "Apply", kind: "primary", onClick: async () => { const r = await postJson("/api/industry/permits", { company: companyId, kind: kind.value, title: title.value, details: details.value, place: place.value, startsOn: from.value, endsOn: to.value }); api.toast?.(r.message); await done?.(); } }] });
}

// ======================= Openings (Home) =======================
export async function mountOpenings(el, ctx) {
  css();
  const toast = ctx.toast || (() => {});
  let d; try { d = await getJson("/api/industry/openings"); } catch { return; }
  if (!d.jobs.length) return;
  const draw = () => el.replaceChildren(h("div", { class: "ind-jobs" }, ...d.jobs.slice(0, 12).map((j) => h("article", { class: "ind-job" },
    h("a", { class: "ind-job-co", href: `#/c/${j.company.id}` }, h("span", { class: "ind-job-emoji", "aria-hidden": "true", text: j.company.emoji || j.company.name.charAt(0) }), h("span", { text: j.company.name })),
    h("b", { text: j.title }),
    h("small", { text: `${j.wage ? `${money(j.wage)} per payday` : "No wage set"}${j.questions.length ? ` · ${j.questions.length}-question form` : ""}` }),
    j.description ? h("p", { text: j.description }) : null,
    j.applied ? chip(j.applied === "accepted" ? "Hired" : j.applied === "declined" ? "Not this time" : "Applied", j.applied === "accepted" ? "ok" : "")
      : j.canApply ? btn("Apply", () => applyDialog(j, j.company.id, async (r) => { toast(r.message); j.applied = "pending"; draw(); }), "primary") : null))));
  draw();
}
// The application form: a short message plus the job's own questions.
export function applyDialog(job, companyId, done) {
  const qs = job.questions || [];
  const answers = qs.map((q, i) => h("textarea", { class: "input", rows: 2, maxlength: 200, id: `ind-ans-${i}`, "aria-label": q }));
  const msg = h("textarea", { class: "input", rows: 2, maxlength: 140, placeholder: "Anything else? (optional)" });
  openDialog({ title: `Apply: ${job.title}`, body: h("div", { class: "form" }, ...qs.map((q, i) => field(q, answers[i])), field("Message", msg)),
    actions: [{ label: "Cancel" }, { label: "Send application", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${companyId}/jobs/apply`, { id: job.id, message: msg.value, answers: answers.map((a) => a.value) }); await done?.(r); } }] });
}

// ======================= Company page =======================
export async function mountCompanyExtras(el, ctx) {
  css();
  const id = Number(ctx.id), toast = ctx.toast || (() => {});
  let d; try { d = await getJson(`/api/industry/${id}/public`); } catch { return; }
  const parts = [];
  if (d.brand) parts.push(h("p", { class: "text-2", style: "margin:0" }, "A franchise of ", h("a", { href: `#/c/${d.brand.id}`, text: d.brand.name }), "."));
  if (d.licenses.length && !d.institution) parts.push(h("div", { class: "tm-btns" }, ...d.licenses.map((l) => chip(`Licensed: ${l.name}`, "ok"))));
  if (d.branches.length) parts.push(h("h3", { class: "biz-h3", text: "Branches" }), list(d.branches.map((b) => row(b.name, [b.place, b.manager ? `Manager: ${b.manager}` : ""].filter(Boolean).join(" · ")))));
  if (d.franchises.length) parts.push(h("h3", { class: "biz-h3", text: "Franchises" }), list(d.franchises.map((f) => row(`${f.emoji ? `${f.emoji} ` : ""}${f.name}`, [f.place, `run by ${f.owner}`].filter(Boolean).join(" · "), h("a", { class: "btn btn-secondary", href: `#/c/${f.id}`, text: "Open" })))));
  if (d.franchising) {
    const F = d.franchising;
    parts.push(h("div", { class: "tm-note" }, h("b", { text: "Open a franchise" }), h("span", { text: `${F.pitch ? `${F.pitch} ` : ""}${money(F.fee)} to open, then ${F.royalty}% of what your company earns.` }),
      F.myCompanies.length ? btn("Apply", () => {
        const co = select("ind-fr-co", F.myCompanies.map((c) => [String(c.id), `${c.name} (${c.ticker})`]), String(F.myCompanies[0].id));
        const place = input({ maxlength: 80, placeholder: "Where it will be" });
        const msg = h("textarea", { class: "input", rows: 3, maxlength: 300, placeholder: "Tell them about yourself" });
        openDialog({ title: "Open a franchise", body: h("div", { class: "form" }, field("With your company", co, "It keeps its own bank account, team and shop."), field("Where", place), field("Message", msg)),
          actions: [{ label: "Cancel" }, { label: "Apply", kind: "primary", onClick: async () => { const r = await postJson(`/api/industry/${id}/franchise/apply`, { company: Number(co.value), place: place.value, message: msg.value }); toast(r.message); } }] });
      }, "primary") : h("small", { class: "text-3", text: "Start a company first (you'll be its Founder), then apply with it." })));
  }
  if (!parts.length) return;
  el.append(h("div", { class: "bp-card" }, h("h2", { text: "Locations and licenses" }), ...parts));
}

// ======================= Staff: the government =======================
export function mountLicenseAdmin(el, ctx) {
  css();
  const toast = ctx.toast || (() => {});
  const load = async () => {
    let d; try { d = await getJson("/api/industry/admin"); } catch (e) { el.replaceChildren(empty(e.message || "Staff only.")); return; }
    const decide = (path, action, label) => {
      const note = h("textarea", { class: "input", rows: 2, maxlength: 300, placeholder: "Note for them (optional)" });
      openDialog({ title: label, body: h("div", { class: "form" }, field("Note", note)), actions: [{ label: "Cancel" }, { label, kind: action === "approve" ? "primary" : "danger", onClick: async () => { const r = await postJson(path, { action, note: note.value }); toast(r.message); await load(); } }] });
    };
    const waits = (l) => l.status === "pending" || l.renewing;
    const pendL = d.licenses.filter(waits), actL = d.licenses.filter((l) => !waits(l));
    const pendP = d.permits.filter((p) => p.status === "pending"), actP = d.permits.filter((p) => p.status !== "pending");
    ctx.onCount?.((d.owner ? pendL.length : 0) + pendP.length);
    const lrow = (l) => row(`${l.company.name} (${l.company.ticker}): ${l.name}`, [l.renewing ? `Renewal asked ${date(l.renewAt)} · runs until ${date(l.expiresAt)}` : l.status === "pending" ? `Applied ${date(l.at)} by ${l.appliedBy}` : `Until ${date(l.expiresAt)}`, waits(l) ? (l.fee ? `Paid ${money(l.fee)}` : "No fee") : "", l.note].filter(Boolean).join(" · "),
      !d.owner && waits(l) ? chip("Waiting for the owner") : null,
      d.owner && waits(l) ? btn("Approve", () => decide(`/api/industry/admin/licenses/${l.id}`, "approve", l.renewing ? "Approve renewal" : "Approve license"), "primary") : null,
      !d.owner ? null : waits(l) ? btn("Deny", () => decide(`/api/industry/admin/licenses/${l.id}`, "deny", l.renewing ? "Deny renewal" : "Deny license")) : btn("Revoke", () => decide(`/api/industry/admin/licenses/${l.id}`, "revoke", "Revoke license")));
    const prow = (p) => row(`${p.kindName}: ${p.title}`, [p.company ? p.company.name : p.by, p.startsOn === p.endsOn ? day(p.startsOn) : `${day(p.startsOn)} to ${day(p.endsOn)}`, p.place, p.where ? `${p.where.x}, ${p.where.y}, ${p.where.z}` : "", p.details].filter(Boolean).join(" · "),
      p.status === "pending" ? btn("Approve", () => decide(`/api/industry/admin/permits/${p.id}`, "approve", "Approve permit"), "primary") : null,
      p.status === "pending" ? btn("Deny", () => decide(`/api/industry/admin/permits/${p.id}`, "deny", "Deny permit")) : btn("Revoke", () => decide(`/api/industry/admin/permits/${p.id}`, "revoke", "Revoke permit")));
    const req = h("input", { type: "checkbox", checked: d.settings.licensesRequired, disabled: d.owner ? null : "", onchange: async (e) => { try { const r = await postJson("/api/industry/admin/settings", { licensesRequired: e.target.checked }); toast(r.message); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } } });
    el.replaceChildren(h("div", { class: "tm ind" },
      h("label", { class: "ind-switch" }, req, h("span", { text: "Require licenses (malls, factories, gas stations, insurance, franchising, restaurants, hotels and entertainment)" })),
      h("h3", { class: "biz-h3", text: `Waiting for a decision · ${pendL.length + pendP.length}` }),
      pendL.length || pendP.length ? list([...pendL.map(lrow), ...pendP.map(prow)]) : empty("Nothing is waiting."),
      h("h3", { class: "biz-h3", text: "Active licenses" }), actL.length ? list(actL.map(lrow)) : empty("No active licenses."),
      h("h3", { class: "biz-h3", text: "Approved permits (today and later)" }), actP.length ? list(actP.map(prow)) : empty("No permits."),
      fine("Only the owner approves licenses and renewals. Staff who manage the economy decide permits. Fees are held while an application waits. Approving sends the fee to the government's account; denying gives it back. Revoking gives nothing back.")));
  };
  load();
}
