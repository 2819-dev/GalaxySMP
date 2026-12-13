// Galaxy Business monetization (the screens for src/routes/bizmonetize.js). The server decides everything; this only shows it.
//   Tip jar            mountTipJar(el, { toXuid | companyId })        tipButton({ toXuid | companyId, name, label, onDone })
//   Sponsored spots    mountSponsoredBuy(el, ctx)                      sponsoredStrip(el, { slot })
//   Affiliate links    mountAffiliate(el, ctx)                         captureRef() / storedRef() / claimStoredRef()
//   Product add-ons    mountProductAddons(el, { company, productId? })  (pay what you want, limited editions)
//   Sell by the hour   mountBookings(el, { toXuid? })                  mountBookingSetup(el, ctx)
//   Share gifts        mountShareGifts(el, ctx)                        giftButton({ companyId, ticker, shares, onDone })
//   Payroll calendar   mountPayrollCalendar(el, { company })
//   Extras shop        mountExtrasShop(el, ctx)
// Every mount returns a stop function. Every money action shows exactly what will happen and asks first.
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";

function ensureCss() {
  if (document.querySelector("link[data-mz]")) return;
  const l = h("link", { rel: "stylesheet", href: "/biz/monetize.css" });
  l.dataset.mz = "1";
  document.head.append(l);
}
let uidN = 0;
const uid = (p) => `mz-${p}-${++uidN}`;
const E = (tag, cls, ...kids) => h(tag, { class: cls }, ...kids);
const T = (tag, cls, text) => h(tag, { class: cls, text });
const chip = (text, cls = "") => T("span", `mz-chip ${cls}`.trim(), text);
const empty = (text) => T("p", "mz-empty", text);
const fine = (text) => T("p", "mz-fine", text);
const initial = (n) => h("span", { class: "mz-face", "aria-hidden": "true", text: String(n || "?").charAt(0).toUpperCase() });
const cents = (v) => Math.round(Number(String(v).replace(/[^0-9.]/g, "")) * 100) || 0;           // "$12.50" -> 1250
const dollarsText = (c) => (Number(c) / 100).toFixed(2).replace(/\.00$/, "");
const when = (iso, tz) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });
const dayName = (iso) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const timeOnly = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const left = (iso) => { const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000); if (m <= 0) return "ended"; if (m < 60) return `${m} min left`; if (m < 2880) return `${Math.round(m / 60)} h left`; return `${Math.round(m / 1440)} days left`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const asText = (e) => (e && e.message) || "Something went wrong. Try again in a moment.";

const SVG = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids.flat()) if (k) e.append(k);
  return e;
}

// A small root that shows loading, errors with a retry, and then the content.
function shell(el, cls = "") {
  ensureCss();
  const root = E("div", `mz ${cls}`.trim());
  el.append(root);
  const state = { gone: false };
  const loading = () => root.replaceChildren(E("div", "mz-skel", E("i"), E("i"), E("i")));
  const fail = (e, retry) => root.replaceChildren(E("div", "mz-note bad", T("b", "", "This isn't available right now."), T("span", "", asText(e)), retry ? h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: retry }) : null));
  const stop = () => { state.gone = true; root.remove(); };
  return { root, state, loading, fail, stop };
}

// "Are you sure" with exactly what will happen. Resolves through onConfirm (return false to stay open).
function confirmDialog({ title, lines, confirm, kind = "primary", onConfirm, extra = null }) {
  openDialog({
    title,
    body: E("div", "form", ...lines.map((t) => T("p", "mz-line", t)), extra),
    actions: [{ label: "Cancel" }, { label: confirm, kind, onClick: onConfirm }],
  });
}
const bigMoney = (c) => h("span", { class: "mz-money", title: moneyExact(c), text: money(c) });
// $ input that shows dollars and gives cents
function dollarInput(id, value, { min = 0, max = null, placeholder = "0.00" } = {}) {
  const i = h("input", { class: "input mz-dollar", id, inputmode: "decimal", autocomplete: "off", placeholder, value: value ? dollarsText(value) : "", "aria-label": "Amount in dollars" });
  return { el: i, cents: () => cents(i.value), min, max };
}
const segmented = (opts, value, onPick) => {
  const wrap = E("div", "mz-seg", ...opts.map(([k, label]) => h("button", { type: "button", class: `mz-pill${String(k) === String(value) ? " on" : ""}`, "aria-pressed": String(k) === String(value), text: label, onclick: () => onPick(k) })));
  return wrap;
};

// ---------------------------------------------------------------------------------------------------------------------
// Invite links: the page keeps ?ref= for later and sends it when the first purchase happens.
// ---------------------------------------------------------------------------------------------------------------------
const REF_KEY = "biz.ref";
export function captureRef() {
  try {
    const sp = new URLSearchParams(location.search), hp = new URLSearchParams((location.hash.split("?")[1] || ""));
    const code = String(sp.get("ref") || hp.get("ref") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    if (code && !localStorage.getItem(REF_KEY)) localStorage.setItem(REF_KEY, code);   // the first link wins
  } catch { /* storage can be blocked */ }
}
export function storedRef() { try { return localStorage.getItem(REF_KEY) || ""; } catch { return ""; } }
// Tell the server about the stored invite once (call it after the person signs in). Quietly does nothing if there isn't one.
export async function claimStoredRef() {
  const code = storedRef();
  if (!code) return null;
  try { const r = await postJson("/api/biz/affiliate/claim", { code }); if (r.locked) { try { localStorage.removeItem(REF_KEY); } catch { /* ok */ } } return r; }
  catch (e) { if (/isn't valid|own invite/i.test(asText(e))) { try { localStorage.removeItem(REF_KEY); } catch { /* ok */ } } return null; }
}
captureRef();

// =====================================================================================================================
// 1. TIP JAR
// =====================================================================================================================
const tipQuery = (t) => (t.companyId ? `companyId=${encodeURIComponent(t.companyId)}` : `toXuid=${encodeURIComponent(t.toXuid)}`);

function openTipDialog(t, info, onDone) {
  const rules = info.rules;
  let amount = rules.presets[1] ?? 500;
  const custom = dollarInput(uid("tip"), 0, { placeholder: "Other" });
  const msg = h("textarea", { class: "input", id: uid("msg"), maxlength: rules.messageMax, rows: 3, placeholder: "Add a thank-you note (optional)" });
  const hide = h("input", { type: "checkbox", id: uid("hide") });
  const count = T("span", "mz-fine", `0 / ${rules.messageMax}`);
  const sum = T("p", "mz-sum", "");
  const chips = E("div", "mz-seg");
  const current = () => (custom.el.value.trim() ? custom.cents() : amount);
  const redraw = () => {
    chips.replaceChildren(...rules.presets.map((p) => h("button", { type: "button", class: `mz-pill${!custom.el.value.trim() && amount === p ? " on" : ""}`, text: money(p), onclick: () => { amount = p; custom.el.value = ""; redraw(); } })));
    const c = current(), fee = Math.floor((c * info.feePct) / 100);
    if (c < rules.min || c > rules.max) sum.textContent = `Choose between ${money(rules.min)} and ${money(rules.max)}.`;
    else sum.textContent = `You pay ${moneyExact(c)}. ${info.to.name} receives ${moneyExact(c - fee)}${fee ? ` after the ${info.feePct}% fee` : " (no fee: they have BIZ Pro+)"}.`;
  };
  custom.el.addEventListener("input", redraw);
  msg.addEventListener("input", () => { count.textContent = `${msg.value.length} / ${rules.messageMax}`; });
  redraw();
  openDialog({
    title: `Tip ${info.to.companyName || info.to.name}`,
    body: E("div", "form", chips, field("Or a different amount (in dollars)", custom.el, `From ${money(rules.min)} to ${money(rules.max)}.`), field("Message", msg), count,
      h("label", { class: "mz-check", for: hide.id }, hide, T("span", "", "Hide the amount on their profile")), sum),
    actions: [{ label: "Cancel" }, { label: "Send tip", kind: "primary", onClick: async () => {
      const c = current();
      if (c < rules.min || c > rules.max) throw new Error(`Choose between ${money(rules.min)} and ${money(rules.max)}.`);
      const r = await postJson("/api/biz/tips", { ...(t.companyId ? { companyId: t.companyId } : { toXuid: t.toXuid }), cents: c, message: msg.value, hideAmount: hide.checked });
      toastMsg(r.message);
      onDone?.();
    } }],
  });
}
let toastMsg = (m) => { try { console.log(m); } catch { /* ok */ } };
async function startTip(t, onDone) {
  try {
    const info = await getJson(`/api/biz/tips?${tipQuery(t)}`);
    if (!info.canTip) return toastMsg("You can't tip yourself.");
    openTipDialog(t, info, onDone);
  } catch (e) { toastMsg(asText(e)); }
}
export function tipButton({ toXuid, companyId, name = "", label = "Send a tip", onDone, toast } = {}) {
  ensureCss();
  if (toast) toastMsg = toast;
  return h("button", { type: "button", class: "btn btn-secondary mz-tipbtn", "aria-label": name ? `Tip ${name}` : "Send a tip", text: label, onclick: () => startTip({ toXuid, companyId }, onDone) });
}

export function mountTipJar(el, ctx = {}) {
  const s = shell(el, "mz-tips");
  if (ctx.toast) toastMsg = ctx.toast;
  const target = { toXuid: ctx.toXuid, companyId: ctx.companyId };
  async function load() {
    s.loading();
    let d;
    try { d = await getJson(`/api/biz/tips?${tipQuery(target)}`); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    const own = !d.canTip && d.total != null;
    const head = E("div", "mz-head",
      E("div", "", T("h3", "mz-h", "Tip jar"), fine(d.count ? `${plural(d.count, "tip")}${own ? `, ${money(d.total)} received` : ""}` : "Say thanks with a tip.")),
      d.canTip ? tipButton({ ...target, name: d.to.name, label: "Send a tip", onDone: load }) : null);
    const list = d.tips.length ? E("div", "mz-list", ...d.tips.map((t) => E("div", "mz-tip",
      initial(t.from),
      E("div", "mz-tip-main",
        E("div", "mz-tip-top", T("b", "", t.from), t.amount != null ? h("span", { class: "mz-chip accent mz-money", text: money(t.amount), title: moneyExact(t.amount) }) : chip("Amount hidden"), T("small", "mz-fine", dayName(t.at))),
        t.message ? T("p", "mz-quote", t.message) : null,
        t.reply ? E("div", "mz-reply", T("b", "", `${d.to.name}:`), T("span", "", ` ${t.reply}`)) : null,
        E("div", "mz-tip-act",
          t.canReply ? h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Say thanks", onclick: () => replyDialog(t, load) }) : null,
          t.canHide ? h("button", { type: "button", class: "mz-link", text: t.hidden ? "Show amount" : "Hide amount", onclick: async () => { try { await postJson(`/api/biz/tips/${t.id}/hide`, { hidden: !t.hidden }); load(); } catch (e) { toastMsg(asText(e)); } } }) : null)))))
      : empty(own ? "No tips yet. Share your profile and they will show up here." : "No tips yet. Be the first to say thanks.");
    s.root.replaceChildren(head, list);
  }
  function replyDialog(t, done) {
    const box = h("textarea", { class: "input", id: uid("reply"), maxlength: 140, rows: 3, placeholder: "Thanks so much!" });
    openDialog({ title: `Thank ${t.from}`, body: E("div", "form", field("Your reply", box, "You can reply once. Everyone who opens your profile can read it.")),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => { await postJson(`/api/biz/tips/${t.id}/reply`, { text: box.value }); done(); } }] });
  }
  load();
  return s.stop;
}

// =====================================================================================================================
// 2. SPONSORED SPOTS
// =====================================================================================================================
const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const cover = (title) => `linear-gradient(135deg, hsl(${hue(title)} 70% 62%), hsl(${(hue(title) + 50) % 360} 70% 52%))`;

export async function sponsoredStrip(el, { slot } = {}) {
  ensureCss();
  try {
    const d = await getJson(`/api/biz/sponsored?slot=${encodeURIComponent(slot)}`);
    if (!d.items.length) { el.replaceChildren(); return null; }
    el.replaceChildren(E("section", "mz-strip", E("div", "mz-strip-head", T("b", "", "Featured"), chip("Sponsored")),
      E("div", "mz-strip-row", ...d.items.map((i) => h("a", { class: "mz-spot", href: i.link, "aria-label": `${i.title} (sponsored)` },
        h("span", { class: "mz-spot-art", style: i.image ? `background-image:url("${i.image}")` : `background:${cover(i.title)}` }, i.image ? null : T("b", "", String(i.title).charAt(0).toUpperCase())),
        E("span", "mz-spot-body", T("b", "", i.title), i.blurb ? T("small", "", i.blurb) : T("small", "", `by ${i.owner}`)))))));
    return null;
  } catch { el.replaceChildren(); return null; }   // no strip is better than a broken one
}

export function mountSponsoredBuy(el, ctx = {}) {
  const s = shell(el, "mz-spots");
  if (ctx.toast) toastMsg = ctx.toast;
  const pick = { slot: "showcase", duration: "24h", kind: "talent", companyId: null, payWith: "money", image: null };
  let d = null;
  async function load() {
    s.loading();
    try { d = await getJson("/api/biz/sponsored/prices"); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    if (!d.linked) return s.root.replaceChildren(E("div", "mz-note", T("b", "", "Link your Minecraft account first."), T("span", "", "Featured spots are paid with your in-game money.")));
    if (d.companies.length && !pick.companyId) pick.companyId = d.companies[0].id;
    draw();
  }
  function draw() {
    const slot = d.slots.find((x) => x.key === pick.slot);
    const price = slot.prices[pick.duration];
    const usingCredit = pick.payWith === "credit" && pick.duration === "24h" && d.credits > 0;
    const title = h("input", { class: "input", id: uid("title"), maxlength: 40, placeholder: "Headline (optional)" });
    const blurb = h("input", { class: "input", id: uid("blurb"), maxlength: 90, placeholder: "One line about it (optional)" });
    const picInfo = T("span", "mz-fine", pick.image ? "Picture added." : "");
    const slotCards = E("div", "mz-slotgrid", ...d.slots.map((x) => h("button", { type: "button", class: `mz-slot${x.key === pick.slot ? " on" : ""}`, disabled: x.free === 0, "aria-pressed": String(x.key === pick.slot),
      onclick: () => { pick.slot = x.key; draw(); } }, T("b", "", x.name), T("small", x.free ? "" : "bad", x.free ? `${x.free} of ${x.capacity} free` : "Full right now"))));
    const durations = segmented(d.durations.map((x) => [x.key, `${x.label}  ${money(slot.prices[x.key])}`]), pick.duration, (k) => { pick.duration = k; if (k !== "24h") pick.payWith = "money"; draw(); });
    const kinds = segmented([["talent", "My talent profile"], ...(d.companies.length ? [["company", "One of my companies"]] : [])], pick.kind, (k) => { pick.kind = k; draw(); });
    const co = pick.kind === "company" ? select(uid("co"), d.companies.map((c) => [c.id, `${c.name} (${c.ticker})`]), pick.companyId) : null;
    if (co) co.addEventListener("change", () => { pick.companyId = Number(co.value); });
    const payBox = d.credits > 0 && pick.duration === "24h"
      ? segmented([["money", `Pay ${money(price)}`], ["credit", `Use a credit (${d.credits} left)`]], pick.payWith, (k) => { pick.payWith = k; draw(); }) : null;
    const buy = h("button", { type: "button", class: "btn btn-primary", text: usingCredit ? "Review and use a credit" : `Review and pay ${money(price)}`, disabled: slot.free === 0, onclick: () => review(slot, price, usingCredit, title.value, blurb.value) });
    const pic = h("button", { type: "button", class: "btn btn-secondary btn-sm", text: pick.image ? "Change picture" : "Add a picture", onclick: async () => {
      try { const m = await import("/biz/images.js"); const im = await m.pickImage({ maxEdge: 900 }); if (im) { pick.image = im; picInfo.textContent = "Picture added."; pic.textContent = "Change picture"; } } catch (e) { toastMsg(asText(e)); } } });
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Get featured"), fine("A paid spot at the top of a page. It runs for the time you pick, then ends by itself."))),
      E("div", "mz-card", T("h4", "mz-h4", "1. Where"), slotCards, T("h4", "mz-h4", "2. How long"), durations, T("h4", "mz-h4", "3. What to feature"), kinds, co ? field("Company", co) : null,
        E("div", "mz-two", field("Headline", title), field("Description", blurb)), E("div", "mz-row", pic, picInfo),
        T("h4", "mz-h4", "4. Pay"), payBox, E("div", "mz-total", T("span", "", usingCredit ? "Uses 1 featured credit" : "Total"), usingCredit ? T("b", "", "1 credit") : bigMoney(price)), buy,
        fine("There are no refunds once a spot has started. Staff can remove a spot that breaks the rules.")),
      mySpots());
  }
  function review(slot, price, usingCredit, title, blurb) {
    const dur = d.durations.find((x) => x.key === pick.duration).label;
    confirmDialog({ title: "Confirm your featured spot",
      lines: [`Where: ${slot.name}, for ${dur}.`, usingCredit ? "You'll use 1 featured credit. No money is taken." : `You'll pay ${moneyExact(price)} from your in-game balance now.`,
        "It starts straight away. After it starts there's no refund.", "If the game server is offline, nothing is taken and you can try again."],
      confirm: usingCredit ? "Use a credit" : `Pay ${money(price)}`,
      onConfirm: async () => {
        const r = await postJson("/api/biz/sponsored", { slot: pick.slot, duration: pick.duration, kind: pick.kind, companyId: pick.kind === "company" ? pick.companyId : undefined, title, blurb, imageId: pick.image?.id, payWith: usingCredit ? "credit" : "money" });
        toastMsg(r.message); pick.image = null; await load();
      } });
  }
  function mySpots() {
    if (!d.mine.length) return null;
    return E("div", "mz-card", T("h4", "mz-h4", "Your spots"), E("div", "mz-list", ...d.mine.map((x) => E("div", "mz-row between",
      E("div", "", T("b", "", x.title), T("small", "mz-fine block", `${d.slots.find((q) => q.key === x.slot)?.name || x.slot}, ${x.status === "active" ? left(x.endsAt) : x.status}`)),
      chip(x.status === "active" ? "Live" : x.status === "removed" ? "Removed" : "Ended", x.status === "active" ? "ok" : "")))));
  }
  load();
  return s.stop;
}

// =====================================================================================================================
// 3. AFFILIATE
// =====================================================================================================================
export function mountAffiliate(el, ctx = {}) {
  const s = shell(el, "mz-aff");
  if (ctx.toast) toastMsg = ctx.toast;
  async function load() {
    s.loading();
    let d;
    try { d = await getJson("/api/biz/affiliate"); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    const u = new URL(location.href); u.hash = ""; u.search = `?ref=${d.code}`;
    const link = u.toString();
    const input = h("input", { class: "input", id: uid("link"), readonly: "", value: link, "aria-label": "Your invite link" });
    const copy = h("button", { type: "button", class: "btn btn-primary", text: "Copy link", onclick: async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy link"; }, 1800); } catch { input.select(); toastMsg("Press copy on your keyboard to copy the link."); } } });
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Invite and earn"), fine(`When someone you invite pays for a gig or buys from a store, you get ${d.pct}% as a thank-you. Up to ${money(d.monthCap)} per person each month.`))),
      E("div", "mz-card", E("div", "mz-linkrow", input, copy), E("div", "mz-code", T("small", "", "Your code"), T("b", "", d.code))),
      E("div", "mz-kpis", kpi("This month", money(d.totals.month)), kpi("All time", money(d.totals.all)), kpi("People invited", String(d.totals.referrals))),
      d.invitedBy ? fine(`You joined through ${d.invitedBy}'s link.`) : null,
      E("div", "mz-card", T("h4", "mz-h4", "Who you invited"),
        d.referrals.length ? E("div", "mz-list", ...d.referrals.map((r) => E("div", "mz-row between col",
          E("div", "mz-who", initial(r.name), E("div", "", T("b", "", r.name), T("small", "mz-fine block", r.locked ? "Counts for you" : "Waiting for their first purchase"))),
          E("div", "mz-meter", E("i", "", h("b", { style: `width:${Math.min(100, Math.round(((d.monthCap - r.left) / d.monthCap) * 100))}%` })), T("small", "mz-fine", `${money(r.earnedMonth)} of ${money(d.monthCap)} this month`)))))
          : empty("Nobody yet. Send your link to a friend. It counts from their first paid gig or store purchase."),
        fine(`Purchases under ${money(d.minEvent)} don't count. You can't use your own link.`)));
  }
  load();
  return s.stop;
}
const kpi = (label, value) => E("div", "mz-kpi", T("small", "", label), T("b", "mz-money", value));

// =====================================================================================================================
// 4. PRODUCT ADD-ONS (pay what you want, limited editions)
// =====================================================================================================================
export function mountProductAddons(el, ctx = {}) {
  const s = shell(el, "mz-addons");
  if (ctx.toast) toastMsg = ctx.toast;
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  async function load() {
    s.loading();
    let products;
    try {
      if (ctx.productId) products = [{ id: Number(ctx.productId), name: ctx.productName || "This product", price: ctx.price ?? 0 }];
      else products = (await getJson(`/api/stocks/${cid}/business`)).products || [];
      products = await Promise.all(products.map(async (p) => ({ ...p, rules: (await getJson(`/api/biz/products/${p.id}/rules`).catch(() => ({ rules: {} }))).rules || {} })));
    } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    s.root.replaceChildren(E("div", "mz-head", E("div", "", T("h3", "mz-h", "Pricing add-ons"), fine("Let buyers choose the price, or sell a limited run with numbered copies."))),
      products.length ? E("div", "mz-list", ...products.map((p) => E("div", "mz-row between col",
        E("div", "", T("b", "", p.name), T("small", "mz-fine block", `Shop price ${money(p.price)}`),
          E("div", "mz-chips", p.rules.pwyw ? chip(`Pay what you want from ${money(p.rules.pwyw.minCents)}`, "accent") : null,
            p.rules.limited ? chip(`${p.rules.limited.claimed} of ${p.rules.limited.total} sold`, p.rules.soldOut ? "bad" : "accent") : null,
            !p.rules.pwyw && !p.rules.limited ? chip("Fixed price") : null)),
        h("button", { type: "button", class: "btn btn-secondary", text: "Edit add-ons", onclick: () => edit(p) }))))
        : empty("Add a product to your store first. Then you can set add-ons here."));
  }
  function edit(p) {
    const r = p.rules || {};
    const pw = h("input", { type: "checkbox", id: uid("pw"), checked: Boolean(r.pwyw) });
    const min = dollarInput(uid("min"), r.pwyw?.minCents || 0, { placeholder: "0.00" }), sug = dollarInput(uid("sug"), r.pwyw?.suggestedCents || p.price || 0);
    const ed = h("input", { type: "checkbox", id: uid("ed"), checked: Boolean(r.limited) });
    const total = h("input", { class: "input", id: uid("tot"), type: "number", min: Math.max(1, r.limited?.claimed || 1), max: 1000, value: r.limited?.total || 10, inputmode: "numeric" });
    const pwBox = E("div", "mz-sub", E("div", "mz-two", field("Lowest price ($)", min.el, "0 means free is allowed."), field("Suggested price ($)", sug.el)));
    const edBox = E("div", "mz-sub", field("Number of copies", total, r.limited ? `${r.limited.claimed} already sold. You can't go below that.` : "Each buyer gets a number like #3 of 10."));
    const sync = () => { pwBox.hidden = !pw.checked; edBox.hidden = !ed.checked; };
    pw.addEventListener("change", sync); ed.addEventListener("change", sync); sync();
    openDialog({ title: `Add-ons for ${p.name}`,
      body: E("div", "form", h("label", { class: "mz-check", for: pw.id }, pw, T("span", "", "Pay what you want")), pwBox, h("label", { class: "mz-check", for: ed.id }, ed, T("span", "", "Limited edition")), edBox,
        fine("Add-ons change what buyers see on the product. Money still moves the usual way.")),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
        const body = { pwyw: pw.checked ? { min: min.cents(), suggested: sug.cents() } : null, limited: ed.checked ? { total: Number(total.value) } : null };
        const res = await postJson(`/api/biz/products/${p.id}/addons`, body); toastMsg(res.message); load();
      } }] });
  }
  load();
  return s.stop;
}

// =====================================================================================================================
// 5. SELL BY THE HOUR
// =====================================================================================================================
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hourLabel = (m) => { const hr = Math.floor(m / 60); return hr === 0 || hr === 24 ? "12 am" : hr === 12 ? "12 pm" : hr < 12 ? `${hr} am` : `${hr - 12} pm`; };
const STATUS = { booked: ["Booked", "accent"], completed: ["Done", "ok"], cancelled: ["Cancelled", ""], disputed: ["Problem reported", "bad"], refunded: ["Refunded", ""] };

export function mountBookingSetup(el, ctx = {}) {
  const s = shell(el, "mz-setup");
  if (ctx.toast) toastMsg = ctx.toast;
  async function load() {
    s.loading();
    let d;
    try { d = await getJson("/api/biz/services/mine"); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Sell your time by the hour"), fine("Set your price and when you're free. Buyers pay up front; you get paid when the session is done.")),
        h("button", { type: "button", class: "btn btn-primary", text: "New service", disabled: d.items.filter((x) => x.active).length >= d.rules.max, onclick: () => edit(null, d.rules) })),
      d.items.length ? E("div", "mz-list", ...d.items.map((x) => E("div", "mz-card mz-svc",
        E("div", "mz-row between", E("div", "", T("b", "", x.title), T("small", "mz-fine block", `${money(x.rate)} an hour, ${x.minHours === x.maxHours ? plural(x.minHours, "hour") : `${x.minHours} to ${x.maxHours} hours`}`)), chip(x.active ? "Live" : "Paused", x.active ? "ok" : "")),
        T("small", "mz-fine", summarize(x.windows) + ` (${x.tz})`),
        E("div", "mz-row", h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Edit", onclick: () => edit(x, d.rules) }),
          h("button", { type: "button", class: "btn btn-secondary btn-sm", text: x.active ? "Pause" : "Resume", onclick: async () => { try { await postJson("/api/biz/services", { ...x, id: x.id, rate: x.rate, active: !x.active }); load(); } catch (e) { toastMsg(asText(e)); } } })))))
        : E("div", "mz-note", T("b", "", "No services yet."), T("span", "", "Add one, like \"1 hour of building help\", and people can book it.")));
  }
  const summarize = (w) => { const by = {}; for (const x of w) (by[x.dow] ||= []).push(`${hourLabel(x.start)} to ${hourLabel(x.end)}`); return Object.entries(by).map(([dow, t]) => `${DAYS[dow].slice(0, 3)} ${t.join(", ")}`).join(" · ") || "No times set"; };
  function edit(x, rules) {
    const title = h("input", { class: "input", id: uid("t"), maxlength: 60, value: x?.title || "", placeholder: "e.g. Build review and tips" });
    const blurb = h("textarea", { class: "input", id: uid("b"), maxlength: 300, rows: 2, value: x?.blurb || "" }); blurb.value = x?.blurb || "";
    const rate = dollarInput(uid("r"), x?.rate || 0, { placeholder: "10.00" });
    const minH = select(uid("mn"), Array.from({ length: rules.hoursMax }, (_, i) => [i + 1, plural(i + 1, "hour")]), x?.minHours || 1);
    const maxH = select(uid("mx"), Array.from({ length: rules.hoursMax }, (_, i) => [i + 1, plural(i + 1, "hour")]), x?.maxHours || 2);
    const zones = (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []).concat(["UTC"]);
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const tz = select(uid("tz"), [...new Set([here, ...zones])].map((z) => [z, z]), x?.tz || here);
    const wins = Object.fromEntries(DAYS.map((_, i) => [i, (x?.windows || []).find((w) => w.dow === i) || null]));
    const hours = Array.from({ length: 25 }, (_, i) => [i * 60, hourLabel(i * 60)]);
    const rows = DAYS.map((name, i) => {
      const on = h("input", { type: "checkbox", id: uid("d"), checked: Boolean(wins[i]), "aria-label": `${name} available` });
      const a = select(uid("a"), hours.slice(0, 24), wins[i]?.start ?? 540), b = select(uid("e"), hours.slice(1), wins[i]?.end ?? 1020);
      const sync = () => { a.disabled = b.disabled = !on.checked; };
      on.addEventListener("change", sync); sync();
      return { i, on, a, b, el: E("div", "mz-day", h("label", { class: "mz-check", for: on.id }, on, T("span", "", name)), a, T("span", "mz-fine", "to"), b) };
    });
    openDialog({ title: x ? "Edit service" : "New service",
      body: E("div", "form", field("Title", title), field("Description", blurb), field("Price per hour ($)", rate.el, `Between ${money(rules.rateMin)} and ${money(rules.rateMax)}.`),
        E("div", "mz-two", field("Shortest booking", minH), field("Longest booking", maxH)), field("Your time zone", tz, "Your hours below are in this time zone. Buyers see them in theirs."),
        T("h4", "mz-h4", "When you're free"), E("div", "mz-days", ...rows.map((r) => r.el)),
        fine("A buyer's payment is held until they confirm the session is done (or 24 hours after it ends). If they cancel more than 24 hours ahead they're refunded in full; closer than that, you keep half.")),
      actions: [{ label: "Cancel" }, { label: x ? "Save" : "Publish", kind: "primary", onClick: async () => {
        const windows = rows.filter((r) => r.on.checked).map((r) => ({ dow: r.i, start: Number(r.a.value), end: Number(r.b.value) }));
        if (windows.some((w) => w.end <= w.start)) throw new Error("Each day needs an end time after the start time.");
        const res = await postJson("/api/biz/services", { id: x?.id, title: title.value, blurb: blurb.value, rate: rate.cents(), minHours: Number(minH.value), maxHours: Number(maxH.value), tz: tz.value, windows, active: x ? x.active : true });
        toastMsg(res.message); load();
      } }] });
  }
  load();
  return s.stop;
}

export function mountBookings(el, ctx = {}) {
  const s = shell(el, "mz-book");
  if (ctx.toast) toastMsg = ctx.toast;
  let tab = ctx.toXuid ? "browse" : "mine", services = null, mine = null, disputes = null;
  async function load() {
    s.loading();
    try {
      services = (await getJson(`/api/biz/services${ctx.toXuid ? `?owner=${encodeURIComponent(ctx.toXuid)}` : ""}`)).items;
      mine = await getJson("/api/biz/bookings");
      disputes = await getJson("/api/biz/bookings/disputes").then((x) => x.items, () => null);
    } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    draw();
  }
  function draw() {
    const tabs = segmented([["browse", ctx.toXuid ? "Book a session" : "Find a session"], ["mine", `My bookings${mine.items.filter((x) => x.status === "booked").length ? ` (${mine.items.filter((x) => x.status === "booked").length})` : ""}`], ...(disputes ? [["staff", `Problems (${disputes.length})`]] : [])], tab, (k) => { tab = k; draw(); });
    s.root.replaceChildren(E("div", "mz-head", E("div", "", T("h3", "mz-h", "Sessions by the hour"))), tabs, tab === "browse" ? browse() : tab === "mine" ? myBookings() : staffView());
  }
  const browse = () => services.length
    ? E("div", "mz-grid", ...services.map((x) => E("div", "mz-card mz-svc", E("div", "mz-who", initial(x.owner), E("div", "", T("b", "", x.title), T("small", "mz-fine block", `by ${x.owner}`))),
      x.blurb ? T("p", "mz-quote", x.blurb) : null, E("div", "mz-row between", E("b", "mz-money", `${money(x.rate)} / hour`), x.mine ? chip("Yours") : h("button", { type: "button", class: "btn btn-primary btn-sm", text: "Choose a time", onclick: () => pickTime(x) })))))
    : empty("Nobody is selling sessions yet.");
  async function pickTime(svc) {
    let slots;
    try { slots = (await getJson(`/api/biz/services/${svc.id}/slots?days=14`)).slots; } catch (e) { return toastMsg(asText(e)); }
    const byDay = new Map();
    for (const sl of slots) { const k = new Date(sl.start).toDateString(); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(sl); }
    const days = [...byDay.keys()];
    let day = days[0], chosen = null, hours = svc.minHours;
    const dayRow = E("div", "mz-days-scroll"), slotBox = E("div", "mz-slots"), hoursBox = E("div", "mz-row"), sum = T("p", "mz-sum", ""), note = h("input", { class: "input", id: uid("note"), maxlength: 200, placeholder: "What would you like help with? (optional)" });
    const redraw = () => {
      dayRow.replaceChildren(...days.map((k) => h("button", { type: "button", class: `mz-pill${k === day ? " on" : ""}`, text: new Date(k).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }), onclick: () => { day = k; chosen = null; redraw(); } })));
      slotBox.replaceChildren(...(byDay.get(day) || []).map((sl) => h("button", { type: "button", class: `mz-pill${chosen?.start === sl.start ? " on" : ""}`, text: timeOnly(sl.start), onclick: () => { chosen = sl; hours = Math.max(svc.minHours, Math.min(hours, sl.maxHours)); redraw(); } })));
      const maxFor = chosen ? Math.min(svc.maxHours, chosen.maxHours) : svc.maxHours;
      hoursBox.replaceChildren(T("small", "mz-fine", "Length"), ...Array.from({ length: maxFor - svc.minHours + 1 }, (_, i) => svc.minHours + i).map((n) => h("button", { type: "button", class: `mz-pill${n === hours ? " on" : ""}`, text: plural(n, "hour"), onclick: () => { hours = n; redraw(); } })));
      sum.textContent = chosen ? `${when(chosen.start)} for ${plural(hours, "hour")}: ${moneyExact(svc.rate * hours)}. Held until the session is done.` : "Pick a day and a time.";
    };
    redraw();
    openDialog({ title: `Book ${svc.owner}`,
      body: E("div", "form", T("b", "", svc.title), fine(`Times are shown in your time zone. ${svc.owner} is in ${svc.tz}.`), slots.length ? E("div", "", dayRow, slotBox, hoursBox) : empty("No free times in the next two weeks."), field("Note", note), sum,
        fine("Cancel more than 24 hours ahead for a full refund; closer than that, half is refunded. The money goes to the seller when you confirm the session, or 24 hours after it ends.")),
      actions: [{ label: "Cancel" }, { label: "Pay and book", kind: "primary", onClick: async () => {
        if (!chosen) throw new Error("Pick a time first.");
        const price = svc.rate * hours;
        confirmDialog({ title: "Confirm your booking", lines: [`${svc.title} with ${svc.owner}`, `${when(chosen.start)}, ${plural(hours, "hour")}`, `You'll pay ${moneyExact(price)} from your in-game balance now. If the server is offline, nothing is taken.`], confirm: `Pay ${money(price)}`,
          onConfirm: async () => { const r = await postJson("/api/biz/bookings", { serviceId: svc.id, startsAt: chosen.start, hours, note: note.value }); toastMsg(r.message); tab = "mine"; await load(); } });
      } }] });
  }
  const act = async (b, action, body = {}) => { const r = await postJson(`/api/biz/bookings/${b.id}/${action}`, body); toastMsg(r.message); await load(); };
  const myBookings = () => {
    if (!mine.items.length) return empty("No bookings yet.");
    return E("div", "mz-list", ...mine.items.map((b) => {
      const [label, cls] = STATUS[b.status] || [b.status, ""];
      const who = b.role === "buyer" ? `with ${b.seller}` : `for ${b.buyer}`;
      const acts = [];
      if (b.status === "booked" && !b.started) acts.push(h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Cancel", onclick: () => confirmDialog({ title: "Cancel this booking?",
        lines: b.role === "seller" ? [`${b.buyer} will be refunded ${moneyExact(b.price)} in full.`] : b.fullRefund ? [`You'll get ${moneyExact(b.price)} back in full.`] : [`It starts in less than 24 hours, so you'll get ${moneyExact(Math.floor(b.price / 2))} back. The other ${moneyExact(b.price - Math.floor(b.price / 2))} goes to ${b.seller}.`],
        confirm: "Cancel booking", kind: "danger", onConfirm: () => act(b, "cancel") }) }));
      if (b.status === "booked" && b.started && b.role === "buyer") {
        acts.push(h("button", { type: "button", class: "btn btn-primary btn-sm", text: "Confirm it's done", onclick: () => confirmDialog({ title: "Confirm the session", lines: [`${b.seller} will be paid ${moneyExact(b.price)} now.`], confirm: "Pay seller", onConfirm: () => act(b, "confirm") }) }));
        acts.push(h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Report a problem", onclick: () => problem(b) }));
      }
      return E("div", "mz-card mz-bk", E("div", "mz-row between", E("div", "", T("b", "", b.title), T("small", "mz-fine block", `${when(b.startsAt)} · ${plural(b.hours, "hour")} · ${who}`)), chip(label, cls)),
        E("div", "mz-row between", E("b", "mz-money", moneyExact(b.price)), E("div", "mz-btns", ...acts)),
        b.status === "booked" && b.started && b.role === "buyer" ? fine(`If you do nothing, ${b.seller} is paid automatically ${when(b.autoReleaseAt)}.`) : null,
        b.status === "booked" && b.role === "seller" && b.started ? fine(`Waiting for ${b.buyer} to confirm. You're paid automatically ${when(b.autoReleaseAt)}.`) : null,
        b.status === "cancelled" ? fine(`Cancelled by the ${b.cancelledBy}. ${b.refund ? `${moneyExact(b.refund)} refunded.` : ""}`) : null);
    }));
  };
  function problem(b) {
    const note = h("textarea", { class: "input", id: uid("p"), maxlength: 300, rows: 3, placeholder: "What went wrong?" });
    openDialog({ title: "Report a problem", body: E("div", "form", field("What happened?", note, "The payment stays on hold until staff decide. Staff can read this.")),
      actions: [{ label: "Cancel" }, { label: "Send report", kind: "primary", onClick: () => act(b, "dispute", { note: note.value }) }] });
  }
  const staffView = () => (disputes.length ? E("div", "mz-list", ...disputes.map((b) => E("div", "mz-card mz-bk", T("b", "", `${b.title}: ${b.buyer} and ${b.seller}`), fine(`${when(b.startsAt)}, ${moneyExact(b.price)}`), T("p", "mz-quote", b.dispute || "(no note)"),
    E("div", "mz-btns", h("button", { type: "button", class: "btn btn-secondary btn-sm", text: `Refund ${b.buyer}`, onclick: () => act(b, "resolve", { to: "buyer" }) }), h("button", { type: "button", class: "btn btn-primary btn-sm", text: `Pay ${b.seller}`, onclick: () => act(b, "resolve", { to: "seller" }) }))))) : empty("No problems waiting."));
  load();
  return s.stop;
}

// =====================================================================================================================
// 6. SHARE GIFTS
// =====================================================================================================================
function giftDialog({ companyId, ticker, shares, perDay, used }, onDone) {
  const to = h("input", { class: "input", id: uid("to"), maxlength: 32, autocomplete: "off", placeholder: "Their gamertag" });
  const n = h("input", { class: "input", id: uid("n"), type: "number", min: 1, max: shares, value: Math.min(1, shares), inputmode: "numeric" });
  const msg = h("input", { class: "input", id: uid("m"), maxlength: 140, placeholder: "A short note (optional)" });
  openDialog({ title: `Gift ${ticker} shares`,
    body: E("div", "form", field("Who gets them", to, "They must have linked their Minecraft account."), field(`How many (you can give up to ${shares})`, n), field("Note", msg),
      fine(`Gifts are free and the shares move straight away. The receiver can decline within 24 hours and the shares come back to you. You can gift ${perDay ?? 10} times a day${used != null ? ` (${used} used today)` : ""}.`)),
    actions: [{ label: "Cancel" }, { label: "Review gift", kind: "primary", onClick: () => {
      const k = Math.floor(Number(n.value));
      if (!to.value.trim() || !(k >= 1 && k <= shares)) throw new Error(`Type a gamertag and a number from 1 to ${shares}.`);
      confirmDialog({ title: "Confirm your gift", lines: [`${plural(k, "share")} of ${ticker} will move from you to ${to.value.trim()} right now.`, "They have 24 hours to decline. This doesn't use any money."], confirm: "Send gift",
        onConfirm: async () => { const r = await postJson("/api/biz/gifts", { companyId, toName: to.value, shares: k, message: msg.value }); toastMsg(r.message); onDone?.(); } });
    } }] });
}
export function giftButton({ companyId, ticker, shares, onDone, toast } = {}) {
  ensureCss();
  if (toast) toastMsg = toast;
  return h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Gift shares", disabled: !(shares > 0), onclick: () => giftDialog({ companyId, ticker, shares }, onDone) });
}
export function mountShareGifts(el, ctx = {}) {
  const s = shell(el, "mz-gifts");
  if (ctx.toast) toastMsg = ctx.toast;
  async function load() {
    s.loading();
    let d;
    try { d = await getJson("/api/biz/gifts"); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    const held = d.holdings.filter((x) => x.shares > 0);
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Share gifts"), fine(`${d.usedToday} of ${d.perDay} gifts used today. The receiver can decline within ${d.declineHours} hours.`))),
      E("div", "mz-card", T("h4", "mz-h4", "Your shares"), held.length ? E("div", "mz-list", ...held.map((x) => E("div", "mz-row between",
        E("div", "", T("b", "", `${x.name} (${x.ticker})`), T("small", "mz-fine block", `${plural(x.shares, "share")}${x.giftable < x.shares ? `, ${x.giftable} can be gifted` : ""}`)),
        h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Gift", disabled: !x.giftable, onclick: () => giftDialog({ companyId: x.companyId, ticker: x.ticker, shares: x.giftable, perDay: d.perDay, used: d.usedToday }, load) })))) : empty("You don't own any shares yet.")),
      E("div", "mz-card", T("h4", "mz-h4", "Gifts"), d.items.length ? E("div", "mz-list", ...d.items.map((g) => E("div", "mz-row between col",
        E("div", "", T("b", "", g.role === "sender" ? `You gave ${plural(g.shares, "share")} of ${g.ticker || "a company"} to ${g.to}` : `${g.from} gave you ${plural(g.shares, "share")} of ${g.ticker || "a company"}`),
          T("small", "mz-fine block", `${dayName(g.at)}${g.message ? ` · "${g.message}"` : ""}`)),
        g.status === "declined" ? chip("Declined") : g.canDecline ? h("button", { type: "button", class: "btn btn-secondary btn-sm", text: `Decline (${left(g.declineUntil)})`, onclick: () => confirmDialog({ title: "Decline this gift?", lines: [`The ${plural(g.shares, "share")} go back to ${g.from}.`], confirm: "Decline", kind: "danger",
          onConfirm: async () => { const r = await postJson(`/api/biz/gifts/${g.id}/decline`, {}); toastMsg(r.message); load(); } }) }) : chip("Kept", "ok")))) : empty("No gifts yet.")));
  }
  load();
  return s.stop;
}

// =====================================================================================================================
// 7. PAYROLL CALENDAR AND CASH FORECAST
// =====================================================================================================================
const EVENT_KIND = { payroll: ["Payroll", "k-pay"], invoice_in: ["Invoice in", "k-in"], invoice_out: ["Invoice out", "k-out"], loan_in: ["Loan in", "k-in"], loan_out: ["Loan out", "k-out"], dividend: ["Dividend", "k-div"] };
export function mountPayrollCalendar(el, ctx = {}) {
  const s = shell(el, "mz-cal");
  if (ctx.toast) toastMsg = ctx.toast;
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  const now = new Date();
  const st = { month: `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`, days: 30, payEvery: 7, day: null };
  const shift = (m, n) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
  async function load() {
    s.loading();
    let d;
    try { d = await getJson(`/api/biz/payroll-calendar?company=${cid}&month=${st.month}&days=${st.days}&payEvery=${st.payEvery}`); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    draw(d);
  }
  function draw(d) {
    const f = d.forecast;
    const [y, mo] = d.month.split("-").map(Number);
    const first = new Date(Date.UTC(y, mo - 1, 1)), count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const offset = (first.getUTCDay() + 6) % 7;   // Monday first
    const byDay = new Map();
    for (const e of d.events) { (byDay.get(e.date) || byDay.set(e.date, []).get(e.date)).push(e); }
    const todayKey = new Date().toISOString().slice(0, 10);
    if (!st.day || !st.day.startsWith(d.month)) st.day = todayKey.startsWith(d.month) ? todayKey : `${d.month}-01`;
    const cells = [...Array.from({ length: offset }, () => E("div", "mz-cell void")), ...Array.from({ length: count }, (_, i) => {
      const key = `${d.month}-${String(i + 1).padStart(2, "0")}`, ev = byDay.get(key) || [], net = ev.reduce((a, e) => a + e.cents, 0);
      return h("button", { type: "button", class: `mz-cell${key === todayKey ? " today" : ""}${key === st.day ? " sel" : ""}`, "aria-label": `${key}${ev.length ? `, ${plural(ev.length, "event")}` : ""}`, onclick: () => { st.day = key; draw(d); } },
        T("span", "mz-cell-n", String(i + 1)), ev.length ? E("span", "mz-dots", ...[...new Set(ev.map((e) => e.kind))].slice(0, 4).map((k) => h("i", { class: EVENT_KIND[k]?.[1] || "" }))) : null,
        ev.length ? T("small", `mz-cell-amt ${net < 0 ? "neg" : "pos"}`, `${net < 0 ? "-" : "+"}${money(Math.abs(net))}`) : null);
    })];
    const dayEv = byDay.get(st.day) || [];
    const warn = f.lowCash ? E("div", "mz-note bad", T("b", "", f.lowCash.short ? "You may run out of money." : "Cash is getting low."),
      T("span", "", f.startBalance == null ? `Outflows could pass inflows by ${dayName(f.lowCash.date)}.` : `Around ${dayName(f.lowCash.date)} your balance could fall to ${moneyExact(f.lowCash.balance)}${f.lowCash.short ? ", so something may not get paid" : ""}.`)) : null;
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Payroll calendar and cash forecast"), fine(d.role === "founder" ? "Based on your in-game balance and what's already scheduled." : "Shows scheduled money in and out. Only the Founder sees the balance."))),
      warn,
      E("div", "mz-card", E("div", "mz-row between",
        E("div", "mz-btns", h("button", { type: "button", class: "btn btn-secondary btn-sm", "aria-label": "Previous month", text: "‹", onclick: () => { st.month = shift(st.month, -1); load(); } }),
          T("b", "mz-month", first.toLocaleDateString([], { month: "long", year: "numeric", timeZone: "UTC" })), h("button", { type: "button", class: "btn btn-secondary btn-sm", "aria-label": "Next month", text: "›", onclick: () => { st.month = shift(st.month, 1); load(); } })),
        payEvery(d)),
      E("div", "mz-weekdays", ...["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => T("span", "", w))), E("div", "mz-grid7", ...cells),
      E("div", "mz-legend", ...[["k-pay", "Payroll"], ["k-in", "Money in"], ["k-out", "Money out"], ["k-div", "Dividend"]].map(([c, n]) => E("span", "", h("i", { class: c }), T("small", "", n)))),
      E("div", "mz-day-list", T("b", "", dayName(`${st.day}T12:00:00Z`)), dayEv.length ? E("div", "mz-list", ...dayEv.map((e) => E("div", "mz-row between", E("div", "mz-ev", h("i", { class: EVENT_KIND[e.kind]?.[1] || "" }), T("span", "", e.label), e.estimate ? chip("estimate") : null, e.late ? chip("late", "bad") : null),
        T("b", `mz-money ${e.cents < 0 ? "neg" : "pos"}`, `${e.cents < 0 ? "-" : "+"}${money(Math.abs(e.cents))}`)))) : empty("Nothing scheduled this day."))),
      forecast(f));
  }
  const payEvery = (d) => {
    const sel = select(uid("pe"), [[1, "Every day"], [7, "Every week"], [14, "Every 2 weeks"], [30, "Every month"]], st.payEvery);
    sel.setAttribute("aria-label", "How often you run payroll"); sel.classList.add("mz-mini");
    sel.addEventListener("change", () => { st.payEvery = Number(sel.value); load(); });
    return E("div", "mz-row", T("small", "mz-fine", "Payroll"), sel);
  };
  function forecast(f) {
    const pts = f.series, W = 640, Ht = 180, pad = 8;
    const vals = pts.map((p) => p.balance), lo = Math.min(0, ...vals), hi = Math.max(1, ...vals), span = hi - lo || 1;
    const x = (i) => pad + (i / Math.max(1, pts.length - 1)) * (W - pad * 2), y = (v) => Ht - pad - ((v - lo) / span) * (Ht - pad * 2);
    const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.balance).toFixed(1)}`).join(" ");
    const chart = svg("svg", { viewBox: `0 0 ${W} ${Ht}`, class: "mz-chart", role: "img", "aria-label": `Projected balance over ${f.days} days` },
      svg("line", { x1: pad, x2: W - pad, y1: y(0), y2: y(0), class: "zero" }),
      svg("path", { d: `${path} L${x(pts.length - 1).toFixed(1)} ${y(lo)} L${x(0).toFixed(1)} ${y(lo)} Z`, class: "area" }), svg("path", { d: path, class: "line" }));
    const days = segmented([[30, "30 days"], [60, "60 days"], [90, "90 days"]], st.days, (k) => { st.days = k; load(); });
    return E("div", "mz-card", E("div", "mz-row between", T("h4", "mz-h4", "Cash forecast"), days),
      E("div", "mz-kpis", f.startBalance != null ? kpi("Today", money(f.startBalance)) : kpi("Net change", money(f.net)), f.startBalance != null ? kpi(`In ${f.days} days`, money(f.endBalance)) : null, kpi("Money in", money(f.inflow)), kpi("Money out", money(f.outflow))),
      chart, f.startBalance != null ? fine(`Lowest point: ${moneyExact(f.min)} on ${dayName(`${f.minDate}T12:00:00Z`)}. Warning below ${money(f.lowThreshold)}.`) : null,
      E("ul", "mz-assume", ...f.assumptions.map((a) => T("li", "", a))));
  }
  load();
  return s.stop;
}

// =====================================================================================================================
// 8. EXTRAS SHOP
// =====================================================================================================================
export function mountExtrasShop(el, ctx = {}) {
  const s = shell(el, "mz-extras");
  if (ctx.toast) toastMsg = ctx.toast;
  const counts = {};
  async function load() {
    s.loading();
    let d;
    try { d = await getJson("/api/biz/extras"); } catch (e) { if (!s.state.gone) s.fail(e, load); return; }
    if (s.state.gone) return;
    s.root.replaceChildren(
      E("div", "mz-head", E("div", "", T("h3", "mz-h", "Extras"), fine("Pay only for what you use. One-off purchases with your in-game money."))),
      E("div", "mz-grid", ...d.catalog.map((c) => {
        const n = counts[c.key] || 1, have = d.mine[c.key] || 0;
        const total = c.price * n;
        const step = (dlt) => { counts[c.key] = Math.max(1, Math.min(5, n + dlt)); load(); };
        return E("div", "mz-card mz-extra", E("div", "mz-row between", T("b", "", c.name), have ? chip(`You have ${have}`, "ok") : null), T("p", "mz-fine", c.blurb),
          T("small", "mz-fine", c.use === "pass" ? `Lasts ${c.days} days` : "Used up when you use it"),
          E("div", "mz-row between", E("div", "mz-stepper", h("button", { type: "button", class: "mz-pill", "aria-label": "Fewer", text: "−", onclick: () => step(-1) }), T("b", "", String(n)), h("button", { type: "button", class: "mz-pill", "aria-label": "More", text: "+", onclick: () => step(1) })), bigMoney(total)),
          h("button", { type: "button", class: "btn btn-primary", text: `Buy for ${money(total)}`, onclick: () => confirmDialog({ title: `Buy ${c.name}${n > 1 ? ` x${n}` : ""}?`,
            lines: [`You'll pay ${moneyExact(total)} from your in-game balance now.`, c.use === "pass" ? `You get ${c.qty * n} for ${c.days} days.` : `You get ${c.qty * n} to use whenever you like.`, "If the game server is offline, nothing is taken."], confirm: `Pay ${money(total)}`,
            onConfirm: async () => { const r = await postJson("/api/biz/extras/buy", { kind: c.key, count: n }); toastMsg(r.message); counts[c.key] = 1; load(); } }) }));
      })),
      E("div", "mz-card", T("h4", "mz-h4", "Purchase history"), d.history.length ? E("div", "mz-list", ...d.history.map((x) => E("div", "mz-row between", E("div", "", T("b", "", x.name), T("small", "mz-fine block", `${dayName(x.at)} · ${x.qty}`)), bigMoney(x.cents)))) : empty("Nothing bought yet.")));
  }
  load();
  return s.stop;
}
