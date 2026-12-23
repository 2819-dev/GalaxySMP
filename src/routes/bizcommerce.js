// Galaxy Business storefront and commerce: players buy from companies.
//   1. Orders (biz_sales): the buyer pays from their in-game balance (`debit`, the game server must be online), the Founder is paid
//      through the rewards queue minus a platform fee (BIZ 3%, BIZ+ 2%, BIZ Pro+ 1%). The seller marks it delivered, the buyer confirms
//      (or it confirms itself after 7 days). Refunds: the Founder can refund within 7 days, a buyer can ask, staff settle disputes.
//   2. Coupons and scheduled sales; the price a buyer sees is always worked out here, never trusted from the browser.
//   3. Stock, taken in the same guarded statement that reserves the order (the last item can only be bought once).
//   4. Repeat orders ("subscriptions-lite"): cron makes a prompt, the buyer approves it with one tap. Nothing is ever charged without that tap.
//   5. Store gift cards (spendable only in the company that issued them), wishlist, quote requests, verified-buyer reviews, reports.
// Money rules (same as invoices and dividends): the game server is the only authority on balances (`debit`), payouts go through the
// rewards queue, and every change of shared state is ONE statement guarded by the state we read, so a double click or two buyers at once
// can never take the same stock, coupon use, gift credit or refund twice. An order first becomes a 'paying' reservation; if anything fails
// the reservation is released in one statement (stock, coupon use and gift credit come back, nothing is paid out).
import { salesOpen } from "../lib/entity.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { isOwner } from "../lib/names.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, bizTier, debit, dollars, loadActive, canSee } from "./stocks.js";
import { getEntitlements } from "../lib/bizplans.js";
import { priceRules, resolvePrice, claimEdition, releaseEdition, creditAffiliate } from "./bizmonetize.js";
import { sendRewards } from "./rewards.js";
import { notify } from "./notify.js";

export const LIMITS = {
  maxQty: 99, maxOrderCents: 500_000, ordersPerDay: 20, minPrice: 100, minPayCents: 50, refundDays: 7, autoConfirmDays: 7,
  coupons: 50, promos: 20, giftCards: 200, giftMax: 50_000, subsPerBuyer: 10, wishlist: 200, threadsOpenPerBuyer: 10, threadsOpenPerCompany: 3, threadMsgs: 20,
  images: 6, couponPct: [5, 50], couponFixed: [100, 50_000], promoPct: [5, 70], promoDays: 60, stalePayingMinutes: 30,
};
export const FEE_BP = { free: 300, plus: 200, pro: 100 };   // platform fee in basis points, by the Founder's BIZ plan
export const CATEGORIES = ["Food & drink", "Building", "Services", "Tools & gear", "Digital", "Art & design", "Other"];
const REPEAT = { weekly: "7 days", monthly: "1 month" };

// ---------- helpers ----------
const num = (v) => Math.floor(Number(v) || 0);
const intIn = (v, lo, hi, label) => {
  const n = Math.round(Number(v));
  if (!(n >= lo && n <= hi)) throw new HttpError(400, `${label} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}.`);
  return n;
};
const text = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
const upper = (v) => String(v || "").trim().toUpperCase().replace(/\s+/g, "");
const isUnique = (e) => e && (e.code === "23505" || /duplicate key|unique constraint/i.test(String(e.message || "")));

async function start(request, env, { write = false, key = "shop", link = false } = {}) {
  const sql = getDb(env);
  let who = await me(request, env, sql);
  if (link) who = linked(who);
  if (write) await rateLimit(env, "POLL_LIMITER", `bizc:${key}:${who.user.id}`);
  return { sql, who };
}

// Founder or Co-Founder of an active company. Returns the company row (id as Number) and whether this is the Founder.
async function runs(sql, who, id, needFounder = false) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${num(id)} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "That company isn't active.");
  const isFounder = Boolean(who.xuid) && c.owner_xuid === who.xuid;
  let leader = isFounder;
  if (!leader && who.xuid) { const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${who.xuid} AND role = 'cofounder'`; leader = Boolean(m); }
  if (!leader) throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  if (needFounder && !isFounder) throw new HttpError(403, "Only the Founder can do that.");
  return { ...c, id: Number(c.id), isFounder };
}
const isLeaderOf = async (sql, c, xuid) => {
  if (!xuid) return false;
  if (c.owner_xuid === xuid) return true;
  const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND role = 'cofounder'`;
  return Boolean(m);
};

async function teamUsers(sql, c) {
  const rows = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid
                          WHERE p.xuid = ${c.owner_xuid} OR p.xuid IN (SELECT xuid FROM company_members WHERE company_id = ${Number(c.id)} AND role = 'cofounder')`;
  return rows.map((r) => Number(r.id));
}
async function ping(env, ids, title, body, tag) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  if (!list.length) return;
  try { await notify(env, list, "business", { title, body, url: "/", tag }); } catch (e) { console.error("commerce notify failed", e?.message || e); }
}
const pingBuyer = (env, sale, title, body) => ping(env, [sale.buyer_user_id], title, body, `shop-${sale.id}`);
const logCo = (sql, id, actor, action, detail = "") => sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${Number(id)}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`.catch(() => {});

// ---------- prices (the only place a price is worked out) ----------
const feeFor = (cash, tier) => Math.round((cash * (typeof tier === "number" ? tier : (FEE_BP[tier] ?? FEE_BP.free))) / 10000);
// the seller's fee comes from the plans system (basis points); the tier table above is the fallback
const storeFeeBp = async (env, sql, xuid) => { try { const e = await getEntitlements(sql, { xuid, env }); if (Number.isFinite(e.storeFeePct)) return Math.round(e.storeFeePct * 100); } catch { /* fall back */ } return FEE_BP[await bizTier(env, sql, xuid)] ?? FEE_BP.free; };
export function priceOrder({ list, qty, promoPct = 0, coupon = null, giftBalance = 0, isGift = false, tier = "free" }) {
  const pct = isGift ? 0 : Math.max(0, Math.min(90, promoPct | 0));
  const unit = pct ? Math.round((list * (100 - pct)) / 100) : list;
  const subtotal = unit * qty;
  let couponCents = 0;
  if (coupon && !isGift) {
    couponCents = coupon.kind === "percent" ? Math.round((subtotal * coupon.value) / 100) : Math.min(coupon.value, subtotal);
    couponCents = Math.max(0, Math.min(couponCents, subtotal - Math.min(subtotal, LIMITS.minPayCents)));   // never below 50 cents after a coupon
  }
  const value = subtotal - couponCents;
  const credit = isGift ? 0 : Math.max(0, Math.min(Math.floor(giftBalance), value));
  const total = value - credit;   // cash from the buyer's balance
  const fee = feeFor(total, tier);
  return { list, pct, unit, qty, subtotal, couponCents, value, credit, total, fee, net: total - fee };
}

async function promoMap(sql, ids) {
  if (!ids.length) return new Map();
  const rows = await sql`SELECT pp.product_id, max(p.pct)::int AS pct FROM biz_promos p JOIN biz_promo_products pp ON pp.promo_id = p.id
                          WHERE p.active AND p.starts_at <= now() AND p.ends_at > now() AND pp.product_id = ANY(${ids}::bigint[]) GROUP BY pp.product_id`;
  return new Map(rows.map((r) => [Number(r.product_id), Number(r.pct)]));
}

async function loadProduct(sql, id) {
  const [p] = await sql`SELECT p.id, p.company_id, p.name, p.price_cents, p.note, COALESCE(m.kind, 'product') AS kind, COALESCE(m.category, '') AS category, COALESCE(m.description, '') AS description,
                               m.stock, COALESCE(m.low_at, 3) AS low_at, m.repeat_every, COALESCE(m.is_gift, false) AS is_gift, COALESCE(m.gift_cents, 0) AS gift_cents,
                               COALESCE(m.listed, true) AS listed, COALESCE(m.quotes, true) AS quotes
                          FROM company_products p LEFT JOIN biz_product_meta m ON m.product_id = p.id WHERE p.id = ${num(id)}`;
  if (!p) throw new HttpError(404, "That product isn't available.");
  return { ...p, id: Number(p.id), company_id: Number(p.company_id), price_cents: Number(p.price_cents), stock: p.stock == null ? null : Number(p.stock), gift_cents: Number(p.gift_cents) };
}

// Looks up a coupon code for this buyer and product. Throws a friendly message when it can't be used.
async function findCoupon(sql, companyId, code, buyerXuid, productId) {
  const c = upper(code);
  if (!c) return null;
  const [k] = await sql`SELECT * FROM biz_coupons WHERE company_id = ${companyId} AND code = ${c}`;
  if (!k || !k.active) throw new HttpError(400, "That coupon code isn't valid.");
  if (k.expires_at && new Date(k.expires_at) <= new Date()) throw new HttpError(400, "That coupon has expired.");
  if (k.max_uses != null && Number(k.used) >= Number(k.max_uses)) throw new HttpError(400, "That coupon has been used up.");
  if (k.product_id != null && Number(k.product_id) !== Number(productId)) throw new HttpError(400, "That coupon is for a different product.");
  if (k.for_xuid && k.for_xuid !== buyerXuid) throw new HttpError(400, "That coupon was made for someone else.");
  if (buyerXuid) { const [u] = await sql`SELECT 1 AS x FROM biz_coupon_uses WHERE coupon_id = ${Number(k.id)} AND buyer_xuid = ${buyerXuid}`; if (u) throw new HttpError(400, "You've already used that coupon."); }
  return { id: Number(k.id), code: k.code, kind: k.kind, value: Number(k.value) };
}
async function findGift(sql, companyId, code) {
  const c = String(code || "").trim().toUpperCase();
  if (!c) return null;
  const [g] = await sql`SELECT id, balance_cents, status FROM biz_gift_cards WHERE company_id = ${companyId} AND code = ${c}`;
  if (!g || g.status !== "active") throw new HttpError(400, "That gift card code isn't valid for this store.");
  if (Number(g.balance_cents) <= 0) throw new HttpError(400, "That gift card has no balance left.");
  return { id: Number(g.id), balance: Number(g.balance_cents) };
}

// Everything about one prospective order, worked out from the database. `soft` returns a coupon/gift problem as text instead of throwing.
async function buildQuote(env, sql, who, body, { soft = false } = {}) {
  const p = await loadProduct(sql, body.productId);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${p.company_id}`;
  if (!c || c.status !== "active") throw new HttpError(404, "That store isn't open.");
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That store isn't open.");
  const qty = intIn(body.qty ?? 1, 1, LIMITS.maxQty, "Quantity");
  const problems = [];
  // pay-what-you-want and limited editions (set up in the monetize module)
  const rules = await priceRules(sql, p.id);
  if (rules.soldOut) problems.push("This limited edition is sold out.");
  else if (rules.limited && qty > 1) problems.push("Limited editions are one per order.");
  else if (rules.limited && qty > rules.limited.left) problems.push(`Only ${rules.limited.left} left.`);
  if (rules.pwyw) { try { p.price_cents = resolvePrice(rules, p.price_cents, body.offerCents); } catch (e) { if (!(e instanceof HttpError)) throw e; problems.push(e.message); } }
  if (!p.listed) problems.push("This item isn't for sale right now.");
  if (p.price_cents < LIMITS.minPrice) problems.push("This item isn't for sale right now.");
  if (p.stock != null && p.stock <= 0) problems.push("Sold out.");
  else if (p.stock != null && p.stock < qty) problems.push(`Only ${p.stock} left.`);
  if (c.frozen_at) problems.push("This store is paused by staff.");
  if (c.sales_stopped_at) problems.push("This store can't sell right now: the company has an overdue filing.");
  if (who.xuid && (await isLeaderOf(sql, c, who.xuid))) problems.push("You run this company, so you can't buy from it.");
  const promo = (await promoMap(sql, [p.id])).get(p.id) || 0;
  let coupon = null, couponError = "", gift = null, giftError = "";
  try { coupon = await findCoupon(sql, p.company_id, body.coupon, who.xuid, p.id); if (coupon && p.is_gift) { coupon = null; couponError = "Coupons don't work on gift cards."; } } catch (e) { if (!soft || !(e instanceof HttpError)) throw e; couponError = e.message; }
  try { gift = await findGift(sql, p.company_id, body.giftCode); if (gift && p.is_gift) { gift = null; giftError = "Gift cards can't pay for gift cards."; } } catch (e) { if (!soft || !(e instanceof HttpError)) throw e; giftError = e.message; }
  const tier = await storeFeeBp(env, sql, c.owner_xuid);
  const price = priceOrder({ list: p.price_cents, qty, promoPct: promo, coupon, giftBalance: gift?.balance || 0, isGift: p.is_gift, tier });
  if (price.value > LIMITS.maxOrderCents) problems.push(`One order can be at most ${dollars(LIMITS.maxOrderCents)}. Lower the quantity.`);
  return { p, c, coupon, gift, couponError, giftError, price, problems, tier };
}
const quoteShape = (q) => ({
  productId: q.p.id, name: q.p.name, company: q.c.name, companyId: Number(q.c.id), ticker: q.c.ticker, qty: q.price.qty, kind: q.p.kind,
  list: q.price.list, salePct: q.price.pct, unit: q.price.unit, subtotal: q.price.subtotal, coupon: q.coupon ? { code: q.coupon.code, off: q.price.couponCents } : null,
  credit: q.price.credit, total: q.price.total, couponError: q.couponError, giftError: q.giftError, problems: q.problems, isGift: q.p.is_gift,
});

// ---------- reservations: every claim and its release is one guarded statement ----------
async function releaseSale(sql, saleId) {
  const r = await sql`
    WITH f AS (UPDATE biz_sales SET status = 'failed' WHERE id = ${saleId} AND status = 'paying'
               RETURNING id, product_id, qty, r_stock, r_coupon, r_credit, gift_card_id, coupon_id, buyer_xuid),
    a AS (UPDATE biz_product_meta m SET stock = m.stock + f.qty FROM f WHERE f.r_stock AND m.product_id = f.product_id AND m.stock IS NOT NULL RETURNING 1),
    b AS (UPDATE biz_coupons k SET used = GREATEST(k.used - 1, 0) FROM f WHERE f.r_coupon AND k.id = f.coupon_id RETURNING 1),
    d AS (DELETE FROM biz_coupon_uses u USING f WHERE f.r_coupon AND u.coupon_id = f.coupon_id AND u.buyer_xuid = f.buyer_xuid RETURNING 1),
    g AS (UPDATE biz_gift_cards k SET balance_cents = k.balance_cents + f.r_credit FROM f WHERE f.r_credit > 0 AND k.id = f.gift_card_id RETURNING 1)
    SELECT count(*)::int AS n FROM f`;
  return Boolean(r[0]?.n);
}

async function ensureMeta(sql, productId) { await sql`INSERT INTO biz_product_meta (product_id) VALUES (${productId}::bigint) ON CONFLICT DO NOTHING`; }

class PriceChanged extends HttpError {}

// The whole purchase. `via` = { subId } for a repeat order. Throws HttpError; an offline server leaves nothing behind.
// claims a limited-edition number before any money moves and gives it back if the order fails
export async function placeOrder(env, sql, who, body, via = {}) {
  const rules = await priceRules(sql, Number(body.productId));
  let ed = null;
  if (rules.limited) ed = await claimEdition(sql, Number(body.productId), who.xuid, { buyerName: who.name });
  try {
    const r = await placeOrderInner(env, sql, who, body, via);
    if (ed && r?.saleId) await sql`UPDATE biz_edition_claims SET ref = ${String(r.saleId)}::text WHERE product_id = ${Number(body.productId)}::bigint AND edition_no = ${ed.edition}::int AND buyer_xuid = ${who.xuid}::text`.catch(() => {});
    if (r && ed) r.edition = ed.label;
    return r;
  } catch (e) {
    if (ed) await releaseEdition(sql, Number(body.productId), ed.edition, who.xuid).catch(() => {});
    throw e;
  }
}
async function placeOrderInner(env, sql, who, body, via = {}) {
  const q = await buildQuote(env, sql, who, body);
  if (q.problems.length) throw new HttpError(409, q.problems[0]);
  const { p, c, price } = q;
  if (q.couponError && body.coupon) throw new HttpError(400, q.couponError);   // a code the buyer typed but that can't apply: never pay without it silently
  if (q.giftError && body.giftCode) throw new HttpError(400, q.giftError);
  if (body.expectTotal != null && Number(body.expectTotal) !== price.total) throw new PriceChanged(409, "The price changed while you were looking. Please check the new total.", { quote: quoteShape(q) });
  salesOpen(await loadActive(sql, p.company_id));   // a frozen company, or one with an overdue filing, can't sell
  await ensureMeta(sql, p.id);
  const note = await text(sql, body.note, 200, "Note");
  // 1. the order itself, as a 'paying' reservation, with the daily cap checked in the same statement
  const ins = await sql`
    INSERT INTO biz_sales (company_id, product_id, buyer_xuid, buyer_name, buyer_user_id, seller_xuid, seller_name, product_name, product_note, kind, is_gift, qty, list_cents, unit_cents, sale_pct,
                           coupon_id, coupon_code, coupon_cents, subtotal_cents, gift_card_id, credit_cents, total_cents, fee_cents, net_cents, status, note, sub_id)
    SELECT ${p.company_id}::bigint, ${p.id}::bigint, ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, ${c.owner_xuid}::text, ${c.owner_name}::text, ${p.name}::text, ${p.note || ""}::text, ${p.kind}::text, ${p.is_gift}::boolean,
           ${price.qty}::int, ${price.list}::bigint, ${price.unit}::bigint, ${price.pct}::int, ${q.coupon?.id ?? null}::bigint, ${q.coupon?.code ?? ""}::text, ${price.couponCents}::bigint, ${price.subtotal}::bigint,
           ${q.gift?.id ?? null}::bigint, ${price.credit}::bigint, ${price.total}::bigint, ${price.fee}::bigint, ${price.net}::bigint, 'paying', ${note}::text, ${via.subId ?? null}::bigint
     WHERE (SELECT count(*) FROM biz_sales WHERE buyer_xuid = ${who.xuid} AND created_at > now() - interval '1 day' AND status <> 'failed') < ${LIMITS.ordersPerDay}
    RETURNING id`;
  if (!ins.length) throw new HttpError(429, `You can place up to ${LIMITS.ordersPerDay} orders a day. Try again tomorrow.`);
  const saleId = Number(ins[0].id);
  const abort = async (e) => { await releaseSale(sql, saleId).catch(() => {}); throw e; };
  try {
    // 2. coupon use (the unique key makes "one per buyer" hold even for two taps at once)
    if (q.coupon) {
      let r;
      try {
        r = await sql`
          WITH k AS (UPDATE biz_coupons SET used = used + 1 WHERE id = ${q.coupon.id} AND active AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR used < max_uses) RETURNING id),
          u AS (INSERT INTO biz_coupon_uses (coupon_id, buyer_xuid, sale_id) SELECT id, ${who.xuid}::text, ${saleId}::bigint FROM k RETURNING coupon_id)
          UPDATE biz_sales SET r_coupon = true WHERE id = ${saleId} AND status = 'paying' AND EXISTS (SELECT 1 FROM u) RETURNING id`;
      } catch (e) { if (isUnique(e)) throw new HttpError(400, "You've already used that coupon."); throw e; }
      if (!r.length) throw new HttpError(400, "That coupon has just been used up.");
    }
    // 3. stock
    const st = await sql`
      WITH s AS (UPDATE biz_product_meta SET stock = stock - ${price.qty}::int WHERE product_id = ${p.id} AND (stock IS NULL OR stock >= ${price.qty}::int)
                    AND EXISTS (SELECT 1 FROM biz_sales WHERE id = ${saleId} AND status = 'paying') RETURNING stock, low_at, low_notified),
      f AS (UPDATE biz_sales SET r_stock = true WHERE id = ${saleId} AND status = 'paying' AND EXISTS (SELECT 1 FROM s WHERE stock IS NOT NULL) RETURNING id)
      SELECT (SELECT count(*) FROM s)::int AS ok, (SELECT stock FROM s) AS stock, (SELECT low_at FROM s) AS low_at, (SELECT low_notified FROM s) AS low_notified`;
    if (!st[0]?.ok) throw new HttpError(409, "Someone else just bought the last one. It's sold out.");
    if (st[0].stock != null && !st[0].low_notified && Number(st[0].stock) <= Number(st[0].low_at)) {
      const low = await sql`UPDATE biz_product_meta SET low_notified = true WHERE product_id = ${p.id} AND NOT low_notified AND stock IS NOT NULL AND stock <= low_at RETURNING stock`;
      if (low.length) await ping(env, await teamUsers(sql, c), Number(low[0].stock) === 0 ? `${p.name} is sold out` : `${p.name} is running low`, `${Number(low[0].stock)} left in stock.`, `shop-low-${p.id}`);
    }
    // 4. store credit
    if (price.credit > 0) {
      const g = await sql`
        WITH g AS (UPDATE biz_gift_cards SET balance_cents = balance_cents - ${price.credit}::bigint, last_used_at = now() WHERE id = ${q.gift.id} AND status = 'active' AND balance_cents >= ${price.credit}::bigint RETURNING id)
        UPDATE biz_sales SET r_credit = ${price.credit}::bigint WHERE id = ${saleId} AND status = 'paying' AND EXISTS (SELECT 1 FROM g) RETURNING id`;
      if (!g.length) throw new HttpError(409, "The gift card balance changed. Please check the total again.");
    }
    // 5. the money (only the part that isn't covered by store credit)
    if (price.total > 0) await debit(env, who.xuid, price.total, `${c.ticker}: ${p.name}${price.qty > 1 ? ` x${price.qty}` : ""}`);
  } catch (e) { await abort(e); }
  // 6. paid: the status change and the payout are ONE statement, so the Founder is paid exactly once
  const reason = `Store sale: ${p.name} (${c.ticker}) to ${who.name}`.slice(0, 120);
  const paid = await sql`
    WITH u AS (UPDATE biz_sales SET status = 'paid', paid_at = now() WHERE id = ${saleId} AND status = 'paying' RETURNING id, net_cents, seller_xuid, seller_name),
    r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, net_cents, ${reason}::text FROM u WHERE net_cents > 0 RETURNING 1)
    SELECT count(*)::int AS n FROM u`;
  if (!paid[0]?.n) {   // the reservation was cancelled under us: the buyer must not lose money
    if (price.total > 0) { await sql`INSERT INTO game_rewards (xuid, name, cents, reason) VALUES (${who.xuid}, ${who.name}, ${price.total}::bigint, ${"Store refund: " + p.name})`; await sendRewards(env, sql).catch(() => {}); }
    throw new HttpError(409, "That order timed out. Your money is on its way back.");
  }
  await sendRewards(env, sql).catch(() => {});
  const [sale] = await sql`SELECT * FROM biz_sales WHERE id = ${saleId}`;
  // gift cards are digital: the code is made right away and the order is delivered
  if (p.is_gift) await issueGiftForSale(sql, sale).catch((e) => console.error("gift card issue failed", e?.message || e));
  let subscribed = false;
  if (via.subId == null && body.repeat && p.repeat_every && REPEAT[p.repeat_every]) subscribed = await makeSub(sql, who, p, price.qty).catch(() => false);
  await logCo(sql, c.id, who.name, "store sale", `${p.name} x${price.qty}: ${dollars(price.total + price.credit)}`);
  await ping(env, await teamUsers(sql, c), `New order: ${p.name}${price.qty > 1 ? ` x${price.qty}` : ""}`, `${who.name} paid ${dollars(price.total + price.credit)}.`, `shop-new-${saleId}`);
  creditAffiliate(env, sql, { buyerXuid: who.xuid, buyerName: who.name, cents: price.total, kind: "store", refId: String(saleId) }).catch(() => {});
  const [fresh] = await sql`SELECT * FROM biz_sales WHERE id = ${saleId}`;
  return { ok: true, saleId, subscribed, message: p.is_gift ? "Gift card ready. Find the code in My purchases." : `Thanks! You paid ${dollars(price.total)}${price.credit ? ` plus ${dollars(price.credit)} store credit` : ""}.`, sale: saleShape(fresh, "buyer") };
}

function newCode(prefix = "GC") {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const s = [...bytes].map((b) => A[b % A.length]).join("");
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4)}`;
}
async function issueGiftForSale(sql, sale) {
  const [meta] = await sql`SELECT gift_cents FROM biz_product_meta WHERE product_id = ${Number(sale.product_id)}`;
  const face = Number(meta?.gift_cents || 0) * Number(sale.qty);
  if (!(face > 0)) return;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try {
      const r = await sql`
        WITH g AS (INSERT INTO biz_gift_cards (company_id, code, initial_cents, balance_cents, sale_id, issued_by, note) VALUES (${Number(sale.company_id)}::bigint, ${code}::text, ${face}::bigint, ${face}::bigint, ${Number(sale.id)}::bigint, ${sale.buyer_name}::text, 'Bought in the store')
                   ON CONFLICT DO NOTHING RETURNING id, code),
        u AS (UPDATE biz_sales SET status = 'delivered', delivered_at = now(), delivery_note = 'Gift card code: ' || (SELECT code FROM g) WHERE id = ${Number(sale.id)} AND status = 'paid' AND EXISTS (SELECT 1 FROM g) RETURNING id)
        SELECT (SELECT count(*) FROM g)::int AS n`;
      if (r[0]?.n) return;
      const [have] = await sql`SELECT 1 AS x FROM biz_gift_cards WHERE sale_id = ${Number(sale.id)}`;
      if (have) return;
    } catch (e) { if (!isUnique(e)) throw e; }
  }
}
async function makeSub(sql, who, p, qty) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_subs WHERE buyer_xuid = ${who.xuid} AND status <> 'cancelled'`;
  if (n >= LIMITS.subsPerBuyer) return false;
  const r = await sql`INSERT INTO biz_subs (company_id, product_id, buyer_xuid, buyer_name, buyer_user_id, every, qty, next_at)
                      VALUES (${p.company_id}::bigint, ${p.id}::bigint, ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, ${p.repeat_every}::text, ${qty}::int,
                              now() + ${REPEAT[p.repeat_every]}::interval) ON CONFLICT DO NOTHING RETURNING id`;
  return r.length > 0;
}

// ---------- refunds ----------
// Full refund of an order: the Founder is debited what they were paid, the buyer gets everything they paid in cash (the platform fee comes back
// too), store credit goes back on the gift card and the stock returns. Claim first (one statement), then the debit, then ONE closing statement.
export async function refundSale(env, sql, saleId, { by, force = false, resolution = "" }) {
  const claim = await sql`UPDATE biz_sales SET refund_from = status, status = 'refunding'
                           WHERE id = ${saleId} AND status IN ('paid', 'delivered') AND (${force}::boolean OR paid_at > now() - ${`${LIMITS.refundDays} days`}::interval) RETURNING *`;
  if (!claim.length) throw new HttpError(409, "This order can't be refunded any more (it was refunded already, or it's older than 7 days).");
  const s = claim[0];
  const undo = async () => {
    await sql`UPDATE biz_sales SET status = refund_from, refund_from = NULL WHERE id = ${saleId} AND status = 'refunding'`.catch(() => {});
    if (s.is_gift) await sql`UPDATE biz_gift_cards SET status = 'active', balance_cents = initial_cents WHERE sale_id = ${saleId} AND status = 'void'`.catch(() => {});
  };
  try {
    if (s.is_gift) {
      const v = await sql`UPDATE biz_gift_cards SET status = 'void', balance_cents = 0 WHERE sale_id = ${saleId} AND status = 'active' AND balance_cents = initial_cents RETURNING id`;
      const [had] = await sql`SELECT 1 AS x FROM biz_gift_cards WHERE sale_id = ${saleId}`;
      if (had && !v.length) throw new HttpError(409, "The gift card from this order was already (partly) spent, so it can't be refunded.");
    }
    if (Number(s.net_cents) > 0) await debit(env, s.seller_xuid, Number(s.net_cents), `Refund of order #${saleId}`);
  } catch (e) { await undo(); throw e; }
  const reason = `Store refund: ${s.product_name} (order #${saleId})`.slice(0, 120);
  const done = await sql`
    WITH f AS (UPDATE biz_sales SET status = 'refunded', refunded_at = now(), refund_by = ${by}::text, refund_state = 'none', refund_from = NULL,
                      dispute = CASE WHEN dispute = 'open' THEN 'resolved' ELSE dispute END, resolution = CASE WHEN ${resolution}::text <> '' THEN ${resolution}::text ELSE resolution END
                WHERE id = ${saleId} AND status = 'refunding' RETURNING id, buyer_xuid, buyer_name, total_cents, product_id, qty, r_stock, gift_card_id, credit_cents),
    rw AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT buyer_xuid, buyer_name, total_cents, ${reason}::text FROM f WHERE total_cents > 0 RETURNING 1),
    st AS (UPDATE biz_product_meta m SET stock = m.stock + f.qty FROM f WHERE f.r_stock AND m.product_id = f.product_id AND m.stock IS NOT NULL RETURNING 1),
    gc AS (UPDATE biz_gift_cards k SET balance_cents = k.balance_cents + f.credit_cents FROM f WHERE f.credit_cents > 0 AND k.id = f.gift_card_id RETURNING 1)
    SELECT count(*)::int AS n FROM f`;
  if (!done[0]?.n) {   // cannot normally happen; the seller was debited, so put it back
    if (Number(s.net_cents) > 0) await sql`INSERT INTO game_rewards (xuid, name, cents, reason) VALUES (${s.seller_xuid}, ${s.seller_name}, ${Number(s.net_cents)}::bigint, ${"Store refund reversed: order #" + saleId})`;
    await sendRewards(env, sql).catch(() => {});
    throw new HttpError(409, "That refund was already handled.");
  }
  await sendRewards(env, sql).catch(() => {});
  return s;
}

// ---------- shapes ----------
const WINDOW = LIMITS.refundDays * 864e5;
function saleShape(s, side) {
  const paidAt = s.paid_at ? new Date(s.paid_at).getTime() : 0;
  const inWindow = paidAt && Date.now() - paidAt < WINDOW;
  const live = s.status === "paid" || s.status === "delivered";
  const out = {
    id: Number(s.id), companyId: Number(s.company_id), productId: s.product_id == null ? null : Number(s.product_id), name: s.product_name, note: s.product_note, kind: s.kind, qty: Number(s.qty),
    unit: Number(s.unit_cents), list: Number(s.list_cents), salePct: Number(s.sale_pct), coupon: s.coupon_code || "", couponOff: Number(s.coupon_cents), subtotal: Number(s.subtotal_cents),
    credit: Number(s.credit_cents), total: Number(s.total_cents), fee: Number(s.fee_cents), net: Number(s.net_cents), status: s.status, refundState: s.refund_state, dispute: s.dispute,
    buyer: s.buyer_name, seller: s.seller_name, company: s.company_name || "", ticker: s.ticker || "", emoji: s.emoji || "", note_from_buyer: s.note || "", deliveryNote: s.delivery_note || "", isGift: s.is_gift,
    createdAt: s.created_at, paidAt: s.paid_at, deliveredAt: s.delivered_at, confirmedAt: s.confirmed_at, refundedAt: s.refunded_at, refundBy: s.refund_by || "", resolution: s.resolution || "",
    refundReason: s.refund_reason || "", disputeNote: s.dispute_note || "", reviewed: Boolean(s.reviewed),
  };
  if (side === "buyer") {
    out.can = {
      confirm: s.status === "delivered" && !s.confirmed_at && s.refund_state !== "requested" && s.dispute === "none",
      requestRefund: live && inWindow && !s.confirmed_at && s.refund_state === "none" && s.dispute === "none" && !s.is_gift,
      cancelRefund: live && s.refund_state === "requested",
      dispute: live && s.dispute === "none" && s.refund_state !== "requested",
      review: live && !s.reviewed && s.product_id != null,
      reorder: s.product_id != null && !s.is_gift,
    };
  } else {
    out.can = {
      deliver: s.status === "paid" && !s.is_gift,
      refund: live && inWindow,
      answerRefund: live && s.refund_state === "requested",
      dispute: live && s.dispute === "none",
    };
  }
  return out;
}

// =====================================================================================================================
// STOREFRONT (public)
const CARD_SQL = (sql, { cid, q, category, min, max, sale, sort, limit: lim, offset, xuid, ids }) => sql`
  SELECT * FROM (
    SELECT p.id, p.name, p.price_cents, p.note, c.id AS cid, c.name AS cname, c.ticker, c.emoji, c.cover, c.accent, COALESCE(m.kind, 'product') AS kind, COALESCE(m.category, '') AS category, m.stock, COALESCE(m.is_gift, false) AS is_gift,
           COALESCE(m.repeat_every, '') AS repeat_every,
           (SELECT image_id FROM biz_product_media WHERE product_id = p.id ORDER BY position, image_id LIMIT 1) AS img,
           CASE WHEN COALESCE(m.is_gift, false) THEN 0 ELSE COALESCE((SELECT max(pr.pct) FROM biz_promos pr JOIN biz_promo_products pp ON pp.promo_id = pr.id WHERE pp.product_id = p.id AND pr.active AND pr.starts_at <= now() AND pr.ends_at > now()), 0) END AS promo_pct,
           (SELECT avg(rating)::float FROM biz_product_reviews r WHERE r.product_id = p.id) AS rating, (SELECT count(*)::int FROM biz_product_reviews r WHERE r.product_id = p.id) AS rcount,
           (SELECT count(*)::int FROM biz_sales s WHERE s.product_id = p.id AND s.status IN ('paid', 'delivered') AND s.paid_at > now() - interval '30 days') AS sold30,
           (SELECT count(*)::int FROM biz_wishlist w WHERE w.product_id = p.id) AS hearts,
           EXISTS (SELECT 1 FROM biz_wishlist w WHERE w.product_id = p.id AND w.xuid = ${xuid}) AS hearted
      FROM company_products p JOIN companies c ON c.id = p.company_id LEFT JOIN biz_product_meta m ON m.product_id = p.id
     WHERE c.status = 'active' AND c.frozen_at IS NULL AND c.sales_stopped_at IS NULL AND COALESCE(m.listed, true) AND p.price_cents >= ${LIMITS.minPrice}
       AND (${cid}::bigint = 0 OR c.id = ${cid}::bigint) AND (${cid}::bigint <> 0 OR c.visibility = 'public')
       AND (${ids === null}::boolean OR p.id = ANY(${ids || []}::bigint[]))
       AND (${q}::text = '' OR p.name ILIKE '%' || ${q}::text || '%' OR c.name ILIKE '%' || ${q}::text || '%' OR COALESCE(m.description, '') ILIKE '%' || ${q}::text || '%')
       AND (${category}::text = '' OR COALESCE(m.category, '') = ${category}::text)
  ) x
  WHERE (${sale}::boolean = false OR promo_pct > 0)
    AND (CASE WHEN promo_pct > 0 THEN round(price_cents * (100 - promo_pct) / 100.0) ELSE price_cents END) >= ${min}::bigint
    AND (CASE WHEN promo_pct > 0 THEN round(price_cents * (100 - promo_pct) / 100.0) ELSE price_cents END) <= ${max}::bigint
  ORDER BY CASE WHEN ${sort} = 'popular' THEN sold30 * 3 + hearts END DESC NULLS LAST,
           CASE WHEN ${sort} = 'sale' THEN promo_pct END DESC NULLS LAST,
           CASE WHEN ${sort} = 'price_asc' THEN price_cents END ASC NULLS LAST,
           CASE WHEN ${sort} = 'price_desc' THEN price_cents END DESC NULLS LAST,
           id DESC
  LIMIT ${lim}::int OFFSET ${offset}::int`;

function cardShape(r) {
  const price = Number(r.price_cents), pct = Number(r.promo_pct || 0);
  const stock = r.stock == null ? null : Number(r.stock);
  return {
    id: Number(r.id), name: r.name, note: r.note || "", kind: r.kind, category: r.category, price, salePct: pct, salePrice: pct ? Math.round((price * (100 - pct)) / 100) : null,
    image: r.img ? `/api/biz/images/${Number(r.img)}` : null, soldOut: stock !== null && stock <= 0, lowStock: stock !== null && stock > 0 && stock <= 5 ? stock : null, isGift: r.is_gift, repeat: r.repeat_every || "",
    rating: r.rating == null ? 0 : Math.round(Number(r.rating) * 10) / 10, reviews: Number(r.rcount || 0), hearts: Number(r.hearts || 0), hearted: Boolean(r.hearted), sold30: Number(r.sold30 || 0),
    company: { id: Number(r.cid), name: r.cname, ticker: r.ticker, emoji: r.emoji || "", cover: r.cover || "", accent: r.accent || "" },
  };
}

// GET /api/biz/shop?q=&category=&min=&max=&sale=1&sort=popular|new|price_asc|price_desc|sale&offset=
export async function shopFeed(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const sp = url.searchParams;
  const sort = ["popular", "new", "price_asc", "price_desc", "sale"].includes(sp.get("sort")) ? sp.get("sort") : "popular";
  const category = CATEGORIES.includes(sp.get("category")) ? sp.get("category") : "";
  const rows = await CARD_SQL(sql, {
    cid: 0, q: String(sp.get("q") || "").trim().slice(0, 40).replace(/[%_\\]/g, " "), category, min: Math.max(0, num(sp.get("min")) * 100), max: sp.get("max") ? Math.max(0, num(sp.get("max")) * 100) : 100_000_000_000,
    sale: sp.get("sale") === "1", sort, limit: 25, offset: Math.max(0, Math.min(2000, num(sp.get("offset")))), xuid: who.xuid || "", ids: null,
  });
  return json({ ok: true, categories: CATEGORIES, products: rows.slice(0, 24).map(cardShape), more: rows.length > 24 });
}

// GET /api/biz/store/:cid  the public store view of one company
export async function storeView(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const cid = num(params.cid);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${cid} AND status = 'active'`;
  if (!c || !(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That store isn't open.");
  const rows = await CARD_SQL(sql, { cid, q: "", category: "", min: 0, max: 100_000_000_000, sale: false, sort: "popular", limit: 100, offset: 0, xuid: who.xuid || "", ids: null });
  const [st] = await sql`SELECT (SELECT count(*)::int FROM biz_sales WHERE company_id = ${cid} AND status IN ('paid', 'delivered')) AS sold,
                                (SELECT avg(rating)::float FROM biz_product_reviews WHERE company_id = ${cid}) AS rating, (SELECT count(*)::int FROM biz_product_reviews WHERE company_id = ${cid}) AS rcount`;
  const leader = await isLeaderOf(sql, c, who.xuid);
  const sales = await sql`SELECT p.name, p.pct, p.ends_at FROM biz_promos p WHERE p.company_id = ${cid} AND p.active AND p.starts_at <= now() AND p.ends_at > now() ORDER BY p.ends_at LIMIT 3`;
  return json({
    ok: true, canBuy: Boolean(who.xuid) && !leader && !c.frozen_at && !c.sales_stopped_at, frozen: Boolean(c.frozen_at), isTeam: leader, linked: Boolean(who.xuid),
    company: { id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "", tagline: c.tagline || "", cover: c.cover || "", accent: c.accent || "", description: c.description || "", founder: c.owner_name },
    stats: { sold: Number(st.sold), rating: st.rating == null ? 0 : Math.round(st.rating * 10) / 10, reviews: Number(st.rcount) },
    sales: sales.map((s) => ({ name: s.name, pct: Number(s.pct), endsAt: s.ends_at })), categories: CATEGORIES,
    products: rows.map(cardShape),
  });
}

// GET /api/biz/shop/product/:pid
export async function productView(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const p = await loadProduct(sql, params.pid);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${p.company_id} AND status = 'active'`;
  const leader = c ? await isLeaderOf(sql, c, who.xuid) : false;
  if (!c || !(await canSee(sql, c, who.xuid)) || (!p.listed && !leader)) throw new HttpError(404, "That product isn't available.");
  const [card] = await CARD_SQL(sql, { cid: p.company_id, q: "", category: "", min: 0, max: 100_000_000_000, sale: false, sort: "new", limit: 1, offset: 0, xuid: who.xuid || "", ids: [p.id] });
  const [images, reviews, buyer] = await Promise.all([
    sql`SELECT image_id FROM biz_product_media WHERE product_id = ${p.id} ORDER BY position, image_id`,
    sql`SELECT id, buyer_name, rating, body, reply, replied_at, created_at, buyer_xuid FROM biz_product_reviews WHERE product_id = ${p.id} ORDER BY id DESC LIMIT 30`,
    who.xuid ? sql`SELECT (SELECT count(*)::int FROM biz_sales WHERE product_id = ${p.id} AND buyer_xuid = ${who.xuid} AND status IN ('paid', 'delivered')) AS bought,
                          (SELECT count(*)::int FROM biz_product_reviews WHERE product_id = ${p.id} AND buyer_xuid = ${who.xuid}) AS reviewed,
                          (SELECT status FROM biz_subs WHERE product_id = ${p.id} AND buyer_xuid = ${who.xuid} AND status <> 'cancelled') AS sub` : [{ bought: 0, reviewed: 0, sub: null }],
  ]);
  const base = card ? cardShape(card) : null;
  const promoEnds = base?.salePct ? (await sql`SELECT min(pr.ends_at) AS e FROM biz_promos pr JOIN biz_promo_products pp ON pp.promo_id = pr.id WHERE pp.product_id = ${p.id} AND pr.active AND pr.starts_at <= now() AND pr.ends_at > now()`)[0]?.e : null;
  return json({
    ok: true, product: { ...(base || {}), id: p.id, name: p.name, price: p.price_cents, note: p.note, kind: p.kind, category: p.category, description: p.description, repeat: p.repeat_every || "", quotes: p.quotes, listed: p.listed,
      stock: p.stock != null && p.stock <= 10 ? p.stock : null, inStock: p.stock == null || p.stock > 0, saleEnds: promoEnds, giftValue: p.is_gift ? p.gift_cents : 0 },
    company: { id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "" },
    images: images.map((i) => `/api/biz/images/${Number(i.image_id)}`),
    reviews: reviews.map((r) => ({ id: Number(r.id), name: r.buyer_name, rating: r.rating, body: r.body, reply: r.reply, repliedAt: r.replied_at, at: r.created_at, mine: Boolean(who.xuid) && r.buyer_xuid === who.xuid })),
    canBuy: Boolean(who.xuid) && !leader && !c.frozen_at && !c.sales_stopped_at && p.listed, isTeam: leader, linked: Boolean(who.xuid),
    canReview: Number(buyer[0].bought) > 0 && !Number(buyer[0].reviewed), sub: buyer[0].sub || null,
  });
}

// POST /api/biz/shop/quote { productId, qty, coupon, giftCode }: the exact amount, before anything is paid
export async function quoteRoute(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "quote" });
  const body = await readJson(request);
  const q = await buildQuote(env, sql, who, body, { soft: true });
  return json({ ok: true, quote: quoteShape(q), balance: who.balance, canAfford: who.balance == null ? null : who.balance >= q.price.total });
}

// POST /api/biz/shop/buy { productId, qty, coupon, giftCode, expectTotal, repeat, note }
export async function buyRoute(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "buy", link: true });
  const body = await readJson(request);
  const r = await placeOrder(env, sql, who, body);
  return json({ ok: true, ...r });
}

// POST /api/biz/shop/gift-balance { companyId, code }
export async function giftBalance(request, env) {
  const { sql } = await start(request, env, { write: true, key: "gbal" });
  const body = await readJson(request);
  const g = await findGift(sql, num(body.companyId), body.code);
  return json({ ok: true, balance: g?.balance || 0 });
}

// ---------- wishlist ----------
export async function wishToggle(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "wish", link: true });
  const body = await readJson(request);
  const pid = num(body.productId);
  if (body.on === false) { await sql`DELETE FROM biz_wishlist WHERE xuid = ${who.xuid} AND product_id = ${pid}`; return json({ ok: true, on: false }); }
  const [p] = await sql`SELECT 1 AS x FROM company_products WHERE id = ${pid}`;
  if (!p) throw new HttpError(404, "That product isn't available.");
  const r = await sql`INSERT INTO biz_wishlist (xuid, product_id) SELECT ${who.xuid}::text, ${pid}::bigint WHERE (SELECT count(*) FROM biz_wishlist WHERE xuid = ${who.xuid}) < ${LIMITS.wishlist} ON CONFLICT DO NOTHING RETURNING product_id`;
  if (!r.length) { const [has] = await sql`SELECT 1 AS x FROM biz_wishlist WHERE xuid = ${who.xuid} AND product_id = ${pid}`; if (!has) throw new HttpError(400, `Your wishlist can hold ${LIMITS.wishlist} items.`); }
  return json({ ok: true, on: true });
}
export async function wishList(request, env) {
  const { sql, who } = await start(request, env);
  if (!who.xuid) return json({ ok: true, products: [] });
  const ids = (await sql`SELECT product_id FROM biz_wishlist WHERE xuid = ${who.xuid} ORDER BY created_at DESC LIMIT 200`).map((r) => Number(r.product_id));
  if (!ids.length) return json({ ok: true, products: [] });
  const rows = await CARD_SQL(sql, { cid: 0, q: "", category: "", min: 0, max: 100_000_000_000, sale: false, sort: "new", limit: 100, offset: 0, xuid: who.xuid, ids });
  return json({ ok: true, products: rows.map(cardShape) });
}

// ---------- reviews ----------
// POST /api/biz/shop/review { productId, rating, body }  (verified buyers, one per product)
export async function reviewAdd(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "rev", link: true });
  const body = await readJson(request);
  const p = await loadProduct(sql, body.productId);
  const rating = intIn(body.rating, 1, 5, "Rating");
  const t = await text(sql, body.body, 300, "Review");
  const r = await sql`
    INSERT INTO biz_product_reviews (product_id, company_id, buyer_xuid, buyer_name, rating, body)
    SELECT ${p.id}::bigint, ${p.company_id}::bigint, ${who.xuid}::text, ${who.name}::text, ${rating}::int, ${t}::text
     WHERE EXISTS (SELECT 1 FROM biz_sales WHERE product_id = ${p.id} AND buyer_xuid = ${who.xuid} AND status IN ('paid', 'delivered'))
    ON CONFLICT (product_id, buyer_xuid) DO NOTHING RETURNING id`;
  if (!r.length) {
    const [had] = await sql`SELECT 1 AS x FROM biz_product_reviews WHERE product_id = ${p.id} AND buyer_xuid = ${who.xuid}`;
    throw new HttpError(409, had ? "You've already reviewed this product." : "Only people who bought this can review it.");
  }
  const [c] = await sql`SELECT * FROM companies WHERE id = ${p.company_id}`;
  await ping(env, await teamUsers(sql, c), `New ${rating}-star review`, `${who.name} reviewed ${p.name}.`, `shop-rev-${r[0].id}`);
  return json({ ok: true, message: "Thanks for your review." });
}
// POST /api/biz/commerce/:cid/reviews/:rid/reply { body }  (the company answers once)
export async function reviewReply(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "revr", link: true });
  const c = await runs(sql, who, params.cid);
  const t = await clean(sql, (await readJson(request)).body, 300, "Reply");
  if (t.length < 2) throw new HttpError(400, "Write a short reply.");
  const r = await sql`UPDATE biz_product_reviews SET reply = ${t}::text, reply_by = ${who.name}::text, replied_at = now() WHERE id = ${num(params.rid)} AND company_id = ${c.id} AND reply = '' RETURNING id`;
  if (!r.length) throw new HttpError(409, "That review was already answered.");
  return json({ ok: true, message: "Reply posted." });
}

// ---------- quote requests (a thread of up to 20 messages) ----------
// POST /api/biz/shop/quote-request { productId, message }
export async function quoteRequest(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "qreq", link: true });
  const body = await readJson(request);
  const p = await loadProduct(sql, body.productId);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${p.company_id} AND status = 'active'`;
  if (!c || !(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That store isn't open.");
  if (!p.quotes) throw new HttpError(400, "This product doesn't take quote requests.");
  if (await isLeaderOf(sql, c, who.xuid)) throw new HttpError(400, "You run this company.");
  const msg = await clean(sql, body.message, 400, "Message");
  if (msg.length < 5) throw new HttpError(400, "Tell them what you need (a few words at least).");
  const r = await sql`
    WITH t AS (INSERT INTO biz_quote_threads (company_id, product_id, product_name, requester_xuid, requester_name, requester_user_id, msg_count)
               SELECT ${p.company_id}::bigint, ${p.id}::bigint, ${p.name}::text, ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, 1
                WHERE (SELECT count(*) FROM biz_quote_threads WHERE requester_xuid = ${who.xuid} AND status = 'open') < ${LIMITS.threadsOpenPerBuyer}
                  AND (SELECT count(*) FROM biz_quote_threads WHERE requester_xuid = ${who.xuid} AND company_id = ${p.company_id} AND status = 'open') < ${LIMITS.threadsOpenPerCompany}
               RETURNING id),
    m AS (INSERT INTO biz_quote_msgs (thread_id, side, author_xuid, author_name, body) SELECT id, 'buyer', ${who.xuid}::text, ${who.name}::text, ${msg}::text FROM t RETURNING thread_id)
    SELECT thread_id FROM m`;
  if (!r.length) throw new HttpError(429, `You can have ${LIMITS.threadsOpenPerCompany} open requests with one store (and ${LIMITS.threadsOpenPerBuyer} in total). Close an old one first.`);
  await ping(env, await teamUsers(sql, c), `Quote request: ${p.name}`, `${who.name} asked for a quote.`, `shop-q-${r[0].thread_id}`);
  return json({ ok: true, id: Number(r[0].thread_id), message: "Sent. The company will reply here." });
}
const threadShape = (t) => ({ id: Number(t.id), companyId: Number(t.company_id), company: t.company_name || "", productId: t.product_id == null ? null : Number(t.product_id), product: t.product_name, requester: t.requester_name, status: t.status, count: Number(t.msg_count), unread: Boolean(t.unread), at: t.updated_at });

// GET /api/biz/shop/threads (buyer) and GET /api/biz/commerce/:cid/threads (team)
export async function threadsBuyer(request, env) {
  const { sql, who } = await start(request, env);
  if (!who.xuid) return json({ ok: true, threads: [] });
  const rows = await sql`SELECT t.*, c.name AS company_name, t.buyer_unread AS unread FROM biz_quote_threads t JOIN companies c ON c.id = t.company_id WHERE t.requester_xuid = ${who.xuid} ORDER BY t.updated_at DESC LIMIT 50`;
  return json({ ok: true, threads: rows.map(threadShape) });
}
export async function threadsSeller(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: true });
  const c = await runs(sql, who, params.cid);
  const rows = await sql`SELECT t.*, c.name AS company_name, t.seller_unread AS unread FROM biz_quote_threads t JOIN companies c ON c.id = t.company_id WHERE t.company_id = ${c.id} ORDER BY t.status, t.updated_at DESC LIMIT 100`;
  return json({ ok: true, threads: rows.map(threadShape) });
}
async function threadAccess(sql, who, id) {
  const [t] = await sql`SELECT t.*, c.name AS company_name, c.owner_xuid AS co_owner FROM biz_quote_threads t JOIN companies c ON c.id = t.company_id WHERE t.id = ${num(id)}`;
  if (!t) throw new HttpError(404, "That request doesn't exist.");
  let side = null;
  if (who.xuid && t.requester_xuid === who.xuid) side = "buyer";
  else if (who.xuid && (await isLeaderOf(sql, { id: t.company_id, owner_xuid: t.co_owner }, who.xuid))) side = "seller";
  if (!side) throw new HttpError(403, "That isn't your conversation.");
  return { t, side };
}
// GET /api/biz/shop/threads/:id
export async function threadView(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const { t, side } = await threadAccess(sql, who, params.id);
  const msgs = await sql`SELECT id, side, author_name, body, created_at FROM biz_quote_msgs WHERE thread_id = ${Number(t.id)} ORDER BY id LIMIT 30`;
  if (side === "buyer") await sql`UPDATE biz_quote_threads SET buyer_unread = false WHERE id = ${Number(t.id)} AND buyer_unread`;
  else await sql`UPDATE biz_quote_threads SET seller_unread = false WHERE id = ${Number(t.id)} AND seller_unread`;
  return json({ ok: true, thread: threadShape({ ...t, unread: false }), side, messages: msgs.map((m) => ({ id: Number(m.id), side: m.side, name: m.author_name, body: m.body, at: m.created_at })), max: LIMITS.threadMsgs });
}
// POST /api/biz/shop/threads/:id/reply { body }  and  /close
export async function threadReply(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "qrep", link: true });
  const { t, side } = await threadAccess(sql, who, params.id);
  const msg = await clean(sql, (await readJson(request)).body, 400, "Message");
  if (!msg) throw new HttpError(400, "Write a message first.");
  const r = await sql`
    WITH u AS (UPDATE biz_quote_threads SET msg_count = msg_count + 1, updated_at = now(), seller_unread = (${side}::text = 'buyer'), buyer_unread = (${side}::text = 'seller')
                WHERE id = ${Number(t.id)} AND status = 'open' AND msg_count < ${LIMITS.threadMsgs} RETURNING id)
    INSERT INTO biz_quote_msgs (thread_id, side, author_xuid, author_name, body) SELECT id, ${side}::text, ${who.xuid}::text, ${who.name}::text, ${msg}::text FROM u RETURNING id`;
  if (!r.length) throw new HttpError(409, t.status !== "open" ? "This request is closed." : `A conversation can have ${LIMITS.threadMsgs} messages. Start a new request if you need more.`);
  if (side === "seller") await ping(env, [t.requester_user_id], `${t.company_name} replied`, `About ${t.product_name}.`, `shop-q-${t.id}`);
  else { const [c] = await sql`SELECT * FROM companies WHERE id = ${Number(t.company_id)}`; await ping(env, await teamUsers(sql, c), `${t.requester_name} replied`, `About ${t.product_name}.`, `shop-q-${t.id}`); }
  return json({ ok: true });
}
export async function threadClose(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "qclose", link: true });
  const { t } = await threadAccess(sql, who, params.id);
  await sql`UPDATE biz_quote_threads SET status = 'closed', updated_at = now() WHERE id = ${Number(t.id)} AND status = 'open'`;
  return json({ ok: true, message: "Closed." });
}

// =====================================================================================================================
// BUYER: my purchases
export async function myOrders(request, env) {
  const { sql, who } = await start(request, env);
  if (!who.xuid) return json({ ok: true, orders: [], subs: [], prompts: [] });
  const rows = await sql`SELECT s.*, c.name AS company_name, c.ticker, c.emoji,
                                EXISTS (SELECT 1 FROM biz_product_reviews r WHERE r.product_id = s.product_id AND r.buyer_xuid = s.buyer_xuid) AS reviewed
                           FROM biz_sales s JOIN companies c ON c.id = s.company_id WHERE s.buyer_xuid = ${who.xuid} AND s.status NOT IN ('paying', 'failed') ORDER BY s.id DESC LIMIT 100`;
  const subs = await sql`SELECT b.id, b.every, b.qty, b.status, b.next_at, p.name, p.id AS product_id, c.name AS company_name, c.id AS company_id, p.price_cents
                           FROM biz_subs b JOIN company_products p ON p.id = b.product_id JOIN companies c ON c.id = b.company_id WHERE b.buyer_xuid = ${who.xuid} AND b.status <> 'cancelled' ORDER BY b.id DESC LIMIT 20`;
  const prompts = await sql`SELECT pr.id, pr.sub_id, pr.expires_at, b.qty, b.every, p.id AS product_id, p.name, c.name AS company_name, c.id AS company_id
                              FROM biz_sub_prompts pr JOIN biz_subs b ON b.id = pr.sub_id JOIN company_products p ON p.id = b.product_id JOIN companies c ON c.id = b.company_id
                             WHERE b.buyer_xuid = ${who.xuid} AND b.status = 'active' AND pr.status = 'pending' AND pr.expires_at > now() ORDER BY pr.id DESC LIMIT 20`;
  return json({
    ok: true, orders: rows.map((s) => saleShape(s, "buyer")),
    subs: subs.map((s) => ({ id: Number(s.id), every: s.every, qty: Number(s.qty), status: s.status, nextAt: s.next_at, name: s.name, productId: Number(s.product_id), company: s.company_name, companyId: Number(s.company_id), price: Number(s.price_cents) })),
    prompts: prompts.map((p) => ({ id: Number(p.id), subId: Number(p.sub_id), expiresAt: p.expires_at, qty: Number(p.qty), every: p.every, productId: Number(p.product_id), name: p.name, company: p.company_name, companyId: Number(p.company_id) })),
  });
}

// POST /api/biz/shop/orders/:id/:action   confirm | refund-request | refund-cancel | dispute
export async function buyerAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "bact", link: true });
  const id = num(params.id), body = await readJson(request).catch(() => ({}));
  const [s] = await sql`SELECT s.* FROM biz_sales s WHERE s.id = ${id} AND s.buyer_xuid = ${who.xuid}`;
  if (!s) throw new HttpError(404, "That isn't your order.");
  const [co] = await sql`SELECT * FROM companies WHERE id = ${Number(s.company_id)}`;
  const team = () => teamUsers(sql, co);
  switch (params.action) {
    case "confirm": {
      const r = await sql`UPDATE biz_sales SET confirmed_at = now() WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND status = 'delivered' AND confirmed_at IS NULL AND refund_state <> 'requested' AND dispute = 'none' RETURNING id`;
      if (!r.length) throw new HttpError(409, "This order can't be confirmed right now.");
      await ping(env, await team(), "Delivery confirmed", `${who.name} confirmed order #${id}.`, `shop-conf-${id}`);
      return json({ ok: true, message: "Thanks. Delivery confirmed." });
    }
    case "refund-request": {
      const reason = await text(sql, body.reason, 200, "Reason");
      const r = await sql`UPDATE biz_sales SET refund_state = 'requested', refund_reason = ${reason}::text
                           WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND status IN ('paid', 'delivered') AND refund_state = 'none' AND dispute = 'none' AND confirmed_at IS NULL AND is_gift = false
                             AND paid_at > now() - ${`${LIMITS.refundDays} days`}::interval RETURNING id`;
      if (!r.length) throw new HttpError(409, "You can ask for a refund within 7 days, before you confirm delivery.");
      await ping(env, await team(), "Refund request", `${who.name} asks for a refund on order #${id}.`, `shop-rr-${id}`);
      return json({ ok: true, message: "Refund requested. The seller will answer." });
    }
    case "refund-cancel": {
      const r = await sql`UPDATE biz_sales SET refund_state = 'none' WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND refund_state = 'requested' RETURNING id`;
      if (!r.length) throw new HttpError(409, "There's no open refund request.");
      return json({ ok: true, message: "Request withdrawn." });
    }
    case "dispute": {
      const reason = await clean(sql, body.reason, 300, "Details");
      if (reason.length < 5) throw new HttpError(400, "Tell staff what went wrong.");
      const r = await sql`UPDATE biz_sales SET dispute = 'open', dispute_note = ${reason}::text, dispute_by = ${who.name}::text WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND status IN ('paid', 'delivered') AND dispute = 'none' RETURNING id`;
      if (!r.length) throw new HttpError(409, "A dispute can't be opened for this order.");
      await ping(env, await team(), "Order disputed", `${who.name} opened a dispute on order #${id}. Staff will look at it.`, `shop-d-${id}`);
      return json({ ok: true, message: "Staff will look at this. You'll get a notification." });
    }
  }
  throw new HttpError(404, "Unknown action.");
}

// ---------- repeat orders ----------
export async function subAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "sub", link: true });
  const id = num(params.id);
  const map = { pause: ["paused", "active"], resume: ["active", "paused"], cancel: ["cancelled", null] };
  const m = map[params.action];
  if (!m) throw new HttpError(404, "Unknown action.");
  const r = m[1] ? await sql`UPDATE biz_subs SET status = ${m[0]}::text WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND status = ${m[1]}::text RETURNING id`
                  : await sql`UPDATE biz_subs SET status = 'cancelled' WHERE id = ${id} AND buyer_xuid = ${who.xuid} AND status <> 'cancelled' RETURNING id`;
  if (!r.length) throw new HttpError(409, "That repeat order can't be changed right now.");
  if (params.action === "cancel") await sql`UPDATE biz_sub_prompts SET status = 'skipped' WHERE sub_id = ${id} AND status = 'pending'`;
  return json({ ok: true, message: params.action === "cancel" ? "Repeat order cancelled." : params.action === "pause" ? "Paused. You won't be asked until you resume." : "Resumed." });
}
// POST /api/biz/shop/prompts/:id/:action  approve | skip   (approve is the one tap that pays)
export async function promptAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "prompt", link: true });
  const id = num(params.id);
  if (params.action === "skip") {
    const r = await sql`UPDATE biz_sub_prompts SET status = 'skipped' WHERE id = ${id} AND status = 'pending' AND sub_id IN (SELECT id FROM biz_subs WHERE buyer_xuid = ${who.xuid}) RETURNING id`;
    if (!r.length) throw new HttpError(409, "That reminder was already handled.");
    return json({ ok: true, message: "Skipped. We'll ask again next time." });
  }
  if (params.action !== "approve") throw new HttpError(404, "Unknown action.");
  const body = await readJson(request).catch(() => ({}));
  const claim = await sql`UPDATE biz_sub_prompts SET status = 'approving' WHERE id = ${id} AND status = 'pending' AND expires_at > now()
                            AND sub_id IN (SELECT id FROM biz_subs WHERE buyer_xuid = ${who.xuid} AND status = 'active') RETURNING sub_id`;
  if (!claim.length) throw new HttpError(409, "That reminder expired or was already handled.");
  const [sub] = await sql`SELECT * FROM biz_subs WHERE id = ${Number(claim[0].sub_id)}`;
  try {
    const r = await placeOrder(env, sql, who, { productId: Number(sub.product_id), qty: Number(sub.qty), expectTotal: body.expectTotal, giftCode: body.giftCode }, { subId: Number(sub.id) });
    await sql`UPDATE biz_sub_prompts SET status = 'approved', sale_id = ${r.saleId}::bigint WHERE id = ${id} AND status = 'approving'`;
    return json({ ok: true, ...r });
  } catch (e) {
    await sql`UPDATE biz_sub_prompts SET status = 'pending' WHERE id = ${id} AND status = 'approving'`;
    throw e;
  }
}
// GET /api/biz/shop/prompts/:id: what the one-tap order will cost (so the buyer sees the exact amount first)
export async function promptQuote(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: true });
  const [pr] = await sql`SELECT pr.id, b.product_id, b.qty FROM biz_sub_prompts pr JOIN biz_subs b ON b.id = pr.sub_id WHERE pr.id = ${num(params.id)} AND b.buyer_xuid = ${who.xuid} AND pr.status = 'pending'`;
  if (!pr) throw new HttpError(404, "That reminder isn't open.");
  const q = await buildQuote(env, sql, who, { productId: Number(pr.product_id), qty: Number(pr.qty) }, { soft: true });
  return json({ ok: true, quote: quoteShape(q), balance: who.balance });
}

// =====================================================================================================================
// SELLER workspace
async function sellerStart(request, env, params, { write = false, key = "sell", founder = false } = {}) {
  const { sql, who } = await start(request, env, { write, key, link: true });
  const c = await runs(sql, who, params.cid, founder);
  return { sql, who, c };
}

// GET /api/biz/commerce/:cid/overview
export async function overview(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params);
  const tier = await bizTier(env, sql, c.owner_xuid);
  const [n] = await sql`SELECT count(*) FILTER (WHERE status = 'paid' AND NOT is_gift)::int AS to_deliver, count(*) FILTER (WHERE refund_state = 'requested' AND status IN ('paid', 'delivered'))::int AS refunds,
                               count(*) FILTER (WHERE dispute = 'open' AND status IN ('paid', 'delivered'))::int AS disputes
                          FROM biz_sales WHERE company_id = ${c.id}`;
  const [q] = await sql`SELECT count(*) FILTER (WHERE seller_unread AND status = 'open')::int AS unread FROM biz_quote_threads WHERE company_id = ${c.id}`;
  const [low] = await sql`SELECT count(*)::int AS n FROM biz_product_meta m JOIN company_products p ON p.id = m.product_id WHERE p.company_id = ${c.id} AND m.stock IS NOT NULL AND m.stock <= m.low_at`;
  return json({ ok: true, role: c.isFounder ? "founder" : "cofounder", isFounder: c.isFounder, feePct: (FEE_BP[tier] ?? 300) / 100, tier, categories: CATEGORIES, limits: { maxQty: LIMITS.maxQty, maxOrder: LIMITS.maxOrderCents },
    counts: { toDeliver: n.to_deliver, refunds: n.refunds, disputes: n.disputes, quotes: q.unread, lowStock: low.n } });
}

// GET /api/biz/commerce/:cid/sales?status=all|todo|paid|delivered|refunded
export async function sellerSales(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const f = url.searchParams.get("status") || "all";
  const rows = await sql`SELECT s.*, c.name AS company_name, c.ticker, c.emoji FROM biz_sales s JOIN companies c ON c.id = s.company_id
                          WHERE s.company_id = ${c.id} AND s.status NOT IN ('paying', 'failed')
                            AND (${f}::text = 'all' OR (${f}::text = 'todo' AND ((s.status = 'paid' AND NOT s.is_gift) OR s.refund_state = 'requested' OR s.dispute = 'open')) OR s.status = ${f}::text)
                          ORDER BY s.id DESC LIMIT 100`;
  return json({ ok: true, sales: rows.map((s) => saleShape(s, "seller")) });
}

// POST /api/biz/commerce/:cid/sales/:id/:action  deliver | refund | refund-accept | refund-decline | dispute
export async function sellerAct(request, env, ctx, url, params) {
  const needFounder = ["refund", "refund-accept"].includes(params.action);
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "sact", founder: needFounder });
  const id = num(params.id), body = await readJson(request).catch(() => ({}));
  const [s] = await sql`SELECT * FROM biz_sales WHERE id = ${id} AND company_id = ${c.id}`;
  if (!s) throw new HttpError(404, "That order isn't in your store.");
  switch (params.action) {
    case "deliver": {
      const note = await text(sql, body.note, 200, "Delivery note");
      const r = await sql`UPDATE biz_sales SET status = 'delivered', delivered_at = now(), delivery_note = ${note}::text WHERE id = ${id} AND company_id = ${c.id} AND status = 'paid' AND is_gift = false RETURNING id`;
      if (!r.length) throw new HttpError(409, "This order can't be marked as delivered (it was refunded, or already delivered).");
      await pingBuyer(env, s, `Order #${id} delivered`, `${c.name} marked ${s.product_name} as delivered. Please confirm it.`);
      return json({ ok: true, message: "Marked as delivered. The buyer can confirm it now." });
    }
    case "refund": case "refund-accept": {
      if (params.action === "refund-accept" && s.refund_state !== "requested") throw new HttpError(409, "There's no refund request on this order.");
      await refundSale(env, sql, id, { by: who.name });
      await pingBuyer(env, s, `Order #${id} refunded`, `${c.name} refunded ${dollars(Number(s.total_cents))}. It's on its way to your balance.`);
      return json({ ok: true, message: `Refunded ${dollars(Number(s.total_cents))} to ${s.buyer_name}.` });
    }
    case "refund-decline": {
      const note = await text(sql, body.note, 200, "Reason");
      const r = await sql`UPDATE biz_sales SET refund_state = 'declined', resolution = ${note}::text WHERE id = ${id} AND company_id = ${c.id} AND refund_state = 'requested' AND status IN ('paid', 'delivered') RETURNING id`;
      if (!r.length) throw new HttpError(409, "There's no open refund request.");
      await pingBuyer(env, s, `Refund declined on order #${id}`, `${c.name} declined your request${note ? `: ${note}` : ""}. You can ask staff to look at it.`);
      return json({ ok: true, message: "Declined. The buyer can ask staff to look at it." });
    }
    case "dispute": {
      const note = await clean(sql, body.reason, 300, "Details");
      if (note.length < 5) throw new HttpError(400, "Tell staff what happened.");
      const r = await sql`UPDATE biz_sales SET dispute = 'open', dispute_note = ${note}::text, dispute_by = ${who.name}::text WHERE id = ${id} AND company_id = ${c.id} AND status IN ('paid', 'delivered') AND dispute = 'none' RETURNING id`;
      if (!r.length) throw new HttpError(409, "A dispute can't be opened for this order.");
      return json({ ok: true, message: "Staff will look at this." });
    }
  }
  throw new HttpError(404, "Unknown action.");
}

// ---------- staff: disputes ----------
async function staffOnly(request, env) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  user.owner = isOwner(env, user.username, user.platform === "bedrock");
  if (!can(user, "manage_economy")) throw new HttpError(403, "Your rank doesn't have permission to do that.");
  return { sql, user };
}
export async function staffDisputes(request, env) {
  const { sql } = await staffOnly(request, env);
  const rows = await sql`SELECT s.*, c.name AS company_name, c.ticker, c.emoji FROM biz_sales s JOIN companies c ON c.id = s.company_id WHERE s.dispute = 'open' AND s.status IN ('paid', 'delivered') ORDER BY s.id LIMIT 100`;
  return json({ ok: true, disputes: rows.map((s) => saleShape(s, "seller")) });
}
// POST /api/biz/shop-admin/disputes/:id/resolve { outcome: "refund" | "keep", note }
export async function staffResolve(request, env, ctx, url, params) {
  const { sql, user } = await staffOnly(request, env);
  const body = await readJson(request);
  const id = num(params.id);
  const note = await text(sql, body.note, 300, "Note");
  const [s] = await sql`SELECT * FROM biz_sales WHERE id = ${id}`;
  if (!s || s.dispute !== "open") throw new HttpError(404, "That dispute isn't open.");
  if (body.outcome === "refund") {
    await refundSale(env, sql, id, { by: `Staff (${user.username})`, force: true, resolution: note || "Staff refunded the buyer." });
    await pingBuyer(env, s, `Order #${id} refunded`, "Staff looked at your dispute and refunded you.");
    await ping(env, [await ownerUser(sql, s.seller_xuid)], `Order #${id} refunded by staff`, "A dispute was settled in the buyer's favour.", `shop-d-${id}`);
    return json({ ok: true, message: "Buyer refunded." });
  }
  if (body.outcome !== "keep") throw new HttpError(400, "Choose refund or keep.");
  const r = await sql`UPDATE biz_sales SET dispute = 'resolved', resolution = ${note || "Staff kept the sale."}::text WHERE id = ${id} AND dispute = 'open' RETURNING id`;
  if (!r.length) throw new HttpError(409, "That dispute was already settled.");
  await pingBuyer(env, s, `Dispute on order #${id} closed`, "Staff looked at it and the order stands.");
  return json({ ok: true, message: "Dispute closed. The sale stands." });
}
const ownerUser = async (sql, xuid) => (await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${xuid}`)[0]?.id;

// ---------- products and stock ----------
// GET /api/biz/commerce/:cid/products
export async function sellerProducts(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const rows = await sql`SELECT p.id, p.name, p.price_cents, p.note, COALESCE(m.kind, 'product') AS kind, COALESCE(m.category, '') AS category, COALESCE(m.description, '') AS description, m.stock, COALESCE(m.low_at, 3) AS low_at,
                                COALESCE(m.repeat_every, '') AS repeat_every, COALESCE(m.is_gift, false) AS is_gift, COALESCE(m.gift_cents, 0) AS gift_cents, COALESCE(m.listed, true) AS listed, COALESCE(m.quotes, true) AS quotes,
                                (SELECT count(*)::int FROM biz_sales s WHERE s.product_id = p.id AND s.status IN ('paid', 'delivered')) AS sold,
                                (SELECT count(*)::int FROM biz_wishlist w WHERE w.product_id = p.id) AS hearts,
                                COALESCE((SELECT array_agg(image_id ORDER BY position, image_id) FROM biz_product_media WHERE product_id = p.id), '{}') AS images
                           FROM company_products p LEFT JOIN biz_product_meta m ON m.product_id = p.id WHERE p.company_id = ${c.id} ORDER BY p.id`;
  return json({ ok: true, categories: CATEGORIES, products: rows.map((r) => ({ id: Number(r.id), name: r.name, price: Number(r.price_cents), note: r.note, kind: r.kind, category: r.category, description: r.description,
    stock: r.stock == null ? null : Number(r.stock), lowAt: Number(r.low_at), repeat: r.repeat_every, isGift: r.is_gift, giftValue: Number(r.gift_cents), listed: r.listed, quotes: r.quotes,
    sold: r.sold, hearts: r.hearts, images: (r.images || []).map((i) => ({ id: Number(i), url: `/api/biz/images/${Number(i)}` })) })) });
}
// POST /api/biz/commerce/:cid/products/:pid { kind, category, description, stock (number or null), lowAt, repeat, isGift, giftValue (cents), listed, quotes, images: [id] }
export async function sellerProductSave(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "psave" });
  const body = await readJson(request, 4096);
  const pid = num(params.pid);
  const [p] = await sql`SELECT id, price_cents FROM company_products WHERE id = ${pid} AND company_id = ${c.id}`;
  if (!p) throw new HttpError(404, "That product isn't in your list.");
  const kind = body.kind === "service" ? "service" : "product";
  const category = body.category && CATEGORIES.includes(body.category) ? body.category : "";
  const description = await text(sql, body.description, 600, "Description");
  const stock = body.stock === null || body.stock === "" || body.stock === undefined ? null : intIn(body.stock, 0, 100_000, "Stock");
  const lowAt = intIn(body.lowAt ?? 3, 0, 1000, "Low-stock level");
  const repeat = body.repeat === "weekly" || body.repeat === "monthly" ? body.repeat : null;
  const isGift = Boolean(body.isGift);
  const giftValue = isGift ? intIn(body.giftValue, LIMITS.minPrice, LIMITS.giftMax, "Gift card value") : 0;
  if (isGift && repeat) throw new HttpError(400, "A gift card can't repeat.");
  if (isGift && stock !== null) throw new HttpError(400, "Gift cards have no stock limit.");
  const listed = body.listed !== false, quotes = body.quotes !== false;
  if (listed && Number(p.price_cents) < LIMITS.minPrice) throw new HttpError(400, `To sell something it needs a price of at least ${dollars(LIMITS.minPrice)}. Edit the price in your product list first.`);
  await sql`INSERT INTO biz_product_meta (product_id, kind, category, description, stock, low_at, low_notified, repeat_every, is_gift, gift_cents, listed, quotes, updated_at)
            VALUES (${pid}::bigint, ${kind}::text, ${category}::text, ${description}::text, ${stock}::int, ${lowAt}::int, false, ${repeat}::text, ${isGift}::boolean, ${giftValue}::bigint, ${listed}::boolean, ${quotes}::boolean, now())
            ON CONFLICT (product_id) DO UPDATE SET kind = EXCLUDED.kind, category = EXCLUDED.category, description = EXCLUDED.description, stock = EXCLUDED.stock, low_at = EXCLUDED.low_at,
              low_notified = CASE WHEN EXCLUDED.stock IS NULL OR EXCLUDED.stock > EXCLUDED.low_at THEN false ELSE biz_product_meta.low_notified END,
              repeat_every = EXCLUDED.repeat_every, is_gift = EXCLUDED.is_gift, gift_cents = EXCLUDED.gift_cents, listed = EXCLUDED.listed, quotes = EXCLUDED.quotes, updated_at = now()`;
  if (Array.isArray(body.images)) {
    const ids = [...new Set(body.images.map(num).filter((n) => n > 0))].slice(0, LIMITS.images);
    const ok = ids.length ? await sql`SELECT id FROM biz_images WHERE id = ANY(${ids}::bigint[]) AND (user_id = ${who.user.id} OR id IN (SELECT image_id FROM biz_product_media WHERE product_id = ${pid}))` : [];
    const allowed = new Set(ok.map((r) => Number(r.id)));
    const keep = ids.filter((i) => allowed.has(i));
    await sql`DELETE FROM biz_product_media WHERE product_id = ${pid}`;
    for (let i = 0; i < keep.length; i++) await sql`INSERT INTO biz_product_media (product_id, image_id, position) VALUES (${pid}::bigint, ${keep[i]}::bigint, ${i}::int) ON CONFLICT DO NOTHING`;
  }
  return json({ ok: true, message: "Saved." });
}

// ---------- coupons and sales ----------
export async function couponList(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const rows = await sql`SELECT k.*, p.name AS product_name FROM biz_coupons k LEFT JOIN company_products p ON p.id = k.product_id WHERE k.company_id = ${c.id} ORDER BY k.id DESC LIMIT 100`;
  return json({ ok: true, coupons: rows.map((k) => ({ id: Number(k.id), code: k.code, kind: k.kind, value: Number(k.value), maxUses: k.max_uses == null ? null : Number(k.max_uses), used: Number(k.used), expiresAt: k.expires_at, productId: k.product_id == null ? null : Number(k.product_id), forOne: Boolean(k.for_xuid), product: k.product_name || "", active: k.active && (!k.expires_at || new Date(k.expires_at) > new Date()) })) });
}
// POST /api/biz/commerce/:cid/coupons { code, kind: "percent"|"fixed", value (percent, or cents), maxUses, days, productId }
export async function couponCreate(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "coupon" });
  const body = await readJson(request);
  const code = upper(body.code);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new HttpError(400, "A code is 3 to 20 letters or numbers.");
  await clean(sql, code, 20, "Code");
  const kind = body.kind === "fixed" ? "fixed" : "percent";
  const [lo, hi] = kind === "percent" ? LIMITS.couponPct : LIMITS.couponFixed;
  const value = intIn(body.value, lo, hi, kind === "percent" ? "Percent" : "Amount");
  const maxUses = body.maxUses === null || body.maxUses === "" || body.maxUses === undefined ? null : intIn(body.maxUses, 1, 100_000, "Max uses");
  const days = body.days === null || body.days === "" || body.days === undefined ? null : intIn(body.days, 1, 365, "Days");
  let productId = null;
  if (body.productId) { const [p] = await sql`SELECT id FROM company_products WHERE id = ${num(body.productId)} AND company_id = ${c.id}`; if (!p) throw new HttpError(400, "That product isn't yours."); productId = Number(p.id); }
  const r = await sql`INSERT INTO biz_coupons (company_id, code, kind, value, max_uses, expires_at, product_id, created_by)
                      SELECT ${c.id}::bigint, ${code}::text, ${kind}::text, ${value}::int, ${maxUses}::int, CASE WHEN ${days}::int IS NULL THEN NULL ELSE now() + (${days}::int * interval '1 day') END, ${productId}::bigint, ${who.name}::text
                       WHERE (SELECT count(*) FROM biz_coupons WHERE company_id = ${c.id} AND active AND (expires_at IS NULL OR expires_at > now())) < ${LIMITS.coupons}
                      ON CONFLICT DO NOTHING RETURNING id`;
  if (!r.length) { const [dup] = await sql`SELECT 1 AS x FROM biz_coupons WHERE company_id = ${c.id} AND code = ${code}`; throw new HttpError(dup ? 409 : 400, dup ? "You already have a coupon with that code." : `A store can have ${LIMITS.coupons} live coupons.`); }
  return json({ ok: true, message: `Coupon ${code} is live.` });
}
// ---------- customers: everyone who bought from the store, from real orders ----------
const SOLD = ["paid", "delivered"];
// GET /api/biz/commerce/:cid/customers?sort=spent|recent|orders
export async function customers(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const rows = await sql`
    SELECT s.buyer_xuid AS xuid, max(s.buyer_name) AS name, count(*)::int AS orders, sum(s.total_cents)::bigint AS spent, min(s.created_at) AS first_at, max(s.created_at) AS last_at,
           (SELECT s2.product_name FROM biz_sales s2 WHERE s2.company_id = ${c.id} AND s2.buyer_xuid = s.buyer_xuid AND s2.status = ANY(${SOLD}::text[]) ORDER BY s2.id DESC LIMIT 1) AS last_product,
           (SELECT max(k.created_at) FROM biz_coupons k WHERE k.company_id = ${c.id} AND k.for_xuid = s.buyer_xuid) AS coupon_at
      FROM biz_sales s WHERE s.company_id = ${c.id} AND s.status = ANY(${SOLD}::text[]) GROUP BY s.buyer_xuid ORDER BY max(s.created_at) DESC LIMIT 300`;
  const day = 864e5, now = Date.now();
  const list = rows.map((r) => {
    const orders = Number(r.orders), last = new Date(r.last_at).getTime(), first = new Date(r.first_at).getTime();
    const tag = orders >= 3 && now - last <= 30 * day ? "regular" : orders >= 2 && now - last > 30 * day ? "away" : now - first <= 14 * day ? "new" : "";
    return { xuid: r.xuid, name: r.name, orders, spent: Number(r.spent), firstAt: r.first_at, lastAt: r.last_at, lastProduct: r.last_product || "", tag,
      canCoupon: !r.coupon_at || now - new Date(r.coupon_at).getTime() > 7 * day };
  });
  const total = list.reduce((a, x) => a + x.spent, 0), repeat = list.filter((x) => x.orders >= 2).length;
  return json({ ok: true, customers: list, stats: { customers: list.length, repeat, repeatPct: list.length ? Math.round((repeat / list.length) * 100) : 0,
    avgSpent: list.length ? Math.round(total / list.length) : 0, regulars: list.filter((x) => x.tag === "regular").length, away: list.filter((x) => x.tag === "away").length } });
}

// POST /api/biz/commerce/:cid/customers/:xuid/coupon { kind: percent|fixed, value, days (1-30), note }
// A one-time coupon only that customer can use, sent to them as a notification. Once a week per customer, 20 a day per store.
export async function customerCoupon(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "coupon" });
  const x = String(params.xuid || "").slice(0, 40);
  const body = await readJson(request);
  const [buyer] = await sql`SELECT max(buyer_name) AS name, max(buyer_user_id) AS uid FROM biz_sales WHERE company_id = ${c.id} AND buyer_xuid = ${x} AND status = ANY(${SOLD}::text[])`;
  if (!buyer?.name) throw new HttpError(404, "That person hasn't bought from your store yet.");
  const kind = body.kind === "fixed" ? "fixed" : "percent";
  const [lo, hi] = kind === "percent" ? LIMITS.couponPct : LIMITS.couponFixed;
  const value = intIn(body.value, lo, hi, kind === "percent" ? "Percent" : "Amount");
  const days = intIn(body.days || 14, 1, 30, "Days");
  const note = body.note ? await clean(sql, String(body.note).trim().slice(0, 120), 120, "Note") : "";
  const [lim] = await sql`SELECT count(*) FILTER (WHERE for_xuid = ${x} AND created_at > now() - interval '7 days')::int AS mine,
                                 count(*) FILTER (WHERE for_xuid IS NOT NULL AND created_at > now() - interval '1 day')::int AS today
                            FROM biz_coupons WHERE company_id = ${c.id}`;
  if (lim.mine) throw new HttpError(429, `You sent ${buyer.name} a coupon this week already.`);
  if (lim.today >= 20) throw new HttpError(429, "That's 20 customer coupons today. Try again tomorrow.");
  const code = `THANKS${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const r = await sql`INSERT INTO biz_coupons (company_id, code, kind, value, max_uses, expires_at, created_by, for_xuid)
                      VALUES (${c.id}::bigint, ${code}::text, ${kind}::text, ${value}::int, 1, now() + (${days}::int * interval '1 day'), ${who.name}::text, ${x}::text)
                      ON CONFLICT DO NOTHING RETURNING id`;
  if (!r.length) throw new HttpError(409, "Couldn't make a code. Try again.");
  const off = kind === "percent" ? `${value}% off` : `${dollars(value)} off`;
  if (buyer.uid) await ping(env, [buyer.uid], `${c.name} sent you a coupon`, `${off} your next order with code ${code} (${days} days).${note ? ` "${note}"` : ""}`, `shop-coupon-${r[0].id}`);
  return json({ ok: true, code, message: `Sent ${buyer.name} ${off} (code ${code}).` });
}

export async function couponOff(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params, { write: true, key: "coupon" });
  const r = await sql`UPDATE biz_coupons SET active = false WHERE id = ${num(params.id)} AND company_id = ${c.id} AND active RETURNING id`;
  if (!r.length) throw new HttpError(409, "That coupon is already off.");
  return json({ ok: true, message: "Coupon switched off." });
}

export async function promoList(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const rows = await sql`SELECT p.*, COALESCE((SELECT array_agg(pp.product_id) FROM biz_promo_products pp WHERE pp.promo_id = p.id), '{}') AS pids,
                                COALESCE((SELECT string_agg(cp.name, ', ') FROM biz_promo_products pp JOIN company_products cp ON cp.id = pp.product_id WHERE pp.promo_id = p.id), '') AS names
                           FROM biz_promos p WHERE p.company_id = ${c.id} ORDER BY p.starts_at DESC LIMIT 50`;
  const now = Date.now();
  return json({ ok: true, promos: rows.map((p) => ({ id: Number(p.id), name: p.name, pct: Number(p.pct), startsAt: p.starts_at, endsAt: p.ends_at, active: p.active, products: p.names, productIds: (p.pids || []).map(Number),
    state: !p.active ? "off" : new Date(p.ends_at) <= now ? "ended" : new Date(p.starts_at) > now ? "scheduled" : "live" })) });
}
// POST /api/biz/commerce/:cid/promos { name, pct, startsAt, endsAt (ISO), productIds }
export async function promoCreate(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "promo" });
  const body = await readJson(request);
  const name = await text(sql, body.name, 40, "Name");
  const pct = intIn(body.pct, ...LIMITS.promoPct, "Percent off");
  const starts = new Date(body.startsAt || Date.now()), ends = new Date(body.endsAt);
  if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime())) throw new HttpError(400, "Pick when the sale starts and ends.");
  if (starts.getTime() < Date.now() - 3600_000) throw new HttpError(400, "A sale can't start in the past.");
  if (ends <= starts) throw new HttpError(400, "A sale must end after it starts.");
  if (ends.getTime() - starts.getTime() > LIMITS.promoDays * 864e5) throw new HttpError(400, `A sale can run at most ${LIMITS.promoDays} days.`);
  const pids = [...new Set((Array.isArray(body.productIds) ? body.productIds : []).map(num).filter((n) => n > 0))].slice(0, 100);
  if (!pids.length) throw new HttpError(400, "Choose at least one product.");
  const own = await sql`SELECT p.id FROM company_products p LEFT JOIN biz_product_meta m ON m.product_id = p.id WHERE p.company_id = ${c.id} AND p.id = ANY(${pids}::bigint[]) AND COALESCE(m.is_gift, false) = false`;
  if (own.length !== pids.length) throw new HttpError(400, "Pick your own products (gift cards can't be on sale).");
  const r = await sql`INSERT INTO biz_promos (company_id, name, pct, starts_at, ends_at, created_by) SELECT ${c.id}::bigint, ${name}::text, ${pct}::int, ${starts.toISOString()}::timestamptz, ${ends.toISOString()}::timestamptz, ${who.name}::text
                       WHERE (SELECT count(*) FROM biz_promos WHERE company_id = ${c.id} AND active AND ends_at > now()) < ${LIMITS.promos} RETURNING id`;
  if (!r.length) throw new HttpError(400, `You can have ${LIMITS.promos} sales scheduled at once.`);
  await sql`INSERT INTO biz_promo_products (promo_id, product_id) SELECT ${Number(r[0].id)}::bigint, x FROM unnest(${pids}::bigint[]) AS x ON CONFLICT DO NOTHING`;
  return json({ ok: true, message: "Sale scheduled." });
}
export async function promoOff(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params, { write: true, key: "promo" });
  const r = await sql`UPDATE biz_promos SET active = false WHERE id = ${num(params.id)} AND company_id = ${c.id} AND active RETURNING id`;
  if (!r.length) throw new HttpError(409, "That sale is already off.");
  return json({ ok: true, message: "Sale switched off." });
}

// ---------- gift cards ----------
export async function giftList(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params, { founder: true });
  const rows = await sql`SELECT * FROM biz_gift_cards WHERE company_id = ${c.id} ORDER BY id DESC LIMIT 100`;
  const [t] = await sql`SELECT COALESCE(sum(balance_cents) FILTER (WHERE status = 'active'), 0)::bigint AS owed FROM biz_gift_cards WHERE company_id = ${c.id}`;
  return json({ ok: true, owed: Number(t.owed), cards: rows.map((g) => ({ id: Number(g.id), code: g.code, initial: Number(g.initial_cents), balance: Number(g.balance_cents), status: g.status, sold: g.sale_id != null, issuedBy: g.issued_by, note: g.note, at: g.created_at, lastUsed: g.last_used_at })) });
}
// POST /api/biz/commerce/:cid/gift-cards { amount (cents), note }: a free card from the Founder (a prize, an apology). Sold cards come from the store.
export async function giftIssue(request, env, ctx, url, params) {
  const { sql, who, c } = await sellerStart(request, env, params, { write: true, key: "gift", founder: true });
  const body = await readJson(request);
  const amount = intIn(body.amount, LIMITS.minPrice, LIMITS.giftMax, "Amount");
  const note = await text(sql, body.note, 60, "Note");
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const r = await sql`INSERT INTO biz_gift_cards (company_id, code, initial_cents, balance_cents, issued_by, note)
                        SELECT ${c.id}::bigint, ${code}::text, ${amount}::bigint, ${amount}::bigint, ${who.name}::text, ${note}::text
                         WHERE (SELECT count(*) FROM biz_gift_cards WHERE company_id = ${c.id} AND status = 'active' AND balance_cents > 0) < ${LIMITS.giftCards} ON CONFLICT DO NOTHING RETURNING id`;
    if (r.length) return json({ ok: true, code, message: `Gift card for ${dollars(amount)} made. It only works in your store.` });
    const [n] = await sql`SELECT count(*)::int AS n FROM biz_gift_cards WHERE company_id = ${c.id} AND status = 'active' AND balance_cents > 0`;
    if (n.n >= LIMITS.giftCards) throw new HttpError(400, `You can have ${LIMITS.giftCards} gift cards with money on them.`);
  }
  throw new HttpError(500, "Couldn't make a code. Try again.");
}
export async function giftVoid(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params, { write: true, key: "gift", founder: true });
  const r = await sql`UPDATE biz_gift_cards SET status = 'void', balance_cents = 0 WHERE id = ${num(params.id)} AND company_id = ${c.id} AND sale_id IS NULL AND status = 'active' RETURNING id`;
  if (!r.length) throw new HttpError(409, "Only free gift cards can be switched off (cards that were sold belong to the buyer).");
  return json({ ok: true, message: "Gift card switched off." });
}

// ---------- reports ----------
async function reportData(sql, c, days) {
  const d = Math.max(1, Math.min(365, days));
  const [tot] = await sql`SELECT count(*) FILTER (WHERE status IN ('paid', 'delivered'))::int AS orders, COALESCE(sum(total_cents) FILTER (WHERE status IN ('paid', 'delivered')), 0)::bigint AS cash,
                                 COALESCE(sum(fee_cents) FILTER (WHERE status IN ('paid', 'delivered')), 0)::bigint AS fees, COALESCE(sum(net_cents) FILTER (WHERE status IN ('paid', 'delivered')), 0)::bigint AS net,
                                 COALESCE(sum(credit_cents) FILTER (WHERE status IN ('paid', 'delivered')), 0)::bigint AS credit, count(*) FILTER (WHERE status = 'refunded')::int AS refunds,
                                 COALESCE(sum(total_cents) FILTER (WHERE status = 'refunded'), 0)::bigint AS refunded
                            FROM biz_sales WHERE company_id = ${c.id} AND paid_at > now() - (${d}::int * interval '1 day')`;
  const rows = await sql`SELECT to_char(date_trunc('day', paid_at), 'YYYY-MM-DD') AS day, COALESCE(sum(net_cents), 0)::bigint AS net, COALESCE(sum(total_cents), 0)::bigint AS cash, count(*)::int AS n
                           FROM biz_sales WHERE company_id = ${c.id} AND status IN ('paid', 'delivered') AND paid_at > now() - (${d}::int * interval '1 day') GROUP BY 1 ORDER BY 1`;
  const top = await sql`SELECT product_name AS name, count(*)::int AS orders, COALESCE(sum(qty), 0)::int AS units, COALESCE(sum(net_cents), 0)::bigint AS net
                          FROM biz_sales WHERE company_id = ${c.id} AND status IN ('paid', 'delivered') AND paid_at > now() - (${d}::int * interval '1 day') GROUP BY product_name ORDER BY sum(net_cents) DESC, count(*) DESC LIMIT 8`;
  const map = new Map(rows.map((r) => [r.day, r]));
  const series = [];
  for (let i = d - 1; i >= 0; i--) { const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); const r = map.get(day); series.push({ day, net: Number(r?.net || 0), cash: Number(r?.cash || 0), orders: Number(r?.n || 0) }); }
  return { days: d, orders: tot.orders, cash: Number(tot.cash), fees: Number(tot.fees), net: Number(tot.net), credit: Number(tot.credit), refunds: tot.refunds, refunded: Number(tot.refunded), series, top: top.map((t) => ({ name: t.name, orders: t.orders, units: t.units, net: Number(t.net) })) };
}
export async function report(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  return json({ ok: true, ...(await reportData(sql, c, num(url.searchParams.get("days")) || 30)) });
}
const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export async function exportCsv(request, env, ctx, url, params) {
  const { sql, c } = await sellerStart(request, env, params);
  const d = Math.max(1, Math.min(365, num(url.searchParams.get("days")) || 90));
  const rows = await sql`SELECT * FROM biz_sales WHERE company_id = ${c.id} AND status NOT IN ('paying', 'failed') AND created_at > now() - (${d}::int * interval '1 day') ORDER BY id DESC LIMIT 5000`;
  const money = (v) => (Number(v) / 100).toFixed(2);
  const lines = [["Order", "Date", "Product", "Qty", "Buyer", "Status", "Subtotal", "Coupon", "Coupon discount", "Store credit", "Paid in cash", "Platform fee", "You received"].join(",")];
  for (const s of rows) lines.push([s.id, new Date(s.created_at).toISOString(), s.product_name, s.qty, s.buyer_name, s.status, money(s.subtotal_cents), s.coupon_code, money(s.coupon_cents), money(s.credit_cents), money(s.total_cents), money(s.fee_cents), money(s.net_cents)].map(csvCell).join(","));
  return new Response(lines.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="store-orders-${c.ticker}.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

// =====================================================================================================================
// CRON: safe to run twice, cheap, every step guarded by the state in the database
export async function cron(env) {
  const sql = getDb(env);
  const steps = [
    ["stale", async () => { for (const r of await sql`SELECT id FROM biz_sales WHERE status = 'paying' AND created_at < now() - ${`${LIMITS.stalePayingMinutes} minutes`}::interval LIMIT 50`) await releaseSale(sql, Number(r.id)); }],
    ["gifts", async () => { for (const s of await sql`SELECT * FROM biz_sales WHERE is_gift AND status = 'paid' AND paid_at < now() - interval '2 minutes' LIMIT 20`) await issueGiftForSale(sql, s); }],
    ["confirm", async () => {
      const done = await sql`UPDATE biz_sales SET confirmed_at = now(), auto_confirmed = true
                              WHERE status = 'delivered' AND confirmed_at IS NULL AND delivered_at < now() - ${`${LIMITS.autoConfirmDays} days`}::interval AND dispute = 'none' AND refund_state <> 'requested' RETURNING id, buyer_user_id, product_name`;
      for (const s of done) await ping(env, [s.buyer_user_id], `Order #${s.id} confirmed`, `${s.product_name} was confirmed automatically after ${LIMITS.autoConfirmDays} days.`, `shop-auto-${s.id}`);
    }],
    ["coupons", async () => { await sql`UPDATE biz_coupons SET active = false WHERE active AND expires_at IS NOT NULL AND expires_at < now()`; }],
    ["promos", async () => {
      const live = await sql`UPDATE biz_promos SET notified = true WHERE active AND NOT notified AND starts_at <= now() AND ends_at > now() RETURNING id, company_id, name, pct`;
      for (const p of live) {
        const ids = await sql`SELECT DISTINCT u.id FROM biz_wishlist w JOIN biz_promo_products pp ON pp.product_id = w.product_id AND pp.promo_id = ${Number(p.id)} JOIN players pl ON pl.xuid = w.xuid JOIN users u ON u.mc_uuid = pl.uuid LIMIT 200`;
        const [c] = await sql`SELECT name FROM companies WHERE id = ${Number(p.company_id)}`;
        await ping(env, ids.map((r) => r.id), `${Number(p.pct)}% off at ${c?.name || "a store"}`, "Something on your wishlist is on sale.", `shop-sale-${p.id}`);
      }
      await sql`UPDATE biz_promos SET notified = true WHERE NOT notified AND ends_at <= now()`;
    }],
    ["subs", async () => {
      const due = await sql`
        WITH d AS (UPDATE biz_subs SET next_at = greatest(next_at, now()) + (CASE every WHEN 'weekly' THEN interval '7 days' ELSE interval '1 month' END)
                    WHERE status = 'active' AND next_at <= now() RETURNING id, buyer_user_id, product_id),
        i AS (INSERT INTO biz_sub_prompts (sub_id) SELECT id FROM d ON CONFLICT DO NOTHING RETURNING sub_id)
        SELECT d.id, d.buyer_user_id, p.name FROM d JOIN i ON i.sub_id = d.id JOIN company_products p ON p.id = d.product_id`;
      for (const s of due) await ping(env, [s.buyer_user_id], `Time to reorder ${s.name}`, "Open My purchases and tap Approve when you're ready. Nothing is charged until you do.", `shop-sub-${s.id}`);
      await sql`UPDATE biz_sub_prompts SET status = 'expired' WHERE status = 'pending' AND expires_at < now()`;
    }],
  ];
  for (const [name, fn] of steps) {
    try { await fn(); } catch (e) { console.error(`business commerce cron (${name}) failed`, e?.message || e); }
  }
}

export const routes = [
  ["GET", "/api/biz/shop", shopFeed],
  ["GET", "/api/biz/store/:cid", storeView],
  ["GET", "/api/biz/shop/product/:pid", productView],
  ["POST", "/api/biz/shop/quote", quoteRoute],
  ["POST", "/api/biz/shop/buy", buyRoute],
  ["POST", "/api/biz/shop/gift-balance", giftBalance],
  ["POST", "/api/biz/shop/wish", wishToggle],
  ["GET", "/api/biz/shop/wishlist", wishList],
  ["POST", "/api/biz/shop/review", reviewAdd],
  ["POST", "/api/biz/shop/quote-request", quoteRequest],
  ["GET", "/api/biz/shop/threads", threadsBuyer],
  ["GET", "/api/biz/shop/threads/:id", threadView],
  ["POST", "/api/biz/shop/threads/:id/reply", threadReply],
  ["POST", "/api/biz/shop/threads/:id/close", threadClose],
  ["GET", "/api/biz/shop/orders", myOrders],
  ["POST", "/api/biz/shop/orders/:id/:action", buyerAct],
  ["POST", "/api/biz/shop/subs/:id/:action", subAct],
  ["GET", "/api/biz/shop/prompts/:id", promptQuote],
  ["POST", "/api/biz/shop/prompts/:id/:action", promptAct],
  ["GET", "/api/biz/commerce/:cid/overview", overview],
  ["GET", "/api/biz/commerce/:cid/sales", sellerSales],
  ["POST", "/api/biz/commerce/:cid/sales/:id/:action", sellerAct],
  ["GET", "/api/biz/commerce/:cid/products", sellerProducts],
  ["POST", "/api/biz/commerce/:cid/products/:pid", sellerProductSave],
  ["GET", "/api/biz/commerce/:cid/coupons", couponList],
  ["POST", "/api/biz/commerce/:cid/coupons", couponCreate],
  ["POST", "/api/biz/commerce/:cid/coupons/:id/off", couponOff],
  ["GET", "/api/biz/commerce/:cid/customers", customers],
  ["POST", "/api/biz/commerce/:cid/customers/:xuid/coupon", customerCoupon],
  ["GET", "/api/biz/commerce/:cid/promos", promoList],
  ["POST", "/api/biz/commerce/:cid/promos", promoCreate],
  ["POST", "/api/biz/commerce/:cid/promos/:id/off", promoOff],
  ["GET", "/api/biz/commerce/:cid/gift-cards", giftList],
  ["POST", "/api/biz/commerce/:cid/gift-cards", giftIssue],
  ["POST", "/api/biz/commerce/:cid/gift-cards/:id/void", giftVoid],
  ["GET", "/api/biz/commerce/:cid/threads", threadsSeller],
  ["POST", "/api/biz/commerce/:cid/reviews/:rid/reply", reviewReply],
  ["GET", "/api/biz/commerce/:cid/report", report],
  ["GET", "/api/biz/commerce/:cid/export.csv", exportCsv],
  ["GET", "/api/biz/shop-admin/disputes", staffDisputes],
  ["POST", "/api/biz/shop-admin/disputes/:id/resolve", staffResolve],
];
