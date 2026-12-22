// Business to business: a board where companies offer and request things, invoices between companies,
// partnerships, and customer reviews. Invoices are paid by the paying company's Founder from their in-game
// balance (the server must be online); the money goes to the selling company's Founder, minus a 1% platform fee.
import { salesOpenById } from "../lib/entity.js";
import { getDb } from "../lib/db.js";
import { companyIncome, assertBanked } from "./bank.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, canSee, debit, pay, dollars, bizTier } from "./stocks.js";
import { BIZ_TIERS } from "../../public/js/stock-math.js";
import { assertNotFrozen } from "./bizadmin.js";

// Invoice limits and the platform fee follow the BIZ plan (BIZ $5,000 / 1%, BIZ+ $15,000 / 0.5%, BIZ Pro+ $50,000 / 0%).
const MAX_PENDING_INVOICES = 5, MAX_PARTNERS = 10;
const tierOfCompany = async (env, sql, id) => { const [c] = await sql`SELECT owner_xuid FROM companies WHERE id = ${id}`; return BIZ_TIERS[await bizTier(env, sql, c?.owner_xuid)]; };

async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
}
// the companies a player runs (as Founder) or co-runs (as Co-Founder)
async function myCompanies(sql, xuid) {
  if (!xuid) return [];
  const rows = await sql`
    SELECT c.id, c.name, c.ticker, c.emoji, c.visibility, 'founder' AS role FROM companies c WHERE c.status = 'active' AND c.owner_xuid = ${xuid}
    UNION ALL
    SELECT c.id, c.name, c.ticker, c.emoji, c.visibility, 'cofounder' FROM companies c JOIN company_members m ON m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder' WHERE c.status = 'active'`;
  return rows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", visibility: r.visibility, role: r.role }));
}
async function mine(sql, who, id, needFounder) {
  const list = await myCompanies(sql, who.xuid);
  const m = list.find((c) => c.id === Number(id));
  if (!m) throw new HttpError(403, "You don't run that company.");
  if (needFounder && m.role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return m;
}
async function byTicker(sql, ticker) {
  const [c] = await sql`SELECT * FROM companies WHERE ticker = ${String(ticker || "").trim().toUpperCase()} AND status = 'active'`;
  if (!c || c.visibility === "private") throw new HttpError(404, "No public company with that ticker.");
  return c;
}

// GET /api/b2b
export async function b2bView(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const mineList = await myCompanies(sql, who.xuid);
  const ids = mineList.map((c) => c.id);
  const [listings, inbox, sent, partners] = await Promise.all([
    sql`SELECT l.id, l.kind, l.title, l.body, l.price_cents, l.created_at, c.id AS cid, c.name, c.ticker, c.emoji, c.industry
          FROM company_listings l JOIN companies c ON c.id = l.company_id
         WHERE c.status = 'active' AND c.visibility = 'public' AND l.created_at > now() - interval '30 days' ORDER BY l.id DESC LIMIT 60`,
    ids.length ? sql`SELECT i.id, i.amount_cents, i.note, i.status, i.created_at, f.name AS from_name, f.ticker AS from_ticker, t.id AS to_id, t.name AS to_name, t.ticker AS to_ticker
                       FROM company_invoices i JOIN companies f ON f.id = i.from_id JOIN companies t ON t.id = i.to_id WHERE i.to_id = ANY(${ids}::bigint[]) ORDER BY i.id DESC LIMIT 40` : [],
    ids.length ? sql`SELECT i.id, i.amount_cents, i.fee_cents, i.note, i.status, i.created_at, f.id AS from_id, f.name AS from_name, f.ticker AS from_ticker, t.name AS to_name, t.ticker AS to_ticker
                       FROM company_invoices i JOIN companies f ON f.id = i.from_id JOIN companies t ON t.id = i.to_id WHERE i.from_id = ANY(${ids}::bigint[]) ORDER BY i.id DESC LIMIT 40` : [],
    ids.length ? sql`SELECT p.id, p.status, p.from_id, p.to_id, f.name AS from_name, f.ticker AS from_ticker, t.name AS to_name, t.ticker AS to_ticker
                       FROM company_partners p JOIN companies f ON f.id = p.from_id JOIN companies t ON t.id = p.to_id
                      WHERE (p.from_id = ANY(${ids}::bigint[]) OR p.to_id = ANY(${ids}::bigint[])) ORDER BY p.id DESC LIMIT 60` : [],
  ]);
  const idSet = new Set(ids);
  const T = BIZ_TIERS[await bizTier(env, sql, who.xuid)];
  return json({
    ok: true,
    companies: mineList,
    rules: { invoiceMax: T.invoiceMax, feePct: T.invoiceFee * 100, listings: T.listings, partners: MAX_PARTNERS, tier: T.name },
    listings: listings.map((l) => ({ id: Number(l.id), kind: l.kind, title: l.title, body: l.body, price: Number(l.price_cents), at: l.created_at, companyId: Number(l.cid), company: l.name, ticker: l.ticker, emoji: l.emoji || "", industry: l.industry, mine: idSet.has(Number(l.cid)) })),
    inbox: inbox.map((i) => ({ id: Number(i.id), amount: Number(i.amount_cents), note: i.note, status: i.status, at: i.created_at, from: i.from_name, fromTicker: i.from_ticker, toId: Number(i.to_id), to: i.to_name, toTicker: i.to_ticker })),
    sent: sent.map((i) => ({ id: Number(i.id), amount: Number(i.amount_cents), fee: Number(i.fee_cents), note: i.note, status: i.status, at: i.created_at, fromId: Number(i.from_id), from: i.from_name, fromTicker: i.from_ticker, to: i.to_name, toTicker: i.to_ticker })),
    partners: partners.map((p) => ({ id: Number(p.id), status: p.status, fromId: Number(p.from_id), toId: Number(p.to_id), from: p.from_name, fromTicker: p.from_ticker, to: p.to_name, toTicker: p.to_ticker })),
  });
}

// ---- the board ----
export async function listingAdd(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `b2blist:${who.user.id}`);
  const body = await readJson(request);
  const co = await mine(sql, who, body.companyId, false);
  if (co.visibility !== "public") throw new HttpError(400, "Only public companies can post on the business board.");
  const kind = body.kind === "request" ? "request" : "offer";
  const title = await clean(sql, body.title, 50, "Title");
  if (title.length < 3) throw new HttpError(400, "Give your listing a title.");
  const text = String(body.body || "").trim() ? await clean(sql, body.body, 200, "Details") : "";
  const T = await tierOfCompany(env, sql, co.id);
  const price = Math.round(Number(body.price) || 0);
  if (!(price >= 0 && price <= T.invoiceMax)) throw new HttpError(400, `A price is between $0 and ${dollars(T.invoiceMax)}.`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_listings WHERE company_id = ${co.id} AND created_at > now() - interval '30 days'`;
  if (n >= T.listings) throw new HttpError(400, `${T.name} companies can have ${T.listings} listings at a time.`);
  await sql`INSERT INTO company_listings (company_id, kind, title, body, price_cents) VALUES (${co.id}::bigint, ${kind}::text, ${title}::text, ${text}::text, ${price}::bigint)`;
  return json({ ok: true, message: kind === "offer" ? "Offer posted on the business board." : "Request posted on the business board." });
}
export async function listingRemove(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const ids = (await myCompanies(sql, who.xuid)).map((c) => c.id);
  await sql`DELETE FROM company_listings WHERE id = ${Math.floor(Number(body.id) || 0)}::bigint AND company_id = ANY(${ids}::bigint[])`;
  return json({ ok: true, message: "Listing removed." });
}

// ---- invoices ----
// POST /api/b2b/invoices { fromId, toTicker, amount (cents), note }
export async function invoiceSend(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `b2binv:${who.user.id}`);
  const body = await readJson(request);
  const from = await mine(sql, who, body.fromId, false);
  const to = await byTicker(sql, body.toTicker);
  if (Number(to.id) === from.id) throw new HttpError(400, "You can't invoice your own company.");
  if (to.owner_xuid === who.xuid) throw new HttpError(400, "You run both companies. Move your own money yourself.");
  const amount = Math.round(Number(body.amount));
  const T = await tierOfCompany(env, sql, from.id);
  if (!(amount >= 100 && amount <= T.invoiceMax)) throw new HttpError(400, `An invoice from a ${T.name} company is between $1 and ${dollars(T.invoiceMax)}.`);
  await assertBanked(sql, from.id, from.name || "Your company");
  await salesOpenById(sql, from.id);
  const note = String(body.note || "").trim() ? await clean(sql, body.note, 100, "Note") : "";
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_invoices WHERE from_id = ${from.id} AND status = 'pending'`;
  if (n >= MAX_PENDING_INVOICES) throw new HttpError(400, `You have ${MAX_PENDING_INVOICES} unpaid invoices out. Wait for them to be paid or cancel one.`);
  await sql`INSERT INTO company_invoices (from_id, to_id, amount_cents, note, created_by) VALUES (${from.id}::bigint, ${Number(to.id)}::bigint, ${amount}::bigint, ${note}::text, ${who.name}::text)`;
  await logCo(sql, from.id, who.name, "invoice sent", `${to.ticker}: ${dollars(amount)}`);
  return json({ ok: true, message: `Invoice for ${dollars(amount)} sent to ${to.name}.` });
}

// Pays one invoice from the paying company's Founder (who = { xuid, name }). Used by the route below and by Galaxy Business
// (orders, recurring auto-pay). Throws HttpError; an offline server leaves the invoice pending.
export async function payInvoiceCore(env, sql, who, id) {
  const [inv] = await sql`SELECT i.*, t.owner_xuid AS payer_xuid, t.name AS payer_name, t.ticker AS payer_ticker, f.owner_xuid AS seller_xuid, f.owner_name AS seller_name, f.name AS seller_name_co, f.ticker AS seller_ticker
                            FROM company_invoices i JOIN companies t ON t.id = i.to_id AND t.status = 'active' JOIN companies f ON f.id = i.from_id AND f.status = 'active' WHERE i.id = ${id}`;
  if (!inv || inv.payer_xuid !== who.xuid) throw new HttpError(404, "That invoice isn't addressed to a company you founded.");
  await assertNotFrozen(sql, inv.to_id); await assertNotFrozen(sql, inv.from_id);
  await assertBanked(sql, Number(inv.from_id), inv.seller_name_co);
  await salesOpenById(sql, inv.from_id);
  const claim = await sql`UPDATE company_invoices SET status = 'paying' WHERE id = ${id} AND status = 'pending' RETURNING id`;
  if (!claim.length) throw new HttpError(409, "That invoice was already handled.");
  const amount = Number(inv.amount_cents), fee = Math.round(amount * BIZ_TIERS[await bizTier(env, sql, inv.seller_xuid)].invoiceFee);
  try { await debit(env, who.xuid, amount, `Invoice ${inv.seller_ticker} → ${inv.payer_ticker}`); }
  catch (e) { await sql`UPDATE company_invoices SET status = 'pending' WHERE id = ${id}`; throw e; }
  await sql`UPDATE company_invoices SET status = 'paid', fee_cents = ${fee}::bigint, settled_at = now() WHERE id = ${id}`;
  // the money goes into the selling company's bank account (Galaxy Bank), not straight to its Founder
  const banked = await companyIncome(env, sql, Number(inv.from_id), amount - fee, "invoice", `Invoice #${id} paid by ${inv.payer_name}`, `invoice:${id}`).catch((e) => { console.error("invoice to company account failed", e); return false; });
  if (!banked) await pay(env, sql, inv.seller_xuid, inv.seller_name, amount - fee, `Stock market: invoice paid by ${inv.payer_name}`);
  await logCo(sql, Number(inv.to_id), who.name, "invoice paid", `${inv.seller_ticker}: ${dollars(amount)}`);
  await logCo(sql, Number(inv.from_id), inv.payer_name, "invoice received", `${dollars(amount - fee)} after ${dollars(fee)} fee`);
  await sql`UPDATE biz_orders SET status = 'paid', paid_at = now() WHERE invoice_id = ${id} AND status IN ('ordered', 'delivered')`.catch(() => {});   // Galaxy Business orders (table may not exist yet)
  return { inv, amount, fee, message: `Paid ${dollars(amount)} to ${inv.seller_name_co}.` };
}

// POST /api/b2b/invoices/pay { id }   (the paying company's Founder)
export async function invoicePay(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `b2bpay:${who.user.id}`);
  const body = await readJson(request);
  const r = await payInvoiceCore(env, sql, who, Math.floor(Number(body.id) || 0));
  return json({ ok: true, message: r.message });
}

// POST /api/b2b/invoices/decline { id } (the paying company's Founder or Co-Founder) and /cancel { id } (the sender)
async function settle(request, env, side) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const id = Math.floor(Number(body.id) || 0);
  const [inv] = await sql`SELECT from_id, to_id FROM company_invoices WHERE id = ${id}`;
  if (!inv) throw new HttpError(404, "Invoice not found.");
  await mine(sql, who, side === "cancel" ? inv.from_id : inv.to_id, false);
  const done = await sql`UPDATE company_invoices SET status = ${side === "cancel" ? "cancelled" : "declined"}::text, settled_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`;
  if (!done.length) throw new HttpError(409, "That invoice was already handled.");
  return json({ ok: true, message: side === "cancel" ? "Invoice cancelled." : "Invoice declined." });
}
export const invoiceDecline = (request, env) => settle(request, env, "decline");
export const invoiceCancel = (request, env) => settle(request, env, "cancel");

// ---- partnerships ----
export async function partnerAsk(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `b2bpart:${who.user.id}`);
  const body = await readJson(request);
  const from = await mine(sql, who, body.fromId, false);
  const to = await byTicker(sql, body.toTicker);
  if (Number(to.id) === from.id) throw new HttpError(400, "That's your own company.");
  const [dup] = await sql`SELECT status FROM company_partners WHERE (from_id = ${from.id} AND to_id = ${Number(to.id)}) OR (from_id = ${Number(to.id)} AND to_id = ${from.id})`;
  if (dup) throw new HttpError(409, dup.status === "active" ? "You're already partners." : "A partnership request is already open.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_partners WHERE status = 'active' AND (from_id = ${from.id} OR to_id = ${from.id})`;
  if (n >= MAX_PARTNERS) throw new HttpError(400, `A company can have ${MAX_PARTNERS} partners.`);
  await sql`INSERT INTO company_partners (from_id, to_id) VALUES (${from.id}::bigint, ${Number(to.id)}::bigint)`;
  await logCo(sql, from.id, who.name, "partner request", to.ticker);
  return json({ ok: true, message: `Partnership request sent to ${to.name}.` });
}
export async function partnerRespond(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const [p] = await sql`SELECT * FROM company_partners WHERE id = ${Math.floor(Number(body.id) || 0)}`;
  if (!p) throw new HttpError(404, "Request not found.");
  const accept = Boolean(body.accept);
  if (p.status === "pending") {
    if (accept) await mine(sql, who, p.to_id, false);
    else {   // either side can decline or withdraw an open request
      const ids = (await myCompanies(sql, who.xuid)).map((c) => c.id);
      if (!ids.includes(Number(p.from_id)) && !ids.includes(Number(p.to_id))) throw new HttpError(403, "That isn't your request.");
    }
    if (accept) {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_partners WHERE status = 'active' AND (from_id = ${Number(p.to_id)} OR to_id = ${Number(p.to_id)})`;
      if (n >= MAX_PARTNERS) throw new HttpError(400, `A company can have ${MAX_PARTNERS} partners.`);
      await sql`UPDATE company_partners SET status = 'active' WHERE id = ${Number(p.id)} AND status = 'pending'`;
      return json({ ok: true, message: "You're partners now." });
    }
  } else {
    // an active partnership can be ended by either side
    const ids = (await myCompanies(sql, who.xuid)).map((c) => c.id);
    if (!ids.includes(Number(p.from_id)) && !ids.includes(Number(p.to_id))) throw new HttpError(403, "That isn't your partnership.");
  }
  await sql`DELETE FROM company_partners WHERE id = ${Number(p.id)}`;
  return json({ ok: true, message: p.status === "active" ? "Partnership ended." : "Request declined." });
}

// GET /api/b2b/rankings: top rated, most followed and top sellers among public companies
export async function rankings(request, env) {
  const sql = getDb(env);
  await me(request, env, sql);
  const [rated, followed, sellers] = await Promise.all([
    sql`SELECT c.id, c.name, c.ticker, c.emoji, avg(r.stars)::float AS avg, count(*)::int AS n FROM company_reviews r JOIN companies c ON c.id = r.company_id
         WHERE c.status = 'active' AND c.visibility = 'public' GROUP BY c.id HAVING count(*) >= 2 ORDER BY avg(r.stars) DESC, count(*) DESC LIMIT 10`,
    sql`SELECT c.id, c.name, c.ticker, c.emoji, count(*)::int AS n FROM stock_watch w JOIN companies c ON c.id = w.company_id
         WHERE c.status = 'active' AND c.visibility = 'public' GROUP BY c.id ORDER BY count(*) DESC LIMIT 10`,
    sql`SELECT c.id, c.name, c.ticker, c.emoji, sum(i.amount_cents)::bigint AS total, count(*)::int AS n FROM company_invoices i JOIN companies c ON c.id = i.from_id
         WHERE i.status = 'paid' AND i.settled_at > now() - interval '30 days' AND c.status = 'active' AND c.visibility = 'public' GROUP BY c.id ORDER BY sum(i.amount_cents) DESC LIMIT 10`,
  ]);
  const row = (r, extra) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", ...extra });
  return json({ ok: true,
    rated: rated.map((r) => row(r, { avg: Number(r.avg), count: r.n })),
    followed: followed.map((r) => row(r, { count: r.n })),
    sellers: sellers.map((r) => row(r, { total: Number(r.total), count: r.n })) });
}

// GET /api/biz/me: who you are in BIZ and what your plan includes
export async function bizMe(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const tier = await bizTier(env, sql, who.xuid);
  return json({ ok: true, name: who.name, linked: Boolean(who.xuid), tier, tierName: BIZ_TIERS[tier].name, perks: BIZ_TIERS[tier], tiers: BIZ_TIERS });
}
