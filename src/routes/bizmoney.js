// Galaxy Business: money tools between companies.
//   1. Recurring invoices (weekly / monthly), created by cron as ordinary pending invoices; the payer's Founder may switch on auto-pay.
//   2. Quotes and orders (a seller sends a priced quote, the buyer accepts, it becomes an order plus a normal invoice).
//   3. Volume discounts per product, and bulk orders that use them.
//   4. Escrow for an order (buyer's money is held until the buyer confirms, or the deadline passes).
//   5. Company loans (Founder to Founder, simple interest, repaid by the borrower, never collected automatically).
//   6. Profit and loss per company and month.
// Money rules (same as invoices and dividends): the game server is the only authority on balances (`debit`), payouts go
// through the rewards queue (game_rewards, delivered even when the server is offline), and every change of shared state is
// ONE statement guarded by the state we read, so a double click or two people at once can never pay or release twice.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, bizTier, debit, pay, dollars } from "./stocks.js";
import { payInvoiceCore } from "./b2b.js";
import { sendRewards } from "./rewards.js";
import { notify } from "./notify.js";
import { BIZ_TIERS } from "../../public/js/stock-math.js";

export const LIMITS = {
  recurring: 5, openQuotes: 20, openOrders: 30, lines: 15, qty: 100_000, tiers: 5, maxDiscount: 30,
  loanMax: 2_000_000, loanMin: 1_000, loansOpen: 3, rateMaxBp: 2_000, termMin: 7, termMax: 60, loanOfferDays: 7,
  escrowMinDays: 3, escrowMaxDays: 30, escrowGraceDays: 3, escrowReviewDays: 2, unpaidPerPlan: 3,
};

// ---------- small helpers ----------
const num = (v) => Math.floor(Number(v) || 0);
const intIn = (v, lo, hi, label) => {
  const n = Math.round(Number(v));
  if (!(n >= lo && n <= hi)) throw new HttpError(400, `${label} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}.`);
  return n;
};
const text = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
const cents = (n) => Number(n || 0);

async function start(request, env, { write = false, key = "biz", link = true } = {}) {
  const sql = getDb(env);
  const who = link ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `bizm:${key}:${who.user.id}`);
  return { sql, who };
}

// The companies this player runs: Founder or Co-Founder. Returns Map(id -> "founder" | "cofounder").
async function myRoles(sql, xuid) {
  const rows = await sql`
    SELECT c.id, 'founder' AS role FROM companies c WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND c.owner_xuid = ${xuid}
    UNION ALL
    SELECT c.id, 'cofounder' FROM companies c JOIN company_members m ON m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder' WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'`;
  return new Map(rows.map((r) => [Number(r.id), r.role]));
}
async function runs(sql, who, id, needFounder = false) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${num(id)} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "That company isn't active.");
  const isFounder = c.owner_xuid === who.xuid;
  let leader = isFounder;
  if (!leader) { const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${who.xuid} AND role = 'cofounder'`; leader = Boolean(m); }
  if (!leader) throw new HttpError(403, "You don't run that company.");
  if (needFounder && !isFounder) throw new HttpError(403, "Only the Founder can do that.");
  return { ...c, id: Number(c.id), isFounder };
}
async function byTicker(sql, ticker) {
  const [c] = await sql`SELECT * FROM companies WHERE ticker = ${String(ticker || "").trim().toUpperCase()} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c || c.visibility === "private") throw new HttpError(404, "No public company with that ticker.");
  return { ...c, id: Number(c.id) };
}
const tierOf = async (env, sql, c) => BIZ_TIERS[await bizTier(env, sql, c.owner_xuid)];
async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${num(id)}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
}

// Tell the people who run a company (best effort: a failed push never breaks the money move that already happened).
async function ping(env, sql, companyId, title, body, { founderOnly = false, tag = "business" } = {}) {
  try {
    const rows = founderOnly
      ? await sql`SELECT DISTINCT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid IN (SELECT owner_xuid FROM companies WHERE id = ${num(companyId)})`
      : await sql`SELECT DISTINCT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid
                   WHERE p.xuid IN (SELECT owner_xuid FROM companies WHERE id = ${num(companyId)} UNION SELECT xuid FROM company_members WHERE company_id = ${num(companyId)} AND role = 'cofounder')`;
    const ids = rows.map((r) => Number(r.id));
    if (ids.length) await notify(env, ids, "business", { title, body, url: "/", tag });
  } catch (e) { console.error("business notify failed", e?.message || e); }
}
const tell = (env, sql, companyId, title, body, opts) => ping(env, sql, companyId, title, body, opts);

// ---------- volume discounts ----------
// tiers: [{ min, pct }] -> the best discount that applies to a quantity
export function volumePct(tiers, qty) {
  let best = 0;
  for (const t of tiers || []) if (qty >= t.min && t.pct > best) best = t.pct;
  return Math.min(best, LIMITS.maxDiscount);
}
export const lineTotal = (qty, unit, pct) => Math.round((qty * unit * (100 - pct)) / 100);
async function tiersFor(sql, productIds) {
  if (!productIds.length) return new Map();
  const rows = await sql`SELECT product_id, min_qty, pct FROM biz_volume_tiers WHERE product_id = ANY(${productIds}::bigint[]) ORDER BY min_qty`;
  const map = new Map();
  for (const r of rows) { const k = Number(r.product_id); if (!map.has(k)) map.set(k, []); map.get(k).push({ min: Number(r.min_qty), pct: Number(r.pct) }); }
  return map;
}

// Lines of a quote: products from the seller's own catalog (price and volume discount come from the server) or custom lines.
async function buildLines(sql, seller, T, raw) {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, "Add at least one line.");
  if (raw.length > LIMITS.lines) throw new HttpError(400, `A quote can have up to ${LIMITS.lines} lines.`);
  const ids = [...new Set(raw.map((l) => num(l?.productId)).filter(Boolean))];
  const prods = ids.length ? await sql`SELECT id, name, price_cents FROM company_products WHERE company_id = ${seller.id} AND id = ANY(${ids}::bigint[])` : [];
  const tiers = await tiersFor(sql, ids);
  const lines = [];
  for (const l of raw) {
    const qty = intIn(l?.qty, 1, LIMITS.qty, "Quantity");
    if (num(l?.productId)) {
      const p = prods.find((x) => Number(x.id) === num(l.productId));
      if (!p) throw new HttpError(400, "One of those products isn't in your catalog.");
      const unit = Number(p.price_cents), pct = volumePct(tiers.get(Number(p.id)), qty);
      lines.push({ productId: Number(p.id), name: p.name, qty, unit, pct, total: lineTotal(qty, unit, pct) });
    } else {
      const name = await clean(sql, l?.name, 60, "Item");
      if (name.length < 2) throw new HttpError(400, "Give each custom line a name.");
      const unit = intIn(l?.unit, 0, T.invoiceMax, "A price");
      lines.push({ name, qty, unit, pct: 0, total: lineTotal(qty, unit, 0) });
    }
  }
  const total = lines.reduce((a, l) => a + l.total, 0);
  if (!(total >= 100 && total <= T.invoiceMax)) throw new HttpError(400, `A quote from a ${T.name} company is between $1 and ${dollars(T.invoiceMax)} in total.`);
  return { lines, total };
}

// =====================================================================================================================
// 1. Recurring invoices
// =====================================================================================================================
const stepSql = (every) => (every === "weekly" ? "7 days" : "1 month");

const recurringShape = (r) => ({
  id: Number(r.id), fromId: Number(r.from_id), toId: Number(r.to_id), from: r.from_name, fromTicker: r.from_ticker, to: r.to_name, toTicker: r.to_ticker,
  amount: Number(r.amount_cents), note: r.note, every: r.every, nextAt: r.next_at, endsAt: r.ends_at, runsLeft: r.runs_left == null ? null : Number(r.runs_left),
  runsDone: Number(r.runs_done), status: r.status, pausedBy: r.paused_by, autoPay: r.auto_pay, createdAt: r.created_at,
});

// GET /api/biz/recurring?companyId=
export async function recurringList(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const roles = await myRoles(sql, who.xuid);
  const only = num(url.searchParams.get("companyId"));
  const ids = [...roles.keys()].filter((id) => !only || id === only);
  const rows = ids.length ? await sql`
    SELECT r.*, f.name AS from_name, f.ticker AS from_ticker, t.name AS to_name, t.ticker AS to_ticker
      FROM biz_recurring r JOIN companies f ON f.id = r.from_id JOIN companies t ON t.id = r.to_id
     WHERE (r.from_id = ANY(${ids}::bigint[]) OR r.to_id = ANY(${ids}::bigint[])) AND r.status <> 'cancelled' ORDER BY r.id DESC LIMIT 60` : [];
  const mine = new Set(ids);
  return json({ ok: true, max: LIMITS.recurring,
    out: rows.filter((r) => mine.has(Number(r.from_id))).map(recurringShape),
    in: rows.filter((r) => mine.has(Number(r.to_id)) && !mine.has(Number(r.from_id))).map((r) => ({ ...recurringShape(r), canAutoPay: roles.get(Number(r.to_id)) === "founder" })) });
}

// POST /api/biz/recurring { fromId, toTicker, amount (cents), note, every: weekly|monthly, startInDays, runs, endDate }
export async function recurringCreate(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "rec" });
  const body = await readJson(request);
  const from = await runs(sql, who, body.fromId);
  const to = await byTicker(sql, body.toTicker);
  if (to.id === from.id) throw new HttpError(400, "You can't invoice your own company.");
  if (to.owner_xuid === who.xuid) throw new HttpError(400, "You run both companies. Move your own money yourself.");
  const T = await tierOf(env, sql, from);
  const amount = intIn(body.amount, 100, T.invoiceMax, `An invoice from a ${T.name} company (in cents)`);
  const note = await text(sql, body.note, 100, "Note");
  const every = body.every === "weekly" ? "weekly" : body.every === "monthly" ? "monthly" : null;
  if (!every) throw new HttpError(400, "Choose weekly or monthly.");
  const startIn = body.startInDays === undefined || body.startInDays === "" ? 0 : intIn(body.startInDays, 0, 60, "Start");
  const runsLeft = body.runs ? intIn(body.runs, 1, 120, "Number of invoices") : null;
  let endsAt = null;
  if (body.endDate) {
    const d = new Date(`${String(body.endDate).slice(0, 10)}T23:59:59Z`);
    if (Number.isNaN(d.getTime()) || d.getTime() < Date.now()) throw new HttpError(400, "The end date must be in the future.");
    if (d.getTime() > Date.now() + 3 * 365 * 864e5) throw new HttpError(400, "The end date can be at most 3 years away.");
    endsAt = d.toISOString();
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_recurring WHERE from_id = ${from.id} AND status IN ('active', 'paused')`;
  if (n >= LIMITS.recurring) throw new HttpError(400, `A company can have ${LIMITS.recurring} recurring invoices. Cancel one first.`);
  const [row] = await sql`INSERT INTO biz_recurring (from_id, to_id, amount_cents, note, every, next_at, ends_at, runs_left, created_by)
    VALUES (${from.id}::bigint, ${to.id}::bigint, ${amount}::bigint, ${note}::text, ${every}::text, now() + (${startIn}::int * interval '1 day'), ${endsAt}::timestamptz, ${runsLeft}::int, ${who.name}::text) RETURNING id`;
  await logCo(sql, from.id, who.name, "recurring invoice", `${to.ticker}: ${dollars(amount)} ${every}`);
  await tell(env, sql, to.id, "Recurring invoice set up", `${from.name} will invoice ${to.name} ${dollars(amount)} ${every}. You pay each one as usual.`);
  return json({ ok: true, id: Number(row.id), message: `Recurring invoice set up: ${dollars(amount)} ${every} to ${to.name}.` });
}

// POST /api/biz/recurring/:id/(pause|resume|cancel|autopay)
export async function recurringAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "recact" });
  const body = await readJson(request).catch(() => ({}));
  const id = num(params.id), action = params.action;
  const [r] = await sql`SELECT r.*, f.name AS from_name, t.name AS to_name, t.owner_xuid AS payer_xuid FROM biz_recurring r JOIN companies f ON f.id = r.from_id JOIN companies t ON t.id = r.to_id WHERE r.id = ${id}`;
  if (!r) throw new HttpError(404, "Recurring invoice not found.");
  const roles = await myRoles(sql, who.xuid);
  const seller = roles.has(Number(r.from_id)), payer = roles.has(Number(r.to_id));
  if (!seller && !payer) throw new HttpError(403, "That isn't yours.");
  if (r.status === "cancelled") throw new HttpError(409, "That recurring invoice was cancelled.");
  const side = seller ? "seller" : "payer";
  const other = seller ? Number(r.to_id) : Number(r.from_id);
  if (action === "cancel") {
    const done = await sql`UPDATE biz_recurring SET status = 'cancelled', auto_pay = false WHERE id = ${id} AND status <> 'cancelled' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That recurring invoice was already cancelled.");
    await tell(env, sql, other, "Recurring invoice cancelled", `${seller ? r.from_name : r.to_name} cancelled the recurring invoice between ${r.from_name} and ${r.to_name}.`);
    return json({ ok: true, message: "Recurring invoice cancelled. Invoices already sent stay as they are." });
  }
  if (action === "pause") {
    const done = await sql`UPDATE biz_recurring SET status = 'paused', paused_by = ${side}::text WHERE id = ${id} AND status = 'active' RETURNING id`;
    if (!done.length) throw new HttpError(409, "Only an active recurring invoice can be paused.");
    return json({ ok: true, message: "Paused. No new invoices are made until it's resumed." });
  }
  if (action === "resume") {
    if (r.paused_by && r.paused_by !== side && r.paused_by !== "system") throw new HttpError(403, `The ${r.paused_by} paused this one, so only they can resume it.`);
    const T = await tierOf(env, sql, { owner_xuid: (await sql`SELECT owner_xuid FROM companies WHERE id = ${Number(r.from_id)}`)[0].owner_xuid });
    if (Number(r.amount_cents) > T.invoiceMax) throw new HttpError(400, `That amount is above the ${T.name} invoice limit of ${dollars(T.invoiceMax)}. Cancel it and set up a smaller one.`);
    const done = await sql`UPDATE biz_recurring SET status = 'active', paused_by = '', next_at = GREATEST(next_at, now()) WHERE id = ${id} AND status = 'paused' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That recurring invoice isn't paused.");
    return json({ ok: true, message: "Resumed." });
  }
  if (action === "autopay") {
    if (!payer || r.payer_xuid !== who.xuid) throw new HttpError(403, "Only the paying company's Founder can turn on auto-pay.");
    const on = Boolean(body.on);
    const done = await sql`UPDATE biz_recurring SET auto_pay = ${on}::boolean, auto_pay_by = ${on ? who.xuid : ""}::text WHERE id = ${id} AND status IN ('active', 'paused')
                           RETURNING id`;
    if (!done.length) throw new HttpError(409, "That recurring invoice isn't running.");
    return json({ ok: true, message: on ? "Auto-pay is on. Each invoice is paid from your balance when it arrives (if the game server is online)." : "Auto-pay is off. You'll pay each invoice yourself." });
  }
  throw new HttpError(404, "Unknown action.");
}

async function runRecurringCron(env, sql) {
  const due = await sql`
    SELECT r.*, f.name AS from_name, f.owner_xuid AS from_xuid, f.status AS from_status, t.name AS to_name, t.status AS to_status
      FROM biz_recurring r JOIN companies f ON f.id = r.from_id JOIN companies t ON t.id = r.to_id
     WHERE r.status = 'active' AND r.next_at <= now() ORDER BY r.next_at LIMIT 50`;
  for (const r of due) {
    try {
      const id = Number(r.id);
      if (r.from_status !== "active" || r.to_status !== "active") { await sql`UPDATE biz_recurring SET status = 'cancelled', auto_pay = false WHERE id = ${id} AND status = 'active'`; continue; }
      if (r.ends_at && new Date(r.next_at) > new Date(r.ends_at)) { await sql`UPDATE biz_recurring SET status = 'ended', auto_pay = false WHERE id = ${id} AND status = 'active'`; continue; }
      const T = BIZ_TIERS[await bizTier(env, sql, r.from_xuid)];
      if (Number(r.amount_cents) > T.invoiceMax) {
        const p = await sql`UPDATE biz_recurring SET status = 'paused', paused_by = 'system' WHERE id = ${id} AND status = 'active' RETURNING id`;
        if (p.length) await tell(env, sql, Number(r.from_id), "Recurring invoice paused", `The amount is above your plan's invoice limit of ${dollars(T.invoiceMax)}, so it was paused.`);
        continue;
      }
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_invoices WHERE recurring_id = ${id} AND status = 'pending'`;
      if (n >= LIMITS.unpaidPerPlan) {
        const p = await sql`UPDATE biz_recurring SET status = 'paused', paused_by = 'system' WHERE id = ${id} AND status = 'active' RETURNING id`;
        if (p.length) await tell(env, sql, Number(r.from_id), "Recurring invoice paused", `${r.to_name} has ${n} unpaid invoices from this plan, so no more are made until you resume it.`);
        continue;
      }
      const step = stepSql(r.every);
      // ONE statement: move the schedule on and make the invoice, only if nobody else did it first
      const made = await sql`
        WITH upd AS (
          UPDATE biz_recurring SET runs_done = runs_done + 1, runs_left = CASE WHEN runs_left IS NULL THEN NULL ELSE runs_left - 1 END,
                 next_at = GREATEST(next_at + ${step}::interval, now() + interval '1 hour'),
                 status = CASE WHEN (runs_left IS NOT NULL AND runs_left - 1 <= 0) OR (ends_at IS NOT NULL AND next_at + ${step}::interval > ends_at) THEN 'ended' ELSE 'active' END
           WHERE id = ${id} AND status = 'active' AND runs_done = ${Number(r.runs_done)}::int AND next_at <= now() RETURNING id, from_id, to_id, amount_cents, note)
        INSERT INTO company_invoices (from_id, to_id, amount_cents, note, created_by, recurring_id)
        SELECT from_id, to_id, amount_cents, note, 'Recurring invoice', id FROM upd RETURNING id`;
      if (!made.length) continue;
      await tell(env, sql, Number(r.to_id), "New invoice", `${r.from_name} sent you a recurring invoice for ${dollars(r.amount_cents)}.`);
      await logCo(sql, Number(r.from_id), "Recurring invoice", "invoice sent", `${r.to_name}: ${dollars(r.amount_cents)}`);
    } catch (e) { console.error("recurring invoice failed", r.id, e?.message || e); }
  }
  // auto-pay: invoices from plans whose payer's Founder switched it on. Offline or short of money: stays pending, tried again soon.
  const open = await sql`
    SELECT i.id, r.auto_pay_by, t.owner_xuid, t.owner_name, t.id AS payer_id, f.id AS seller_id, f.name AS seller_name, t.name AS payer_name, i.amount_cents
      FROM company_invoices i JOIN biz_recurring r ON r.id = i.recurring_id JOIN companies t ON t.id = i.to_id AND t.status = 'active' JOIN companies f ON f.id = i.from_id AND f.status = 'active'
     WHERE i.status = 'pending' AND r.auto_pay AND r.status IN ('active', 'ended') AND i.created_at > now() - interval '3 days' ORDER BY i.id LIMIT 30`;
  let offline = false;
  for (const i of open) {
    if (offline || i.auto_pay_by !== i.owner_xuid) continue;
    try {
      await payInvoiceCore(env, sql, { xuid: i.owner_xuid, name: i.owner_name }, Number(i.id));
      await tell(env, sql, Number(i.payer_id), "Invoice auto-paid", `${dollars(i.amount_cents)} to ${i.seller_name} was paid automatically.`, { founderOnly: true });
      await tell(env, sql, Number(i.seller_id), "Invoice paid", `${i.payer_name} paid ${dollars(i.amount_cents)} (auto-pay).`);
    } catch (e) { if (e.offline) offline = true; /* otherwise: not enough money or already handled: stays pending */ }
  }
}

// =====================================================================================================================
// 2 + 3. Quotes, orders, volume discounts, bulk orders
// =====================================================================================================================
const quoteShape = (q) => ({
  id: Number(q.id), fromId: Number(q.from_id), toId: Number(q.to_id), from: q.from_name, fromTicker: q.from_ticker, to: q.to_name, toTicker: q.to_ticker,
  status: q.status === "sent" && new Date(q.valid_until) < new Date() ? "expired" : q.status, lines: q.lines, total: Number(q.total_cents), notes: q.notes,
  validUntil: q.valid_until, createdAt: q.created_at, orderId: q.order_id == null ? null : Number(q.order_id),
});

// GET /api/biz/quotes?companyId=
export async function quoteList(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const roles = await myRoles(sql, who.xuid);
  const only = num(url.searchParams.get("companyId"));
  const ids = [...roles.keys()].filter((id) => !only || id === only);
  await sql`UPDATE biz_quotes SET status = 'expired', answered_at = now() WHERE status = 'sent' AND valid_until < now()`;
  const rows = ids.length ? await sql`
    SELECT q.*, f.name AS from_name, f.ticker AS from_ticker, t.name AS to_name, t.ticker AS to_ticker
      FROM biz_quotes q JOIN companies f ON f.id = q.from_id JOIN companies t ON t.id = q.to_id
     WHERE q.from_id = ANY(${ids}::bigint[]) OR q.to_id = ANY(${ids}::bigint[]) ORDER BY q.id DESC LIMIT 80` : [];
  const mine = new Set(ids);
  return json({ ok: true,
    sent: rows.filter((q) => mine.has(Number(q.from_id))).map(quoteShape),
    received: rows.filter((q) => mine.has(Number(q.to_id)) && !mine.has(Number(q.from_id))).map(quoteShape) });
}

// POST /api/biz/quotes { fromId, toTicker, lines: [{ productId, qty } | { name, qty, unit (cents) }], notes, validDays }
export async function quoteSend(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "quote" });
  const body = await readJson(request, 16384);
  const from = await runs(sql, who, body.fromId);
  const to = await byTicker(sql, body.toTicker);
  if (to.id === from.id) throw new HttpError(400, "You can't send a quote to your own company.");
  if (to.owner_xuid === who.xuid) throw new HttpError(400, "You run both companies. Move your own money yourself.");
  const T = await tierOf(env, sql, from);
  const { lines, total } = await buildLines(sql, from, T, body.lines);
  const notes = await text(sql, body.notes, 200, "Notes");
  const days = body.validDays === undefined || body.validDays === "" ? 7 : intIn(body.validDays, 1, 30, "Valid for (days)");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_quotes WHERE from_id = ${from.id} AND status = 'sent' AND valid_until > now()`;
  if (n >= LIMITS.openQuotes) throw new HttpError(400, `You have ${LIMITS.openQuotes} open quotes. Wait for answers or cancel some.`);
  const [q] = await sql`INSERT INTO biz_quotes (from_id, to_id, lines, total_cents, notes, valid_until, created_by)
    VALUES (${from.id}::bigint, ${to.id}::bigint, ${JSON.stringify(lines)}::jsonb, ${total}::bigint, ${notes}::text, now() + (${days}::int * interval '1 day'), ${who.name}::text) RETURNING id`;
  await logCo(sql, from.id, who.name, "quote sent", `${to.ticker}: ${dollars(total)}`);
  await tell(env, sql, to.id, "Quote received", `${from.name} sent you a quote for ${dollars(total)}. It's valid for ${days} day${days === 1 ? "" : "s"}.`);
  return json({ ok: true, id: Number(q.id), total, message: `Quote for ${dollars(total)} sent to ${to.name}.` });
}

async function openOrders(sql, companyId) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_orders WHERE (seller_id = ${companyId} OR buyer_id = ${companyId}) AND status IN ('ordered', 'delivered')`;
  return n;
}

// Turns an accepted quote into an order and its normal invoice, in one statement.
async function makeOrder(sql, { quoteId, seller, buyer, lines, total, notes, by }) {
  const [{ oid }] = await sql`SELECT nextval(pg_get_serial_sequence('biz_orders', 'id'))::bigint AS oid`;
  const note = `Order #${oid}`;
  const rows = await sql`
    WITH i AS (INSERT INTO company_invoices (from_id, to_id, amount_cents, note, created_by, order_id) VALUES (${seller.id}::bigint, ${buyer.id}::bigint, ${total}::bigint, ${note}::text, ${by}::text, ${Number(oid)}::bigint) RETURNING id)
    INSERT INTO biz_orders (id, quote_id, seller_id, buyer_id, lines, total_cents, notes, invoice_id)
    SELECT ${Number(oid)}::bigint, ${quoteId}::bigint, ${seller.id}::bigint, ${buyer.id}::bigint, ${JSON.stringify(lines)}::jsonb, ${total}::bigint, ${notes}::text, i.id FROM i RETURNING id, invoice_id`;
  return { orderId: Number(rows[0].id), invoiceId: Number(rows[0].invoice_id) };
}

// POST /api/biz/quotes/:id/(accept|decline|cancel)
export async function quoteAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "quoteact" });
  const id = num(params.id), action = params.action;
  const [q] = await sql`SELECT q.*, f.name AS from_name, t.name AS to_name FROM biz_quotes q JOIN companies f ON f.id = q.from_id JOIN companies t ON t.id = q.to_id WHERE q.id = ${id}`;
  if (!q) throw new HttpError(404, "Quote not found.");
  if (action === "cancel") {
    await runs(sql, who, q.from_id);
    const done = await sql`UPDATE biz_quotes SET status = 'cancelled', answered_at = now() WHERE id = ${id} AND status = 'sent' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That quote was already answered.");
    return json({ ok: true, message: "Quote cancelled." });
  }
  const buyer = await runs(sql, who, q.to_id);
  if (action === "decline") {
    const done = await sql`UPDATE biz_quotes SET status = 'declined', answered_at = now() WHERE id = ${id} AND status = 'sent' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That quote was already answered.");
    await tell(env, sql, Number(q.from_id), "Quote declined", `${buyer.name} declined your quote for ${dollars(q.total_cents)}.`);
    return json({ ok: true, message: "Quote declined." });
  }
  if (action !== "accept") throw new HttpError(404, "Unknown action.");
  const [seller] = await sql`SELECT * FROM companies WHERE id = ${Number(q.from_id)} AND status = 'active'`;
  if (!seller) throw new HttpError(409, "The seller's company is no longer active.");
  seller.id = Number(seller.id);
  const T = await tierOf(env, sql, seller);
  if (Number(q.total_cents) > T.invoiceMax) throw new HttpError(400, `This quote is above the seller's invoice limit of ${dollars(T.invoiceMax)} right now.`);
  if ((await openOrders(sql, buyer.id)) >= LIMITS.openOrders) throw new HttpError(400, `You have ${LIMITS.openOrders} open orders. Finish some first.`);
  if ((await openOrders(sql, seller.id)) >= LIMITS.openOrders) throw new HttpError(400, "The seller has too many open orders right now.");
  // the first to click wins: the quote is claimed in one statement
  const claim = await sql`UPDATE biz_quotes SET status = 'accepted', answered_at = now() WHERE id = ${id} AND status = 'sent' AND valid_until > now() RETURNING id`;
  if (!claim.length) throw new HttpError(409, "That quote was already answered or has expired.");
  let made;
  try { made = await makeOrder(sql, { quoteId: id, seller, buyer, lines: q.lines, total: Number(q.total_cents), notes: q.notes, by: who.name }); }
  catch (e) { await sql`UPDATE biz_quotes SET status = 'sent', answered_at = NULL WHERE id = ${id} AND status = 'accepted' AND order_id IS NULL`; throw e; }
  await sql`UPDATE biz_quotes SET order_id = ${made.orderId}::bigint WHERE id = ${id}`;
  await logCo(sql, buyer.id, who.name, "quote accepted", `${seller.ticker}: ${dollars(q.total_cents)}`);
  await tell(env, sql, seller.id, "Quote accepted", `${buyer.name} accepted your quote for ${dollars(q.total_cents)}. Order #${made.orderId} is ready to deliver.`);
  return json({ ok: true, orderId: made.orderId, message: `Order #${made.orderId} placed. Pay the invoice, or put the money in escrow, from the order.` });
}

// GET /api/biz/catalog/:ticker: a public company's products with their volume discounts (for bulk orders)
export async function catalog(request, env, ctx, url, params) {
  const { sql } = await start(request, env);
  const c = await byTicker(sql, params.ticker);
  const products = await sql`SELECT id, name, price_cents, note FROM company_products WHERE company_id = ${c.id} ORDER BY id`;
  const tiers = await tiersFor(sql, products.map((p) => Number(p.id)));
  const T = await tierOf(env, sql, c);
  return json({ ok: true, company: { id: c.id, name: c.name, ticker: c.ticker, emoji: c.emoji || "" }, maxInvoice: T.invoiceMax, maxDiscount: LIMITS.maxDiscount,
    products: products.map((p) => ({ id: Number(p.id), name: p.name, price: Number(p.price_cents), note: p.note, tiers: tiers.get(Number(p.id)) || [] })) });
}

// POST /api/biz/products/:id/tiers { tiers: [{ min, pct }] }  (replaces the product's volume discounts; [] removes them)
export async function setTiers(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "tiers" });
  const body = await readJson(request);
  const [p] = await sql`SELECT id, company_id, name FROM company_products WHERE id = ${num(params.id)}`;
  if (!p) throw new HttpError(404, "Product not found.");
  await runs(sql, who, p.company_id);
  const list = Array.isArray(body.tiers) ? body.tiers : [];
  if (list.length > LIMITS.tiers) throw new HttpError(400, `A product can have ${LIMITS.tiers} discount steps.`);
  const tiers = list.map((t) => ({ min: intIn(t?.min, 2, LIMITS.qty, "Quantity"), pct: intIn(t?.pct, 1, LIMITS.maxDiscount, "Discount %") })).sort((a, b) => a.min - b.min);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].min === tiers[i - 1].min) throw new HttpError(400, "Each step needs a different quantity.");
    if (tiers[i].pct <= tiers[i - 1].pct) throw new HttpError(400, "Bigger orders must get a bigger discount.");
  }
  await sql`DELETE FROM biz_volume_tiers WHERE product_id = ${Number(p.id)}`;
  for (const t of tiers) await sql`INSERT INTO biz_volume_tiers (product_id, min_qty, pct) VALUES (${Number(p.id)}::bigint, ${t.min}::int, ${t.pct}::int)`;
  return json({ ok: true, tiers, message: tiers.length ? `Volume discounts saved for ${p.name}.` : `Volume discounts removed from ${p.name}.` });
}

// POST /api/biz/bulk-order { buyerId, sellerTicker, productId, qty }: the seller's standing offer, an order at the discounted price
export async function bulkOrder(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "bulk" });
  const body = await readJson(request);
  const buyer = await runs(sql, who, body.buyerId);
  const seller = await byTicker(sql, body.sellerTicker);
  if (seller.id === buyer.id) throw new HttpError(400, "That's your own company.");
  if (seller.owner_xuid === who.xuid) throw new HttpError(400, "You run both companies. Move your own money yourself.");
  const T = await tierOf(env, sql, seller);
  const { lines, total } = await buildLines(sql, seller, T, [{ productId: body.productId, qty: body.qty }]);
  if ((await openOrders(sql, buyer.id)) >= LIMITS.openOrders) throw new HttpError(400, `You have ${LIMITS.openOrders} open orders. Finish some first.`);
  if ((await openOrders(sql, seller.id)) >= LIMITS.openOrders) throw new HttpError(400, "The seller has too many open orders right now.");
  const [{ qid }] = await sql`SELECT nextval(pg_get_serial_sequence('biz_quotes', 'id'))::bigint AS qid`;
  const [{ oid }] = await sql`SELECT nextval(pg_get_serial_sequence('biz_orders', 'id'))::bigint AS oid`;
  const note = `Order #${oid}`;
  await sql`
    WITH i AS (INSERT INTO company_invoices (from_id, to_id, amount_cents, note, created_by, order_id) VALUES (${seller.id}::bigint, ${buyer.id}::bigint, ${total}::bigint, ${note}::text, ${who.name}::text, ${Number(oid)}::bigint) RETURNING id),
    q AS (INSERT INTO biz_quotes (id, from_id, to_id, status, lines, total_cents, notes, valid_until, created_by, answered_at, order_id)
          VALUES (${Number(qid)}::bigint, ${seller.id}::bigint, ${buyer.id}::bigint, 'accepted', ${JSON.stringify(lines)}::jsonb, ${total}::bigint, 'Bulk order', now(), ${who.name}::text, now(), ${Number(oid)}::bigint) RETURNING id)
    INSERT INTO biz_orders (id, quote_id, seller_id, buyer_id, lines, total_cents, notes, invoice_id)
    SELECT ${Number(oid)}::bigint, q.id, ${seller.id}::bigint, ${buyer.id}::bigint, ${JSON.stringify(lines)}::jsonb, ${total}::bigint, 'Bulk order', i.id FROM i, q`;
  await logCo(sql, buyer.id, who.name, "bulk order", `${seller.ticker}: ${dollars(total)}`);
  await tell(env, sql, seller.id, "New bulk order", `${buyer.name} ordered ${lines[0].qty} x ${lines[0].name} (${dollars(total)}${lines[0].pct ? `, ${lines[0].pct}% volume discount` : ""}). Order #${oid}.`);
  return json({ ok: true, orderId: Number(oid), total, pct: lines[0].pct, message: `Order #${oid} placed for ${dollars(total)}${lines[0].pct ? ` (${lines[0].pct}% volume discount)` : ""}.` });
}

// ---- orders ----
async function syncOrders(sql, ids) {
  if (!ids.length) return;
  await sql`UPDATE biz_orders o SET status = 'paid', paid_at = COALESCE(i.settled_at, now()) FROM company_invoices i
             WHERE i.id = o.invoice_id AND i.status = 'paid' AND o.status IN ('ordered', 'delivered') AND (o.seller_id = ANY(${ids}::bigint[]) OR o.buyer_id = ANY(${ids}::bigint[]))`;
}
const orderShape = (o, roles) => {
  const sellerMine = roles.has(Number(o.seller_id)), buyerMine = roles.has(Number(o.buyer_id));
  const escrow = o.esc_id ? { id: Number(o.esc_id), state: o.esc_state, amount: Number(o.esc_amount), fee: Number(o.esc_fee), deadline: o.deadline_at, disputed: o.disputed, refundRequestedAt: o.refund_requested_at, reason: o.esc_reason } : null;
  const buyerFounder = roles.get(Number(o.buyer_id)) === "founder";
  const delivered = Boolean(o.delivered_at);
  const open = o.status === "ordered" || o.status === "delivered";
  return {
    id: Number(o.id), sellerId: Number(o.seller_id), buyerId: Number(o.buyer_id), seller: o.seller_name, sellerTicker: o.seller_ticker, buyer: o.buyer_name, buyerTicker: o.buyer_ticker,
    status: o.status, delivered, deliveredAt: o.delivered_at, paidAt: o.paid_at, createdAt: o.created_at, total: Number(o.total_cents), lines: o.lines, notes: o.notes,
    invoiceId: o.invoice_id == null ? null : Number(o.invoice_id), invoiceStatus: o.inv_status || null, escrow,
    sellerMine, buyerMine,
    can: {
      deliver: sellerMine && !delivered && (o.status === "ordered" || (o.status === "paid" && !delivered)),
      pay: buyerFounder && o.status !== "paid" && o.status !== "cancelled" && o.inv_status === "pending",
      escrow: buyerFounder && open && o.inv_status === "pending" && !escrow,
      cancel: (sellerMine || buyerMine) && o.status === "ordered" && o.inv_status === "pending" && !escrow,
      confirm: buyerMine && escrow?.state === "held" && delivered,
      dispute: buyerMine && escrow?.state === "held" && !escrow?.disputed,
      refundRequest: buyerMine && escrow?.state === "held" && !delivered && !escrow?.refundRequestedAt && !escrow?.disputed && new Date(escrow.deadline) < new Date(),
      refundNow: roles.get(Number(o.seller_id)) === "founder" && escrow?.state === "held",
    },
  };
};
const ORDER_SELECT = (sql, ids) => sql`
  SELECT o.*, s.name AS seller_name, s.ticker AS seller_ticker, b.name AS buyer_name, b.ticker AS buyer_ticker, i.status AS inv_status,
         e.id AS esc_id, e.state AS esc_state, e.amount_cents AS esc_amount, e.fee_cents AS esc_fee, e.deadline_at, e.disputed, e.refund_requested_at, e.reason AS esc_reason
    FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id
    LEFT JOIN company_invoices i ON i.id = o.invoice_id LEFT JOIN biz_escrow e ON e.order_id = o.id
   WHERE o.seller_id = ANY(${ids}::bigint[]) OR o.buyer_id = ANY(${ids}::bigint[]) ORDER BY o.id DESC LIMIT 80`;

// GET /api/biz/orders?companyId=
export async function orderList(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const roles = await myRoles(sql, who.xuid);
  const only = num(url.searchParams.get("companyId"));
  const ids = [...roles.keys()].filter((id) => !only || id === only);
  if (!ids.length) return json({ ok: true, selling: [], buying: [] });
  await syncOrders(sql, ids);
  const mine = new Set(ids);
  const rows = (await ORDER_SELECT(sql, ids)).map((o) => orderShape(o, roles));
  return json({ ok: true, selling: rows.filter((o) => mine.has(o.sellerId)), buying: rows.filter((o) => mine.has(o.buyerId) && !mine.has(o.sellerId)) });
}

// POST /api/biz/orders/:id/(deliver|pay|cancel|escrow)
export async function orderAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "order" });
  const body = await readJson(request).catch(() => ({}));
  const id = num(params.id), action = params.action;
  const [o] = await sql`
    SELECT o.*, s.name AS seller_name, s.ticker AS seller_ticker, s.owner_xuid AS seller_xuid, s.owner_name AS seller_owner, b.name AS buyer_name, b.ticker AS buyer_ticker, b.owner_xuid AS buyer_xuid, b.owner_name AS buyer_owner,
           i.status AS inv_status
      FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id LEFT JOIN company_invoices i ON i.id = o.invoice_id WHERE o.id = ${id}`;
  if (!o) throw new HttpError(404, "Order not found.");
  const sellerId = Number(o.seller_id), buyerId = Number(o.buyer_id);
  const total = Number(o.total_cents);

  if (action === "deliver") {
    await runs(sql, who, sellerId);
    const done = await sql`UPDATE biz_orders SET delivered_at = now(), status = CASE WHEN status = 'ordered' THEN 'delivered' ELSE status END
                            WHERE id = ${id} AND delivered_at IS NULL AND status IN ('ordered', 'paid') RETURNING id`;
    if (!done.length) throw new HttpError(409, "That order was already delivered or closed.");
    await logCo(sql, sellerId, who.name, "order delivered", `#${id} to ${o.buyer_ticker}`);
    await tell(env, sql, buyerId, "Order delivered", `${o.seller_name} marked order #${id} as delivered.`);
    return json({ ok: true, message: "Marked as delivered. The buyer has been told." });
  }
  if (action === "cancel") {
    const side = (await myRoles(sql, who.xuid));
    if (!side.has(sellerId) && !side.has(buyerId)) throw new HttpError(403, "That isn't your order.");
    const inv = await sql`UPDATE company_invoices SET status = 'cancelled', settled_at = now() WHERE id = ${Number(o.invoice_id)} AND status = 'pending' RETURNING id`;
    if (!inv.length) throw new HttpError(409, "This order's invoice was already paid or is in escrow, so it can't be cancelled.");
    await sql`UPDATE biz_orders SET status = 'cancelled' WHERE id = ${id} AND status IN ('ordered', 'delivered')`;
    await tell(env, sql, side.has(sellerId) ? buyerId : sellerId, "Order cancelled", `Order #${id} between ${o.seller_name} and ${o.buyer_name} was cancelled.`);
    return json({ ok: true, message: "Order cancelled." });
  }
  if (action === "pay") {
    if (o.buyer_xuid !== who.xuid) throw new HttpError(403, "Only the buyer's Founder can pay.");
    if (o.status === "cancelled" || !o.invoice_id) throw new HttpError(409, "This order is closed.");
    const r = await payInvoiceCore(env, sql, who, Number(o.invoice_id));
    await tell(env, sql, sellerId, "Order paid", `${o.buyer_name} paid ${dollars(total)} for order #${id}.`);
    return json({ ok: true, message: r.message });
  }
  if (action === "escrow") {
    if (o.buyer_xuid !== who.xuid) throw new HttpError(403, "Only the buyer's Founder can put money in escrow.");
    if (!["ordered", "delivered"].includes(o.status)) throw new HttpError(409, "This order is closed.");
    const days = body.days === undefined || body.days === "" ? 7 : intIn(body.days, LIMITS.escrowMinDays, LIMITS.escrowMaxDays, "Deadline (days)");
    // the invoice is claimed first, so it can't be paid twice (once normally, once into escrow)
    const claim = await sql`UPDATE company_invoices SET status = 'escrow' WHERE id = ${Number(o.invoice_id)} AND status = 'pending' RETURNING id`;
    if (!claim.length) throw new HttpError(409, "This order's invoice was already paid or handled.");
    try { await debit(env, who.xuid, total, `Escrow for order #${id}: ${o.seller_ticker}`); }
    catch (e) { await sql`UPDATE company_invoices SET status = 'pending' WHERE id = ${Number(o.invoice_id)} AND status = 'escrow'`; throw e; }
    let held = [];
    try {
      held = await sql`INSERT INTO biz_escrow (order_id, buyer_id, seller_id, buyer_xuid, buyer_name, seller_xuid, seller_name, amount_cents, deadline_at)
        VALUES (${id}::bigint, ${buyerId}::bigint, ${sellerId}::bigint, ${o.buyer_xuid}::text, ${o.buyer_owner || ""}::text, ${o.seller_xuid}::text, ${o.seller_owner || ""}::text, ${total}::bigint, now() + (${days}::int * interval '1 day'))
        ON CONFLICT (order_id) DO NOTHING RETURNING id`;
    } catch { held = []; }
    if (!held.length) {   // never lose the buyer's money: give it back and reopen the invoice
      await pay(env, sql, who.xuid, who.name, total, `Business: escrow refund for order #${id}`);
      await sql`UPDATE company_invoices SET status = 'pending' WHERE id = ${Number(o.invoice_id)} AND status = 'escrow'`;
      throw new HttpError(409, "Escrow couldn't be set up for this order. Your money is on its way back.");
    }
    await logCo(sql, buyerId, who.name, "escrow funded", `#${id}: ${dollars(total)}`);
    await tell(env, sql, sellerId, "Escrow funded", `${o.buyer_name} put ${dollars(total)} in escrow for order #${id}. Deliver within ${days} days.`);
    return json({ ok: true, escrowId: Number(held[0].id), message: `${dollars(total)} is held in escrow. It's released when you confirm delivery.` });
  }
  throw new HttpError(404, "Unknown action.");
}

// =====================================================================================================================
// 4. Escrow
// =====================================================================================================================
// Both ways out of escrow are ONE statement: the escrow row, the order, the invoice and the payout (rewards queue) change together or not at all.
async function releaseEscrow(env, sql, e, { by, notDisputed = false, delivered = false }) {
  const T = BIZ_TIERS[await bizTier(env, sql, e.seller_xuid)];
  const amount = Number(e.amount_cents), fee = Math.round(amount * T.invoiceFee);
  const reason = `Business: escrow released (order #${e.order_id})`;
  const r = await sql`
    WITH u AS (UPDATE biz_escrow SET state = 'released', fee_cents = ${fee}::bigint, settled_at = now(), resolved_by = ${by}::text
                WHERE id = ${Number(e.id)} AND state = 'held' AND (NOT ${notDisputed}::boolean OR NOT disputed)
                  AND (NOT ${delivered}::boolean OR EXISTS (SELECT 1 FROM biz_orders d WHERE d.id = biz_escrow.order_id AND d.delivered_at IS NOT NULL))
                RETURNING order_id, seller_xuid, seller_name, amount_cents),
         oi AS (UPDATE biz_orders SET status = 'paid', paid_at = now() WHERE id = (SELECT order_id FROM u) RETURNING invoice_id),
         inv AS (UPDATE company_invoices SET status = 'paid', fee_cents = ${fee}::bigint, settled_at = now() WHERE id = (SELECT invoice_id FROM oi) AND status = 'escrow' RETURNING id),
         rw AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, amount_cents - ${fee}::bigint, ${reason}::text FROM u RETURNING id)
    SELECT (SELECT count(*) FROM u)::int AS n`;
  if (!r[0]?.n) return false;
  await sendRewards(env, sql).catch(() => {});
  const [ctx] = await sql`SELECT o.id, s.id AS sid, s.name AS sname, b.id AS bid, b.name AS bname FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id WHERE o.id = ${Number(e.order_id)}`;
  if (ctx) {
    await logCo(sql, Number(ctx.sid), by, "escrow released", `#${e.order_id}: ${dollars(amount - fee)} after ${dollars(fee)} fee`);
    await tell(env, sql, Number(ctx.sid), "Escrow released", `${dollars(amount - fee)} for order #${e.order_id} is on its way to you.`);
    await tell(env, sql, Number(ctx.bid), "Escrow released", `The ${dollars(amount)} held for order #${e.order_id} went to ${ctx.sname}.`);
  }
  return true;
}
async function refundEscrow(env, sql, e, { by, notDisputed = false, undelivered = false }) {
  const reason = `Business: escrow refund (order #${e.order_id})`;
  const r = await sql`
    WITH u AS (UPDATE biz_escrow SET state = 'refunded', settled_at = now(), resolved_by = ${by}::text
                WHERE id = ${Number(e.id)} AND state = 'held' AND (NOT ${notDisputed}::boolean OR NOT disputed)
                  AND (NOT ${undelivered}::boolean OR NOT EXISTS (SELECT 1 FROM biz_orders d WHERE d.id = biz_escrow.order_id AND d.delivered_at IS NOT NULL))
                RETURNING order_id, buyer_xuid, buyer_name, amount_cents),
         oi AS (UPDATE biz_orders SET status = 'cancelled' WHERE id = (SELECT order_id FROM u) RETURNING invoice_id),
         inv AS (UPDATE company_invoices SET status = 'cancelled', settled_at = now() WHERE id = (SELECT invoice_id FROM oi) AND status = 'escrow' RETURNING id),
         rw AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT buyer_xuid, buyer_name, amount_cents, ${reason}::text FROM u RETURNING id)
    SELECT (SELECT count(*) FROM u)::int AS n`;
  if (!r[0]?.n) return false;
  await sendRewards(env, sql).catch(() => {});
  const [ctx] = await sql`SELECT s.id AS sid, s.name AS sname, b.id AS bid, b.name AS bname FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id WHERE o.id = ${Number(e.order_id)}`;
  if (ctx) {
    await logCo(sql, Number(ctx.bid), by, "escrow refunded", `#${e.order_id}: ${dollars(e.amount_cents)}`);
    await tell(env, sql, Number(ctx.bid), "Escrow refunded", `${dollars(e.amount_cents)} for order #${e.order_id} is on its way back to you.`);
    await tell(env, sql, Number(ctx.sid), "Escrow refunded", `The ${dollars(e.amount_cents)} for order #${e.order_id} was refunded to ${ctx.bname}.`);
  }
  return true;
}
const loadEscrow = async (sql, id) => {
  const [e] = await sql`SELECT e.*, o.delivered_at FROM biz_escrow e JOIN biz_orders o ON o.id = e.order_id WHERE e.id = ${id}`;
  if (!e) throw new HttpError(404, "Escrow not found.");
  return e;
};

// POST /api/biz/escrow/:id/(confirm|dispute|refund-request|refund-now|resolve)
export async function escrowAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "escrow", link: params.action !== "resolve" });
  const body = await readJson(request).catch(() => ({}));
  const id = num(params.id), action = params.action;
  const e = await loadEscrow(sql, id);
  if (action === "resolve") {   // staff: settle a dispute
    if (!can(who.user, "manage_economy")) throw new HttpError(403, "Only staff who manage the economy can settle escrow disputes.");
    if (body.to !== "seller" && body.to !== "buyer") throw new HttpError(400, 'Say who gets the money: "seller" or "buyer".');
    const by = `Staff: ${who.name}`;
    const ok = body.to === "seller" ? await releaseEscrow(env, sql, e, { by }) : await refundEscrow(env, sql, e, { by });
    if (!ok) throw new HttpError(409, "That escrow was already settled.");
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}, 'escrow_resolve', ${JSON.stringify({ id, order: Number(e.order_id), to: body.to })}::jsonb)`.catch(() => {});
    return json({ ok: true, message: body.to === "seller" ? "Released to the seller." : "Refunded to the buyer." });
  }
  const roles = await myRoles(sql, who.xuid);
  const buyer = roles.has(Number(e.buyer_id));
  if (action === "refund-now") {   // the seller agrees to give the money back
    if (roles.get(Number(e.seller_id)) !== "founder") throw new HttpError(403, "Only the seller's Founder can refund.");
    if (!(await refundEscrow(env, sql, e, { by: who.name }))) throw new HttpError(409, "That escrow was already settled.");
    return json({ ok: true, message: "Refunded to the buyer." });
  }
  if (!buyer) throw new HttpError(403, "That isn't your escrow.");
  if (action === "confirm") {
    if (!e.delivered_at) throw new HttpError(409, "The seller hasn't marked this order as delivered yet.");
    if (!(await releaseEscrow(env, sql, e, { by: who.name, delivered: true }))) throw new HttpError(409, "That escrow was already settled.");
    return json({ ok: true, message: "Delivery confirmed. The money was released to the seller." });
  }
  if (action === "dispute") {
    const reason = await text(sql, body.reason, 200, "Reason");
    if (reason.length < 5) throw new HttpError(400, "Tell us briefly what went wrong.");
    const done = await sql`UPDATE biz_escrow SET disputed = true, reason = ${reason}::text WHERE id = ${id} AND state = 'held' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That escrow was already settled.");
    await tell(env, sql, Number(e.seller_id), "Escrow disputed", `The buyer opened a dispute on order #${e.order_id}. Staff will review it.`);
    return json({ ok: true, message: "Dispute opened. The money stays held until staff settle it." });
  }
  if (action === "refund-request") {
    if (e.delivered_at) throw new HttpError(409, "This order was marked as delivered.");
    if (new Date(e.deadline_at) > new Date()) throw new HttpError(409, "You can ask for a refund once the delivery deadline has passed.");
    const done = await sql`UPDATE biz_escrow SET refund_requested_at = now() WHERE id = ${id} AND state = 'held' AND NOT disputed AND refund_requested_at IS NULL RETURNING id`;
    if (!done.length) throw new HttpError(409, "A refund was already requested, or the escrow is settled or disputed.");
    await tell(env, sql, Number(e.seller_id), "Refund requested", `The buyer asked for a refund on order #${e.order_id}. Deliver within a day or it's refunded.`);
    return json({ ok: true, message: "Refund requested. If it still isn't delivered in a day, the money comes back to you." });
  }
  throw new HttpError(404, "Unknown action.");
}

// GET /api/biz/escrow/disputes (staff)
export async function escrowDisputes(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  if (!can(who.user, "manage_economy")) throw new HttpError(403, "Staff only.");
  const rows = await sql`SELECT e.id, e.order_id, e.amount_cents, e.state, e.disputed, e.reason, e.deadline_at, e.created_at, s.name AS seller, b.name AS buyer
                           FROM biz_escrow e JOIN companies s ON s.id = e.seller_id JOIN companies b ON b.id = e.buyer_id WHERE e.state = 'held' AND e.disputed ORDER BY e.id LIMIT 100`;
  return json({ ok: true, escrows: rows.map((r) => ({ id: Number(r.id), orderId: Number(r.order_id), amount: Number(r.amount_cents), state: r.state, reason: r.reason, seller: r.seller, buyer: r.buyer, deadline: r.deadline_at, at: r.created_at })) });
}

async function runEscrowCron(env, sql) {
  // delivered and the deadline is over (buyers get at least 2 days after delivery to object): release to the seller
  const rel = await sql`SELECT e.* FROM biz_escrow e JOIN biz_orders o ON o.id = e.order_id
                         WHERE e.state = 'held' AND NOT e.disputed AND o.delivered_at IS NOT NULL
                           AND e.deadline_at < now() AND o.delivered_at + (${LIMITS.escrowReviewDays}::int * interval '1 day') < now() LIMIT 50`;
  for (const e of rel) { try { await releaseEscrow(env, sql, e, { by: "Auto-release", notDisputed: true, delivered: true }); } catch (x) { console.error("escrow release failed", e.id, x?.message || x); } }
  // never delivered: refunded a day after the buyer asked, or 3 days after the deadline
  const ref = await sql`SELECT e.* FROM biz_escrow e JOIN biz_orders o ON o.id = e.order_id
                         WHERE e.state = 'held' AND NOT e.disputed AND o.delivered_at IS NULL
                           AND ((e.refund_requested_at IS NOT NULL AND e.refund_requested_at < now() - interval '1 day') OR e.deadline_at + (${LIMITS.escrowGraceDays}::int * interval '1 day') < now()) LIMIT 50`;
  for (const e of ref) { try { await refundEscrow(env, sql, e, { by: "Auto-refund", notDisputed: true, undelivered: true }); } catch (x) { console.error("escrow refund failed", e.id, x?.message || x); } }
}

// =====================================================================================================================
// 5. Loans
// =====================================================================================================================
// Simple, flat interest for the whole term. "weekly" = one payment each week (the last one on the final day), "end" = everything at the end.
export function buildSchedule(principal, rateBp, termDays, installments) {
  const interest = Math.round((principal * rateBp) / 10000), total = principal + interest;
  const n = installments === "weekly" ? Math.max(1, Math.floor(termDays / 7)) : 1;
  const rows = [];
  let paidAmount = 0, paidInterest = 0;
  for (let k = 1; k <= n; k++) {
    const last = k === n;
    const amount = last ? total - paidAmount : Math.floor(total / n);
    const part = last ? interest - paidInterest : Math.floor((interest * amount) / total);
    paidAmount += amount; paidInterest += part;
    rows.push({ d: last ? termDays : 7 * k, a: amount, i: part });
  }
  return { interest, total, rows };
}
const loanShape = (l, sched, roles) => {
  const rows = sched.filter((s) => Number(s.loan_id) === Number(l.id));
  const now = Date.now();
  const overdue = rows.filter((s) => s.state === "due" && new Date(s.due_at).getTime() < now);
  const borrowerMine = roles.has(Number(l.borrower_id)), lenderMine = roles.has(Number(l.lender_id));
  return {
    id: Number(l.id), status: l.status, lenderId: Number(l.lender_id), borrowerId: Number(l.borrower_id), lender: l.lender_co, lenderTicker: l.lender_ticker, borrower: l.borrower_co, borrowerTicker: l.borrower_ticker,
    principal: Number(l.principal_cents), rate: Number(l.rate_bp) / 100, termDays: Number(l.term_days), installments: l.installments, interest: Number(l.interest_cents), total: Number(l.principal_cents) + Number(l.interest_cents),
    repaid: Number(l.repaid_cents), outstanding: rows.filter((s) => s.state !== "paid").reduce((a, s) => a + Number(s.amount_cents), 0), note: l.note,
    createdAt: l.created_at, expiresAt: l.expires_at, acceptedAt: l.accepted_at, closedAt: l.closed_at, overdue: overdue.length > 0, overdueAmount: overdue.reduce((a, s) => a + Number(s.amount_cents), 0),
    schedule: rows.map((s) => ({ id: Number(s.id), dueAt: s.due_at, amount: Number(s.amount_cents), interest: Number(s.interest_cents), state: s.state, paidAt: s.paid_at, overdue: s.state === "due" && new Date(s.due_at).getTime() < now })),
    lenderMine, borrowerMine,
    can: {
      accept: roles.get(Number(l.borrower_id)) === "founder" && l.status === "offered" && new Date(l.expires_at) > new Date(),
      decline: borrowerMine && l.status === "offered",
      cancel: roles.get(Number(l.lender_id)) === "founder" && l.status === "offered",
      repay: roles.get(Number(l.borrower_id)) === "founder" && l.status === "active",
    },
  };
};

// GET /api/biz/loans?companyId=
export async function loanList(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const roles = await myRoles(sql, who.xuid);
  const only = num(url.searchParams.get("companyId"));
  const ids = [...roles.keys()].filter((id) => !only || id === only);
  await sql`UPDATE biz_loans SET status = 'expired', closed_at = now() WHERE status = 'offered' AND expires_at < now()`;
  const loans = ids.length ? await sql`
    SELECT l.*, f.name AS lender_co, f.ticker AS lender_ticker, t.name AS borrower_co, t.ticker AS borrower_ticker
      FROM biz_loans l JOIN companies f ON f.id = l.lender_id JOIN companies t ON t.id = l.borrower_id
     WHERE l.lender_id = ANY(${ids}::bigint[]) OR l.borrower_id = ANY(${ids}::bigint[]) ORDER BY l.id DESC LIMIT 60` : [];
  const sched = loans.length ? await sql`SELECT * FROM biz_loan_schedule WHERE loan_id = ANY(${loans.map((l) => Number(l.id))}::bigint[]) ORDER BY due_at, id` : [];
  const mine = new Set(ids);
  const shaped = loans.map((l) => loanShape(l, sched, roles));
  return json({ ok: true, limits: { max: LIMITS.loanMax, min: LIMITS.loanMin, rateMax: LIMITS.rateMaxBp / 100, termMin: LIMITS.termMin, termMax: LIMITS.termMax, open: LIMITS.loansOpen },
    lent: shaped.filter((l) => mine.has(l.lenderId)), borrowed: shaped.filter((l) => mine.has(l.borrowerId) && !mine.has(l.lenderId)) });
}

// POST /api/biz/loans { lenderId, borrowerTicker, amount (cents), ratePct, termDays, installments: weekly|end, note }
export async function loanOffer(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "loan" });
  const body = await readJson(request);
  const lender = await runs(sql, who, body.lenderId, true);
  const borrower = await byTicker(sql, body.borrowerTicker);
  if (borrower.id === lender.id) throw new HttpError(400, "You can't lend to your own company.");
  if (borrower.owner_xuid === who.xuid) throw new HttpError(400, "You run both companies. Move your own money yourself.");
  const amount = intIn(body.amount, LIMITS.loanMin, LIMITS.loanMax, "A loan (in cents)");
  const rateBp = intIn(Math.round(Number(body.ratePct) * 100), 0, LIMITS.rateMaxBp, "Interest (in basis points)");
  const term = intIn(body.termDays, LIMITS.termMin, LIMITS.termMax, "The term (days)");
  const installments = body.installments === "weekly" ? "weekly" : "end";
  const note = await text(sql, body.note, 100, "Note");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_loans WHERE lender_id = ${lender.id} AND (status IN ('active', 'activating') OR (status = 'offered' AND expires_at > now()))`;
  if (n >= LIMITS.loansOpen) throw new HttpError(400, `A company can have ${LIMITS.loansOpen} open loans as lender. Wait for one to be repaid.`);
  const { interest, total } = buildSchedule(amount, rateBp, term, installments);
  const [l] = await sql`INSERT INTO biz_loans (lender_id, borrower_id, lender_xuid, lender_name, borrower_xuid, borrower_name, principal_cents, rate_bp, term_days, installments, interest_cents, note, expires_at)
    VALUES (${lender.id}::bigint, ${borrower.id}::bigint, ${who.xuid}::text, ${who.name}::text, ${borrower.owner_xuid}::text, ${borrower.owner_name || ""}::text, ${amount}::bigint, ${rateBp}::int, ${term}::int, ${installments}::text, ${interest}::bigint, ${note}::text, now() + (${LIMITS.loanOfferDays}::int * interval '1 day')) RETURNING id`;
  await logCo(sql, lender.id, who.name, "loan offered", `${borrower.ticker}: ${dollars(amount)}`);
  await tell(env, sql, borrower.id, "Loan offered", `${lender.name} offers ${borrower.name} a loan of ${dollars(amount)}. You'd repay ${dollars(total)} over ${term} days.`, { founderOnly: true });
  return json({ ok: true, id: Number(l.id), message: `Loan offer sent to ${borrower.name}. It stays open for ${LIMITS.loanOfferDays} days.` });
}

// POST /api/biz/loans/:id/(accept|decline|cancel|repay)
export async function loanAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "loanact" });
  const body = await readJson(request).catch(() => ({}));
  const id = num(params.id), action = params.action;
  const [l] = await sql`SELECT l.*, f.name AS lender_co, t.name AS borrower_co FROM biz_loans l JOIN companies f ON f.id = l.lender_id JOIN companies t ON t.id = l.borrower_id WHERE l.id = ${id}`;
  if (!l) throw new HttpError(404, "Loan not found.");
  const lenderId = Number(l.lender_id), borrowerId = Number(l.borrower_id), principal = Number(l.principal_cents);

  if (action === "cancel") {
    await runs(sql, who, lenderId, true);
    const done = await sql`UPDATE biz_loans SET status = 'cancelled', closed_at = now() WHERE id = ${id} AND status = 'offered' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That offer was already answered.");
    return json({ ok: true, message: "Offer withdrawn." });
  }
  if (action === "decline") {
    await runs(sql, who, borrowerId);
    const done = await sql`UPDATE biz_loans SET status = 'declined', closed_at = now() WHERE id = ${id} AND status = 'offered' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That offer was already answered.");
    await tell(env, sql, lenderId, "Loan declined", `${l.borrower_co} declined your loan offer of ${dollars(principal)}.`, { founderOnly: true });
    return json({ ok: true, message: "Offer declined." });
  }
  if (action === "accept") {
    const borrower = await runs(sql, who, borrowerId, true);
    const [lc] = await sql`SELECT id FROM companies WHERE id = ${lenderId} AND status = 'active' AND owner_xuid = ${l.lender_xuid}`;
    if (!lc) throw new HttpError(409, "The lender's company is no longer active.");
    const claim = await sql`UPDATE biz_loans SET status = 'activating' WHERE id = ${id} AND status = 'offered' AND expires_at > now() RETURNING id`;
    if (!claim.length) throw new HttpError(409, "That offer was already answered or has expired.");
    try { await debit(env, l.lender_xuid, principal, `Loan to ${l.borrower_co}`); }
    catch (e) {
      await sql`UPDATE biz_loans SET status = 'offered' WHERE id = ${id} AND status = 'activating'`;
      if (!e.offline) throw new HttpError(409, "The lender couldn't fund this loan right now (not enough money, or the game server didn't answer). Nothing was taken.");
      throw e;
    }
    const { rows } = buildSchedule(principal, Number(l.rate_bp), Number(l.term_days), l.installments);
    const reason = `Business: loan from ${l.lender_co}`;
    let ok = [];
    try {
      ok = await sql`
        WITH u AS (UPDATE biz_loans SET status = 'active', accepted_at = now() WHERE id = ${id} AND status = 'activating' RETURNING id, borrower_xuid, borrower_name, principal_cents),
             sc AS (INSERT INTO biz_loan_schedule (loan_id, due_at, amount_cents, interest_cents)
                    SELECT u.id, now() + (x.d * interval '1 day'), x.a, x.i FROM u, jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(d int, a bigint, i bigint) RETURNING id),
             rw AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT borrower_xuid, borrower_name, principal_cents, ${reason}::text FROM u RETURNING id)
        SELECT (SELECT count(*) FROM u)::int AS n`;
    } catch { ok = []; }
    if (!ok[0]?.n) {   // lender's money goes back
      await pay(env, sql, l.lender_xuid, l.lender_name, principal, `Business: loan refund (${l.borrower_co})`);
      await sql`UPDATE biz_loans SET status = 'offered' WHERE id = ${id} AND status = 'activating'`;
      throw new HttpError(409, "The loan couldn't be set up. The lender's money is on its way back.");
    }
    await sendRewards(env, sql).catch(() => {});
    await logCo(sql, borrower.id, who.name, "loan received", `${l.lender_co}: ${dollars(principal)}`);
    await logCo(sql, lenderId, who.name, "loan funded", `${l.borrower_co}: ${dollars(principal)}`);
    await tell(env, sql, lenderId, "Loan accepted", `${l.borrower_co} accepted your loan. ${dollars(principal)} was sent to them.`, { founderOnly: true });
    return json({ ok: true, message: `You received ${dollars(principal)}. Repayments are on the Loans tab.` });
  }
  if (action === "repay") {
    await runs(sql, who, borrowerId, true);
    if (l.status !== "active") throw new HttpError(409, "That loan isn't open.");
    const all = Boolean(body.all);
    let target = num(body.installmentId);
    if (!all && !target) { const [first] = await sql`SELECT id FROM biz_loan_schedule WHERE loan_id = ${id} AND state = 'due' ORDER BY due_at, id LIMIT 1`; target = first ? Number(first.id) : 0; }
    // the installments are claimed first: a second click or a second device can't pay them twice
    const claimed = await sql`UPDATE biz_loan_schedule SET state = 'paying' WHERE loan_id = ${id} AND state = 'due' AND (${all}::boolean OR id = ${target}::bigint) RETURNING id, amount_cents, interest_cents`;
    if (!claimed.length) throw new HttpError(409, "Nothing to pay: that installment was already paid.");
    const ids = claimed.map((r) => Number(r.id));
    const amount = claimed.reduce((a, r) => a + Number(r.amount_cents), 0), interest = claimed.reduce((a, r) => a + Number(r.interest_cents), 0);
    try { await debit(env, who.xuid, amount, `Loan repayment to ${l.lender_co}`); }
    catch (e) { await sql`UPDATE biz_loan_schedule SET state = 'due' WHERE id = ANY(${ids}::bigint[]) AND state = 'paying'`; throw e; }
    const reason = `Business: loan repayment from ${l.borrower_co}`;
    let ok = [];
    try {
      ok = await sql`
        WITH s AS (UPDATE biz_loan_schedule SET state = 'paid', paid_at = now() WHERE id = ANY(${ids}::bigint[]) AND state = 'paying' RETURNING amount_cents),
             ln AS (UPDATE biz_loans SET repaid_cents = repaid_cents + ${amount}::bigint,
                           status = CASE WHEN NOT EXISTS (SELECT 1 FROM biz_loan_schedule x WHERE x.loan_id = biz_loans.id AND x.state <> 'paid' AND x.id <> ALL(${ids}::bigint[])) THEN 'repaid' ELSE status END,
                           closed_at = CASE WHEN NOT EXISTS (SELECT 1 FROM biz_loan_schedule x WHERE x.loan_id = biz_loans.id AND x.state <> 'paid' AND x.id <> ALL(${ids}::bigint[])) THEN now() ELSE closed_at END
                     WHERE id = ${id} AND (SELECT count(*) FROM s) = ${ids.length}::int RETURNING status),
             rw AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${l.lender_xuid}::text, ${l.lender_name}::text, ${amount}::bigint, ${reason}::text FROM ln RETURNING id),
             lg AS (INSERT INTO company_ledger (company_id, category, amount_cents, ref, note)
                    SELECT c, 'loan_interest', v, ${"loan:" + id}::text, ${"Loan interest"}::text FROM (VALUES (${lenderId}::bigint, ${interest}::bigint), (${borrowerId}::bigint, ${-interest}::bigint)) AS t(c, v) WHERE ${interest}::bigint > 0 AND EXISTS (SELECT 1 FROM ln) RETURNING id)
        SELECT (SELECT status FROM ln) AS status, (SELECT count(*) FROM ln)::int AS n`;
    } catch { ok = []; }
    if (!ok[0]?.n) {
      await pay(env, sql, who.xuid, who.name, amount, `Business: loan repayment refund (${l.lender_co})`);
      await sql`UPDATE biz_loan_schedule SET state = 'due' WHERE id = ANY(${ids}::bigint[]) AND state = 'paying'`;
      throw new HttpError(409, "The repayment couldn't be recorded. Your money is on its way back.");
    }
    await sendRewards(env, sql).catch(() => {});
    const closed = ok[0].status === "repaid";
    await logCo(sql, borrowerId, who.name, "loan repaid", `${l.lender_co}: ${dollars(amount)}`);
    await tell(env, sql, lenderId, closed ? "Loan fully repaid" : "Loan repayment received", `${l.borrower_co} paid ${dollars(amount)}${closed ? ". The loan is fully repaid." : "."}`, { founderOnly: true });
    return json({ ok: true, closed, message: closed ? `Paid ${dollars(amount)}. The loan is fully repaid.` : `Paid ${dollars(amount)}.` });
  }
  throw new HttpError(404, "Unknown action.");
}

async function runLoanCron(env, sql) {
  await sql`UPDATE biz_loans SET status = 'expired', closed_at = now() WHERE status = 'offered' AND expires_at < now()`;
  // flag late installments once (never collected by us: the borrower pays by hand)
  const late = await sql`UPDATE biz_loan_schedule SET flagged_at = now() WHERE state = 'due' AND due_at < now() AND flagged_at IS NULL RETURNING loan_id, amount_cents`;
  const byLoan = new Map();
  for (const r of late) byLoan.set(Number(r.loan_id), (byLoan.get(Number(r.loan_id)) || 0) + Number(r.amount_cents));
  for (const [loanId, amount] of byLoan) {
    try {
      const [l] = await sql`SELECT l.lender_id, l.borrower_id, f.name AS lender_co, t.name AS borrower_co FROM biz_loans l JOIN companies f ON f.id = l.lender_id JOIN companies t ON t.id = l.borrower_id WHERE l.id = ${loanId} AND l.status = 'active'`;
      if (!l) continue;
      await tell(env, sql, Number(l.borrower_id), "Loan payment overdue", `${dollars(amount)} to ${l.lender_co} is overdue. Repay it from the Loans tab.`, { founderOnly: true });
      await tell(env, sql, Number(l.lender_id), "Loan payment overdue", `${l.borrower_co} is late with ${dollars(amount)}.`, { founderOnly: true });
    } catch (e) { console.error("loan overdue notice failed", loanId, e?.message || e); }
  }
}

// =====================================================================================================================
// 6. Profit and loss
// =====================================================================================================================
const MONTHS = 12;
const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const parseDollars = (detail) => { const m = /\$([\d,]+(?:\.\d+)?)\s*$/.exec(String(detail || "")); return m ? Math.round(Number(m[1].replace(/,/g, "")) * 100) : 0; };

// GET /api/biz/pnl?companyId=
export async function pnl(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const c = await runs(sql, who, url.searchParams.get("companyId"));
  const id = c.id;
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (MONTHS - 1), 1));
  const months = [];
  for (let i = 0; i < MONTHS; i++) {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1));
    months.push({ month: monthKey(d), label: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }), year: d.getUTCFullYear(),
      income: { invoices: 0, interest: 0, books: 0 }, expenses: { invoices: 0, payroll: 0, dividends: 0, interest: 0, books: 0 }, fees: 0, incomeTotal: 0, expenseTotal: 0, net: 0 });
  }
  const at = Object.fromEntries(months.map((m) => [m.month, m]));
  const since = first.toISOString();
  const [recv, paid, ledger, payroll, divs, books] = await Promise.all([
    sql`SELECT to_char(settled_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m, sum(amount_cents - fee_cents)::bigint AS net, sum(fee_cents)::bigint AS fee FROM company_invoices WHERE from_id = ${id} AND status = 'paid' AND settled_at >= ${since}::timestamptz GROUP BY 1`,
    sql`SELECT to_char(settled_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m, sum(amount_cents)::bigint AS total FROM company_invoices WHERE to_id = ${id} AND status = 'paid' AND settled_at >= ${since}::timestamptz GROUP BY 1`,
    sql`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m, category, sum(amount_cents)::bigint AS total FROM company_ledger WHERE company_id = ${id} AND created_at >= ${since}::timestamptz GROUP BY 1, 2`,
    sql`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m, detail FROM company_log WHERE company_id = ${id} AND action = 'payroll' AND created_at >= ${since}::timestamptz`,
    sql`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m, sum(cents)::bigint AS total FROM stock_trades WHERE company_id = ${id} AND side = 'dividend' AND created_at >= ${since}::timestamptz GROUP BY 1`,
    sql`SELECT to_char(day, 'YYYY-MM') AS m, kind, sum(amount_cents)::bigint AS total FROM biz_expenses WHERE company_id = ${id} AND day >= ${since.slice(0, 10)}::date GROUP BY 1, 2`.catch(() => []),
  ]);
  for (const r of recv) if (at[r.m]) { at[r.m].income.invoices += Number(r.net); at[r.m].fees += Number(r.fee); }
  for (const r of paid) if (at[r.m]) at[r.m].expenses.invoices += Number(r.total);
  for (const r of ledger) if (at[r.m] && r.category === "loan_interest") { const t = Number(r.total); if (t >= 0) at[r.m].income.interest += t; else at[r.m].expenses.interest += -t; }
  for (const r of payroll) if (at[r.m]) at[r.m].expenses.payroll += parseDollars(r.detail);
  for (const r of divs) if (at[r.m]) at[r.m].expenses.dividends += Number(r.total);
  for (const r of books) if (at[r.m]) at[r.m][r.kind === "income" ? "income" : "expenses"].books += Number(r.total);   // costs and income the team logged in Books
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  for (const m of months) { m.incomeTotal = sum(m.income); m.expenseTotal = sum(m.expenses); m.net = m.incomeTotal - m.expenseTotal; }
  const total = (f) => months.reduce((a, m) => a + f(m), 0);
  return json({ ok: true, company: { id, name: c.name, ticker: c.ticker }, months,
    totals: { income: total((m) => m.incomeTotal), expenses: total((m) => m.expenseTotal), net: total((m) => m.net), fees: total((m) => m.fees) } });
}

// =====================================================================================================================
// Inbox: what needs the signed-in player's action across all their companies (for the home screen)
// =====================================================================================================================
// GET /api/biz/inbox
export async function inbox(request, env) {
  const { sql, who } = await start(request, env);
  const roles = await myRoles(sql, who.xuid);
  const ids = [...roles.keys()];
  if (!ids.length) return json({ ok: true, items: [] });
  await syncOrders(sql, ids);
  const [quotes, sells, buys, loansOff, due] = await Promise.all([
    sql`SELECT q.id, q.to_id AS cid, t.name AS co, f.name AS other, q.total_cents, q.valid_until FROM biz_quotes q JOIN companies f ON f.id = q.from_id JOIN companies t ON t.id = q.to_id
         WHERE q.to_id = ANY(${ids}::bigint[]) AND q.status = 'sent' AND q.valid_until > now() ORDER BY q.valid_until LIMIT 20`,
    sql`SELECT o.id, o.seller_id AS cid, s.name AS co, b.name AS other, o.total_cents FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id
         WHERE o.seller_id = ANY(${ids}::bigint[]) AND o.delivered_at IS NULL AND o.status IN ('ordered', 'paid') ORDER BY o.id LIMIT 20`,
    sql`SELECT o.id, o.buyer_id AS cid, b.name AS co, s.name AS other, o.total_cents, o.delivered_at, o.status, i.status AS inv_status, e.id AS esc_id, e.state AS esc_state
          FROM biz_orders o JOIN companies s ON s.id = o.seller_id JOIN companies b ON b.id = o.buyer_id LEFT JOIN company_invoices i ON i.id = o.invoice_id LEFT JOIN biz_escrow e ON e.order_id = o.id
         WHERE o.buyer_id = ANY(${ids}::bigint[]) AND ((o.status IN ('ordered', 'delivered') AND i.status = 'pending' AND o.delivered_at IS NOT NULL) OR (e.state = 'held' AND o.delivered_at IS NOT NULL)) ORDER BY o.id LIMIT 20`,
    sql`SELECT l.id, l.borrower_id AS cid, t.name AS co, f.name AS other, l.principal_cents, l.expires_at FROM biz_loans l JOIN companies f ON f.id = l.lender_id JOIN companies t ON t.id = l.borrower_id
         WHERE l.borrower_id = ANY(${ids}::bigint[]) AND l.status = 'offered' AND l.expires_at > now() ORDER BY l.id LIMIT 20`,
    sql`SELECT l.id, l.borrower_id AS cid, t.name AS co, f.name AS other, s.amount_cents, s.due_at FROM biz_loan_schedule s JOIN biz_loans l ON l.id = s.loan_id JOIN companies f ON f.id = l.lender_id JOIN companies t ON t.id = l.borrower_id
         WHERE l.borrower_id = ANY(${ids}::bigint[]) AND l.status = 'active' AND s.state = 'due' AND s.due_at < now() + interval '3 days' ORDER BY s.due_at LIMIT 20`,
  ]);
  const items = [
    ...quotes.map((q) => ({ type: "quote", id: Number(q.id), companyId: Number(q.cid), company: q.co, title: `Quote from ${q.other}`, amount: Number(q.total_cents), action: "Review", due: q.valid_until })),
    ...sells.map((o) => ({ type: "deliver", id: Number(o.id), companyId: Number(o.cid), company: o.co, title: `Deliver order #${o.id} to ${o.other}`, amount: Number(o.total_cents), action: "Mark delivered" })),
    ...buys.map((o) => (o.esc_state === "held"
      ? { type: "confirm", id: Number(o.id), escrowId: Number(o.esc_id), companyId: Number(o.cid), company: o.co, title: `Confirm delivery of order #${o.id} from ${o.other}`, amount: Number(o.total_cents), action: "Confirm" }
      : { type: "pay", id: Number(o.id), companyId: Number(o.cid), company: o.co, title: `Pay order #${o.id} to ${o.other}`, amount: Number(o.total_cents), action: roles.get(Number(o.cid)) === "founder" ? "Pay" : "View" })),
    ...loansOff.map((l) => ({ type: "loan", id: Number(l.id), companyId: Number(l.cid), company: l.co, title: `Loan offer from ${l.other}`, amount: Number(l.principal_cents), action: "Review", due: l.expires_at })),
    ...due.map((l) => ({ type: "repay", id: Number(l.id), companyId: Number(l.cid), company: l.co, title: `${new Date(l.due_at) < new Date() ? "Overdue: repay" : "Repay"} ${l.other}`, amount: Number(l.amount_cents), action: "Repay", due: l.due_at, overdue: new Date(l.due_at) < new Date() })),
  ];
  return json({ ok: true, items });
}

// =====================================================================================================================
export async function cron(env) {
  const sql = getDb(env);
  for (const [name, fn] of [["recurring", runRecurringCron], ["escrow", runEscrowCron], ["loans", runLoanCron]]) {
    try { await fn(env, sql); } catch (e) { console.error(`business money cron (${name}) failed`, e?.message || e); }
  }
}

export const routes = [
  ["GET", "/api/biz/inbox", inbox],
  ["GET", "/api/biz/recurring", recurringList],
  ["POST", "/api/biz/recurring", recurringCreate],
  ["POST", "/api/biz/recurring/:id/:action", recurringAct],
  ["GET", "/api/biz/quotes", quoteList],
  ["POST", "/api/biz/quotes", quoteSend],
  ["POST", "/api/biz/quotes/:id/:action", quoteAct],
  ["GET", "/api/biz/catalog/:ticker", catalog],
  ["POST", "/api/biz/products/:id/tiers", setTiers],
  ["POST", "/api/biz/bulk-order", bulkOrder],
  ["GET", "/api/biz/orders", orderList],
  ["POST", "/api/biz/orders/:id/:action", orderAct],
  ["GET", "/api/biz/escrow/disputes", escrowDisputes],
  ["POST", "/api/biz/escrow/:id/:action", escrowAct],
  ["GET", "/api/biz/loans", loanList],
  ["POST", "/api/biz/loans", loanOffer],
  ["POST", "/api/biz/loans/:id/:action", loanAct],
  ["GET", "/api/biz/pnl", pnl],
];

// Used when staff resolve a dispute about an order: pays the held escrow to the seller or back to the buyer.
// Returns "released", "refunded" or "none" (no held escrow for that order).
export async function settleOrderEscrow(env, sql, orderId, to, by) {
  const [e] = await sql`SELECT e.*, o.delivered_at FROM biz_escrow e JOIN biz_orders o ON o.id = e.order_id WHERE e.order_id = ${Number(orderId)} AND e.state = 'held'`;
  if (!e) return "none";
  if (to === "seller") return (await releaseEscrow(env, sql, e, { by })) ? "released" : "none";
  return (await refundEscrow(env, sql, e, { by })) ? "refunded" : "none";
}
