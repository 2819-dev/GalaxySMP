// Stock exchange: players trade company shares with each other at prices they choose (#Business > a company > Exchange).
// The market maker (stocks.js) still buys and sells instantly along its price curve; the exchange is the other way to
// trade, where the price is whatever a buyer and a seller agree on.
//   * Sell offer (ask): "I sell N shares at $X each or more". The shares leave your holding while the offer is open.
//   * Buy offer (bid): "I buy N shares at $X each or less". The money is held from your bank checking while it's open.
//   * When a buy price meets a sell price they trade at the price of the offer that was there first, oldest first.
//     A buyer who offered more than that gets the difference back.
//   * The seller pays a 1% trading tax to the government (when there is one). Payments go to bank checking.
//   * Offers last 30 days; cancelling (or the company closing) gives back the shares or the money.
// Money rules: every fill is ONE statement that moves both offers, the shares and the money, and it fails as a whole
// if either offer changed in the meantime, so two trades can never use the same shares or money.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, loadActive, canSee, dollars, sharesOpen } from "./stocks.js";
import { playerAccounts, companyAccount, tell } from "./bank.js";
import { government } from "./banks.js";
import { FOUNDER_LOCK_DAYS, founderMinKeepAt } from "../../public/js/stock-math.js";

export const EXCHANGE_FEE_BP = 100;           // 1% of each sale, paid by the seller to the government
export const MAX_OFFERS = 20;                 // open offers per player
export const OFFER_DAYS = 30;
const MAX_PRICE = 100_000_000;                // $1,000,000 a share
const MAX_SHARES = 1_000_000;
const num = (v) => Number(v || 0);
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const feeOf = (cents, hasGov = true) => (hasGov ? Math.floor((cents * EXCHANGE_FEE_BP) / 10_000) : 0);

const shapeOffer = (o) => ({ id: Number(o.id), companyId: Number(o.company_id), side: o.side, shares: o.shares, total: o.shares_total, price: num(o.price_cents), name: o.name, at: o.created_at,
  status: o.status, ticker: o.ticker, company: o.company });

// The order book of one company: sell offers cheapest first, buy offers highest first (same price: oldest first).
async function book(sql, companyId, depth = 8) {
  const [asks, bids] = await Promise.all([
    sql`SELECT price_cents, sum(shares)::int AS shares, count(*)::int AS n FROM stock_offers WHERE company_id = ${companyId} AND side = 'ask' AND status = 'open' GROUP BY price_cents ORDER BY price_cents ASC LIMIT ${depth}`,
    sql`SELECT price_cents, sum(shares)::int AS shares, count(*)::int AS n FROM stock_offers WHERE company_id = ${companyId} AND side = 'bid' AND status = 'open' GROUP BY price_cents ORDER BY price_cents DESC LIMIT ${depth}`,
  ]);
  const lvl = (r) => ({ price: num(r.price_cents), shares: r.shares, offers: r.n });
  return { asks: asks.map(lvl), bids: bids.map(lvl) };
}

// GET /api/stocks/:id/exchange: the book, the last trades and your own offers for one company
export async function exchangeView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, Number(params.id));
  if (c.institution) throw new HttpError(403, "Banks, card networks and the government aren't traded on the stock market.");
  if (!(await canSee(sql, c, who.xuid, who.user))) throw new HttpError(403, "This company is private.");
  const id = Number(c.id);
  const [b, trades, [day], mine, held, gov, chk] = await Promise.all([
    book(sql, id),
    sql`SELECT buyer_name, seller_name, shares, price_cents, created_at FROM stock_xtrades WHERE company_id = ${id} ORDER BY id DESC LIMIT 15`,
    sql`SELECT COALESCE(sum(shares * price_cents), 0)::bigint AS vol, COALESCE(sum(shares), 0)::int AS shares FROM stock_xtrades WHERE company_id = ${id} AND created_at > now() - interval '24 hours'`,
    who.xuid ? sql`SELECT * FROM stock_offers WHERE company_id = ${id} AND xuid = ${who.xuid} AND status = 'open' ORDER BY id DESC` : [],
    who.xuid ? sql`SELECT shares FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}` : [],
    government(sql),
    who.xuid ? sql`SELECT balance_cents FROM bank_accounts WHERE xuid = ${who.xuid} AND kind = 'checking'` : [],
  ]);
  const founder = who.xuid && who.xuid === c.owner_xuid;
  const have = num(held[0]?.shares);
  const keep = founder ? founderMinKeepAt(Number(c.share_scale || 1)) : 0;
  const locked = founder && Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5;
  return json({
    ok: true, ticker: c.ticker, ...b,
    last: trades[0] ? num(trades[0].price_cents) : null,
    volume24: num(day.vol), shares24: day.shares,
    trades: trades.map((t) => ({ buyer: t.buyer_name, seller: t.seller_name, shares: t.shares, price: num(t.price_cents), at: t.created_at })),
    mine: mine.map(shapeOffer),
    canSell: locked ? 0 : Math.max(0, have - keep), founderLocked: Boolean(locked), founderKeep: keep,
    checking: chk[0] ? num(chk[0].balance_cents) : 0,
    feeBp: gov ? EXCHANGE_FEE_BP : 0, government: gov ? gov.name : null, days: OFFER_DAYS, maxOffers: MAX_OFFERS,
  });
}

// GET /api/exchange/mine: every open offer you have, on any company (Portfolio)
export async function myOffers(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, offers: [] });
  const rows = await sql`SELECT o.*, c.ticker, c.name AS company FROM stock_offers o JOIN companies c ON c.id = o.company_id WHERE o.xuid = ${who.xuid} AND o.status = 'open' ORDER BY o.id DESC LIMIT 50`;
  return json({ ok: true, offers: rows.map(shapeOffer) });
}

// POST /api/stocks/:id/offer { side: "ask" | "bid", shares, price (cents per share) }
export async function placeOffer(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `xoffer:${who.user.id}`);
  const body = await readJson(request);
  const side = body.side === "ask" ? "ask" : body.side === "bid" ? "bid" : null;
  if (!side) throw new HttpError(400, "Choose buy or sell.");
  const k = Math.floor(Number(body.shares));
  if (!(k >= 1 && k <= MAX_SHARES)) throw new HttpError(400, "Choose how many shares.");
  const price = Math.round(Number(body.price));
  if (!(price >= 1 && price <= MAX_PRICE)) throw new HttpError(400, `Choose a price between $0.01 and ${dollars(MAX_PRICE)} a share.`);
  const c = await loadActive(sql, Number(params.id));
  const id = Number(c.id);
  if (c.institution) throw new HttpError(403, "Banks, card networks and the government aren't traded on the stock market.");
  if (side === "bid" && !(await canSee(sql, c, who.xuid))) throw new HttpError(403, "This company is private. Ask its Founder for an invite to buy shares.");
  if (side === "bid" || c.entity === "sole") await sharesOpen(sql, c, who.xuid);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_offers WHERE xuid = ${who.xuid} AND status = 'open'`;
  if (n >= MAX_OFFERS) throw new HttpError(429, `You can have ${MAX_OFFERS} open offers at once. Cancel one first.`);

  let offerId;
  if (side === "ask") {
    const founder = c.owner_xuid === who.xuid;
    if (founder && Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5) throw new HttpError(403, `Founders can't sell shares in the first ${FOUNDER_LOCK_DAYS} days.`);
    const keep = founder ? founderMinKeepAt(Number(c.share_scale || 1)) : 0;
    const [h] = await sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}`;
    const have = num(h?.shares);
    if (have - k < keep) throw new HttpError(400, founder ? `Founders must keep at least ${keep} shares. You can offer up to ${Math.max(0, have - keep)}.` : have ? `You only own ${plural(have, "share")}.` : "You don't own any shares of this company.");
    const cost = Math.floor((num(h.cost_cents) * k) / have);
    // the shares leave your holding and wait in the offer
    const [o] = await sql`
      WITH h AS (UPDATE stock_holdings SET shares = shares - ${k}::int, cost_cents = GREATEST(0, cost_cents - ${cost}::bigint)
                  WHERE company_id = ${id} AND xuid = ${who.xuid} AND shares - ${k}::int >= ${keep}::int RETURNING 1)
      INSERT INTO stock_offers (company_id, side, xuid, name, shares, shares_total, price_cents, cost_cents)
        SELECT ${id}::bigint, 'ask', ${who.xuid}::text, ${who.name}::text, ${k}::int, ${k}::int, ${price}::bigint, ${cost}::bigint FROM h RETURNING id`;
    if (!o) throw new HttpError(409, "Your shares changed just now. Check how many you have and try again.");
    offerId = Number(o.id);
  } else {
    const total = k * price;
    const { checking } = await playerAccounts(sql, who.xuid);
    if (num(checking.balance_cents) < total) throw new HttpError(409, `A buy offer holds the money from your bank checking until it trades. You need ${dollars(total)} there and have ${dollars(num(checking.balance_cents))}.`);
    const memo = `Buy offer: ${plural(k, "share")} of ${c.ticker} at ${dollars(price)}`;
    const [o] = await sql`
      WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${total}::bigint WHERE id = ${Number(checking.id)}::bigint AND balance_cents >= ${total}::bigint RETURNING id, balance_cents),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-total}::bigint, balance_cents, 'exchange', ${memo}::text FROM d RETURNING 1)
      INSERT INTO stock_offers (company_id, side, xuid, name, shares, shares_total, price_cents)
        SELECT ${id}::bigint, 'bid', ${who.xuid}::text, ${who.name}::text, ${k}::int, ${k}::int, ${price}::bigint FROM d RETURNING id`;
    if (!o) throw new HttpError(409, "Your checking doesn't have enough. Nothing was held.");
    offerId = Number(o.id);
  }
  const r = await match(env, sql, c, offerId);
  const what = side === "ask" ? "sell" : "buy";
  let message;
  if (r.filled === k) message = `Done: you ${side === "ask" ? "sold" : "bought"} ${plural(k, "share")} of ${c.ticker} for ${dollars(r.cents)}${side === "ask" && r.fee ? ` (${dollars(r.fee)} trading tax)` : ""}.`;
  else if (r.filled) message = `${side === "ask" ? "Sold" : "Bought"} ${plural(r.filled, "share")} for ${dollars(r.cents)} right away. Your ${what} offer for the other ${plural(k - r.filled, "share")} at ${dollars(price)} is waiting for a ${side === "ask" ? "buyer" : "seller"}.`;
  else message = `Your ${what} offer is on the exchange: ${plural(k, "share")} of ${c.ticker} at ${dollars(price)} each. It trades when a ${side === "ask" ? "buyer" : "seller"} meets your price, and lasts ${OFFER_DAYS} days.`;
  return json({ ok: true, message, filled: r.filled });
}

// Trades the offer against the other side of the book while the prices meet. Returns what it traded.
export async function match(env, sql, c, offerId) {
  const id = Number(c.id);
  const gov = await government(sql);
  const govAcct = gov ? Number((await companyAccount(sql, gov.id, gov.name)).id) : null;
  let filled = 0, cents = 0, fee = 0;
  for (let i = 0; i < 25; i++) {
    const [me0] = await sql`SELECT * FROM stock_offers WHERE id = ${offerId} AND status = 'open'`;
    if (!me0 || me0.shares <= 0) break;
    const ask = me0.side === "ask";
    const [other] = ask
      ? await sql`SELECT * FROM stock_offers WHERE company_id = ${id} AND side = 'bid' AND status = 'open' AND shares > 0 AND xuid <> ${me0.xuid} AND price_cents >= ${me0.price_cents} ORDER BY price_cents DESC, id ASC LIMIT 1`
      : await sql`SELECT * FROM stock_offers WHERE company_id = ${id} AND side = 'ask' AND status = 'open' AND shares > 0 AND xuid <> ${me0.xuid} AND price_cents <= ${me0.price_cents} ORDER BY price_cents ASC, id ASC LIMIT 1`;
    if (!other) break;
    const bid = ask ? other : me0, sell = ask ? me0 : other;
    const k = Math.min(bid.shares, sell.shares);
    const r = await fill(sql, c, bid, sell, k, num(other.price_cents), govAcct);
    if (!r) continue;   // one of them changed: look again
    filled += k; cents += r.gross; if (ask) fee += r.fee;
    // tell the player whose offer was waiting
    await tell(env, sql, other.xuid, "Exchange trade", ask
      ? `You bought ${plural(k, "share")} of ${c.ticker} from ${me0.name} at ${dollars(r.price)} each (${dollars(r.gross)}).`
      : `You sold ${plural(k, "share")} of ${c.ticker} to ${me0.name} at ${dollars(r.price)} each. ${dollars(r.gross - r.fee)} went to your checking.`, `exchange-${other.id}`, "/community#companies");
  }
  if (cents >= BIG_TRADE) {
    const [o] = await sql`SELECT xuid, name, side FROM stock_offers WHERE id = ${offerId}`;
    if (o) {
      const { postTimeline } = await import("./feed.js");
      await postTimeline(sql, { kind: "sale", xuid: o.xuid, name: o.name, title: `${o.side === "ask" ? "sold" : "bought"} ${dollars(cents)} of ${c.ticker} shares`, detail: `${plural(filled, "share")} of ${c.name} on the stock exchange.`, icon: "coins", dedupe: `xtrade:${offerId}:${filled}` });
    }
  }
  return { filled, cents, fee };
}
const BIG_TRADE = 1_000_000; // $10,000 or more on the exchange shows on the Timeline

// One trade between a buy offer and a sell offer, in one statement. Returns null if either offer changed.
async function fill(sql, c, bid, sell, k, price, govAcct) {
  const id = Number(c.id);
  const gross = k * price;
  const fee = feeOf(gross, Boolean(govAcct));
  const refund = k * (num(bid.price_cents) - price);   // the buyer offered more than the trade price
  const [sellerChk, buyerChk] = await Promise.all([playerAccounts(sql, sell.xuid), playerAccounts(sql, bid.xuid)]).then(([s, b]) => [Number(s.checking.id), Number(b.checking.id)]);
  const memoSell = `Sold ${plural(k, "share")} of ${c.ticker} to ${bid.name} at ${dollars(price)}`;
  const memoRefund = `Bought ${plural(k, "share")} of ${c.ticker} for less than you offered`;
  const memoFee = `Trading tax: ${c.ticker} sale by ${sell.name}`;
  const [r] = await sql`
    WITH a AS (UPDATE stock_offers SET shares = shares - ${k}::int, status = CASE WHEN shares = ${k}::int THEN 'filled' ELSE 'open' END, updated_at = now()
                WHERE id = ${Number(sell.id)} AND side = 'ask' AND status = 'open' AND shares >= ${k}::int RETURNING id),
    b AS (UPDATE stock_offers SET shares = shares - ${k}::int, status = CASE WHEN shares = ${k}::int THEN 'filled' ELSE 'open' END, updated_at = now()
           WHERE id = ${Number(bid.id)} AND side = 'bid' AND status = 'open' AND shares >= ${k}::int RETURNING id),
    ok AS (SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM a) AND EXISTS (SELECT 1 FROM b)),
    hold AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT ${id}::bigint, ${bid.xuid}::text, ${bid.name}::text, ${k}::int, ${gross}::bigint FROM ok
             ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost_cents = stock_holdings.cost_cents + EXCLUDED.cost_cents RETURNING 1),
    sp AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${gross - fee}::bigint WHERE id = ${sellerChk}::bigint AND ${gross - fee}::bigint > 0 AND EXISTS (SELECT 1 FROM ok) RETURNING id, balance_cents),
    spt AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${gross - fee}::bigint, balance_cents, 'exchange sale', ${memoSell.slice(0, 140)}::text FROM sp RETURNING 1),
    rf AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${refund}::bigint WHERE id = ${buyerChk}::bigint AND ${refund}::bigint > 0 AND EXISTS (SELECT 1 FROM ok) RETURNING id, balance_cents),
    rft AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${refund}::bigint, balance_cents, 'exchange refund', ${memoRefund.slice(0, 140)}::text FROM rf RETURNING 1),
    gv AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${fee}::bigint WHERE id = ${govAcct}::bigint AND ${fee}::bigint > 0 AND EXISTS (SELECT 1 FROM ok) RETURNING id, balance_cents),
    gvt AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${fee}::bigint, balance_cents, 'trading tax', ${memoFee.slice(0, 140)}::text FROM gv RETURNING 1),
    tr AS (INSERT INTO stock_xtrades (company_id, buyer_xuid, buyer_name, seller_xuid, seller_name, shares, price_cents, fee_cents)
             SELECT ${id}::bigint, ${bid.xuid}::text, ${bid.name}::text, ${sell.xuid}::text, ${sell.name}::text, ${k}::int, ${price}::bigint, ${fee}::bigint FROM ok RETURNING 1)
    SELECT (SELECT count(*) FROM ok)::int AS n,
           1 / (CASE WHEN (SELECT count(*) FROM a) = (SELECT count(*) FROM b) THEN 1 ELSE 0 END) AS sane`.catch((e) => {
    if (/division by zero/.test(String(e.message))) return [{ n: 0 }];   // one offer changed: nothing happened
    throw e;
  });
  return r?.n ? { gross, fee, price } : null;
}

// Closes an offer and gives back what it holds (shares to the holding, money to checking). Returns true if it was open.
export async function closeOffer(sql, offerId, status = "cancelled", xuid = null) {
  const [r] = await sql`
    WITH o AS (UPDATE stock_offers SET status = ${status}::text, updated_at = now()
                WHERE id = ${offerId}::bigint AND status = 'open' AND (${xuid}::text IS NULL OR xuid = ${xuid}::text)
                RETURNING company_id, side, xuid, name, shares, shares_total, price_cents, cost_cents),
    h AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents)
            SELECT company_id, xuid, name, shares, floor(cost_cents::numeric * shares / GREATEST(shares_total, 1))::bigint FROM o WHERE side = 'ask' AND shares > 0
          ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost_cents = stock_holdings.cost_cents + EXCLUDED.cost_cents RETURNING 1),
    m AS (UPDATE bank_accounts b SET balance_cents = b.balance_cents + o.shares * o.price_cents FROM o
           WHERE b.xuid = o.xuid AND b.kind = 'checking' AND o.side = 'bid' AND o.shares > 0 RETURNING b.id, b.balance_cents, o.shares * o.price_cents AS amt),
    mt AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, amt, balance_cents, 'exchange refund', 'Buy offer closed: the money held for it' FROM m RETURNING 1)
    SELECT (SELECT count(*) FROM o)::int AS n, (SELECT side FROM o) AS side, (SELECT count(*) FROM m)::int AS paid`;
  if (r?.n && r.side === "bid" && !r.paid) {
    // no checking account yet (shouldn't happen: a bid is paid from it). Open one and pay it there.
    console.error("exchange: refund had no checking account", offerId);
  }
  return Boolean(r?.n);
}

// POST /api/exchange/offers/:id/cancel
export async function cancelOffer(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `xcancel:${who.user.id}`);
  const [o] = await sql`SELECT side FROM stock_offers WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND xuid = ${who.xuid} AND status = 'open'`;
  if (!o) throw new HttpError(404, "That offer isn't open any more.");
  if (o.side === "bid") await playerAccounts(sql, who.xuid);
  if (!(await closeOffer(sql, Number(params.id), "cancelled", who.xuid))) throw new HttpError(404, "That offer isn't open any more.");
  return json({ ok: true, message: o.side === "ask" ? "Offer cancelled. The shares are back in your portfolio." : "Offer cancelled. The money is back in your checking." });
}

// Every open offer of a company (it's being delisted or closed): everything goes back to its owner.
export async function closeCompanyOffers(sql, companyId) {
  const rows = await sql`SELECT id FROM stock_offers WHERE company_id = ${companyId} AND status = 'open'`;
  for (const r of rows) await closeOffer(sql, Number(r.id)).catch((e) => console.error("exchange close failed", e));
}

// Every 5 minutes: offers older than 30 days end; offers of companies that closed or became institutions end.
export async function cron(env) {
  const sql = getDb(env);
  const old = await sql`SELECT o.id, o.xuid, o.side, o.shares, c.ticker FROM stock_offers o JOIN companies c ON c.id = o.company_id
                         WHERE o.status = 'open' AND (o.created_at < now() - ${`${OFFER_DAYS} days`}::interval OR c.status <> 'active' OR c.institution IS NOT NULL) LIMIT 50`;
  for (const o of old) {
    if (await closeOffer(sql, Number(o.id), "cancelled")) {
      await tell(env, sql, o.xuid, "Exchange offer ended", `Your ${o.side === "ask" ? "sell" : "buy"} offer for ${plural(o.shares, "share")} of ${o.ticker} ended. ${o.side === "ask" ? "The shares are back in your portfolio." : "The money is back in your checking."}`, `exchange-${o.id}`, "/community#companies");
    }
  }
}

export const routes = [
  ["GET", "/api/stocks/:id/exchange", exchangeView],
  ["POST", "/api/stocks/:id/offer", placeOffer],
  ["GET", "/api/exchange/mine", myOffers],
  ["POST", "/api/exchange/offers/:id/cancel", cancelOffer],
];
