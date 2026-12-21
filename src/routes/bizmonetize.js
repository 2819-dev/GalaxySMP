// Galaxy Business monetization:
//   1. Tip jar          a member tips a talent or a company's Founder (3% fee, 0% when the receiver has BIZ Pro+).
//   2. Sponsored spots  a paid, time-limited featured placement in Showcase / Discover / Talent / Projects.
//   3. Affiliate links  2% credit (capped) for the person who invited a buyer; paid through the rewards queue.
//   4. Pay what you want and limited editions (add-ons for company_products; the store module calls priceRules / claimEdition).
//   5. Sell by the hour weekly availability, bookings paid up front into a hold, released when confirmed (or after 24 hours).
//   6. Share gifting    gift shares of a company to another member; the receiver may decline within 24 hours.
//   7. Payroll calendar and a 30/60/90 day cash forecast for a company.
//   8. Extras shop      one-off purchases (featured credits, proposal packs, company slots...) kept in a ledger (biz_extras).
//
// Money rules (same as the rest of Galaxy Business):
//  * Money only ever leaves a player through debit() (the game server is the only authority). If the server is offline the
//    action does not happen at all: nothing is taken, nothing is half done.
//  * Money paid to a player goes through the rewards queue (game_rewards), written in the SAME statement that changes our own
//    tables, so a payout can never exist without its record (or the other way round).
//  * Every change of shared state is ONE statement guarded by the state we read (no double spend, no double pay). Daily and
//    monthly caps are counters in biz_mz_caps that are reserved atomically BEFORE money moves and given back on failure.
//  * Whatever happens after a debit and fails gives the money back.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, canSee, debit, pay, dollars, bizTier } from "./stocks.js";
import { getEntitlements } from "../lib/bizplans.js";
import { sendRewards } from "./rewards.js";
import { notify } from "./notify.js";
import { assertNotFrozen } from "./bizadmin.js";
import { FOUNDER_LOCK_DAYS, founderMinKeepAt } from "../../public/js/stock-math.js";

// ---------------------------------------------------------------------------------------------------------------------
// Constants (all prices are cents)
// ---------------------------------------------------------------------------------------------------------------------
// tip fee in basis points from the plans system; falls back to the old rule (free for BIZ Pro+, 3% otherwise)
const tipFeeBp = async (env, sql, xuid) => { try { const e = await getEntitlements(sql, { xuid, env }); if (Number.isFinite(e.tipFeePct)) return Math.round(e.tipFeePct * 100); } catch { /* fall back */ } return (await bizTier(env, sql, xuid)) === "pro" ? 0 : 300; };
export const TIP = { min: 100, max: 50_000, presets: [100, 500, 1000], feeBp: 300, dayCents: 100_000, dayCount: 30, pairPerDay: 10, messageMax: 140 };
export const SPONSOR = {
  slots: { showcase: "Showcase", discover: "Discover", talent: "Talent", projects: "Projects" },
  durations: { "24h": { label: "24 hours", ms: 864e5 }, "3d": { label: "3 days", ms: 3 * 864e5 }, "7d": { label: "7 days", ms: 7 * 864e5 } },
  prices: {
    showcase: { "24h": 20_000, "3d": 50_000, "7d": 100_000 },
    discover: { "24h": 30_000, "3d": 75_000, "7d": 150_000 },
    talent: { "24h": 20_000, "3d": 50_000, "7d": 100_000 },
    projects: { "24h": 15_000, "3d": 40_000, "7d": 80_000 },
  },
  capacity: 6, perOwner: 2, titleMax: 40, blurbMax: 90,
};
export const AFFILIATE = { pct: 2, monthCapCents: 5_000, minEventCents: 500 };
export const ADDONS = { priceMax: 1_000_000, editionsMax: 1000 };
export const BOOKING = { rateMin: 100, rateMax: 500_000, hoursMax: 12, totalMax: 5_000_000, leadMs: 2 * 36e5, horizonDays: 30, openPerBuyer: 10, servicesPerOwner: 5,
  dayCents: 2_000_000, fullRefundMs: 864e5, releaseAfterMs: 864e5, windowsMax: 28 };
export const GIFT = { perDay: 10, declineHours: 24, sharesMax: 10_000 };
export const EXTRAS = {
  featured_credit: { name: "Featured spot credit", blurb: "Pays for one 24-hour featured spot. Use it when you buy a spot.", price: 20_000, qty: 1, days: 180, hold: 10, use: "credit" },
  boost_post: { name: "Boost a project post", blurb: "Keeps one project post at the top of the board for 24 hours.", price: 10_000, qty: 1, days: 180, hold: 10, use: "credit" },
  proposal_pack: { name: "Extra proposal pack", blurb: "10 more proposals a day for 30 days.", price: 15_000, qty: 10, days: 30, hold: 30, use: "pass" },
  company_slot: { name: "Extra company slot", blurb: "Run one more company for 30 days.", price: 25_000, qty: 1, days: 30, hold: 3, use: "pass" },
  portfolio_slots: { name: "Extra portfolio slots", blurb: "5 more portfolio pieces for 30 days.", price: 10_000, qty: 5, days: 30, hold: 15, use: "pass" },
};
const EXTRAS_DAY = { cents: 1_000_000, n: 20 };

// ---------------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------------
const num = (v) => Math.floor(Number(v) || 0);
const intIn = (v, lo, hi, label) => {
  const n = Math.round(Number(v));
  if (!(n >= lo && n <= hi)) throw new HttpError(400, `${label} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}.`);
  return n;
};
const text = async (sql, v, max, label) => (String(v ?? "").trim() ? clean(sql, v, max, label) : "");
const today = () => new Date().toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);
const ymd = (d) => d.toISOString().slice(0, 10);

async function start(request, env, { write = false, key = "mz", link = true } = {}) {
  const sql = getDb(env);
  const who = link ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `mz:${key}:${who.user.id}`);
  return { sql, who };
}
function staffOnly(who) {
  if (!can(who.user, "manage_economy")) throw new HttpError(403, "Your rank doesn't have permission to do that.");
}
async function hasTable(sql, name) {
  try { const [r] = await sql`SELECT to_regclass(${name}::text) AS t`; return Boolean(r?.t); } catch { return false; }
}
async function userIdOf(sql, xuid) {
  const [r] = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}::text`;
  return r ? Number(r.id) : null;
}
// A push or inbox note. Best effort: a failed note never breaks money that already moved.
async function tell(env, sql, xuid, title, body, tag = "business") {
  try {
    const id = await userIdOf(sql, xuid);
    if (id) await notify(env, [id], "business", { title, body, url: "/", tag });
  } catch (e) { console.error("business notify failed", e?.message || e); }
}
// Founder or Co-Founder of an active company.
async function runs(sql, who, id, needFounder = false) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${num(id)}::bigint AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't active.");
  const isFounder = c.owner_xuid === who.xuid;
  let leader = isFounder;
  if (!leader) { const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text AND role = 'cofounder'`; leader = Boolean(m); }
  if (!leader) throw new HttpError(403, "You don't run that company.");
  if (needFounder && !isFounder) throw new HttpError(403, "Only the Founder can do that.");
  return { ...c, id: Number(c.id), isFounder };
}
const isUnique = (e) => e?.code === "23505" || /duplicate key|unique constraint/i.test(String(e?.message || ""));

// ---------------------------------------------------------------------------------------------------------------------
// Caps: atomic counters. reserve = one guarded UPDATE; release gives the amount back.
// ---------------------------------------------------------------------------------------------------------------------
async function capEnsure(sql, scope, period) {
  await sql`INSERT INTO biz_mz_caps (scope, period) VALUES (${scope}::text, ${period}::text) ON CONFLICT DO NOTHING`;
}
async function capReserve(sql, c) {
  const { scope, period, cents = 0, n = 1, maxCents = 1e15, maxN = 1e9, msg } = c;
  await capEnsure(sql, scope, period);
  const r = await sql`UPDATE biz_mz_caps SET cents = cents + ${cents}::bigint, n = n + ${n}::int, updated_at = now()
                       WHERE scope = ${scope}::text AND period = ${period}::text AND cents + ${cents}::bigint <= ${maxCents}::bigint AND n + ${n}::int <= ${maxN}::int RETURNING 1`;
  if (!r.length) throw new HttpError(429, msg || "You've reached the limit for today. Try again tomorrow.");
}
async function capRelease(sql, c) {
  const { scope, period, cents = 0, n = 1 } = c;
  await sql`UPDATE biz_mz_caps SET cents = GREATEST(0, cents - ${cents}::bigint), n = GREATEST(0, n - ${n}::int), updated_at = now() WHERE scope = ${scope}::text AND period = ${period}::text`;
}
// Takes up to `want` cents from a cents budget (a partial grant when the budget is nearly used). Returns the cents granted.
async function capTake(sql, scope, period, want, max) {
  await capEnsure(sql, scope, period);
  const r = await sql`UPDATE biz_mz_caps SET last = LEAST(${want}::bigint, ${max}::bigint - cents), cents = cents + LEAST(${want}::bigint, ${max}::bigint - cents), n = n + 1, updated_at = now()
                       WHERE scope = ${scope}::text AND period = ${period}::text AND cents < ${max}::bigint RETURNING last`;
  return r.length ? Number(r[0].last) : 0;
}

// Gives money back through the rewards queue (tries twice; a failure is logged loudly because it needs a human).
async function refund(env, sql, who, cents, why) {
  if (!(cents > 0)) return;
  for (let i = 0; i < 2; i++) {
    try { await pay(env, sql, who.xuid, who.name, cents, `Business: refund for ${why}`.slice(0, 120)); return; }
    catch (e) { if (i) console.error(`MONETIZE REFUND FAILED for ${who.xuid}: ${cents} cents (${why})`, e?.message || e); }
  }
}

// Reserve the caps, take the money (or one credit), then run `work` (one guarded statement). If anything fails after the
// money was taken, give it back and release the caps. `work` throws an HttpError when its guard says no.
async function spend(env, sql, who, { cents = 0, note = "", caps = [], credit = null }, work) {
  const held = [];
  const release = async () => { for (const c of held) await capRelease(sql, c).catch(() => {}); };
  try {
    for (const c of caps) { await capReserve(sql, c); held.push(c); }
    if (credit) { if (!(await useExtra(sql, who.xuid, credit))) throw new HttpError(409, "You don't have one of those credits left."); }
    else if (cents > 0) await debit(env, who.xuid, cents, note);
  } catch (e) { await release(); throw e; }
  try { return await work(); }
  catch (e) {
    if (credit) await grantExtra(sql, who.xuid, credit, 1, { days: EXTRAS[credit]?.days, source: "refund" }).catch((x) => console.error("credit refund failed", x?.message || x));
    else await refund(env, sql, who, cents, note);
    await release();
    throw e;
  }
}

// =====================================================================================================================
// 1. TIP JAR
// =====================================================================================================================
async function tipTarget(sql, body, viewerXuid) {
  if (body.companyId != null && body.companyId !== "") {
    const [c] = await sql`SELECT id, name, owner_xuid, owner_name, visibility, status, frozen_at FROM companies WHERE id = ${num(body.companyId)}::bigint`;
    if (!c || c.status !== "active" || c.visibility === "private") throw new HttpError(404, "That company isn't taking tips.");
    if (c.frozen_at) throw new HttpError(423, "That company is frozen by staff, so it can't get tips right now.");
    return { xuid: c.owner_xuid, name: c.owner_name, companyId: Number(c.id), companyName: c.name };
  }
  const xuid = String(body.toXuid || "").trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(xuid)) throw new HttpError(400, "Choose who to tip.");
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${xuid}::text`;
  if (!p) throw new HttpError(404, "That player doesn't exist.");
  if (await hasTable(sql, "biz_talent")) {
    const [t] = await sql`SELECT 1 AS x FROM biz_talent WHERE xuid = ${xuid}::text`;
    const [f] = await sql`SELECT 1 AS x FROM companies WHERE owner_xuid = ${xuid}::text AND status = 'active' AND visibility = 'public' AND frozen_at IS NULL LIMIT 1`;
    if (!t && !f) throw new HttpError(404, "That member doesn't have a talent profile or a public company.");
  }
  return { xuid: p.xuid, name: p.gamertag, companyId: null, companyName: "" };
}

// POST /api/biz/tips { toXuid | companyId, cents, message, hideAmount }
export async function tipSend(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "tip" });
  const body = await readJson(request);
  const to = await tipTarget(sql, body);
  if (to.xuid === who.xuid) throw new HttpError(400, "You can't tip yourself.");
  const cents = intIn(body.cents, TIP.min, TIP.max, "A tip");
  const message = await text(sql, body.message, TIP.messageMax, "Message");
  const hide = Boolean(body.hideAmount);
  const fee = Math.floor((cents * (await tipFeeBp(env, sql, to.xuid))) / 10_000);
  const net = cents - fee;
  const day = today();
  const reason = `Business tip from ${who.name}`.slice(0, 120);
  const caps = [
    { scope: `tip:${who.xuid}`, period: day, cents, n: 1, maxCents: TIP.dayCents, maxN: TIP.dayCount, msg: `You can send up to ${dollars(TIP.dayCents)} or ${TIP.dayCount} tips a day. Try again tomorrow.` },
    { scope: `tippair:${who.xuid}:${to.xuid}`, period: day, cents: 0, n: 1, maxN: TIP.pairPerDay, msg: `You've tipped ${to.name} ${TIP.pairPerDay} times today. That's the daily limit for one person.` },
  ];
  const row = await spend(env, sql, who, { cents, note: `tip to ${to.name}`, caps }, async () => {
    const r = await sql`
      WITH t AS (INSERT INTO biz_tips (from_xuid, from_name, to_xuid, to_name, company_id, amount_cents, fee_cents, message, hide_amount)
                 VALUES (${who.xuid}::text, ${who.name}::text, ${to.xuid}::text, ${to.name}::text, ${to.companyId}::bigint, ${cents}::bigint, ${fee}::bigint, ${message}::text, ${hide}::boolean) RETURNING id),
      r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${to.xuid}::text, ${to.name}::text, ${net}::bigint, ${reason}::text FROM t WHERE ${net}::bigint > 0 RETURNING 1)
      SELECT id FROM t`;
    if (!r.length) throw new HttpError(500, "The tip didn't save.");
    return r[0];
  });
  await sendRewards(env, sql).catch(() => {});
  await tell(env, sql, to.xuid, `${who.name} sent you a tip`, hide ? "Open Galaxy Business to see it." : `${dollars(net)}${message ? `: "${message.slice(0, 60)}"` : ""}`, `tip-${to.xuid}`);
  return json({ ok: true, id: Number(row.id), amount: cents, fee, net, message: `Tip sent to ${to.name}. ${fee ? `${dollars(net)} reached them after the ${dollars(fee)} fee.` : "They get all of it (no fee for BIZ Pro+)."}` });
}

const shapeTip = (r, viewer) => {
  const mine = r.to_xuid === viewer || r.from_xuid === viewer;
  const hidden = Boolean(r.hide_amount) && !mine;
  return { id: Number(r.id), from: r.from_name, fromXuid: r.from_xuid, amount: hidden ? null : Number(r.amount_cents), hidden: Boolean(r.hide_amount), message: r.message, reply: r.reply || "", repliedAt: r.replied_at, at: r.created_at,
    canReply: r.to_xuid === viewer && !r.reply, canHide: mine, to: r.to_name };
};

// GET /api/biz/tips?toXuid=&companyId=
export async function tipList(request, env, ctx, url) {
  const { sql, who } = await start(request, env, { link: false });
  const cid = url.searchParams.get("companyId");
  const target = await tipTarget(sql, cid ? { companyId: cid } : { toXuid: url.searchParams.get("toXuid") });
  const rows = target.companyId
    ? await sql`SELECT * FROM biz_tips WHERE to_xuid = ${target.xuid}::text AND company_id = ${target.companyId}::bigint ORDER BY id DESC LIMIT 30`
    : await sql`SELECT * FROM biz_tips WHERE to_xuid = ${target.xuid}::text AND company_id IS NULL ORDER BY id DESC LIMIT 30`;
  const [t] = target.companyId
    ? await sql`SELECT count(*)::int AS n, COALESCE(sum(amount_cents - fee_cents), 0)::bigint AS cents FROM biz_tips WHERE to_xuid = ${target.xuid}::text AND company_id = ${target.companyId}::bigint`
    : await sql`SELECT count(*)::int AS n, COALESCE(sum(amount_cents - fee_cents), 0)::bigint AS cents FROM biz_tips WHERE to_xuid = ${target.xuid}::text AND company_id IS NULL`;
  const own = target.xuid === who.xuid;
  const feePct = (await tipFeeBp(env, sql, target.xuid)) / 100;
  return json({ ok: true, feePct, to: { xuid: target.xuid, name: target.name, companyId: target.companyId, companyName: target.companyName }, count: t.n, total: own ? Number(t.cents) : null,
    canTip: Boolean(who.xuid) && !own, rules: { min: TIP.min, max: TIP.max, presets: TIP.presets, messageMax: TIP.messageMax },
    tips: rows.map((r) => shapeTip(r, who.xuid)) });
}

// GET /api/biz/tips/mine
export async function tipMine(request, env) {
  const { sql, who } = await start(request, env);
  const [got, sent, sum] = await Promise.all([
    sql`SELECT * FROM biz_tips WHERE to_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 50`,
    sql`SELECT * FROM biz_tips WHERE from_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 20`,
    sql`SELECT COALESCE(sum(amount_cents - fee_cents) FILTER (WHERE created_at > now() - interval '30 days'), 0)::bigint AS m30, COALESCE(sum(amount_cents - fee_cents), 0)::bigint AS total, count(*)::int AS n FROM biz_tips WHERE to_xuid = ${who.xuid}::text`,
  ]);
  const tier = await bizTier(env, sql, who.xuid);
  return json({ ok: true, received: got.map((r) => ({ ...shapeTip(r, who.xuid), net: Number(r.amount_cents) - Number(r.fee_cents), amount: Number(r.amount_cents) })), sent: sent.map((r) => ({ ...shapeTip(r, who.xuid), amount: Number(r.amount_cents) })),
    totals: { last30: Number(sum[0].m30), all: Number(sum[0].total), count: sum[0].n }, feePct: (await tipFeeBp(env, sql, who.xuid)) / 100 });
}

// POST /api/biz/tips/:id/reply { text }   (the receiver, once)
export async function tipReply(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "tipreply" });
  const body = await readJson(request);
  const reply = await clean(sql, body.text, TIP.messageMax, "Thank-you");
  if (!reply) throw new HttpError(400, "Write a short thank-you.");
  const done = await sql`UPDATE biz_tips SET reply = ${reply}::text, replied_at = now() WHERE id = ${num(params.id)}::bigint AND to_xuid = ${who.xuid}::text AND reply IS NULL RETURNING from_xuid`;
  if (!done.length) throw new HttpError(409, "You already said thank you, or that tip isn't yours.");
  await tell(env, sql, done[0].from_xuid, `${who.name} said thank you`, reply.slice(0, 100), `tipreply-${num(params.id)}`);
  return json({ ok: true, message: "Thank-you sent." });
}

// POST /api/biz/tips/:id/hide { hidden }   (the tipper or the receiver)
export async function tipHide(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "tiphide", link: true });
  const body = await readJson(request);
  const done = await sql`UPDATE biz_tips SET hide_amount = ${Boolean(body.hidden)}::boolean WHERE id = ${num(params.id)}::bigint AND (to_xuid = ${who.xuid}::text OR from_xuid = ${who.xuid}::text) RETURNING id`;
  if (!done.length) throw new HttpError(404, "That tip isn't yours.");
  return json({ ok: true, message: body.hidden ? "The amount is hidden." : "The amount is visible." });
}

// =====================================================================================================================
// 2. SPONSORED SPOTS
// =====================================================================================================================
const shapeSpot = (r) => ({ id: Number(r.id), slot: r.slot, kind: r.kind, title: r.title, blurb: r.blurb, image: r.image_id ? `/api/biz/images/${Number(r.image_id)}` : "", link: r.link, owner: r.owner_name, companyId: r.company_id ? Number(r.company_id) : null,
  endsAt: r.ends_at, startsAt: r.starts_at, status: r.status, duration: r.duration, price: Number(r.price_cents), paidWith: r.paid_with });
const spotCaps = (slot, xuid) => [
  { scope: `spot:slot:${slot}`, period: "live", n: 1, maxN: SPONSOR.capacity, msg: `All ${SPONSOR.capacity} spots in ${SPONSOR.slots[slot]} are taken right now. Try again when one ends.` },
  { scope: `spot:own:${xuid}`, period: "live", n: 1, maxN: SPONSOR.perOwner, msg: `You can have ${SPONSOR.perOwner} featured spots at a time.` },
];

// GET /api/biz/sponsored?slot=
export async function sponsoredList(request, env, ctx, url) {
  const { sql } = await start(request, env, { link: false });
  const slot = String(url.searchParams.get("slot") || "");
  if (!SPONSOR.slots[slot]) throw new HttpError(400, "Unknown spot.");
  const rows = await sql`SELECT * FROM biz_sponsored WHERE slot = ${slot}::text AND status = 'active' AND ends_at > now() ORDER BY starts_at DESC LIMIT ${SPONSOR.capacity}::int`;
  return json({ ok: true, slot, items: rows.map(shapeSpot) });
}

// GET /api/biz/sponsored/prices   (price list, free places, my spots and credits)
export async function sponsoredPrices(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  const live = await sql`SELECT slot, count(*)::int AS n FROM biz_sponsored WHERE status = 'active' AND ends_at > now() GROUP BY slot`;
  const used = Object.fromEntries(live.map((r) => [r.slot, r.n]));
  const mine = who.xuid ? await sql`SELECT * FROM biz_sponsored WHERE owner_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 20` : [];
  const credits = who.xuid ? (await getExtras(sql, who.xuid)).featured_credit : 0;
  const companies = who.xuid ? await sql`SELECT id, name, ticker FROM companies WHERE status = 'active' AND visibility = 'public' AND (owner_xuid = ${who.xuid}::text OR id IN (SELECT company_id FROM company_members WHERE xuid = ${who.xuid}::text AND role = 'cofounder')) ORDER BY id` : [];
  return json({ ok: true, linked: Boolean(who.xuid), slots: Object.entries(SPONSOR.slots).map(([key, name]) => ({ key, name, free: Math.max(0, SPONSOR.capacity - (used[key] || 0)), capacity: SPONSOR.capacity,
    prices: Object.fromEntries(Object.keys(SPONSOR.durations).map((d) => [d, SPONSOR.prices[key][d]])) })),
    durations: Object.entries(SPONSOR.durations).map(([key, d]) => ({ key, label: d.label })), perOwner: SPONSOR.perOwner, credits, mine: mine.map(shapeSpot),
    companies: companies.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker })), canStaff: can(who.user, "manage_economy") });
}

// POST /api/biz/sponsored { slot, duration, kind: talent|company, companyId, title, blurb, imageId, payWith: money|credit }
export async function sponsoredBuy(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "spot" });
  const body = await readJson(request);
  const slot = String(body.slot || ""), duration = String(body.duration || "");
  if (!SPONSOR.slots[slot]) throw new HttpError(400, "Choose where to be featured.");
  if (!SPONSOR.durations[duration]) throw new HttpError(400, "Choose how long.");
  const useCredit = body.payWith === "credit";
  if (useCredit && duration !== "24h") throw new HttpError(400, "A featured credit pays for a 24-hour spot.");
  const price = SPONSOR.prices[slot][duration];
  let kind = body.kind === "company" ? "company" : "talent", link = "", defaultTitle = "", companyId = null;
  if (kind === "company") {
    const c = await runs(sql, who, body.companyId);
    if (c.visibility === "private") throw new HttpError(400, "Only public companies can be featured.");
    await assertNotFrozen(sql, c.id);
    companyId = c.id; link = `#/c/${c.id}`; defaultTitle = c.name;
  } else {
    if (await hasTable(sql, "biz_talent")) {
      const [t] = await sql`SELECT 1 AS x FROM biz_talent WHERE xuid = ${who.xuid}::text`;
      if (!t) throw new HttpError(400, "Set up your talent profile first, then you can feature it.");
    }
    link = `#/talent/${who.xuid}`; defaultTitle = who.name;
  }
  const title = (await text(sql, body.title, SPONSOR.titleMax, "Title")) || defaultTitle.slice(0, SPONSOR.titleMax);
  const blurb = await text(sql, body.blurb, SPONSOR.blurbMax, "Description");
  let imageId = null;
  if (body.imageId && (await hasTable(sql, "biz_images"))) {
    const [im] = await sql`SELECT id FROM biz_images WHERE id = ${num(body.imageId)}::bigint AND user_id = ${who.user.id}::bigint`;
    if (!im) throw new HttpError(400, "That picture isn't yours.");
    imageId = Number(im.id);
  }
  const ms = SPONSOR.durations[duration].ms;
  const row = await spend(env, sql, who, { cents: useCredit ? 0 : price, note: `featured spot in ${SPONSOR.slots[slot]}`, caps: spotCaps(slot, who.xuid), credit: useCredit ? "featured_credit" : null }, async () => {
    const r = await sql`INSERT INTO biz_sponsored (owner_xuid, owner_name, kind, company_id, slot, title, blurb, image_id, link, duration, price_cents, paid_with, ends_at)
      VALUES (${who.xuid}::text, ${who.name}::text, ${kind}::text, ${companyId}::bigint, ${slot}::text, ${title}::text, ${blurb}::text, ${imageId}::bigint, ${link}::text, ${duration}::text, ${useCredit ? 0 : price}::bigint, ${useCredit ? "credit" : "money"}::text, now() + (${ms}::bigint * interval '1 millisecond'))
      RETURNING *`;
    return r[0];
  });
  return json({ ok: true, spot: shapeSpot(row), message: `You're featured in ${SPONSOR.slots[slot]} for ${SPONSOR.durations[duration].label}.` });
}

// POST /api/biz/sponsored/:id/remove { refund: true|false, reason }   (staff; the buyer never gets a refund after a spot started)
export async function sponsoredRemove(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "spotrm", link: false });
  staffOnly(who);
  const body = await readJson(request);
  const wantRefund = body.refund !== false;
  const reason = String(body.reason || "").trim().slice(0, 200);
  const id = num(params.id);
  const done = await sql`
    WITH u AS (UPDATE biz_sponsored SET status = 'removed', removed_by = ${who.name}::text, refund_cents = CASE WHEN ${wantRefund}::boolean AND paid_with = 'money' THEN price_cents ELSE 0 END
                WHERE id = ${id}::bigint AND status = 'active' RETURNING id, owner_xuid, owner_name, slot, price_cents, paid_with, refund_cents),
    r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT owner_xuid, owner_name, refund_cents, 'Business: featured spot removed, refund' FROM u WHERE refund_cents > 0 RETURNING 1),
    s AS (UPDATE biz_mz_caps c SET n = GREATEST(0, c.n - 1) FROM u WHERE c.scope = 'spot:slot:' || u.slot AND c.period = 'live' RETURNING 1),
    o AS (UPDATE biz_mz_caps c SET n = GREATEST(0, c.n - 1) FROM u WHERE c.scope = 'spot:own:' || u.owner_xuid AND c.period = 'live' RETURNING 1)
    SELECT id, owner_xuid, owner_name, price_cents, paid_with, refund_cents FROM u`;
  if (!done.length) throw new HttpError(409, "That spot isn't running (it may have ended already).");
  const s = done[0];
  if (wantRefund && s.paid_with === "credit") await grantExtra(sql, s.owner_xuid, "featured_credit", 1, { days: EXTRAS.featured_credit.days, source: "staff refund" });
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}::bigint, 'biz.sponsored.remove', ${JSON.stringify({ id, owner: s.owner_xuid, refund: Number(s.refund_cents), reason })}::jsonb)`;
  await sendRewards(env, sql).catch(() => {});
  await tell(env, sql, s.owner_xuid, "Your featured spot was removed", wantRefund ? "Staff removed it and you were refunded." : "Staff removed it.", `spotrm-${id}`);
  return json({ ok: true, message: wantRefund ? `Removed. ${s.paid_with === "credit" ? "The credit was given back." : `${dollars(s.refund_cents)} refunded.`}` : "Removed without a refund." });
}

async function expireSponsored(sql) {
  await sql`
    WITH ex AS (UPDATE biz_sponsored SET status = 'expired' WHERE status = 'active' AND ends_at <= now() RETURNING slot, owner_xuid),
    a AS (SELECT slot, count(*)::int AS k FROM ex GROUP BY slot),
    b AS (SELECT owner_xuid, count(*)::int AS k FROM ex GROUP BY owner_xuid),
    s AS (UPDATE biz_mz_caps c SET n = GREATEST(0, c.n - a.k) FROM a WHERE c.scope = 'spot:slot:' || a.slot AND c.period = 'live' RETURNING 1),
    o AS (UPDATE biz_mz_caps c SET n = GREATEST(0, c.n - b.k) FROM b WHERE c.scope = 'spot:own:' || b.owner_xuid AND c.period = 'live' RETURNING 1)
    SELECT count(*)::int AS n FROM ex`;
}

// =====================================================================================================================
// 3. AFFILIATE LINKS
// =====================================================================================================================
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => { const b = new Uint8Array(8); crypto.getRandomValues(b); return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join(""); };
async function affiliateOf(sql, who) {
  for (let i = 0; i < 6; i++) {
    const [a] = await sql`SELECT code FROM biz_affiliates WHERE xuid = ${who.xuid}::text`;
    if (a) return a.code;
    await sql`INSERT INTO biz_affiliates (xuid, name, code) VALUES (${who.xuid}::text, ${who.name}::text, ${makeCode()}::text) ON CONFLICT DO NOTHING`;
  }
  throw new HttpError(500, "Couldn't make your invite code. Try again.");
}
const cleanCode = (c) => String(c || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);

// POST /api/biz/affiliate/claim { code }   (the page sends the code it stored from ?ref=)
export async function affiliateClaim(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "affclaim" });
  const body = await readJson(request);
  const code = cleanCode(body.code);
  if (!code) throw new HttpError(400, "That invite link isn't valid.");
  const [a] = await sql`SELECT xuid, name FROM biz_affiliates WHERE code = ${code}::text`;
  if (!a) throw new HttpError(404, "That invite link isn't valid.");
  if (a.xuid === who.xuid) throw new HttpError(400, "You can't use your own invite link.");
  const r = await sql`INSERT INTO biz_referrals (buyer_xuid, buyer_name, referrer_xuid, code) VALUES (${who.xuid}::text, ${who.name}::text, ${a.xuid}::text, ${code}::text)
                      ON CONFLICT (buyer_xuid) DO UPDATE SET referrer_xuid = EXCLUDED.referrer_xuid, code = EXCLUDED.code, claimed_at = now(), buyer_name = EXCLUDED.buyer_name
                      WHERE biz_referrals.locked_at IS NULL RETURNING referrer_xuid`;
  if (!r.length) return json({ ok: true, locked: true, message: "Your first purchase already decided who invited you. This link won't change it." });
  return json({ ok: true, locked: false, by: a.name, message: `You were invited by ${a.name}.` });
}

// Used by the gigs and store modules (and our own cron) when a buyer completes a paid gig or purchase.
//   creditAffiliate(env, sql, { buyerXuid, buyerName, cents, kind: "gig"|"store", refId, code? })
// The buyer's referrer is locked at their first qualifying event. The referrer gets 2% (at most $50 per referral per month)
// through the rewards queue. The same event (kind + refId) is never credited twice. Never throws.
export async function creditAffiliate(env, sql, { buyerXuid, buyerName = "", cents, kind, refId, code = "" }) {
  try {
    const event = Math.floor(Number(cents) || 0);
    if (!buyerXuid || !kind || refId == null || event < AFFILIATE.minEventCents) return { credited: 0 };
    const c = cleanCode(code);
    if (c) {
      const [a] = await sql`SELECT xuid FROM biz_affiliates WHERE code = ${c}::text`;
      if (a && a.xuid !== buyerXuid) await sql`INSERT INTO biz_referrals (buyer_xuid, buyer_name, referrer_xuid, code) VALUES (${buyerXuid}::text, ${buyerName}::text, ${a.xuid}::text, ${c}::text) ON CONFLICT DO NOTHING`;
    }
    // lock (the first qualifying event decides, with or without a referrer)
    const [lock] = await sql`INSERT INTO biz_referrals (buyer_xuid, buyer_name, referrer_xuid, locked_at, first_kind) VALUES (${buyerXuid}::text, ${buyerName}::text, NULL, now(), ${kind}::text)
                             ON CONFLICT (buyer_xuid) DO UPDATE SET locked_at = COALESCE(biz_referrals.locked_at, now()), first_kind = CASE WHEN biz_referrals.locked_at IS NULL THEN ${kind}::text ELSE biz_referrals.first_kind END
                             RETURNING referrer_xuid`;
    const referrer = lock?.referrer_xuid;
    if (!referrer || referrer === buyerXuid) return { credited: 0 };
    const [first] = await sql`INSERT INTO biz_aff_credits (kind, ref_id, buyer_xuid, referrer_xuid, event_cents, credit_cents) VALUES (${kind}::text, ${String(refId)}::text, ${buyerXuid}::text, ${referrer}::text, ${event}::bigint, 0) ON CONFLICT (kind, ref_id) DO NOTHING RETURNING id`;
    if (!first) return { credited: 0, duplicate: true };
    const want = Math.floor((event * AFFILIATE.pct) / 100);
    const scope = `aff:${referrer}:${buyerXuid}`, period = month();
    const granted = want > 0 ? await capTake(sql, scope, period, want, AFFILIATE.monthCapCents) : 0;
    if (granted > 0) {
      const [p] = await sql`SELECT gamertag FROM players WHERE xuid = ${referrer}::text`;
      try {
        await sql`WITH u AS (UPDATE biz_aff_credits SET credit_cents = ${granted}::bigint WHERE id = ${Number(first.id)}::bigint RETURNING id)
                  INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${referrer}::text, ${p?.gamertag || ""}::text, ${granted}::bigint, ${`Business: thanks for inviting ${buyerName || "a friend"}`.slice(0, 120)}::text FROM u`;
      } catch (e) {
        await capRelease(sql, { scope, period, cents: granted, n: 1 }).catch(() => {});
        await sql`DELETE FROM biz_aff_credits WHERE id = ${Number(first.id)}::bigint`.catch(() => {});
        throw e;
      }
      await sendRewards(env, sql).catch(() => {});
      await tell(env, sql, referrer, "Your invite earned a thank-you", `${buyerName || "Someone you invited"} made a purchase. You got ${dollars(granted)}.`, `aff-${first.id}`);
    }
    return { credited: granted };
  } catch (e) {
    console.error("affiliate credit failed", e?.message || e);
    return { credited: 0, error: true };
  }
}

// GET /api/biz/affiliate
export async function affiliateView(request, env) {
  const { sql, who } = await start(request, env);
  const code = await affiliateOf(sql, who);
  const monthStart = `${month()}-01T00:00:00Z`;
  const [rows, month1, all, mine] = await Promise.all([
    sql`SELECT r.buyer_xuid, r.buyer_name, r.claimed_at, r.locked_at, COALESCE((SELECT sum(c.credit_cents) FROM biz_aff_credits c WHERE c.buyer_xuid = r.buyer_xuid AND c.referrer_xuid = r.referrer_xuid), 0)::bigint AS earned,
               COALESCE((SELECT sum(c.credit_cents) FROM biz_aff_credits c WHERE c.buyer_xuid = r.buyer_xuid AND c.referrer_xuid = r.referrer_xuid AND c.created_at >= ${monthStart}::timestamptz), 0)::bigint AS earned_month
          FROM biz_referrals r WHERE r.referrer_xuid = ${who.xuid}::text ORDER BY r.claimed_at DESC LIMIT 50`,
    sql`SELECT COALESCE(sum(credit_cents), 0)::bigint AS c FROM biz_aff_credits WHERE referrer_xuid = ${who.xuid}::text AND created_at >= ${monthStart}::timestamptz`,
    sql`SELECT COALESCE(sum(credit_cents), 0)::bigint AS c, count(*)::int AS n FROM biz_aff_credits WHERE referrer_xuid = ${who.xuid}::text`,
    sql`SELECT a.name FROM biz_referrals r JOIN biz_affiliates a ON a.xuid = r.referrer_xuid WHERE r.buyer_xuid = ${who.xuid}::text`,
  ]);
  return json({ ok: true, code, pct: AFFILIATE.pct, monthCap: AFFILIATE.monthCapCents, minEvent: AFFILIATE.minEventCents,
    totals: { month: Number(month1[0].c), all: Number(all[0].c), events: all[0].n, referrals: rows.length },
    referrals: rows.map((r) => ({ name: r.buyer_name, claimedAt: r.claimed_at, locked: Boolean(r.locked_at), earned: Number(r.earned), earnedMonth: Number(r.earned_month), left: Math.max(0, AFFILIATE.monthCapCents - Number(r.earned_month)) })),
    invitedBy: mine[0]?.name || null });
}

// Our own safety net: gigs that completed after the buyer's invite was claimed (works even if the gigs module never calls us).
async function affiliateGigScan(env, sql) {
  if (!(await hasTable(sql, "biz_gigs"))) return;
  const rows = await sql`
    SELECT g.id, g.client_xuid, g.client_name, g.budget_cents FROM biz_gigs g JOIN biz_referrals r ON r.buyer_xuid = g.client_xuid AND r.referrer_xuid IS NOT NULL
     WHERE g.status = 'completed' AND g.completed_at IS NOT NULL AND g.completed_at >= r.claimed_at AND g.completed_at > now() - interval '3 days'
       AND NOT EXISTS (SELECT 1 FROM biz_aff_credits c WHERE c.kind = 'gig' AND c.ref_id = g.id::text) ORDER BY g.id LIMIT 40`;
  for (const g of rows) await creditAffiliate(env, sql, { buyerXuid: g.client_xuid, buyerName: g.client_name, cents: Number(g.budget_cents), kind: "gig", refId: String(g.id) });
}

// =====================================================================================================================
// 4. PAY WHAT YOU WANT and LIMITED EDITIONS
// =====================================================================================================================
// The store module calls these. priceRules never throws (a missing table means "no rules").
export async function priceRules(sql, productId) {
  const id = num(productId);
  try {
    const [p] = await sql`SELECT min_cents, suggested_cents FROM biz_product_pwyw WHERE product_id = ${id}::bigint`;
    const [e] = await sql`SELECT total, (SELECT count(*)::int FROM biz_edition_claims c WHERE c.product_id = ${id}::bigint) AS claimed FROM biz_product_editions WHERE product_id = ${id}::bigint`;
    const limited = e ? { total: Number(e.total), claimed: Number(e.claimed), left: Math.max(0, Number(e.total) - Number(e.claimed)) } : null;
    return { productId: id, pwyw: p ? { minCents: Number(p.min_cents), suggestedCents: Number(p.suggested_cents) } : null, limited, soldOut: Boolean(limited && limited.left === 0) };
  } catch { return { productId: id, pwyw: null, limited: null, soldOut: false }; }
}
// The price to charge for one unit: the shop price, or what the buyer chose when the product is pay-what-you-want.
export function resolvePrice(rules, baseCents, offerCents) {
  if (rules?.soldOut) throw new HttpError(409, "This limited edition is sold out.");
  if (!rules?.pwyw) return Math.floor(Number(baseCents) || 0);
  const offer = Math.floor(Number(offerCents));
  if (!Number.isFinite(offer)) return Math.max(rules.pwyw.suggestedCents, rules.pwyw.minCents);
  if (offer < rules.pwyw.minCents) throw new HttpError(400, `The lowest price for this is ${dollars(rules.pwyw.minCents)}.`);
  if (offer > ADDONS.priceMax) throw new HttpError(400, `The most you can pay for one thing is ${dollars(ADDONS.priceMax)}.`);
  return offer;
}
// Reserves the next free edition number for a buyer: "#3 of 10". Returns null when the product isn't a limited edition.
// Throws 409 when sold out. Call BEFORE taking money, and releaseEdition() if the payment then fails.
export async function claimEdition(sql, productId, buyerXuid, { buyerName = "", ref = "" } = {}) {
  const id = num(productId);
  for (let i = 0; i < 8; i++) {
    const [ed] = await sql`SELECT total FROM biz_product_editions WHERE product_id = ${id}::bigint`;
    if (!ed) return null;
    const r = await sql`
      WITH pick AS (SELECT g AS no FROM generate_series(1, ${Number(ed.total)}::int) AS g
                     WHERE NOT EXISTS (SELECT 1 FROM biz_edition_claims c WHERE c.product_id = ${id}::bigint AND c.edition_no = g) ORDER BY g LIMIT 1)
      INSERT INTO biz_edition_claims (product_id, edition_no, buyer_xuid, buyer_name, ref) SELECT ${id}::bigint, no, ${String(buyerXuid)}::text, ${String(buyerName)}::text, ${String(ref)}::text FROM pick
      ON CONFLICT DO NOTHING RETURNING edition_no`;
    if (r.length) { const no = Number(r[0].edition_no); return { edition: no, total: Number(ed.total), label: `#${no} of ${Number(ed.total)}` }; }
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_edition_claims WHERE product_id = ${id}::bigint`;
    if (n >= Number(ed.total)) throw new HttpError(409, "This limited edition is sold out.");
    // someone else took the same number a moment ago: try the next free one
  }
  throw new HttpError(409, "Lots of people are buying this at once. Please try again.");
}
export async function releaseEdition(sql, productId, editionNo, buyerXuid) {
  await sql`DELETE FROM biz_edition_claims WHERE product_id = ${num(productId)}::bigint AND edition_no = ${num(editionNo)}::int AND buyer_xuid = ${String(buyerXuid)}::text`;
}

async function productCompany(sql, who, productId) {
  const [p] = await sql`SELECT id, company_id, name, price_cents FROM company_products WHERE id = ${num(productId)}::bigint`;
  if (!p) throw new HttpError(404, "That product doesn't exist.");
  const co = await runs(sql, who, p.company_id);
  return { p, co };
}

// GET /api/biz/products/:id/rules   (any signed-in member: what the shop shows next to the price)
export async function productRules(request, env, ctx, url, params) {
  const { sql } = await start(request, env, { link: false });
  const [p] = await sql`SELECT p.id, p.price_cents, c.visibility, c.status FROM company_products p JOIN companies c ON c.id = p.company_id WHERE p.id = ${num(params.id)}::bigint`;
  if (!p || p.status !== "active" || p.visibility === "private") throw new HttpError(404, "That product doesn't exist.");
  return json({ ok: true, price: Number(p.price_cents), rules: await priceRules(sql, params.id) });
}

// GET /api/biz/products/:id/addons   (Founder / Co-Founder)
export async function addonsView(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const { p } = await productCompany(sql, who, params.id);
  const claims = await sql`SELECT edition_no, buyer_name, created_at FROM biz_edition_claims WHERE product_id = ${Number(p.id)}::bigint ORDER BY edition_no LIMIT 200`;
  return json({ ok: true, product: { id: Number(p.id), name: p.name, price: Number(p.price_cents) }, rules: await priceRules(sql, p.id), max: { price: ADDONS.priceMax, editions: ADDONS.editionsMax },
    claims: claims.map((c) => ({ no: Number(c.edition_no), buyer: c.buyer_name, at: c.created_at })) });
}

// POST /api/biz/products/:id/addons { pwyw: {min, suggested} | null, limited: {total} | null }  (omit a key to leave it as it is)
export async function addonsSave(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "addons" });
  const body = await readJson(request);
  const { p, co } = await productCompany(sql, who, params.id);
  await assertNotFrozen(sql, co.id);
  const id = Number(p.id);
  if (body.pwyw !== undefined) {
    if (body.pwyw === null) await sql`DELETE FROM biz_product_pwyw WHERE product_id = ${id}::bigint`;
    else {
      const min = intIn(body.pwyw.min ?? 0, 0, ADDONS.priceMax, "The lowest price");
      const sug = intIn(body.pwyw.suggested ?? min, 0, ADDONS.priceMax, "The suggested price");
      if (sug < min) throw new HttpError(400, "The suggested price can't be below the lowest price.");
      await sql`INSERT INTO biz_product_pwyw (product_id, min_cents, suggested_cents) VALUES (${id}::bigint, ${min}::bigint, ${sug}::bigint)
                ON CONFLICT (product_id) DO UPDATE SET min_cents = EXCLUDED.min_cents, suggested_cents = EXCLUDED.suggested_cents, updated_at = now()`;
    }
  }
  if (body.limited !== undefined) {
    if (body.limited === null) await sql`DELETE FROM biz_product_editions WHERE product_id = ${id}::bigint`;
    else {
      const total = intIn(body.limited.total, 1, ADDONS.editionsMax, "The number of copies");
      const r = await sql`INSERT INTO biz_product_editions (product_id, total) VALUES (${id}::bigint, ${total}::int)
                          ON CONFLICT (product_id) DO UPDATE SET total = EXCLUDED.total, updated_at = now()
                          WHERE EXCLUDED.total >= (SELECT count(*) FROM biz_edition_claims c WHERE c.product_id = ${id}::bigint) RETURNING product_id`;
      if (!r.length) throw new HttpError(400, "You can't go below the number of copies already sold.");
    }
  }
  return json({ ok: true, rules: await priceRules(sql, id), message: "Saved." });
}

// GET /api/biz/editions/mine   (editions I own)
export async function editionsMine(request, env) {
  const { sql, who } = await start(request, env);
  const rows = await sql`SELECT k.product_id, k.edition_no, k.created_at, p.name, e.total, c.name AS company, c.ticker FROM biz_edition_claims k JOIN company_products p ON p.id = k.product_id JOIN companies c ON c.id = p.company_id
                           LEFT JOIN biz_product_editions e ON e.product_id = k.product_id WHERE k.buyer_xuid = ${who.xuid}::text ORDER BY k.created_at DESC LIMIT 100`;
  return json({ ok: true, items: rows.map((r) => ({ productId: Number(r.product_id), product: r.name, company: r.company, ticker: r.ticker, no: Number(r.edition_no), total: r.total ? Number(r.total) : null, at: r.created_at })) });
}

// =====================================================================================================================
// 5. SELL BY THE HOUR
// =====================================================================================================================
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const fmtCache = new Map();
function localParts(ms, tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short", hour: "2-digit", minute: "2-digit", year: "numeric", month: "2-digit", day: "2-digit" }); fmtCache.set(tz, f); }
  const o = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { dow: DOW.indexOf(o.weekday), min: (Number(o.hour) % 24) * 60 + Number(o.minute), day: `${o.year}-${o.month}-${o.day}` };
}
const validTz = (tz) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
// This hour (a whole local hour that starts at `ms`) is inside one of the weekly windows.
function hourInWindows(windows, tz, ms) {
  const p = localParts(ms, tz);
  if (p.min % 60 !== 0) return false;
  return windows.some((w) => w.dow === p.dow && p.min >= w.start && p.min + 60 <= w.end);
}
function parseWindows(list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, "Add at least one time you're available.");
  if (list.length > BOOKING.windowsMax) throw new HttpError(400, `That's too many time slots (up to ${BOOKING.windowsMax}).`);
  return list.map((w) => {
    const dow = Math.round(Number(w.dow)), start = Math.round(Number(w.start)), end = Math.round(Number(w.end));
    if (!(dow >= 0 && dow <= 6) || !(start >= 0 && end <= 1440 && start < end) || start % 60 || end % 60) throw new HttpError(400, "Each available time needs a day, and a start and end on the hour.");
    return { dow, start, end };
  });
}
const shapeService = (r, extra = {}) => ({ id: Number(r.id), owner: r.owner_name, ownerXuid: r.owner_xuid, title: r.title, blurb: r.blurb, rate: Number(r.rate_cents), minHours: r.min_hours, maxHours: r.max_hours, tz: r.tz, windows: r.windows || [], active: r.active, ...extra });

// GET /api/biz/services?owner=<xuid>   (a person's services, or the newest ones)
export async function serviceList(request, env, ctx, url) {
  const { sql, who } = await start(request, env, { link: false });
  const owner = String(url.searchParams.get("owner") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const rows = owner
    ? await sql`SELECT * FROM biz_services WHERE owner_xuid = ${owner}::text AND active ORDER BY id DESC LIMIT 20`
    : await sql`SELECT * FROM biz_services WHERE active ORDER BY id DESC LIMIT 40`;
  return json({ ok: true, items: rows.map((r) => shapeService(r, { mine: r.owner_xuid === who.xuid })) });
}
// GET /api/biz/services/mine
export async function serviceMine(request, env) {
  const { sql, who } = await start(request, env);
  const rows = await sql`SELECT * FROM biz_services WHERE owner_xuid = ${who.xuid}::text ORDER BY id DESC`;
  return json({ ok: true, items: rows.map((r) => shapeService(r)), rules: { rateMin: BOOKING.rateMin, rateMax: BOOKING.rateMax, hoursMax: BOOKING.hoursMax, max: BOOKING.servicesPerOwner } });
}
// POST /api/biz/services { id?, title, blurb, rate (cents per hour), minHours, maxHours, tz, windows: [{dow,start,end}], active }
export async function serviceSave(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "service" });
  const b = await readJson(request, 12_000);
  const title = await clean(sql, b.title, 60, "Title");
  if (title.length < 3) throw new HttpError(400, "Give your service a title.");
  const blurb = await text(sql, b.blurb, 300, "Description");
  const rate = intIn(b.rate, BOOKING.rateMin, BOOKING.rateMax, "The hourly rate");
  const minH = intIn(b.minHours ?? 1, 1, BOOKING.hoursMax, "The shortest booking");
  const maxH = intIn(b.maxHours ?? minH, minH, BOOKING.hoursMax, "The longest booking");
  const tz = String(b.tz || "").trim();
  if (!tz || !validTz(tz)) throw new HttpError(400, "Choose your time zone.");
  const windows = parseWindows(b.windows);
  const active = b.active !== false;
  const id = num(b.id);
  if (id) {
    const r = await sql`UPDATE biz_services SET title = ${title}::text, blurb = ${blurb}::text, rate_cents = ${rate}::bigint, min_hours = ${minH}::int, max_hours = ${maxH}::int, tz = ${tz}::text, windows = ${JSON.stringify(windows)}::jsonb, active = ${active}::boolean, owner_name = ${who.name}::text
                         WHERE id = ${id}::bigint AND owner_xuid = ${who.xuid}::text
                           AND (NOT ${active}::boolean OR active OR (SELECT count(*) FROM biz_services WHERE owner_xuid = ${who.xuid}::text AND active) < ${BOOKING.servicesPerOwner}::int) RETURNING id`;
    if (!r.length) throw new HttpError(404, "That service isn't yours, or you already have the most services live.");
    return json({ ok: true, id, message: "Saved." });
  }
  const r = await sql`INSERT INTO biz_services (owner_xuid, owner_name, title, blurb, rate_cents, min_hours, max_hours, tz, windows, active)
                      SELECT ${who.xuid}::text, ${who.name}::text, ${title}::text, ${blurb}::text, ${rate}::bigint, ${minH}::int, ${maxH}::int, ${tz}::text, ${JSON.stringify(windows)}::jsonb, ${active}::boolean
                       WHERE (SELECT count(*) FROM biz_services WHERE owner_xuid = ${who.xuid}::text AND active) < ${BOOKING.servicesPerOwner}::int OR NOT ${active}::boolean RETURNING id`;
  if (!r.length) throw new HttpError(400, `You can offer up to ${BOOKING.servicesPerOwner} services at a time. Pause one first.`);
  return json({ ok: true, id: Number(r[0].id), message: "Your service is live." });
}

// The start times a service can be booked at (14 days by default).
async function openSlots(sql, svc, days) {
  const now = Date.now(), from = now + BOOKING.leadMs, to = now + days * 864e5;
  const taken = new Set((await sql`SELECT slot_start FROM biz_booking_slots WHERE seller_xuid = ${svc.owner_xuid}::text AND slot_start >= ${new Date(now - 36e5).toISOString()}::timestamptz AND slot_start < ${new Date(to + 864e5).toISOString()}::timestamptz`)
    .map((r) => new Date(r.slot_start).getTime()));
  const windows = Array.isArray(svc.windows) ? svc.windows : [];
  // walk whole hours (in the seller's zone) from the first aligned instant
  let t = Math.ceil(from / 9e5) * 9e5;
  while (localParts(t, svc.tz).min % 60 !== 0 && t < to) t += 9e5;
  const free = new Map();
  for (; t < to + BOOKING.hoursMax * 36e5; t += 36e5) free.set(t, t >= from && !taken.has(t) && hourInWindows(windows, svc.tz, t));
  const out = [];
  for (const [start, ok] of free) {
    if (!ok || start >= to) continue;
    let n = 0;
    while (n < svc.max_hours && free.get(start + n * 36e5)) n++;
    if (n >= svc.min_hours) out.push({ start: new Date(start).toISOString(), maxHours: n });
  }
  return out;
}
// GET /api/biz/services/:id/slots?days=14
export async function serviceSlots(request, env, ctx, url, params) {
  const { sql } = await start(request, env, { link: false });
  const [svc] = await sql`SELECT * FROM biz_services WHERE id = ${num(params.id)}::bigint AND active`;
  if (!svc) throw new HttpError(404, "That service isn't available.");
  const days = Math.min(BOOKING.horizonDays, Math.max(1, num(url.searchParams.get("days")) || 14));
  return json({ ok: true, service: shapeService(svc), slots: await openSlots(sql, svc, days) });
}

const bookingShape = (r, viewer) => ({ id: Number(r.id), serviceId: Number(r.service_id), title: r.title, seller: r.seller_name, sellerXuid: r.seller_xuid, buyer: r.buyer_name, buyerXuid: r.buyer_xuid, startsAt: r.starts_at, endsAt: r.ends_at, hours: r.hours,
  price: Number(r.price_cents), status: r.status, refund: Number(r.refund_cents), paid: Number(r.paid_cents), note: r.note, cancelledBy: r.cancelled_by, role: r.buyer_xuid === viewer ? "buyer" : "seller",
  started: new Date(r.starts_at).getTime() <= Date.now(), autoReleaseAt: new Date(new Date(r.ends_at).getTime() + BOOKING.releaseAfterMs).toISOString(),
  fullRefund: new Date(r.starts_at).getTime() > Date.now() + BOOKING.fullRefundMs });

// POST /api/biz/bookings { serviceId, startsAt (ISO), hours, note }
export async function bookingCreate(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "book" });
  const b = await readJson(request);
  const [svc] = await sql`SELECT * FROM biz_services WHERE id = ${num(b.serviceId)}::bigint AND active`;
  if (!svc) throw new HttpError(404, "That service isn't available.");
  if (svc.owner_xuid === who.xuid) throw new HttpError(400, "You can't book your own service.");
  const hours = intIn(b.hours, svc.min_hours, svc.max_hours, "The length");
  const startMs = Date.parse(String(b.startsAt || ""));
  if (!Number.isFinite(startMs) || startMs % 60_000 !== 0) throw new HttpError(400, "Choose a start time.");
  if (startMs < Date.now() + BOOKING.leadMs) throw new HttpError(400, "Book at least 2 hours ahead.");
  if (startMs > Date.now() + BOOKING.horizonDays * 864e5) throw new HttpError(400, `You can book up to ${BOOKING.horizonDays} days ahead.`);
  const windows = Array.isArray(svc.windows) ? svc.windows : [];
  for (let i = 0; i < hours; i++) if (!hourInWindows(windows, svc.tz, startMs + i * 36e5)) throw new HttpError(400, "That time isn't inside their available hours.");
  const price = Number(svc.rate_cents) * hours;
  if (price > BOOKING.totalMax) throw new HttpError(400, `One booking can be at most ${dollars(BOOKING.totalMax)}.`);
  const note = await text(sql, b.note, 200, "Note");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_bookings WHERE buyer_xuid = ${who.xuid}::text AND status IN ('booked', 'disputed')`;
  if (n >= BOOKING.openPerBuyer) throw new HttpError(429, `You have ${BOOKING.openPerBuyer} bookings open. Finish or cancel one first.`);
  const iso = new Date(startMs).toISOString();
  const soon24 = startMs - Date.now() <= 864e5, soon1 = startMs - Date.now() <= 36e5;
  const caps = [{ scope: `book:${who.xuid}`, period: today(), cents: price, n: 1, maxCents: BOOKING.dayCents, maxN: 40, msg: `You can book up to ${dollars(BOOKING.dayCents)} of sessions a day.` }];
  const row = await spend(env, sql, who, { cents: price, note: `booking with ${svc.owner_name}`, caps }, async () => {
      try {
        const r = await sql`
          WITH bk AS (INSERT INTO biz_bookings (service_id, title, seller_xuid, seller_name, buyer_xuid, buyer_name, starts_at, hours, ends_at, price_cents, note, rem24, rem1)
                      VALUES (${Number(svc.id)}::bigint, ${svc.title}::text, ${svc.owner_xuid}::text, ${svc.owner_name}::text, ${who.xuid}::text, ${who.name}::text, ${iso}::timestamptz, ${hours}::int, ${iso}::timestamptz + (${hours}::int * interval '1 hour'), ${price}::bigint, ${note}::text, ${soon24}::boolean, ${soon1}::boolean)
                      RETURNING id),
          sl AS (INSERT INTO biz_booking_slots (seller_xuid, slot_start, booking_id) SELECT ${svc.owner_xuid}::text, ${iso}::timestamptz + (g * interval '1 hour'), bk.id FROM bk, generate_series(0, ${hours}::int - 1) AS g RETURNING 1)
          SELECT id FROM bk`;
        return r[0];
      } catch (e) {
        if (isUnique(e)) throw new HttpError(409, "Someone just booked that time. Pick another. You weren't charged.");
        throw e;
      }
  });
  const when = new Date(startMs).toLocaleString("en-US", { timeZone: svc.tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  await tell(env, sql, svc.owner_xuid, `${who.name} booked ${hours} hour${hours === 1 ? "" : "s"}`, `${svc.title}, ${when} (${svc.tz}). The payment is held until it's done.`, `book-${row.id}`);
  return json({ ok: true, id: Number(row.id), message: `Booked. ${dollars(price)} is held until the session is done. You can confirm it afterwards, or it's released automatically after 24 hours.` });
}

// GET /api/biz/bookings   (mine as buyer and as seller)
export async function bookingList(request, env) {
  const { sql, who } = await start(request, env);
  const rows = await sql`SELECT * FROM biz_bookings WHERE buyer_xuid = ${who.xuid}::text OR seller_xuid = ${who.xuid}::text ORDER BY starts_at DESC LIMIT 80`;
  return json({ ok: true, items: rows.map((r) => bookingShape(r, who.xuid)), rules: { refundFullHours: 24, halfRefund: true, releaseHours: 24 } });
}
// GET /api/biz/bookings/disputes   (staff)
export async function bookingDisputes(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  staffOnly(who);
  const rows = await sql`SELECT * FROM biz_bookings WHERE status = 'disputed' ORDER BY id LIMIT 100`;
  return json({ ok: true, items: rows.map((r) => ({ ...bookingShape(r, ""), dispute: r.dispute_note })) });
}

const BOOK_REASON = { paid: "Business bookings: payment for a booked session", refund: "Business bookings: refund for a booked session", fee: "Business bookings: late cancellation share" };
// POST /api/biz/bookings/:id/:action   action = confirm | cancel | dispute | resolve
export async function bookingAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "bookact" });
  const body = await readJson(request).catch(() => ({}));
  const id = num(params.id);
  const [b] = await sql`SELECT * FROM biz_bookings WHERE id = ${id}::bigint`;
  if (!b) throw new HttpError(404, "That booking doesn't exist.");
  const action = params.action;
  const isBuyer = b.buyer_xuid === who.xuid, isSeller = b.seller_xuid === who.xuid;
  let msg = "";
  if (action === "confirm") {
    if (!isBuyer) throw new HttpError(403, "Only the person who booked can confirm.");
    const r = await sql`
      WITH u AS (UPDATE biz_bookings SET status = 'completed', paid_cents = price_cents, settled_at = now()
                  WHERE id = ${id}::bigint AND buyer_xuid = ${who.xuid}::text AND status = 'booked' AND starts_at <= now() RETURNING id, seller_xuid, seller_name, price_cents),
      r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, price_cents, ${BOOK_REASON.paid}::text FROM u WHERE price_cents > 0 RETURNING 1)
      SELECT id, price_cents FROM u`;
    if (!r.length) throw new HttpError(409, b.status !== "booked" ? "That booking is already settled." : "You can confirm once the session has started.");
    await tell(env, sql, b.seller_xuid, `${who.name} confirmed your session`, `${dollars(b.price_cents)} is on its way to you.`, `bookdone-${id}`);
    msg = `Confirmed. ${dollars(b.price_cents)} was paid to ${b.seller_name}.`;
  } else if (action === "cancel") {
    if (!isBuyer && !isSeller) throw new HttpError(403, "That booking isn't yours.");
    const by = isSeller ? "seller" : "buyer";
    const r = await sql`
      WITH u AS (UPDATE biz_bookings SET status = 'cancelled', cancelled_by = ${by}::text, settled_at = now(),
                        refund_cents = CASE WHEN ${by}::text = 'seller' OR starts_at > now() + interval '24 hours' THEN price_cents ELSE price_cents / 2 END,
                        paid_cents = price_cents - (CASE WHEN ${by}::text = 'seller' OR starts_at > now() + interval '24 hours' THEN price_cents ELSE price_cents / 2 END)
                  WHERE id = ${id}::bigint AND status = 'booked' AND starts_at > now() AND ((${by}::text = 'buyer' AND buyer_xuid = ${who.xuid}::text) OR (${by}::text = 'seller' AND seller_xuid = ${who.xuid}::text))
                  RETURNING id, buyer_xuid, buyer_name, seller_xuid, seller_name, refund_cents, paid_cents),
      d AS (DELETE FROM biz_booking_slots WHERE booking_id IN (SELECT id FROM u) RETURNING 1),
      rb AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT buyer_xuid, buyer_name, refund_cents, ${BOOK_REASON.refund}::text FROM u WHERE refund_cents > 0 RETURNING 1),
      rs AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, paid_cents, ${BOOK_REASON.fee}::text FROM u WHERE paid_cents > 0 RETURNING 1)
      SELECT id, refund_cents, paid_cents FROM u`;
    if (!r.length) throw new HttpError(409, b.status === "booked" ? "That session has already started, so it can't be cancelled. If something went wrong, use Report a problem." : "That booking is already settled.");
    const refunded = Number(r[0].refund_cents), kept = Number(r[0].paid_cents);
    await tell(env, sql, isSeller ? b.buyer_xuid : b.seller_xuid, `A booking was cancelled`, isSeller ? `${who.name} cancelled. You were refunded in full.` : `${who.name} cancelled.${kept ? ` You received ${dollars(kept)}.` : ""}`, `bookcancel-${id}`);
    msg = isSeller ? `Cancelled. ${b.buyer_name} was refunded ${dollars(refunded)}.` : `Cancelled. You get ${dollars(refunded)} back${kept ? ` (${dollars(kept)} goes to ${b.seller_name}, because it was less than 24 hours before the start)` : " in full"}.`;
  } else if (action === "dispute") {
    if (!isBuyer) throw new HttpError(403, "Only the person who booked can report a problem.");
    const note = await clean(sql, body.note, 300, "What went wrong");
    if (!note) throw new HttpError(400, "Say briefly what went wrong.");
    const r = await sql`UPDATE biz_bookings SET status = 'disputed', dispute_note = ${note}::text WHERE id = ${id}::bigint AND buyer_xuid = ${who.xuid}::text AND status = 'booked' AND starts_at <= now() RETURNING id`;
    if (!r.length) throw new HttpError(409, "You can report a problem once the session has started and before it's settled.");
    await tell(env, sql, b.seller_xuid, "A problem was reported", `${who.name} reported a problem with your session. Staff will look at it, and the payment stays on hold.`, `bookdispute-${id}`);
    msg = "Reported. The payment stays on hold until staff decide.";
  } else if (action === "resolve") {
    staffOnly(who);
    const to = body.to === "buyer" ? "buyer" : body.to === "seller" ? "seller" : null;
    if (!to) throw new HttpError(400, "Choose who gets the money.");
    const r = to === "seller"
      ? await sql`
          WITH u AS (UPDATE biz_bookings SET status = 'completed', paid_cents = price_cents, settled_at = now() WHERE id = ${id}::bigint AND status = 'disputed' RETURNING id, seller_xuid, seller_name, price_cents),
          r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, price_cents, ${BOOK_REASON.paid}::text FROM u WHERE price_cents > 0 RETURNING 1) SELECT id FROM u`
      : await sql`
          WITH u AS (UPDATE biz_bookings SET status = 'refunded', refund_cents = price_cents, settled_at = now() WHERE id = ${id}::bigint AND status = 'disputed' RETURNING id, buyer_xuid, buyer_name, price_cents),
          r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT buyer_xuid, buyer_name, price_cents, ${BOOK_REASON.refund}::text FROM u WHERE price_cents > 0 RETURNING 1) SELECT id FROM u`;
    if (!r.length) throw new HttpError(409, "That booking isn't waiting for a decision.");
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}::bigint, 'biz.booking.resolve', ${JSON.stringify({ id, to })}::jsonb)`;
    await tell(env, sql, b.buyer_xuid, "Staff decided your booking problem", to === "buyer" ? "You were refunded." : "The payment went to the seller.", `bookres-${id}`);
    await tell(env, sql, b.seller_xuid, "Staff decided a booking problem", to === "seller" ? "You were paid." : "The buyer was refunded.", `bookres2-${id}`);
    msg = to === "seller" ? "The seller was paid." : "The buyer was refunded.";
  } else throw new HttpError(404, "Unknown action.");
  await sendRewards(env, sql).catch(() => {});
  return json({ ok: true, message: msg });
}

// Cron: pay sellers 24 hours after the session ended (unless a problem was reported), and send reminders. Safe to run twice.
async function bookingCron(env, sql) {
  const done = await sql`
    WITH pick AS (SELECT id FROM biz_bookings WHERE status = 'booked' AND ends_at + interval '24 hours' <= now() ORDER BY id LIMIT 100),
    u AS (UPDATE biz_bookings SET status = 'completed', paid_cents = price_cents, settled_at = now() WHERE id IN (SELECT id FROM pick) AND status = 'booked' RETURNING id, seller_xuid, seller_name, buyer_xuid, price_cents),
    r AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT seller_xuid, seller_name, price_cents, ${BOOK_REASON.paid}::text FROM u WHERE price_cents > 0 RETURNING 1)
    SELECT id, seller_xuid, buyer_xuid, price_cents FROM u`;
  if (done.length) await sendRewards(env, sql).catch(() => {});
  for (const d of done) {
    await tell(env, sql, d.seller_xuid, "A session was paid out", `${dollars(d.price_cents)} was released to you automatically.`, `bookauto-${d.id}`);
    await tell(env, sql, d.buyer_xuid, "Your session payment was released", "It was released automatically 24 hours after the session ended.", `bookauto2-${d.id}`);
  }
  for (const [col, within, label] of [["rem24", "24 hours", "tomorrow"], ["rem1", "1 hour", "in about an hour"]]) {
    const rows = col === "rem24"
      ? await sql`UPDATE biz_bookings SET rem24 = true WHERE status = 'booked' AND NOT rem24 AND starts_at <= now() + interval '24 hours' AND starts_at > now() RETURNING id, title, seller_xuid, buyer_xuid, seller_name, buyer_name`
      : await sql`UPDATE biz_bookings SET rem1 = true WHERE status = 'booked' AND NOT rem1 AND starts_at <= now() + interval '1 hour' AND starts_at > now() RETURNING id, title, seller_xuid, buyer_xuid, seller_name, buyer_name`;
    for (const r of rows) {
      await tell(env, sql, r.buyer_xuid, `Reminder: ${r.title}`, `Your session with ${r.seller_name} starts ${label}.`, `bookrem-${col}-${r.id}-b`);
      await tell(env, sql, r.seller_xuid, `Reminder: ${r.title}`, `Your session with ${r.buyer_name} starts ${label}.`, `bookrem-${col}-${r.id}-s`);
    }
  }
  await sql`DELETE FROM biz_booking_slots WHERE slot_start < now() - interval '2 days'`;
}

// =====================================================================================================================
// 6. SHARE GIFTING
// =====================================================================================================================
async function receiverByName(sql, name) {
  const n = String(name || "").trim();
  if (!n) throw new HttpError(400, "Type the gamertag of the player to gift to.");
  const [r] = await sql`SELECT p.xuid, p.gamertag, u.id AS user_id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE lower(p.gamertag) = lower(${n}::text) LIMIT 1`;
  if (!r) throw new HttpError(404, "No linked member has that gamertag.");
  return { xuid: r.xuid, name: r.gamertag };
}

// POST /api/biz/gifts { companyId, toName, shares, message }
export async function giftSend(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "gift" });
  const b = await readJson(request);
  const id = num(b.companyId);
  const k = intIn(b.shares, 1, GIFT.sharesMax, "Shares");
  const to = await receiverByName(sql, b.toName);
  if (to.xuid === who.xuid) throw new HttpError(400, "You can't gift shares to yourself.");
  const c = await loadActive(sql, id);   // 404 when it isn't on the market, 423 when staff froze it
  if (!(await canSee(sql, c, to.xuid))) throw new HttpError(403, `${c.name} is private, and ${to.name} isn't a shareholder, employee or invited guest. Invite them first.`);
  const message = await text(sql, b.message, 140, "Message");
  const [h] = await sql`SELECT shares, cost_cents FROM stock_holdings WHERE company_id = ${id}::bigint AND xuid = ${who.xuid}::text`;
  if (!h || Number(h.shares) < k) throw new HttpError(400, `You own ${h ? Number(h.shares) : 0} shares of ${c.ticker}.`);
  const founder = c.owner_xuid === who.xuid;
  const keep = founder ? founderMinKeepAt(Number(c.share_scale || 1)) : 0;
  if (founder && Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5) throw new HttpError(403, `As the Founder you can't move shares in the first ${FOUNDER_LOCK_DAYS} days.`);
  if (founder && Number(h.shares) - k < keep) throw new HttpError(400, `The Founder must keep at least ${keep} shares. You can gift up to ${Math.max(0, Number(h.shares) - keep)}.`);
  const cap = { scope: `gift:${who.xuid}`, period: today(), n: 1, maxN: GIFT.perDay, msg: `You can gift shares ${GIFT.perDay} times a day. Try again tomorrow.` };
  await capReserve(sql, cap);
  let row;
  try {
    // ONE statement: take from the giver (only if they still have them, keep the Founder minimum, and the company isn't frozen),
    // give to the receiver, and write the gift. If any guard fails nothing at all changes.
    const r = await sql`
      WITH old AS (SELECT cost_cents, shares FROM stock_holdings WHERE company_id = ${id}::bigint AND xuid = ${who.xuid}::text FOR UPDATE),
      dec AS (UPDATE stock_holdings h SET shares = h.shares - ${k}::int, cost_cents = h.cost_cents - floor(old.cost_cents::numeric * ${k}::int / old.shares)::bigint
               FROM old WHERE h.company_id = ${id}::bigint AND h.xuid = ${who.xuid}::text AND h.shares - ${k}::int >= ${keep}::int
                AND EXISTS (SELECT 1 FROM companies c WHERE c.id = ${id}::bigint AND c.status = 'active' AND c.frozen_at IS NULL AND (NOT ${founder}::boolean OR c.created_at <= now() - (${FOUNDER_LOCK_DAYS}::int * interval '1 day')))
               RETURNING floor(old.cost_cents::numeric * ${k}::int / old.shares)::bigint AS moved),
      inc AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT ${id}::bigint, ${to.xuid}::text, ${to.name}::text, ${k}::int, moved FROM dec
              ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost_cents = stock_holdings.cost_cents + EXCLUDED.cost_cents RETURNING 1),
      g AS (INSERT INTO biz_share_gifts (company_id, from_xuid, from_name, to_xuid, to_name, shares, cost_moved, message) SELECT ${id}::bigint, ${who.xuid}::text, ${who.name}::text, ${to.xuid}::text, ${to.name}::text, ${k}::int, moved, ${message}::text FROM dec RETURNING id)
      SELECT id FROM g`;
    if (!r.length) throw new HttpError(409, "That didn't go through (the company may be frozen, or your shares changed). Nothing was moved. Check and try again.");
    row = r[0];
  } catch (e) { await capRelease(sql, cap).catch(() => {}); throw e; }
  await tell(env, sql, to.xuid, `${who.name} gifted you ${k} share${k === 1 ? "" : "s"} of ${c.ticker}`, `You can decline within ${GIFT.declineHours} hours to send them back.`, `gift-${row.id}`);
  return json({ ok: true, id: Number(row.id), message: `Gifted ${k} share${k === 1 ? "" : "s"} of ${c.ticker} to ${to.name}. They can decline within ${GIFT.declineHours} hours.` });
}

// POST /api/biz/gifts/:id/decline   (the receiver, within 24 hours: the shares go back)
export async function giftDecline(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "giftdecline" });
  const id = num(params.id);
  const [g] = await sql`SELECT * FROM biz_share_gifts WHERE id = ${id}::bigint AND to_xuid = ${who.xuid}::text`;
  if (!g) throw new HttpError(404, "That gift isn't yours.");
  if (g.status !== "sent") throw new HttpError(409, "You already declined that gift.");
  if (Date.now() > new Date(g.created_at).getTime() + GIFT.declineHours * 36e5) throw new HttpError(409, `The ${GIFT.declineHours} hours to decline have passed.`);
  const c = await loadActive(sql, Number(g.company_id));
  const r = await sql`
    WITH gg AS (SELECT * FROM biz_share_gifts WHERE id = ${id}::bigint AND to_xuid = ${who.xuid}::text AND status = 'sent' AND created_at > now() - (${GIFT.declineHours}::int * interval '1 hour') FOR UPDATE),
    dec AS (UPDATE stock_holdings h SET shares = h.shares - gg.shares, cost_cents = GREATEST(0, h.cost_cents - gg.cost_moved) FROM gg
             WHERE h.company_id = gg.company_id AND h.xuid = gg.to_xuid AND h.shares >= gg.shares
               AND EXISTS (SELECT 1 FROM companies c WHERE c.id = gg.company_id AND c.status = 'active' AND c.frozen_at IS NULL AND (c.owner_xuid <> h.xuid OR h.shares - gg.shares >= 300 * c.share_scale))
             RETURNING 1),
    inc AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT gg.company_id, gg.from_xuid, gg.from_name, gg.shares, gg.cost_moved FROM gg WHERE EXISTS (SELECT 1 FROM dec)
            ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost_cents = stock_holdings.cost_cents + EXCLUDED.cost_cents RETURNING 1),
    up AS (UPDATE biz_share_gifts s SET status = 'declined', resolved_at = now() FROM gg WHERE s.id = gg.id AND EXISTS (SELECT 1 FROM dec) RETURNING s.id)
    SELECT id FROM up`;
  if (!r.length) throw new HttpError(409, `You no longer hold those ${g.shares} shares of ${c.ticker}, so they can't be sent back.`);
  await tell(env, sql, g.from_xuid, `${who.name} declined your gift`, `${g.shares} share${g.shares === 1 ? "" : "s"} of ${c.ticker} came back to you.`, `giftdecl-${id}`);
  return json({ ok: true, message: `Declined. ${g.shares} share${g.shares === 1 ? "" : "s"} of ${c.ticker} went back to ${g.from_name}.` });
}

// GET /api/biz/gifts
export async function giftList(request, env) {
  const { sql, who } = await start(request, env);
  const [rows, today_] = await Promise.all([
    sql`SELECT g.*, c.ticker, c.name AS company FROM biz_share_gifts g LEFT JOIN companies c ON c.id = g.company_id WHERE g.from_xuid = ${who.xuid}::text OR g.to_xuid = ${who.xuid}::text ORDER BY g.id DESC LIMIT 60`,
    sql`SELECT n FROM biz_mz_caps WHERE scope = ${`gift:${who.xuid}`}::text AND period = ${today()}::text`,
  ]);
  const holds = await sql`SELECT h.company_id, h.shares, c.name, c.ticker, c.owner_xuid, c.share_scale, c.created_at FROM stock_holdings h JOIN companies c ON c.id = h.company_id WHERE h.xuid = ${who.xuid}::text AND h.shares > 0 AND c.status = 'active' AND c.frozen_at IS NULL ORDER BY c.ticker LIMIT 100`;
  return json({ ok: true, perDay: GIFT.perDay, usedToday: Number(today_[0]?.n || 0), declineHours: GIFT.declineHours,
    holdings: holds.map((h) => { const founder = h.owner_xuid === who.xuid; const locked = founder && Date.now() < new Date(h.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5;
      return { companyId: Number(h.company_id), name: h.name, ticker: h.ticker, shares: Number(h.shares), giftable: locked ? 0 : Math.max(0, Number(h.shares) - (founder ? founderMinKeepAt(Number(h.share_scale || 1)) : 0)) }; }),
    items: rows.map((g) => ({ id: Number(g.id), companyId: Number(g.company_id), company: g.company, ticker: g.ticker, shares: g.shares, from: g.from_name, to: g.to_name, message: g.message, status: g.status, at: g.created_at,
      role: g.from_xuid === who.xuid ? "sender" : "receiver", canDecline: g.to_xuid === who.xuid && g.status === "sent" && Date.now() < new Date(g.created_at).getTime() + GIFT.declineHours * 36e5,
      declineUntil: new Date(new Date(g.created_at).getTime() + GIFT.declineHours * 36e5).toISOString() })) });
}

// =====================================================================================================================
// 7. PAYROLL CALENDAR and CASH FORECAST
// =====================================================================================================================
const addMonths = (d, n) => { const x = new Date(d.getTime()); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(day, last)); return x; };
const LOW_CASH = 10_000;   // below $100 the forecast warns

// Repeats a date: returns every occurrence inside [from, to] (at most `max`).
function occurrences(first, step, from, to, { max = 200, ends = null, runs = null } = {}) {
  const out = [];
  let d = new Date(first.getTime()), i = 0;
  while (d <= to && out.length < max && i < 1000) {
    if (ends && d > ends) break;
    if (runs != null && out.length >= runs) break;
    if (d >= from) out.push(new Date(d.getTime()));
    i++;
    d = step.months ? addMonths(first, step.months * i) : new Date(first.getTime() + step.days * 864e5 * i);
  }
  return out;
}

// GET /api/biz/payroll-calendar?company=<id>&month=YYYY-MM&days=30|60|90&payEvery=7
export async function payrollCalendar(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const co = await runs(sql, who, url.searchParams.get("company"));
  const cid = co.id;
  const mm = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get("month") || "") ? url.searchParams.get("month") : month();
  const days = [30, 60, 90].includes(num(url.searchParams.get("days"))) ? num(url.searchParams.get("days")) : 30;
  const payEvery = Math.min(31, Math.max(1, num(url.searchParams.get("payEvery")) || 7));
  const monthStart = new Date(`${mm}-01T00:00:00Z`), monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0, 23, 59, 59));
  const now = new Date(), horizon = new Date(now.getTime() + days * 864e5);
  const dayStart = new Date(`${ymd(now)}T00:00:00Z`);
  const from = new Date(Math.min(monthStart.getTime(), dayStart.getTime())), to = new Date(Math.max(monthEnd.getTime(), horizon.getTime()));
  const ev = [];
  const add = (date, kind, label, cents, extra = {}) => ev.push({ date: ymd(date), kind, label, cents, ...extra });

  // payday: you run payroll by hand (once a day at most), so paydays are an estimate at the pace you choose
  const [emp] = await sql`SELECT COALESCE(sum(wage_cents), 0)::bigint AS total, count(*)::int AS n FROM company_employees WHERE company_id = ${cid}::bigint AND wage_cents > 0`;
  if (Number(emp.total) > 0) {
    const first = co.last_payroll_at ? new Date(new Date(co.last_payroll_at).getTime() + payEvery * 864e5) : dayStart;
    const start0 = first < dayStart ? new Date(dayStart.getTime()) : first;
    for (const d of occurrences(start0, { days: payEvery }, from, to)) add(d, "payroll", `Payroll (${emp.n} ${emp.n === 1 ? "person" : "people"})`, -Number(emp.total), { estimate: true });
  }
  if (await hasTable(sql, "biz_recurring")) {
    const rec = await sql`SELECT r.*, f.name AS from_name, t.name AS to_name FROM biz_recurring r JOIN companies f ON f.id = r.from_id JOIN companies t ON t.id = r.to_id WHERE r.status = 'active' AND (r.from_id = ${cid}::bigint OR r.to_id = ${cid}::bigint) LIMIT 100`;
    for (const r of rec) {
      const incoming = Number(r.from_id) === cid;
      const first = new Date(r.next_at);
      const left = r.runs_left == null ? null : Number(r.runs_left);
      for (const d of occurrences(first, r.every === "weekly" ? { days: 7 } : { months: 1 }, from, to, { ends: r.ends_at ? new Date(r.ends_at) : null, runs: left }))
        add(d, incoming ? "invoice_in" : "invoice_out", incoming ? `Recurring invoice to ${r.to_name}` : `Recurring invoice from ${r.from_name}`, incoming ? Number(r.amount_cents) : -Number(r.amount_cents), { estimate: incoming });
    }
  }
  if (await hasTable(sql, "company_invoices")) {
    const [owed] = await sql`SELECT COALESCE(sum(amount_cents), 0)::bigint AS c, count(*)::int AS n FROM company_invoices WHERE to_id = ${cid}::bigint AND status = 'pending'`;
    if (Number(owed.c) > 0) add(dayStart, "invoice_out", `Unpaid invoices (${owed.n})`, -Number(owed.c));
  }
  if ((await hasTable(sql, "biz_loan_schedule")) && (await hasTable(sql, "biz_loans"))) {
    const sch = await sql`SELECT s.due_at, s.amount_cents, s.interest_cents, l.borrower_id, l.lender_id, l.lender_name, l.borrower_name FROM biz_loan_schedule s JOIN biz_loans l ON l.id = s.loan_id
                           WHERE s.state = 'due' AND l.status = 'active' AND (l.borrower_id = ${cid}::bigint OR l.lender_id = ${cid}::bigint) ORDER BY s.due_at LIMIT 200`;
    for (const s of sch) {
      const out = Number(s.borrower_id) === cid, d = new Date(Math.max(new Date(s.due_at).getTime(), dayStart.getTime()));
      add(d, out ? "loan_out" : "loan_in", out ? `Loan repayment to ${s.lender_name}` : `Loan repayment from ${s.borrower_name}`, (out ? -1 : 1) * (Number(s.amount_cents) + Number(s.interest_cents)), { estimate: !out, late: new Date(s.due_at) < dayStart });
    }
  }
  if (await hasTable(sql, "dividend_policy")) {
    const [pol] = await sql`SELECT * FROM dividend_policy WHERE company_id = ${cid}::bigint AND enabled`;
    if (pol) {
      const [{ others }] = await sql`SELECT COALESCE(sum(shares), 0)::int AS others FROM stock_holdings WHERE company_id = ${cid}::bigint AND xuid <> ${co.owner_xuid}::text AND shares > 0`;
      const total = Number(pol.per_cents) * Number(others);
      if (total > 0) {
        const first = new Date(Math.max(new Date(pol.next_run_at).getTime(), dayStart.getTime()));
        for (const d of occurrences(first, { days: Number(pol.every_days) }, from, to)) add(d, "dividend", `Dividend (${others} shares)`, -total, { estimate: true });
      }
    }
  }
  ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.cents - b.cents));

  // the cash forecast starts from the Founder's balance (the company's cash is the Founder's wallet). Co-Founders see the net only.
  const start0 = co.isFounder ? Number(who.balance ?? 0) : null;
  const fe = ev.filter((e) => e.date >= ymd(dayStart) && e.date <= ymd(horizon));
  let run = start0 ?? 0, inflow = 0, outflow = 0, min = run, minDate = ymd(dayStart);
  const byDay = new Map();
  for (const e of fe) { byDay.set(e.date, (byDay.get(e.date) || 0) + e.cents); if (e.cents > 0) inflow += e.cents; else outflow += -e.cents; }
  const series = [];
  let low = null;
  for (let i = 0; i <= days; i++) {
    const date = ymd(new Date(dayStart.getTime() + i * 864e5));
    run += byDay.get(date) || 0;
    if (run < min) { min = run; minDate = date; }
    if (!low && start0 != null && run < LOW_CASH) low = { date, balance: run, short: run < 0 };
    if (!low && start0 == null && run < 0) low = { date, balance: run, short: true };
    if (i % (days > 30 ? 3 : 1) === 0 || i === days) series.push({ date, balance: run });
  }
  return json({ ok: true, company: { id: cid, name: co.name }, month: mm, role: co.isFounder ? "founder" : "cofounder", payEvery,
    events: ev.filter((e) => e.date >= ymd(monthStart) && e.date <= ymd(monthEnd)),
    forecast: { days, startBalance: start0, endBalance: run, inflow, outflow, net: inflow - outflow, min, minDate, lowCash: low, lowThreshold: LOW_CASH, series, assumptions: ["Payroll is an estimate at the pace you choose (you run it by hand).", "Money other companies owe you is only counted when it's a scheduled repayment or recurring invoice.", "Your own sales and tips aren't predicted."] } });
}

// =====================================================================================================================
// 8. EXTRAS SHOP
// =====================================================================================================================
// What a member has right now: { featured_credit, boost_post, proposal_pack, company_slot, portfolio_slots } (counts).
export async function getExtras(sql, xuid) {
  const out = Object.fromEntries(Object.keys(EXTRAS).map((k) => [k, 0]));
  try {
    const rows = await sql`SELECT kind, COALESCE(sum(qty), 0)::int AS n FROM biz_extras WHERE user_xuid = ${String(xuid)}::text AND qty > 0 AND (expires IS NULL OR expires > now()) GROUP BY kind`;
    for (const r of rows) if (r.kind in out) out[r.kind] = Number(r.n);
  } catch { /* table missing: nothing owned */ }
  return out;
}
// Adds units to the ledger (and the held counter that limits how many can be owned). source is for the history.
export async function grantExtra(sql, xuid, kind, qty = 1, { days = null, source = "grant" } = {}) {
  if (!EXTRAS[kind]) throw new Error(`unknown extra ${kind}`);
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  await sql`WITH g AS (INSERT INTO biz_extras (user_xuid, kind, qty, granted, expires, source) VALUES (${String(xuid)}::text, ${kind}::text, ${q}::int, ${q}::int, ${days ? new Date(Date.now() + days * 864e5).toISOString() : null}::timestamptz, ${String(source).slice(0, 40)}::text) RETURNING user_xuid, kind, qty)
            INSERT INTO biz_mz_caps (scope, period, n) SELECT 'extra:' || user_xuid || ':' || kind, 'held', qty FROM g ON CONFLICT (scope, period) DO UPDATE SET n = biz_mz_caps.n + EXCLUDED.n`;
}
// Uses up credits (oldest-expiring first). Each unit is one guarded statement; returns false (and gives back what it took) if there aren't enough.
export async function useExtra(sql, xuid, kind, n = 1) {
  if (!EXTRAS[kind]) return false;
  const used = [];
  for (let i = 0; i < n; i++) {
    let ok = false;
    for (let t = 0; t < 3 && !ok; t++) {
      const r = await sql`
        WITH pick AS (SELECT id FROM biz_extras WHERE user_xuid = ${String(xuid)}::text AND kind = ${kind}::text AND qty > 0 AND (expires IS NULL OR expires > now()) ORDER BY expires NULLS LAST, id LIMIT 1),
        u AS (UPDATE biz_extras SET qty = qty - 1 WHERE id IN (SELECT id FROM pick) AND qty > 0 AND (expires IS NULL OR expires > now()) RETURNING id),
        c AS (UPDATE biz_mz_caps SET n = GREATEST(0, n - 1) WHERE scope = 'extra:' || ${String(xuid)}::text || ':' || ${kind}::text AND period = 'held' AND EXISTS (SELECT 1 FROM u) RETURNING 1)
        SELECT id FROM u`;
      if (r.length) { ok = true; used.push(Number(r[0].id)); }
    }
    if (!ok) {
      if (used.length) await grantExtra(sql, xuid, kind, used.length, { days: EXTRAS[kind].days, source: "returned" }).catch(() => {});
      return false;
    }
  }
  return true;
}
const shapeExtra = (k) => ({ key: k, name: EXTRAS[k].name, blurb: EXTRAS[k].blurb, price: EXTRAS[k].price, qty: EXTRAS[k].qty, days: EXTRAS[k].days, hold: EXTRAS[k].hold, use: EXTRAS[k].use });

// GET /api/biz/extras
export async function extrasView(request, env) {
  const { sql, who } = await start(request, env);
  const [mine, hist, rows] = await Promise.all([
    getExtras(sql, who.xuid),
    sql`SELECT kind, qty, cents, created_at FROM biz_extra_purchases WHERE user_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 30`,
    sql`SELECT kind, qty, expires FROM biz_extras WHERE user_xuid = ${who.xuid}::text AND qty > 0 AND (expires IS NULL OR expires > now()) ORDER BY expires NULLS LAST LIMIT 50`,
  ]);
  return json({ ok: true, catalog: Object.keys(EXTRAS).map(shapeExtra), mine, balance: who.balance, daily: EXTRAS_DAY,
    active: rows.map((r) => ({ kind: r.kind, qty: Number(r.qty), expires: r.expires })),
    history: hist.map((r) => ({ kind: r.kind, name: EXTRAS[r.kind]?.name || r.kind, qty: Number(r.qty), cents: Number(r.cents), at: r.created_at })) });
}

// POST /api/biz/extras/buy { kind, count }
export async function extrasBuy(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "extras" });
  // Add-ons are real-money items in the Galaxy Store now (company slots are in Shop > Company slots).
  throw new HttpError(410, "Add-ons are in the Galaxy Store now (galaxymc.us/store, Shop). Nothing was taken.");
  const b = await readJson(request);
  const kind = String(b.kind || "");
  const e = EXTRAS[kind];
  if (!e) throw new HttpError(400, "Choose something to buy.");
  const count = intIn(b.count ?? 1, 1, 5, "How many");
  const cents = e.price * count, qty = e.qty * count;
  const caps = [
    { scope: `extrabuy:${who.xuid}`, period: today(), cents, n: 1, maxCents: EXTRAS_DAY.cents, maxN: EXTRAS_DAY.n, msg: `You can spend up to ${dollars(EXTRAS_DAY.cents)} in the extras shop a day. Try again tomorrow.` },
    { scope: `extra:${who.xuid}:${kind}`, period: "held", cents: 0, n: qty, maxN: e.hold, msg: `You can hold up to ${e.hold} of ${e.name}. Use some first.` },
  ];
  await spend(env, sql, who, { cents, note: `${e.name} x${count}`, caps }, async () => {
    const r = await sql`
      WITH p AS (INSERT INTO biz_extra_purchases (user_xuid, user_name, kind, qty, cents) VALUES (${who.xuid}::text, ${who.name}::text, ${kind}::text, ${qty}::int, ${cents}::bigint) RETURNING id),
      x AS (INSERT INTO biz_extras (user_xuid, kind, qty, granted, expires, source) SELECT ${who.xuid}::text, ${kind}::text, ${qty}::int, ${qty}::int, ${new Date(Date.now() + e.days * 864e5).toISOString()}::timestamptz, 'shop' FROM p RETURNING id)
      SELECT id FROM p`;
    if (!r.length) throw new HttpError(500, "The purchase didn't save.");
  });
  return json({ ok: true, mine: await getExtras(sql, who.xuid), message: `${e.name}${count > 1 ? ` x${count}` : ""} is yours (${dollars(cents)}).` });
}

async function extrasCron(sql) {
  await sql`
    WITH old AS (SELECT id, user_xuid, kind, qty FROM biz_extras WHERE expires IS NOT NULL AND expires <= now() AND qty > 0 FOR UPDATE),
    ex AS (UPDATE biz_extras e SET qty = 0 FROM old WHERE e.id = old.id RETURNING old.user_xuid, old.kind, old.qty),
    a AS (SELECT user_xuid, kind, sum(qty)::int AS q FROM ex GROUP BY user_xuid, kind)
    UPDATE biz_mz_caps c SET n = GREATEST(0, c.n - a.q) FROM a WHERE c.scope = 'extra:' || a.user_xuid || ':' || a.kind AND c.period = 'held'`;
}

// =====================================================================================================================
// Cron (every 5 minutes) and routes
// =====================================================================================================================
export async function cron(env) {
  const sql = getDb(env);
  for (const [name, fn] of [["sponsored", () => expireSponsored(sql)], ["bookings", () => bookingCron(env, sql)], ["extras", () => extrasCron(sql)], ["affiliate", () => affiliateGigScan(env, sql)],
    ["caps", () => sql`DELETE FROM biz_mz_caps WHERE period ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$' AND updated_at < now() - interval '70 days'`]]) {
    try { await fn(); } catch (e) { console.error(`business monetize cron (${name}) failed`, e?.message || e); }
  }
}

export const routes = [
  ["POST", "/api/biz/tips", tipSend],
  ["GET", "/api/biz/tips", tipList],
  ["GET", "/api/biz/tips/mine", tipMine],
  ["POST", "/api/biz/tips/:id/reply", tipReply],
  ["POST", "/api/biz/tips/:id/hide", tipHide],
  ["GET", "/api/biz/sponsored", sponsoredList],
  ["GET", "/api/biz/sponsored/prices", sponsoredPrices],
  ["POST", "/api/biz/sponsored", sponsoredBuy],
  ["POST", "/api/biz/sponsored/:id/remove", sponsoredRemove],
  ["GET", "/api/biz/affiliate", affiliateView],
  ["POST", "/api/biz/affiliate/claim", affiliateClaim],
  ["GET", "/api/biz/products/:id/rules", productRules],
  ["GET", "/api/biz/products/:id/addons", addonsView],
  ["POST", "/api/biz/products/:id/addons", addonsSave],
  ["GET", "/api/biz/editions/mine", editionsMine],
  ["GET", "/api/biz/services", serviceList],
  ["GET", "/api/biz/services/mine", serviceMine],
  ["POST", "/api/biz/services", serviceSave],
  ["GET", "/api/biz/services/:id/slots", serviceSlots],
  ["GET", "/api/biz/bookings", bookingList],
  ["GET", "/api/biz/bookings/disputes", bookingDisputes],
  ["POST", "/api/biz/bookings", bookingCreate],
  ["POST", "/api/biz/bookings/:id/:action", bookingAct],
  ["GET", "/api/biz/gifts", giftList],
  ["POST", "/api/biz/gifts", giftSend],
  ["POST", "/api/biz/gifts/:id/decline", giftDecline],
  ["GET", "/api/biz/payroll-calendar", payrollCalendar],
  ["GET", "/api/biz/extras", extrasView],
  ["POST", "/api/biz/extras/buy", extrasBuy],
];
