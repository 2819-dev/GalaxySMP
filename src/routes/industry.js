// Galaxy Business industry (biz.galaxymc.us workspace tabs "Goods", "Locations" and "Licenses", and /business in game):
//
//   Licenses    the government (staff who manage the economy) issues business licenses for some kinds of business
//               (factory, gas station, insurance, restaurant, franchising). A company applies and pays the fee from its bank
//               account; the fee is held until staff decide (denied: given back; approved: it goes to the government's account).
//               A license lasts 30 days. The owner approves every license and every renewal. Staff can revoke one. With "Require licenses"
//               on (the default), the game won't sell fuel or insurance for a company without the license, and factories
//               need a Factory license.
//   Permits     one-off approvals for chosen dates (event, street vendor, advertising, other), for a company or a player.
//               A street vendor, pop-up store or market day permit lets the company's Founder and Co-Founders set up a Cash Register in a public area.
//   Warehouse   a company's goods (real items). Items go in and out only in game (POST /api/plugin/goods, plugin secret):
//               the plugin takes the items first and gives them back if the website says no.
//   Factories   turn raw materials from the warehouse into goods (public/js/industry-math.js RECIPES). Orders queue up in a
//               factory and finish on their own; employees whose job title says Factory Worker (or Operator, Production)
//               make it faster. Finished goods land in the warehouse when anyone next looks.
//   Wholesale   a company lists goods from its warehouse at a unit price; other companies (shops) buy them: the money moves
//               bank account to bank account and the goods move warehouse to warehouse.
//   Branches    places a company runs itself, each with an optional manager from the team.
//   Franchises  a brand with a Franchising license opens franchising (royalty %, a one-time fee, a pitch). The Founder of
//               another company applies; when the brand accepts, the fee moves account to account and from then on the
//               brand gets its royalty share of everything the franchise earns (bank.js companyIncome calls takeRoyalty).
//   Openings    every open job on the server, for the "Companies hiring" list and "Find a job" in game.
import { notSole, salesOpen, salesOpenById } from "../lib/entity.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { isOwner } from "../lib/names.js";
import { notify } from "./notify.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, roleOf, canSee, debit, pay, dollars } from "./stocks.js";
import { companyAccount, companyBank, credit, take, transfer } from "./bank.js";
import { govIncome } from "./government.js";
import { tell, permsOf } from "./bizteam.js";
import {
  LICENSES, LICENSE_KINDS, LICENSE_DAYS, RENEW_GRACE_DAYS, RENEW_DAYS, PERMITS, PERMIT_KINDS, REGISTER_PERMITS, PERMIT_MAX_DAYS, PERMIT_AHEAD_DAYS,
  FACTORY_PRICE, MAX_FACTORIES, MAX_QUEUE, MAX_BATCHES, WORKER_TITLES, MAX_WORKERS, MAX_ITEM_STOCK, MAX_ITEM_KINDS, ITEM_RE,
  RECIPES, RECIPE, orderSecs, prettyItem, MAX_LISTINGS, MIN_UNIT, MAX_UNIT, MAX_BRANCHES, MAX_FRANCHISES, MAX_ROYALTY_BP,
  MAX_FRANCHISE_FEE, workersBoost,
} from "../../public/js/industry-math.js";

const DAY = 864e5;
const int = (v) => Math.floor(Number(v) || 0);
const isStaff = (user) => can(user, "manage_economy");
const opt = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");

// ---------- who is who ----------
async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `ind:${write}:${who.user.id}`);
  return { sql, who };
}
// The company and this player's part in it. `need`: "lead" (Founder or Co-Founder), "founder", or "team" (also employees).
// `perm`: a job role permission (public/js/biz-roles.js) that is enough instead of being a lead.
async function company(sql, who, id, need = "lead", perm = "") {
  const c = await loadActive(sql, int(id));
  const role = await roleOf(sql, c, who.xuid);
  const lead = role === "founder" || role === "cofounder";
  if (need === "founder" && role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  if (need === "lead" && !lead && !(perm && (await permsOf(sql, c, who.xuid)).perms.has(perm))) throw new HttpError(403, perm ? "Only the Founder, Co-Founders and the right job roles can do that." : "Only the Founder and Co-Founders can do that.");
  if (need === "team" && !(lead || role === "employee")) throw new HttpError(403, "Only this company's team can do that.");
  return { c, id: Number(c.id), role, lead };
}
async function leadsOf(sql, c) {
  const rows = await sql`SELECT xuid FROM company_members WHERE company_id = ${Number(c.id)} AND role = 'cofounder'`;
  return [c.owner_xuid, ...rows.map((r) => r.xuid)];
}
async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${String(detail).slice(0, 200)}::text)`.catch(() => {});
}

// ---------- settings (economy_config 'industry') ----------
export const DEFAULTS = { licensesRequired: true };
export async function settings(sql) {
  const [r] = await sql`SELECT value FROM economy_config WHERE key = 'industry'`;
  return { ...DEFAULTS, ...(r?.value && typeof r.value === "object" ? r.value : {}) };
}

// ---------- money: fees go through the company's bank account and end up with the government ----------
async function payFee(sql, c, cents, memo) {
  if (!(cents > 0)) return;
  const acct = await companyAccount(sql, Number(c.id), c.name);
  if ((await take(sql, acct.id, cents, "fee", memo)) === null) {
    throw new HttpError(409, `${c.name}'s bank account needs ${dollars(cents)} for this. Put money in it in #Bank > Business (or /bank in game).`);
  }
}
async function refundFee(sql, companyId, cents, memo) {
  if (!(cents > 0)) return;
  const [c] = await sql`SELECT id, name FROM companies WHERE id = ${companyId}::bigint`;
  if (!c) return;
  await credit(sql, (await companyAccount(sql, Number(c.id), c.name)).id, cents, "refund", memo);
}
async function toGovernment(sql, cents, memo) {
  if (!(cents > 0)) return;
  await govIncome(sql, "licensing", cents, "fee", memo).catch((e) => console.error("fee to government failed", e));
}

// ---------- licenses ----------
// Tells the server owner's accounts that something waits for them.
export async function tellOwner(env, sql, title, body, tag, url = "/staff#economy") {
  try {
    const users = await sql`SELECT id, username, platform FROM users WHERE NOT banned AND username_lower = ANY(${String(env.OWNER_USERNAMES || "").split(",").map((x) => x.trim().replace(/^\./, "").toLowerCase()).filter(Boolean)}::text[])`;
    const ids = users.filter((u) => isOwner(env, u.username, u.platform === "bedrock")).map((u) => Number(u.id));
    if (ids.length) await notify(env, ids, "permits", { title, body, url, tag });
  } catch (e) { console.error("owner notification failed", e); }
}
async function expireLicenses(sql) {
  await sql`UPDATE biz_licenses SET status = 'expired' WHERE status = 'active' AND renew_at IS NULL AND expires_at < now() - make_interval(days => ${RENEW_GRACE_DAYS}::int)`;
}
// { companyId: Set(kinds) } of licenses in force. Institutions (banks, card networks, the government) hold every license.
export async function licensesOf(sql, ids = null) {
  const rows = ids
    ? await sql`SELECT company_id, kind FROM biz_licenses WHERE status = 'active' AND expires_at > now() AND company_id = ANY(${ids.map(Number)}::bigint[])`
    : await sql`SELECT company_id, kind FROM biz_licenses WHERE status = 'active' AND expires_at > now()`;
  const out = new Map();
  for (const r of rows) {
    const k = Number(r.company_id);
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(r.kind);
  }
  const inst = ids
    ? await sql`SELECT id FROM companies WHERE institution IS NOT NULL AND id = ANY(${ids.map(Number)}::bigint[])`
    : await sql`SELECT id FROM companies WHERE institution IS NOT NULL AND status = 'active'`;
  for (const r of inst) out.set(Number(r.id), new Set(LICENSE_KINDS));
  return out;
}
export async function hasLicense(sql, companyId, kind) {
  if (!(await settings(sql)).licensesRequired) return true;
  return Boolean((await licensesOf(sql, [companyId])).get(Number(companyId))?.has(kind));
}
async function needLicense(sql, c, kind) {
  if (!(await hasLicense(sql, c.id, kind))) throw new HttpError(403, `${c.name} needs a ${LICENSES[kind].name} license first. Apply in the Licenses tab (or /business > Licenses in game).`);
}

const shapeLicense = (l) => ({
  id: Number(l.id), kind: l.kind, name: LICENSES[l.kind]?.name || l.kind, status: l.status === "active" && l.expires_at && new Date(l.expires_at) < new Date() ? "lapsed" : l.status,
  renewing: Boolean(l.renew_at) && l.status === "active", renewAt: l.renew_at, note: l.note, staffNote: l.staff_note, fee: Number(l.renew_at ? l.renew_fee_cents : l.fee_cents), appliedBy: l.applied_by, decidedBy: l.decided_by, decidedAt: l.decided_at, expiresAt: l.expires_at, at: l.created_at,
  company: l.company_name ? { id: Number(l.company_id), name: l.company_name, ticker: l.ticker } : undefined,
});
const shapePermit = (p) => ({
  id: Number(p.id), kind: p.kind, kindName: PERMITS[p.kind]?.name || p.kind, title: p.title, details: p.details, place: p.place,
  where: p.x != null ? { dim: p.dim || "overworld", x: p.x, y: p.y, z: p.z } : null, startsOn: day(p.starts_on), endsOn: day(p.ends_on),
  status: p.status === "approved" && day(p.ends_on) < today() ? "ended" : p.status, fee: Number(p.fee_cents), staffNote: p.staff_note, by: p.name, at: p.created_at,
  company: p.company_id ? { id: Number(p.company_id), name: p.company_name || "", ticker: p.ticker || "" } : null,
});
const today = () => new Date().toISOString().slice(0, 10);
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || "").slice(0, 10));
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

// POST /api/industry/:id/licenses { kind, note }   (Founder or Co-Founder): apply; the fee is held until staff decide
export async function licenseApply(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "license");
  const { c, id } = await company(sql, who, params.id);
  if (c.institution) throw new HttpError(400, "Banks, card networks and the government already hold every license.");
  const body = await readJson(request);
  const kind = String(body.kind || "");
  if (!LICENSES[kind]) throw new HttpError(400, "Pick a license.");
  const note = await opt(sql, body.note, 300, "Note");
  await expireLicenses(sql);
  const [cur] = await sql`SELECT status FROM biz_licenses WHERE company_id = ${id} AND kind = ${kind} AND status IN ('pending', 'active')`;
  if (cur) throw new HttpError(409, cur.status === "pending" ? "That application is already waiting for the government." : "You already have that license. Renew it when it runs out.");
  const fee = LICENSES[kind].fee;
  await payFee(sql, c, fee, `${LICENSES[kind].name} license application`);
  try {
    await sql`INSERT INTO biz_licenses (company_id, kind, note, fee_cents, applied_by) VALUES (${id}::bigint, ${kind}::text, ${note}::text, ${fee}::bigint, ${who.name}::text)`;
  } catch (e) {
    await refundFee(sql, id, fee, `${LICENSES[kind].name} license application refunded`);
    if (/duplicate key/.test(String(e.message))) throw new HttpError(409, "That application is already waiting for the government.");
    throw e;
  }
  await logCo(sql, id, who.name, "license applied", LICENSES[kind].name);
  await tellOwner(env, sql, `${c.name} applied for a ${LICENSES[kind].name} license`, `${dollars(fee)} is held until you approve or deny it.`, `license-ask-${id}-${kind}`);
  return json({ ok: true, message: `Applied for a ${LICENSES[kind].name} license. ${dollars(fee)} is held until the owner approves it (you get it back if the answer is no).` });
}

// POST /api/industry/:id/licenses/renew { kind }   (Founder or Co-Founder): ask for 30 more days; the fee is held until the owner approves
export async function licenseRenew(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "license");
  const { c, id } = await company(sql, who, params.id);
  const kind = String((await readJson(request)).kind || "");
  if (!LICENSES[kind]) throw new HttpError(400, "Pick a license.");
  await expireLicenses(sql);
  const [l] = await sql`SELECT * FROM biz_licenses WHERE company_id = ${id} AND kind = ${kind} AND status = 'active'`;
  if (!l) throw new HttpError(404, `${c.name} has no ${LICENSES[kind].name} license to renew. Apply for a new one.`);
  if (new Date(l.expires_at).getTime() - Date.now() > RENEW_DAYS * DAY) throw new HttpError(400, `You can renew in the last ${RENEW_DAYS} days before it runs out.`);
  if (l.renew_at) throw new HttpError(409, "That renewal is already waiting for approval.");
  const fee = LICENSES[kind].fee;
  await payFee(sql, c, fee, `${LICENSES[kind].name} license renewal`);
  const done = await sql`UPDATE biz_licenses SET renew_at = now(), renew_fee_cents = ${fee}::bigint WHERE id = ${Number(l.id)} AND status = 'active' AND renew_at IS NULL RETURNING id`;
  if (!done.length) { await refundFee(sql, id, fee, "License renewal refunded"); throw new HttpError(409, "That license changed. Try again."); }
  await logCo(sql, id, who.name, "license renewal asked", LICENSES[kind].name);
  await tellOwner(env, sql, `${c.name} wants to renew its ${LICENSES[kind].name} license`, `${dollars(fee)} is held until you approve or deny it.`, `license-renew-${l.id}`);
  return json({ ok: true, message: `Asked to renew. ${dollars(fee)} is held until the owner approves it.` });
}

// POST /api/industry/:id/licenses/withdraw { id }   (Founder or Co-Founder): a pending application, fee back
export async function licenseWithdraw(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "license");
  const { id } = await company(sql, who, params.id);
  const lid = int((await readJson(request)).id);
  const [w] = await sql`WITH x AS (SELECT id, renew_fee_cents FROM biz_licenses WHERE id = ${lid}::bigint AND company_id = ${id} AND status = 'active' AND renew_at IS NOT NULL FOR UPDATE)
    UPDATE biz_licenses l SET renew_at = NULL, renew_fee_cents = NULL FROM x WHERE l.id = x.id RETURNING x.renew_fee_cents AS fee`;
  if (w) { await refundFee(sql, id, Number(w.fee), "License renewal withdrawn"); return json({ ok: true, message: "Renewal withdrawn. The fee is back in the company's account." }); }
  const [l] = await sql`UPDATE biz_licenses SET status = 'denied', staff_note = 'Withdrawn by the company', decided_at = now() WHERE id = ${lid}::bigint AND company_id = ${id} AND status = 'pending' RETURNING *`;
  if (!l) throw new HttpError(404, "That application was already decided.");
  await refundFee(sql, id, Number(l.fee_cents), `${LICENSES[l.kind]?.name || "License"} application withdrawn`);
  return json({ ok: true, message: "Application withdrawn. The fee is back in the company's account." });
}

// ---------- permits ----------
// POST /api/industry/permits { company?, kind, title, details, place, startsOn, endsOn, where? }
// With a company (Founder or Co-Founder) the fee comes from its bank account; without one, from your own balance in game.
export async function permitApply(request, env) {
  const { sql, who } = await start(request, env, "permit");
  const body = await readJson(request);
  const kind = String(body.kind || "");
  if (!PERMITS[kind]) throw new HttpError(400, "Pick a kind of permit.");
  const title = await clean(sql, body.title, 60, "What it's for");
  if (title.length < 3) throw new HttpError(400, "Say what the permit is for.");
  const details = await opt(sql, body.details, 500, "Details");
  const place = await opt(sql, body.place, 80, "Where");
  const startsOn = String(body.startsOn || today()).slice(0, 10), endsOn = String(body.endsOn || startsOn).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || Number.isNaN(Date.parse(startsOn)) || Number.isNaN(Date.parse(endsOn))) throw new HttpError(400, "Pick the dates.");
  if (startsOn < today()) throw new HttpError(400, "A permit can't start in the past.");
  if (startsOn > addDays(today(), PERMIT_AHEAD_DAYS)) throw new HttpError(400, `A permit can start up to ${PERMIT_AHEAD_DAYS} days from now.`);
  if (endsOn < startsOn) throw new HttpError(400, "The end date is before the start date.");
  if (endsOn > addDays(startsOn, PERMIT_MAX_DAYS - 1)) throw new HttpError(400, `A permit lasts at most ${PERMIT_MAX_DAYS} days.`);
  const w = body.where && typeof body.where === "object" ? body.where : null;
  const where = w && [w.x, w.y, w.z].every((n) => Number.isFinite(Number(n)) && Math.abs(Number(n)) < 3e7) ? { dim: String(w.dim || "overworld").slice(0, 20), x: int(w.x), y: int(w.y), z: int(w.z) } : null;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_permits WHERE xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= 5) throw new HttpError(429, "You have 5 permits waiting for the government. Wait for answers first.");
  const fee = PERMITS[kind].fee;
  let c = null;
  if (body.company) {
    ({ c } = await company(sql, who, body.company));
    await payFee(sql, c, fee, `${PERMITS[kind].name} permit application`);
  } else {
    await debit(env, who.xuid, fee, `${PERMITS[kind].name} permit application`);
  }
  try {
    await sql`INSERT INTO biz_permits (company_id, xuid, name, kind, title, details, place, dim, x, y, z, starts_on, ends_on, fee_cents)
              VALUES (${c ? Number(c.id) : null}::bigint, ${who.xuid}::text, ${who.name}::text, ${kind}::text, ${title}::text, ${details}::text, ${place}::text,
                      ${where?.dim ?? null}::text, ${where?.x ?? null}::int, ${where?.y ?? null}::int, ${where?.z ?? null}::int, ${startsOn}::date, ${endsOn}::date, ${fee}::bigint)`;
  } catch (e) {
    if (c) await refundFee(sql, Number(c.id), fee, "Permit application refunded");
    else await pay(env, sql, who.xuid, who.name, fee, "Permit application refunded");
    throw e;
  }
  if (c) await logCo(sql, Number(c.id), who.name, "permit applied", `${PERMITS[kind].name}: ${title}`);
  return json({ ok: true, message: `Applied for a ${PERMITS[kind].name} permit. ${dollars(fee)} is held until the government decides (you get it back if they say no).` });
}

// POST /api/industry/permits/:pid/withdraw   (whoever applied, while it's pending)
export async function permitWithdraw(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "permit");
  const [p] = await sql`UPDATE biz_permits SET status = 'cancelled', decided_at = now() WHERE id = ${int(params.pid)}::bigint AND xuid = ${who.xuid} AND status = 'pending' RETURNING *`;
  if (!p) throw new HttpError(404, "That permit was already decided.");
  await givePermitFeeBack(env, sql, p, "Permit application withdrawn");
  return json({ ok: true, message: "Withdrawn. The fee is back." });
}
async function givePermitFeeBack(env, sql, p, memo) {
  if (p.company_id) await refundFee(sql, Number(p.company_id), Number(p.fee_cents), memo);
  else await pay(env, sql, p.xuid, p.name, Number(p.fee_cents), memo);
}

// GET /api/industry/me: my permits (all of them, newest first) and the lists the forms need
export async function mine(request, env) {
  const { sql, who } = await start(request, env);
  const permits = await sql`SELECT p.*, c.name AS company_name, c.ticker FROM biz_permits p LEFT JOIN companies c ON c.id = p.company_id WHERE p.xuid = ${who.xuid} ORDER BY p.id DESC LIMIT 30`;
  return json({ ok: true, permits: permits.map(shapePermit), kinds: { licenses: LICENSES, permits: PERMITS }, maxDays: PERMIT_MAX_DAYS, aheadDays: PERMIT_AHEAD_DAYS });
}

// ---------- warehouse ----------
async function stockAdd(sql, companyId, item, n) {
  const [r] = await sql`INSERT INTO biz_stock (company_id, item, count) VALUES (${companyId}::bigint, ${item}::text, ${n}::int)
                        ON CONFLICT (company_id, item) DO UPDATE SET count = biz_stock.count + EXCLUDED.count RETURNING count`;
  return Number(r.count);
}
async function stockTake(sql, companyId, item, n) {
  const r = await sql`UPDATE biz_stock SET count = count - ${n}::int WHERE company_id = ${companyId}::bigint AND item = ${item}::text AND count >= ${n}::int RETURNING count`;
  return r.length > 0;
}
async function stockOf(sql, companyId) {
  return (await sql`SELECT item, count FROM biz_stock WHERE company_id = ${companyId}::bigint AND count > 0 ORDER BY item`).map((r) => ({ item: r.item, name: prettyItem(r.item), count: Number(r.count) }));
}
async function goodsLog(sql, companyId, kind, item, n, actor, memo, ref = null) {
  await sql`INSERT INTO biz_goods_log (company_id, ref, kind, item, count, actor, memo) VALUES (${companyId}::bigint, ${ref}::text, ${kind}::text, ${item}::text, ${n}::int, ${actor}::text, ${String(memo).slice(0, 120)}::text)`;
  await sql`DELETE FROM biz_goods_log WHERE company_id = ${companyId}::bigint AND id < (SELECT id FROM biz_goods_log WHERE company_id = ${companyId}::bigint ORDER BY id DESC OFFSET 300 LIMIT 1)`.catch(() => {});
}
// takes every input of `batches` of a recipe, or none of them
async function takeInputs(sql, companyId, recipe, batches) {
  const took = [];
  for (const [item, n] of recipe.in) {
    if (!(await stockTake(sql, companyId, item, n * batches))) {
      for (const [i2, n2] of took) await stockAdd(sql, companyId, i2, n2);
      throw new HttpError(409, `Not enough ${prettyItem(item)} in the warehouse: ${recipe.name} needs ${(n * batches).toLocaleString()}. Bring it in game: /business > your company > Goods > Put items in.`);
    }
    took.push([item, n * batches]);
  }
}

// ---------- factories ----------
// Moves every finished order's goods into the warehouse. One statement claims the finished orders, so two readers can't both count them.
export async function settle(sql, companyId, env = null) {
  const done = await sql`UPDATE biz_factory_orders SET status = 'done' WHERE company_id = ${companyId}::bigint AND status = 'queued' AND ends_at <= now() RETURNING id, factory_id, recipe, batches, repeat, by_name`;
  for (const o of done) {
    const r = RECIPE[o.recipe];
    if (!r) continue;
    const n = r.out[1] * Number(o.batches);
    await stockAdd(sql, companyId, r.out[0], n);
    await sql`UPDATE biz_factories SET made = made + ${n}::int WHERE id = ${Number(o.factory_id)}`;
    await goodsLog(sql, companyId, "made", r.out[0], n, "Factory", `${o.batches} × ${r.name}`);
    if (r.back) await stockAdd(sql, companyId, r.back[0], r.back[1] * Number(o.batches));
    if (o.repeat) await again(sql, env, companyId, o, r);
  }
  return done.length;
}
// "Keep making this": a finished order that repeats queues the same order again, if the factory still stands, the warehouse has
// the materials and room, and the license is still in force. Otherwise it stops and tells the Founder and Co-Founders why.
async function again(sql, env, companyId, o, r) {
  const batches = Number(o.batches);
  const stop = async (why) => {
    try {
      const c = await loadActive(sql, companyId);
      if (env) await tell(env, sql, await leadsOf(sql, c), `${c.name}: a factory stopped`, `${r.name} stopped repeating: ${why}`, `factory-stop-${o.factory_id}`, `/biz/#/m/${companyId}/goods`);
    } catch (e) { console.error("factory stop notice failed", e?.message || e); }
  };
  const [f] = await sql`SELECT id FROM biz_factories WHERE id = ${Number(o.factory_id)}`;
  if (!f) return;
  const c = await loadActive(sql, companyId).catch(() => null);
  if (!c) return;
  try { await needLicense(sql, c, "factory"); } catch { return stop("the Factory license isn't active."); }
  const queue = await sql`SELECT ends_at FROM biz_factory_orders WHERE factory_id = ${Number(o.factory_id)} AND status = 'queued' ORDER BY ends_at DESC`;
  if (queue.length >= MAX_QUEUE) return;
  const [{ have }] = await sql`SELECT COALESCE((SELECT count FROM biz_stock WHERE company_id = ${companyId} AND item = ${r.out[0]}), 0)::int AS have`;
  if (have + r.out[1] * batches > MAX_ITEM_STOCK) return stop(`the warehouse is full of ${prettyItem(r.out[0])}. Sell some, then start it again.`);
  try { await takeInputs(sql, companyId, r, batches); }
  catch (e) { return stop(`not enough materials. ${String(e.message || "").split(". Bring")[0]}.`); }
  const secs = orderSecs(r, batches, await workersOf(sql, companyId));
  const startsAt = Math.max(Date.now(), queue.length ? new Date(queue[0].ends_at).getTime() : 0);
  await sql`INSERT INTO biz_factory_orders (factory_id, company_id, recipe, batches, secs, starts_at, ends_at, by_name, repeat)
            VALUES (${Number(o.factory_id)}::bigint, ${companyId}::bigint, ${r.id}::text, ${batches}::int, ${secs}::int, ${new Date(startsAt).toISOString()}::timestamptz,
                    ${new Date(startsAt + secs * 1000).toISOString()}::timestamptz, ${o.by_name || "Repeat"}::text, true)`;
  for (const [item, n] of r.in) await goodsLog(sql, companyId, "used", item, n * batches, "Repeat", `${batches} × ${r.name}`);
}
async function workersOf(sql, companyId) {
  const rows = await sql`SELECT title FROM company_employees WHERE company_id = ${companyId}::bigint`;
  return Math.min(MAX_WORKERS, rows.filter((r) => WORKER_TITLES.test(r.title || "")).length);
}
// Lines the queued orders of one factory up one after another, from now (after a cancel).
async function retime(sql, factoryId) {
  const rows = await sql`SELECT id, secs, starts_at, ends_at FROM biz_factory_orders WHERE factory_id = ${factoryId}::bigint AND status = 'queued' ORDER BY starts_at, id`;
  let t = Date.now();
  for (const o of rows) {
    const started = new Date(o.starts_at).getTime() <= Date.now();
    const s = started ? new Date(o.starts_at).getTime() : t;
    const e = started ? new Date(o.ends_at).getTime() : s + Number(o.secs) * 1000;
    if (!started) await sql`UPDATE biz_factory_orders SET starts_at = ${new Date(s).toISOString()}::timestamptz, ends_at = ${new Date(e).toISOString()}::timestamptz WHERE id = ${Number(o.id)}`;
    t = Math.max(t, e);
  }
}

// POST /api/industry/:id/factories { name }   (Founder or Co-Founder; Factory license): $10,000 from the company's account
export async function factoryBuild(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "factory");
  const { c, id } = await company(sql, who, params.id);
  notSole(c, "run a factory");
  await needLicense(sql, c, "factory");
  const name = (await opt(sql, (await readJson(request)).name, 32, "Factory name")) || `${c.name} Factory`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_factories WHERE company_id = ${id}`;
  if (n >= MAX_FACTORIES) throw new HttpError(400, `A company can have ${MAX_FACTORIES} factories.`);
  await payFee(sql, c, FACTORY_PRICE, `Built a factory: ${name}`);
  await sql`INSERT INTO biz_factories (company_id, name) VALUES (${id}::bigint, ${name}::text)`;
  await toGovernment(sql, FACTORY_PRICE, `Factory built by ${c.name}`);
  await logCo(sql, id, who.name, "factory built", name);
  return json({ ok: true, message: `${name} is built. Put raw materials in the warehouse (in game) and start an order.` });
}

// POST /api/industry/:id/factories/:fid/close   (Founder): only when nothing is being made; no refund
export async function factoryClose(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "factory");
  const { id } = await company(sql, who, params.id, "founder");
  await settle(sql, id, env);
  const [busy] = await sql`SELECT 1 AS x FROM biz_factory_orders WHERE factory_id = ${int(params.fid)}::bigint AND status = 'queued' LIMIT 1`;
  if (busy) throw new HttpError(409, "Finish or cancel its orders first.");
  const done = await sql`DELETE FROM biz_factories WHERE id = ${int(params.fid)}::bigint AND company_id = ${id} RETURNING name`;
  if (!done.length) throw new HttpError(404, "That factory isn't yours.");
  await logCo(sql, id, who.name, "factory closed", done[0].name);
  return json({ ok: true, message: `${done[0].name} is closed.` });
}

// POST /api/industry/:id/factories/:fid/orders { recipe, batches }   (Founder, Co-Founders and factory workers)
export async function orderStart(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "order");
  const { c, id, lead } = await company(sql, who, params.id, "team");
  if (!lead) {
    const [e] = await sql`SELECT title FROM company_employees WHERE company_id = ${id} AND xuid = ${who.xuid}`;
    if (!WORKER_TITLES.test(e?.title || "") && !(await permsOf(sql, c, who.xuid)).perms.has("goods")) throw new HttpError(403, "Only the Founder, Co-Founders and factory workers can start orders.");
  }
  await needLicense(sql, c, "factory");
  const body = await readJson(request);
  const recipe = RECIPE[String(body.recipe || "")];
  if (!recipe) throw new HttpError(400, "Pick what to make.");
  const batches = int(body.batches);
  if (!(batches >= 1 && batches <= MAX_BATCHES)) throw new HttpError(400, `Make 1 to ${MAX_BATCHES} batches at a time.`);
  const [f] = await sql`SELECT * FROM biz_factories WHERE id = ${int(params.fid)}::bigint AND company_id = ${id}`;
  if (!f) throw new HttpError(404, "That factory isn't yours.");
  await settle(sql, id, env);
  const queue = await sql`SELECT ends_at FROM biz_factory_orders WHERE factory_id = ${Number(f.id)} AND status = 'queued' ORDER BY ends_at DESC`;
  if (queue.length >= MAX_QUEUE) throw new HttpError(400, `${f.name} already has ${MAX_QUEUE} orders. Wait for one to finish.`);
  const out = recipe.out[1] * batches;
  const [{ have }] = await sql`SELECT COALESCE((SELECT count FROM biz_stock WHERE company_id = ${id} AND item = ${recipe.out[0]}), 0)::int AS have`;
  if (have + out > MAX_ITEM_STOCK) throw new HttpError(400, `The warehouse holds up to ${MAX_ITEM_STOCK.toLocaleString()} ${prettyItem(recipe.out[0])}. Take some out or sell them first.`);
  await takeInputs(sql, id, recipe, batches);
  const workers = await workersOf(sql, id);
  const secs = orderSecs(recipe, batches, workers);
  const startsAt = Math.max(Date.now(), queue.length ? new Date(queue[0].ends_at).getTime() : 0);
  const repeat = Boolean(body.repeat);
  await sql`INSERT INTO biz_factory_orders (factory_id, company_id, recipe, batches, secs, starts_at, ends_at, by_name, repeat)
            VALUES (${Number(f.id)}::bigint, ${id}::bigint, ${recipe.id}::text, ${batches}::int, ${secs}::int, ${new Date(startsAt).toISOString()}::timestamptz, ${new Date(startsAt + secs * 1000).toISOString()}::timestamptz, ${who.name}::text, ${repeat}::boolean)`;
  for (const [item, n] of recipe.in) await goodsLog(sql, id, "used", item, n * batches, who.name, `${batches} × ${recipe.name}`);
  const mins = Math.ceil(secs / 60);
  return json({ ok: true, message: `${f.name} is making ${out.toLocaleString()} ${prettyItem(recipe.out[0])}. Ready in about ${mins} minute${mins === 1 ? "" : "s"}${queue.length ? " after the orders before it" : ""}.${repeat ? " It starts again by itself each time it finishes, while there are materials." : ""}` });
}

// POST /api/industry/:id/orders/:oid/repeat { on }   (Founder, Co-Founders, Goods role): keep making it after it finishes, or stop after this one
export async function orderRepeat(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "order");
  const { id } = await company(sql, who, params.id, "lead", "goods");
  const on = Boolean((await readJson(request)).on);
  const [o] = await sql`UPDATE biz_factory_orders SET repeat = ${on}::boolean WHERE id = ${int(params.oid)}::bigint AND company_id = ${id} AND status = 'queued' RETURNING recipe`;
  if (!o) throw new HttpError(404, "That order is already finished.");
  return json({ ok: true, message: on ? `${RECIPE[o.recipe]?.name || "It"} will start again each time it finishes.` : "It stops after this order." });
}

// POST /api/industry/:id/orders/:oid/cancel   (Founder or Co-Founder): the raw materials go back to the warehouse
export async function orderCancel(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "order");
  const { id } = await company(sql, who, params.id, "lead", "goods");
  await settle(sql, id, env);
  const [o] = await sql`UPDATE biz_factory_orders SET status = 'cancelled' WHERE id = ${int(params.oid)}::bigint AND company_id = ${id} AND status = 'queued' RETURNING *`;
  if (!o) throw new HttpError(404, "That order is already finished.");
  const r = RECIPE[o.recipe];
  if (r) for (const [item, n] of r.in) { await stockAdd(sql, id, item, n * Number(o.batches)); await goodsLog(sql, id, "returned", item, n * Number(o.batches), who.name, `Cancelled ${o.batches} × ${r.name}`); }
  await retime(sql, Number(o.factory_id));
  return json({ ok: true, message: "Order cancelled. The raw materials are back in the warehouse." });
}

// ---------- wholesale ----------
// POST /api/industry/:id/wholesale { item, count, unit, minBuy }   (Founder or Co-Founder): moves goods from the warehouse into a listing
export async function listingAdd(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { c, id } = await company(sql, who, params.id, "lead", "goods");
  notSole(c, "sell wholesale"); salesOpen(c);
  if (!(await companyBank(sql, id)).banked) throw new HttpError(409, `${c.name} needs a bank account to sell. Open one in #Bank > Business.`);
  const body = await readJson(request);
  const item = String(body.item || "");
  if (!ITEM_RE.test(item)) throw new HttpError(400, "Pick an item from the warehouse.");
  const count = int(body.count), unit = Math.round(Number(body.unit)), minBuy = Math.max(1, int(body.minBuy) || 1);
  if (!(count >= 1 && count <= MAX_ITEM_STOCK)) throw new HttpError(400, "Choose how many to sell.");
  if (!(unit >= MIN_UNIT && unit <= MAX_UNIT)) throw new HttpError(400, `The price of one is between $0.01 and ${dollars(MAX_UNIT)}.`);
  if (minBuy > count) throw new HttpError(400, "The smallest order can't be more than you're selling.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_wholesale WHERE company_id = ${id} AND open`;
  if (n >= MAX_LISTINGS) throw new HttpError(400, `A company can have ${MAX_LISTINGS} wholesale listings open.`);
  if (!(await stockTake(sql, id, item, count))) throw new HttpError(409, `The warehouse doesn't have ${count.toLocaleString()} ${prettyItem(item)}.`);
  await sql`INSERT INTO biz_wholesale (company_id, item, unit_cents, left_count, min_buy) VALUES (${id}::bigint, ${item}::text, ${unit}::bigint, ${count}::int, ${minBuy}::int)`;
  await goodsLog(sql, id, "listed", item, count, who.name, `Wholesale at ${dollars(unit)} each`);
  return json({ ok: true, message: `Listed ${count.toLocaleString()} ${prettyItem(item)} at ${dollars(unit)} each. Shops can buy them now.` });
}

// POST /api/industry/:id/wholesale/:lid/close   (Founder or Co-Founder): what's left goes back to the warehouse
export async function listingClose(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { id } = await company(sql, who, params.id, "lead", "goods");
  const [l] = await sql`WITH old AS (SELECT id, left_count FROM biz_wholesale WHERE id = ${int(params.lid)}::bigint AND company_id = ${id} AND open FOR UPDATE)
                        UPDATE biz_wholesale w SET open = false, left_count = 0 FROM old WHERE w.id = old.id AND w.open RETURNING w.item, old.left_count AS was`;
  if (!l) throw new HttpError(404, "That listing is already closed.");
  if (Number(l.was) > 0) { await stockAdd(sql, id, l.item, Number(l.was)); await goodsLog(sql, id, "returned", l.item, Number(l.was), who.name, "Wholesale listing closed"); }
  return json({ ok: true, message: "Listing closed. The rest is back in the warehouse." });
}

// GET /api/industry/wholesale?q=: every open listing (public companies), cheapest first per item
export async function market(request, env, ctx, url) {
  const sql = getDb(env);
  await me(request, env, sql);
  const q = String(url.searchParams.get("q") || "").trim().toLowerCase().replace(/[^a-z0-9 _]/g, "").slice(0, 40).replace(/ /g, "_");
  const rows = await sql`SELECT w.*, c.name, c.ticker, c.emoji FROM biz_wholesale w JOIN companies c ON c.id = w.company_id
                          WHERE w.open AND w.left_count > 0 AND c.status = 'active' AND c.frozen_at IS NULL AND c.visibility = 'public'
                            AND (${q} = '' OR w.item LIKE ${`%${q}%`}) ORDER BY w.item, w.unit_cents, w.id LIMIT 100`;
  return json({ ok: true, listings: rows.map(shapeListing) });
}
const shapeListing = (w) => ({ id: Number(w.id), item: w.item, itemName: prettyItem(w.item), unit: Number(w.unit_cents), left: Number(w.left_count), minBuy: Number(w.min_buy), sold: Number(w.sold),
  seller: w.name ? { id: Number(w.company_id), name: w.name, ticker: w.ticker, emoji: w.emoji || "" } : undefined, open: w.open, at: w.created_at });

// POST /api/industry/:id/wholesale/buy { listing, count }   (Founder or Co-Founder of the BUYING company :id)
export async function buy(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { c, id } = await company(sql, who, params.id);
  const body = await readJson(request);
  const count = int(body.count);
  const [l] = await sql`SELECT w.*, c.name AS seller_name, c.owner_xuid FROM biz_wholesale w JOIN companies c ON c.id = w.company_id WHERE w.id = ${int(body.listing)}::bigint AND w.open AND c.status = 'active' AND c.frozen_at IS NULL`;
  if (!l) throw new HttpError(404, "That listing is sold out or closed.");
  if (Number(l.company_id) === id) throw new HttpError(400, "That's your own listing.");
  await salesOpenById(sql, l.company_id);
  if (!(count >= Number(l.min_buy) && count <= Number(l.left_count))) throw new HttpError(400, `Buy ${Number(l.min_buy).toLocaleString()} to ${Number(l.left_count).toLocaleString()}.`);
  if (!(await companyBank(sql, Number(l.company_id))).banked) throw new HttpError(409, `${l.seller_name} can't take money right now (no bank account).`);
  const [{ have }] = await sql`SELECT COALESCE((SELECT count FROM biz_stock WHERE company_id = ${id} AND item = ${l.item}), 0)::int AS have`;
  if (have + count > MAX_ITEM_STOCK) throw new HttpError(400, `Your warehouse holds up to ${MAX_ITEM_STOCK.toLocaleString()} ${prettyItem(l.item)}.`);
  const total = count * Number(l.unit_cents);
  if (total > 1_000_000_000) throw new HttpError(400, "That's too much for one order. Buy fewer.");
  const acct = await companyAccount(sql, id, c.name);
  if ((await take(sql, acct.id, total, "wholesale", `${count}× ${prettyItem(l.item)} from ${l.seller_name}`)) === null) throw new HttpError(409, `${c.name}'s bank account needs ${dollars(total)}.`);
  const got = await sql`UPDATE biz_wholesale SET left_count = left_count - ${count}::int, sold = sold + ${count}::int, open = (left_count - ${count}::int) > 0
                         WHERE id = ${Number(l.id)} AND open AND left_count >= ${count}::int RETURNING id`;
  if (!got.length) { await credit(sql, acct.id, total, "refund", "Wholesale order didn't go through"); throw new HttpError(409, "Someone else bought them first. Nothing was taken."); }
  await stockAdd(sql, id, l.item, count);
  const [sale] = await sql`INSERT INTO biz_wholesale_sales (listing_id, seller_id, buyer_id, item, count, total_cents, by_name) VALUES (${Number(l.id)}::bigint, ${Number(l.company_id)}::bigint, ${id}::bigint, ${l.item}::text, ${count}::int, ${total}::bigint, ${who.name}::text) RETURNING id`;
  await goodsLog(sql, id, "bought", l.item, count, who.name, `From ${l.seller_name} for ${dollars(total)}`);
  await goodsLog(sql, Number(l.company_id), "sold", l.item, count, who.name, `To ${c.name} for ${dollars(total)}`);
  const { companyIncome } = await import("./bank.js");
  await companyIncome(env, sql, Number(l.company_id), total, "wholesale", `Wholesale: ${count}× ${prettyItem(l.item)} to ${c.name}`, `wholesale:${sale.id}`);
  const seller = await loadActive(sql, Number(l.company_id)).catch(() => null);
  if (seller) await tell(env, sql, await leadsOf(sql, seller), `${c.name} bought ${count.toLocaleString()} ${prettyItem(l.item)}`, `${dollars(total)} is in ${seller.name}'s bank account.`, `wholesale-${l.id}`, `/biz/#/m/${seller.id}/goods`);
  return json({ ok: true, message: `Bought ${count.toLocaleString()} ${prettyItem(l.item)} for ${dollars(total)}. They're in ${c.name}'s warehouse: take them out in game to stock your shop.` });
}

// ---------- wholesale "wanted": buy orders ----------
// A company posts what it wants to buy (item, price for one, how many). The whole amount is held from its bank account right away,
// so sellers are always paid. Any company with the goods in its warehouse fills part or all of it; the money goes to the seller
// (as company income) and the goods move warehouse to warehouse. Closing gives back what's still held.
const MAX_WANTS = 5;
const shapeWant = (w) => ({ id: Number(w.id), item: w.item, itemName: prettyItem(w.item), unit: Number(w.unit_cents), want: Number(w.want_count), left: Number(w.left_count),
  open: w.open, at: w.created_at, by: w.by_name, buyer: w.name ? { id: Number(w.company_id), name: w.name, ticker: w.ticker, emoji: w.emoji || "" } : undefined });

// POST /api/industry/:id/wanted { item, unit (cents), count }   (Founder, Co-Founders, Goods role)
export async function wantAdd(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { c, id } = await company(sql, who, params.id, "lead", "goods");
  const body = await readJson(request);
  const item = String(body.item || "").trim().toLowerCase();
  if (!ITEM_RE.test(item)) throw new HttpError(400, "Pick an item from the list.");
  const count = int(body.count), unit = Math.round(Number(body.unit));
  if (!(count >= 1 && count <= MAX_ITEM_STOCK)) throw new HttpError(400, `Ask for 1 to ${MAX_ITEM_STOCK.toLocaleString()}.`);
  if (!(unit >= MIN_UNIT && unit <= MAX_UNIT)) throw new HttpError(400, `The price of one is between $0.01 and ${dollars(MAX_UNIT)}.`);
  const total = count * unit;
  if (total > 1_000_000_000) throw new HttpError(400, "That's too much for one order. Ask for fewer.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_wholesale_wants WHERE company_id = ${id} AND open`;
  if (n >= MAX_WANTS) throw new HttpError(400, `A company can have ${MAX_WANTS} buy orders open.`);
  const acct = await companyAccount(sql, id, c.name);
  if ((await take(sql, acct.id, total, "wholesale", `Held for a buy order: ${count}× ${prettyItem(item)}`)) === null) throw new HttpError(409, `${c.name}'s bank account needs ${dollars(total)} to hold for this order.`);
  await sql`INSERT INTO biz_wholesale_wants (company_id, item, unit_cents, want_count, left_count, held_cents, by_name)
            VALUES (${id}::bigint, ${item}::text, ${unit}::bigint, ${count}::int, ${count}::int, ${total}::bigint, ${who.name}::text)`;
  await logCo(sql, id, who.name, "buy order", `${count}× ${prettyItem(item)} at ${dollars(unit)}`);
  return json({ ok: true, message: `Posted: ${c.name} wants ${count.toLocaleString()} ${prettyItem(item)} at ${dollars(unit)} each. ${dollars(total)} is held from the bank account until it's filled or you close it.` });
}

// POST /api/industry/:id/wanted/:wid/close   (the buyer): what's still held goes back to the bank account
export async function wantClose(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { c, id } = await company(sql, who, params.id, "lead", "goods");
  const [w] = await sql`WITH old AS (SELECT id, held_cents FROM biz_wholesale_wants WHERE id = ${int(params.wid)}::bigint AND company_id = ${id} AND open FOR UPDATE)
                        UPDATE biz_wholesale_wants x SET open = false, closed_at = now(), held_cents = 0, left_count = 0 FROM old WHERE x.id = old.id AND x.open RETURNING x.item, old.held_cents AS back`;
  if (!w) throw new HttpError(404, "That buy order is already closed.");
  const back = Number(w.back || 0);
  if (back > 0) { const acct = await companyAccount(sql, id, c.name); await credit(sql, acct.id, back, "wholesale", `Buy order closed: ${prettyItem(w.item)}`, `want-close:${params.wid}`); }
  return json({ ok: true, message: back > 0 ? `Closed. ${dollars(back)} went back to ${c.name}'s bank account.` : "Closed." });
}

// POST /api/industry/:id/wanted/:wid/fill { count }   (the SELLING company :id; Founder, Co-Founders, Goods role)
export async function wantFill(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "wholesale");
  const { c, id } = await company(sql, who, params.id, "lead", "goods");
  notSole(c, "sell wholesale"); salesOpen(c);
  const count = int((await readJson(request)).count);
  const [w] = await sql`SELECT w.*, b.name AS buyer_name FROM biz_wholesale_wants w JOIN companies b ON b.id = w.company_id
                         WHERE w.id = ${int(params.wid)}::bigint AND w.open AND b.status = 'active'`;
  if (!w) throw new HttpError(404, "That buy order is filled or closed.");
  if (Number(w.company_id) === id) throw new HttpError(400, "That's your own buy order.");
  if (!(count >= 1 && count <= Number(w.left_count))) throw new HttpError(400, `Sell 1 to ${Number(w.left_count).toLocaleString()}.`);
  if (!(await companyBank(sql, id)).banked) throw new HttpError(409, `${c.name} needs a bank account to be paid. Open one in #Bank > Business.`);
  const [{ have }] = await sql`SELECT COALESCE((SELECT count FROM biz_stock WHERE company_id = ${Number(w.company_id)} AND item = ${w.item}), 0)::int AS have`;
  if (have + count > MAX_ITEM_STOCK) throw new HttpError(409, `${w.buyer_name}'s warehouse has no room for that many.`);
  const total = count * Number(w.unit_cents);
  if (!(await stockTake(sql, id, w.item, count))) throw new HttpError(409, `Your warehouse doesn't have ${count.toLocaleString()} ${prettyItem(w.item)}.`);
  // claim the share of the order (and its held money) in one statement
  const got = await sql`UPDATE biz_wholesale_wants SET left_count = left_count - ${count}::int, held_cents = held_cents - ${total}::bigint,
                          open = (left_count - ${count}::int) > 0, closed_at = CASE WHEN left_count - ${count}::int > 0 THEN NULL ELSE now() END
                         WHERE id = ${Number(w.id)} AND open AND left_count >= ${count}::int AND held_cents >= ${total}::bigint RETURNING left_count`;
  if (!got.length) { await stockAdd(sql, id, w.item, count); throw new HttpError(409, "Someone else filled it first. Nothing was taken."); }
  await stockAdd(sql, Number(w.company_id), w.item, count);
  const [sale] = await sql`INSERT INTO biz_wholesale_sales (listing_id, seller_id, buyer_id, item, count, total_cents, by_name)
                           VALUES (NULL, ${id}::bigint, ${Number(w.company_id)}::bigint, ${w.item}::text, ${count}::int, ${total}::bigint, ${who.name}::text) RETURNING id`;
  await goodsLog(sql, id, "sold", w.item, count, who.name, `To ${w.buyer_name}'s buy order for ${dollars(total)}`);
  await goodsLog(sql, Number(w.company_id), "bought", w.item, count, who.name, `From ${c.name} (buy order) for ${dollars(total)}`);
  const { companyIncome } = await import("./bank.js");
  await companyIncome(env, sql, id, total, "wholesale", `Wholesale: ${count}× ${prettyItem(w.item)} to ${w.buyer_name}`, `want-sale:${sale.id}`);
  const buyer = await loadActive(sql, Number(w.company_id)).catch(() => null);
  if (buyer) await tell(env, sql, await leadsOf(sql, buyer), `${c.name} sold you ${count.toLocaleString()} ${prettyItem(w.item)}`,
    Number(got[0].left_count) > 0 ? `${Number(got[0].left_count).toLocaleString()} still wanted.` : "Your buy order is complete.", `want-${w.id}`, `/biz/#/m/${Number(w.company_id)}/goods`);
  return json({ ok: true, message: `Sold ${count.toLocaleString()} ${prettyItem(w.item)} to ${w.buyer_name} for ${dollars(total)}. The money is in ${c.name}'s bank account.` });
}

// GET /api/industry/wanted?q=   every open buy order (public companies)
export async function wanted(request, env, ctx, url) {
  const sql = getDb(env);
  await me(request, env, sql);
  const q = String(url.searchParams.get("q") || "").trim().toLowerCase().replace(/[^a-z0-9 _]/g, "").slice(0, 40).replace(/ /g, "_");
  const rows = await sql`SELECT w.*, c.name, c.ticker, c.emoji FROM biz_wholesale_wants w JOIN companies c ON c.id = w.company_id
                          WHERE w.open AND w.left_count > 0 AND c.status = 'active' AND c.frozen_at IS NULL AND c.visibility = 'public'
                            AND (${q} = '' OR w.item LIKE ${`%${q}%`}) ORDER BY w.item, w.unit_cents DESC, w.id LIMIT 100`;
  return json({ ok: true, wants: rows.map(shapeWant) });
}

// Every few minutes: finish factory orders while nobody looks, so "keep making" goes on and goods arrive on time.
export async function cron(env) {
  const sql = getDb(env);
  const due = await sql`SELECT DISTINCT company_id FROM biz_factory_orders WHERE status = 'queued' AND ends_at <= now() LIMIT 50`.catch(() => []);
  for (const r of due) { try { await settle(sql, Number(r.company_id), env); } catch (e) { console.error("factory settle failed", e?.message || e); } }
}

// ---------- the in-game warehouse door (plugin secret) ----------
// POST /api/plugin/goods { uuid, op: "deposit" | "withdraw", company, item, count, ref }
//   deposit: the plugin already took the items; on { ok: false } it gives them back.  withdraw: the plugin gives what we say.
export async function pluginGoods(request, env) {
  const { checkSecret } = await import("./plugin.js");
  await checkSecret(request, env);
  const sql = getDb(env);
  const body = await readJson(request, 8192);
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM players p WHERE p.uuid = ${String(body.uuid || "")}::uuid`.catch(() => []);
  if (!p) return json({ ok: false, error: "Link your account first: open /menu and pick Link Account." });
  const c = await loadActive(sql, int(body.company)).catch(() => null);
  if (!c) return json({ ok: false, error: "That company isn't active." });
  const role = await roleOf(sql, c, p.xuid);
  const lead = role === "founder" || role === "cofounder";
  const item = String(body.item || ""), n = int(body.count), ref = String(body.ref || "").slice(0, 64) || null;
  if (!ITEM_RE.test(item) || !(n >= 1 && n <= 36 * 64)) return json({ ok: false, error: "Those items can't go in the warehouse." });
  const id = Number(c.id);
  if (body.op === "deposit") {
    if (!(lead || role === "employee")) return json({ ok: false, error: "Only the team can put items in this warehouse." });
    if (ref) { const [seen] = await sql`SELECT 1 AS x FROM biz_goods_log WHERE ref = ${ref}`; if (seen) return json({ ok: true, repeat: true }); }
    const rows = await sql`SELECT item, count FROM biz_stock WHERE company_id = ${id} AND count > 0`;
    const cur = rows.find((r) => r.item === item);
    if (!cur && rows.length >= MAX_ITEM_KINDS) return json({ ok: false, error: `A warehouse holds ${MAX_ITEM_KINDS} different items. Sell or take some out first.` });
    if (Number(cur?.count || 0) + n > MAX_ITEM_STOCK) return json({ ok: false, error: `A warehouse holds up to ${MAX_ITEM_STOCK.toLocaleString()} of one item.` });
    try { await goodsLog(sql, id, "in", item, n, p.gamertag, "Put in, in game", ref); }
    catch (e) { if (/duplicate key/.test(String(e.message))) return json({ ok: true, repeat: true }); throw e; }
    const now = await stockAdd(sql, id, item, n);
    return json({ ok: true, count: now, message: `Put ${n.toLocaleString()} ${prettyItem(item)} in ${c.name}'s warehouse (${now.toLocaleString()} there now).` });
  }
  if (body.op === "withdraw") {
    if (!lead) return json({ ok: false, error: "Only the Founder and Co-Founders can take items out." });
    // a server without GalaxyLink 2.165.0 and its add-on can't make these items: keep them safe in the warehouse
    if (item.startsWith("galaxysmp:") && !body.groceries) return json({ ok: false, error: "The server needs its next update before this food can be taken out. It stays safe in the warehouse." });
    if (!(await stockTake(sql, id, item, n))) return json({ ok: false, error: `The warehouse doesn't have ${n.toLocaleString()} ${prettyItem(item)}.` });
    await goodsLog(sql, id, "out", item, n, p.gamertag, "Taken out, in game", ref);
    return json({ ok: true, message: `Took ${n.toLocaleString()} ${prettyItem(item)} out of ${c.name}'s warehouse.` });
  }
  return json({ ok: false, error: "Unknown action." });
}

// ---------- branches ----------
// POST /api/industry/:id/branches { id?, name, place, manager, where? }   (Founder or Co-Founder): add or edit
export async function branchSave(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "branch");
  const { c, id } = await company(sql, who, params.id, "lead", "locations");
  const body = await readJson(request);
  const name = await clean(sql, body.name, 40, "Branch name");
  if (name.length < 2) throw new HttpError(400, "Give the branch a name, like \"Spawn\" or \"Downtown\".");
  const place = await opt(sql, body.place, 80, "Where");
  let mgr = null;
  if (String(body.manager || "").trim()) {
    [mgr] = await sql`SELECT xuid, name FROM company_employees WHERE company_id = ${id} AND lower(name) = lower(${String(body.manager).trim()})`;
    if (!mgr && String(body.manager).trim().toLowerCase() === String(c.owner_name).toLowerCase()) mgr = { xuid: c.owner_xuid, name: c.owner_name };
    if (!mgr) throw new HttpError(400, "The manager has to be on your team (hire them first).");
  }
  const w = body.where && typeof body.where === "object" ? body.where : null;
  const where = w && [w.x, w.y, w.z].every((n) => Number.isFinite(Number(n))) ? { dim: String(w.dim || "overworld").slice(0, 20), x: int(w.x), y: int(w.y), z: int(w.z) } : null;
  if (body.id) {
    const done = await sql`UPDATE biz_branches SET name = ${name}, place = ${place}, manager_xuid = ${mgr?.xuid ?? null}, manager_name = ${mgr?.name ?? ""},
                             dim = COALESCE(${where?.dim ?? null}::text, dim), x = COALESCE(${where?.x ?? null}::int, x), y = COALESCE(${where?.y ?? null}::int, y), z = COALESCE(${where?.z ?? null}::int, z)
                            WHERE id = ${int(body.id)}::bigint AND company_id = ${id} RETURNING id`;
    if (!done.length) throw new HttpError(404, "That branch isn't yours.");
    return json({ ok: true, message: `${name} is saved.` });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_branches WHERE company_id = ${id}`;
  if (n >= MAX_BRANCHES) throw new HttpError(400, `A company can run ${MAX_BRANCHES} branches.`);
  await sql`INSERT INTO biz_branches (company_id, name, place, dim, x, y, z, manager_xuid, manager_name) VALUES (${id}::bigint, ${name}::text, ${place}::text, ${where?.dim ?? null}::text, ${where?.x ?? null}::int, ${where?.y ?? null}::int, ${where?.z ?? null}::int, ${mgr?.xuid ?? null}::text, ${mgr?.name ?? ""}::text)`;
  await logCo(sql, id, who.name, "branch opened", name);
  if (mgr && mgr.xuid !== who.xuid) await tell(env, sql, [mgr.xuid], `You manage ${c.name} ${name}`, `${who.name} made you the manager of this branch.`, `branch-${id}`, `/biz/#/m/${id}/locations`);
  return json({ ok: true, message: `${c.name} ${name} is open.` });
}
// POST /api/industry/:id/branches/:bid/close
export async function branchClose(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "branch");
  const { id } = await company(sql, who, params.id, "lead", "locations");
  const done = await sql`DELETE FROM biz_branches WHERE id = ${int(params.bid)}::bigint AND company_id = ${id} RETURNING name`;
  if (!done.length) throw new HttpError(404, "That branch isn't yours.");
  await logCo(sql, id, who.name, "branch closed", done[0].name);
  return json({ ok: true, message: `${done[0].name} is closed.` });
}

// ---------- franchises ----------
// POST /api/industry/:id/franchising { open, royalty (percent), fee (cents), pitch }   (Founder; Franchising license to open)
export async function franchising(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "franchise");
  const { c, id } = await company(sql, who, params.id, "founder");
  notSole(c, "sell franchises");
  const body = await readJson(request);
  const open = Boolean(body.open);
  if (open) await needLicense(sql, c, "franchise");
  if (open && c.franchise_of) throw new HttpError(400, "A franchise can't sell franchises of its own.");
  const royalty = Math.round(Number(body.royalty) * 100);
  if (!(royalty >= 0 && royalty <= MAX_ROYALTY_BP)) throw new HttpError(400, `The royalty is 0% to ${MAX_ROYALTY_BP / 100}%.`);
  const fee = Math.round(Number(body.fee) || 0);
  if (!(fee >= 0 && fee <= MAX_FRANCHISE_FEE)) throw new HttpError(400, `The franchise fee is $0 to ${dollars(MAX_FRANCHISE_FEE)}.`);
  const pitch = await opt(sql, body.pitch, 400, "Pitch");
  await sql`UPDATE companies SET franchise_open = ${open}, royalty_bp = ${royalty}::int, franchise_fee_cents = ${fee}::bigint, franchise_pitch = ${pitch} WHERE id = ${id}`;
  await logCo(sql, id, who.name, "franchising", open ? `open, ${royalty / 100}% royalty, ${dollars(fee)} fee` : `closed, ${royalty / 100}% royalty`);
  const n = Number((await sql`SELECT count(*)::int AS n FROM companies WHERE franchise_of = ${id} AND status = 'active'`)[0].n);
  return json({ ok: true, message: open ? `Franchising is open: ${royalty / 100}% royalty and a ${dollars(fee)} fee.` : `Franchising is closed to new players.${n ? ` Your ${n} franchise${n === 1 ? "" : "s"} keep going and pay ${royalty / 100}%.` : ""}` });
}

// GET /api/industry/franchises: brands open for franchising, and the companies you could open a franchise with
export async function brands(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`SELECT c.id, c.name, c.ticker, c.emoji, c.industry, c.royalty_bp, c.franchise_fee_cents, c.franchise_pitch, c.owner_name,
                                (SELECT count(*)::int FROM companies f WHERE f.franchise_of = c.id AND f.status = 'active') AS n
                           FROM companies c WHERE c.status = 'active' AND c.franchise_open AND c.frozen_at IS NULL AND c.visibility = 'public' ORDER BY n DESC, c.id LIMIT 60`;
  const lic = await licensesOf(sql, rows.map((r) => r.id));
  const need = (await settings(sql)).licensesRequired;
  const mineRows = who.xuid ? await sql`SELECT id, name, ticker, franchise_of FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active' AND institution IS NULL ORDER BY id` : [];
  return json({ ok: true,
    brands: rows.filter((r) => !need || lic.get(Number(r.id))?.has("franchise")).map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", industry: r.industry, royalty: Number(r.royalty_bp) / 100, fee: Number(r.franchise_fee_cents), pitch: r.franchise_pitch, owner: r.owner_name, franchises: r.n })),
    mine: mineRows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, franchiseOf: r.franchise_of ? Number(r.franchise_of) : null })) });
}

// POST /api/industry/:id/franchise/apply { company, message, place }   (the Founder of `company` applies to brand :id)
export async function franchiseApply(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "franchise");
  const brand = await loadActive(sql, int(params.id));
  const body = await readJson(request);
  const { c } = await company(sql, who, body.company, "founder");
  if (Number(c.id) === Number(brand.id)) throw new HttpError(400, "That's the same company.");
  notSole(c, "buy a franchise");
  if (!brand.franchise_open) throw new HttpError(400, `${brand.name} isn't selling franchises right now.`);
  if (!(await hasLicense(sql, brand.id, "franchise"))) throw new HttpError(400, `${brand.name} can't sell franchises right now (no Franchising license).`);
  if (c.franchise_of) throw new HttpError(400, `${c.name} is already a franchise.`);
  const [own] = await sql`SELECT 1 AS x FROM companies WHERE franchise_of = ${Number(c.id)} AND status = 'active' LIMIT 1`;
  if (own || c.franchise_open) throw new HttpError(400, `${c.name} sells franchises itself, so it can't become one.`);
  if (c.institution) throw new HttpError(400, "Banks and the government can't be franchises.");
  const message = await opt(sql, body.message, 300, "Message");
  const place = await opt(sql, body.place, 80, "Where");
  const r = await sql`INSERT INTO biz_franchise_apps (brand_id, company_id, xuid, name, message, place) VALUES (${Number(brand.id)}::bigint, ${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${message}::text, ${place}::text) ON CONFLICT DO NOTHING RETURNING id`;
  if (!r.length) throw new HttpError(409, "You already applied. Wait for their answer.");
  await tell(env, sql, await leadsOf(sql, brand), `${who.name} wants to open a ${brand.name} franchise`, `With ${c.name}${place ? ` at ${place}` : ""}. Review it in Locations.`, `franchise-${brand.id}`, `/biz/#/m/${brand.id}/locations`);
  return json({ ok: true, message: `Sent to ${brand.name}. If they accept, ${dollars(Number(brand.franchise_fee_cents))} is taken from ${c.name}'s bank account and ${c.name} becomes a ${brand.name} franchise paying ${Number(brand.royalty_bp) / 100}% of what it earns.` });
}

// POST /api/industry/:id/franchise/decide { app, accept }   (the brand's Founder or Co-Founder)
export async function franchiseDecide(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "franchise");
  const { c: brand, id } = await company(sql, who, params.id);
  const body = await readJson(request);
  const [a] = await sql`SELECT * FROM biz_franchise_apps WHERE id = ${int(body.app)}::bigint AND brand_id = ${id} AND status = 'pending'`;
  if (!a) throw new HttpError(404, "That application was already answered.");
  if (!body.accept) {
    await sql`UPDATE biz_franchise_apps SET status = 'declined', decided_at = now() WHERE id = ${Number(a.id)} AND status = 'pending'`;
    await tell(env, sql, [a.xuid], `${brand.name} said no to your franchise`, "You can apply to another brand.", `franchise-app-${a.id}`);
    return json({ ok: true, message: `Declined ${a.name}.` });
  }
  await needLicense(sql, brand, "franchise");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM companies WHERE franchise_of = ${id} AND status = 'active'`;
  if (n >= MAX_FRANCHISES) throw new HttpError(400, `A brand can have ${MAX_FRANCHISES} franchises.`);
  const f = await loadActive(sql, Number(a.company_id));
  if (f.franchise_of) throw new HttpError(409, `${f.name} is already a franchise.`);
  const claim = await sql`UPDATE biz_franchise_apps SET status = 'accepted', decided_at = now() WHERE id = ${Number(a.id)} AND status = 'pending' RETURNING id`;
  if (!claim.length) throw new HttpError(409, "That application was already answered.");
  const fee = Number(brand.franchise_fee_cents);
  if (fee > 0) {
    const from = await companyAccount(sql, Number(f.id), f.name), to = await companyAccount(sql, id, brand.name);
    const moved = await transfer(sql, from.id, to.id, fee, { kindOut: "franchise fee", kindIn: "franchise fee", memoOut: `Franchise fee to ${brand.name}`, memoIn: `Franchise fee from ${f.name}` });
    if (moved === null) {
      await sql`UPDATE biz_franchise_apps SET status = 'pending', decided_at = NULL WHERE id = ${Number(a.id)}`;
      throw new HttpError(409, `${f.name}'s bank account doesn't have the ${dollars(fee)} fee yet. Ask ${a.name} to put money in it.`);
    }
  }
  await sql`UPDATE companies SET franchise_of = ${id}::bigint, franchise_since = now(), franchise_place = ${a.place} WHERE id = ${Number(f.id)} AND franchise_of IS NULL`;
  await sql`UPDATE biz_franchise_apps SET status = 'withdrawn', decided_at = now() WHERE company_id = ${Number(f.id)} AND status = 'pending'`;
  await logCo(sql, id, who.name, "franchise opened", `${f.name} (${a.name})`);
  await logCo(sql, Number(f.id), who.name, "became a franchise", brand.name);
  await tell(env, sql, [a.xuid], `${f.name} is now a ${brand.name} franchise`, `${Number(brand.royalty_bp) / 100}% of what it earns goes to ${brand.name}.`, `franchise-app-${a.id}`, `/biz/#/m/${f.id}/locations`);
  return json({ ok: true, message: `${f.name} is now a ${brand.name} franchise${fee ? `. The ${dollars(fee)} fee is in your account` : ""}.` });
}

// POST /api/industry/:id/franchise/end { company? }   the franchise's Founder (no company) or the brand's lead (company = the franchise)
export async function franchiseEnd(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "franchise");
  const body = await readJson(request);
  let f, brandId;
  if (body.company) {
    const { id } = await company(sql, who, params.id);
    [f] = await sql`SELECT * FROM companies WHERE id = ${int(body.company)}::bigint AND franchise_of = ${id}`;
    brandId = id;
  } else {
    ({ c: f } = await company(sql, who, params.id, "founder"));
    brandId = Number(f.franchise_of);
  }
  if (!f || !f.franchise_of) throw new HttpError(404, "That isn't a franchise.");
  await sql`UPDATE companies SET franchise_of = NULL, franchise_since = NULL, franchise_place = '' WHERE id = ${Number(f.id)}`;
  await logCo(sql, Number(f.id), who.name, "franchise ended", "");
  await logCo(sql, brandId, who.name, "franchise ended", f.name);
  const [b] = await sql`SELECT * FROM companies WHERE id = ${brandId}::bigint`;
  if (b) await tell(env, sql, body.company ? [f.owner_xuid] : await leadsOf(sql, b), `${f.name} is no longer a ${b.name} franchise`, "No more royalties are paid.", `franchise-end-${f.id}`);
  return json({ ok: true, message: `${f.name} is no longer a franchise.` });
}

// Called by bank.js companyIncome after money comes in for a company: a franchise pays its brand the royalty share.
export async function takeRoyalty(sql, companyId, cents, kind, acctId) {
  if (kind === "royalty" || !(cents > 0)) return 0;
  const [r] = await sql`SELECT f.name, b.id AS brand_id, b.name AS brand_name, b.royalty_bp FROM companies f JOIN companies b ON b.id = f.franchise_of AND b.status = 'active'
                         WHERE f.id = ${companyId}::bigint AND f.status = 'active'`;
  if (!r || !(Number(r.royalty_bp) > 0)) return 0;
  const share = Math.floor((cents * Number(r.royalty_bp)) / 10_000);
  if (!(share > 0)) return 0;
  const to = await companyAccount(sql, Number(r.brand_id), r.brand_name);
  const moved = await transfer(sql, acctId, to.id, share, { kindOut: "royalty", kindIn: "royalty", memoOut: `${Number(r.royalty_bp) / 100}% royalty to ${r.brand_name}`, memoIn: `Royalty from ${r.name}` });
  return moved === null ? 0 : share;
}

// ---------- the workspace view ----------
// GET /api/industry/:id   (the team): everything for the Goods, Locations and Licenses tabs
export async function view(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const { c, id, role, lead } = await company(sql, who, params.id, "team");
  await settle(sql, id, env);
  await expireLicenses(sql);
  const [cfg, lic, permits, factories, orders, stock, listings, log, branches, franchises, apps, brand, workers, sales, wants] = await Promise.all([
    settings(sql),
    sql`SELECT * FROM biz_licenses WHERE company_id = ${id} AND (status IN ('pending', 'active') OR created_at > now() - interval '60 days') ORDER BY id DESC`,
    sql`SELECT p.*, c.name AS company_name, c.ticker FROM biz_permits p LEFT JOIN companies c ON c.id = p.company_id WHERE p.company_id = ${id} ORDER BY p.id DESC LIMIT 30`,
    sql`SELECT * FROM biz_factories WHERE company_id = ${id} ORDER BY id`,
    sql`SELECT * FROM biz_factory_orders WHERE company_id = ${id} AND status = 'queued' ORDER BY starts_at, id`,
    stockOf(sql, id),
    sql`SELECT * FROM biz_wholesale WHERE company_id = ${id} AND (open OR created_at > now() - interval '14 days') ORDER BY open DESC, id DESC LIMIT 30`,
    lead ? sql`SELECT kind, item, count, actor, memo, created_at FROM biz_goods_log WHERE company_id = ${id} ORDER BY id DESC LIMIT 40` : [],
    sql`SELECT * FROM biz_branches WHERE company_id = ${id} ORDER BY id`,
    sql`SELECT id, name, ticker, emoji, owner_name, franchise_since, franchise_place FROM companies WHERE franchise_of = ${id} AND status = 'active' ORDER BY franchise_since`,
    lead ? sql`SELECT a.*, c.name AS company_name, c.ticker FROM biz_franchise_apps a JOIN companies c ON c.id = a.company_id WHERE a.brand_id = ${id} AND a.status = 'pending' ORDER BY a.id` : [],
    c.franchise_of ? sql`SELECT id, name, ticker, emoji, royalty_bp FROM companies WHERE id = ${Number(c.franchise_of)}` : [],
    workersOf(sql, id),
    sql`SELECT s.*, b.name AS buyer, se.name AS seller FROM biz_wholesale_sales s LEFT JOIN companies b ON b.id = s.buyer_id LEFT JOIN companies se ON se.id = s.seller_id
         WHERE s.seller_id = ${id} OR s.buyer_id = ${id} ORDER BY s.id DESC LIMIT 20`,
    sql`SELECT * FROM biz_wholesale_wants WHERE company_id = ${id} AND (open OR closed_at > now() - interval '14 days') ORDER BY open DESC, id DESC LIMIT 20`.catch(() => []),
  ]);
  const held = (await licensesOf(sql, [id])).get(id) || new Set();
  const { perms } = await permsOf(sql, c, who.xuid);
  const now = Date.now();
  return json({
    ok: true, role, lead, can: { goods: perms.has("goods"), locations: perms.has("locations") }, isFounder: role === "founder", institution: Boolean(c.institution), required: cfg.licensesRequired,
    licenses: lic.map(shapeLicense), held: [...held], permits: permits.map(shapePermit),
    factories: factories.map((f) => ({ id: Number(f.id), name: f.name, made: Number(f.made),
      orders: orders.filter((o) => Number(o.factory_id) === Number(f.id)).map((o) => {
        const r = RECIPE[o.recipe] || { name: o.recipe, out: ["", 0] };
        const s = new Date(o.starts_at).getTime(), e = new Date(o.ends_at).getTime();
        return { id: Number(o.id), recipe: o.recipe, name: r.name, batches: Number(o.batches), out: r.out[1] * Number(o.batches), item: r.out[0], startsAt: o.starts_at, endsAt: o.ends_at,
          running: s <= now, progress: s <= now ? Math.min(1, (now - s) / Math.max(1, e - s)) : 0, by: o.by_name, repeat: Boolean(o.repeat) };
      }) })),
    stock, listings: listings.map(shapeListing), wants: wants.map(shapeWant), log: log.map((l) => ({ kind: l.kind, item: l.item, itemName: prettyItem(l.item), count: Number(l.count), actor: l.actor, memo: l.memo, at: l.created_at })),
    sales: sales.map((s) => ({ item: prettyItem(s.item), count: Number(s.count), total: Number(s.total_cents), sold: Number(s.seller_id) === id, other: Number(s.seller_id) === id ? s.buyer : s.seller, at: s.created_at })),
    branches: branches.map((b) => ({ id: Number(b.id), name: b.name, place: b.place, where: b.x != null ? { dim: b.dim, x: b.x, y: b.y, z: b.z } : null, manager: b.manager_name, at: b.created_at })),
    franchising: { open: Boolean(c.franchise_open), royalty: Number(c.royalty_bp) / 100, fee: Number(c.franchise_fee_cents), pitch: c.franchise_pitch },
    franchises: franchises.map((f) => ({ id: Number(f.id), name: f.name, ticker: f.ticker, emoji: f.emoji || "", owner: f.owner_name, since: f.franchise_since, place: f.franchise_place })),
    franchiseApps: apps.map((a) => ({ id: Number(a.id), name: a.name, company: { id: Number(a.company_id), name: a.company_name, ticker: a.ticker }, message: a.message, place: a.place, at: a.created_at })),
    brand: brand[0] ? { id: Number(brand[0].id), name: brand[0].name, ticker: brand[0].ticker, emoji: brand[0].emoji || "", royalty: Number(brand[0].royalty_bp) / 100, since: c.franchise_since } : null,
    workers, boost: workersBoost(workers),
    rules: { licenses: LICENSES, permits: PERMITS, licenseDays: LICENSE_DAYS, permitMaxDays: PERMIT_MAX_DAYS, permitAheadDays: PERMIT_AHEAD_DAYS, factoryPrice: FACTORY_PRICE, maxFactories: MAX_FACTORIES,
      maxQueue: MAX_QUEUE, maxBatches: MAX_BATCHES, maxListings: MAX_LISTINGS, maxWants: MAX_WANTS, maxBranches: MAX_BRANCHES, maxRoyalty: MAX_ROYALTY_BP / 100, maxFranchiseFee: MAX_FRANCHISE_FEE, maxWorkers: MAX_WORKERS },
    recipes: RECIPES,
  });
}

// GET /api/industry/:id/public: what the company page shows (licenses, branches, franchise links)
export async function publicView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, int(params.id));
  if (!(await canSee(sql, c, who.xuid, who.user))) throw new HttpError(404, "That company isn't on the market.");
  const id = Number(c.id);
  const [branches, franchises, brand, need] = await Promise.all([
    sql`SELECT name, place, manager_name FROM biz_branches WHERE company_id = ${id} ORDER BY id`,
    sql`SELECT id, name, ticker, emoji, franchise_place, owner_name FROM companies WHERE franchise_of = ${id} AND status = 'active' AND visibility = 'public' ORDER BY franchise_since`,
    c.franchise_of ? sql`SELECT id, name, ticker, emoji FROM companies WHERE id = ${Number(c.franchise_of)} AND status = 'active'` : [],
    settings(sql),
  ]);
  const held = [...((await licensesOf(sql, [id])).get(id) || [])];
  const mineRows = who.xuid ? await sql`SELECT id, name, ticker FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active' AND institution IS NULL AND franchise_of IS NULL AND id <> ${id} ORDER BY id` : [];
  const offer = c.franchise_open && (!need.licensesRequired || held.includes("franchise"));
  return json({
    ok: true, licenses: held.map((k) => ({ kind: k, name: LICENSES[k]?.name || k })), institution: Boolean(c.institution),
    branches: branches.map((b) => ({ name: b.name, place: b.place, manager: b.manager_name })),
    franchises: franchises.map((f) => ({ id: Number(f.id), name: f.name, ticker: f.ticker, emoji: f.emoji || "", place: f.franchise_place, owner: f.owner_name })),
    brand: brand[0] ? { id: Number(brand[0].id), name: brand[0].name, ticker: brand[0].ticker, emoji: brand[0].emoji || "" } : null,
    franchising: offer ? { royalty: Number(c.royalty_bp) / 100, fee: Number(c.franchise_fee_cents), pitch: c.franchise_pitch, myCompanies: mineRows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker })) } : null,
  });
}

// ---------- openings: every open job on the server ----------
// GET /api/industry/openings
export async function openings(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`SELECT j.id, j.title, j.wage_cents, j.description, j.questions, j.created_at, c.id AS cid, c.name, c.ticker, c.emoji, c.logo, c.industry, c.owner_xuid,
                                ${who.xuid}::text IS NOT NULL AND EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${who.xuid}::text) AS on_team,
                                (SELECT a.status FROM company_applications a WHERE a.job_id = j.id AND a.xuid = ${who.xuid}::text) AS applied
                           FROM company_jobs j JOIN companies c ON c.id = j.company_id
                          WHERE j.open AND c.status = 'active' AND c.frozen_at IS NULL AND c.visibility = 'public'
                          ORDER BY j.created_at DESC LIMIT 60`;
  return json({ ok: true, jobs: rows.map((j) => ({ id: Number(j.id), title: j.title, wage: Number(j.wage_cents), description: j.description, questions: Array.isArray(j.questions) ? j.questions : [],
    at: j.created_at, company: { id: Number(j.cid), name: j.name, ticker: j.ticker, emoji: j.emoji || "", logo: j.logo || "", industry: j.industry }, applied: j.applied || null,
    canApply: Boolean(who.xuid) && !j.on_team && j.owner_xuid !== who.xuid && !j.applied })) });
}

// ---------- the government (staff) ----------
async function staffStart(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!isStaff(who.user)) throw new HttpError(403, "Only staff who manage the economy can do that.");
  return { sql, who };
}
// How many licenses, renewals and permits wait for this person's decision (the Control Panel's badge and Overview).
export async function decisionsWaiting(sql, owner) {
  const [r] = await sql`SELECT (SELECT count(*) FROM biz_licenses WHERE status = 'pending' OR (status = 'active' AND renew_at IS NOT NULL))::int AS licenses, (SELECT count(*) FROM biz_permits WHERE status = 'pending')::int AS permits`;
  return (owner ? r.licenses : 0) + r.permits;
}
// GET /api/industry/admin
export async function adminView(request, env) {
  const { sql, who } = await staffStart(request, env);
  await expireLicenses(sql);
  const [cfg, lic, permits] = await Promise.all([
    settings(sql),
    sql`SELECT l.*, c.name AS company_name, c.ticker FROM biz_licenses l JOIN companies c ON c.id = l.company_id WHERE l.status IN ('pending', 'active') ORDER BY (l.status = 'pending' OR l.renew_at IS NOT NULL) DESC, l.id DESC LIMIT 200`,
    sql`SELECT p.*, c.name AS company_name, c.ticker FROM biz_permits p LEFT JOIN companies c ON c.id = p.company_id WHERE p.status = 'pending' OR (p.status = 'approved' AND p.ends_on >= current_date) ORDER BY (p.status = 'pending') DESC, p.starts_on LIMIT 200`,
  ]);
  return json({ ok: true, owner: Boolean(who.user.owner), settings: cfg, licenses: lic.map(shapeLicense), permits: permits.map(shapePermit), kinds: { licenses: LICENSES, permits: PERMITS } });
}
// POST /api/industry/admin/settings { licensesRequired }
export async function adminSettings(request, env) {
  const { sql, who } = await staffStart(request, env);
  if (!who.user.owner) throw new HttpError(403, "Only the owner can switch licenses off.");
  const body = await readJson(request);
  const next = { ...(await settings(sql)), licensesRequired: Boolean(body.licensesRequired) };
  await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('industry', ${JSON.stringify(next)}::jsonb, ${who.name}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`;
  return json({ ok: true, message: next.licensesRequired ? "Licenses are required again." : "Licenses are no longer required: every business can run without one." });
}
// POST /api/industry/admin/licenses/:lid { action: "approve" | "deny" | "revoke", note }
export async function adminLicense(request, env, ctx, url, params) {
  const { sql, who } = await staffStart(request, env);
  if (!who.user.owner) throw new HttpError(403, "Only the owner can approve, deny or revoke licenses.");
  const body = await readJson(request);
  const note = String(body.note || "").trim().slice(0, 300);
  const lid = int(params.lid);
  const [l0] = await sql`SELECT l.*, c.name AS company_name FROM biz_licenses l JOIN companies c ON c.id = l.company_id WHERE l.id = ${lid}::bigint`;
  if (!l0) throw new HttpError(404, "No such license.");
  const name = LICENSES[l0.kind]?.name || l0.kind;
  let title, text;
  // the held renewal fee is claimed together with the change, so it can only be used or given back once
  const renewal = l0.status === "active" && l0.renew_at;
  if (renewal && ["approve", "deny"].includes(body.action)) {
    const yes = body.action === "approve";
    const [r] = await sql`WITH x AS (SELECT id, renew_fee_cents FROM biz_licenses WHERE id = ${lid}::bigint AND status = 'active' AND renew_at IS NOT NULL FOR UPDATE)
      UPDATE biz_licenses l SET renew_at = NULL, renew_fee_cents = NULL, staff_note = ${note}, decided_by = ${who.name}, decided_at = now(),
             expires_at = CASE WHEN ${yes}::boolean THEN GREATEST(l.expires_at, now()) + make_interval(days => ${LICENSE_DAYS}::int) ELSE l.expires_at END
        FROM x WHERE l.id = x.id RETURNING l.expires_at, x.renew_fee_cents AS fee`;
    if (!r) throw new HttpError(409, "That renewal was already decided.");
    const until = new Date(r.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    if (yes) { await toGovernment(sql, Number(r.fee), `${name} license renewal: ${l0.company_name}`); title = `${l0.company_name}'s ${name} license was renewed`; text = `It now runs until ${until}.${note ? ` Note: ${note}` : ""}`; }
    else { await refundFee(sql, Number(l0.company_id), Number(r.fee), `${name} license renewal denied: fee back`); title = `${l0.company_name}'s ${name} license won't be renewed`; text = `${note || "The answer was no."} It runs until ${until}, and the fee is back in the company's account.`; }
  } else if (body.action === "approve") {
    const r = await sql`UPDATE biz_licenses SET status = 'active', staff_note = ${note}, decided_by = ${who.name}, decided_at = now(), expires_at = now() + make_interval(days => ${LICENSE_DAYS}::int) WHERE id = ${lid}::bigint AND status = 'pending' RETURNING id`;
    if (!r.length) throw new HttpError(409, "That application was already decided.");
    await toGovernment(sql, Number(l0.fee_cents), `${name} license: ${l0.company_name}`);
    title = `${l0.company_name} got its ${name} license`; text = `It lasts ${LICENSE_DAYS} days. Renew it in the Licenses tab.${note ? ` Note: ${note}` : ""}`;
  } else if (body.action === "deny") {
    const r = await sql`UPDATE biz_licenses SET status = 'denied', staff_note = ${note}, decided_by = ${who.name}, decided_at = now() WHERE id = ${lid}::bigint AND status = 'pending' RETURNING id`;
    if (!r.length) throw new HttpError(409, "That application was already decided.");
    await refundFee(sql, Number(l0.company_id), Number(l0.fee_cents), `${name} license denied: fee back`);
    title = `${l0.company_name}'s ${name} license was denied`; text = `${note || "The government said no."} The fee is back in the company's account.`;
  } else if (body.action === "revoke") {
    const [r] = await sql`WITH x AS (SELECT id, renew_fee_cents FROM biz_licenses WHERE id = ${lid}::bigint AND status = 'active' FOR UPDATE)
      UPDATE biz_licenses l SET status = 'revoked', renew_at = NULL, renew_fee_cents = NULL, staff_note = ${note}, decided_by = ${who.name}, decided_at = now() FROM x WHERE l.id = x.id RETURNING x.renew_fee_cents AS fee`;
    if (!r) throw new HttpError(409, "That license isn't active.");
    await refundFee(sql, Number(l0.company_id), Number(r.fee || 0), `${name} license renewal: fee back`);
    title = `${l0.company_name}'s ${name} license was revoked`; text = note || "The government took it back.";
  } else throw new HttpError(400, "Approve, deny or revoke.");
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}, ${`license_${body.action}`}, ${JSON.stringify({ license: lid, company: Number(l0.company_id), kind: l0.kind, note })}::jsonb)`.catch(() => {});
  const c = await sql`SELECT * FROM companies WHERE id = ${Number(l0.company_id)}`;
  if (c[0]) { await logCo(sql, Number(l0.company_id), "Government", `license ${body.action === "approve" ? "approved" : body.action === "deny" ? "denied" : "revoked"}`, `${name}${note ? `: ${note}` : ""}`); await tell(env, sql, await leadsOf(sql, c[0]), title, text, `license-${lid}`, `/biz/#/m/${l0.company_id}/licenses`, "permits"); }
  return json({ ok: true, message: title + "." });
}
// POST /api/industry/admin/permits/:pid { action: "approve" | "deny" | "revoke", note }
export async function adminPermit(request, env, ctx, url, params) {
  const { sql, who } = await staffStart(request, env);
  const body = await readJson(request);
  const note = String(body.note || "").trim().slice(0, 300);
  const pid = int(params.pid);
  const from = body.action === "revoke" ? "approved" : "pending";
  const to = { approve: "approved", deny: "denied", revoke: "revoked" }[body.action];
  if (!to) throw new HttpError(400, "Approve, deny or revoke.");
  const [p] = await sql`UPDATE biz_permits SET status = ${to}, staff_note = ${note}, decided_by = ${who.name}, decided_at = now() WHERE id = ${pid}::bigint AND status = ${from} RETURNING *`;
  if (!p) throw new HttpError(409, "That permit was already decided.");
  const name = PERMITS[p.kind]?.name || p.kind;
  if (to === "approved") await toGovernment(sql, Number(p.fee_cents), `${name} permit: ${p.title}`);
  if (to === "denied") await givePermitFeeBack(env, sql, p, `${name} permit denied: fee back`);
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}, ${`permit_${body.action}`}, ${JSON.stringify({ permit: pid, kind: p.kind, note })}::jsonb)`.catch(() => {});
  const title = to === "approved" ? `Your ${name} permit is approved` : to === "denied" ? `Your ${name} permit was denied` : `Your ${name} permit was revoked`;
  await tell(env, sql, [p.xuid], title, `${p.title}${note ? `. ${note}` : ""}${to === "denied" ? ". The fee is back." : ""}`, `permit-${pid}`, p.company_id ? `/biz/#/m/${p.company_id}/licenses` : "/biz/", "permits");
  return json({ ok: true, message: `${name} permit ${to}.` });
}

// ---------- for the game server (added to /api/plugin/bank/cards) ----------
// { licensesRequired, licenses: { companyId: [kinds] }, vendors: [{ company, xuids, dim, x, z, ends }] }
export async function pluginInfo(sql) {
  const [cfg, lic, vendors] = await Promise.all([
    settings(sql),
    licensesOf(sql),
    sql`SELECT p.company_id, p.xuid, p.dim, p.x, p.z, p.ends_on, c.owner_xuid,
               (SELECT COALESCE(array_agg(m.xuid), '{}') FROM company_members m WHERE m.company_id = p.company_id AND m.role = 'cofounder') AS cofounders
          FROM biz_permits p LEFT JOIN companies c ON c.id = p.company_id
         WHERE p.kind = ANY(${REGISTER_PERMITS}::text[]) AND p.status = 'approved' AND p.starts_on <= current_date AND p.ends_on >= current_date`,
  ]);
  const licenses = {};
  for (const [k, v] of lic) licenses[k] = [...v];
  return {
    licensesRequired: cfg.licensesRequired, licenses,
    vendors: vendors.map((v) => ({ company: v.company_id ? Number(v.company_id) : null, xuids: [...new Set([v.xuid, v.owner_xuid, ...(v.cofounders || [])].filter(Boolean))],
      dim: v.dim || null, x: v.x, z: v.z, ends: day(v.ends_on) })),
  };
}

export const routes = [
  ["GET", "/api/industry/me", mine],
  ["GET", "/api/industry/openings", openings],
  ["GET", "/api/industry/wholesale", market],
  ["GET", "/api/industry/wanted", wanted],
  ["GET", "/api/industry/franchises", brands],
  ["GET", "/api/industry/admin", adminView],
  ["POST", "/api/industry/admin/settings", adminSettings],
  ["POST", "/api/industry/admin/licenses/:lid", adminLicense],
  ["POST", "/api/industry/admin/permits/:pid", adminPermit],
  ["POST", "/api/industry/permits", permitApply],
  ["POST", "/api/industry/permits/:pid/withdraw", permitWithdraw],
  ["GET", "/api/industry/:id", view],
  ["GET", "/api/industry/:id/public", publicView],
  ["POST", "/api/industry/:id/licenses", licenseApply],
  ["POST", "/api/industry/:id/licenses/renew", licenseRenew],
  ["POST", "/api/industry/:id/licenses/withdraw", licenseWithdraw],
  ["POST", "/api/industry/:id/factories", factoryBuild],
  ["POST", "/api/industry/:id/factories/:fid/close", factoryClose],
  ["POST", "/api/industry/:id/factories/:fid/orders", orderStart],
  ["POST", "/api/industry/:id/orders/:oid/cancel", orderCancel],
  ["POST", "/api/industry/:id/orders/:oid/repeat", orderRepeat],
  ["POST", "/api/industry/:id/wholesale", listingAdd],
  ["POST", "/api/industry/:id/wholesale/buy", buy],
  ["POST", "/api/industry/:id/wanted", wantAdd],
  ["POST", "/api/industry/:id/wanted/:wid/close", wantClose],
  ["POST", "/api/industry/:id/wanted/:wid/fill", wantFill],
  ["POST", "/api/industry/:id/wholesale/:lid/close", listingClose],
  ["POST", "/api/industry/:id/branches", branchSave],
  ["POST", "/api/industry/:id/branches/:bid/close", branchClose],
  ["POST", "/api/industry/:id/franchising", franchising],
  ["POST", "/api/industry/:id/franchise/apply", franchiseApply],
  ["POST", "/api/industry/:id/franchise/decide", franchiseDecide],
  ["POST", "/api/industry/:id/franchise/end", franchiseEnd],
  ["POST", "/api/plugin/goods", pluginGoods],
];
