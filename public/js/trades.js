// Trades (a tab in #Marketplace): offers to you, your offers, and making a new offer from your (live) inventory.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";

let toast = () => {};
let els = null;   // this tab's elements (it's built by mountTrades)
const STATUS = { pending: ["Waiting", "planned"], accepted: ["Accepted", "done"], declined: ["Declined", "declined"], cancelled: ["Cancelled", "open"], expired: ["Expired", "open"] };

// "5k", "1.5m", "2,500" -> cents
function parsePrice(text) {
  const m = String(text).trim().toLowerCase().replace(/[$,\s]/g, "").match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1;
  return Math.round(Number(m[1]) * mult * 100);
}

function left(iso) {
  const s = Math.max(0, (new Date(iso) - Date.now()) / 1000);
  const hrs = Math.floor(s / 3600);
  return hrs ? `${hrs}h ${Math.floor((s % 3600) / 60)}m left` : `${Math.max(1, Math.floor(s / 60))}m left`;
}

// what each side gives: "16x Diamond + $500" / "$500 + 8x Emerald"
function givesText(t) {
  const parts = [];
  if (t.amount > 0 && t.label) parts.push(`${t.amount}x ${t.label}`);
  if (t.offer) parts.push(moneyExact(t.offer));
  return parts.join(" + ") || "Nothing";
}
function wantsText(t) {
  const parts = [];
  if (t.price) parts.push(moneyExact(t.price));
  if (t.want) parts.push(`${t.want.amount}x ${t.want.label}`);
  return parts.join(" + ") || "Nothing (a gift)";
}
// items people often ask for (anything else can be typed)
const COMMON = ["diamond", "emerald", "iron_ingot", "gold_ingot", "netherite_ingot", "oak_log", "cobblestone", "stone", "glass", "redstone", "lapis_lazuli",
  "coal", "copper_ingot", "quartz", "obsidian", "ender_pearl", "experience_bottle", "golden_apple", "bread", "cooked_beef", "wheat", "sugar_cane", "white_wool", "bookshelf"];

let data = null;
const $ = (id) => els[id];

function tradeCard(t) {
  const [label, cls] = STATUS[t.status] || ["", "open"];
  const who = t.incoming ? `From ${t.seller}` : `To ${t.buyer}`;
  const actions = h("div", { class: "tr-actions" });
  if (t.status === "pending" && t.incoming) {
    actions.append(
      h("button", { class: "btn btn-primary btn-sm", type: "button", text: t.price ? `Accept and pay ${money(t.price)}` : "Accept", onclick: () => openDialog({
        title: "Accept this trade?",
        body: h("div", { class: "stack", style: "gap:6px" },
          h("p", { class: "text-2", style: "margin:0" }, "You get ", h("b", { text: givesText(t) }), "."),
          h("p", { class: "text-2", style: "margin:0" }, `You give ${t.seller} `, h("b", { text: wantsText(t) }), "."),
          t.want ? h("p", { class: "text-3 small", style: "margin:0", text: `Be online in Minecraft with ${t.want.amount}x ${t.want.label} in your inventory: they're taken when you accept.` }) : null,
          t.amount > 0 ? h("p", { class: "text-3 small", style: "margin:0", text: "The item goes into your inventory (if you're offline, the next time you join)." }) : null),
        actions: [{ label: "Cancel" }, { label: "Accept", kind: "primary", onClick: async () => { const r = await postJson(`/api/trades/${t.id}/accept`, {}); toast(r.message || "Trade done."); load(); } }],
      }) }),
      h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Decline", onclick: async () => {
        try { await postJson(`/api/trades/${t.id}/decline`, {}); toast("Declined. It goes back to them."); load(); } catch (e) { toast(e.message); }
      } }));
  }
  if (t.status === "pending" && !t.incoming) {
    actions.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel offer", onclick: async () => {
      try { await postJson(`/api/trades/${t.id}/cancel`, {}); toast("Cancelled. It's back with you."); load(); } catch (e) { toast(e.message); }
    } }));
  }
  const get = t.incoming ? givesText(t) : wantsText(t), give = t.incoming ? wantsText(t) : givesText(t);
  return h("article", { class: "panel tr-card" },
    h("div", { class: "tr-item" }, h("div", { class: "tr-sides" },
      h("div", {}, h("span", { class: "tr-side-k", text: "You get" }), h("b", { text: get })),
      h("div", {}, h("span", { class: "tr-side-k", text: "You give" }), h("b", { text: give })),
      t.enchants.length ? h("div", { class: "text-3 small", text: t.enchants.join(", ") }) : null)),
    h("div", { class: "tr-meta" }, h("span", { class: `sg-status ${cls}`, text: label }),
      h("span", { text: `${who} · ${t.status === "pending" ? left(t.expiresAt) : new Date(t.decidedAt || t.createdAt).toLocaleDateString()}` })),
    t.note ? h("p", { class: "tr-note", text: `“${t.note}”` }) : null,
    actions);
}

function renderLists() {
  const inc = data.trades.filter((t) => t.incoming), outg = data.trades.filter((t) => !t.incoming);
  const waiting = inc.filter((t) => t.status === "pending").length;
  $("tr-in-count").textContent = waiting ? String(waiting) : "";
  $("tr-in-count").dataset.n = String(waiting);
  $("tr-incoming").replaceChildren(...(inc.length ? inc.map(tradeCard) : [h("div", { class: "panel empty", text: "No offers to you yet." })]));
  $("tr-outgoing").replaceChildren(...(outg.length ? outg.map(tradeCard) : [h("div", { class: "panel empty", text: "You haven't offered anything yet. Use New offer." })]));
}

async function load() {
  try { data = await getJson("/api/trades"); renderLists(); } catch (e) { $("tr-incoming").replaceChildren(h("p", { class: "text-3", text: e.message })); }
}

// ---------- new offer ----------
function renderNew() {
  const box = $("tr-new");
  const grid = h("div", { class: "tr-inv" });
  const status = h("p", { class: "text-3 small", style: "margin:0" }, "Your inventory loads live from the server, so you need to be online in Minecraft.");
  const loadBtn = h("button", { class: "btn btn-primary", type: "button", text: "Load my inventory" });
  let chosen = null;
  const form = h("div", { class: "form" });
  const formBox = h("section", { class: "panel", style: "padding:16px" }, form);
  const buyer = h("input", { class: "input", id: "tr-buyer", maxlength: 32, placeholder: "Player name", autocomplete: "off", list: "tr-players" });
  const players = h("datalist", { id: "tr-players" });
  const price = h("input", { class: "input", id: "tr-price", placeholder: "Leave empty for none, or e.g. 5000, 5k", inputmode: "decimal", autocomplete: "off" });
  const offer = h("input", { class: "input", id: "tr-offer", placeholder: "Optional, e.g. 500 or 2k", inputmode: "decimal", autocomplete: "off" });
  const wantId = h("input", { class: "input", id: "tr-want", maxlength: 60, placeholder: "Optional, e.g. diamond", autocomplete: "off", list: "tr-items" });
  const wantAmount = h("input", { class: "input", id: "tr-want-n", type: "number", min: 1, max: 2304, value: 1, inputmode: "numeric", style: "max-width:110px" });
  const items = h("datalist", { id: "tr-items" }, ...COMMON.map((c) => h("option", { value: c })));
  const clearItem = h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "No item", hidden: true });
  const note = h("input", { class: "input", id: "tr-note", maxlength: 120, placeholder: "Optional message, e.g. \"for your castle\"" });
  const pick = h("p", { class: "tr-picked" });
  const pricePreview = h("p", { class: "hint", style: "margin:4px 0 0" });
  price.addEventListener("input", () => { const c = parsePrice(price.value); pricePreview.textContent = c ? `= ${moneyExact(c)}` : ""; });
  const offerPreview = h("p", { class: "hint", style: "margin:4px 0 0" });
  offer.addEventListener("input", () => { const c = parsePrice(offer.value); offerPreview.textContent = c ? `= ${moneyExact(c)}, taken from your cash in game when you send` : ""; });
  const showPick = () => { pick.textContent = chosen ? `Offering ${chosen.amount}x ${chosen.label}` : "No item: offer money instead, or load your inventory to pick one."; clearItem.hidden = !chosen; };
  clearItem.addEventListener("click", () => { chosen = null; grid.querySelectorAll(".tr-slot").forEach((x) => x.setAttribute("aria-pressed", "false")); showPick(); });
  let t = null;
  buyer.addEventListener("input", () => {
    clearTimeout(t);
    const q = buyer.value.trim();
    if (q.length < 2) return;
    t = setTimeout(async () => {
      try { const d = await (await fetch(`/api/players/search?q=${encodeURIComponent(q)}`)).json(); players.replaceChildren(...(d.players || []).map((p) => h("option", { value: p.name }))); } catch { /* ignore */ }
    }, 250);
  });
  const to = new URLSearchParams(location.search).get("to");
  if (to) buyer.value = to;
  const send = h("button", { class: "btn btn-primary", type: "button", text: "Send offer" });
  send.addEventListener("click", async () => {
    const cents = price.value.trim() ? parsePrice(price.value) : 0;
    const give = offer.value.trim() ? parsePrice(offer.value) : 0;
    const want = wantId.value.trim();
    if (!buyer.value.trim()) return toast("Who is it for?");
    if (cents === null) return toast("The price doesn't look right. Try 5000 or 5k, or leave it empty.");
    if (give === null) return toast("The money you offer doesn't look right. Try 500 or 2k.");
    if (!chosen && !give) return toast("Pick an item from your inventory, or offer some money.");
    if (!chosen && !want && !cents) return toast("Ask for something back: a price or an item.");
    send.disabled = true;
    try {
      await postJson("/api/trades", { buyer: buyer.value.trim(), slot: chosen ? chosen.slot : null, expectId: chosen?.id, expectAmount: chosen?.amount, enchants: chosen?.enchants || [],
        price: cents, offer: give, wantId: want, wantAmount: want ? Number(wantAmount.value) || 1 : 0, note: note.value });
      toast(`Offer sent to ${buyer.value.trim()}. It's held until they answer.`);
      chosen = null; grid.replaceChildren(); price.value = ""; offer.value = ""; wantId.value = ""; wantAmount.value = 1; note.value = ""; pricePreview.textContent = ""; offerPreview.textContent = ""; showPick();
      await load();
      selectTab("outgoing");
    } catch (e) { toast(e.message); }
    send.disabled = false;
  });
  form.append(h("div", { class: "cx-row" }, pick, clearItem), field("Offer to", buyer), players,
    h("div", { class: "field" }, h("label", { class: "field-label", for: "tr-offer", text: "Add money you give (in-game cash)" }), offer, offerPreview),
    h("h4", { class: "tr-ask-h", text: "What you ask for back" }),
    h("div", { class: "field" }, h("label", { class: "field-label", for: "tr-price", text: "Price (in-game money)" }), price, pricePreview),
    h("div", { class: "field" }, h("label", { class: "field-label", for: "tr-want", text: "An item, and how many" }), h("div", { class: "cx-row" }, wantId, wantAmount), items,
      h("p", { class: "hint", style: "margin:4px 0 0", text: "They need it in their inventory and must be online to accept. Leave both empty to give it as a gift." })),
    field("Message", note), send);
  showPick();
  loadBtn.addEventListener("click", async () => {
    loadBtn.disabled = true;
    status.textContent = "Loading your inventory…";
    try {
      const d = await getJson("/api/trades/inventory");
      status.textContent = d.items.length ? "Tap the item you want to offer." : "Your inventory is empty.";
      grid.replaceChildren(...d.items.map((it) => {
        const b = h("button", { type: "button", class: "tr-slot", "aria-pressed": "false" },
          h("span", { class: "tr-slot-n", text: `${it.amount}x` }), h("b", { text: it.label }),
          it.enchants.length ? h("span", { class: "text-3 small", text: it.enchants.join(", ") }) : null);
        b.addEventListener("click", () => {
          chosen = it;
          grid.querySelectorAll(".tr-slot").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          showPick();
          buyer.focus();
        });
        return b;
      }));
    } catch (e) { status.textContent = e.message; }
    loadBtn.disabled = false;
    loadBtn.textContent = "Reload inventory";
  });
  box.replaceChildren(h("section", { class: "panel", style: "padding:16px" },
    h("ol", { class: "tr-steps" }, h("li", { text: "To offer an item, be online in Minecraft, load your inventory and pick it." }), h("li", { text: "Or offer money: it works while you're offline." }), h("li", { text: "Ask for a price, an item, both, or nothing (a gift), then send." })),
    h("div", { class: "cx-row" }, loadBtn), status), grid, formBox);
}

function selectTab(name) {
  els.tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === name)));
  for (const k of ["incoming", "outgoing", "new"]) $(`tr-${k}`).hidden = k !== name;
}

// Builds the Trades tab inside root. Returns a refresh function (the Marketplace calls it every 30 seconds).
export function mountTrades(root, opts = {}) {
  toast = opts.toast || toast;
  const count = h("span", { class: "count-badge", id: "tr-in-count" });
  const tabs = h("div", { class: "seg mk-subseg", role: "group", "aria-label": "Trades" },
    h("button", { type: "button", "data-t": "incoming", "aria-pressed": "true" }, "Offers to you ", count),
    h("button", { type: "button", "data-t": "outgoing", "aria-pressed": "false", text: "Your offers" }),
    h("button", { type: "button", "data-t": "new", "aria-pressed": "false", text: "New offer" }));
  els = { tabs, "tr-in-count": count, "tr-incoming": h("section", { class: "stack", style: "gap:10px" }),
    "tr-outgoing": h("section", { class: "stack", style: "gap:10px", hidden: true }), "tr-new": h("section", { hidden: true }) };
  root.append(h("p", { class: "text-2 mk-lead", text: "Trade with another player: offer an item, money or both, and ask for money, an item or both back. It's held safely until they accept, decline, or 24 hours pass." }),
    tabs, els["tr-incoming"], els["tr-outgoing"], els["tr-new"]);
  tabs.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => selectTab(b.dataset.t)));
  renderNew();
  load();
  if (opts.start || new URLSearchParams(location.search).get("to")) selectTab(opts.start || "new");
  return load;
}
