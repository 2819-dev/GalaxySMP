// Galaxy Business: the money workspace of a company (invoices and recurring invoices, quotes and orders, escrow, loans, reports)
// and a compact "needs your action" list for the home screen.
//   mountMoney(el, ctx)       ctx = { company, me, biz, toast, reload }   company = the object from GET /api/stocks/:id
//   mountOrdersInbox(el, ctx) ctx = { toast, reload }                      open quotes, orders and loans that wait for the signed-in player
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
const usd = moneyExact;   // exact amounts in rows and dialogs; money() is the short form used in tiles and the chart

if (!document.querySelector('link[href="/biz/money.css"]')) document.head.append(h("link", { rel: "stylesheet", href: "/biz/money.css" }));

// ---------- small helpers ----------
const NS = "http://www.w3.org/2000/svg";
let uid = 0;
const nid = (p) => `mn-${p}-${++uid}`;
const cents = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "")) * 100);
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const ago = (iso) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
const left = (iso) => {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return "now";
  const d = Math.floor(ms / 864e5), hrs = Math.floor((ms % 864e5) / 36e5);
  return d >= 1 ? `${d}d ${hrs}h` : hrs >= 1 ? `${hrs}h` : "under an hour";
};
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const pill = (text, tone = "") => h("span", { class: `mn-pill ${tone}`, text });
const note = (text, tone = "") => h("p", { class: `mn-note ${tone}`, text });
const btn = (label, onclick, kind = "", extra = {}) => h("button", { type: "button", class: `mn-btn ${kind}`, onclick, ...extra }, label);
const empty = (title, text) => h("div", { class: "mn-empty" }, h("b", { text: title }), text ? h("span", { text }) : null);
const skeleton = (n = 3) => h("div", { class: "mn-list", "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: "mn-skel" })));
const failure = (message, retry) => h("div", { class: "mn-error", role: "alert" }, h("b", { text: "That didn't load" }), h("span", { class: "mn-sub", text: message || "Please try again." }), retry ? btn("Try again", retry) : null);
const stat = (label, value, sub, cls = "") => h("div", { class: "mn-stat" }, h("span", { text: label }), h("b", { class: cls, text: value }), sub ? h("small", { text: sub }) : null);
const lineText = (l) => `${l.qty} x ${l.name}`;

function label(text, control, hint) {
  if (!control.id) control.id = nid("f");
  return h("label", { class: "mn-fl", for: control.id }, text, control, hint ? h("em", { text: hint }) : null);
}
const input = (attrs = {}) => h("input", { class: "input", ...attrs });
const select = (options, value) => { const s = h("select", { class: "input" }, ...options.map(([v, t]) => h("option", { value: v, text: t }))); if (value !== undefined) s.value = value; return s; };

// A confirmation that says exactly what will happen before any money moves.
function confirmDialog({ title, rows = [], text, warn, label: okLabel, kind = "primary", run, then }, cx) {
  const body = h("div", { class: "mn-confirm" },
    text ? h("p", { class: "mn-sub", text }) : null,
    rows.length ? h("dl", { class: "mn-sum" }, ...rows.flatMap(([k, v, strong]) => [h("dt", { text: k }), h("dd", { class: strong ? "mn-strong" : "", text: v })])) : null,
    warn ? note(warn, "warn") : null);
  openDialog({ title, body, actions: [{ label: "Cancel" }, { label: okLabel, kind, onClick: async () => { const r = await run(); cx.toast?.(r?.message || "Done."); await then?.(r); } }] });
}
async function doPost(path, body, cx, okText) {
  try { const r = await postJson(path, body || {}); cx.toast?.(r.message || okText || "Done."); await cx.refresh?.(); return r; }
  catch (e) { cx.toast?.(e.message || "That didn't work."); return null; }
}

// ---------- the same maths as the server (shown in previews; the server decides the real price) ----------
const volumePct = (tiers, qty) => Math.min(30, (tiers || []).reduce((best, t) => (qty >= t.min && t.pct > best ? t.pct : best), 0));
const lineTotal = (qty, unit, pct) => Math.round((qty * unit * (100 - pct)) / 100);
function loanPlan(principal, rateBp, termDays, installments) {
  const interest = Math.round((principal * rateBp) / 10000), total = principal + interest;
  const n = installments === "weekly" ? Math.max(1, Math.floor(termDays / 7)) : 1;
  const rows = []; let a = 0, it = 0;
  for (let k = 1; k <= n; k++) {
    const last = k === n, amount = last ? total - a : Math.floor(total / n), part = last ? interest - it : Math.floor((interest * amount) / total);
    a += amount; it += part; rows.push({ day: last ? termDays : 7 * k, amount, interest: part });
  }
  return { interest, total, rows };
}
const STATUS_TONE = { paid: "ok", released: "ok", repaid: "ok", accepted: "ok", delivered: "accent", active: "ok", pending: "warn", sent: "warn", offered: "warn", held: "accent", ordered: "accent", paused: "warn", declined: "", cancelled: "", expired: "", refunded: "", ended: "", escrow: "accent" };
const STATUS_TEXT = { pending: "Unpaid", paid: "Paid", escrow: "In escrow", declined: "Declined", cancelled: "Cancelled", paying: "Paying", sent: "Waiting", accepted: "Accepted", expired: "Expired", ordered: "Ordered", delivered: "Delivered", offered: "Offered", active: "Active", repaid: "Repaid", paused: "Paused", ended: "Finished", held: "Held", released: "Released", refunded: "Refunded", activating: "Starting" };
const status = (s) => pill(STATUS_TEXT[s] || s, STATUS_TONE[s] || "");

// ---------- shared money flows (used by the company workspace and by the home-screen inbox) ----------
const flows = {
  deliver(o, cx) {
    confirmDialog({ title: `Mark order #${o.id} as delivered`, text: `Tell ${o.buyer} that you handed over the goods. No money moves now.`, rows: [["Order", `#${o.id}`], ["Buyer", o.buyer], ["Total", money(o.total), true]], label: "Mark as delivered", run: () => postJson(`/api/biz/orders/${o.id}/deliver`), then: () => cx.refresh?.() }, cx);
  },
  pay(o, cx) {
    confirmDialog({ title: `Pay order #${o.id}`, text: "The money comes out of your in-game balance and goes to the seller. The game server must be online.",
      rows: [["To", `${o.seller} (${o.sellerTicker})`], ["Order", `#${o.id}`], ["You pay", moneyExact(o.total), true]], warn: "Want more protection? Use escrow instead and the seller is only paid after you confirm delivery.", label: `Pay ${usd(o.total)}`,
      run: () => postJson(`/api/biz/orders/${o.id}/pay`), then: () => cx.refresh?.() }, cx);
  },
  escrow(o, cx) {
    const days = input({ type: "number", min: 3, max: 30, value: 7, inputmode: "numeric" });
    const body = h("div", { class: "mn-confirm" },
      h("p", { class: "mn-sub", text: "Your money is taken now and held safely. It's released to the seller when you confirm delivery, or automatically after the deadline if you don't object." }),
      h("dl", { class: "mn-sum" }, h("dt", { text: "Seller" }), h("dd", { text: `${o.seller} (${o.sellerTicker})` }), h("dt", { text: "Order" }), h("dd", { text: `#${o.id}` }), h("dt", { text: "Held in escrow" }), h("dd", { class: "mn-strong", text: moneyExact(o.total) })),
      label("Delivery deadline (days)", days, "3 to 30 days. If nothing is delivered 3 days after the deadline, you get your money back."),
      note("The game server must be online. You pay the platform fee only through the seller's side, never on top.", "warn"));
    openDialog({ title: `Put order #${o.id} in escrow`, body, actions: [{ label: "Cancel" }, { label: `Hold ${usd(o.total)}`, kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/orders/${o.id}/escrow`, { days: Number(days.value) }); cx.toast?.(r.message); await cx.refresh?.(); } }] });
  },
  cancelOrder(o, cx) {
    confirmDialog({ title: `Cancel order #${o.id}`, text: "The invoice for this order is cancelled too. Nothing is charged.", rows: [["Order", `#${o.id}`], ["Total", money(o.total)]], label: "Cancel order", kind: "", run: () => postJson(`/api/biz/orders/${o.id}/cancel`), then: () => cx.refresh?.() }, cx);
  },
  confirmDelivery(o, cx) {
    const e = o.escrow;
    confirmDialog({ title: "Confirm delivery", text: "Only confirm once everything arrived. The money is released to the seller and can't be taken back.", rows: [["Seller", `${o.seller} (${o.sellerTicker})`], ["Released to seller", moneyExact(e.amount), true]], label: "Release the money", run: () => postJson(`/api/biz/escrow/${e.id}/confirm`), then: () => cx.refresh?.() }, cx);
  },
  dispute(o, cx) {
    const why = h("textarea", { class: "input", rows: 3, maxlength: 200, placeholder: "What went wrong?" });
    openDialog({ title: "Open a dispute", body: h("div", { class: "mn-confirm" }, h("p", { class: "mn-sub", text: "The money stays held and nothing is released automatically. Staff will look at it and decide." }), label("What went wrong?", why)),
      actions: [{ label: "Cancel" }, { label: "Open dispute", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/escrow/${o.escrow.id}/dispute`, { reason: why.value }); cx.toast?.(r.message); await cx.refresh?.(); } }] });
  },
  refundRequest(o, cx) {
    confirmDialog({ title: "Ask for a refund", text: "The seller didn't deliver in time. They get one more day to deliver, then your money comes back automatically.", rows: [["Held", moneyExact(o.escrow.amount), true]], label: "Ask for a refund", run: () => postJson(`/api/biz/escrow/${o.escrow.id}/refund-request`), then: () => cx.refresh?.() }, cx);
  },
  refundNow(o, cx) {
    confirmDialog({ title: "Refund the buyer", text: `The money held for order #${o.id} goes back to ${o.buyer} and the order is cancelled.`, rows: [["Refund", moneyExact(o.escrow.amount), true]], label: "Refund", kind: "", run: () => postJson(`/api/biz/escrow/${o.escrow.id}/refund-now`), then: () => cx.refresh?.() }, cx);
  },
  async reviewQuote(id, cx) {
    let d; try { d = await getJson("/api/biz/quotes"); } catch (e) { cx.toast?.(e.message); return; }
    const q = d.received.find((x) => x.id === id);
    if (!q) { cx.toast?.("That quote isn't open any more."); return cx.refresh?.(); }
    const body = h("div", { class: "mn-confirm" },
      h("p", { class: "mn-sub", text: `From ${q.from} (${q.fromTicker}). Valid until ${fmtDate(q.validUntil)}.` }),
      linesBlock(q.lines), q.notes ? note(q.notes) : null,
      h("dl", { class: "mn-sum" }, h("dt", { text: "Total" }), h("dd", { class: "mn-strong", text: moneyExact(q.total) })),
      note("Accepting creates an order and an invoice from the seller. Nothing is charged yet: you pay it, or use escrow, from the order."));
    openDialog({ title: "Review quote", body, actions: [{ label: "Close" },
      { label: "Decline", onClick: async () => { const r = await postJson(`/api/biz/quotes/${id}/decline`); cx.toast?.(r.message); await cx.refresh?.(); } },
      { label: "Accept quote", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/quotes/${id}/accept`); cx.toast?.(r.message); await cx.refresh?.(); } }] });
  },
  async reviewLoan(id, cx) {
    let d; try { d = await getJson("/api/biz/loans"); } catch (e) { cx.toast?.(e.message); return; }
    const l = d.borrowed.find((x) => x.id === id);
    if (!l) { cx.toast?.("That offer isn't open any more."); return cx.refresh?.(); }
    const body = h("div", { class: "mn-confirm" },
      h("p", { class: "mn-sub", text: `${l.lender} (${l.lenderTicker}) offers ${l.borrower} a loan. The offer closes ${fmtDate(l.expiresAt)}.` }),
      h("dl", { class: "mn-sum" }, h("dt", { text: "You receive now" }), h("dd", { class: "mn-strong", text: moneyExact(l.principal) }), h("dt", { text: `Interest (${l.rate}% flat)` }), h("dd", { text: moneyExact(l.interest) }),
        h("dt", { text: "You repay in total" }), h("dd", { class: "mn-strong", text: moneyExact(l.total) }), h("dt", { text: "Term" }), h("dd", { text: `${l.termDays} days, ${l.installments === "weekly" ? "weekly payments" : "paid at the end"}` })),
      scheduleTable(l.schedule, true),
      note("You repay it yourself from the Loans tab. Nothing is ever taken automatically, but late payments are flagged to the lender.", "warn"));
    openDialog({ title: "Loan offer", body, actions: [{ label: "Close" },
      { label: "Decline", onClick: async () => { const r = await postJson(`/api/biz/loans/${id}/decline`); cx.toast?.(r.message); await cx.refresh?.(); } },
      { label: `Accept ${usd(l.principal)}`, kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/loans/${id}/accept`); cx.toast?.(r.message); await cx.refresh?.(); } }] });
  },
  repay(l, cx, all = false) {
    const due = l.schedule.filter((s) => s.state === "due");
    if (!due.length) return;
    const amount = all ? due.reduce((a, s) => a + s.amount, 0) : due[0].amount;
    confirmDialog({ title: all ? "Pay off the loan" : "Pay the next installment", text: "The money comes out of your in-game balance and goes to the lender. The game server must be online.",
      rows: [["To", `${l.lender} (${l.lenderTicker})`], [all ? `${plural(due.length, "installment")}` : `Due ${fmtDate(due[0].dueAt)}`, moneyExact(amount), true]], label: `Pay ${usd(amount)}`,
      run: () => postJson(`/api/biz/loans/${l.id}/repay`, all ? { all: true } : { installmentId: due[0].id }), then: () => cx.refresh?.() }, cx);
  },
};

function linesBlock(lines) {
  return h("div", { class: "mn-lines" }, ...lines.map((l) => h("div", {}, h("span", {}, lineText(l), l.pct ? h("span", { class: "mn-disc", text: `  ${l.pct}% off` }) : null), h("span", { text: moneyExact(l.total) }))));
}
function scheduleTable(rows, preview) {
  return h("table", { class: "mn-sched" }, h("thead", {}, h("tr", {}, h("th", { text: "Due" }), h("th", { text: "Amount" }), h("th", { text: preview ? "Interest" : "Status" }))),
    h("tbody", {}, ...rows.map((s) => h("tr", { class: s.overdue ? "late" : "" }, h("td", { text: fmtDate(s.dueAt) }), h("td", { text: moneyExact(s.amount) }), h("td", { text: preview ? moneyExact(s.interest) : s.state === "paid" ? `Paid ${fmtDate(s.paidAt)}` : s.overdue ? "Overdue" : "Due" })))));
}

// =====================================================================================================================
// the workspace
// =====================================================================================================================
export function mountMoney(el, ctx) {
  const company = ctx.company || {};
  const cid = Number(company.id);
  const role = company.role || (company.mine ? "founder" : "cofounder");
  const isFounder = role === "founder";
  const root = h("div", { class: "mn" });
  el.replaceChildren(root);
  let tab = "invoices", alive = true, badges = {};
  const body = h("div", { class: "mn-pane" });
  const cx = { toast: (m) => ctx.toast?.(m), refresh: () => paint(), me: ctx.me };
  const TABS = [["invoices", "Invoices"], ["orders", "Quotes & orders"], ["escrow", "Escrow"], ["loans", "Loans"], ["reports", "Reports"]];

  const tabsEl = () => h("div", { class: "mn-tabs", role: "tablist", "aria-label": "Money" }, ...TABS.map(([k, t]) => h("button", { type: "button", role: "tab", class: "mn-tab", "aria-selected": String(tab === k), onclick: () => { tab = k; drawTabs(); paint(); } }, t, badges[k] ? h("span", { class: "mn-badge", text: String(badges[k]) }) : null)));
  const head = h("div");
  const drawTabs = () => head.replaceChildren(tabsEl());
  drawTabs();
  root.append(head, body);

  async function paint() {
    if (!alive) return;
    const mine = ++paintId;
    body.replaceChildren(skeleton());
    try {
      const view = await ({ invoices: invoicesTab, orders: ordersTab, escrow: escrowTab, loans: loansTab, reports: reportsTab }[tab])();
      if (alive && mine === paintId) body.replaceChildren(view);
    } catch (e) { if (alive && mine === paintId) body.replaceChildren(failure(e.message, paint)); }
  }
  let paintId = 0;

  // ---------- invoices + recurring ----------
  async function invoicesTab() {
    const [b2b, rec] = await Promise.all([getJson("/api/b2b"), getJson(`/api/biz/recurring?companyId=${cid}`)]);
    const inbox = b2b.inbox.filter((i) => i.toId === cid), sent = b2b.sent.filter((i) => i.fromId === cid);
    const unpaid = inbox.filter((i) => i.status === "pending").length;
    badges.invoices = unpaid; drawTabs();
    const out = rec.out.filter((r) => r.status !== "ended"), inc = rec.in.filter((r) => r.status !== "ended");
    const max = b2b.rules.invoiceMax;
    return h("div", { class: "mn-pane" },
      h("div", { class: "mn-cards" },
        stat("To pay", money(inbox.filter((i) => i.status === "pending").reduce((a, i) => a + i.amount, 0)), plural(unpaid, "unpaid invoice")),
        stat("Waiting to be paid", money(sent.filter((i) => i.status === "pending").reduce((a, i) => a + i.amount, 0)), `${b2b.rules.feePct}% fee on ${b2b.rules.tier}`),
        stat("Recurring", `${out.length}/${rec.max}`, "active plans you send")),
      h("div", { class: "mn-head" }, h("h3", { text: "Recurring invoices" }), h("div", { class: "mn-actions" }, btn("New recurring invoice", () => recurringDialog(max, rec), "primary"))),
      out.length ? h("div", { class: "mn-list" }, ...out.map((r) => recurringCard(r, false))) : empty("No recurring invoices yet", "Bill the same company every week or month without lifting a finger."),
      inc.length ? h("div", { class: "mn-list" }, h("h3", { text: "Recurring invoices you receive" }), ...inc.map((r) => recurringCard(r, true))) : null,
      h("div", { class: "mn-head" }, h("h3", { text: "Invoices to pay" }), h("div", { class: "mn-actions" }, btn("Send an invoice", () => invoiceDialog(max)))),
      inbox.length ? h("div", { class: "mn-list" }, ...inbox.map(invoiceIn)) : empty("Nothing to pay", "Invoices addressed to your company show up here."),
      h("h3", { text: "Invoices you sent" }),
      sent.length ? h("div", { class: "mn-list" }, ...sent.map(invoiceOut)) : empty("No invoices sent"));
  }
  function recurringCard(r, incoming) {
    const other = incoming ? `${r.from} (${r.fromTicker})` : `${r.to} (${r.toTicker})`;
    const mineSide = incoming ? "payer" : "seller";
    const canResume = r.status === "paused" && (r.pausedBy === mineSide || r.pausedBy === "system" || !r.pausedBy);
    return h("div", { class: "mn-item" },
      h("div", { class: "mn-top" }, h("b", { text: other }), status(r.status), r.autoPay ? pill("Auto-pay", "accent") : null, h("span", { class: "mn-amt", text: `${usd(r.amount)} ${r.every}` })),
      h("div", { class: "mn-sub", text: [r.note, r.status === "active" ? `Next ${fmtDate(r.nextAt)}` : r.status === "paused" ? (r.pausedBy === "system" ? "Paused automatically" : `Paused by the ${r.pausedBy}`) : "", r.runsLeft != null ? `${plural(r.runsLeft, "invoice")} left` : r.endsAt ? `Ends ${fmtDate(r.endsAt)}` : "", `${plural(r.runsDone, "invoice")} so far`].filter(Boolean).join(" · ") }),
      h("div", { class: "mn-foot" },
        r.status === "active" ? btn("Pause", () => doPost(`/api/biz/recurring/${r.id}/pause`, {}, cx), "sm") : null,
        canResume ? btn("Resume", () => doPost(`/api/biz/recurring/${r.id}/resume`, {}, cx), "sm") : null,
        incoming && r.canAutoPay ? btn(r.autoPay ? "Turn auto-pay off" : "Turn on auto-pay", () => autoPayDialog(r), "sm") : null,
        btn(incoming ? "Cancel on my side" : "Cancel", () => confirmDialog({ title: "Cancel recurring invoice", text: "No new invoices will be made. Invoices already sent stay as they are.", rows: [["With", other], ["Amount", `${usd(r.amount)} ${r.every}`]], label: "Cancel it", kind: "", run: () => postJson(`/api/biz/recurring/${r.id}/cancel`), then: () => paint() }, cx), "sm danger")));
  }
  function autoPayDialog(r) {
    if (r.autoPay) return confirmDialog({ title: "Turn off auto-pay", text: "You'll pay each new invoice yourself.", label: "Turn off", kind: "", run: () => postJson(`/api/biz/recurring/${r.id}/autopay`, { on: false }), then: () => paint() }, cx);
    confirmDialog({ title: "Turn on auto-pay", text: `Each time ${r.from} sends this invoice, ${usd(r.amount)} is paid from your in-game balance on its own.`,
      rows: [["To", `${r.from} (${r.fromTicker})`], ["Each time", `${usd(r.amount)} ${r.every}`, true]], warn: "Only if the game server is online and you have enough money. Otherwise the invoice simply waits for you. You can turn this off any time.", label: "Turn on auto-pay",
      run: () => postJson(`/api/biz/recurring/${r.id}/autopay`, { on: true }), then: () => paint() }, cx);
  }
  function invoiceIn(i) {
    return h("div", { class: "mn-item" },
      h("div", { class: "mn-top" }, h("b", { text: `${i.from} (${i.fromTicker})` }), status(i.status), h("span", { class: "mn-amt", text: usd(i.amount) })),
      i.note ? h("div", { class: "mn-sub", text: i.note }) : null,
      h("div", { class: "mn-foot" }, h("span", { class: "mn-sub", text: ago(i.at) }),
        i.status === "pending" ? [isFounder ? btn(`Pay ${usd(i.amount)}`, () => confirmDialog({ title: "Pay invoice", text: "The money comes out of your in-game balance. The game server must be online.", rows: [["To", `${i.from} (${i.fromTicker})`], ["You pay", moneyExact(i.amount), true]], label: `Pay ${usd(i.amount)}`, run: () => postJson("/api/b2b/invoices/pay", { id: i.id }), then: () => paint() }, cx), "primary sm") : pill("Only the Founder pays"),
          btn("Decline", () => doPost("/api/b2b/invoices/decline", { id: i.id }, cx), "sm")] : null));
  }
  function invoiceOut(i) {
    return h("div", { class: "mn-item" },
      h("div", { class: "mn-top" }, h("b", { text: `${i.to} (${i.toTicker})` }), status(i.status), h("span", { class: "mn-amt", text: usd(i.amount) })),
      i.note ? h("div", { class: "mn-sub", text: i.note }) : null,
      h("div", { class: "mn-foot" }, h("span", { class: "mn-sub", text: i.status === "paid" ? `You received ${usd(i.amount - i.fee)} after the ${usd(i.fee)} fee` : ago(i.at) }),
        i.status === "pending" ? btn("Cancel", () => doPost("/api/b2b/invoices/cancel", { id: i.id }, cx), "sm") : null));
  }
  function invoiceDialog(max) {
    const to = input({ maxlength: 5, placeholder: "e.g. STAR", autocapitalize: "characters" }), amt = input({ type: "number", min: 1, max: max / 100, step: 0.01, inputmode: "decimal", placeholder: "0.00" }), nt = input({ maxlength: 100, placeholder: "What is it for?" });
    openDialog({ title: "Send an invoice", body: h("div", { class: "mn-form" }, label("To (company ticker)", to), label("Amount in dollars", amt, `Up to ${usd(max)}`), label("For", nt)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => { const r = await postJson("/api/b2b/invoices", { fromId: cid, toTicker: to.value.trim().toUpperCase(), amount: cents(amt.value), note: nt.value }); cx.toast(r.message); await paint(); } }] });
  }
  function recurringDialog(max, rec) {
    if (rec.out.filter((r) => r.status === "active" || r.status === "paused").length >= rec.max) { cx.toast(`A company can have ${rec.max} recurring invoices. Cancel one first.`); return; }
    const to = input({ maxlength: 5, placeholder: "e.g. STAR", autocapitalize: "characters" }), amt = input({ type: "number", min: 1, max: max / 100, step: 0.01, inputmode: "decimal", placeholder: "0.00" });
    const every = select([["weekly", "Every week"], ["monthly", "Every month"]], "monthly"), nt = input({ maxlength: 100, placeholder: "What is it for?" });
    const start = select([["0", "Right away"], ["7", "In a week"], ["30", "In a month"]], "0"), runs = input({ type: "number", min: 1, max: 120, inputmode: "numeric", placeholder: "No limit" }), endDate = input({ type: "date" });
    openDialog({ title: "New recurring invoice", body: h("div", { class: "mn-form" },
      h("p", { class: "mn-sub", text: "A normal invoice is created on schedule. The other company pays it as usual, or turns on auto-pay if they want to." }),
      label("To (company ticker)", to), h("div", { class: "mn-grid2" }, label("Amount in dollars", amt, `Up to ${usd(max)}`), label("How often", every)), label("For", nt),
      h("div", { class: "mn-grid2" }, label("First invoice", start), label("Number of invoices", runs, "Optional")), label("Stop on (optional)", endDate)),
    actions: [{ label: "Cancel" }, { label: "Set up", kind: "primary", onClick: async () => {
      const r = await postJson("/api/biz/recurring", { fromId: cid, toTicker: to.value.trim().toUpperCase(), amount: cents(amt.value), note: nt.value, every: every.value, startInDays: Number(start.value), runs: runs.value || undefined, endDate: endDate.value || undefined });
      cx.toast(r.message); await paint(); } }] });
  }

  // ---------- quotes + orders ----------
  async function ordersTab() {
    const [qs, os, cat] = await Promise.all([getJson(`/api/biz/quotes?companyId=${cid}`), getJson(`/api/biz/orders?companyId=${cid}`), company.ticker ? getJson(`/api/biz/catalog/${company.ticker}`).catch(() => null) : null]);
    const toAnswer = qs.received.filter((q) => q.status === "sent"), openSent = qs.sent.filter((q) => q.status === "sent");
    const all = [...os.selling.map((o) => ({ ...o, side: "selling" })), ...os.buying.map((o) => ({ ...o, side: "buying" }))].sort((a, b) => b.id - a.id);
    const pending = all.filter((o) => (o.status === "ordered" || o.status === "delivered" || (o.status === "paid" && !o.delivered)) && o.status !== "cancelled");
    badges.orders = toAnswer.length + all.filter((o) => o.can.deliver).length; drawTabs();
    const history = qs.received.filter((q) => q.status !== "sent" && q.fromId !== cid).slice(0, 5);
    return h("div", { class: "mn-pane" },
      h("div", { class: "mn-cards" }, stat("Quotes to answer", String(toAnswer.length)), stat("Open orders", String(pending.length), `${os.selling.filter((o) => o.can.deliver).length} to deliver`), stat("Quotes you sent", String(openSent.length), "waiting for an answer")),
      h("div", { class: "mn-actions" }, btn("New quote", () => quoteDialog(cat), "primary"), btn("Bulk order", () => bulkDialog()), isFounder || role === "cofounder" ? btn("Volume discounts", () => tiersDialog(cat)) : null),
      toAnswer.length ? h("div", { class: "mn-list" }, h("h3", { text: "Quotes to answer" }), ...toAnswer.map(quoteCard)) : null,
      h("h3", { text: "Orders" }),
      all.length ? h("div", { class: "mn-list" }, ...all.map(orderCard)) : empty("No orders yet", "Send a quote, accept one, or place a bulk order and it shows up here."),
      openSent.length ? h("div", { class: "mn-list" }, h("h3", { text: "Quotes you sent" }), ...openSent.map(quoteCard)) : null,
      history.length ? h("div", { class: "mn-list" }, h("h3", { text: "Recent quotes" }), ...history.map(quoteCard)) : null);
  }
  function quoteCard(q) {
    const incoming = q.toId === cid;
    return h("div", { class: "mn-item" },
      h("div", { class: "mn-top" }, h("b", { text: incoming ? `${q.from} (${q.fromTicker})` : `${q.to} (${q.toTicker})` }), status(q.status), h("span", { class: "mn-amt", text: usd(q.total) })),
      h("details", { class: "mn-details" }, h("summary", { text: `${plural(q.lines.length, "line")}${q.notes ? " and a note" : ""}` }), linesBlock(q.lines), q.notes ? h("p", { class: "mn-sub", text: q.notes }) : null),
      h("div", { class: "mn-foot" }, h("span", { class: "mn-sub", text: q.status === "sent" ? `Valid until ${fmtDate(q.validUntil)}` : ago(q.createdAt) }),
        q.status === "sent" && incoming ? [btn("Review", () => flows.reviewQuote(q.id, cx), "primary sm")] : null,
        q.status === "sent" && !incoming ? btn("Cancel quote", () => doPost(`/api/biz/quotes/${q.id}/cancel`, {}, cx), "sm") : null));
  }
  function stepsOf(o) {
    const delivered = o.delivered, paid = o.status === "paid", closed = o.status === "cancelled";
    const s = (k, text, done, now) => h("span", { class: `mn-step ${done ? "done" : now ? "now" : ""}` }, h("i"), text);
    if (closed) return h("div", { class: "mn-steps" }, pill("Cancelled"));
    return h("div", { class: "mn-steps", role: "list", "aria-label": "Order progress" }, s("o", "Ordered", true), s("d", "Delivered", delivered, !delivered), s("p", o.escrow?.state === "held" ? "In escrow" : "Paid", paid, delivered && !paid));
  }
  function orderCard(o) {
    const selling = o.side === "selling", e = o.escrow;
    return h("div", { class: "mn-item" },
      h("div", { class: "mn-top" }, h("b", { text: `#${o.id} · ${selling ? `to ${o.buyer}` : `from ${o.seller}`}` }), e ? status(e.state) : status(o.status), h("span", { class: "mn-amt", text: usd(o.total) })),
      stepsOf(o),
      h("details", { class: "mn-details" }, h("summary", { text: plural(o.lines.length, "line") }), linesBlock(o.lines)),
      h("div", { class: "mn-foot" }, h("span", { class: "mn-sub", text: `${selling ? "You sell" : "You buy"} · ${ago(o.createdAt)}${e?.state === "held" ? ` · deadline in ${left(e.deadline)}` : ""}` }),
        o.can.deliver ? btn("Mark delivered", () => flows.deliver(o, cx), "primary sm") : null,
        o.can.pay ? btn(`Pay ${usd(o.total)}`, () => flows.pay(o, cx), "primary sm") : null,
        o.can.escrow ? btn("Pay with escrow", () => flows.escrow(o, cx), "sm") : null,
        o.can.confirm ? btn("Confirm delivery", () => flows.confirmDelivery(o, cx), "primary sm") : null,
        o.can.cancel ? btn("Cancel", () => flows.cancelOrder(o, cx), "sm danger") : null,
        !selling && o.status === "ordered" && o.invoiceStatus === "pending" && !isFounder ? pill("The Founder pays") : null));
  }

  // a line editor shared by quotes
  function quoteDialog(cat) {
    const products = cat?.products || [];
    const to = input({ maxlength: 5, placeholder: "e.g. STAR", autocapitalize: "characters" });
    const days = input({ type: "number", min: 1, max: 30, value: 7, inputmode: "numeric" }), nt = h("textarea", { class: "input", rows: 2, maxlength: 200, placeholder: "Delivery details, thanks, terms..." });
    const rows = []; const list = h("div", { class: "mn-form" }); const total = h("dd", { class: "mn-strong", text: "$0" });
    const sumLine = () => {
      let t = 0;
      for (const r of rows) {
        const qty = Math.max(0, Math.floor(Number(r.qty.value) || 0));
        if (r.kind.value === "product") { const p = products.find((x) => x.id === Number(r.product.value)); if (p) { const pct = volumePct(p.tiers, qty); t += lineTotal(qty, p.price, pct); r.hint.textContent = pct ? `${pct}% volume discount applied` : p.tiers.length ? `Next discount from ${(p.tiers.find((x) => x.min > qty) || {}).min || "-"} pieces` : ""; } }
        else t += lineTotal(qty, cents(r.unit.value) || 0, 0);
      }
      total.textContent = moneyExact(t);
    };
    const addRow = () => {
      const kind = select(products.length ? [["product", "From my products"], ["custom", "Custom line"]] : [["custom", "Custom line"]], products.length ? "product" : "custom");
      const product = select(products.map((p) => [p.id, `${p.name} (${usd(p.price)})`])), name = input({ maxlength: 60, placeholder: "What are you selling?" });
      const qty = input({ type: "number", min: 1, max: 100000, value: 1, inputmode: "numeric" }), unit = input({ type: "number", min: 0, step: 0.01, inputmode: "decimal", placeholder: "Price each" });
      const hint = h("span", { class: "mn-disc" });
      const box = h("div", { class: "mn-linebox" }); const r = { kind, product, name, qty, unit, hint, box };
      const redraw = () => { const prod = kind.value === "product"; box.replaceChildren(h("div", { class: "mn-grid2" }, label("Line", kind), prod ? label("Product", product) : label("Item", name)),
        h("div", { class: "mn-grid2" }, label("Quantity", qty), prod ? h("div", { class: "mn-fl" }, "Price", h("span", { class: "mn-sub", text: "From your product list" }), hint) : label("Price each ($)", unit)),
        h("div", { class: "mn-foot" }, btn("Remove line", () => { rows.splice(rows.indexOf(r), 1); box.remove(); sumLine(); }, "sm danger"))); sumLine(); };
      kind.addEventListener("change", redraw); for (const c of [product, qty, unit]) c.addEventListener("input", sumLine);
      rows.push(r); list.append(box); redraw();
    };
    addRow();
    const body = h("div", { class: "mn-form" }, label("To (company ticker)", to), list, btn("Add another line", () => { if (rows.length < 15) addRow(); }, "sm"),
      h("dl", { class: "mn-sum" }, h("dt", { text: "Quote total" }), total), h("div", { class: "mn-grid2" }, label("Valid for (days)", days), h("div")), label("Note for the buyer (optional)", nt),
      note("The buyer can accept or decline. Accepting creates an order and a normal invoice. Volume discounts from your product list are applied automatically."));
    openDialog({ title: "New quote", body, actions: [{ label: "Cancel" }, { label: "Send quote", kind: "primary", onClick: async () => {
      const lines = rows.map((r) => (r.kind.value === "product" ? { productId: Number(r.product.value), qty: Number(r.qty.value) } : { name: r.name.value, qty: Number(r.qty.value), unit: cents(r.unit.value) || 0 }));
      const r = await postJson("/api/biz/quotes", { fromId: cid, toTicker: to.value.trim().toUpperCase(), lines, notes: nt.value, validDays: Number(days.value) }); cx.toast(r.message); await paint(); } }] });
  }
  // volume discount editor (the seller's own products)
  function tiersDialog(cat) {
    const products = cat?.products || [];
    if (!products.length) { cx.toast("Add products to your storefront first, then set volume discounts here."); return; }
    const host = h("div", { class: "mn-form" });
    const editors = products.map((p) => {
      const rows = (p.tiers.length ? p.tiers : []).map((t) => ({ min: t.min, pct: t.pct })); const box = h("div", { class: "mn-linebox" });
      const draw = () => box.replaceChildren(h("div", { class: "mn-top" }, h("b", { text: p.name }), h("span", { class: "mn-amt", text: usd(p.price) })),
        ...rows.map((t, i) => { const m = input({ type: "number", min: 2, value: t.min, inputmode: "numeric", "aria-label": "From quantity" }), pc = input({ type: "number", min: 1, max: 30, value: t.pct, inputmode: "numeric", "aria-label": "Percent off" });
          m.addEventListener("input", () => { t.min = Number(m.value); }); pc.addEventListener("input", () => { t.pct = Number(pc.value); });
          return h("div", { class: "mn-grid2" }, label("From (pieces)", m), h("div", { class: "mn-fl" }, label("Percent off (max 30)", pc), btn("Remove", () => { rows.splice(i, 1); draw(); }, "sm danger"))); }),
        rows.length < 5 ? btn("Add a discount step", () => { rows.push({ min: rows.length ? rows.at(-1).min * 2 : 10, pct: rows.length ? Math.min(30, rows.at(-1).pct + 5) : 5 }); draw(); }, "sm") : null);
      draw(); host.append(box); return { p, rows };
    });
    openDialog({ title: "Volume discounts", body: h("div", { class: "mn-form" }, h("p", { class: "mn-sub", text: "Bigger orders pay less per piece. Buyers see these steps on bulk orders and in quotes. Up to 30% off, 5 steps per product." }), host),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { for (const e of editors) { const same = JSON.stringify(e.rows) === JSON.stringify(e.p.tiers); if (!same) await postJson(`/api/biz/products/${e.p.id}/tiers`, { tiers: e.rows }); } cx.toast("Volume discounts saved."); await paint(); } }] });
  }
  // bulk order from another company's catalog
  function bulkDialog() {
    const to = input({ maxlength: 5, placeholder: "e.g. STAR", autocapitalize: "characters" }); const out = h("div", { class: "mn-form" }); let cat = null;
    const load = btn("Show products", async () => {
      out.replaceChildren(skeleton(1));
      try { cat = await getJson(`/api/biz/catalog/${to.value.trim().toUpperCase()}`); } catch (e) { out.replaceChildren(note(e.message, "warn")); return; }
      if (!cat.products.length) { out.replaceChildren(note(`${cat.company.name} hasn't listed any products yet.`)); return; }
      const prod = select(cat.products.map((p) => [p.id, `${p.name} (${usd(p.price)} each)`])), qty = input({ type: "number", min: 1, max: 100000, value: 10, inputmode: "numeric" });
      const tiers = h("div"), sum = h("dl", { class: "mn-sum" });
      const upd = () => {
        const p = cat.products.find((x) => x.id === Number(prod.value)), q = Math.max(0, Math.floor(Number(qty.value) || 0)), pct = volumePct(p.tiers, q), t = lineTotal(q, p.price, pct);
        tiers.replaceChildren(p.tiers.length ? h("table", { class: "mn-tiers" }, h("thead", {}, h("tr", {}, h("th", { text: "Order at least" }), h("th", { text: "You save" }))), h("tbody", {}, ...p.tiers.map((x) => h("tr", { class: pct === x.pct ? "on" : "" }, h("td", { text: `${x.min} pieces` }), h("td", { text: `${x.pct}%` }))))) : h("p", { class: "mn-sub", text: "No volume discounts on this product." }));
        sum.replaceChildren(h("dt", { text: `${q} x ${usd(p.price)}` }), h("dd", { text: moneyExact(q * p.price) }), h("dt", { text: pct ? `Volume discount (${pct}%)` : "Volume discount" }), h("dd", { class: pct ? "mn-pos" : "", text: pct ? `-${moneyExact(q * p.price - t)}` : "none" }), h("dt", { text: "Order total" }), h("dd", { class: "mn-strong", text: moneyExact(t) }));
        place.disabled = !(q >= 1 && t >= 100); place.onclick = () => confirmDialog({ title: "Place bulk order", text: `This creates an order with ${cat.company.name} and an invoice. Nothing is charged until you pay it (or use escrow) from the order.`,
          rows: [["Seller", `${cat.company.name} (${cat.company.ticker})`], ["Item", `${q} x ${p.name}`], ["Total", moneyExact(t), true]], label: "Place order", run: () => postJson("/api/biz/bulk-order", { buyerId: cid, sellerTicker: cat.company.ticker, productId: p.id, qty: q }), then: () => { tab = "orders"; drawTabs(); return paint(); } }, cx);
      };
      const place = btn("Place order", () => {}, "primary"); prod.addEventListener("input", upd); qty.addEventListener("input", upd);
      out.replaceChildren(label("Product", prod), label("How many?", qty), tiers, sum, place); upd();
    }, "sm");
    to.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); load.click(); } });
    openDialog({ title: "Bulk order", body: h("div", { class: "mn-form" }, h("p", { class: "mn-sub", text: "Order many pieces from another company's product list and get its volume discount." }), label("Seller's ticker", to), load, out), actions: [{ label: "Close" }] });
  }

  // ---------- escrow ----------
  async function escrowTab() {
    const os = await getJson(`/api/biz/orders?companyId=${cid}`);
    const all = [...os.selling.map((o) => ({ ...o, side: "selling" })), ...os.buying.map((o) => ({ ...o, side: "buying" }))].filter((o) => o.escrow).sort((a, b) => b.id - a.id);
    const held = all.filter((o) => o.escrow.state === "held");
    badges.escrow = all.filter((o) => o.can.confirm).length; drawTabs();
    const sum = (list) => list.reduce((a, o) => a + o.escrow.amount, 0);
    return h("div", { class: "mn-pane" },
      h("div", { class: "mn-cards" }, stat("You are holding", money(sum(held.filter((o) => o.side === "buying"))), "paid by you, not yet released"), stat("Coming to you", money(sum(held.filter((o) => o.side === "selling"))), "when the buyer confirms"), stat("Open escrows", String(held.length))),
      note("How escrow works: the buyer pays into escrow, the seller delivers, the buyer confirms and the money is released. If nothing happens, it's released after the deadline, or refunded if the seller never delivers. Disputes are settled by staff."),
      all.length ? h("div", { class: "mn-list" }, ...all.map(escrowCard)) : empty("No escrow yet", "Choose \"Pay with escrow\" on an order to protect a purchase."));
  }
  function escrowCard(o) {
    const e = o.escrow, selling = o.side === "selling", late = e.state === "held" && new Date(e.deadline) < new Date() && !o.delivered;
    return h("div", { class: `mn-item ${e.disputed && e.state === "held" ? "alert" : ""}` },
      h("div", { class: "mn-top" }, h("b", { text: `#${o.id} · ${selling ? `from ${o.buyer}` : `to ${o.seller}`}` }), status(e.state), e.disputed && e.state === "held" ? pill("Disputed", "bad") : null, h("span", { class: "mn-amt", text: usd(e.amount) })),
      stepsOf(o),
      h("div", { class: "mn-sub", text: e.state === "held" ? (o.delivered ? "Delivered. Waiting for the buyer to confirm." : late ? "The delivery deadline has passed." : `Deliver by ${fmtDate(e.deadline)} (${left(e.deadline)} left)`) + (e.refundRequestedAt ? " · refund requested" : "") : e.state === "released" ? `Released to the seller (fee ${usd(e.fee)})` : "Refunded to the buyer" }),
      e.reason && e.disputed ? h("p", { class: "mn-sub", text: `Dispute: ${e.reason}` }) : null,
      h("div", { class: "mn-foot" },
        o.can.deliver ? btn("Mark delivered", () => flows.deliver(o, cx), "primary sm") : null,
        o.can.confirm ? btn("Confirm delivery", () => flows.confirmDelivery(o, cx), "primary sm") : null,
        o.can.refundRequest ? btn("Ask for a refund", () => flows.refundRequest(o, cx), "sm") : null,
        o.can.dispute ? btn("Open dispute", () => flows.dispute(o, cx), "sm danger") : null,
        o.can.refundNow ? btn("Refund the buyer", () => flows.refundNow(o, cx), "sm") : null));
  }

  // ---------- loans ----------
  async function loansTab() {
    const d = await getJson(`/api/biz/loans?companyId=${cid}`);
    const offers = d.borrowed.filter((l) => l.status === "offered"), debts = d.borrowed.filter((l) => l.status === "active"), lent = d.lent;
    const owed = debts.reduce((a, l) => a + l.outstanding, 0), outstanding = lent.filter((l) => l.status === "active").reduce((a, l) => a + l.outstanding, 0);
    badges.loans = offers.length + debts.filter((l) => l.overdue).length; drawTabs();
    const closed = d.borrowed.filter((l) => !["offered", "active"].includes(l.status));
    return h("div", { class: "mn-pane" },
      h("div", { class: "mn-cards" }, stat("You owe", money(owed), plural(debts.length, "open loan"), owed ? "mn-neg" : ""), stat("Owed to you", money(outstanding), "still to come in", outstanding ? "mn-pos" : ""), stat("Offers waiting", String(offers.length))),
      h("div", { class: "mn-actions" }, isFounder ? btn("Offer a loan", () => loanDialog(d.limits), "primary") : pill("Only the Founder lends or borrows")),
      offers.length ? h("div", { class: "mn-list" }, h("h3", { text: "Offers to you" }), ...offers.map((l) => loanCard(l, "in"))) : null,
      h("h3", { text: "Loans you took" }), debts.length ? h("div", { class: "mn-list" }, ...debts.map((l) => loanCard(l, "in"))) : empty("No loans taken"),
      h("h3", { text: "Loans you gave" }), lent.length ? h("div", { class: "mn-list" }, ...lent.map((l) => loanCard(l, "out"))) : empty("No loans given", "Offer another company a loan. You can have up to 3 open at a time."),
      closed.length ? h("div", { class: "mn-list" }, h("h3", { text: "Closed" }), ...closed.slice(0, 5).map((l) => loanCard(l, "in"))) : null);
  }
  function loanCard(l, dir) {
    const incoming = dir === "in", other = incoming ? `${l.lender} (${l.lenderTicker})` : `${l.borrower} (${l.borrowerTicker})`;
    return h("div", { class: `mn-item ${l.overdue ? "alert" : ""}` },
      h("div", { class: "mn-top" }, h("b", { text: incoming ? `From ${other}` : `To ${other}` }), status(l.status), l.overdue ? pill("Overdue", "bad") : null, h("span", { class: "mn-amt", text: usd(l.principal) })),
      h("div", { class: "mn-sub", text: `${l.rate}% flat interest · ${l.termDays} days · ${l.installments === "weekly" ? "weekly payments" : "pay at the end"} · repays ${usd(l.total)}` }),
      l.status === "active" || l.status === "repaid" ? h("div", { class: "mn-sub", text: `Repaid ${usd(l.repaid)} of ${usd(l.total)}${l.overdue ? ` · ${usd(l.overdueAmount)} is late` : ""}` }) : null,
      l.schedule.length ? h("details", { class: "mn-details" }, h("summary", { text: "Repayment schedule" }), scheduleTable(l.schedule)) : null,
      h("div", { class: "mn-foot" },
        l.can.accept ? btn("Review offer", () => flows.reviewLoan(l.id, cx), "primary sm") : null,
        l.can.repay && l.schedule.some((s) => s.state === "due") ? [btn("Pay next installment", () => flows.repay(l, cx), "primary sm"), l.schedule.filter((s) => s.state === "due").length > 1 ? btn("Pay it all off", () => flows.repay(l, cx, true), "sm") : null] : null,
        l.can.cancel ? btn("Withdraw offer", () => doPost(`/api/biz/loans/${l.id}/cancel`, {}, cx), "sm danger") : null,
        l.status === "offered" && !l.can.accept && incoming ? pill("Only the Founder accepts") : null));
  }
  function loanDialog(limits) {
    const to = input({ maxlength: 5, placeholder: "e.g. STAR", autocapitalize: "characters" }), amt = input({ type: "number", min: limits.min / 100, max: limits.max / 100, step: 1, inputmode: "decimal", placeholder: "0" });
    const rate = input({ type: "number", min: 0, max: limits.rateMax, step: 0.5, value: 5, inputmode: "decimal" }), term = input({ type: "number", min: limits.termMin, max: limits.termMax, value: 30, inputmode: "numeric" });
    const inst = select([["weekly", "Weekly payments"], ["end", "All at the end"]], "end"), nt = input({ maxlength: 100, placeholder: "What is it for? (optional)" });
    const sum = h("dl", { class: "mn-sum" }), sched = h("div");
    const upd = () => {
      const p = cents(amt.value) || 0, bp = Math.round((Number(rate.value) || 0) * 100), t = Math.floor(Number(term.value) || 0);
      if (!(p >= limits.min) || t < limits.termMin) { sum.replaceChildren(h("dt", { text: "Fill in the amount and term" }), h("dd")); sched.replaceChildren(); return; }
      const plan = loanPlan(p, bp, t, inst.value);
      sum.replaceChildren(h("dt", { text: "You lend now" }), h("dd", { text: moneyExact(p) }), h("dt", { text: "Interest (flat)" }), h("dd", { text: moneyExact(plan.interest) }), h("dt", { text: "You get back" }), h("dd", { class: "mn-strong", text: moneyExact(plan.total) }));
      sched.replaceChildren(scheduleTable(plan.rows.map((r) => ({ dueAt: new Date(Date.now() + r.day * 864e5).toISOString(), amount: r.amount, interest: r.interest })), true));
    };
    for (const c of [amt, rate, term, inst]) c.addEventListener("input", upd); upd();
    openDialog({ title: "Offer a loan", body: h("div", { class: "mn-form" },
      h("p", { class: "mn-sub", text: `Lend your own in-game money to another company's Founder, up to ${usd(limits.max)}. It's only taken from you if they accept.` }),
      label("Borrower's company ticker", to), h("div", { class: "mn-grid2" }, label("Amount in dollars", amt), label("Interest (flat %)", rate, `0 to ${limits.rateMax}% for the whole term`)),
      h("div", { class: "mn-grid2" }, label("Term in days", term, `${limits.termMin} to ${limits.termMax}`), label("Repayment", inst)), label("Note", nt), sum, sched,
      note("The borrower repays by hand. Late payments are flagged and you're notified, but nothing is ever collected automatically. The offer stays open for 7 days.", "warn")),
    actions: [{ label: "Cancel" }, { label: "Send offer", kind: "primary", onClick: async () => { const r = await postJson("/api/biz/loans", { lenderId: cid, borrowerTicker: to.value.trim().toUpperCase(), amount: cents(amt.value), ratePct: Number(rate.value), termDays: Number(term.value), installments: inst.value, note: nt.value }); cx.toast(r.message); await paint(); } }] });
  }

  // ---------- reports ----------
  async function reportsTab() {
    const d = await getJson(`/api/biz/pnl?companyId=${cid}`);
    const m = d.months, active = m.some((x) => x.incomeTotal || x.expenseTotal);
    const best = m.reduce((a, x) => (x.net > a.net ? x : a), m[0]);
    const open = new Set();
    const readout = h("div", { class: "mn-readout", "aria-live": "polite", text: "Tap a month to see its numbers." });
    const chartHost = h("div");
    const tbody = h("tbody"), drawTable = () => tbody.replaceChildren(...m.flatMap((x) => [
      h("tr", { class: "rowbtn", tabindex: "0", role: "button", "aria-expanded": String(open.has(x.month)), onclick: () => toggle(x.month), onkeydown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(x.month); } } },
        h("td", { text: x.month.endsWith("-01") || x === m[0] ? `${x.label} ${x.year}` : x.label }), h("td", { text: money(x.incomeTotal) }), h("td", { text: money(x.expenseTotal) }), h("td", { class: x.net > 0 ? "mn-pos" : x.net < 0 ? "mn-neg" : "", text: money(x.net) })),
      ...(open.has(x.month) ? breakdown(x) : [])]));
    const toggle = (k) => { open.has(k) ? open.delete(k) : open.add(k); drawTable(); };
    const breakdown = (x) => [["Invoices and orders (after fees)", x.income.invoices, 1], ["Loan interest received", x.income.interest, 1], ["Other income (Books)", x.income.books || 0, 1], ["Invoices paid", x.expenses.invoices, -1], ["Payroll", x.expenses.payroll, -1], ["Dividends", x.expenses.dividends, -1], ["Loan interest paid", x.expenses.interest, -1], ["Costs logged in Books", x.expenses.books || 0, -1]]
      .filter(([, v]) => v).map(([t, v, s]) => h("tr", { class: "sub" }, h("td", { text: t }), h("td", { colspan: 3, text: `${s > 0 ? "+" : "-"}${moneyExact(v)}` })));
    drawTable();
    chartHost.append(active ? chart(m, readout) : empty("No activity yet", "Invoices, orders, payroll, dividends, loan interest and Books entries from the last 12 months show up here."));
    return h("div", { class: "mn-pane" },
      h("div", { class: "mn-cards" }, stat("Income, 12 months", money(d.totals.income), "", "mn-pos"), stat("Expenses, 12 months", money(d.totals.expenses), "", "mn-neg"), stat("Profit or loss", money(d.totals.net), active ? `Best month: ${best.label}` : "", d.totals.net >= 0 ? "mn-pos" : "mn-neg"), stat("Platform fees", money(d.totals.fees), "already taken off your income")),
      h("div", { class: "mn-head" }, h("h3", { text: "Profit and loss" }), btn("Download CSV", () => downloadCsv(d), "", { disabled: !active })),
      h("div", { class: "mn-chart-card" }, chartHost, active ? h("div", { class: "mn-legend" }, h("span", {}, h("i", { style: "background:var(--ok)" }), "Income"), h("span", {}, h("i", { style: "background:var(--bad)" }), "Expenses"), h("span", {}, h("i", { style: "background:var(--accent-text)" }), "Profit or loss")) : null, active ? readout : null),
      h("div", { class: "mn-tablewrap" }, h("table", { class: "mn-table" }, h("thead", {}, h("tr", {}, h("th", { text: "Month" }), h("th", { text: "Income" }), h("th", { text: "Expenses" }), h("th", { text: "Net" }))), tbody,
        h("tfoot", {}, h("tr", {}, h("td", { text: "Total" }), h("td", { text: money(d.totals.income) }), h("td", { text: money(d.totals.expenses) }), h("td", { class: d.totals.net >= 0 ? "mn-pos" : "mn-neg", text: money(d.totals.net) }))))),
      h("p", { class: "mn-muted", text: "Built from invoices and orders you paid or received (income is after platform fees), loan interest, payroll runs, dividends and what your team logged in Books (Tools > Books). Tap a month for the details." }));
  }
  function downloadCsv(d) {
    const rows = [["Month", "Invoices and orders (net of fees)", "Loan interest received", "Other income (Books)", "Total income", "Invoices paid", "Payroll", "Dividends", "Loan interest paid", "Costs logged in Books", "Total expenses", "Net", "Platform fees (already deducted)"]];
    const c = (v) => (v / 100).toFixed(2);
    for (const x of d.months) rows.push([x.month, c(x.income.invoices), c(x.income.interest), c(x.income.books || 0), c(x.incomeTotal), c(x.expenses.invoices), c(x.expenses.payroll), c(x.expenses.dividends), c(x.expenses.interest), c(x.expenses.books || 0), c(x.expenseTotal), c(x.net), c(x.fees)]);
    rows.push(["Total", "", "", c(d.totals.income), "", "", "", "", c(d.totals.expenses), c(d.totals.net), c(d.totals.fees)]);
    const text = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: `${(d.company.ticker || "company").toLowerCase()}-profit-and-loss.csv` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  paint();
  return () => { alive = false; };
}

// hand-written SVG: income and expense bars per month, profit as a line
function chart(months, readout) {
  const narrow = window.innerWidth < 560, W = narrow ? 360 : 720, H = narrow ? 250 : 270, L = narrow ? 42 : 54, R = 8, T = 14, B = 28, iw = W - L - R, ih = H - T - B;
  const top = Math.max(1, ...months.map((m) => Math.max(m.incomeTotal, m.expenseTotal))), bottom = Math.min(0, ...months.map((m) => m.net));
  const nice = (v) => { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1))); const f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
  const step = nice((top - bottom) / 4), hi = Math.ceil(top / step) * step, lo = Math.floor(bottom / step) * step, span = hi - lo, steps = Math.round(span / step);
  const y = (v) => T + ih - ((v - lo) / span) * ih, x0 = (i) => L + (iw / months.length) * i, cw = iw / months.length, bw = Math.min(18, cw * 0.34);
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const kd of kids) if (kd != null) e.append(kd); return e; };
  const t = (txt, attrs) => { const e = el("text", attrs); e.textContent = txt; return e; };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "mn-chart", role: "img", "aria-label": `Income, expenses and profit for the last ${months.length} months. The table below has the same numbers.` });
  for (let i = 0; i <= steps; i++) { const v = lo + step * i; svg.append(el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? "zero" : "grid" }), t(money(Math.round(v)), { x: L - 8, y: y(v) + 3, "text-anchor": "end" })); }
  if (lo < 0) svg.append(el("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), class: "zero" }));
  const groups = months.map((m, i) => {
    const cx = x0(i) + cw / 2, g = el("g", { tabindex: "0", class: "mn-col", role: "button", "aria-label": `${m.label} ${m.year}: income ${money(m.incomeTotal)}, expenses ${money(m.expenseTotal)}, net ${money(m.net)}` });
    const hit = el("rect", { x: x0(i), y: T, width: cw, height: ih, class: "hit" });
    g.append(hit, el("rect", { x: cx - bw - 1, y: y(m.incomeTotal), width: bw, height: Math.max(0, y(0) - y(m.incomeTotal)), rx: 3, class: "inc" }), el("rect", { x: cx + 1, y: y(m.expenseTotal), width: bw, height: Math.max(0, y(0) - y(m.expenseTotal)), rx: 3, class: "exp" }),
      t(m.label, { x: cx, y: H - 10, "text-anchor": "middle" }), el("title", {}, document.createTextNode(`${m.label} ${m.year}: income ${money(m.incomeTotal)}, expenses ${money(m.expenseTotal)}, net ${money(m.net)}`)));
    const show = () => { groups.forEach((o) => o.hit.classList.remove("on")); hit.classList.add("on"); readout.textContent = `${m.label} ${m.year}: income ${moneyExact(m.incomeTotal)}, expenses ${moneyExact(m.expenseTotal)}, net ${m.net < 0 ? "-" : ""}${moneyExact(Math.abs(m.net))}`; };
    g.addEventListener("click", show); g.addEventListener("focus", show); g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); show(); } });
    return { g, hit };
  });
  groups.forEach((o) => svg.append(o.g));
  const pts = months.map((m, i) => [x0(i) + cw / 2, y(m.net)]);
  svg.append(el("polyline", { points: pts.map((p) => p.join(",")).join(" "), class: "net" }), ...pts.map((p) => el("circle", { cx: p[0], cy: p[1], r: 3.2, class: "dot" })));
  return svg;
}

// =====================================================================================================================
// the home-screen list: everything that waits for the signed-in player, across all their companies
// =====================================================================================================================
export function mountOrdersInbox(el, ctx = {}) {
  const root = h("div", { class: "mn mn-inbox" });
  el.replaceChildren(root);
  let alive = true;
  const cx = { toast: (m) => ctx.toast?.(m), refresh: async () => { await load(); await ctx.reload?.(); } };
  async function load() {
    if (alive) root.replaceChildren(skeleton(2));
    let d;
    try { d = await getJson("/api/biz/inbox"); } catch (e) { if (alive) root.replaceChildren(failure(e.message, load)); return; }
    if (!alive) return;
    if (!d.items.length) { root.replaceChildren(empty("All caught up", "Quotes, deliveries and loans that need you will show up here.")); return; }
    root.replaceChildren(...d.items.map((i) => h("div", { class: `mn-inrow ${i.overdue ? "alert" : ""}` },
      h("b", { text: i.title }), h("span", { class: "mn-sub", text: `${i.company} · ${usd(i.amount)}${i.due ? ` · ${i.overdue ? "overdue" : `by ${fmtDate(i.due)}`}` : ""}` }),
      btn(i.action, () => act(i), i.type === "repay" || i.type === "quote" ? "primary sm" : "sm"))));
  }
  async function act(i) {
    try {
      if (i.type === "quote") return flows.reviewQuote(i.id, cx);
      if (i.type === "loan") return flows.reviewLoan(i.id, cx);
      const needOrder = ["deliver", "pay", "confirm"].includes(i.type);
      if (needOrder) {
        const os = await getJson(`/api/biz/orders?companyId=${i.companyId}`);
        const o = [...os.selling, ...os.buying].find((x) => x.id === i.id);
        if (!o) { cx.toast("That order isn't open any more."); return load(); }
        if (i.type === "deliver") return flows.deliver(o, cx);
        if (i.type === "confirm") return flows.confirmDelivery(o, cx);
        if (o.can.pay) return flows.pay(o, cx);
        cx.toast("Only the company's Founder can pay this order.");
        return;
      }
      if (i.type === "repay") {
        const d = await getJson(`/api/biz/loans?companyId=${i.companyId}`);
        const l = d.borrowed.find((x) => x.id === i.id);
        if (!l) { cx.toast("That loan isn't open any more."); return load(); }
        return flows.repay(l, cx);
      }
    } catch (e) { cx.toast(e.message || "That didn't work."); }
  }
  load();
  return () => { alive = false; };
}
