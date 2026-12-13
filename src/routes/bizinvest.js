// Galaxy Business investor tools: better dividends (history, preview, a standing policy), share splits and buybacks,
// and shareholder votes. Money rules follow stocks.js: debits go through the game server (and wait for it, never half
// happen), credits go through the rewards queue, every change to shared state is ONE statement guarded by the state we read.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { notify } from "./notify.js";
import { me, linked, clean, loadActive, canSee, debit, pay, dollars, runDividend } from "./stocks.js";
import {
  spot, SPLIT_FACTORS, SPLIT_COOLDOWN_DAYS, SPLIT_MIN_PRICE, MAX_SHARE_SCALE, BUYBACK_WEEKLY, DIVIDEND_POLICY_DAYS, MAX_DIVIDEND_PER_SHARE,
  quoteBuyAt, maxBuyAt, previewSplit, buybackAllowance, founderMinKeepAt,
} from "../../public/js/stock-math.js";

const MAX_DIVIDEND_TOTAL = 5_000_000;   // $50,000 per dividend (same limit as a manual dividend)
const DIV_REASON = (ticker) => `Stock market: dividend from ${ticker}`;
const DIV_PREFIX = "Stock market: dividend from ";
const MAX_OPEN_PROPOSALS = 2;
const VOTE_MIN_PCT = 5;                 // a shareholder needs 5% of the shares to open a vote
const DAY = 864e5;
const num = (v) => Number(v || 0);
const round4 = (v) => Math.round(v * 1e4) / 1e4;

// ---------- who is calling ----------
async function asFounder(request, env, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const c = await loadActive(sql, Number(params.id));
  if (c.owner_xuid !== who.xuid) throw new HttpError(403, "Only the Founder can do that.");
  return { sql, who, c, id: Number(c.id), scale: num(c.share_scale) || 1 };
}
async function asViewer(request, env, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  return { sql, who, c, id: Number(c.id), scale: num(c.share_scale) || 1 };
}
const say = async (env, userIds, title, body, tag) => {
  const ids = [...new Set(userIds.map(Number).filter(Boolean))].slice(0, 500);
  if (!ids.length) return;
  try { await notify(env, ids, "business", { title, body, url: "/", tag }); } catch { /* best effort */ }
};
async function holderUsers(sql, companyId) {
  const rows = await sql`SELECT DISTINCT u.id FROM stock_holdings h JOIN players p ON p.xuid = h.xuid JOIN users u ON u.mc_uuid = p.uuid WHERE h.company_id = ${companyId} AND h.shares > 0 LIMIT 500`;
  return rows.map((r) => Number(r.id));
}
const othersOf = async (sql, c) => num((await sql`SELECT COALESCE(sum(shares), 0)::int AS n FROM stock_holdings WHERE company_id = ${Number(c.id)} AND xuid <> ${c.owner_xuid} AND shares > 0`)[0].n);
const priceOf = (c) => spot(num(c.reserve_cents), num(c.pool_shares));
const sharesOf = async (sql, c, xuid) => num((await sql`SELECT shares FROM stock_holdings WHERE company_id = ${Number(c.id)} AND xuid = ${xuid}`)[0]?.shares);

// =====================================================================================================
// 21. Dividends
// =====================================================================================================
function dividendNumbers(c, others, per, balance) {
  const price = priceOf(c);
  const total = per * others;
  const nextAt = c.last_dividend_at ? new Date(new Date(c.last_dividend_at).getTime() + DAY) : null;
  const waiting = nextAt && nextAt.getTime() > Date.now();
  return {
    per, eligibleShares: others, total, price, yieldPct: price > 0 ? (per / price) * 100 : 0,
    cap: MAX_DIVIDEND_TOTAL, capOk: total <= MAX_DIVIDEND_TOTAL, maxPerShare: others ? Math.min(MAX_DIVIDEND_PER_SHARE, Math.floor(MAX_DIVIDEND_TOTAL / others)) : MAX_DIVIDEND_PER_SHARE,
    canPayNow: !waiting && others > 0 && per >= 1 && per <= MAX_DIVIDEND_PER_SHARE && total <= MAX_DIVIDEND_TOTAL,
    nextAllowedAt: waiting ? nextAt.toISOString() : null, balance, enough: balance == null ? null : balance >= total,
  };
}

// GET /api/biz/:id/dividend-preview?per=   (Founder)
export async function dividendPreview(request, env, ctx, url, params) {
  const { sql, who, c } = await asFounder(request, env, params);
  const per = Math.floor(Number(url.searchParams.get("per")));
  const others = await othersOf(sql, c);
  const [pol] = await sql`SELECT per_cents, every_days, enabled, next_run_at, last_run_at, last_result FROM dividend_policy WHERE company_id = ${Number(c.id)}`;
  return json({ ok: true, ...dividendNumbers(c, others, Number.isFinite(per) && per > 0 ? per : 0, who.balance), policy: policyShape(pol) });
}

function policyShape(p) {
  if (!p) return null;
  return { perShare: num(p.per_cents), everyDays: num(p.every_days), enabled: Boolean(p.enabled), nextRunAt: p.next_run_at, lastRunAt: p.last_run_at, lastResult: p.last_result || "" };
}

// Every dividend with who got what: the payout rows share the moment of the dividend.
async function dividendEvents(sql, c, limit) {
  const ev = await sql`SELECT id, cents, shares, created_at FROM stock_trades WHERE company_id = ${Number(c.id)} AND side = 'dividend' ORDER BY id DESC LIMIT ${limit}`;
  if (!ev.length) return [];
  const oldest = ev[ev.length - 1].created_at;
  const rows = await sql`SELECT name, xuid, cents, created_at FROM game_rewards WHERE reason = ${DIV_REASON(c.ticker)} AND created_at >= ${oldest}::timestamptz - interval '5 seconds' ORDER BY id DESC LIMIT 2000`;
  return ev.map((e) => {
    const t = new Date(e.created_at).getTime();
    const to = rows.filter((r) => Math.abs(new Date(r.created_at).getTime() - t) <= 5000).map((r) => ({ name: r.name, cents: num(r.cents) }));
    return { id: num(e.id), at: e.created_at, total: num(e.cents), shares: num(e.shares), perShare: e.shares ? round4(num(e.cents) / num(e.shares)) : 0, holders: to.length, to: to.sort((a, b) => b.cents - a.cents) };
  });
}

// GET /api/biz/:id/dividend-history   (Founder: with the people who got paid)
export async function dividendHistory(request, env, ctx, url, params) {
  const { sql, c } = await asFounder(request, env, params);
  return json({ ok: true, events: await dividendEvents(sql, c, 20) });
}

// POST /api/biz/:id/dividend-policy { perShare, startNow }   /remove
export async function setDividendPolicy(request, env, ctx, url, params) {
  const { sql, who, c, id } = await asFounder(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bizpol:${who.user.id}`);
  const body = await readJson(request);
  const per = Math.floor(Number(body.perShare));
  if (!(per >= 1 && per <= MAX_DIVIDEND_PER_SHARE)) throw new HttpError(400, "Choose a dividend of at least 1 cent per share.");
  const others = await othersOf(sql, c);
  if (per * others > MAX_DIVIDEND_TOTAL) throw new HttpError(400, `A dividend can be at most ${dollars(MAX_DIVIDEND_TOTAL)} in total. Lower the amount per share.`);
  const first = body.startNow ? "0 days" : `${DIVIDEND_POLICY_DAYS} days`;
  await sql`INSERT INTO dividend_policy (company_id, per_cents, every_days, enabled, next_run_at, last_result)
            VALUES (${id}::bigint, ${per}::int, ${DIVIDEND_POLICY_DAYS}::int, true, now() + ${first}::interval, 'Waiting for the first payment.')
            ON CONFLICT (company_id) DO UPDATE SET per_cents = EXCLUDED.per_cents, enabled = true, next_run_at = EXCLUDED.next_run_at, last_result = 'Waiting for the first payment.'`;
  return json({ ok: true, message: `Standing dividend saved: ${dollars(per)} per share every ${DIVIDEND_POLICY_DAYS} days.${body.startNow ? " The first payment goes out within a few minutes." : ""}` });
}
export async function removeDividendPolicy(request, env, ctx, url, params) {
  const { sql, id } = await asFounder(request, env, params);
  await sql`DELETE FROM dividend_policy WHERE company_id = ${id}`;
  return json({ ok: true, message: "Standing dividend removed." });
}

// GET /api/biz/me/dividends-received: what I was paid, and the yield on what I hold
export async function myDividends(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, total: 0, last30: 0, companies: [], recent: [], yieldPct: 0 });
  const rows = await sql`SELECT cents, reason, created_at FROM game_rewards WHERE xuid = ${who.xuid} AND reason LIKE ${DIV_PREFIX + "%"} ORDER BY id DESC LIMIT 500`;
  const held = await sql`SELECT c.id, c.ticker, c.name, c.reserve_cents, c.pool_shares, h.shares FROM stock_holdings h JOIN companies c ON c.id = h.company_id WHERE h.xuid = ${who.xuid} AND h.shares > 0 AND c.status = 'active'`;
  const names = await sql`SELECT id, ticker, name FROM companies WHERE ticker = ANY(${[...new Set(rows.map((r) => r.reason.slice(DIV_PREFIX.length)))]}::text[])`;
  const byTicker = new Map();
  const cutoff30 = Date.now() - 30 * DAY, cutoff365 = Date.now() - 365 * DAY;
  for (const r of rows) {
    const t = r.reason.slice(DIV_PREFIX.length);
    const e = byTicker.get(t) || { ticker: t, total: 0, last30: 0, last365: 0, count: 0, lastAt: r.created_at };
    const at = new Date(r.created_at).getTime(), cents = num(r.cents);
    e.total += cents; e.count += 1; if (at > cutoff30) e.last30 += cents; if (at > cutoff365) e.last365 += cents;
    byTicker.set(t, e);
  }
  const info = new Map(names.map((n) => [n.ticker, n]));
  const heldBy = new Map(held.map((h) => [h.ticker, h]));
  const companies = [...byTicker.values()].map((e) => {
    const n = info.get(e.ticker), h = heldBy.get(e.ticker);
    const value = h ? Math.round(num(h.shares) * spot(num(h.reserve_cents), num(h.pool_shares))) : 0;
    return { ...e, id: n ? num(n.id) : null, name: n?.name || e.ticker, shares: h ? num(h.shares) : 0, value, yieldPct: value > 0 ? (e.last365 / value) * 100 : null };
  }).sort((a, b) => b.total - a.total);
  const value = companies.reduce((a, x) => a + x.value, 0), last365 = companies.filter((x) => x.value > 0).reduce((a, x) => a + x.last365, 0);
  return json({
    ok: true, total: companies.reduce((a, x) => a + x.total, 0), last30: companies.reduce((a, x) => a + x.last30, 0), value,
    yieldPct: value > 0 ? (last365 / value) * 100 : 0, companies,
    recent: rows.slice(0, 30).map((r) => ({ ticker: r.reason.slice(DIV_PREFIX.length), cents: num(r.cents), at: r.created_at })),
  });
}

// ---- the standing dividend, paid by cron through the same code as a manual dividend ----
async function runPolicies(env, sql) {
  const due = await sql`SELECT company_id FROM dividend_policy WHERE enabled AND next_run_at <= now() ORDER BY next_run_at LIMIT 20`;
  for (const { company_id } of due) {
    // claim it with a short lease, so two runs at once can never both pay
    const [p] = await sql`UPDATE dividend_policy SET next_run_at = now() + interval '15 minutes' WHERE company_id = ${company_id} AND enabled AND next_run_at <= now() RETURNING per_cents, every_days`;
    if (!p) continue;
    const [c] = await sql`SELECT * FROM companies WHERE id = ${company_id} AND status = 'active'`;
    if (!c) { await sql`UPDATE dividend_policy SET enabled = false, last_result = 'The company is no longer listed.' WHERE company_id = ${company_id}`; continue; }
    const who = { user: { id: num(c.owner_user_id) }, xuid: c.owner_xuid, name: c.owner_name };
    const stop = async (why) => {
      await sql`UPDATE dividend_policy SET enabled = false, last_result = ${why}::text WHERE company_id = ${company_id}`;
      if (c.owner_user_id) await say(env, [c.owner_user_id], `${c.ticker}: standing dividend paused`, why, `bizdiv:${company_id}`);
    };
    try {
      const r = await runDividend(env, sql, who, { id: Number(company_id), per: num(p.per_cents) });
      await sql`UPDATE dividend_policy SET next_run_at = now() + (${num(p.every_days)}::int * interval '1 day'), last_run_at = now(), last_result = ${r.message}::text WHERE company_id = ${company_id}`;
    } catch (e) {
      if (e.offline) await sql`UPDATE dividend_policy SET next_run_at = now(), last_result = 'Waiting for the game server. Trying again soon.' WHERE company_id = ${company_id}`;
      else if (e instanceof HttpError && e.status === 429) await sql`UPDATE dividend_policy SET next_run_at = now() + interval '1 hour', last_result = 'A dividend was already paid today. Trying again later.' WHERE company_id = ${company_id}`;
      else if (e instanceof HttpError && e.status === 409) await stop(`Your balance was too low to pay the standing dividend (${dollars(num(p.per_cents))} per share). It is paused. Top up and switch it on again.`);
      else if (e instanceof HttpError && /Nobody else/.test(e.message)) await sql`UPDATE dividend_policy SET next_run_at = now() + (${num(p.every_days)}::int * interval '1 day'), last_result = 'Nobody else owned shares, so nothing was paid.' WHERE company_id = ${company_id}`;
      else if (e instanceof HttpError && e.status === 400) await stop(`The standing dividend can't run: ${e.message}`);
      else await sql`UPDATE dividend_policy SET next_run_at = now() + interval '1 hour', last_result = 'Something went wrong. Nothing was taken. Trying again later.' WHERE company_id = ${company_id}`;
    }
  }
}

// =====================================================================================================
// 22. Splits and buybacks
// =====================================================================================================
async function splitState(c, scale, factor) {
  const price = priceOf(c);
  const next = c.last_split_at ? new Date(new Date(c.last_split_at).getTime() + SPLIT_COOLDOWN_DAYS * DAY) : null;
  const waiting = next && next.getTime() > Date.now();
  const reasons = [];
  if (waiting) reasons.push(`You can split once every ${SPLIT_COOLDOWN_DAYS} days. Next split: ${next.toISOString().slice(0, 10)}.`);
  if (price < SPLIT_MIN_PRICE) reasons.push(`A split needs a share price of at least ${dollars(SPLIT_MIN_PRICE)}. It is ${dollars(price)} now.`);
  if (factor && scale * factor > MAX_SHARE_SCALE) reasons.push("This company has split as much as it can.");
  return { eligible: !reasons.length, reasons, nextAllowedAt: waiting ? next.toISOString() : null };
}
const asCompany = (c) => ({ total: num(c.shares_total), pool: num(c.pool_shares), reserve: num(c.reserve_cents), scale: num(c.share_scale) || 1 });

// GET /api/biz/:id/split-preview?factor=2|3|5   (Founder)
export async function splitPreview(request, env, ctx, url, params) {
  const { sql, who, c, scale } = await asFounder(request, env, params);
  const factor = Math.floor(Number(url.searchParams.get("factor")));
  const st = await splitState(c, scale, factor);
  const pv = previewSplit(asCompany(c), factor);
  if (!pv) throw new HttpError(400, `Choose ${SPLIT_FACTORS.map((f) => `${f}-for-1`).join(", ")}.`);
  const mine = await sharesOf(sql, c, who.xuid);
  const holders = num((await sql`SELECT count(*)::int AS n FROM stock_holdings WHERE company_id = ${Number(c.id)} AND shares > 0`)[0].n);
  return json({ ok: true, ...st, ...pv, mineBefore: mine, mineAfter: mine * pv.factor, holders, value: Math.round(mine * priceOf(c)), valueAfter: Math.round(mine * pv.factor * pv.price) });
}

// POST /api/biz/:id/split { factor }
export async function splitShares(request, env, ctx, url, params) {
  const { sql, who, c, id, scale } = await asFounder(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bizsplit:${who.user.id}`);
  const body = await readJson(request);
  const f = Math.floor(Number(body.factor));
  if (!SPLIT_FACTORS.includes(f)) throw new HttpError(400, `Choose ${SPLIT_FACTORS.map((x) => `${x}-for-1`).join(", ")}.`);
  const st = await splitState(c, scale, f);
  if (!st.eligible) throw new HttpError(400, st.reasons[0]);
  const price = priceOf(c);
  const R = num(c.reserve_cents), P = num(c.pool_shares), T = num(c.shares_total);
  const note = `${f}-for-1 share split: every shareholder now has ${f} times as many shares, each worth 1/${f} as much. Nothing else changes.`;
  const done = await sql`
    WITH upd AS (
      UPDATE companies SET pool_shares = pool_shares * ${f}::int, shares_total = shares_total * ${f}::int, share_scale = share_scale * ${f}::int, last_split_at = now()
       WHERE id = ${id} AND status = 'active' AND owner_xuid = ${who.xuid}::text AND reserve_cents = ${R}::bigint AND pool_shares = ${P}::int AND shares_total = ${T}::int AND share_scale = ${scale}::int
         AND (last_split_at IS NULL OR last_split_at < now() - ${SPLIT_COOLDOWN_DAYS + " days"}::interval)
         AND reserve_cents::numeric / pool_shares >= ${SPLIT_MIN_PRICE}::numeric AND share_scale * ${f}::int <= ${MAX_SHARE_SCALE}::int
       RETURNING id),
    hold AS (UPDATE stock_holdings SET shares = shares * ${f}::int WHERE company_id = ${id} AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    hist AS (UPDATE stock_trades SET shares = shares * ${f}::int, price_after = round(price_after / ${f}::int, 4) WHERE company_id = ${id} AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    ord AS (UPDATE stock_orders SET params = CASE WHEN params->'price' IS NOT NULL
                  THEN jsonb_set(jsonb_set(params, '{k}', to_jsonb((params->>'k')::int * ${f}::int)), '{price}', to_jsonb(round((params->>'price')::numeric / ${f}::int, 4)))
                  ELSE jsonb_set(params, '{k}', to_jsonb((params->>'k')::int * ${f}::int)) END
             WHERE company_id = ${id} AND status = 'pending' AND kind IN ('buy', 'limit_buy', 'limit_sell', 'stop_loss') AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    ordx AS (UPDATE stock_orders SET status = 'cancelled', message = 'Cancelled by a share split. Set it again if you still want it.', done_at = now()
             WHERE company_id = ${id} AND status = 'pending' AND kind = 'dividend' AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    pol AS (UPDATE dividend_policy SET per_cents = CASE WHEN per_cents % ${f}::int = 0 THEN per_cents / ${f}::int ELSE per_cents END,
                   enabled = (enabled AND per_cents % ${f}::int = 0),
                   last_result = CASE WHEN per_cents % ${f}::int = 0 THEN last_result ELSE 'Paused after a share split. Set a new amount per share.' END
             WHERE company_id = ${id} AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    snap AS (UPDATE proposal_snapshot SET shares = shares * ${f}::int WHERE proposal_id IN (SELECT id FROM biz_proposals WHERE company_id = ${id} AND status = 'open') AND EXISTS (SELECT 1 FROM upd) RETURNING 1),
    rec AS (INSERT INTO stock_splits (company_id, factor, scale_after, shares_before, shares_after, price_before, price_after, created_by)
             SELECT id, ${f}::int, ${scale * f}::int, ${T}::int, ${T * f}::int, ${round4(price)}::numeric, ${round4(price / f)}::numeric, ${who.name}::text FROM upd RETURNING 1),
    news AS (INSERT INTO company_news (company_id, author, body) SELECT id, ${who.name}::text, ${note}::text FROM upd RETURNING 1)
    SELECT (SELECT count(*) FROM upd)::int AS n, (SELECT count(*) FROM hold)::int AS holders`;
  if (!done[0]?.n) throw new HttpError(409, "The company changed while we were splitting (a trade went through, or the split isn't allowed any more). Nothing was changed. Check the numbers and try again.");
  // Keep the wording of waiting orders in step with their new numbers (the numbers themselves already changed above).
  const waiting = await sql`SELECT id, kind, params FROM stock_orders WHERE company_id = ${id} AND status = 'pending' AND kind IN ('buy', 'limit_buy', 'limit_sell', 'stop_loss') LIMIT 500`;
  const NAMES = { limit_buy: "Buy", limit_sell: "Sell", stop_loss: "Stop-loss: sell", buy: "Buy" };
  for (const o of waiting) {
    const k = num(o.params.k);
    const what = o.kind === "buy" ? `buy ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker}`
      : `${NAMES[o.kind]} ${k} ${k === 1 ? "share" : "shares"} of ${c.ticker} when the price ${o.kind === "limit_sell" ? "reaches" : "falls to"} ${dollars(num(o.params.price))}`;
    await sql`UPDATE stock_orders SET what = ${what}::text WHERE id = ${o.id}`;
  }
  await say(env, await holderUsers(sql, id), `${c.ticker}: ${f}-for-1 share split`, `${c.name} split its shares ${f}-for-1. You now have ${f} times as many shares, each worth 1/${f} as much. Your total value is unchanged.`, `bizsplit:${id}`);
  return json({ ok: true, message: `Done. ${c.ticker} split ${f}-for-1. Every holder has ${f} times the shares, the price is now ${dollars(price / f)}, and the company is worth the same.`, factor: f, price: price / f, total: T * f });
}

async function buybackUsed(sql, id) {
  return num((await sql`SELECT COALESCE(sum(shares), 0)::int AS n FROM stock_buybacks WHERE company_id = ${id} AND created_at > now() - interval '7 days'`)[0].n);
}
function buybackQuote(c, k, scale) {
  const q = quoteBuyAt(num(c.reserve_cents), num(c.pool_shares), k, scale);
  return q;
}

// GET /api/biz/:id/buyback-preview?shares=   (Founder)
export async function buybackPreview(request, env, ctx, url, params) {
  const { sql, who, c, id, scale } = await asFounder(request, env, params);
  const k = Math.floor(Number(url.searchParams.get("shares")));
  const used = await buybackUsed(sql, id);
  const allowance = buybackAllowance(num(c.shares_total), used);
  const out = { ok: true, allowance, used, weeklyMax: Math.floor(num(c.shares_total) * BUYBACK_WEEKLY), perTradeMax: Math.min(maxBuyAt(num(c.pool_shares), scale), allowance), price: priceOf(c), balance: who.balance, total: num(c.shares_total), pool: num(c.pool_shares) };
  if (!(k >= 1)) return json(out);
  const q = buybackQuote(c, k, scale);
  if (!q) return json({ ...out, shares: k, valid: false, error: `You can buy back 1 to ${out.perTradeMax} shares at a time.` });
  const mine = await sharesOf(sql, c, who.xuid);
  return json({ ...out, shares: k, valid: k <= allowance, error: k > allowance ? `You can retire ${allowance} more shares this week.` : null,
    cost: q.cost, fee: q.fee, pay: q.total, refund: q.ownerCut, net: q.total - q.ownerCut, priceAfter: q.price, totalAfter: num(c.shares_total) - k, poolAfter: q.pool,
    mine, mineStakePct: (mine / num(c.shares_total)) * 100, mineStakeAfterPct: (mine / (num(c.shares_total) - k)) * 100, enough: who.balance == null ? null : who.balance >= q.total });
}

// POST /api/biz/:id/buyback { shares, maxTotal }
export async function buyback(request, env, ctx, url, params) {
  const { sql, who, c, id, scale } = await asFounder(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bizbuyback:${who.user.id}`);
  const body = await readJson(request);
  const k = Math.floor(Number(body.shares));
  if (!(k >= 1)) throw new HttpError(400, "Choose how many shares to buy back.");
  const used = await buybackUsed(sql, id);
  const allowance = buybackAllowance(num(c.shares_total), used);
  if (k > allowance) throw new HttpError(400, allowance ? `You can retire ${allowance} more shares this week (5% of all shares per 7 days).` : "You've used this week's buyback limit (5% of all shares per 7 days).");
  const q = buybackQuote(c, k, scale);
  if (!q) throw new HttpError(400, `You can buy back 1 to ${Math.min(maxBuyAt(num(c.pool_shares), scale), allowance)} shares at a time.`);
  if (body.maxTotal != null && q.total > Number(body.maxTotal)) throw new HttpError(409, "The price moved. Check the new numbers and try again.");
  // The money comes from the founder's own balance, and the game server must be online (a failed debit throws, nothing happens).
  await debit(env, who.xuid, q.total, `Buyback of ${k} ${c.ticker}`);
  const R = num(c.reserve_cents), P = num(c.pool_shares), T = num(c.shares_total);
  const reason = `Stock market: your share of fees from ${c.ticker}`;
  const price = priceOf(c);
  let done;
  try {
    done = await sql`
      WITH upd AS (
        UPDATE companies SET reserve_cents = ${q.reserve}::bigint, pool_shares = ${q.pool}::int, shares_total = shares_total - ${k}::int
         WHERE id = ${id} AND status = 'active' AND owner_xuid = ${who.xuid}::text AND reserve_cents = ${R}::bigint AND pool_shares = ${P}::int AND shares_total = ${T}::int
           AND (SELECT COALESCE(sum(shares), 0) FROM stock_buybacks WHERE company_id = ${id} AND created_at > now() - interval '7 days') + ${k}::int <= floor(shares_total * ${BUYBACK_WEEKLY}::numeric)
         RETURNING id),
      rec AS (INSERT INTO stock_buybacks (company_id, shares, cents, price_before, price_after, created_by) SELECT id, ${k}::int, ${q.total}::bigint, ${round4(price)}::numeric, ${round4(q.price)}::numeric, ${who.name}::text FROM upd RETURNING 1),
      own AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${who.xuid}::text, ${who.name}::text, ${q.ownerCut}::bigint, ${reason}::text FROM upd WHERE ${q.ownerCut}::bigint > 0 RETURNING 1)
      SELECT count(*)::int AS n FROM upd`;
  } catch (e) {
    await pay(env, sql, who.xuid, who.name, q.total, `Stock market: refund, ${c.ticker} buyback didn't finish`);
    throw e;
  }
  if (!done[0]?.n) {
    await pay(env, sql, who.xuid, who.name, q.total, `Stock market: refund, ${c.ticker} buyback didn't go through`);
    throw new HttpError(409, "The price moved (or the weekly limit was reached) while we were buying back, so nothing was retired. Your money is on its way back. Try again.");
  }
  return json({ ok: true, message: `Retired ${k} ${k === 1 ? "share" : "shares"} for ${dollars(q.total)} (${dollars(q.ownerCut)} of the fee comes back to you). The price is now ${dollars(q.price)}.`, price: q.price, total: T - k });
}

// =====================================================================================================
// 23. Shareholder votes
// =====================================================================================================
async function proposalViews(sql, companyId, xuid, includeClosed = 6) {
  const rows = await sql`SELECT * FROM biz_proposals WHERE company_id = ${companyId} ORDER BY (status = 'open') DESC, id DESC LIMIT ${MAX_OPEN_PROPOSALS + includeClosed}`;
  if (!rows.length) return [];
  const ids = rows.map((r) => num(r.id));
  const [tally, snap, mine] = await Promise.all([
    sql`SELECT v.proposal_id, v.choice, count(*)::int AS voters, COALESCE(sum(s.shares), 0)::bigint AS weight FROM proposal_votes v JOIN proposal_snapshot s ON s.proposal_id = v.proposal_id AND s.xuid = v.xuid WHERE v.proposal_id = ANY(${ids}::bigint[]) GROUP BY v.proposal_id, v.choice`,
    sql`SELECT proposal_id, COALESCE(sum(shares), 0)::bigint AS total, count(*)::int AS holders FROM proposal_snapshot WHERE proposal_id = ANY(${ids}::bigint[]) GROUP BY proposal_id`,
    xuid ? sql`SELECT s.proposal_id, s.shares, v.choice FROM proposal_snapshot s LEFT JOIN proposal_votes v ON v.proposal_id = s.proposal_id AND v.xuid = s.xuid WHERE s.xuid = ${xuid} AND s.proposal_id = ANY(${ids}::bigint[])` : Promise.resolve([]),
  ]);
  return rows.map((p) => {
    const id = num(p.id), options = Array.isArray(p.options) ? p.options : [];
    const t = tally.filter((x) => num(x.proposal_id) === id);
    const sn = snap.find((x) => num(x.proposal_id) === id), my = mine.find((x) => num(x.proposal_id) === id);
    const totalWeight = num(sn?.total), cast = t.reduce((a, x) => a + num(x.weight), 0);
    const open = p.status === "open" && new Date(p.closes_at).getTime() > Date.now();
    return {
      id, title: p.title, description: p.description, status: p.status === "open" && !open ? "closing" : p.status, openedAt: p.opened_at, closesAt: p.closes_at, closedAt: p.closed_at, by: p.created_by_name,
      options: options.map((label, i) => { const x = t.find((y) => num(y.choice) === i); const w = num(x?.weight); return { label, weight: w, voters: num(x?.voters), pct: cast > 0 ? (w / cast) * 100 : 0 }; }),
      totalWeight, castWeight: cast, voters: t.reduce((a, x) => a + num(x.voters), 0), eligible: num(sn?.holders), participationPct: totalWeight > 0 ? (cast / totalWeight) * 100 : 0,
      winner: p.winner == null ? null : num(p.winner), outcome: p.outcome || "",
      mine: my ? { weight: num(my.shares), choice: my.choice == null ? null : num(my.choice) } : null, canVote: open && Boolean(my) && my.choice == null,
    };
  });
}

// POST /api/biz/:id/proposals { title, description, options: [..], days }
export async function openProposal(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizprop:${who.user.id}`);
  const id = Number(params.id), body = await readJson(request);
  const c = await loadActive(sql, id);
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  const total = num(c.shares_total), mine = await sharesOf(sql, c, who.xuid);
  if (c.owner_xuid !== who.xuid && !(mine > 0 && mine * 100 >= total * VOTE_MIN_PCT)) throw new HttpError(403, `Only the Founder, or a shareholder with at least ${VOTE_MIN_PCT}% of the shares, can open a vote.`);
  const title = await clean(sql, body.title, 80, "Title");
  if (title.length < 3) throw new HttpError(400, "Give the vote a title of at least 3 characters.");
  const description = body.description ? await clean(sql, body.description, 500, "Description") : "";
  if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 5) throw new HttpError(400, "A vote needs 2 to 5 options.");
  const options = [];
  for (const o of body.options) {
    const t = await clean(sql, o, 60, "Option");
    if (!t) throw new HttpError(400, "Options can't be empty.");
    if (options.some((x) => x.toLowerCase() === t.toLowerCase())) throw new HttpError(400, "Each option needs to be different.");
    options.push(t);
  }
  const days = Math.floor(Number(body.days));
  if (!(days >= 1 && days <= 14)) throw new HttpError(400, "A vote stays open for 1 to 14 days.");
  let made;
  try {
    // The open slot (1 or 2) is unique per company while open, so two people opening at once can never end up with three.
    made = await sql`
      WITH p AS (
        INSERT INTO biz_proposals (company_id, title, description, options, slot, created_by, created_by_name, closes_at)
        SELECT ${id}::bigint, ${title}::text, ${description}::text, ${JSON.stringify(options)}::jsonb,
               CASE WHEN NOT EXISTS (SELECT 1 FROM biz_proposals WHERE company_id = ${id} AND status = 'open' AND slot = 1) THEN 1
                    WHEN NOT EXISTS (SELECT 1 FROM biz_proposals WHERE company_id = ${id} AND status = 'open' AND slot = 2) THEN 2 END,
               ${who.xuid}::text, ${who.name}::text, now() + (${days}::int * interval '1 day')
         WHERE NOT EXISTS (SELECT 1 FROM biz_proposals WHERE company_id = ${id} AND status = 'open' AND slot = 1) OR NOT EXISTS (SELECT 1 FROM biz_proposals WHERE company_id = ${id} AND status = 'open' AND slot = 2)
        RETURNING id),
      s AS (INSERT INTO proposal_snapshot (proposal_id, xuid, name, shares) SELECT p.id, h.xuid, h.name, h.shares FROM p, stock_holdings h WHERE h.company_id = ${id} AND h.shares > 0 RETURNING 1)
      SELECT id FROM p`;
  } catch (e) {
    if (e?.code === "23505" || /unique/i.test(e?.message || "")) throw new HttpError(409, `${MAX_OPEN_PROPOSALS} votes are already open. Wait for one to close.`);
    throw e;
  }
  if (!made.length) throw new HttpError(409, `${c.ticker} already has ${MAX_OPEN_PROPOSALS} open votes. Wait for one to close.`);
  await say(env, await holderUsers(sql, id), `${c.ticker}: new shareholder vote`, `${title}. Open the company to vote (closes in ${days} ${days === 1 ? "day" : "days"}).`, `bizvote:${made[0].id}`);
  return json({ ok: true, id: num(made[0].id), message: "Your vote is open. Every shareholder can now cast their vote." });
}

// POST /api/biz/:id/proposals/:pid/vote { option }
export async function castVote(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizvote:${who.user.id}`);
  const id = Number(params.id), pid = Number(params.pid), body = await readJson(request);
  const [p] = await sql`SELECT id, options, status, closes_at FROM biz_proposals WHERE id = ${pid} AND company_id = ${id}`;
  if (!p) throw new HttpError(404, "That vote doesn't exist.");
  const opt = Math.floor(Number(body.option));
  if (!(opt >= 0 && opt < (p.options || []).length)) throw new HttpError(400, "Pick one of the options.");
  const done = await sql`
    INSERT INTO proposal_votes (proposal_id, xuid, choice)
    SELECT p.id, s.xuid, ${opt}::int FROM biz_proposals p JOIN proposal_snapshot s ON s.proposal_id = p.id
     WHERE p.id = ${pid} AND p.company_id = ${id} AND p.status = 'open' AND p.closes_at > now() AND s.xuid = ${who.xuid}::text
    ON CONFLICT (proposal_id, xuid) DO NOTHING RETURNING choice`;
  if (!done.length) {
    if (p.status !== "open" || new Date(p.closes_at).getTime() <= Date.now()) throw new HttpError(409, "This vote has closed.");
    const [s] = await sql`SELECT shares FROM proposal_snapshot WHERE proposal_id = ${pid} AND xuid = ${who.xuid}`;
    if (!s) throw new HttpError(403, "Only people who owned shares when the vote opened can vote.");
    throw new HttpError(409, "You already voted. A vote can't be changed.");
  }
  const [w] = await sql`SELECT shares FROM proposal_snapshot WHERE proposal_id = ${pid} AND xuid = ${who.xuid}`;
  return json({ ok: true, message: `Vote counted, weighted by your ${num(w?.shares)} ${num(w?.shares) === 1 ? "share" : "shares"}.`, weight: num(w?.shares) });
}

// Closes votes whose time is up: results go to company news, holders get a notification.
async function closeProposals(env, sql) {
  await sql`UPDATE biz_proposals SET status = 'closed', closed_at = now() WHERE status = 'open' AND closes_at <= now()`;
  const todo = await sql`SELECT p.id, p.company_id, p.title, p.options, c.ticker FROM biz_proposals p JOIN companies c ON c.id = p.company_id WHERE p.status = 'closed' AND p.outcome = '' ORDER BY p.id LIMIT 20`;
  for (const p of todo) {
    const t = await sql`SELECT v.choice, count(*)::int AS voters, COALESCE(sum(s.shares), 0)::bigint AS weight FROM proposal_votes v JOIN proposal_snapshot s ON s.proposal_id = v.proposal_id AND s.xuid = v.xuid WHERE v.proposal_id = ${p.id} GROUP BY v.choice`;
    const [{ total }] = await sql`SELECT COALESCE(sum(shares), 0)::bigint AS total FROM proposal_snapshot WHERE proposal_id = ${p.id}`;
    const cast = t.reduce((a, x) => a + num(x.weight), 0);
    const ranked = [...t].sort((a, b) => num(b.weight) - num(a.weight));
    const tie = ranked.length > 1 && num(ranked[0].weight) === num(ranked[1].weight);
    const win = !cast || tie ? null : num(ranked[0].choice);
    const label = win == null ? null : p.options[win];
    const part = num(total) > 0 ? Math.round((cast / num(total)) * 100) : 0;
    const outcome = !cast ? "Nobody voted." : tie ? "It ended in a tie." : `"${label}" won with ${Math.round((num(ranked[0].weight) / cast) * 100)}% of the votes cast.`;
    const news = `Shareholder vote closed: "${p.title}". ${outcome} ${part}% of shares took part. The result is advice for the company, not a binding decision.`;
    const done = await sql`
      WITH d AS (UPDATE biz_proposals SET winner = ${win}::int, outcome = ${outcome}::text WHERE id = ${p.id} AND outcome = '' RETURNING company_id),
      n AS (INSERT INTO company_news (company_id, author, body) SELECT company_id, 'Shareholders', ${news}::text FROM d RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
    if (!done[0]?.n) continue;   // somebody else (or an earlier run) already finished it
    const snap = await sql`SELECT DISTINCT u.id FROM proposal_snapshot s JOIN players pl ON pl.xuid = s.xuid JOIN users u ON u.mc_uuid = pl.uuid WHERE s.proposal_id = ${p.id} LIMIT 500`;
    await say(env, snap.map((r) => r.id), `${p.ticker}: vote closed`, `"${p.title}": ${outcome}`, `bizvote:${p.id}`);
  }
}

// =====================================================================================================
// Investor view and Founder overview
// =====================================================================================================
// GET /api/biz/:id/investor   (anyone who can see the company)
export async function investorView(request, env, ctx, url, params) {
  const { sql, who, c, id, scale } = await asViewer(request, env, params);
  const [events, splits, buys, used, votes, held, sum] = await Promise.all([
    dividendEvents(sql, c, 12),
    sql`SELECT factor, price_before, price_after, shares_before, shares_after, created_at FROM stock_splits WHERE company_id = ${id} ORDER BY id DESC LIMIT 20`,
    sql`SELECT shares, cents, price_before, price_after, created_at FROM stock_buybacks WHERE company_id = ${id} ORDER BY id DESC LIMIT 20`,
    sql`SELECT COALESCE(sum(shares), 0)::int AS shares, COALESCE(sum(cents), 0)::bigint AS cents FROM stock_buybacks WHERE company_id = ${id}`,
    proposalViews(sql, id, who.xuid),
    who.xuid ? sharesOf(sql, c, who.xuid) : Promise.resolve(0),
    sql`SELECT COALESCE(sum(cents::numeric / NULLIF(shares, 0)), 0) AS per, count(*)::int AS n FROM stock_trades WHERE company_id = ${id} AND side = 'dividend' AND created_at > now() - interval '365 days'`,
  ]);
  const price = priceOf(c);
  const per12 = num(sum[0]?.per);
  return json({
    ok: true,
    company: { id, name: c.name, ticker: c.ticker, price, scale, total: num(c.shares_total), pool: num(c.pool_shares) },
    dividends: { recent: events.map(({ to, ...e }) => e), count12m: num(sum[0]?.n), perShare12m: round4(per12), yield12mPct: price > 0 ? (per12 / price) * 100 : 0 },
    splits: splits.map((s) => ({ factor: num(s.factor), at: s.created_at, priceBefore: num(s.price_before), priceAfter: num(s.price_after) })),
    buybacks: { recent: buys.map((b) => ({ shares: num(b.shares), cents: num(b.cents), at: b.created_at, priceAfter: num(b.price_after) })), retired: num(used[0]?.shares), spent: num(used[0]?.cents) },
    votes: { open: votes.filter((v) => v.status !== "closed"), closed: votes.filter((v) => v.status === "closed") },
    me: { shares: held, linked: Boolean(who.xuid), founder: who.xuid === c.owner_xuid, canOpenVote: who.xuid === c.owner_xuid || (held > 0 && held * 100 >= num(c.shares_total) * VOTE_MIN_PCT) },
  });
}

// GET /api/biz/:id/invest   (Founder workspace)
export async function founderOverview(request, env, ctx, url, params) {
  const { sql, who, c, id, scale } = await asFounder(request, env, params);
  const others = await othersOf(sql, c);
  const used = await buybackUsed(sql, id);
  const [pol] = await sql`SELECT per_cents, every_days, enabled, next_run_at, last_run_at, last_result FROM dividend_policy WHERE company_id = ${id}`;
  const [events, votes, mine] = await Promise.all([dividendEvents(sql, c, 20), proposalViews(sql, id, who.xuid), sharesOf(sql, c, who.xuid)]);
  const price = priceOf(c);
  const st = await splitState(c, scale, 0);
  const allowance = buybackAllowance(num(c.shares_total), used);
  return json({
    ok: true,
    company: { id, name: c.name, ticker: c.ticker, price, scale, total: num(c.shares_total), pool: num(c.pool_shares), cash: num(c.reserve_cents), mine, founderMinKeep: founderMinKeepAt(scale) },
    balance: who.balance,
    dividends: { eligibleShares: others, cap: MAX_DIVIDEND_TOTAL, nextAllowedAt: c.last_dividend_at && new Date(c.last_dividend_at).getTime() + DAY > Date.now() ? new Date(new Date(c.last_dividend_at).getTime() + DAY).toISOString() : null, policy: policyShape(pol), events, policyDays: DIVIDEND_POLICY_DAYS },
    split: { ...st, factors: SPLIT_FACTORS.filter((f) => scale * f <= MAX_SHARE_SCALE), minPrice: SPLIT_MIN_PRICE, cooldownDays: SPLIT_COOLDOWN_DAYS, lastAt: c.last_split_at },
    buyback: { allowance, used, weeklyMax: Math.floor(num(c.shares_total) * BUYBACK_WEEKLY), perTradeMax: Math.min(maxBuyAt(num(c.pool_shares), scale), allowance) },
    votes: { open: votes.filter((v) => v.status !== "closed"), closed: votes.filter((v) => v.status === "closed"), maxOpen: MAX_OPEN_PROPOSALS },
  });
}

// ---------- scheduled work (every 5 minutes): safe to run twice ----------
export async function cron(env) {
  const sql = getDb(env);
  try { await runPolicies(env, sql); } catch (e) { console.error("standing dividends failed", e); }
  try { await closeProposals(env, sql); } catch (e) { console.error("closing votes failed", e); }
}

export const routes = [
  ["GET", "/api/biz/me/dividends-received", myDividends],
  ["GET", "/api/biz/:id/investor", investorView],
  ["GET", "/api/biz/:id/invest", founderOverview],
  ["GET", "/api/biz/:id/dividend-preview", dividendPreview],
  ["GET", "/api/biz/:id/dividend-history", dividendHistory],
  ["POST", "/api/biz/:id/dividend-policy", setDividendPolicy],
  ["POST", "/api/biz/:id/dividend-policy/remove", removeDividendPolicy],
  ["GET", "/api/biz/:id/split-preview", splitPreview],
  ["POST", "/api/biz/:id/split", splitShares],
  ["GET", "/api/biz/:id/buyback-preview", buybackPreview],
  ["POST", "/api/biz/:id/buyback", buyback],
  ["POST", "/api/biz/:id/proposals", openProposal],
  ["POST", "/api/biz/:id/proposals/:pid/vote", castVote],
];
