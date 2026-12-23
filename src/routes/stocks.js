// Stock market (the #Business channel in the Market category).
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
import { isOwner } from "../lib/names.js";
import { voiceStub } from "./voice.js";
import { queueReward, sendRewards } from "./rewards.js";
import {
  TOTAL_SHARES, FOUNDER_SHARES, POOL_START, FOUNDER_MIN_KEEP, FOUNDER_LOCK_DAYS, SEED_MIN, SEED_MAX, MAX_COMPANIES_PER_PLAYER,
  TICKER_RE, INDUSTRIES, BIZ_TIERS, quoteBuy, quoteSell, spot, maxBuy, MAX_PER_TRADE,
  quoteBuyAt, quoteSellAt, maxBuyAt, founderMinKeepAt,
} from "../../public/js/stock-math.js";
import { entityOf, filingNumber, PERIOD_DAYS, MAX_OPEN_FILINGS } from "../../public/js/entity-math.js";
import { notSole, requireId } from "../lib/entity.js";

// How many companies a player can run: the plan (Free 1, Galaxy+ 3, Galaxy Pro+ 5) plus the slots bought in the Store. The owner has no limit.
const PLAN_COMPANIES = { free: 1, plus: 3, pro: 5 };
async function companySlots(env, sql, userId, xuid) {
  const [u] = await sql`SELECT username, platform FROM users WHERE id = ${userId}`;
  if (u && isOwner(env, u.username, u.platform === "bedrock")) return { limit: null, plan: "owner", extra: 0 };
  const [r] = await sql`SELECT p.extra_companies, (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan FROM players p WHERE p.xuid = ${xuid}`;
  const plan = PLAN_COMPANIES[r?.plan] ? r.plan : "free";
  const extra = Number(r?.extra_companies || 0);
  return { limit: PLAN_COMPANIES[plan] + extra, plan, extra };
}

// The BIZ plan of a player (by their Minecraft id): follows their Galaxy plan. The owner counts as BIZ Pro+.
async function bizTier(env, sql, xuid) {
  if (!xuid) return "free";
  const [r] = await sql`SELECT u.username, u.platform, (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan
                          FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}`;
  if (r?.username && isOwner(env, r.username, r.platform === "bedrock")) return "pro";
  return BIZ_TIERS[r?.plan] ? r.plan : "free";
}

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
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_orders WHERE user_id = ${who.user.id} AND status = 'pending' AND kind IN ('found', 'buy', 'dividend')`;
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
    volume24: Number(c.vol24 || 0), status: c.status, createdAt: c.created_at, scale: Number(c.share_scale || 1), institution: c.institution || null, entity: c.entity || null, entityNumber: c.entity_number || "", salesStopped: Boolean(c.sales_stopped_at), maxBuy: maxBuyAt(pool, Number(c.share_scale || 1)), visibility: c.visibility || "public", industry: c.industry || "other", emoji: c.emoji || "", logo: c.logo || "", tagline: c.tagline || "", cover: c.cover || "", accent: c.accent || "", profitShare: Number(c.profit_share_bp || 0) / 100, ...extra,
  };
}

// GET /api/stocks
export async function listStocks(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const staffView = can(who.user, "manage_economy");   // staff (and the owner) see private companies too
  const rows = await sql`
    SELECT c.*,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - interval '24 hours' ORDER BY t.id DESC LIMIT 1) AS p24,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0,
      (SELECT COALESCE(sum(cents), 0) FROM stock_trades t WHERE t.company_id = c.id AND t.side IN ('buy', 'sell') AND t.created_at > now() - interval '24 hours') AS vol24
      FROM companies c WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.visibility = 'public' OR ${staffView}::boolean OR (${who.xuid}::text IS NOT NULL AND (c.owner_xuid = ${who.xuid}::text
        OR EXISTS (SELECT 1 FROM stock_holdings h WHERE h.company_id = c.id AND h.xuid = ${who.xuid}::text AND h.shares > 0)
        OR EXISTS (SELECT 1 FROM company_invites i WHERE i.company_id = c.id AND i.xuid = ${who.xuid}::text)
        OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${who.xuid}::text))))
      ORDER BY (c.reserve_cents::numeric / c.pool_shares) * c.shares_total DESC LIMIT 200`;
  const ids = rows.map((r) => Number(r.id));
  const trades = ids.length ? await sql`
    SELECT company_id, price_after FROM stock_trades WHERE company_id = ANY(${ids}::bigint[]) AND created_at > now() - interval '7 days' ORDER BY id LIMIT 6000` : [];
  const lines = new Map();
  for (const t of trades) { const l = lines.get(Number(t.company_id)) || []; l.push(Number(t.price_after)); lines.set(Number(t.company_id), l); }
  const held = who.xuid ? await sql`SELECT company_id, shares, cost_cents FROM stock_holdings WHERE xuid = ${who.xuid} AND shares > 0` : [];
  const mine = new Map(held.map((h) => [Number(h.company_id), h]));
  const orders = who.user ? await sql`SELECT id, kind, what, status, message, created_at FROM stock_orders WHERE user_id = ${who.user.id} ORDER BY id DESC LIMIT 10`.then((r) => r.map((o) => ({ id: Number(o.id), kind: o.kind, what: o.what, status: o.status, message: o.message, at: o.created_at }))) : [];
  const slots = who.xuid ? await companySlots(env, sql, who.user.id, who.xuid) : { limit: 1, plan: "free", extra: 0 };
  const mineCount = who.xuid ? (await sql`SELECT count(*)::int AS n FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`)[0].n : 0;
  const coRows = who.xuid ? await sql`SELECT company_id FROM company_members WHERE xuid = ${who.xuid} AND role = 'cofounder'` : [];
  const coSet = new Set(coRows.map((x) => Number(x.company_id)));
  const emRows = who.xuid ? await sql`SELECT company_id, title FROM company_employees WHERE xuid = ${who.xuid}` : [];
  const emSet = new Map(emRows.map((x) => [Number(x.company_id), x.title]));
  const invRows = who.xuid ? await sql`SELECT company_id FROM company_invites WHERE xuid = ${who.xuid}` : [];
  const invSet = new Set(invRows.map((x) => Number(x.company_id)));
  // What needs a Founder's attention: waiting job applications and a payday that is ready
  const todo = new Map();
  if (who.xuid) {
    const ownIds = rows.filter((r) => r.owner_xuid === who.xuid).map((r) => Number(r.id));
    if (ownIds.length) {
      const apps = await sql`SELECT company_id, count(*)::int AS n FROM company_applications WHERE company_id = ANY(${ownIds}::bigint[]) AND status = 'pending' GROUP BY company_id`;
      const pay = await sql`SELECT c.id FROM companies c WHERE c.id = ANY(${ownIds}::bigint[]) AND EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.wage_cents > 0) AND (c.last_payroll_at IS NULL OR c.last_payroll_at < now() - interval '24 hours')`;
      for (const x of apps) todo.set(Number(x.company_id), { applications: x.n });
      for (const x of pay) todo.set(Number(x.id), { ...(todo.get(Number(x.id)) || {}), payday: true });
    }
  }
  const ownerXuids = [...new Set(rows.map((r) => r.owner_xuid))];
  const tierRows = ownerXuids.length ? await sql`SELECT p.xuid, (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan FROM players p WHERE p.xuid = ANY(${ownerXuids}::text[])` : [];
  const tierOf = new Map(tierRows.map((t) => [t.xuid, BIZ_TIERS[t.plan] ? t.plan : "free"]));
  const watch = new Set((await sql`SELECT company_id FROM stock_watch WHERE user_id = ${who.user.id}`).map((w) => Number(w.company_id)));
  let value = 0, cost = 0;
  const companies = rows.map((r) => {
    const s = shape(r, { spark: downsample([...(lines.get(Number(r.id)) || []), spot(Number(r.reserve_cents), Number(r.pool_shares))], 24), mine: who.xuid === r.owner_xuid });
    const h = mine.get(s.id);
    if (h) {
      const sellNet = quoteSellAt(s.reserve, s.pool, Number(h.shares), s.scale)?.net ?? 0;
      s.held = { shares: Number(h.shares), cost: Number(h.cost_cents), value: sellNet, pnl: sellNet - Number(h.cost_cents) };
      value += sellNet; cost += Number(h.cost_cents);
    }
    s.watched = watch.has(s.id);
    s.role = s.mine ? "founder" : coSet.has(s.id) && h ? "cofounder" : emSet.has(s.id) ? "employee" : h ? "shareholder" : null;
    s.title = emSet.get(s.id) || null;
    s.invited = invSet.has(s.id);
    s.todo = todo.get(s.id) || null;
    s.tier = tierOf.get(r.owner_xuid) || "free";
    return s;
  });
  const pub = companies.filter((c) => c.visibility === "public" && (!c.entity || c.entity === "corp"));   // the stock market: corporations
  const cap = pub.reduce((a, c) => a + c.marketCap, 0);
  const capBefore = pub.reduce((a, c) => a + c.marketCap / (1 + c.change24 || 1), 0);
  const market = { companies: pub.length, cap, change24: capBefore > 0 ? (cap - capBefore) / capBefore : 0, volume24: pub.reduce((a, c) => a + c.volume24, 0),
    up: pub.filter((c) => c.change24 > 0.0005).length, down: pub.filter((c) => c.change24 < -0.0005).length };
  // top investors: what their shares are worth right now (the pool price, before fees)
  const price = new Map(pub.map((c) => [c.id, c.price]));
  const pubIds = pub.map((c) => c.id);
  const hold = pubIds.length ? await sql`SELECT xuid, name, company_id, shares FROM stock_holdings WHERE shares > 0 AND company_id = ANY(${pubIds}::bigint[]) LIMIT 5000` : [];
  const worth = new Map();
  for (const x of hold) { const w = worth.get(x.xuid) || { name: x.name, value: 0, positions: 0 }; w.value += Math.round(Number(x.shares) * (price.get(Number(x.company_id)) || 0)); w.positions += 1; worth.set(x.xuid, w); }
  const leaders = [...worth.values()].sort((a, b) => b.value - a.value).slice(0, 10);
  return json({
    ok: true, me: { linked: Boolean(who.xuid), name: who.name, balance: who.balance, canStaff: staffView },
    portfolio: { value, cost, pnl: value - cost, positions: held.length }, companies,
    orders, market, leaders,
    rules: { total: TOTAL_SHARES, founder: FOUNDER_SHARES, pool: POOL_START, seedMin: SEED_MIN, seedMax: SEED_MAX, founderMinKeep: FOUNDER_MIN_KEEP, lockDays: FOUNDER_LOCK_DAYS, maxPerTrade: MAX_PER_TRADE, maxCompanies: slots.limit, companies: mineCount, plan: slots.plan, extraSlots: slots.extra },
  });
}

const RANGES = { "1d": "1 day", "1w": "7 days", "1m": "30 days", all: "100 years" };

// GET /api/stocks/:id?range=1d|1w|1m|all
export async function stockDetail(request, env, ctx, url, params) {
  const sql = getDb(env);
  const range = Object.hasOwn(RANGES, url.searchParams.get("range")) ? url.searchParams.get("range") : "1w";
  const who = await me(request, env, sql);
  const id = Number(params.id);
  const [c] = await sql`SELECT c.*, (SELECT COALESCE(sum(cents), 0) FROM stock_trades t WHERE t.company_id = c.id AND t.side IN ('buy', 'sell') AND t.created_at > now() - interval '24 hours') AS vol24 FROM companies c WHERE c.id = ${id}`;
  notGov(c);
  if (!c || !(await canSee(sql, c, who.xuid, who.user))) throw new HttpError(404, "That company doesn't exist.");
  const [chart, holders, recent, mineRow, ath, divs, wrow, splits] = await Promise.all([
    sql`SELECT price_after, created_at FROM stock_trades WHERE company_id = ${id} AND side <> 'dividend' AND created_at > now() - ${RANGES[range]}::interval ORDER BY id DESC LIMIT 1500`,
    sql`SELECT name, xuid, shares FROM stock_holdings WHERE company_id = ${id} AND shares > 0 ORDER BY shares DESC LIMIT 8`,
    sql`SELECT name, side, shares, cents, created_at FROM stock_trades WHERE company_id = ${id} ORDER BY id DESC LIMIT 15`,
    who.xuid ? sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}` : Promise.resolve([]),
    sql`SELECT max(price_after) AS hi, min(price_after) FILTER (WHERE price_after > 0) AS lo FROM stock_trades WHERE company_id = ${id} AND side <> 'dividend'`,
    sql`SELECT COALESCE(sum(cents::numeric / NULLIF(shares, 0)), 0) AS per FROM stock_trades WHERE company_id = ${id} AND side = 'dividend' AND created_at > now() - interval '30 days'`,
    sql`SELECT 1 AS x FROM stock_watch WHERE user_id = ${who.user.id} AND company_id = ${id}`,
    sql`SELECT factor, created_at FROM stock_splits WHERE company_id = ${id} AND created_at > now() - ${RANGES[range]}::interval ORDER BY id`.catch(() => []),   // chart markers (table comes with the investor tools)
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
    founderSellable: s.mine ? (locked ? 0 : Math.max(0, heldShares - founderMinKeepAt(s.scale))) : null,
    splits: splits.map((x) => ({ factor: Number(x.factor), at: x.created_at })),
    range, stats: { high: Number(ath[0]?.hi || s.price), low: Number(ath[0]?.lo || s.price), dividend30: Number(divs[0]?.per || 0), yield30: s.price > 0 ? Number(divs[0]?.per || 0) / s.price : 0 },
    watched: wrow.length > 0,
    founderLocked: s.mine ? locked : null, nextDividend,
  });
}

// POST /api/stocks { name, ticker, kind, description, seed (cents), entity, industry, visibility }
// A sole proprietorship starts right away. An LLC or a corporation is an application: the money is held until the
// government approves it (registry.js) or it comes back.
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
  const industry = INDUSTRIES.some(([k]) => k === body.industry) ? body.industry : "other";
  const visibility = body.visibility === "private" ? "private" : "public";
  // an older form (the game before 2.166) doesn't say: public companies were what corporations are now
  const entity = entityOf(body.entity) ? body.entity : visibility === "public" ? "corp" : "llc";
  const p = { name, ticker, kind, description, seed: Math.floor(Number(body.seed)), industry, visibility, entity };
  try { return json(await runFound(env, sql, who, p)); }
  catch (e) { if (e.offline) return enqueue(sql, who, "found", null, p, `start ${name} (${ticker})`); throw e; }
}

async function runFound(env, sql, who, p) {
  const { name, ticker, seed, visibility = "public" } = p;
  const entity = entityOf(p.entity) ? p.entity : visibility === "private" ? "llc" : "corp", E = entityOf(entity);
  if (!(seed >= SEED_MIN && seed <= SEED_MAX)) throw new HttpError(400, `Put in between ${dollars(SEED_MIN)} and ${dollars(SEED_MAX)} to start the company.`);
  await requireId(sql, who.xuid, "start a company");
  const [{ n, soles, waiting }] = await sql`
    SELECT count(*)::int AS n, count(*) FILTER (WHERE entity = 'sole')::int AS soles,
           (SELECT count(*) FROM co_filings f WHERE f.xuid = ${who.xuid} AND f.kind = 'formation' AND f.status = 'pending')::int AS waiting
      FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (entity === "sole" && soles) throw new HttpError(403, "You can have one sole proprietorship. Start an LLC, or turn the one you have into one.");
  if (E.approval && waiting >= MAX_OPEN_FILINGS) throw new HttpError(429, `You have ${waiting} applications waiting. Wait for an answer first.`);
  const slots = await companySlots(env, sql, who.user.id, who.xuid);
  if (slots.limit != null && n + waiting >= slots.limit) throw new HttpError(403, `You're using ${slots.limit === 1 ? "your only company slot" : `all ${slots.limit} of your company slots`}${waiting ? " (applications that are waiting count too)" : ""}. Get more in the Store (Company slots, from $1.00), or upgrade to Galaxy+ (3) or Galaxy Pro+ (5).`);
  const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE ticker = ${ticker} OR lower(name) = lower(${name})
                           UNION ALL SELECT 1 FROM co_filings WHERE kind = 'formation' AND status = 'pending' AND (ticker = ${ticker} OR lower(co_name) = lower(${name})) LIMIT 1`;
  if (dupe) throw new HttpError(409, "A company already uses that name or ticker.");

  const fee = E.form, full = { ...p, entity, visibility };
  await debit(env, who.xuid, seed + fee, `${E.approval ? "Applied to start" : "Started"} ${ticker} (incl. ${dollars(fee)} filing fee)`);
  const registry = await import("./registry.js");
  try {
    if (E.approval) return await registry.fileFormation(env, sql, who, full, fee);
    const id = await createCompany(sql, who, full, fee);
    if (!id) throw new HttpError(409, "A company already uses that name or ticker.");
    await registry.recordFormation(env, sql, who, full, fee, id).catch((e) => console.error("filing record failed", e));
    return { ok: true, id, message: `${name} (${ticker}) is open. Filing fee paid: ${dollars(fee)}. File its report every 30 days to keep it in good standing.` };
  } catch (e) {
    await pay(env, sql, who.xuid, who.name, seed + fee, `Stock market: refund for starting ${ticker}`);
    if (e instanceof HttpError) throw new HttpError(e.status, `${e.message} Your money is on its way back.`);
    throw e;
  }
}

// Puts a company in the registry (the money was taken before). Returns its id, or null when the name or ticker is taken.
export async function createCompany(sql, who, { name, ticker, kind = "company", description = "", seed, industry = "other", visibility = "public", entity }, fee) {
  const price = seed / POOL_START;
  const [made] = await sql`
      WITH c AS (
        INSERT INTO companies (owner_xuid, owner_user_id, owner_name, name, ticker, kind, description, shares_total, pool_shares, reserve_cents, industry, visibility, filing_cents, entity, report_due_at, tax_due_at, tax_from)
        VALUES (${who.xuid}::text, ${who.user.id}::bigint, ${who.name}::text, ${name}::text, ${ticker}::text, ${kind}::text, ${description}::text, ${TOTAL_SHARES}::int, ${POOL_START}::int, ${seed}::bigint, ${industry}::text, ${visibility}::text, ${fee}::bigint,
                ${entity}::text, now() + make_interval(days => ${PERIOD_DAYS}::int), now() + make_interval(days => ${PERIOD_DAYS}::int), now())
        ON CONFLICT DO NOTHING RETURNING id),
      h AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT id, ${who.xuid}::text, ${who.name}::text, ${FOUNDER_SHARES}::int, ${seed}::bigint FROM c RETURNING 1),
      t AS (INSERT INTO stock_trades (company_id, xuid, name, side, shares, cents, price_after) SELECT id, ${who.xuid}::text, ${who.name}::text, 'found', ${FOUNDER_SHARES}::int, ${seed}::bigint, ${price}::numeric FROM c RETURNING 1)
      SELECT id FROM c`;
  if (!made) return null;
  const id = Number(made.id);
  await sql`UPDATE companies SET entity_number = ${filingNumber(entity, id)}::text WHERE id = ${id}`;
  if (visibility !== "private") {
    const { postTimeline } = await import("./feed.js");
    await postTimeline(sql, { kind: "business", xuid: who.xuid, name: who.name, title: `started a company: ${name} (${ticker})`, detail: description || "", icon: "briefcase", dedupe: `biz:${id}` }).catch((e) => console.error("company post failed", e));
  }
  return id;
}

// Who may buy shares: anyone in a corporation; in an LLC only the members its Founder invited; nobody in a sole proprietorship.
export async function sharesOpen(sql, c, xuid) {
  if (c.entity === "sole") throw new HttpError(403, `${c.name} is a sole proprietorship. It has no shares to buy.`);
  if (c.entity !== "llc" || xuid === c.owner_xuid) return;
  const [r] = await sql`SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM company_invites WHERE company_id = ${Number(c.id)} AND xuid = ${xuid}) OR EXISTS (SELECT 1 FROM stock_holdings WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND shares > 0)`;
  if (!r) throw new HttpError(403, `${c.name} is an LLC. Only members its Founder invites can own a share.`);
}

// The government and its agencies share the companies table (accounts, payroll) but they aren't companies: nothing in
// Galaxy Business, the stock market or the company pickers may show or open them. They're run in the Government app.
export const isGov = (c) => c?.institution === "government" || c?.institution === "agency";
export const notGov = (c) => { if (isGov(c)) throw new HttpError(404, `${c.name} is part of the government, not a company. Find it in the Government app: gov.galaxymc.us.`); return c; };

async function loadActive(sql, id) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  notGov(c);
  if (!c) throw new HttpError(404, "That company isn't on the market.");
  if (c.frozen_at) throw new HttpError(423, `This company is frozen by staff${c.frozen_reason ? `: ${c.frozen_reason}` : ""}.`);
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
  if (c.institution) throw new HttpError(403, "Banks, card networks and the government aren't traded on the stock market.");
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(403, "This company is private. Ask its Founder for an invite to buy shares.");
  await sharesOpen(sql, c, who.xuid);
  const scale = Number(c.share_scale || 1);
  const q = quoteBuyAt(Number(c.reserve_cents), Number(c.pool_shares), k, scale);
  if (!q) throw new HttpError(400, `You can buy 1 to ${maxBuyAt(Number(c.pool_shares), scale)} shares at a time.`);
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
  return json(await runSell(env, sql, who, { id, k, minNet: body.minNet != null ? Number(body.minNet) : null }));
}

async function runSell(env, sql, who, { id, k, minNet }) {
  const body = { minNet };
  const c = await loadActive(sql, id);
  const [h] = await sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}`;
  const have = Number(h?.shares || 0);
  if (have < k) throw new HttpError(400, have ? `You only own ${have} of these shares.` : "You don't own any shares of this company.");
  if (c.owner_xuid === who.xuid) {
    if (Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5) throw new HttpError(403, `Founders can't sell shares in the first ${FOUNDER_LOCK_DAYS} days.`);
    const keep = founderMinKeepAt(Number(c.share_scale || 1));
    if (have - k < keep) throw new HttpError(400, `Founders must keep at least ${keep} shares (30%). You can sell up to ${Math.max(0, have - keep)}.`);
  }
  const q = quoteSellAt(Number(c.reserve_cents), Number(c.pool_shares), k, Number(c.share_scale || 1));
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
  return { ok: true, message: `Sold ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker} for ${dollars(q.net)}. It's added to your balance.`, price: q.price };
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

export async function runDividend(env, sql, who, { id, per }) {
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

// Closes a company: every shareholder is paid their share of the pool's cash.
export async function doDelist(env, sql, c, why, actorName) {
  const id = Number(c.id);
  // open exchange offers first: their shares go back to the holders (so they're paid out below), their money to checking
  await import("./exchange.js").then((m) => m.closeCompanyOffers(sql, id)).catch((e) => console.error("exchange offers on delist failed", e));
  const reason = `Stock market: ${c.ticker} ${why}, your payout`;
  const done = await sql`
    WITH cc AS (SELECT id, reserve_cents, pool_shares, shares_total FROM companies WHERE id = ${id} AND status = 'active' FOR UPDATE),
    pays AS (INSERT INTO game_rewards (xuid, name, cents, reason)
              SELECT h.xuid, h.name, floor(cc.reserve_cents::numeric * h.shares / (cc.shares_total - cc.pool_shares))::bigint, ${reason}::text
                FROM stock_holdings h JOIN cc ON cc.id = h.company_id WHERE h.shares > 0 AND cc.shares_total > cc.pool_shares RETURNING 1),
    gone AS (DELETE FROM stock_holdings WHERE company_id = ${id} AND EXISTS (SELECT 1 FROM cc) RETURNING 1),
    upd AS (UPDATE companies SET status = 'delisted', reserve_cents = 0, delisted_at = now() WHERE id = ${id} AND id IN (SELECT id FROM cc) RETURNING id),
    tr AS (INSERT INTO stock_trades (company_id, xuid, name, side, price_after) SELECT id, '', ${actorName}::text, 'delist', 0 FROM upd RETURNING 1)
    SELECT (SELECT count(*) FROM upd)::int AS n, (SELECT count(*) FROM pays)::int AS paid`;
  await sendRewards(env, sql).catch(() => {});
  return Number(done[0]?.paid || 0);
}

// POST /api/stocks/:id/delist   (staff with "manage the economy"): everyone is paid their share of the pool
export async function delistCompany(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  if (!can(user, "manage_economy")) throw new HttpError(403, "Your rank can't manage the economy.");
  const id = Number(params.id);
  const c = await loadActive(sql, id);
  const paid = await doDelist(env, sql, c, "was delisted", user.username);
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'stock_delist', ${JSON.stringify({ id, ticker: c.ticker })}::jsonb)`;
  return json({ ok: true, message: `${c.name} was delisted. ${paid} shareholders were paid out of its pool.` });
}

// POST /api/stocks/orders/:id/cancel
export async function cancelOrder(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  const done = await sql`UPDATE stock_orders SET status = 'cancelled', message = 'You cancelled this.', done_at = now() WHERE id = ${Number(params.id)} AND user_id = ${user.id} AND status = 'pending' RETURNING id`;
  if (!done.length) throw new HttpError(404, "That action isn't waiting any more.");
  return json({ ok: true, message: "Cancelled." });
}

// ---- limit orders and stop-losses: they wait until the price reaches the number you chose ----
const CONDITIONAL = ["limit_buy", "limit_sell", "stop_loss"];
const MAX_CONDITIONAL = 10;
const ORDER_DAYS = 30;
const ORDER_NAMES = { limit_buy: "Buy", limit_sell: "Sell", stop_loss: "Stop-loss: sell" };

// POST /api/stocks/:id/order { type, shares, price (cents per share) }
export async function placeOrder(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockord:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request), k = whole(body.shares);
  const type = String(body.type);
  if (!CONDITIONAL.includes(type)) throw new HttpError(400, "Choose a limit buy, limit sell or stop-loss.");
  const target = Math.floor(Number(body.price));
  if (!(target >= 1)) throw new HttpError(400, "Choose a price.");
  const c = await loadActive(sql, id);
  if (c.institution) throw new HttpError(403, "Banks, card networks and the government aren't traded on the stock market.");
  if (type === "limit_buy" && !(await canSee(sql, c, who.xuid))) throw new HttpError(403, "This company is private. Ask its Founder for an invite to buy shares.");
  const now = spot(Number(c.reserve_cents), Number(c.pool_shares));
  if (type === "limit_buy" && target >= now) throw new HttpError(400, "A limit buy waits for the price to fall to your price, so it has to be lower than the price now. To buy now, use Buy.");
  if (type === "limit_sell" && target <= now) throw new HttpError(400, "A limit sell waits for the price to rise to your price, so it has to be higher than the price now. To sell now, use Sell.");
  if (type === "stop_loss" && target >= now) throw new HttpError(400, "A stop-loss sells if the price falls to your price, so it has to be lower than the price now.");
  const scale = Number(c.share_scale || 1);
  if (k > (type === "limit_buy" ? maxBuyAt(Number(c.pool_shares), scale) : 1000 * scale)) throw new HttpError(400, `You can trade up to ${MAX_PER_TRADE * scale} shares at a time.`);
  if (type !== "limit_buy") {
    const [h] = await sql`SELECT shares FROM stock_holdings WHERE company_id = ${id} AND xuid = ${who.xuid}`;
    if (Number(h?.shares || 0) < k) throw new HttpError(400, "You don't own that many shares.");
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_orders WHERE user_id = ${who.user.id} AND status = 'pending' AND kind = ANY(${CONDITIONAL}::text[])`;
  if (n >= MAX_CONDITIONAL) throw new HttpError(429, `You can have ${MAX_CONDITIONAL} price orders waiting at once. Cancel one first.`);
  const what = `${ORDER_NAMES[type]} ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker} when the price ${type === "limit_sell" ? "reaches" : "falls to"} ${dollars(target)}`;
  await sql`INSERT INTO stock_orders (user_id, xuid, name, kind, company_id, params, what) VALUES (${who.user.id}::bigint, ${who.xuid}::text, ${who.name}::text, ${type}::text, ${id}::bigint, ${JSON.stringify({ id, k, price: target })}::jsonb, ${what}::text)`;
  return json({ ok: true, queued: true, message: `Order placed: ${what}. It's checked every few minutes and lasts ${ORDER_DAYS} days. You can cancel it any time.` });
}

// POST /api/stocks/:id/watch { on }
export async function watchStock(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  const id = Number(params.id), body = await readJson(request);
  if (body.on) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_watch WHERE user_id = ${user.id}`;
    if (n >= 50) throw new HttpError(400, "Your watchlist is full (50).");
    await sql`INSERT INTO stock_watch (user_id, company_id) SELECT ${user.id}::bigint, id FROM companies WHERE id = ${id}::bigint ON CONFLICT DO NOTHING`;
  } else await sql`DELETE FROM stock_watch WHERE user_id = ${user.id} AND company_id = ${id}`;
  return json({ ok: true });
}

// GET /api/stocks/history: your own trades
export async function myHistory(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, trades: [] });
  const rows = await sql`SELECT t.side, t.shares, t.cents, t.created_at, c.name, c.ticker, c.id FROM stock_trades t JOIN companies c ON c.id = t.company_id WHERE t.xuid = ${who.xuid} ORDER BY t.id DESC LIMIT 60`;
  const divs = await sql`SELECT c.ticker, c.name, sum(g.cents)::bigint AS cents FROM game_rewards g JOIN companies c ON g.reason = 'Stock market: dividend from ' || c.ticker WHERE g.xuid = ${who.xuid} GROUP BY c.ticker, c.name`.catch(() => []);
  return json({ ok: true, trades: rows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, side: r.side, shares: r.shares, cents: Number(r.cents), at: r.created_at })),
    dividends: divs.map((d) => ({ ticker: d.ticker, name: d.name, cents: Number(d.cents) })) });
}

// Runs every 5 minutes: carries out the actions that were waiting for the game server, and the price orders whose price was reached.
export async function processOrders(env) {
  const sql = getDb(env);
  await sql`UPDATE stock_orders SET status = 'cancelled', message = 'It waited too long for the server, so it was cancelled. Nothing was taken.', done_at = now() WHERE status = 'pending' AND kind IN ('found', 'buy', 'dividend') AND created_at < now() - interval '48 hours'`;
  await sql`UPDATE stock_orders SET status = 'cancelled', message = ${`It reached its ${ORDER_DAYS} days without the price being reached, so it ended.`}, done_at = now() WHERE status = 'pending' AND kind = ANY(${CONDITIONAL}::text[]) AND created_at < now() - ${ORDER_DAYS + " days"}::interval`;
  await sql`UPDATE stock_orders SET status = 'failed', message = 'Something went wrong. Check your balance, and try again.', done_at = now() WHERE status = 'working' AND created_at < now() - interval '15 minutes'`;
  await sql`DELETE FROM stock_orders WHERE status <> 'pending' AND status <> 'working' AND done_at < now() - interval '7 days'`;
  const todo = await sql`SELECT id FROM stock_orders WHERE status = 'pending' ORDER BY id LIMIT 60`;
  let serverOffline = false;
  for (const { id } of todo) {
    const [peek] = await sql`SELECT kind, params FROM stock_orders WHERE id = ${id} AND status = 'pending'`;
    if (!peek) continue;
    const conditional = CONDITIONAL.includes(peek.kind);
    if (serverOffline && !(peek.kind === "limit_sell" || peek.kind === "stop_loss")) continue;
    if (conditional) {
      // only act when the price has reached the chosen number
      const [c] = await sql`SELECT reserve_cents, pool_shares, status FROM companies WHERE id = ${Number(peek.params.id)}`;
      if (!c || c.status !== "active") { await sql`UPDATE stock_orders SET status = 'cancelled', message = 'The company is no longer on the market.', done_at = now() WHERE id = ${id}`; continue; }
      const now = spot(Number(c.reserve_cents), Number(c.pool_shares));
      const hit = peek.kind === "limit_sell" ? now >= peek.params.price : now <= peek.params.price;
      if (!hit) continue;
    }
    const [o] = await sql`UPDATE stock_orders SET status = 'working' WHERE id = ${id} AND status = 'pending' RETURNING *`;
    if (!o) continue;
    const who = { user: { id: Number(o.user_id) }, xuid: o.xuid, name: o.name };
    const p = o.params;
    try {
      const r = o.kind === "found" ? await runFound(env, sql, who, p)
        : o.kind === "buy" || o.kind === "limit_buy" ? await runBuy(env, sql, who, { id: p.id, k: p.k, maxTotal: null })
        : o.kind === "limit_sell" || o.kind === "stop_loss" ? await runSell(env, sql, who, { id: p.id, k: p.k, minNet: null })
        : await runDividend(env, sql, who, p);
      await sql`UPDATE stock_orders SET status = 'done', message = ${r.message}, done_at = now() WHERE id = ${id}`;
    } catch (e) {
      if (e.offline) { await sql`UPDATE stock_orders SET status = 'pending' WHERE id = ${id}`; serverOffline = true; continue; }   // still offline: try again next time
      await sql`UPDATE stock_orders SET status = 'failed', message = ${bad(e) ? e.message : "Something went wrong. Nothing was lost."}, done_at = now() WHERE id = ${id}`;
    }
  }
}

// ---------- Company communities (inside the company sheet, never a channel) ----------
// Roles: Founder (the owner), Co-Founder (up to 3, picked by the Founder from the shareholders), Shareholder (owns 1+ shares).
// Only the people who own shares can read or write. Founder and Co-Founders post announcements and tidy up the board.
const MAX_COFOUNDERS = 3;
const POST_MAX = 280;
const KEEP_POSTS = 300;

// Who may see a private company: its founder, shareholders, employees and people the Founder invited (and staff,
// when the signed-in user is passed).
async function canSee(sql, c, xuid, user = null) {
  if (isGov(c)) return false;
  if (c.visibility !== "private") return true;
  if (user && can(user, "manage_economy")) return true;
  if (!xuid) return false;
  if (xuid === c.owner_xuid) return true;
  const [r] = await sql`SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM stock_holdings WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND shares > 0)
                                          OR EXISTS (SELECT 1 FROM company_invites WHERE company_id = ${Number(c.id)} AND xuid = ${xuid})
                                          OR EXISTS (SELECT 1 FROM company_employees WHERE company_id = ${Number(c.id)} AND xuid = ${xuid})`;
  return Boolean(r);
}

async function roleOf(sql, c, xuid) {
  if (!xuid || isGov(c)) return null;
  const [h] = await sql`SELECT shares FROM stock_holdings WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND shares > 0`;
  if (xuid === c.owner_xuid) return "founder";
  const [e] = await sql`SELECT 1 AS x FROM company_employees WHERE company_id = ${Number(c.id)} AND xuid = ${xuid}`;
  if (!h) return e ? "employee" : null;
  const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND role = 'cofounder'`;
  return m ? "cofounder" : e ? "employee" : h ? "shareholder" : null;
}
async function memberOnly(sql, who, id) {
  const c = await loadActive(sql, id);
  const role = await roleOf(sql, c, who.xuid);
  if (!role) throw new HttpError(403, "Only shareholders and employees can use this company's community. Buy a share to join.");
  return { c, role, mod: role === "founder" || role === "cofounder" };
}

// GET /api/stocks/:id/community
export async function communityView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id);
  const { c, role, mod } = await memberOnly(sql, who, id);
  const [posts, holders, cos, emps] = await Promise.all([
    sql`SELECT id, xuid, name, body, announcement, pinned, created_at FROM company_posts WHERE company_id = ${id} AND deleted_at IS NULL ORDER BY pinned DESC, id DESC LIMIT 80`,
    sql`SELECT name, xuid, shares FROM stock_holdings WHERE company_id = ${id} AND shares > 0 ORDER BY shares DESC LIMIT 200`,
    sql`SELECT xuid FROM company_members WHERE company_id = ${id} AND role = 'cofounder'`,
    sql`SELECT xuid, name, title FROM company_employees WHERE company_id = ${id}`,
  ]);
  const co = new Set(cos.map((x) => x.xuid));
  const em = new Map(emps.map((x) => [x.xuid, x]));
  const roleFor = (x) => (x === c.owner_xuid ? "founder" : co.has(x) ? "cofounder" : em.has(x) ? "employee" : "shareholder");
  const order = { founder: 0, cofounder: 1, employee: 2, shareholder: 3 };
  const seen = new Set(holders.map((x) => x.xuid));
  const members = [
    ...holders.map((x) => ({ name: x.name, shares: Number(x.shares), role: roleFor(x.xuid), title: em.get(x.xuid)?.title || null })),
    ...emps.filter((x) => !seen.has(x.xuid)).map((x) => ({ name: x.name, shares: 0, role: "employee", title: x.title })),
  ].sort((a, b) => order[a.role] - order[b.role] || b.shares - a.shares);
  return json({
    ok: true, role, canModerate: mod, isFounder: role === "founder", description: c.description, maxCofounders: MAX_COFOUNDERS,
    members,
    posts: posts.map((p) => ({ id: Number(p.id), name: p.name, role: roleFor(p.xuid), title: em.get(p.xuid)?.title || null, body: p.body, announcement: p.announcement, pinned: p.pinned, at: p.created_at, mine: p.xuid === who.xuid })),
  });
}

// POST /api/stocks/:id/posts { body, announcement }
export async function communityPost(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockpost:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request);
  const { mod } = await memberOnly(sql, who, id);
  const text = await clean(sql, body.body, POST_MAX, "Message");
  if (text.length < 1) throw new HttpError(400, "Write something first.");
  const announcement = Boolean(body.announcement) && mod;
  if (body.announcement && !mod) throw new HttpError(403, "Only the Founder and Co-Founders can post announcements.");
  await sql`INSERT INTO company_posts (company_id, xuid, name, body, announcement, pinned) VALUES (${id}::bigint, ${who.xuid}::text, ${who.name}::text, ${text}::text, ${announcement}::boolean, ${announcement}::boolean)`;
  await sql`DELETE FROM company_posts WHERE company_id = ${id} AND id < (SELECT id FROM company_posts WHERE company_id = ${id} ORDER BY id DESC OFFSET ${KEEP_POSTS}::int LIMIT 1)`;
  return json({ ok: true });
}

// POST /api/stocks/:id/posts/:pid/delete  and  /pin { on }
export async function communityDelete(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id), pid = Number(params.pid);
  const { mod } = await memberOnly(sql, who, id);
  const done = await sql`UPDATE company_posts SET deleted_at = now() WHERE id = ${pid} AND company_id = ${id} AND deleted_at IS NULL AND (xuid = ${who.xuid} OR ${mod}::boolean) RETURNING id`;
  if (!done.length) throw new HttpError(404, "You can't remove that.");
  return json({ ok: true });
}
export async function communityPin(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id), pid = Number(params.pid), body = await readJson(request);
  const { mod } = await memberOnly(sql, who, id);
  if (!mod) throw new HttpError(403, "Only the Founder and Co-Founders can pin.");
  const done = await sql`UPDATE company_posts SET pinned = ${Boolean(body.on)}::boolean WHERE id = ${pid} AND company_id = ${id} AND announcement AND deleted_at IS NULL RETURNING id`;
  if (!done.length) throw new HttpError(404, "Only announcements can be pinned.");
  return json({ ok: true });
}

// POST /api/stocks/:id/members { name, role: "cofounder" | "shareholder" }   (Founder only)
export async function communityRole(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `stockrole:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request);
  const { c, role } = await memberOnly(sql, who, id);
  if (role !== "founder") throw new HttpError(403, "Only the Founder can choose Co-Founders.");
  const [t] = await sql`SELECT xuid, name FROM stock_holdings WHERE company_id = ${id} AND lower(name) = lower(${String(body.name || "")}) AND shares > 0`;
  if (!t) throw new HttpError(404, "That person doesn't own shares of this company.");
  if (t.xuid === c.owner_xuid) throw new HttpError(400, "You're the Founder already.");
  if (body.role === "cofounder") {
    notSole(c, "have Co-Founders");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_members WHERE company_id = ${id} AND role = 'cofounder'`;
    if (n >= MAX_COFOUNDERS) throw new HttpError(400, `A company can have up to ${MAX_COFOUNDERS} Co-Founders. Remove one first.`);
    await sql`INSERT INTO company_members (company_id, xuid, name, role) VALUES (${id}::bigint, ${t.xuid}::text, ${t.name}::text, 'cofounder') ON CONFLICT (company_id, xuid) DO NOTHING`;
    return json({ ok: true, message: `${t.name} is now a Co-Founder.` });
  }
  await sql`DELETE FROM company_members WHERE company_id = ${id} AND xuid = ${t.xuid}`;
  return json({ ok: true, message: `${t.name} is a Shareholder again.` });
}

// POST /api/stocks/:id/about { description }   (Founder only)
export async function communityAbout(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id), body = await readJson(request);
  const { role } = await memberOnly(sql, who, id);
  if (role !== "founder") throw new HttpError(403, "Only the Founder can change the description.");
  const text = body.description ? await clean(sql, body.description, 200, "Description") : "";
  await sql`UPDATE companies SET description = ${text}::text WHERE id = ${id}`;
  return json({ ok: true, message: "Description saved." });
}

export { bizTier, me, linked, clean, loadActive, debit, pay, roleOf, canSee, memberOnly, dollars, whole };
