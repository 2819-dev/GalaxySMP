// Stock market (Marketplace > Stocks, no separate page).
// A player founds a company (or a shop) by putting cash into its pool. The company has 1,000 shares: the founder
// keeps 600 and the other 400 sit in the pool. Anyone can buy shares from the pool or sell them back, and every
// trade moves the price along a curve (see public/js/stock-math.js), so prices rise when people buy and fall when they
// sell. Founders can pay dividends to their shareholders.
//
// Money: balances live on the Minecraft server. Buying asks the plugin to take the money first ("stock" ask, answer
// ok/not). Selling, dividends and refunds are paid through the rewards queue (game_rewards), so they reach the player
// even if the server is offline. Every share move happens in ONE database statement that only goes through if the
// company's pool is exactly as we read it, so two trades at once can never both use the same state.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList } from "../lib/filter.js";
import { voiceStub } from "./voice.js";
import { queueReward, sendRewards } from "./rewards.js";
import {
  TOTAL_SHARES, FOUNDER_SHARES, POOL_START, FOUNDER_MIN_KEEP, FOUNDER_LOCK_DAYS, SEED_MIN, SEED_MAX, MAX_COMPANIES_PER_PLAYER,
  TICKER_RE, quoteBuy, quoteSell, spot, maxBuy, MAX_PER_TRADE,
} from "../../public/js/stock-math.js";

const dollars = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const MAX_DIVIDEND_TOTAL = 5_000_000;   // $50,000 per dividend

async function me(request, env, sql) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  const [p] = await sql`SELECT p.xuid, p.gamertag, p.balance_cents FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  return { user, xuid: p?.xuid || null, name: p?.gamertag || user.username, balance: p ? Number(p.balance_cents || 0) : null };
}
const linked = (who) => {
  if (!who.xuid) throw new HttpError(400, "Link your Minecraft account first (Account > Link), so we know which player you are.");
  return who;
};

// Takes money from a player's in-game balance (the server decides if they have enough).
async function debit(env, xuid, cents, note) {
  const answer = await voiceStub(env).fetch("https://voice/internal/ask", {
    method: "POST", body: JSON.stringify({ type: "stock", op: "debit", xuid, cents, note }),
  }).then((r) => r.json()).catch(() => ({ ok: false, message: "The server didn't answer. Nothing was taken." }));
  if (!answer.ok) {
    const e = new HttpError(answer.offline ? 503 : 409, answer.message || "The payment didn't go through. Nothing was taken.");
    e.offline = Boolean(answer.offline);   // the Minecraft server isn't connected: the action can wait in the queue
    throw e;
  }
}

// ---- actions that need the game server wait in a queue while it's offline, and run when it's back ----
const MAX_PENDING = 5;
async function enqueue(sql, who, kind, companyId, params, what) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_orders WHERE user_id = ${who.user.id} AND status = 'pending'`;
  if (n >= MAX_PENDING) throw new HttpError(429, `You already have ${MAX_PENDING} actions waiting for the server. Wait for them to finish or cancel one.`);
  if (kind === "found") {
    const [dupe] = await sql`SELECT 1 AS x FROM stock_orders WHERE status = 'pending' AND kind = 'found' AND (params->>'ticker' = ${params.ticker} OR lower(params->>'name') = lower(${params.name})) LIMIT 1`;
    if (dupe) throw new HttpError(409, "Someone is already waiting to start a company with that name or ticker.");
  }
  await sql`INSERT INTO stock_orders (user_id, xuid, name, kind, company_id, params, what) VALUES (${who.user.id}::bigint, ${who.xuid}::text, ${who.name}::text, ${kind}::text, ${companyId}::bigint, ${JSON.stringify(params)}::jsonb, ${what}::text)`;
  return json({ ok: true, queued: true, message: `The game server is offline, so this is waiting: ${what}. It will go through by itself when the server is back (you'll see it under "Waiting for the server"). The money is only taken then.` });
}

// Gives money back (or pays it out) through the rewards queue.
async function pay(env, sql, xuid, name, cents, reason) {
  if (cents > 0) await queueReward(sql, { xuid, name, cents, reason });
  await sendRewards(env, sql).catch(() => {});
}

const bad = (e) => e instanceof HttpError;
async function words(sql) {
  return compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`);
}
async function clean(sql, text, max, label) {
  const check = checkMessage(String(text || "").trim(), await words(sql), { allowLinks: false, maxLength: max });
  if (!check.ok) throw new HttpError(400, `${label}: ${check.message || "that isn't allowed."}`);
  return check.text;
}

const downsample = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round((i * (a.length - 1)) / (n - 1))]));

function shape(c, extra = {}) {
  const reserve = Number(c.reserve_cents), pool = Number(c.pool_shares), price = spot(reserve, pool);
  const base = c.p24 != null ? Number(c.p24) : c.p0 != null ? Number(c.p0) : price;
  return {
    id: Number(c.id), name: c.name, ticker: c.ticker, kind: c.kind, description: c.description, owner: c.owner_name,
    price, change24: base > 0 ? (price - base) / base : 0, marketCap: price * Number(c.shares_total), reserve, pool, total: Number(c.shares_total),
    volume24: Number(c.vol24 || 0), status: c.status, createdAt: c.created_at, maxBuy: maxBuy(pool), ...extra,
  };
}

// GET /api/stocks
export async function listStocks(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`
    SELECT c.*,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - interval '24 hours' ORDER BY t.id DESC LIMIT 1) AS p24,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0,
      (SELECT COALESCE(sum(cents), 0) FROM stock_trades t WHERE t.company_id = c.id AND t.side IN ('buy', 'sell') AND t.created_at > now() - interval '24 hours') AS vol24
      FROM companies c WHERE c.status = 'active' ORDER BY (c.reserve_cents::numeric / c.pool_shares) * c.shares_total DESC LIMIT 200`;
  const ids = rows.map((r) => Number(r.id));
  const trades = ids.length ? await sql`
    SELECT company_id, price_after FROM stock_trades WHERE company_id = ANY(${ids}::bigint[]) AND created_at > now() - interval '7 days' ORDER BY id LIMIT 6000` : [];
  const lines = new Map();
  for (const t of trades) { const l = lines.get(Number(t.company_id)) || []; l.push(Number(t.price_after)); lines.set(Number(t.company_id), l); }
  const held = who.xuid ? await sql`SELECT company_id, shares, cost_cents FROM stock_holdings WHERE xuid = ${who.xuid} AND shares > 0` : [];
  const mine = new Map(held.map((h) => [Number(h.company_id), h]));
  const orders = who.user ? await sql`SELECT id, kind, what, status, message, created_at FROM stock_orders WHERE user_id = ${who.user.id} ORDER BY id DESC LIMIT 10`.then((r) => r.map((o) => ({ id: Number(o.id), kind: o.kind, what: o.what, status: o.status, message: o.message, at: o.created_at }))) : [];
  let value = 0, cost = 0;
  const companies = rows.map((r) => {
    const s = shape(r, { spark: downsample([...(lines.get(Number(r.id)) || []), spot(Number(r.reserve_cents), Number(r.pool_shares))], 24), mine: who.xuid === r.owner_xuid });
    const h = mine.get(s.id);
    if (h) {
      const sellNet = quoteSell(s.reserve, s.pool, Number(h.shares))?.net ?? 0;
      s.held = { shares: Number(h.shares), cost: Number(h.cost_cents), value: sellNet, pnl: sellNet - Number(h.cost_cents) };
      value += sellNet; cost += Number(h.cost_cents);
    }
    return s;
  });
  return json({
    ok: true, me: { linked: Boolean(who.xuid), name: who.name, balance: who.balance, canStaff: can(who.user, "manage_economy") },
    portfolio: { value, cost, pnl: value - cost, positions: held.length }, companies,
    orders,
    rules: { total: TOTAL_SHARES, founder: FOUNDER_SHARES, pool: POOL_START, seedMin: SEED_MIN, seedMax: SEED_MAX, founderMinKeep: FOUNDER_MIN_KEEP, lockDays: FOUNDER_LOCK_DAYS, maxPerTrade: MAX_PER_TRADE, maxCompanies: MAX_COMPANIES_PER_PLAYER },
  });
}

// GET /api/stocks/:id
export async function stockDetail(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const id = Number(params.id);
  const [c] = await sql`SELECT c.*, (SELECT COALESCE(sum(cents), 0) FROM stock_trades t WHERE t.company_id = c.id AND t.side IN ('buy', 'sell') AND t.created_at > now() - interval '24 hours') AS vol24 FROM companies c WHERE c.id = ${id}`;
  if (!c) throw new HttpError(404, "That company doesn't exist.");
  const [chart, holders, recent, mineRow] = await Promise.all([
    sql`SELECT price_after, created_at FROM stock_trades WHERE company_id = ${id} AND side <> 'dividend' ORDER BY id DESC LIMIT 400`,
    sql`SELECT name, xuid, shares FROM stock_holdings WHERE company_id = ${id} AND shares > 0 ORDER BY shares DESC LIMIT 8`,
    sql`SELECT name, side, shares, cents, created_at FROM stock_trades WHERE company_id = ${id} ORDER BY id DESC LIMIT 15`,
    who.xuid ? sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}` : Promise.resolve([]),
  ]);
  const s = shape(c, { mine: who.xuid === c.owner_xuid });
  const heldShares = Number(mineRow[0]?.shares || 0);
  const locked = s.mine && Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5;
  const nextDividend = c.last_dividend_at ? new Date(new Date(c.last_dividend_at).getTime() + 864e5).toISOString() : null;
  return json({
    ok: true, company: s,
    chart: downsample(chart.reverse().map((r) => ({ p: Number(r.price_after), t: r.created_at })), 60),
    holders: holders.map((h) => ({ name: h.name, shares: Number(h.shares), pct: Number(h.shares) / s.total, founder: h.xuid === c.owner_xuid })),
    recent: recent.map((r) => ({ name: r.name, side: r.side, shares: r.shares, cents: Number(r.cents), at: r.created_at })),
    mine: heldShares ? { shares: heldShares, cost: Number(mineRow[0].cost_cents) } : null,
    founderSellable: s.mine ? (locked ? 0 : Math.max(0, heldShares - FOUNDER_MIN_KEEP)) : null,
    founderLocked: s.mine ? locked : null, nextDividend,
  });
}

// POST /api/stocks { name, ticker, kind, description, seed (cents) }
export async function foundCompany(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockfound:${who.user.id}`);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 28, "Name");
  if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
  const ticker = String(body.ticker || "").toUpperCase();
  if (!TICKER_RE.test(ticker)) throw new HttpError(400, "The ticker is 3 to 5 capital letters, like GLXY.");
  const kind = body.kind === "shop" ? "shop" : "company";
  const description = body.description ? await clean(sql, body.description, 200, "Description") : "";
  await clean(sql, ticker, 5, "Ticker");
  const p = { name, ticker, kind, description, seed: Math.floor(Number(body.seed)) };
  try { return json(await runFound(env, sql, who, p)); }
  catch (e) { if (e.offline) return enqueue(sql, who, "found", null, p, `start ${name} (${ticker})`); throw e; }
}

async function runFound(env, sql, who, { name, ticker, kind, description, seed }) {
  if (!(seed >= SEED_MIN && seed <= SEED_MAX)) throw new HttpError(400, `Put in between ${dollars(SEED_MIN)} and ${dollars(SEED_MAX)} to start the company.`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active'`;
  if (n >= MAX_COMPANIES_PER_PLAYER) throw new HttpError(400, `You can run up to ${MAX_COMPANIES_PER_PLAYER} companies at a time.`);
  const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE ticker = ${ticker} OR lower(name) = lower(${name}) LIMIT 1`;
  if (dupe) throw new HttpError(409, "A company already uses that name or ticker.");

  await debit(env, who.xuid, seed, `Started ${ticker}`);
  const price = seed / POOL_START;
  let created;
  try {
    created = await sql`
      WITH c AS (
        INSERT INTO companies (owner_xuid, owner_user_id, owner_name, name, ticker, kind, description, shares_total, pool_shares, reserve_cents)
        VALUES (${who.xuid}::text, ${who.user.id}::bigint, ${who.name}::text, ${name}::text, ${ticker}::text, ${kind}::text, ${description}::text, ${TOTAL_SHARES}::int, ${POOL_START}::int, ${seed}::bigint)
        ON CONFLICT DO NOTHING RETURNING id),
      h AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT id, ${who.xuid}::text, ${who.name}::text, ${FOUNDER_SHARES}::int, ${seed}::bigint FROM c RETURNING 1),
      t AS (INSERT INTO stock_trades (company_id, xuid, name, side, shares, cents, price_after) SELECT id, ${who.xuid}::text, ${who.name}::text, 'found', ${FOUNDER_SHARES}::int, ${seed}::bigint, ${price}::numeric FROM c RETURNING 1)
      SELECT id FROM c`;
  } catch (e) {
    await pay(env, sql, who.xuid, who.name, seed, `Stock market: refund for starting ${ticker}`);
    throw e;
  }
  if (!created.length) {
    await pay(env, sql, who.xuid, who.name, seed, `Stock market: refund for starting ${ticker}`);
    throw new HttpError(409, "A company already uses that name or ticker. You weren't charged.");
  }
  return { ok: true, id: Number(created[0].id), message: `${name} (${ticker}) is now listed. You own ${FOUNDER_SHARES} of its ${TOTAL_SHARES} shares.` };
}

async function loadActive(sql, id) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't on the market.");
  return c;
}
const whole = (v) => {
  const k = Math.floor(Number(v));
  if (!Number.isFinite(k) || k < 1) throw new HttpError(400, "Choose how many shares.");
  return k;
};

// POST /api/stocks/:id/buy { shares, maxTotal }
export async function buyShares(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockbuy:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request), k = whole(body.shares);
  const p = { id, k, maxTotal: body.maxTotal != null ? Number(body.maxTotal) : null };
  try { return json(await runBuy(env, sql, who, p)); }
  catch (e) { if (e.offline) { const c = await loadActive(sql, id); return enqueue(sql, who, "buy", id, p, `buy ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker}`); } throw e; }
}

async function runBuy(env, sql, who, { id, k, maxTotal }) {
  const body = { maxTotal };
  const c = await loadActive(sql, id);
  const q = quoteBuy(Number(c.reserve_cents), Number(c.pool_shares), k);
  if (!q) throw new HttpError(400, `You can buy 1 to ${maxBuy(Number(c.pool_shares))} shares at a time.`);
  if (body.maxTotal != null && q.total > Number(body.maxTotal)) throw new HttpError(409, "The price moved. Check the new price and try again.");
  await debit(env, who.xuid, q.total, `Bought ${k} ${c.ticker}`);
  const reason = `Stock market: your share of fees from ${c.ticker}`;
  let done;
  try {
    done = await sql`
      WITH upd AS (
        UPDATE companies SET reserve_cents = ${q.reserve}::bigint, pool_shares = ${q.pool}::int
         WHERE id = ${id} AND status = 'active' AND reserve_cents = ${c.reserve_cents} AND pool_shares = ${c.pool_shares} RETURNING id),
      hold AS (
        INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT id, ${who.xuid}::text, ${who.name}::text, ${k}::int, ${q.total}::bigint FROM upd
        ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost_cents = stock_holdings.cost_cents + EXCLUDED.cost_cents, name = EXCLUDED.name RETURNING 1),
      tr AS (INSERT INTO stock_trades (company_id, xuid, name, side, shares, cents, price_after) SELECT id, ${who.xuid}::text, ${who.name}::text, 'buy', ${k}::int, ${q.total}::bigint, ${q.price}::numeric FROM upd RETURNING 1),
      own AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${c.owner_xuid}::text, ${c.owner_name}::text, ${q.ownerCut}::bigint, ${reason}::text FROM upd WHERE ${q.ownerCut}::bigint > 0 RETURNING 1)
      SELECT count(*)::int AS n FROM upd`;
  } catch (e) {
    await pay(env, sql, who.xuid, who.name, q.total, `Stock market: refund, ${c.ticker} purchase didn't finish`);
    throw e;
  }
  if (!done[0]?.n) {
    await pay(env, sql, who.xuid, who.name, q.total, `Stock market: refund, ${c.ticker} price moved`);
    throw new HttpError(409, "The price moved while you were buying, so nothing was bought. Your money is on its way back. Try again.");
  }
  await sendRewards(env, sql).catch(() => {});
  return { ok: true, message: `Bought ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker} for ${dollars(q.total)}.`, price: q.price };
}

// POST /api/stocks/:id/sell { shares, minNet }
export async function sellShares(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stocksell:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request), k = whole(body.shares);
  const c = await loadActive(sql, id);
  const [h] = await sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}`;
  const have = Number(h?.shares || 0);
  if (have < k) throw new HttpError(400, have ? `You only own ${have} of these shares.` : "You don't own any shares of this company.");
  if (c.owner_xuid === who.xuid) {
    if (Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5) throw new HttpError(403, `Founders can't sell shares in the first ${FOUNDER_LOCK_DAYS} days.`);
    if (have - k < FOUNDER_MIN_KEEP) throw new HttpError(400, `Founders must keep at least ${FOUNDER_MIN_KEEP} shares (30%). You can sell up to ${Math.max(0, have - FOUNDER_MIN_KEEP)}.`);
  }
  const q = quoteSell(Number(c.reserve_cents), Number(c.pool_shares), k);
  if (!q || q.net < 1) throw new HttpError(400, "That's too small to sell.");
  if (body.minNet != null && q.net < Number(body.minNet)) throw new HttpError(409, "The price moved. Check the new price and try again.");
  const costShare = Math.floor((Number(h.cost_cents) * k) / have);
  const reasonSell = `Stock market: sold ${k} ${c.ticker}`;
  const reasonOwn = `Stock market: your share of fees from ${c.ticker}`;
  const done = await sql`
    WITH upd AS (
      UPDATE companies SET reserve_cents = ${q.reserve}::bigint, pool_shares = ${q.pool}::int
       WHERE id = ${id} AND status = 'active' AND reserve_cents = ${c.reserve_cents} AND pool_shares = ${c.pool_shares} RETURNING id),
    hold AS (
      UPDATE stock_holdings SET shares = shares - ${k}::int, cost_cents = GREATEST(0, cost_cents - ${costShare}::bigint)
       WHERE company_id = ${id} AND xuid = ${who.xuid} AND shares >= ${k}::int AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    tr AS (INSERT INTO stock_trades (company_id, xuid, name, side, shares, cents, price_after) SELECT id, ${who.xuid}::text, ${who.name}::text, 'sell', ${k}::int, ${q.net}::bigint, ${q.price}::numeric FROM upd WHERE EXISTS (SELECT 1 FROM hold) RETURNING 1),
    pay AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${who.xuid}::text, ${who.name}::text, ${q.net}::bigint, ${reasonSell}::text FROM upd WHERE EXISTS (SELECT 1 FROM hold) RETURNING 1),
    own AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${c.owner_xuid}::text, ${c.owner_name}::text, ${q.ownerCut}::bigint, ${reasonOwn}::text FROM upd WHERE EXISTS (SELECT 1 FROM hold) AND ${q.ownerCut}::bigint > 0 RETURNING 1)
    SELECT (SELECT count(*) FROM upd)::int AS n, (SELECT count(*) FROM hold)::int AS m`;
  if (!done[0]?.n || !done[0]?.m) throw new HttpError(409, "The price moved while you were selling, so nothing was sold. Try again.");
  await sendRewards(env, sql).catch(() => {});
  return json({ ok: true, message: `Sold ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker} for ${dollars(q.net)}. It's added to your balance.`, price: q.price });
}

// POST /api/stocks/:id/dividend { perShare (cents) }   (the founder, once a day)
export async function payDividend(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockdiv:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request);
  const p = { id, per: Math.floor(Number(body.perShare)) };
  try { return json(await runDividend(env, sql, who, p)); }
  catch (e) { if (e.offline) { const c = await loadActive(sql, id); return enqueue(sql, who, "dividend", id, p, `pay a dividend of ${dollars(p.per)} per share for ${c.ticker}`); } throw e; }
}

async function runDividend(env, sql, who, { id, per }) {
  const c = await loadActive(sql, id);
  if (c.owner_xuid !== who.xuid) throw new HttpError(403, "Only the founder can pay a dividend.");
  if (!(per >= 1 && per <= 100_000)) throw new HttpError(400, "Choose a dividend of at least 1 cent per share.");
  if (c.last_dividend_at && Date.now() < new Date(c.last_dividend_at).getTime() + 864e5) throw new HttpError(429, "You can pay one dividend a day.");
  const [{ others }] = await sql`SELECT COALESCE(sum(shares), 0)::int AS others FROM stock_holdings WHERE company_id = ${id} AND xuid <> ${who.xuid} AND shares > 0`;
  if (!others) throw new HttpError(400, "Nobody else owns shares yet, so there's nobody to pay.");
  const total = per * others;
  if (total > MAX_DIVIDEND_TOTAL) throw new HttpError(400, `A dividend can be at most ${dollars(MAX_DIVIDEND_TOTAL)} in total. Lower the amount per share.`);
  await debit(env, who.xuid, total, `Dividend from ${c.ticker}`);
  const reason = `Stock market: dividend from ${c.ticker}`;
  let done;
  try {
    done = await sql`
      WITH upd AS (UPDATE companies SET last_dividend_at = now() WHERE id = ${id} AND status = 'active' AND (last_dividend_at IS NULL OR last_dividend_at < now() - interval '1 day') RETURNING id),
      pays AS (INSERT INTO game_rewards (xuid, name, cents, reason)
                SELECT h.xuid, h.name, (h.shares * ${per}::int)::bigint, ${reason}::text FROM stock_holdings h, upd WHERE h.company_id = ${id} AND h.xuid <> ${who.xuid} AND h.shares > 0 RETURNING cents),
      tr AS (INSERT INTO stock_trades (company_id, xuid, name, side, shares, cents, price_after) SELECT id, ${who.xuid}::text, ${who.name}::text, 'dividend', ${others}::int, ${total}::bigint, ${spot(Number(c.reserve_cents), Number(c.pool_shares))}::numeric FROM upd RETURNING 1)
      SELECT count(*)::int AS n, COALESCE((SELECT sum(cents) FROM pays), 0)::bigint AS paid FROM upd`;
  } catch (e) {
    await pay(env, sql, who.xuid, who.name, total, `Stock market: dividend refund for ${c.ticker}`);
    throw e;
  }
  if (!done[0]?.n) {
    await pay(env, sql, who.xuid, who.name, total, `Stock market: dividend refund for ${c.ticker}`);
    throw new HttpError(429, "You can pay one dividend a day. Your money is on its way back.");
  }
  await sendRewards(env, sql).catch(() => {});
  return { ok: true, message: `Paid ${dollars(total)} to your shareholders (${dollars(per)} per share).` };
}

// POST /api/stocks/:id/delist   (staff with "manage the economy"): everyone is paid their share of the pool
export async function delistCompany(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  if (!can(user, "manage_economy")) throw new HttpError(403, "Your rank can't manage the economy.");
  const id = Number(params.id);
  const c = await loadActive(sql, id);
  const reason = `Stock market: ${c.ticker} was delisted, your payout`;
  const done = await sql`
    WITH cc AS (SELECT id, reserve_cents, pool_shares, shares_total FROM companies WHERE id = ${id} AND status = 'active' FOR UPDATE),
    pays AS (INSERT INTO game_rewards (xuid, name, cents, reason)
              SELECT h.xuid, h.name, floor(cc.reserve_cents::numeric * h.shares / (cc.shares_total - cc.pool_shares))::bigint, ${reason}::text
                FROM stock_holdings h JOIN cc ON cc.id = h.company_id WHERE h.shares > 0 AND cc.shares_total > cc.pool_shares RETURNING 1),
    gone AS (DELETE FROM stock_holdings WHERE company_id = ${id} AND EXISTS (SELECT 1 FROM cc) RETURNING 1),
    upd AS (UPDATE companies SET status = 'delisted', reserve_cents = 0, delisted_at = now() WHERE id = ${id} AND id IN (SELECT id FROM cc) RETURNING id),
    tr AS (INSERT INTO stock_trades (company_id, xuid, name, side, price_after) SELECT id, '', ${user.username}::text, 'delist', 0 FROM upd RETURNING 1)
    SELECT (SELECT count(*) FROM upd)::int AS n, (SELECT count(*) FROM pays)::int AS paid`;
  await sendRewards(env, sql).catch(() => {});
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'stock_delist', ${JSON.stringify({ id, ticker: c.ticker })}::jsonb)`;
  return json({ ok: true, message: `${c.name} was delisted. ${done[0]?.paid || 0} shareholders were paid out of its pool.` });
}

// POST /api/stocks/orders/:id/cancel
export async function cancelOrder(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  const done = await sql`UPDATE stock_orders SET status = 'cancelled', message = 'You cancelled this.', done_at = now() WHERE id = ${Number(params.id)} AND user_id = ${user.id} AND status = 'pending' RETURNING id`;
  if (!done.length) throw new HttpError(404, "That action isn't waiting any more.");
  return json({ ok: true, message: "Cancelled." });
}

// Runs every 5 minutes: carries out the actions that were waiting for the game server.
export async function processOrders(env) {
  const sql = getDb(env);
  await sql`UPDATE stock_orders SET status = 'cancelled', message = 'It waited too long for the server, so it was cancelled. Nothing was taken.', done_at = now() WHERE status = 'pending' AND created_at < now() - interval '48 hours'`;
  await sql`UPDATE stock_orders SET status = 'failed', message = 'Something went wrong. Check your balance, and try again.', done_at = now() WHERE status = 'working' AND created_at < now() - interval '15 minutes'`;
  await sql`DELETE FROM stock_orders WHERE status <> 'pending' AND status <> 'working' AND done_at < now() - interval '7 days'`;
  const todo = await sql`SELECT id FROM stock_orders WHERE status = 'pending' ORDER BY id LIMIT 30`;
  for (const { id } of todo) {
    const [o] = await sql`UPDATE stock_orders SET status = 'working' WHERE id = ${id} AND status = 'pending' RETURNING *`;
    if (!o) continue;
    const who = { user: { id: Number(o.user_id) }, xuid: o.xuid, name: o.name };
    const p = o.params;
    try {
      const r = o.kind === "found" ? await runFound(env, sql, who, p) : o.kind === "buy" ? await runBuy(env, sql, who, p) : await runDividend(env, sql, who, p);
      await sql`UPDATE stock_orders SET status = 'done', message = ${r.message}, done_at = now() WHERE id = ${id}`;
    } catch (e) {
      if (e.offline) { await sql`UPDATE stock_orders SET status = 'pending' WHERE id = ${id}`; break; }   // still offline: try again next time
      await sql`UPDATE stock_orders SET status = 'failed', message = ${bad(e) ? e.message : "Something went wrong. Nothing was lost."}, done_at = now() WHERE id = ${id}`;
    }
  }
}
