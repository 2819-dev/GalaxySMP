// Galaxy Business storefront and commerce (players buy from companies).
//   mountStorefront(el, ctx)     the public store of one company          ctx = { company, me, biz, toast, reload }   (company.id is what matters)
//   mountCommerceAdmin(el, ctx)  the seller's workspace tab (Founder / Co-Founder)    ctx = { company, me, biz, toast, reload }
//   mountMyPurchases(el, ctx)    the buyer's orders, repeat orders, wishlist, quotes   ctx = { me, biz, toast, go }
//   mountStoreFeed(el, ctx)      the "Shop": popular products across public companies   ctx = { me, biz, toast, arg, go }
// The price shown to a buyer is always worked out by the server (POST /api/biz/shop/quote); nothing here decides what anything costs.
import { h, openDialog } from "/js/dialog.js";
import { pickImage } from "/biz/images.js";

if (!document.querySelector('link[href="/biz/commerce.css"]')) document.head.append(h("link", { rel: "stylesheet", href: "/biz/commerce.css" }));

// ---------- small helpers ----------
const usd = (c) => (Number(c) < 0 ? "-$" : "$") + (Math.abs(Number(c)) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const left = (iso) => { const ms = new Date(iso) - Date.now(); if (ms <= 0) return "now"; const d = Math.floor(ms / 864e5), hr = Math.floor((ms % 864e5) / 36e5); return d >= 1 ? `${d}d ${hr}h` : hr >= 1 ? `${hr}h` : "under an hour"; };
const cents = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "")) * 100);
let uid = 0;
const nid = (p) => `cm-${p}-${++uid}`;
const NS = "http://www.w3.org/2000/svg";
const ICONS = {
  heart: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  bag: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
};
const icon = (name) => { const s = h("span", { class: "cm-ic", "aria-hidden": "true" }); s.innerHTML = ICONS[name]; return s; };

// One place for every call: keeps the server's extra data (a changed price comes with the new quote) on the error.
async function api(path, body) {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) { const e = new Error(data.error || data.message || "Something went wrong."); e.data = data; e.status = res.status; throw e; }
  return data;
}
const btn = (label, onclick, kind = "", extra = {}) => h("button", { type: "button", class: `cm-btn ${kind}`, onclick, ...extra }, label);
const pill = (text, tone = "") => h("span", { class: `cm-pill ${tone}`, text });
const note = (text, tone = "") => h("p", { class: `cm-note ${tone}`, text });
const empty = (title, text) => h("div", { class: "cm-empty" }, h("b", { text: title }), text ? h("span", { text }) : null);
const skeleton = (n = 3, cls = "cm-skel") => h("div", { class: "cm-list", "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: cls })));
const failure = (message, retry) => h("div", { class: "cm-error", role: "alert" }, h("b", { text: "That didn't load" }), h("span", { class: "cm-sub", text: message || "Please try again." }), retry ? btn("Try again", retry) : null);
const stat = (label, value, sub) => h("div", { class: "cm-stat" }, h("span", { text: label }), h("b", { text: value }), sub ? h("small", { text: sub }) : null);
const stars = (n) => { const r = Math.round(n); return h("span", { class: "cm-stars", role: "img", "aria-label": `${n} out of 5` }, "★".repeat(r) + "☆".repeat(5 - r)); };
function labelled(text, control, hint) { if (!control.id) control.id = nid("f"); return h("label", { class: "cm-fl", for: control.id }, text, control, hint ? h("em", { text: hint }) : null); }
const input = (attrs = {}) => h("input", { class: "input", ...attrs });
const select = (options, value) => { const s = h("select", { class: "input" }, ...options.map(([v, t]) => h("option", { value: v, text: t }))); if (value !== undefined && value !== null) s.value = value; return s; };
const hue = (id) => (Number(id) * 47) % 360;
const gradient = (id) => `linear-gradient(135deg, hsl(${hue(id)} 70% 62%), hsl(${(hue(id) + 50) % 360} 65% 46%))`;
const COVERS = {
  slate: "linear-gradient(135deg,#1f2a44,#3a4a74)", indigo: "linear-gradient(135deg,#2a2f7a,#5b63e0)", emerald: "linear-gradient(135deg,#0f4a3c,#22a67e)", rose: "linear-gradient(135deg,#6b1f3d,#d6527f)",
  amber: "linear-gradient(135deg,#6b4310,#e0a030)", sky: "linear-gradient(135deg,#0f3f66,#3aa0e8)", violet: "linear-gradient(135deg,#40206b,#9a5be0)", graphite: "linear-gradient(135deg,#1a1c22,#3b3f4c)",
};
const cover = (c) => COVERS[c?.cover] || gradient(c?.id || 1);
// replaceChildren(null) would write the word "null": drop empty children first
const put = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const toastOf = (cx) => cx?.toast || (() => {});

// The recently-viewed row lives only in this browser.
const RECENT_KEY = "biz.recent";
function recentList() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").slice(0, 8); } catch { return []; } }
function rememberViewed(p, company) {
  try { const l = recentList().filter((x) => x.id !== p.id); l.unshift({ id: p.id, name: p.name, price: p.salePrice ?? p.price, image: p.image || (p.images?.[0] ?? null), company: company?.name || "" }); localStorage.setItem(RECENT_KEY, JSON.stringify(l.slice(0, 8))); } catch { /* private mode */ }
}

// A confirmation that says exactly what will happen before any money moves.
function confirmDialog({ title, rows = [], text, warn, label, kind = "primary", run, then }, cx) {
  const body = h("div", { class: "cm-confirm" }, text ? h("p", { class: "cm-sub", text }) : null,
    rows.length ? h("dl", { class: "cm-sum" }, ...rows.flatMap(([k, v, strong]) => [h("dt", { text: k }), h("dd", { class: strong ? "cm-strong" : "", text: v })])) : null, warn ? note(warn, "warn") : null);
  openDialog({ title, body, actions: [{ label: "Cancel" }, { label, kind, onClick: async () => { const r = await run(); toastOf(cx)(r?.message || "Done."); await then?.(r); } }] });
}

// =====================================================================================================================
// PRODUCT CARDS, THE PRODUCT DIALOG AND THE BUY FLOW
function productCard(p, cx, { showCompany = true, onChange } = {}) {
  const heart = h("button", { type: "button", class: "cm-heart", "aria-pressed": String(p.hearted), "aria-label": p.hearted ? `Remove ${p.name} from your wishlist` : `Save ${p.name} to your wishlist`, title: "Wishlist" }, icon("heart"));
  heart.addEventListener("click", async (e) => {
    e.stopPropagation();
    const on = heart.getAttribute("aria-pressed") !== "true";
    heart.setAttribute("aria-pressed", String(on));
    try { await api("/api/biz/shop/wish", { productId: p.id, on }); p.hearted = on; } catch (err) { heart.setAttribute("aria-pressed", String(!on)); toastOf(cx)(err.message); }
  });
  const media = h("div", { class: "cm-media", style: p.image ? "" : `background:${gradient(p.id)}` },
    p.image ? h("img", { src: p.image, alt: "", loading: "lazy", decoding: "async" }) : h("span", { class: "cm-initial", text: (p.name || "?").trim().charAt(0).toUpperCase() }),
    h("div", { class: "cm-badges" }, p.salePct ? h("span", { class: "cm-badge sale", text: `-${p.salePct}%` }) : null, p.soldOut ? h("span", { class: "cm-badge out", text: "Sold out" }) : p.lowStock ? h("span", { class: "cm-badge low", text: `Only ${p.lowStock} left` }) : null,
      p.isGift ? h("span", { class: "cm-badge", text: "Gift card" }) : null, p.kind === "service" ? h("span", { class: "cm-badge", text: "Service" }) : null), heart);
  const price = h("div", { class: "cm-price" }, p.salePrice != null ? [h("b", { text: usd(p.salePrice) }), h("s", { text: usd(p.price) })] : h("b", { text: usd(p.price) }));
  const card = h("article", { class: `cm-card${p.soldOut ? " out" : ""}` }, media,
    h("div", { class: "cm-card-body" }, h("h3", { class: "cm-card-title" }, h("button", { type: "button", class: "cm-card-open", text: p.name })),
      showCompany ? h("p", { class: "cm-card-co", text: `${p.company.emoji ? p.company.emoji + " " : ""}${p.company.name}` }) : (p.note ? h("p", { class: "cm-card-co", text: p.note }) : null),
      h("div", { class: "cm-card-foot" }, price, p.reviews ? h("span", { class: "cm-rate", title: `${plural(p.reviews, "review")}` }, stars(p.rating), h("small", { text: `${p.rating}` })) : null)));
  const open = () => openProduct(p.id, cx, { onChange });
  card.querySelector(".cm-card-open").addEventListener("click", open);
  media.addEventListener("click", (e) => { if (!e.target.closest(".cm-heart")) open(); });
  return card;
}
const grid = (cards) => h("div", { class: "cm-grid" }, ...cards);

export async function openProduct(pid, cx, { onChange } = {}) {
  const box = h("div", { class: "cm-pd" }, skeleton(3));
  const dlg = openDialog({ title: "Product", body: box, actions: [{ label: "Close" }] });
  dlg.dialog.classList.add("cm-dialog");
  let d, quote = null, timer = null, qty = 1, gone = false;
  const coupon = input({ placeholder: "Coupon code", maxlength: 20, autocomplete: "off", spellcheck: "false", "aria-label": "Coupon code" });
  const gift = input({ placeholder: "Gift card code", maxlength: 24, autocomplete: "off", spellcheck: "false", "aria-label": "Gift card code" });
  const repeat = h("input", { type: "checkbox", id: nid("rep") });
  const offer = input({ type: "number", min: "1", step: "0.01", inputmode: "decimal", "aria-label": "Your price in dollars", placeholder: "Your price ($)" });
  let pwyw = null;
  const offerCents = () => (pwyw && Number(offer.value) > 0 ? Math.round(Number(offer.value) * 100) : undefined);
  const quoteBox = h("div", { class: "cm-quote", "aria-live": "polite" });
  const buyBtn = btn("Buy now", () => review(), "primary lg");
  const qtyInput = input({ type: "number", min: "1", max: "99", value: "1", inputmode: "numeric", "aria-label": "Quantity" });
  dlg.dialog.addEventListener("close", () => { gone = true; });

  const refresh = () => { clearTimeout(timer); timer = setTimeout(loadQuote, 220); };
  async function loadQuote() {
    if (gone || !d?.canBuy) return;
    qty = Math.max(1, Math.min(99, Math.floor(Number(qtyInput.value) || 1)));
    try {
      const r = await api("/api/biz/shop/quote", { productId: pid, qty, coupon: coupon.value.trim(), giftCode: gift.value.trim(), offerCents: offerCents() });
      quote = r.quote; quote.canAfford = r.canAfford; paintQuote();
    } catch (e) { quote = null; put(quoteBox, note(e.message, "bad")); buyBtn.disabled = true; }
  }
  function paintQuote() {
    const q = quote;
    const rows = [];
    rows.push(h("div", {}, h("span", { text: q.qty > 1 ? `${q.qty} x ${usd(q.unit)}` : "Price" }), h("span", { text: usd(q.subtotal) })));
    if (q.salePct) rows.push(h("div", { class: "cm-ok" }, h("span", { text: `Sale ${q.salePct}% off (was ${usd(q.list * q.qty)})` }), h("span", { text: usd(q.subtotal - q.list * q.qty) })));
    if (q.coupon) rows.push(h("div", { class: "cm-ok" }, h("span", { text: `Coupon ${q.coupon.code}` }), h("span", { text: `-${usd(q.coupon.off)}` })));
    if (q.credit) rows.push(h("div", { class: "cm-ok" }, h("span", { text: "Store credit" }), h("span", { text: `-${usd(q.credit)}` })));
    rows.push(h("div", { class: "cm-total" }, h("span", { text: "You pay now" }), h("b", { text: usd(q.total) })));
    put(quoteBox, h("div", { class: "cm-lines" }, ...rows), q.couponError ? note(q.couponError, "bad") : null, q.giftError ? note(q.giftError, "bad") : null,
      ...q.problems.map((t) => note(t, "bad")), q.canAfford === false ? note("You don't have enough in-game money for this right now.", "warn") : null);
    buyBtn.disabled = q.problems.length > 0 || Boolean(q.couponError && coupon.value.trim()) || Boolean(q.giftError && gift.value.trim());
    buyBtn.textContent = q.isGift ? `Buy gift card for ${usd(q.total)}` : q.total ? `Buy now for ${usd(q.total)}` : "Buy with store credit";
  }
  function review() {
    const q = quote; if (!q) return;
    const rows = [["Item", `${q.name}${q.qty > 1 ? ` x ${q.qty}` : ""}`], ["From", q.company]];
    if (q.salePct) rows.push(["Sale", `${q.salePct}% off`]);
    if (q.coupon) rows.push(["Coupon", `${q.coupon.code} (-${usd(q.coupon.off)})`]);
    if (q.credit) rows.push(["Store credit used", usd(q.credit)]);
    rows.push(["You pay now", usd(q.total), true]);
    if (repeat.checked) rows.push(["Repeat", `Every ${d.product.repeat === "weekly" ? "week" : "month"}, only when you approve it`]);
    openDialog({
      title: "Review your order",
      body: h("div", { class: "cm-confirm" }, h("dl", { class: "cm-sum" }, ...rows.flatMap(([k, v, s]) => [h("dt", { text: k }), h("dd", { class: s ? "cm-strong" : "", text: v })])),
        note(q.total ? `${usd(q.total)} comes out of your in-game balance right now. The game server has to be online. You can ask for a refund within 7 days.` : "Nothing comes out of your balance. This is paid with store credit.", "warn")),
      actions: [{ label: "Back" }, { label: q.total ? `Pay ${usd(q.total)}` : "Place order", kind: "primary", onClick: async () => {
        try {
          const r = await api("/api/biz/shop/buy", { productId: pid, qty: q.qty, coupon: coupon.value.trim(), giftCode: gift.value.trim(), expectTotal: q.total, repeat: repeat.checked, offerCents: offerCents() });
          toastOf(cx)(r.message); dlg.close(); onChange?.(r);
          if (r.subscribed) toastOf(cx)("Repeat order saved. We'll ask you before anything is charged.");
        } catch (e) {
          if (e.data?.quote) { quote = e.data.quote; paintQuote(); toastOf(cx)(`The price changed to ${usd(quote.total)}. Please check it again.`); return true; }
          throw e;
        }
      } }],
    });
  }
  async function writeReview() {
    let rating = 5; const body = h("textarea", { class: "input", rows: 4, maxlength: 300, placeholder: "What was it like? (up to 300 characters)", "aria-label": "Your review" });
    const row = h("div", { class: "cm-starpick", role: "radiogroup", "aria-label": "Rating" });
    const paint = () => put(row, ...[1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: n <= rating ? "on" : "", role: "radio", "aria-checked": String(n === rating), "aria-label": `${n} star${n > 1 ? "s" : ""}`, onclick: () => { rating = n; paint(); } }, "★")));
    paint();
    openDialog({ title: `Review ${d.product.name}`, body: h("div", { class: "cm-form" }, row, body, note("Reviews are only for people who bought this. You can review a product once.")),
      actions: [{ label: "Cancel" }, { label: "Post review", kind: "primary", onClick: async () => { const r = await api("/api/biz/shop/review", { productId: pid, rating, body: body.value }); toastOf(cx)(r.message); dlg.close(); openProduct(pid, cx, { onChange }); } }] });
  }
  function askQuote() {
    const msg = h("textarea", { class: "input", rows: 4, maxlength: 400, placeholder: "What do you need? How many, by when?", "aria-label": "Your message" });
    openDialog({ title: "Request a quote", body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: `Ask ${d.company.name} for a price on ${d.product.name}. They'll reply in My purchases > Quotes.` }), msg),
      actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: async () => { const r = await api("/api/biz/shop/quote-request", { productId: pid, message: msg.value }); toastOf(cx)(r.message); } }] });
  }

  try { d = await api(`/api/biz/shop/product/${pid}`); } catch (e) { put(box, failure(e.message)); return; }
  if (gone) return;
  const p = d.product;
  dlg.dialog.querySelector(".dialog-head h2").textContent = p.name;
  rememberViewed({ ...p, images: d.images }, d.company);
  let main = d.images[0] || null;
  const mainBox = h("div", { class: "cm-gal-main", style: main ? "" : `background:${gradient(pid)}` });
  const thumbs = h("div", { class: "cm-thumbs" });
  const paintGal = () => {
    put(mainBox, main ? h("img", { src: main, alt: p.name }) : h("span", { class: "cm-initial", text: p.name.charAt(0).toUpperCase() }));
    mainBox.style.background = main ? "" : gradient(pid);
    put(thumbs, ...(d.images.length > 1 ? d.images.map((u) => h("button", { type: "button", class: u === main ? "on" : "", "aria-label": "Show picture", onclick: () => { main = u; paintGal(); } }, h("img", { src: u, alt: "" }))) : []));
  };
  paintGal();
  const heart = h("button", { type: "button", class: "cm-heart inline", "aria-pressed": String(p.hearted), "aria-label": "Save to wishlist" }, icon("heart"), h("span", { text: "Save" }));
  heart.addEventListener("click", async () => { const on = heart.getAttribute("aria-pressed") !== "true"; heart.setAttribute("aria-pressed", String(on)); try { await api("/api/biz/shop/wish", { productId: pid, on }); } catch (e) { heart.setAttribute("aria-pressed", String(!on)); toastOf(cx)(e.message); } });
  const priceBlock = h("div", { class: "cm-price big" }, p.salePrice != null ? [h("b", { text: usd(p.salePrice) }), h("s", { text: usd(p.price) }), h("span", { class: "cm-badge sale", text: `-${p.salePct}%` })] : h("b", { text: usd(p.price) }));
  const info = h("div", { class: "cm-pd-info" },
    h("p", { class: "cm-card-co" }, h("a", { href: `#/c/${d.company.id}`, text: `${d.company.emoji ? d.company.emoji + " " : ""}${d.company.name}`, onclick: () => dlg.close() }), p.category ? ` · ${p.category}` : "", p.kind === "service" ? " · Service" : ""),
    priceBlock,
    p.saleEnds ? h("p", { class: "cm-sub", text: `Sale ends in ${left(p.saleEnds)}` }) : null,
    p.reviews ? h("p", { class: "cm-rate" }, stars(p.rating), h("small", { text: `${p.rating} (${plural(p.reviews, "review")})` })) : null,
    p.stock != null && p.stock > 0 ? note(`Only ${p.stock} left`, "warn") : null, !p.inStock ? note("Sold out for now.", "bad") : null,
    p.description || p.note ? h("p", { class: "cm-desc", text: p.description || p.note }) : null,
    p.giftValue ? note(`A store gift card worth ${usd(p.giftValue)} (only works at ${d.company.name}). You get the code right after paying.`) : null);
  const action = h("div", { class: "cm-pd-buy" });
  if (d.isTeam) action.append(note("You run this company, so you can't buy from it. This is how customers see it."));
  else if (!d.linked) action.append(note("Link your Minecraft account first (Account > Link) so we know who is paying."));
  else if (!d.canBuy) action.append(note(p.listed === false ? "This item isn't for sale right now." : "This store is paused right now."));
  else {
    qtyInput.disabled = p.isGift ? false : false;
    try { const rr = await fetch(`/api/biz/products/${pid}/rules`, { credentials: "same-origin" }).then((x) => x.json()); pwyw = rr?.pwyw || rr?.rules?.pwyw || null; if (pwyw) offer.value = String(((pwyw.suggestedCents || pwyw.minCents || 100) / 100).toFixed(2)); } catch { /* no extra pricing rules */ }
    const step = (dlt) => { qtyInput.value = String(Math.max(1, Math.min(99, (Number(qtyInput.value) || 1) + dlt))); refresh(); };
    action.append(...[
      pwyw ? h("div", { class: "cm-qty" }, h("span", { text: `Pay what you want (from ${usd(pwyw.minCents)})` }), offer) : null,
      h("div", { class: "cm-qty" }, h("span", { text: "Quantity" }), h("div", { class: "cm-stepper" }, btn("−", () => step(-1), "", { "aria-label": "One less" }), qtyInput, btn("+", () => step(1), "", { "aria-label": "One more" }))),
      p.isGift ? null : h("div", { class: "cm-codes" }, labelled("Coupon", coupon), labelled("Gift card", gift, "A store gift card from this company")),
      p.repeat && !p.isGift ? h("label", { class: "cm-check" }, repeat, ` Repeat this every ${p.repeat === "weekly" ? "week" : "month"} (you approve each one)`) : null,
      quoteBox, buyBtn].filter(Boolean));
    offer.addEventListener("input", refresh); qtyInput.addEventListener("input", refresh); coupon.addEventListener("input", refresh); gift.addEventListener("input", refresh);
    buyBtn.disabled = true; loadQuote();
  }
  const secondary = h("div", { class: "cm-pd-sec" }, heart, d.linked && !d.isTeam && p.quotes ? btn("Request a quote", askQuote) : null, d.canReview ? btn("Write a review", writeReview) : null);
  const reviews = h("section", { class: "cm-reviews" }, h("h3", { text: d.reviews.length ? "Reviews" : "No reviews yet" }),
    ...d.reviews.map((r) => h("div", { class: "cm-review" }, h("div", { class: "cm-review-top" }, stars(r.rating), h("b", { text: r.name }), pill("Verified buyer", "ok"), h("small", { text: fmtDate(r.at) })),
      r.body ? h("p", { text: r.body }) : null, r.reply ? h("p", { class: "cm-reply" }, h("b", { text: `${d.company.name}: ` }), r.reply) : null)));
  put(box, h("div", { class: "cm-pd-grid" }, h("div", { class: "cm-gal" }, mainBox, thumbs), h("div", { class: "cm-pd-side" }, info, action, secondary)), reviews);
}

// =====================================================================================================================
// STOREFRONT
export async function mountStorefront(el, ctx) {
  el.classList.add("cm");
  const cid = ctx.company?.id ?? ctx.arg;
  let data = null, category = "", q = "";
  const root = h("div", { class: "cm-store" });
  put(el, root);
  async function load() {
    put(root, skeleton(3, "cm-skel tall"));
    try { data = await api(`/api/biz/store/${cid}`); } catch (e) { put(root, failure(e.message, load)); return; }
    draw();
  }
  const reloadAll = () => load();
  function draw() {
    const c = data.company;
    const hero = h("header", { class: "cm-hero" }, h("div", { class: "cm-cover", style: `background:${cover(c)}` }),
      h("div", { class: "cm-hero-row" }, h("div", { class: "cm-logo", text: c.emoji || c.name.charAt(0).toUpperCase() }),
        h("div", { class: "cm-hero-text" }, h("h2", { text: c.name }), c.tagline ? h("p", { text: c.tagline }) : null,
          h("div", { class: "cm-hero-meta" }, pill(c.ticker), data.stats.reviews ? h("span", { class: "cm-rate" }, stars(data.stats.rating), h("small", { text: `${data.stats.rating} (${data.stats.reviews})` })) : null, data.stats.sold ? pill(`${plural(data.stats.sold, "order")} so far`) : null))));
    const banner = data.sales.length ? h("div", { class: "cm-banner" }, h("b", { text: `${data.sales[0].pct}% off: ${data.sales[0].name || "Sale"}` }), h("span", { text: `Ends in ${left(data.sales[0].endsAt)}` })) : null;
    const cats = [...new Set(data.products.map((p) => p.category).filter(Boolean))];
    const chips = h("div", { class: "cm-chips", role: "group", "aria-label": "Categories" }, ...["", ...cats].map((k) => h("button", { type: "button", class: "cm-chip", "aria-pressed": String(category === k), onclick: () => { category = k; paintGrid(); chips.querySelectorAll(".cm-chip").forEach((b, i) => b.setAttribute("aria-pressed", String(["", ...cats][i] === category))); } }, k || "All")));
    const search = h("input", { type: "search", placeholder: `Search ${c.name}`, "aria-label": "Search this store", value: q, oninput: (e) => { q = e.target.value.trim().toLowerCase(); paintGrid(); } });
    const gridBox = h("div", {});
    function paintGrid() {
      const list = data.products.filter((p) => (!category || p.category === category) && (!q || p.name.toLowerCase().includes(q)));
      put(gridBox, list.length ? grid(list.map((p) => productCard(p, ctx, { showCompany: false, onChange: reloadAll }))) : empty(data.products.length ? "Nothing matches" : "No products yet", data.products.length ? "Try a different search." : data.isTeam ? "Add products in your workspace under Store, then they show up here." : "This store hasn't listed anything for sale yet."));
    }
    paintGrid();
    const recent = recentList().filter((r) => !data.products.some((p) => p.id === r.id));
    put(root, hero, banner, data.frozen ? note("This store is paused by staff for now.", "warn") : null, !data.linked ? note("Link your Minecraft account (Account > Link) to buy from stores.") : null, data.isTeam ? note("This is how customers see your store. Manage orders and products in the Store tab of your workspace.") : null,
      h("div", { class: "cm-bar" }, h("div", { class: "cm-search" }, icon("search"), search), cats.length ? chips : null), gridBox,
      recent.length ? h("section", { class: "cm-recent" }, h("h3", { text: "Recently viewed" }), h("div", { class: "cm-recent-row" }, ...recent.map((r) => h("button", { type: "button", class: "cm-mini", onclick: () => openProduct(r.id, ctx, { onChange: reloadAll }) },
        h("span", { class: "cm-mini-img", style: r.image ? "" : `background:${gradient(r.id)}` }, r.image ? h("img", { src: r.image, alt: "", loading: "lazy" }) : null), h("b", { text: r.name }), h("small", { text: usd(r.price) }))))) : null);
  }
  await load();
}

// =====================================================================================================================
// THE SHOP (feed across public companies)
export async function mountStoreFeed(el, ctx) {
  el.classList.add("cm");
  const f = { q: "", category: "", range: "", sale: false, sort: "popular" };
  const RANGES = [["", "Any price"], ["0-10", "Under $10"], ["10-50", "$10 to $50"], ["50-200", "$50 to $200"], ["200-", "$200 and up"]];
  let offset = 0, cats = [], timer = null, seq = 0;
  const gridBox = h("div", {}), moreBox = h("div", { class: "cm-more" });
  const search = h("input", { type: "search", placeholder: "Search products and stores", "aria-label": "Search the Shop", maxlength: 40 });
  const chipRow = h("div", { class: "cm-chips", role: "group", "aria-label": "Categories" });
  const range = select(RANGES, ""); range.setAttribute("aria-label", "Price");
  const sort = select([["popular", "Popular"], ["new", "Newest"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["sale", "Biggest sale"]], "popular"); sort.setAttribute("aria-label", "Sort");
  const saleChip = h("button", { type: "button", class: "cm-chip", "aria-pressed": "false", onclick: () => { f.sale = !f.sale; saleChip.setAttribute("aria-pressed", String(f.sale)); run(true); } }, "On sale");
  const paintChips = () => put(chipRow, ...["", ...cats].map((k) => h("button", { type: "button", class: "cm-chip", "aria-pressed": String(f.category === k), onclick: () => { f.category = k; paintChips(); run(true); } }, k || "All")), saleChip);
  const recentBox = h("div", {});
  const root = h("div", { class: "cm-feed" },
    h("header", { class: "cm-feed-head" }, h("div", {}, h("h1", { text: "Shop" }), h("p", { class: "cm-sub", text: "Things players and companies are selling right now." }))),
    h("div", { class: "cm-bar" }, h("div", { class: "cm-search" }, icon("search"), search), range, sort), chipRow, recentBox, gridBox, moreBox);
  put(el, root);
  const query = () => { const [lo, hi] = (f.range || "-").split("-"); const sp = new URLSearchParams({ sort: f.sort, offset: String(offset) }); if (f.q) sp.set("q", f.q); if (f.category) sp.set("category", f.category); if (lo) sp.set("min", lo); if (hi) sp.set("max", hi); if (f.sale) sp.set("sale", "1"); return sp.toString(); };
  async function run(reset) {
    const my = ++seq;
    if (reset) { offset = 0; put(gridBox, skeleton(1, "cm-skel tall")); put(moreBox, ); }
    let r;
    try { r = await api(`/api/biz/shop?${query()}`); } catch (e) { if (my === seq) put(gridBox, failure(e.message, () => run(true))); return; }
    if (my !== seq) return;
    if (!cats.length) { cats = r.categories; paintChips(); }
    const cards = r.products.map((p) => productCard(p, ctx, { onChange: () => run(true) }));
    if (reset) put(gridBox, cards.length ? grid([]) : empty("Nothing here yet", f.q || f.category || f.sale || f.range ? "Try fewer filters." : "When companies list products for sale, they show up here."));
    if (cards.length) { const g = gridBox.querySelector(".cm-grid") || gridBox.appendChild(grid([])); g.append(...cards); }
    offset += r.products.length;
    put(moreBox, r.more ? btn("Show more", () => run(false)) : null);
  }
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { f.q = search.value.trim(); run(true); }, 300); });
  range.addEventListener("change", () => { f.range = range.value; run(true); });
  sort.addEventListener("change", () => { f.sort = sort.value; run(true); });
  const rec = recentList();
  if (rec.length) put(recentBox, h("section", { class: "cm-recent" }, h("h3", { text: "Recently viewed" }), h("div", { class: "cm-recent-row" }, ...rec.map((r) => h("button", { type: "button", class: "cm-mini", onclick: () => openProduct(r.id, ctx, { onChange: () => run(true) }) },
    h("span", { class: "cm-mini-img", style: r.image ? "" : `background:${gradient(r.id)}` }, r.image ? h("img", { src: r.image, alt: "", loading: "lazy" }) : null), h("b", { text: r.name }), h("small", { text: usd(r.price) }))))));
  paintChips(); await run(true);
}

// =====================================================================================================================
// MY PURCHASES (the buyer)
const STATUS = { paid: ["Paid", "accent"], delivered: ["Delivered", "ok"], refunded: ["Refunded", ""] };
function orderFlags(o) {
  const out = [];
  if (o.confirmedAt) out.push(pill("Confirmed", "ok"));
  if (o.refundState === "requested") out.push(pill("Refund requested", "warn"));
  if (o.refundState === "declined") out.push(pill("Refund declined", ""));
  if (o.dispute === "open") out.push(pill("With staff", "warn")); if (o.dispute === "resolved") out.push(pill("Dispute closed", ""));
  return out;
}
function copyBox(text, cx) {
  const code = /([A-Z0-9]{2,}-[A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text)?.[1];
  return h("div", { class: "cm-codebox" }, h("code", { text: code || text }), code ? btn("Copy", async () => { try { await navigator.clipboard.writeText(code); toastOf(cx)("Code copied."); } catch { toastOf(cx)("Copy it by hand: " + code); } }, "sm") : null);
}

export async function mountMyPurchases(el, ctx) {
  el.classList.add("cm");
  let tab = "orders", data = null;
  const root = h("div", { class: "cm-buyer" }), pane = h("div", { class: "cm-pane" });
  put(el, root);
  const refresh = async () => { try { data = await api("/api/biz/shop/orders"); } catch (e) { put(pane, failure(e.message, refresh)); return; } paint(); };
  const act = async (path, body, okText) => { try { const r = await api(path, body || {}); toastOf(ctx)(r.message || okText || "Done."); await refresh(); return r; } catch (e) { toastOf(ctx)(e.message); return null; } };

  function orderCard(o) {
    const [label, tone] = STATUS[o.status] || [o.status, ""];
    const cash = o.total, extra = [];
    if (o.salePct) extra.push(`Sale ${o.salePct}% off`); if (o.coupon) extra.push(`Coupon ${o.coupon} -${usd(o.couponOff)}`); if (o.credit) extra.push(`Store credit ${usd(o.credit)}`);
    const acts = [];
    if (o.can.confirm) acts.push(btn("Confirm delivery", () => confirmDialog({ title: `Confirm order #${o.id}`, text: `Tell ${o.company} you got ${o.name}. No money moves; after this you can no longer ask for a refund.`, label: "Yes, I got it", run: () => api(`/api/biz/shop/orders/${o.id}/confirm`, {}), then: refresh }, ctx), "primary"));
    if (o.can.review) acts.push(btn("Write a review", () => openProduct(o.productId, ctx, { onChange: refresh })));
    if (o.can.requestRefund) acts.push(btn("Request a refund", () => { const why = h("textarea", { class: "input", rows: 3, maxlength: 200, placeholder: "What went wrong? (optional)", "aria-label": "Reason" });
      openDialog({ title: `Refund for order #${o.id}`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: `${o.company} decides. If they accept, you get ${usd(o.total)} back in your in-game balance.` }), why),
        actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: async () => { const r = await api(`/api/biz/shop/orders/${o.id}/refund-request`, { reason: why.value }); toastOf(ctx)(r.message); await refresh(); } }] }); }));
    if (o.can.cancelRefund) acts.push(btn("Withdraw request", () => act(`/api/biz/shop/orders/${o.id}/refund-cancel`)));
    if (o.can.dispute) acts.push(btn("Report a problem", () => { const why = h("textarea", { class: "input", rows: 4, maxlength: 300, placeholder: "Tell staff what happened", "aria-label": "What happened" });
      openDialog({ title: `Report a problem with order #${o.id}`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: "Staff will look at this and can refund you. Use it when the company doesn't answer or doesn't deliver." }), why),
        actions: [{ label: "Cancel" }, { label: "Send to staff", kind: "danger", onClick: async () => { const r = await api(`/api/biz/shop/orders/${o.id}/dispute`, { reason: why.value }); toastOf(ctx)(r.message); await refresh(); } }] }); }, "danger"));
    if (o.can.reorder) acts.push(btn("Order again", () => openProduct(o.productId, ctx, { onChange: refresh })));
    return h("article", { class: "cm-order" },
      h("div", { class: "cm-order-top" }, h("div", { class: "cm-order-title" }, h("b", { text: `${o.name}${o.qty > 1 ? ` x ${o.qty}` : ""}` }), h("span", { class: "cm-sub", text: `${o.company} · order #${o.id} · ${fmtDate(o.paidAt || o.createdAt)}` })), h("b", { class: "cm-amt", text: o.credit && !cash ? `${usd(o.credit)} credit` : usd(cash) })),
      h("div", { class: "cm-pills" }, pill(label, tone), ...orderFlags(o)), extra.length ? h("p", { class: "cm-sub", text: extra.join(" · ") }) : null,
      o.deliveryNote ? (o.isGift ? copyBox(o.deliveryNote, ctx) : h("p", { class: "cm-delivery" }, h("b", { text: "From the seller: " }), o.deliveryNote)) : null,
      o.status === "paid" && !o.isGift ? h("p", { class: "cm-sub", text: "Waiting for the seller to deliver." }) : null,
      o.resolution ? h("p", { class: "cm-sub", text: `Note: ${o.resolution}` }) : null, acts.length ? h("div", { class: "cm-actions" }, ...acts) : null);
  }
  function ordersPane() {
    const prompts = data.prompts.map((p) => h("div", { class: "cm-order prompt" }, h("div", { class: "cm-order-top" }, h("div", { class: "cm-order-title" }, h("b", { text: `Time to reorder ${p.name}${p.qty > 1 ? ` x ${p.qty}` : ""}` }), h("span", { class: "cm-sub", text: `${p.company} · every ${p.every === "weekly" ? "week" : "month"} · ask expires in ${left(p.expiresAt)}` }))),
      h("div", { class: "cm-actions" }, btn("Approve and pay", async () => {
        try { const q = (await api(`/api/biz/shop/prompts/${p.id}`)).quote;
          confirmDialog({ title: `Reorder ${p.name}`, rows: [["Item", `${p.name}${p.qty > 1 ? ` x ${p.qty}` : ""}`], ["From", p.company], ...(q.salePct ? [["Sale", `${q.salePct}% off`]] : []), ["You pay now", usd(q.total), true]], warn: `${usd(q.total)} comes out of your in-game balance right now. The game server has to be online.`, label: `Pay ${usd(q.total)}`, run: () => api(`/api/biz/shop/prompts/${p.id}/approve`, { expectTotal: q.total }), then: refresh }, ctx);
        } catch (e) { toastOf(ctx)(e.message); } }, "primary"), btn("Skip this time", () => act(`/api/biz/shop/prompts/${p.id}/skip`)))));
    return h("div", { class: "cm-list" }, prompts.length ? h("section", {}, h("h3", { class: "cm-h3", text: "Waiting for your OK" }), h("div", { class: "cm-list" }, ...prompts)) : null,
      data.orders.length ? h("div", { class: "cm-list" }, ...data.orders.map(orderCard)) : empty("No purchases yet", "When you buy something from a company it shows up here, with its delivery and refund options."),
      !data.orders.length ? btn("Browse the Shop", () => ctx.go?.("#/shop"), "primary") : null);
  }
  function subsPane() {
    return data.subs.length ? h("div", { class: "cm-list" }, ...data.subs.map((s) => h("article", { class: "cm-order" }, h("div", { class: "cm-order-top" }, h("div", { class: "cm-order-title" }, h("b", { text: `${s.name}${s.qty > 1 ? ` x ${s.qty}` : ""}` }), h("span", { class: "cm-sub", text: `${s.company} · every ${s.every === "weekly" ? "week" : "month"} · next ask ${fmtDate(s.nextAt)}` })), pill(s.status === "paused" ? "Paused" : "Active", s.status === "paused" ? "warn" : "ok")),
      note("You're only asked, never charged automatically. Each reorder needs your tap."),
      h("div", { class: "cm-actions" }, s.status === "paused" ? btn("Resume", () => act(`/api/biz/shop/subs/${s.id}/resume`)) : btn("Pause", () => act(`/api/biz/shop/subs/${s.id}/pause`)),
        btn("Cancel", () => confirmDialog({ title: "Cancel repeat order", text: `You'll stop getting reminders for ${s.name}.`, label: "Cancel it", kind: "danger", run: () => api(`/api/biz/shop/subs/${s.id}/cancel`, {}), then: refresh }, ctx), "danger"))))) : empty("No repeat orders", "On products that can repeat, tick the box when you buy and we'll remind you each week or month.");
  }
  async function wishPane() {
    put(pane, skeleton(1, "cm-skel tall"));
    try { const r = await api("/api/biz/shop/wishlist"); put(pane, r.products.length ? grid(r.products.map((p) => productCard(p, ctx, { onChange: wishPane }))) : empty("Your wishlist is empty", "Tap the heart on a product to save it here. We'll tell you when it goes on sale.")); }
    catch (e) { put(pane, failure(e.message, wishPane)); }
  }
  async function quotesPane() {
    put(pane, skeleton(2));
    try {
      const r = await api("/api/biz/shop/threads");
      put(pane, r.threads.length ? h("div", { class: "cm-list" }, ...r.threads.map((t) => h("button", { type: "button", class: "cm-row", onclick: () => openThread(t.id, "buyer", ctx, quotesPane) },
        h("span", {}, h("b", { text: t.product || "Quote request" }), h("small", { text: `${t.company} · ${plural(t.count, "message")} · ${fmtDate(t.at)}` })), t.unread ? pill("New reply", "accent") : t.status === "closed" ? pill("Closed") : null))) : empty("No quote requests", "On a product, tap Request a quote to ask a company for a price."));
    } catch (e) { put(pane, failure(e.message, quotesPane)); }
  }
  function paint() {
    const waiting = data.prompts.length + data.orders.filter((o) => o.can.confirm).length;
    put(tabs, ...[["orders", "Orders", waiting], ["repeat", "Repeat orders", 0], ["wish", "Wishlist", 0], ["quotes", "Quotes", 0]].map(([k, label, n]) => h("button", { type: "button", role: "tab", class: "cm-tab", "aria-selected": String(tab === k), onclick: () => { tab = k; paint(); } }, label, n ? h("span", { class: "cm-count", text: String(n) }) : null)));
    if (tab === "orders") put(pane, ordersPane()); else if (tab === "repeat") put(pane, subsPane()); else if (tab === "wish") wishPane(); else quotesPane();
  }
  const tabs = h("div", { class: "cm-tabs", role: "tablist" });
  put(root, h("header", { class: "cm-feed-head" }, h("div", {}, h("h1", { text: "My purchases" }), h("p", { class: "cm-sub", text: "Your orders, repeat orders, saved items and quotes." }))), tabs, pane);
  put(pane, skeleton(3));
  await refresh();
}

// A quote conversation (both sides use this)
async function openThread(id, side, cx, then) {
  const box = h("div", { class: "cm-thread" }, skeleton(2));
  const dlg = openDialog({ title: "Quote request", body: box, actions: [{ label: "Close" }] });
  dlg.dialog.addEventListener("close", () => then?.());
  const msg = h("textarea", { class: "input", rows: 2, maxlength: 400, placeholder: "Write a reply", "aria-label": "Reply" });
  async function load() {
    let r; try { r = await api(`/api/biz/shop/threads/${id}`); } catch (e) { put(box, failure(e.message)); return; }
    dlg.dialog.querySelector(".dialog-head h2").textContent = r.thread.product || "Quote request";
    const open = r.thread.status === "open" && r.messages.length < r.max;
    put(box, h("p", { class: "cm-sub", text: `${r.side === "buyer" ? r.thread.company : `From ${r.thread.requester}`} · ${r.messages.length} of ${r.max} messages` }),
      h("div", { class: "cm-msgs" }, ...r.messages.map((m) => h("div", { class: `cm-msg ${m.side === r.side ? "mine" : ""}` }, h("small", { text: `${m.name} · ${fmtDateTime(m.at)}` }), h("p", { text: m.body })))),
      r.thread.status !== "open" ? note("This request is closed.") : !open ? note("This conversation is full. Start a new request if you need more.") : h("div", { class: "cm-reply-box" }, msg,
        h("div", { class: "cm-actions" }, btn("Send", async () => { try { await api(`/api/biz/shop/threads/${id}/reply`, { body: msg.value }); msg.value = ""; await load(); } catch (e) { toastOf(cx)(e.message); } }, "primary"),
          btn("Close request", async () => { try { await api(`/api/biz/shop/threads/${id}/close`, {}); await load(); } catch (e) { toastOf(cx)(e.message); } }))));
  }
  await load();
}

// =====================================================================================================================
// SELLER WORKSPACE
export async function mountCommerceAdmin(el, ctx) {
  el.classList.add("cm");
  const cid = ctx.company.id;
  let tab = "sales", ov = null;
  const root = h("div", { class: "cm-admin" }), pane = h("div", { class: "cm-pane" }), tabs = h("div", { class: "cm-tabs", role: "tablist" });
  put(el, root);
  const A = (p) => `/api/biz/commerce/${cid}/${p}`;
  const toast = toastOf(ctx);
  const act = async (path, body) => { try { const r = await api(path, body || {}); toast(r.message || "Done."); await refreshOv(); show(); return r; } catch (e) { toast(e.message); return null; } };

  async function refreshOv() { try { ov = await api(A("overview")); paintTabs(); } catch (e) { /* keeps the old counts */ } }
  const TABS = [["sales", "Sales", () => (ov?.counts.toDeliver || 0) + (ov?.counts.refunds || 0) + (ov?.counts.disputes || 0)], ["products", "Products & stock", () => ov?.counts.lowStock || 0], ["customers", "Customers", () => 0], ["promos", "Coupons & sales", () => 0], ["gift", "Gift cards", () => 0], ["quotes", "Quote requests", () => ov?.counts.quotes || 0], ["reports", "Reports", () => 0]];
  function paintTabs() { put(tabs, ...TABS.map(([k, label, count]) => h("button", { type: "button", role: "tab", class: "cm-tab", "aria-selected": String(tab === k), onclick: () => { tab = k; paintTabs(); show(); } }, label, count() ? h("span", { class: "cm-count", text: String(count()) }) : null))); }
  function show() {
    put(pane, skeleton(3));
    ({ sales: salesPane, products: productsPane, customers: customersPane, promos: promosPane, gift: giftPane, quotes: quotesPane, reports: reportsPane })[tab]();
  }
  const guard = (fn) => async () => { try { await fn(); } catch (e) { put(pane, failure(e.message, show)); } };

  // ----- Sales -----
  let filter = "todo";
  const salesPane = guard(async () => {
    const r = await api(A(`sales?status=${filter}`));
    const chips = h("div", { class: "cm-chips", role: "group", "aria-label": "Filter orders" }, ...[["todo", "To do"], ["all", "All"], ["delivered", "Delivered"], ["refunded", "Refunded"]].map(([k, l]) => h("button", { type: "button", class: "cm-chip", "aria-pressed": String(filter === k), onclick: () => { filter = k; show(); } }, l)));
    const feeNote = note(`Platform fee on store sales: ${ov?.feePct ?? 3}% (BIZ 3%, BIZ+ 2%, BIZ Pro+ 1%). It comes off what you're paid when an order is placed.`);
    put(pane, chips, r.sales.length ? h("div", { class: "cm-list" }, ...r.sales.map(sellerRow)) : empty(filter === "todo" ? "Nothing needs you" : "No orders yet", filter === "todo" ? "New orders, refund requests and disputes will appear here." : "When a player buys from your store, you'll see it here."), feeNote);
  });
  function sellerRow(o) {
    const [label, tone] = STATUS[o.status] || [o.status, ""];
    const acts = [];
    if (o.can.deliver) acts.push(btn("Mark delivered", () => { const n = h("input", { class: "input", maxlength: 200, placeholder: "Optional note, e.g. 'Left in the chest at spawn'", "aria-label": "Delivery note" });
      openDialog({ title: `Deliver order #${o.id}`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: `Tell ${o.buyer} you handed over ${o.name}. No money moves now; you were paid when they ordered.` }), n),
        actions: [{ label: "Cancel" }, { label: "Mark as delivered", kind: "primary", onClick: async () => { const r = await api(A(`sales/${o.id}/deliver`), { note: n.value }); toast(r.message); await refreshOv(); show(); } }] }); }, "primary"));
    if (o.can.answerRefund) {
      if (ov?.isFounder) acts.push(btn("Accept refund", () => refundDialog(o, "refund-accept")));
      acts.push(btn("Decline", () => { const n = h("input", { class: "input", maxlength: 200, placeholder: "Why? (optional)", "aria-label": "Reason" });
        openDialog({ title: `Decline refund on #${o.id}`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: `${o.buyer} can then ask staff to look at it.` }), n), actions: [{ label: "Cancel" }, { label: "Decline", kind: "danger", onClick: async () => { const r = await api(A(`sales/${o.id}/refund-decline`), { note: n.value }); toast(r.message); await refreshOv(); show(); } }] }); }));
    } else if (o.can.refund && ov?.isFounder) acts.push(btn("Refund", () => refundDialog(o, "refund")));
    if (o.can.dispute) acts.push(btn("Flag to staff", () => { const n = h("textarea", { class: "input", rows: 3, maxlength: 300, placeholder: "What happened?", "aria-label": "What happened" });
      openDialog({ title: `Flag order #${o.id} to staff`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: "Staff will look at it and decide. Use it for abuse or a dispute you can't settle." }), n), actions: [{ label: "Cancel" }, { label: "Send to staff", kind: "danger", onClick: async () => { const r = await api(A(`sales/${o.id}/dispute`), { reason: n.value }); toast(r.message); await refreshOv(); show(); } }] }); }, "danger"));
    return h("article", { class: "cm-order" },
      h("div", { class: "cm-order-top" }, h("div", { class: "cm-order-title" }, h("b", { text: `${o.name}${o.qty > 1 ? ` x ${o.qty}` : ""}` }), h("span", { class: "cm-sub", text: `#${o.id} · ${o.buyer} · ${fmtDateTime(o.paidAt || o.createdAt)}` })), h("div", { class: "cm-amt-col" }, h("b", { class: "cm-amt", text: usd(o.total + o.credit) }), h("small", { text: `you get ${usd(o.net)}` }))),
      h("div", { class: "cm-pills" }, pill(label, tone), ...orderFlags(o), o.isGift ? pill("Gift card") : null),
      o.note_from_buyer ? h("p", { class: "cm-delivery" }, h("b", { text: "Buyer's note: " }), o.note_from_buyer) : null, o.refundReason ? h("p", { class: "cm-delivery" }, h("b", { text: "Refund reason: " }), o.refundReason) : null,
      o.disputeNote ? h("p", { class: "cm-delivery" }, h("b", { text: "Dispute: " }), o.disputeNote) : null, acts.length ? h("div", { class: "cm-actions" }, ...acts) : null);
  }
  function refundDialog(o, action) {
    confirmDialog({ title: `Refund order #${o.id}`, text: `${o.buyer} gets ${usd(o.total)} back in their in-game balance. ${o.credit ? `${usd(o.credit)} of store credit goes back on their gift card. ` : ""}`,
      rows: [["Buyer", o.buyer], ["Item", `${o.name}${o.qty > 1 ? ` x ${o.qty}` : ""}`], ["Taken from you", usd(o.net), true], ["Platform fee returned", usd(o.fee)]], warn: "The money is taken from your in-game balance right now. The game server has to be online, and you need enough money. Stock comes back.", label: `Refund ${usd(o.total)}`, kind: "danger",
      run: () => api(A(`sales/${o.id}/${action}`), {}), then: async () => { await refreshOv(); show(); } }, ctx);
  }

  // ----- Customers: everyone who bought, from real orders -----
  let custSort = "recent", custFilter = "all";
  const TAGS = { regular: ["Regular", "ok"], new: ["New", "accent"], away: ["Hasn't been back", "warn"] };
  const customersPane = guard(async () => {
    const r = await api(A("customers"));
    const st = r.stats;
    const tiles = h("div", { class: "cm-cust-stats" }, ...[["Customers", String(st.customers)], ["Came back", `${st.repeatPct}%`], ["Average spent", usd(st.avgSpent)], ["Regulars", String(st.regulars)]]
      .map(([l, v]) => h("div", { class: "cm-cust-stat" }, h("small", { text: l }), h("b", { text: v }))));
    const chips = h("div", { class: "cm-chips", role: "group", "aria-label": "Show customers" }, ...[["all", "All"], ["regular", "Regulars"], ["new", "New"], ["away", "Haven't been back"]]
      .map(([k, l]) => h("button", { type: "button", class: "cm-chip", "aria-pressed": String(custFilter === k), text: l, onclick: () => { custFilter = k; show(); } })));
    const sort = select([["recent", "Most recent"], ["spent", "Spent the most"], ["orders", "Most orders"]], custSort);
    sort.setAttribute("aria-label", "Sort customers"); sort.addEventListener("change", () => { custSort = sort.value; show(); });
    let list = r.customers.filter((c) => custFilter === "all" || c.tag === custFilter);
    if (custSort === "spent") list = [...list].sort((a, b) => b.spent - a.spent);
    else if (custSort === "orders") list = [...list].sort((a, b) => b.orders - a.orders || b.spent - a.spent);
    const rows = list.map((c) => h("div", { class: "cm-row static cm-cust" },
      h("a", { class: "cm-cust-who", href: `#/in/${encodeURIComponent(c.xuid)}` }, h("b", { text: c.name }),
        h("small", { text: `${c.orders} ${c.orders === 1 ? "order" : "orders"} · ${usd(c.spent)} · last ${fmtDate(c.lastAt)}${c.lastProduct ? ` (${c.lastProduct})` : ""}` })),
      h("span", { class: "cm-inline" }, c.tag ? pill(...TAGS[c.tag]) : null,
        c.canCoupon ? btn("Send a coupon", () => couponFor(c), "sm") : pill("Coupon sent this week"))));
    put(pane, r.customers.length ? tiles : null,
      h("div", { class: "cm-head" }, h("h3", { text: "Customers" }), r.customers.length ? sort : null),
      r.customers.length ? chips : null,
      rows.length ? h("div", { class: "cm-list" }, ...rows) : empty(r.customers.length ? "Nobody here" : "No customers yet", r.customers.length ? "Try another filter." : "Everyone who buys from your store shows up here, with what they bought and how much they spent."),
      note("Regulars ordered 3 or more times in the last 30 days. New customers ordered for the first time in the last 2 weeks. A coupon you send works once, only for that customer."));
  });
  function couponFor(c) {
    const kind = select([["percent", "Percent off"], ["fixed", "Dollars off"]], "percent"), value = input({ inputmode: "decimal", value: "10" }), days = select([["7", "7 days"], ["14", "14 days"], ["30", "30 days"]], "14");
    const msg = input({ maxlength: 120, placeholder: "Thanks for shopping with us! (optional)" });
    openDialog({ title: `Send ${c.name} a coupon`, body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: `${c.name} gets a notification with a code only they can use, once.` }),
      h("div", { class: "cm-grid2" }, labelled("Type", kind), labelled("Amount (percent, or $)", value)), labelled("Works for", days), labelled("Message", msg)),
      actions: [{ label: "Cancel" }, { label: "Send coupon", kind: "primary", onClick: async () => {
        const v = kind.value === "fixed" ? cents(value.value) : Math.round(Number(value.value));
        const r = await api(A(`customers/${encodeURIComponent(c.xuid)}/coupon`), { kind: kind.value, value: v, days: Number(days.value), note: msg.value });
        toast(r.message); show();
      } }] });
  }

  // ----- Products & stock -----
  const productsPane = guard(async () => {
    const r = await api(A("products"));
    const add = btn("Add a product", () => { const name = input({ maxlength: 40, placeholder: "e.g. Diamond pickaxe" }), price = input({ inputmode: "decimal", placeholder: "12.50" }), nt = input({ maxlength: 80, placeholder: "Short line (optional)" });
      openDialog({ title: "Add a product", body: h("div", { class: "cm-form" }, labelled("Name", name), labelled("Price (in-game $)", price, "At least $1.00 to be sold in the store."), labelled("Short line", nt)),
        actions: [{ label: "Cancel" }, { label: "Add", kind: "primary", onClick: async () => { const res = await api(`/api/stocks/${cid}/products`, { name: name.value, price: cents(price.value), note: nt.value }); toast(res.message); show(); } }] }); }, "primary");
    put(pane, h("div", { class: "cm-head" }, h("h3", { text: "Your products" }), add),
      r.products.length ? h("div", { class: "cm-list" }, ...r.products.map((p) => productRow(p, r))) : empty("No products yet", "Add a product, then give it a picture and a stock count."),
      note("Players only see products priced at $1.00 or more and switched on for sale."));
  });
  function productRow(p, r) {
    const img = p.images[0]?.url;
    const state = !p.listed ? pill("Hidden", "warn") : p.stock === 0 ? pill("Sold out", "bad") : p.stock != null && p.stock <= p.lowAt ? pill(`Low: ${p.stock} left`, "warn") : pill("For sale", "ok");
    return h("article", { class: "cm-prow" }, h("div", { class: "cm-mini-img big", style: img ? "" : `background:${gradient(p.id)}` }, img ? h("img", { src: img, alt: "", loading: "lazy" }) : null),
      h("div", { class: "cm-prow-main" }, h("b", { text: p.name }), h("span", { class: "cm-sub", text: `${usd(p.price)} · ${p.stock == null ? "unlimited stock" : `${p.stock} in stock`} · ${p.sold} sold · ${p.hearts} saved` }), h("div", { class: "cm-pills" }, state, p.isGift ? pill("Gift card") : null, p.repeat ? pill(p.repeat === "weekly" ? "Repeats weekly" : "Repeats monthly") : null)),
      btn("Edit", () => editProduct(p, r)));
  }
  function editProduct(p, r) {
    let images = p.images.map((i) => ({ ...i }));
    const kind = select([["product", "Product"], ["service", "Service"]], p.kind), cat = select([["", "No category"], ...r.categories.map((c) => [c, c])], p.category);
    const desc = h("textarea", { class: "input", rows: 3, maxlength: 600, "aria-label": "Description" }, p.description);
    const unlimited = h("input", { type: "checkbox", checked: p.stock == null }), stock = input({ type: "number", min: "0", max: "100000", value: String(p.stock ?? 10), inputmode: "numeric" }), low = input({ type: "number", min: "0", max: "1000", value: String(p.lowAt), inputmode: "numeric" });
    const repeat = select([["", "One time only"], ["weekly", "Can repeat weekly"], ["monthly", "Can repeat monthly"]], p.repeat);
    const gift = h("input", { type: "checkbox", checked: p.isGift }), giftVal = input({ inputmode: "decimal", value: p.giftValue ? String(p.giftValue / 100) : "25", placeholder: "25.00" });
    const listed = h("input", { type: "checkbox", checked: p.listed }), quotes = h("input", { type: "checkbox", checked: p.quotes });
    const pics = h("div", { class: "cm-pics" });
    const paintPics = () => put(pics, ...images.map((im, i) => h("div", { class: "cm-pic" }, h("img", { src: im.url, alt: "" }), h("button", { type: "button", "aria-label": "Remove picture", onclick: () => { images.splice(i, 1); paintPics(); } }, "×"), i > 0 ? h("button", { type: "button", class: "first", "aria-label": "Make this the main picture", onclick: () => { images.unshift(...images.splice(i, 1)); paintPics(); } }, "★") : null)),
      images.length < 6 ? h("button", { type: "button", class: "cm-addpic", onclick: async () => { try { const im = await pickImage({ maxEdge: 1200 }); if (im) { images.push({ id: im.id, url: im.url }); paintPics(); } } catch (e) { toast(e.message); } } }, "+ Picture") : null);
    paintPics();
    const sync = () => { stock.disabled = unlimited.checked; giftVal.closest(".cm-fl").hidden = !gift.checked; };
    unlimited.addEventListener("change", sync); gift.addEventListener("change", sync);
    const body = h("div", { class: "cm-form" }, h("div", { class: "cm-pics-wrap" }, h("span", { class: "cm-fl-t", text: "Pictures (the first one is the main picture)" }), pics),
      h("div", { class: "cm-grid2" }, labelled("Type", kind), labelled("Category", cat)), labelled("Description", desc),
      h("div", { class: "cm-grid2" }, h("div", { class: "cm-fl" }, h("span", { text: "Stock" }), h("label", { class: "cm-check" }, unlimited, " Unlimited"), stock), labelled("Tell me when it's at", low, "You're told once when stock gets this low.")),
      labelled("Repeat orders", repeat, "Buyers can opt in. They approve every order; nothing is charged automatically."),
      h("label", { class: "cm-check" }, gift, " This is a gift card (store credit)"), labelled("Gift card value (in-game $)", giftVal, "The buyer gets a code worth this much, only usable in your store."),
      h("label", { class: "cm-check" }, listed, " For sale in the store"), h("label", { class: "cm-check" }, quotes, " Allow quote requests"));
    sync();
    openDialog({ title: p.name, body, actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
      const res = await api(A(`products/${p.id}`), { kind: kind.value, category: cat.value, description: desc.value, stock: unlimited.checked ? null : Number(stock.value), lowAt: Number(low.value), repeat: repeat.value || null, isGift: gift.checked, giftValue: gift.checked ? cents(giftVal.value) : 0, listed: listed.checked, quotes: quotes.checked, images: images.map((i) => i.id) });
      toast(res.message); await refreshOv(); show(); } }] });
  }

  // ----- Coupons & sales -----
  const promosPane = guard(async () => {
    const [cp, pr, pd] = await Promise.all([api(A("coupons")), api(A("promos")), api(A("products"))]);
    const newCoupon = btn("New coupon", () => {
      const code = input({ maxlength: 20, placeholder: "WELCOME10", autocapitalize: "characters" }), kind = select([["percent", "Percent off (5 to 50)"], ["fixed", "Fixed amount off"]], "percent"), val = input({ inputmode: "decimal", value: "10" });
      const maxU = input({ type: "number", min: "1", placeholder: "Unlimited", inputmode: "numeric" }), days = input({ type: "number", min: "1", max: "365", placeholder: "Never", inputmode: "numeric" }), prod = select([["", "Whole store"], ...pd.products.map((p) => [p.id, p.name])], "");
      openDialog({ title: "New coupon", body: h("div", { class: "cm-form" }, labelled("Code", code, "3 to 20 letters or numbers. Each player can use it once."), h("div", { class: "cm-grid2" }, labelled("Type", kind), labelled("Value", val, "A percent, or dollars")),
        h("div", { class: "cm-grid2" }, labelled("Max uses", maxU), labelled("Expires in (days)", days)), labelled("Works on", prod)),
        actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", onClick: async () => { const fixed = kind.value === "fixed"; const r = await api(A("coupons"), { code: code.value, kind: kind.value, value: fixed ? cents(val.value) : Number(val.value), maxUses: maxU.value || null, days: days.value || null, productId: prod.value || null }); toast(r.message); show(); } }] });
    }, "primary");
    const newSale = btn("Schedule a sale", () => {
      const name = input({ maxlength: 40, placeholder: "Weekend sale" }), pct = input({ type: "number", min: "5", max: "70", value: "20", inputmode: "numeric" });
      const pad = (n) => String(n).padStart(2, "0"); const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const s = input({ type: "datetime-local", value: local(new Date(Date.now() + 60000)) }), e = input({ type: "datetime-local", value: local(new Date(Date.now() + 3 * 864e5)) });
      const boxes = pd.products.filter((p) => !p.isGift).map((p) => ({ p, c: h("input", { type: "checkbox" }) }));
      openDialog({ title: "Schedule a sale", body: h("div", { class: "cm-form" }, labelled("Name", name), labelled("Percent off (5 to 70)", pct), h("div", { class: "cm-grid2" }, labelled("Starts", s), labelled("Ends", e)),
        h("div", { class: "cm-fl" }, h("span", { text: "Products on sale" }), h("div", { class: "cm-checks" }, ...boxes.map(({ p, c }) => h("label", { class: "cm-check" }, c, ` ${p.name} (${usd(p.price)})`)))), note("Buyers see the old price crossed out and a Sale badge. The sale price is worked out on our side.")),
        actions: [{ label: "Cancel" }, { label: "Schedule", kind: "primary", onClick: async () => { const r = await api(A("promos"), { name: name.value, pct: Number(pct.value), startsAt: new Date(s.value).toISOString(), endsAt: new Date(e.value).toISOString(), productIds: boxes.filter((b) => b.c.checked).map((b) => b.p.id) }); toast(r.message); show(); } }] });
    }, "primary");
    const couponRows = cp.coupons.map((k) => h("div", { class: "cm-row static" }, h("span", {}, h("b", { class: "cm-code", text: k.code }), h("small", { text: `${k.kind === "percent" ? `${k.value}% off` : `${usd(k.value)} off`} · ${k.product || "whole store"}${k.forOne ? " · for one customer" : ""} · used ${k.used}${k.maxUses ? ` of ${k.maxUses}` : ""}${k.expiresAt ? ` · ends ${fmtDate(k.expiresAt)}` : ""}` })),
      k.active ? btn("Switch off", () => act(A(`coupons/${k.id}/off`)), "sm") : pill("Off")));
    const stateTone = { live: "ok", scheduled: "accent", ended: "", off: "" };
    const promoRows = pr.promos.map((p) => h("div", { class: "cm-row static" }, h("span", {}, h("b", { text: `${p.name || "Sale"}: ${p.pct}% off` }), h("small", { text: `${p.products || "—"} · ${fmtDate(p.startsAt)} to ${fmtDate(p.endsAt)}` })), p.state === "live" || p.state === "scheduled" ? h("span", { class: "cm-inline" }, pill(p.state === "live" ? "Live" : "Scheduled", stateTone[p.state]), btn("Cancel", () => act(A(`promos/${p.id}/off`)), "sm")) : pill(p.state === "off" ? "Cancelled" : "Ended")));
    put(pane, h("section", {}, h("div", { class: "cm-head" }, h("h3", { text: "Coupons" }), newCoupon), couponRows.length ? h("div", { class: "cm-list" }, ...couponRows) : empty("No coupons yet", "Coupons let you thank new customers. Each player can use one once.")),
      h("section", {}, h("div", { class: "cm-head" }, h("h3", { text: "Sales" }), newSale), promoRows.length ? h("div", { class: "cm-list" }, ...promoRows) : empty("No sales scheduled", "Schedule a percent-off sale on chosen products for a time window.")));
  });

  // ----- Gift cards -----
  const giftPane = guard(async () => {
    if (!ov.isFounder) { put(pane, empty("Founder only", "Gift cards are issued by the Founder. Mark a product as a gift card in Products & stock to sell them.")); return; }
    const r = await api(A("gift-cards"));
    const make = btn("Make a gift card", () => { const amt = input({ inputmode: "decimal", placeholder: "25.00" }), nt = input({ maxlength: 60, placeholder: "e.g. Giveaway prize" });
      openDialog({ title: "Make a gift card", body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: "A free store credit code, for a prize or an apology. It only works in your store. To sell cards for money, mark a product as a gift card." }), labelled("Value (in-game $)", amt), labelled("Note", nt)),
        actions: [{ label: "Cancel" }, { label: "Make it", kind: "primary", onClick: async () => { const res = await api(A("gift-cards"), { amount: cents(amt.value), note: nt.value }); toast(res.message); show(); setTimeout(() => openDialog({ title: "Your gift card", body: h("div", { class: "cm-form" }, h("p", { class: "cm-sub", text: "Give this code to the player. Keep a note of it; you can find it in this list too." }), copyBox(res.code, ctx)), actions: [{ label: "Done", kind: "primary" }] }), 50); } }] }); }, "primary");
    put(pane, h("div", { class: "cm-head" }, h("h3", { text: "Gift cards" }), make), note(`Store credit still out there: ${usd(r.owed)}. When players spend it, you aren't paid again, because you were paid when it was sold.`),
      r.cards.length ? h("div", { class: "cm-list" }, ...r.cards.map((g) => h("div", { class: "cm-row static" }, h("span", {}, h("b", { class: "cm-code", text: g.code }), h("small", { text: `${usd(g.balance)} of ${usd(g.initial)} left · ${g.sold ? `sold to ${g.issuedBy}` : `free${g.note ? `: ${g.note}` : ""}`} · ${fmtDate(g.at)}` })),
        g.status === "void" ? pill("Voided") : g.balance === 0 ? pill("Used up") : !g.sold ? btn("Switch off", () => act(A(`gift-cards/${g.id}/void`)), "sm") : pill("Active", "ok")))) : empty("No gift cards yet"));
  });

  // ----- Quote requests -----
  const quotesPane = guard(async () => {
    const r = await api(A("threads"));
    put(pane, r.threads.length ? h("div", { class: "cm-list" }, ...r.threads.map((t) => h("button", { type: "button", class: "cm-row", onclick: () => openThread(t.id, "seller", ctx, async () => { await refreshOv(); show(); }) },
      h("span", {}, h("b", { text: `${t.requester}: ${t.product || "Quote request"}` }), h("small", { text: `${plural(t.count, "message")} · ${fmtDate(t.at)}` })), t.unread ? pill("New", "accent") : t.status === "closed" ? pill("Closed") : null))) : empty("No quote requests", "Players can ask for a price on any product. Their requests land here."));
  });

  // ----- Reports -----
  let days = 30;
  const reportsPane = guard(async () => {
    const r = await api(A(`report?days=${days}`));
    const chips = h("div", { class: "cm-chips", role: "group", "aria-label": "Period" }, ...[7, 30, 90].map((d) => h("button", { type: "button", class: "cm-chip", "aria-pressed": String(days === d), onclick: () => { days = d; show(); } }, `${d} days`)),
      h("a", { class: "cm-btn", href: A(`export.csv?days=${Math.max(days, 90)}`), download: "" }, "Export CSV"));
    put(pane, chips, h("div", { class: "cm-stats" }, stat("You earned", usd(r.net), `from ${plural(r.orders, "order")}`), stat("Customers paid", usd(r.cash + r.credit), r.credit ? `incl. ${usd(r.credit)} store credit` : "in cash"), stat("Platform fees", usd(r.fees), `${ov.feePct}% of cash sales`), stat("Refunded", usd(r.refunded), plural(r.refunds, "refund"))),
      h("section", { class: "cm-card-flat" }, h("h3", { text: "Daily earnings" }), chart(r.series)),
      h("section", { class: "cm-card-flat" }, h("h3", { text: "Top products" }), r.top.length ? h("div", { class: "cm-list" }, ...r.top.map((t) => h("div", { class: "cm-row static" }, h("span", {}, h("b", { text: t.name }), h("small", { text: `${plural(t.units, "unit")} · ${plural(t.orders, "order")}` })), h("b", { text: usd(t.net) })))) : empty("No sales in this period")));
  });
  function chart(series) {
    const max = Math.max(1, ...series.map((s) => s.net)), W = 600, H = 150, bw = W / series.length;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H + 18}`); svg.setAttribute("class", "cm-chart"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `Daily earnings, ${usd(series.reduce((a, s) => a + s.net, 0))} in total`);
    series.forEach((s, i) => {
      const hh = Math.max(s.net ? 3 : 1, (s.net / max) * (H - 8)), r = document.createElementNS(NS, "rect");
      r.setAttribute("x", String(i * bw + Math.min(2, bw * 0.15))); r.setAttribute("y", String(H - hh)); r.setAttribute("width", String(Math.max(1, bw - Math.min(4, bw * 0.3)))); r.setAttribute("height", String(hh)); r.setAttribute("rx", "2"); r.setAttribute("class", s.net ? "on" : "off");
      const t = document.createElementNS(NS, "title"); t.textContent = `${fmtDate(s.day)}: ${usd(s.net)} from ${plural(s.orders, "order")}`; r.append(t); svg.append(r);
    });
    for (const [i, anchor] of [[0, "start"], [Math.floor(series.length / 2), "middle"], [series.length - 1, "end"]]) { const tx = document.createElementNS(NS, "text"); tx.setAttribute("x", String(anchor === "start" ? 0 : anchor === "end" ? W : W / 2)); tx.setAttribute("y", String(H + 14)); tx.setAttribute("text-anchor", anchor); tx.setAttribute("class", "ax"); tx.textContent = fmtDate(series[i].day); svg.append(tx); }
    return svg;
  }

  put(root, h("header", { class: "cm-head" }, h("div", {}, h("h3", { class: "cm-h2", text: "Store" }), h("p", { class: "cm-sub", text: "Orders from players, your products and stock, coupons, gift cards and reports." }))), tabs, pane);
  put(pane, skeleton(3));
  try { ov = await api(A("overview")); } catch (e) { put(pane, failure(e.message, () => mountCommerceAdmin(el, ctx))); paintTabs(); return; }
  if (ov.counts.toDeliver + ov.counts.refunds + ov.counts.disputes === 0) filter = "all";
  paintTabs(); show();
}
