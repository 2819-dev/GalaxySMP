// Galaxy Business plans: the pricing page's backend.
//   BIZ / BIZ+ / BIZ Pro+ follow the Galaxy plan (nothing to buy here). BIZ Studio and BIZ Creator are passes bought with game
//   money (30 days, or a year for 10 months' price), a 7-day trial of Pro-level features once per member, a Founder badge, and
//   staff tools to grant or revoke any of it. What a member may do is answered in one place: getEntitlements() in src/lib/bizplans.js.
// Money rules: the game server is the only authority on balances (`debit`). A purchase claims an order row first (so a double click
// can't charge twice), takes the money, then adds the days in ONE statement; if that fails the money is paid back through the rewards
// queue. Renewals only happen when the member switched auto-renew on, they get a reminder first and a message after, and an
// unaffordable renewal simply lets the pass end. Nothing is ever taken silently.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { isOwner } from "../lib/names.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, debit, pay, dollars } from "./stocks.js";
import { notify } from "./notify.js";
import {
  PLAN_DEFS, PASS, FOUNDER, SPEC, ENT_KEYS, BADGE_NAMES, SUPPORT_NAMES, loadOverrides, resolveCatalog, sanitizeOverrides, passPrice, passDays, getEntitlements, usageOf,
} from "../lib/bizplans.js";

export { getEntitlements };
const STORE_URL = "https://galaxymc.us/store";
const SHOWN = ["free", "plus", "creator", "pro", "studio"];
const STAFF_PLANS = ["plus", "pro", "studio", "creator"];

async function userIdOf(sql, xuid) {
  const [r] = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${xuid}`;
  return r ? Number(r.id) : null;
}
// Best effort: a failed push never breaks the thing that already happened.
async function tell(env, sql, xuid, title, body) {
  try { const id = await userIdOf(sql, xuid); if (id) await notify(env, [id], "business", { title, body, url: "/", tag: "biz-plans" }); }
  catch (e) { console.error("plans notify failed", e?.message || e); }
}
const niceDate = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const daysLeft = (d) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 864e5));

async function staff(request, env) {
  const user = await requireUser(request, env);
  user.owner = isOwner(env, user.username, user.platform === "bedrock");
  if (!can(user, "manage_economy") && !can(user, "admin_panel")) throw new HttpError(403, "Your rank doesn't have permission to do that.");
  return user;
}
const audit = (sql, user, action, details) => sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, ${action}::text, ${JSON.stringify(details)}::jsonb)`;

// ---------------------------------------------------------------------------------------------------------------------
// GET /api/biz/plans: the catalog, what the member has now, trial and pass state
function catalogView(cat) {
  return SHOWN.map((key) => {
    const c = cat[key];
    return { key, name: c.name, tagline: c.tagline, via: c.via, galaxyName: c.galaxyName || null, popular: Boolean(c.popular), limits: c.limits, buyable: c.buyable,
      price: c.via === "pass" ? { month: c.price, year: passPrice(key, "year", cat), yearSaves: c.price * 12 - passPrice(key, "year", cat) } : null };
  });
}
const passState = (r, cat) => ({ plan: r.plan, name: cat[r.plan]?.name || r.plan, term: r.term, expiresAt: r.expires_at, daysLeft: daysLeft(r.expires_at), autoRenew: Boolean(r.auto_renew),
  renewCents: passPrice(r.plan, r.term, cat), lastPaid: Number(r.last_paid_cents || 0) });

async function planState(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const cat = resolveCatalog(await loadOverrides(sql));
  const ent = await getEntitlements(sql, { xuid: who.xuid, userId: who.user.id, env });
  const passes = who.xuid ? (await sql`SELECT plan, term, expires_at, auto_renew, last_paid_cents FROM biz_plan_passes WHERE xuid = ${who.xuid} AND expires_at > now() ORDER BY expires_at`).map((r) => passState(r, cat)) : [];
  const proLevel = ent.held.some((p) => ["pro", "studio"].includes(p.key));
  const usage = await usageOf(sql, who.xuid);
  return json({ ok: true, linked: Boolean(who.xuid), balance: who.balance, storeUrl: STORE_URL,
    catalog: catalogView(cat), spec: Object.fromEntries(ENT_KEYS.map((k) => [k, { label: SPEC[k].label, rule: SPEC[k].rule, fee: Boolean(SPEC[k].fee) }])), supportNames: SUPPORT_NAMES,
    badgeNames: BADGE_NAMES, entitlements: publicEnt(ent), usage, passes,
    trial: { days: PASS.trialDays, plan: PASS.trialPlan, used: ent.trial.used, active: ent.trial.active, endsAt: ent.trial.endsAt, available: Boolean(who.xuid) && !ent.trial.used && !proLevel },
    founder: { has: ent.founder, windowOpen: new Date() < new Date(`${FOUNDER.until}T23:59:59Z`), heldDays: FOUNDER.heldDays },
    yearly: { multiplier: PASS.yearMultiplier, days: PASS.yearDays } });
}
// The version of the entitlements that is safe to send to the browser.
function publicEnt(ent) {
  const { held, extras, owner, trial, activePlans, ...rest } = ent;
  return { ...rest, extras, activePlans, trial, owner };
}

// GET /api/biz/plans/me: just my entitlements and usage (for the small usage bar)
async function myEntitlements(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const ent = await getEntitlements(sql, { xuid: who.xuid, userId: who.user.id, env });
  return json({ ok: true, entitlements: publicEnt(ent), usage: await usageOf(sql, who.xuid), storeUrl: STORE_URL });
}

// ---------------------------------------------------------------------------------------------------------------------
// POST /api/biz/plans/pass { plan: "studio"|"creator", term: "month"|"year", expectCents? }
export async function buyPass(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizplans:buy:${who.user.id}`);
  const body = await readJson(request);
  const plan = String(body.plan || ""), term = body.term === "year" ? "year" : "month";
  const cat = resolveCatalog(await loadOverrides(sql));
  const def = cat[plan];
  if (!def || def.via !== "pass") throw new HttpError(400, "That plan can't be bought here. BIZ+ and BIZ Pro+ come with Galaxy+ and Galaxy Pro+.");
  if (!def.buyable) throw new HttpError(409, `${def.name} isn't on sale right now.`);
  const cents = passPrice(plan, term, cat), days = passDays(term);
  if (body.expectCents !== undefined && Number(body.expectCents) !== cents) throw new HttpError(409, `The price changed to ${dollars(cents)}. Look at it again and confirm.`);
  const [cur] = await sql`SELECT expires_at, expires_at > now() + make_interval(days => ${PASS.maxStackDays}::int) AS full FROM biz_plan_passes WHERE xuid = ${who.xuid} AND plan = ${plan}`;
  if (cur?.full) throw new HttpError(400, `You already have ${def.name} for more than a year. Come back closer to the end date.`);
  if (who.balance != null && who.balance < cents) throw new HttpError(409, `${def.name} costs ${dollars(cents)} and you have ${dollars(who.balance)}. Nothing was taken.`);

  // 1. claim: one purchase at a time per member
  const [order] = await sql`INSERT INTO biz_plan_orders (xuid, plan, term, kind, cents)
    SELECT ${who.xuid}::text, ${plan}::text, ${term}::text, 'buy', ${cents}::bigint
     WHERE NOT EXISTS (SELECT 1 FROM biz_plan_orders WHERE xuid = ${who.xuid}::text AND status = 'pending' AND created_at > now() - interval '2 minutes') RETURNING id`;
  if (!order) throw new HttpError(409, "Your last purchase is still being processed. Wait a moment and look again before you try once more.");
  // 2. take the money (the game server decides). If it fails nothing happened.
  try { await debit(env, who.xuid, cents, `${def.name} pass (${term === "year" ? "1 year" : "30 days"})`); }
  catch (e) {
    await sql`UPDATE biz_plan_orders SET status = 'failed', message = ${String(e.message || "").slice(0, 200)}::text WHERE id = ${order.id}`;
    throw e;
  }
  // 3. add the days in one statement; any failure here pays the money back
  let row;
  try {
    [row] = await sql`INSERT INTO biz_plan_passes (xuid, plan, term, expires_at, last_paid_cents)
      VALUES (${who.xuid}::text, ${plan}::text, ${term}::text, now() + make_interval(days => ${days}::int), ${cents}::bigint)
      ON CONFLICT (xuid, plan) DO UPDATE SET expires_at = GREATEST(biz_plan_passes.expires_at, now()) + make_interval(days => ${days}::int), term = EXCLUDED.term,
        last_paid_cents = EXCLUDED.last_paid_cents, reminded_for = NULL, ended_notified = NULL, renew_try_at = NULL, updated_at = now() RETURNING expires_at`;
    if (!row) throw new Error("no row");
  } catch (e) {
    console.error("plan pass activation failed, refunding", e?.message || e);
    try { await pay(env, sql, who.xuid, who.name, cents, `${def.name} pass refund`); await sql`UPDATE biz_plan_orders SET status = 'refunded', message = 'Could not activate' WHERE id = ${order.id}`; }
    catch (e2) { console.error("PLAN REFUND FAILED", who.xuid, cents, e2?.message || e2); await sql`UPDATE biz_plan_orders SET status = 'refund_failed' WHERE id = ${order.id}`.catch(() => {}); }
    throw new HttpError(500, `We couldn't switch on ${def.name}, so your ${dollars(cents)} is being paid back to your in-game balance.`);
  }
  await sql`UPDATE biz_plan_orders SET status = 'done' WHERE id = ${order.id}`;
  const ent = await getEntitlements(sql, { xuid: who.xuid, userId: who.user.id, env });
  return json({ ok: true, message: `${def.name} is on until ${niceDate(row.expires_at)}. ${dollars(cents)} was taken from your balance.`, expiresAt: row.expires_at, entitlements: publicEnt(ent) });
}

// POST /api/biz/plans/trial: 7 days of Pro-level features, once per member, ever
export async function startTrial(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizplans:trial:${who.user.id}`);
  const ent = await getEntitlements(sql, { xuid: who.xuid, userId: who.user.id, env });
  if (ent.held.some((p) => ["pro", "studio"].includes(p.key))) throw new HttpError(400, "You already have Pro-level features, so there is nothing to try.");
  const [g] = await sql`INSERT INTO biz_plan_grants (xuid, plan, kind, expires_at, reason) VALUES (${who.xuid}::text, ${PASS.trialPlan}::text, 'trial', now() + make_interval(days => ${PASS.trialDays}::int), 'Free trial')
                          ON CONFLICT DO NOTHING RETURNING expires_at`;
  if (!g) throw new HttpError(409, "You've already used your free trial. It can only be used once.");
  const after = await getEntitlements(sql, { xuid: who.xuid, userId: who.user.id, env });
  return json({ ok: true, message: `Your free trial is on until ${niceDate(g.expires_at)}. You have the BIZ Pro+ features. Nothing was charged and it won't renew.`, endsAt: g.expires_at, entitlements: publicEnt(after) });
}

// POST /api/biz/plans/autorenew { plan, on }
export async function setAutoRenew(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizplans:auto:${who.user.id}`);
  const body = await readJson(request);
  const on = body.on === true, plan = String(body.plan || "");
  const [r] = await sql`UPDATE biz_plan_passes SET auto_renew = ${on}::boolean, updated_at = now() WHERE xuid = ${who.xuid} AND plan = ${plan} AND expires_at > now() RETURNING plan, term, expires_at`;
  if (!r) throw new HttpError(404, "You don't have that pass right now.");
  const cat = resolveCatalog(await loadOverrides(sql));
  const price = passPrice(plan, r.term, cat);
  return json({ ok: true, autoRenew: on, message: on
    ? `Auto-renew is on. On ${niceDate(r.expires_at)} we'll take ${dollars(price)} if you have it, and tell you first. You can switch it off any time.`
    : "Auto-renew is off. The pass ends on its date and nothing more is taken." });
}

// ---------------------------------------------------------------------------------------------------------------------
// Staff
async function findMember(sql, q) {
  const s = String(q || "").trim();
  if (!s) throw new HttpError(400, "Type a gamertag or XUID.");
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${s} OR lower(gamertag) = lower(${s}) LIMIT 1`;
  if (!p) throw new HttpError(404, "No player with that name or XUID.");
  return { xuid: p.xuid, name: p.gamertag, userId: await userIdOf(sql, p.xuid) };
}
async function memberView(env, sql, m) {
  const cat = resolveCatalog(await loadOverrides(sql));
  const ent = await getEntitlements(sql, { xuid: m.xuid, userId: m.userId, env });
  const passes = (await sql`SELECT plan, term, expires_at, auto_renew, last_paid_cents FROM biz_plan_passes WHERE xuid = ${m.xuid} ORDER BY expires_at DESC`).map((r) => ({ ...passState(r, cat), active: new Date(r.expires_at) > new Date() }));
  const grants = (await sql`SELECT id, plan, kind, starts_at, expires_at, reason, revoked_at, revoke_reason, created_at FROM biz_plan_grants WHERE xuid = ${m.xuid} ORDER BY id DESC LIMIT 30`)
    .map((g) => ({ id: Number(g.id), plan: g.plan, kind: g.kind, startsAt: g.starts_at, expiresAt: g.expires_at, reason: g.reason, revoked: Boolean(g.revoked_at), revokeReason: g.revoke_reason }));
  const [loy] = await sql`SELECT since FROM biz_plan_loyalty WHERE xuid = ${m.xuid}`;
  const orders = (await sql`SELECT plan, term, kind, cents, status, created_at FROM biz_plan_orders WHERE xuid = ${m.xuid} ORDER BY id DESC LIMIT 10`).map((o) => ({ plan: o.plan, term: o.term, kind: o.kind, cents: Number(o.cents), status: o.status, at: o.created_at }));
  return { member: { xuid: m.xuid, name: m.name }, entitlements: publicEnt(ent), usage: await usageOf(sql, m.xuid), passes, grants, orders, plusSince: loy?.since || null };
}

// GET /api/biz/plans/admin/member?q=
export async function adminMember(request, env, ctx, url) {
  await staff(request, env);
  const sql = getDb(env);
  return json({ ok: true, ...(await memberView(env, sql, await findMember(sql, url.searchParams.get("q")))) });
}

// POST /api/biz/plans/admin/grant { q, plan: plus|pro|studio|creator|founder|trial, days, reason }
export async function adminGrant(request, env) {
  const user = await staff(request, env);
  const sql = getDb(env);
  const body = await readJson(request);
  const m = await findMember(sql, body.q);
  const plan = String(body.plan || "");
  const reason = String(body.reason || "").trim().slice(0, 200);
  if (reason.length < 3) throw new HttpError(400, "Write a short reason. It is kept in the log.");
  let kind = "staff", days = null, planKey = plan;
  if (plan === "founder") { kind = "founder"; }
  else if (plan === "trial") { kind = "trial"; planKey = PASS.trialPlan; days = PASS.trialDays; }
  else if (STAFF_PLANS.includes(plan)) {
    days = Math.round(Number(body.days));
    if (!(days >= 1 && days <= 365)) throw new HttpError(400, "Days must be between 1 and 365.");
  } else throw new HttpError(400, "Pick a plan to grant.");
  // make_interval(NULL) is NULL, so a permanent grant (Founder) gets no end date
  const [g] = await sql`INSERT INTO biz_plan_grants (xuid, plan, kind, expires_at, reason, granted_by)
                          VALUES (${m.xuid}::text, ${planKey}::text, ${kind}::text, now() + make_interval(days => ${days}::int), ${reason}::text, ${user.id}::bigint)
                          ON CONFLICT DO NOTHING RETURNING id`;
  if (!g) throw new HttpError(409, kind === "founder" ? `${m.name} already has (or had) the Founder badge.` : `${m.name} has already used the free trial.`);
  await audit(sql, user, "biz.plan.grant", { xuid: m.xuid, name: m.name, plan, days, reason });
  await tell(env, sql, m.xuid, kind === "founder" ? "You are a BIZ Founder" : "A BIZ plan was added to your account",
    kind === "founder" ? "You got the Founder badge and one extra company slot." : `${PLAN_DEFS[planKey].name} is on for ${days} days.`);
  return json({ ok: true, message: `Granted ${plan === "trial" ? "a trial" : plan} to ${m.name}.`, ...(await memberView(env, sql, m)) });
}

// POST /api/biz/plans/admin/revoke { id, reason }  (a grant)   or   { q, pass: "studio", reason }  (ends a bought pass; no automatic refund)
export async function adminRevoke(request, env) {
  const user = await staff(request, env);
  const sql = getDb(env);
  const body = await readJson(request);
  const reason = String(body.reason || "").trim().slice(0, 200);
  if (reason.length < 3) throw new HttpError(400, "Write a short reason. It is kept in the log.");
  if (body.pass) {
    const m = await findMember(sql, body.q);
    const [r] = await sql`UPDATE biz_plan_passes SET expires_at = now(), auto_renew = false, updated_at = now() WHERE xuid = ${m.xuid} AND plan = ${String(body.pass)} AND expires_at > now() RETURNING plan`;
    if (!r) throw new HttpError(404, "That member has no active pass like that.");
    await audit(sql, user, "biz.plan.revoke_pass", { xuid: m.xuid, name: m.name, plan: r.plan, reason });
    await tell(env, sql, m.xuid, "A BIZ pass was ended", `${PLAN_DEFS[r.plan].name} was ended by staff. Open a ticket if you have questions.`);
    return json({ ok: true, message: `Ended ${m.name}'s ${PLAN_DEFS[r.plan].name} pass.`, ...(await memberView(env, sql, m)) });
  }
  const [g] = await sql`UPDATE biz_plan_grants SET revoked_at = now(), revoked_by = ${user.id}::bigint, revoke_reason = ${reason}::text WHERE id = ${Number(body.id) || 0} AND revoked_at IS NULL RETURNING xuid, plan, kind`;
  if (!g) throw new HttpError(404, "That grant doesn't exist or was already revoked.");
  await audit(sql, user, "biz.plan.revoke", { id: Number(body.id), xuid: g.xuid, plan: g.plan, kind: g.kind, reason });
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${g.xuid}`;
  const m = { xuid: g.xuid, name: p?.gamertag || g.xuid, userId: await userIdOf(sql, g.xuid) };
  return json({ ok: true, message: `Revoked.`, ...(await memberView(env, sql, m)) });
}

// GET /api/biz/plans/admin/overrides
export async function adminOverridesGet(request, env) {
  await staff(request, env);
  const sql = getDb(env);
  const ov = await loadOverrides(sql);
  return json({ ok: true, overrides: ov, defaults: Object.fromEntries(Object.entries(PLAN_DEFS).map(([k, d]) => [k, { name: d.name, via: d.via, price: d.price || null, limits: d.limits }])), spec: Object.fromEntries(ENT_KEYS.map((k) => [k, { label: SPEC[k].label, rule: SPEC[k].rule }])) });
}
// POST /api/biz/plans/admin/overrides { overrides: { plans: { studio: { limits: { seats: 30 }, price: 3000000 } } } }   ({} clears every override)
export async function adminOverridesSet(request, env) {
  const user = await staff(request, env);
  const sql = getDb(env);
  const body = await readJson(request);
  const clean = sanitizeOverrides(body.overrides || {});
  await sql`INSERT INTO biz_plan_overrides (key, data, updated_by) VALUES ('catalog', ${JSON.stringify(clean)}::jsonb, ${user.id}::bigint)
            ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = now()`;
  await audit(sql, user, "biz.plan.overrides", clean);
  return json({ ok: true, overrides: clean, message: "Plan settings saved. They apply right away." });
}

// ---------------------------------------------------------------------------------------------------------------------
// cron (every 5 minutes; every step is guarded by the state in the database, so running twice is harmless)
async function renewals(env, sql) {
  const cat = resolveCatalog(await loadOverrides(sql));
  // The wait for an offline server is over: stop trying and let the pass end.
  const lapsed = await sql`UPDATE biz_plan_passes SET auto_renew = false, updated_at = now()
                            WHERE auto_renew AND expires_at < now() - make_interval(hours => ${PASS.renewGiveUpHours}::int) RETURNING xuid, plan`;
  for (const l of lapsed) await tell(env, sql, l.xuid, "Your pass wasn't renewed", `${cat[l.plan]?.name || "Your pass"} couldn't be renewed because the game server was offline. Nothing was taken.`);
  const due = await sql`SELECT xuid, plan, term, expires_at::text AS exp FROM biz_plan_passes
                         WHERE auto_renew AND expires_at <= now() + make_interval(hours => ${PASS.renewWindowHours}::int) AND (renew_try_at IS NULL OR renew_try_at < now() - interval '10 minutes') ORDER BY expires_at LIMIT 40`;
  for (const r of due) {
    const def = cat[r.plan];
    const [claim] = await sql`UPDATE biz_plan_passes SET renew_try_at = now() WHERE xuid = ${r.xuid} AND plan = ${r.plan} AND expires_at = ${r.exp}::timestamptz AND auto_renew
                                AND (renew_try_at IS NULL OR renew_try_at < now() - interval '10 minutes') RETURNING xuid`;
    if (!claim) continue;
    if (!def || def.via !== "pass" || !def.buyable) { await sql`UPDATE biz_plan_passes SET auto_renew = false WHERE xuid = ${r.xuid} AND plan = ${r.plan}`; continue; }
    const cents = passPrice(r.plan, r.term, cat), days = passDays(r.term);
    try { await debit(env, r.xuid, cents, `${def.name} pass renewal`); }
    catch (e) {
      if (e?.offline) continue;   // the server is offline: nothing was taken, try again soon
      await sql`UPDATE biz_plan_passes SET auto_renew = false, updated_at = now() WHERE xuid = ${r.xuid} AND plan = ${r.plan}`;
      await tell(env, sql, r.xuid, "Your pass wasn't renewed", `${def.name} needs ${dollars(cents)} to renew and the payment didn't go through, so nothing was taken. It ends on ${niceDate(r.exp)}.`);
      continue;
    }
    const [ok] = await sql`UPDATE biz_plan_passes SET expires_at = expires_at + make_interval(days => ${days}::int), last_paid_cents = ${cents}::bigint, reminded_for = NULL, ended_notified = NULL, renew_try_at = NULL, updated_at = now()
                             WHERE xuid = ${r.xuid} AND plan = ${r.plan} AND expires_at = ${r.exp}::timestamptz RETURNING expires_at`;
    if (!ok) { await pay(env, sql, r.xuid, "", cents, `${def.name} pass refund`).catch((e) => console.error("PLAN RENEW REFUND FAILED", r.xuid, cents, e?.message)); continue; }
    await sql`INSERT INTO biz_plan_orders (xuid, plan, term, kind, cents, status) VALUES (${r.xuid}::text, ${r.plan}::text, ${r.term}::text, 'renew', ${cents}::bigint, 'done')`;
    await tell(env, sql, r.xuid, "Your pass renewed", `${def.name} renewed for ${dollars(cents)} and now runs until ${niceDate(ok.expires_at)}. You can switch off auto-renew on the Plans page.`);
  }
}
async function reminders(env, sql) {
  const cat = resolveCatalog(await loadOverrides(sql));
  const soon = await sql`UPDATE biz_plan_passes SET reminded_for = expires_at
                          WHERE expires_at > now() AND expires_at <= now() + make_interval(days => ${PASS.reminderDays}::int) AND reminded_for IS DISTINCT FROM expires_at
                          RETURNING xuid, plan, term, expires_at, auto_renew`;
  for (const p of soon) {
    const name = cat[p.plan]?.name || "Your pass", price = passPrice(p.plan, p.term, cat);
    await tell(env, sql, p.xuid, `${name} ends soon`, p.auto_renew
      ? `It renews on ${niceDate(p.expires_at)} for ${dollars(price)} if you have it. You can switch auto-renew off on the Plans page.`
      : `It ends on ${niceDate(p.expires_at)}. Renew for ${dollars(price)} on the Plans page to keep it.`);
  }
  const over = await sql`UPDATE biz_plan_passes SET ended_notified = expires_at WHERE expires_at <= now() AND ended_notified IS DISTINCT FROM expires_at RETURNING xuid, plan`;
  for (const p of over) await tell(env, sql, p.xuid, `${cat[p.plan]?.name || "Your pass"} ended`, "You are back on your Galaxy plan. You can renew any time on the Plans page.");
  // trials
  const trialSoon = await sql`UPDATE biz_plan_grants SET notified_at = now() WHERE kind = 'trial' AND revoked_at IS NULL AND notified_at IS NULL AND expires_at > now() AND expires_at <= now() + interval '1 day' RETURNING xuid`;
  for (const t of trialSoon) await tell(env, sql, t.xuid, "Your BIZ trial ends tomorrow", "Keep the Pro features with Galaxy Pro+, or BIZ Studio from the Plans page.");
  const trialOver = await sql`UPDATE biz_plan_grants SET ended_notified_at = now() WHERE kind = 'trial' AND revoked_at IS NULL AND ended_notified_at IS NULL AND expires_at <= now() RETURNING xuid`;
  for (const t of trialOver) await tell(env, sql, t.xuid, "Your BIZ trial ended", "Thanks for trying the Pro features. Nothing was charged.");
}
async function founders(env, sql) {
  if (new Date() > new Date(`${FOUNDER.until}T23:59:59Z`)) return;
  // remember how long each Plus or Pro member has held the plan without a gap
  await sql`INSERT INTO biz_plan_loyalty (xuid, plan, since, last_seen)
              SELECT s.xuid, s.plan, now(), now() FROM subscriptions s WHERE s.plan IN ('plus', 'pro') AND (s.expires_at IS NULL OR s.expires_at > now())
            ON CONFLICT (xuid) DO UPDATE SET plan = EXCLUDED.plan, last_seen = now(),
              since = CASE WHEN biz_plan_loyalty.last_seen < now() - make_interval(days => ${FOUNDER.graceDays}::int) THEN now() ELSE biz_plan_loyalty.since END
            WHERE biz_plan_loyalty.last_seen < now() - interval '1 hour'`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_plan_grants WHERE kind = 'founder'`;
  const free = Math.max(0, FOUNDER.cap - n);
  if (!free) return;
  const got = await sql`INSERT INTO biz_plan_grants (xuid, plan, kind, reason)
                         SELECT l.xuid, 'founder', 'founder', 'Held Galaxy+ or Pro+ for ' || ${FOUNDER.heldDays}::int || ' days in a row' FROM biz_plan_loyalty l
                          WHERE l.since <= now() - make_interval(days => ${FOUNDER.heldDays}::int) AND l.last_seen > now() - make_interval(days => ${FOUNDER.graceDays}::int)
                          ORDER BY l.since LIMIT ${free}::int ON CONFLICT DO NOTHING RETURNING xuid`;
  for (const g of got) await tell(env, sql, g.xuid, "You are a BIZ Founder", "Thank you for being here early. You got the Founder badge and one extra company slot.");
}

export async function cron(env) {
  const sql = getDb(env);
  for (const [name, fn] of [["renewals", renewals], ["reminders", reminders], ["founders", founders]]) {
    try { await fn(env, sql); } catch (e) { console.error(`biz plans cron (${name}) failed`, e?.message || e); }
  }
}

export const routes = [
  ["GET", "/api/biz/plans", planState],
  ["GET", "/api/biz/plans/me", myEntitlements],
  ["POST", "/api/biz/plans/pass", buyPass],
  ["POST", "/api/biz/plans/trial", startTrial],
  ["POST", "/api/biz/plans/autorenew", setAutoRenew],
  ["GET", "/api/biz/plans/admin/member", adminMember],
  ["POST", "/api/biz/plans/admin/grant", adminGrant],
  ["POST", "/api/biz/plans/admin/revoke", adminRevoke],
  ["GET", "/api/biz/plans/admin/overrides", adminOverridesGet],
  ["POST", "/api/biz/plans/admin/overrides", adminOverridesSet],
];
