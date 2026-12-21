// Galaxy Business malls (biz.galaxymc.us workspace tab "Mall", and "Mall stores" for the companies that rent).
//
//   A mall is a company whose industry is Mall and that holds a Mall license (approved by the owner). It has buildings, each
//   with its own levels, and stores (units) on those levels. Each store is for rent, run by the mall
//   itself, given to a player without a company (the mall collects that rent itself), or closed.
//   Leases   a company applies for a free store and the mall accepts, or the mall offers a store and the company's Founder
//            accepts. So both sides always agree, and the rent they agreed to is saved on the lease.
//   Rent     weekly, in advance, bank account to bank account: the first week when the lease starts, then by itself (cron).
//            If the account is short, the rent is owed: it is tried again the next week or when the store taps Pay now.
//            A new rent starts after RENT_NOTICE_DAYS. If the mall ends a lease early, the unused paid days go back.
//   Who      Founder and Co-Founders do everything. Job roles with "leasing" handle stores, applications and offers; with
//            "mallops" they handle requests and announcements. Ending a lease or forgiving rent is for the leads only.
//   License  everything is locked until the Mall license is approved. If it runs out while companies rent here, their leases and
//            rent carry on, but the mall can't add stores, change its details or sign anyone new until it is renewed.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, roleOf, canSee, dollars } from "./stocks.js";
import { companyAccount, companyBank, assertBanked, transfer } from "./bank.js";
import { permsOf, tell } from "./bizteam.js";
import { hasLicense } from "./industry.js";
import {
  RENT_DAYS, MAX_RENT, RENT_NOTICE_DAYS, MAX_UNITS, MAX_BULK, MAX_BUILDINGS, MAX_LEVELS, MAX_BASEMENTS, MAX_ANNOUNCE_DAY, MAX_OPEN_REQUESTS, MAX_OPEN_APPS,
  SIZES, CATEGORIES, USES, REQUEST_KINDS, floorName, levelsOf, storeNumbers, unusedRent,
} from "../../public/js/mall-math.js";

const int = (v) => Math.floor(Number(v) || 0);
const num = (v) => Number(v || 0);
const opt = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
const pick = (list, v, fallback) => (Object.hasOwn(list, String(v)) ? String(v) : fallback);
const mallUrl = (id) => `/biz/#/m/${id}/mall`;
const rentUrl = (id) => `/biz/#/m/${id}/locations`;

async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${String(detail).slice(0, 200)}::text)`.catch(() => {});
}
async function leadsOf(sql, companyId) {
  const rows = await sql`SELECT owner_xuid AS xuid FROM companies WHERE id = ${companyId}::bigint UNION SELECT xuid FROM company_members WHERE company_id = ${companyId}::bigint AND role = 'cofounder'`;
  return rows.map((r) => r.xuid);
}
function rentOf(v) {
  const cents = Math.round(Number(v));
  if (!(cents >= 0 && cents <= MAX_RENT)) throw new HttpError(400, `Weekly rent is between $0 and ${dollars(MAX_RENT)}.`);
  return cents;
}

// ---------- who may do what ----------
// `perm`: "leasing" or "mallops" (leads have both), "lead" (Founder and Co-Founders), or "" (either permission: looking around)
async function mallGate(request, env, params, perm = "", write = true) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `mall:${who.user.id}`);
  const c = await loadActive(sql, int(params.id)), id = Number(c.id);
  const p = await permsOf(sql, c, who.xuid);
  const lead = p.role === "founder" || p.role === "cofounder";
  const can = { lead, leasing: lead || p.perms.has("leasing"), mallops: lead || p.perms.has("mallops") };
  if (!(perm ? can[perm] : can.leasing || can.mallops)) throw new HttpError(403, perm === "lead" ? "Only the Founder and Co-Founders can do that." : "Your job role can't do that. Ask the Founder for a mall role.");
  const licensed = c.industry === "mall" && !c.institution && await hasLicense(sql, id, "mall");
  if (licensed) await sql`INSERT INTO biz_malls (company_id) VALUES (${id}::bigint) ON CONFLICT DO NOTHING`;
  const [mall] = c.industry === "mall" ? await sql`SELECT m.*, EXISTS (SELECT 1 FROM biz_mall_leases l WHERE l.mall_id = m.company_id AND l.status = 'active') AS rented FROM biz_malls m WHERE company_id = ${id}` : [];
  return { sql, who, c, id, can, mall: licensed || mall?.rented ? mall : null, licensed };
}
// `signed`: also needs the license to be in force right now (adding stores, new leases, details)
const needMall = (x, signed = false) => {
  if (x.c.industry !== "mall") throw new HttpError(403, `${x.c.name}'s industry isn't Mall. Change it in Settings first.`);
  if (!x.mall || (signed && !x.licensed)) throw new HttpError(403, `${x.c.name} needs an approved Mall license first. Apply in Licenses.`);
  return x;
};
// The company that rents. Agreeing to pay rent is for its Founder; the rest is for its leads.
async function renterGate(request, env, params, founder = false, write = true) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `mallrent:${who.user.id}`);
  const c = await loadActive(sql, int(params.id));
  const role = await roleOf(sql, c, who.xuid);
  if (founder && role !== "founder") throw new HttpError(403, "Only the Founder can agree to rent a store.");
  if (role !== "founder" && role !== "cofounder") throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  return { sql, who, c, id: Number(c.id), isFounder: role === "founder" };
}

const shapeLease = (l) => ({
  id: Number(l.id), status: l.status, rent: num(l.rent_cents), owed: num(l.owed_cents), missed: num(l.missed), nextDue: l.next_due_at, since: l.started_at, at: l.created_at,
  newRent: l.new_rent_cents == null ? null : num(l.new_rent_cents), newRentFrom: l.new_rent_from, message: l.message, by: l.by_name, paidUntil: l.paid_until,
  tenant: { id: Number(l.tenant_id), name: l.tenant_name, ticker: l.tenant_ticker, emoji: l.tenant_emoji || "", logo: l.tenant_logo || "", owner: l.tenant_owner },
});
const shapeUnit = (u) => ({ id: Number(u.id), label: u.label, building: Number(u.building_id), floor: u.floor, size: u.size, category: u.category, rent: num(u.rent_cents), use: u.use, store: u.store_name, contact: u.contact, note: u.note });

const shapeBuilding = (b) => ({ id: Number(b.id), name: b.name, levels: b.levels, basements: b.basements, note: b.note });

// ---------- rent ----------
// Takes what a lease owes from the store's account. The debt is claimed first, so it can never be charged twice.
async function collect(sql, leaseId) {
  const [l] = await sql`
    WITH x AS (SELECT id, owed_cents FROM biz_mall_leases WHERE id = ${leaseId}::bigint AND status = 'active' AND owed_cents > 0 FOR UPDATE)
    UPDATE biz_mall_leases l SET owed_cents = 0 FROM x WHERE l.id = x.id RETURNING l.*, x.owed_cents AS claimed`;
  if (!l) return { paid: true, cents: 0 };
  const cents = num(l.claimed);
  let moved = null;
  try {
    const [[m], [t], [u]] = await Promise.all([
      sql`SELECT id, name FROM companies WHERE id = ${l.mall_id}`, sql`SELECT id, name FROM companies WHERE id = ${l.tenant_id}`, sql`SELECT label FROM biz_mall_units WHERE id = ${l.unit_id}`]);
    const from = await companyAccount(sql, Number(t.id), t.name), to = await companyAccount(sql, Number(m.id), m.name);
    moved = await transfer(sql, from.id, to.id, cents, { kindOut: "rent", kindIn: "rent", memoOut: `Rent for ${u.label} at ${m.name}`, memoIn: `Rent from ${t.name} (${u.label})` });
  } catch (e) { console.error("mall rent failed", e); }
  if (moved === null) {
    await sql`UPDATE biz_mall_leases SET owed_cents = owed_cents + ${cents}::bigint WHERE id = ${leaseId}::bigint`;
    return { paid: false, cents };
  }
  // the money has moved: a problem writing the history must not look like an unpaid rent
  await sql`WITH u AS (UPDATE biz_mall_leases SET missed = 0, paid_until = next_due_at WHERE id = ${leaseId}::bigint RETURNING id)
            INSERT INTO biz_mall_rent (lease_id, mall_id, cents) SELECT id, ${l.mall_id}::bigint, ${cents}::bigint FROM u`.catch((e) => console.error("mall rent history failed", e));
  return { paid: true, cents };
}

// Every 5 minutes: rent that is due. One statement moves the due date and adds the week, so two runs can't both charge it.
// After a long break (site down, company frozen) only one week is charged.
export async function cron(env) {
  const sql = getDb(env);
  await sql`UPDATE biz_mall_leases l SET status = CASE WHEN l.status = 'active' THEN 'ended' ELSE 'withdrawn' END, ended_at = now(), end_reason = 'A company closed'
             WHERE l.status IN ('active', 'applied', 'offered') AND EXISTS (SELECT 1 FROM companies c WHERE c.id IN (l.mall_id, l.tenant_id) AND c.status <> 'active')`;
  const due = await sql`
    WITH d AS (
      SELECT l.id FROM biz_mall_leases l JOIN companies m ON m.id = l.mall_id JOIN companies t ON t.id = l.tenant_id
       WHERE l.status = 'active' AND l.next_due_at <= now() AND m.frozen_at IS NULL AND t.frozen_at IS NULL ORDER BY l.next_due_at LIMIT 40 FOR UPDATE OF l SKIP LOCKED)
    UPDATE biz_mall_leases l SET
      owed_cents = l.owed_cents + CASE WHEN l.new_rent_from <= l.next_due_at THEN l.new_rent_cents ELSE l.rent_cents END,
      rent_cents = CASE WHEN l.new_rent_from <= l.next_due_at THEN l.new_rent_cents ELSE l.rent_cents END,
      new_rent_cents = CASE WHEN l.new_rent_from <= l.next_due_at THEN NULL ELSE l.new_rent_cents END,
      new_rent_from = CASE WHEN l.new_rent_from <= l.next_due_at THEN NULL ELSE l.new_rent_from END,
      next_due_at = GREATEST(l.next_due_at + make_interval(days => ${RENT_DAYS}::int), now() + make_interval(days => ${RENT_DAYS - 1}::int))
     FROM d WHERE l.id = d.id
    RETURNING l.id, l.mall_id, l.tenant_id, l.owed_cents, (SELECT label FROM biz_mall_units u WHERE u.id = l.unit_id) AS label,
              (SELECT name FROM companies WHERE id = l.mall_id) AS mall, (SELECT name FROM companies WHERE id = l.tenant_id) AS tenant`;
  for (const l of due) {
    const r = await collect(sql, Number(l.id));
    if (r.paid) continue;
    await sql`UPDATE biz_mall_leases SET missed = missed + 1 WHERE id = ${l.id}`;
    await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `Rent is due at ${l.mall}`, `${l.tenant} owes ${dollars(r.cents)} for ${l.label}. Put money in its bank account, then tap Pay now.`, `mallrent-${l.id}`, rentUrl(l.tenant_id));
    await tell(env, sql, await leadsOf(sql, Number(l.mall_id)), `${l.tenant} missed its rent`, `${l.label} owes ${dollars(r.cents)}.`, `mallrent-m-${l.id}`, mallUrl(l.mall_id));
  }
}

// Starts a lease that both sides agreed to: claims the store (one active lease per store), takes the first week, or puts everything back.
async function activate(env, sql, leaseId, from) {
  const [l] = await sql`SELECT l.*, u.label, u.use, m.name AS mall, t.name AS tenant, t.institution FROM biz_mall_leases l JOIN biz_mall_units u ON u.id = l.unit_id
                          JOIN companies m ON m.id = l.mall_id JOIN companies t ON t.id = l.tenant_id WHERE l.id = ${leaseId}::bigint AND l.status = ${from}`;
  if (!l) throw new HttpError(404, "That was already answered.");
  const mallId = Number(l.mall_id), tenantId = Number(l.tenant_id), rent = num(l.rent_cents);
  await loadActive(sql, mallId); await loadActive(sql, tenantId);
  if (l.use !== "lease") throw new HttpError(409, `${l.label} isn't for rent any more.`);
  if (!(await hasLicense(sql, mallId, "mall"))) throw new HttpError(403, `${l.mall} needs an approved Mall license before it can sign new stores.`);
  if (rent > 0) await assertBanked(sql, mallId, l.mall);
  const undo = () => sql`UPDATE biz_mall_leases SET status = ${from}, started_at = NULL, next_due_at = NULL, owed_cents = 0 WHERE id = ${leaseId}::bigint AND status = 'active'`;
  let claimed;
  try {
    claimed = await sql`UPDATE biz_mall_leases SET status = 'active', started_at = now(), next_due_at = now() + make_interval(days => ${RENT_DAYS}::int), owed_cents = ${rent}::bigint
                         WHERE id = ${leaseId}::bigint AND status = ${from} RETURNING id`;
  } catch (e) {
    if (/duplicate key/.test(String(e.message))) throw new HttpError(409, `${l.label} is already taken.`);
    throw e;
  }
  if (!claimed.length) throw new HttpError(409, "That was already answered.");
  let r;
  try { r = await collect(sql, leaseId); } catch (e) { await undo(); throw e; }
  if (!r.paid) { await undo(); throw new HttpError(409, `${l.tenant}'s bank account needs ${dollars(rent)} for the first week of rent.`); }
  await sql`UPDATE biz_mall_leases SET status = 'declined', ended_at = now() WHERE unit_id = ${l.unit_id} AND id <> ${leaseId}::bigint AND status IN ('applied', 'offered')`;
  await logCo(sql, mallId, l.tenant, "store rented", `${l.label} for ${dollars(rent)} a week`);
  await logCo(sql, tenantId, l.mall, "rented a store", `${l.label} for ${dollars(rent)} a week`);
  return l;
}

// ---------- the mall's side ----------
const LEASE_COLS = `l.*, t.name AS tenant_name, t.ticker AS tenant_ticker, t.emoji AS tenant_emoji, t.logo AS tenant_logo, t.owner_name AS tenant_owner`;

// GET /api/biz/mall/:id   (the team members with a mall permission)
export async function view(request, env, ctx, url, params) {
  const { sql, c, id, can, mall, licensed } = await mallGate(request, env, params, "", false);
  const rules = { sizes: SIZES, categories: CATEGORIES, uses: USES, requests: REQUEST_KINDS, maxRent: MAX_RENT, maxUnits: MAX_UNITS, maxBulk: MAX_BULK, maxBuildings: MAX_BUILDINGS, maxLevels: MAX_LEVELS, maxBasements: MAX_BASEMENTS, noticeDays: RENT_NOTICE_DAYS };
  if (!mall) {
    const [l] = await sql`SELECT status, expires_at FROM biz_licenses WHERE company_id = ${id} AND kind = 'mall' ORDER BY id DESC LIMIT 1`;
    return json({ ok: true, on: false, can, rules, industry: c.industry, license: l ? l.status : "none" });
  }
  const [units, leases, requests, posts, [sum], bank, buildings] = await Promise.all([
    sql`SELECT * FROM biz_mall_units WHERE mall_id = ${id} ORDER BY building_id, floor, length(label), label`,
    sql.query(`SELECT ${LEASE_COLS}, l.unit_id FROM biz_mall_leases l JOIN companies t ON t.id = l.tenant_id WHERE l.mall_id = $1 AND l.status IN ('active', 'applied', 'offered') ORDER BY l.id`, [id]),
    sql`SELECT r.*, u.label, t.name AS tenant FROM biz_mall_requests r JOIN biz_mall_leases l ON l.id = r.lease_id JOIN biz_mall_units u ON u.id = l.unit_id JOIN companies t ON t.id = l.tenant_id
         WHERE l.mall_id = ${id} ORDER BY (r.status = 'done'), r.id DESC LIMIT 40`,
    sql`SELECT id, title, body, by_name, created_at FROM biz_mall_posts WHERE mall_id = ${id} ORDER BY id DESC LIMIT 10`,
    sql`SELECT COALESCE(sum(cents), 0)::bigint AS cents FROM biz_mall_rent WHERE mall_id = ${id} AND created_at > now() - interval '30 days'`,
    companyBank(sql, id),
    sql`SELECT * FROM biz_mall_buildings WHERE mall_id = ${id} ORDER BY id`,
  ]);
  const active = leases.filter((l) => l.status === "active");
  return json({
    ok: true, on: true, can, rules, licensed, banked: bank.banked, visibility: c.visibility,
    details: { place: mall.place, hours: mall.hours, about: mall.about, leasing: mall.leasing_open },
    buildings: buildings.map(shapeBuilding),
    units: units.map((u) => {
      const mine = leases.filter((l) => Number(l.unit_id) === Number(u.id)).map(shapeLease);
      return { ...shapeUnit(u), lease: mine.find((l) => l.status === "active") || null, offers: mine.filter((l) => l.status === "offered"), applications: mine.filter((l) => l.status === "applied") };
    }),
    numbers: { units: units.length, taken: units.filter((u) => u.use === "own" || u.use === "guest").length + active.length, free: units.filter((u) => u.use === "lease").length - active.length,
      weekly: active.reduce((s, l) => s + num(l.rent_cents), 0), owed: active.reduce((s, l) => s + num(l.owed_cents), 0), collected30: num(sum.cents) },
    requests: requests.map((r) => ({ id: Number(r.id), kind: r.kind, body: r.body, status: r.status, reply: r.reply, store: r.label, tenant: r.tenant, by: r.by_name, at: r.created_at })),
    posts: posts.map((p) => ({ id: Number(p.id), title: p.title, body: p.body, by: p.by_name, at: p.created_at })),
  });
}

// POST /api/biz/mall/:id/setup { place, hours, about, leasing }   the mall's details (leads)
export async function setup(request, env, ctx, url, params) {
  const { sql, id } = needMall(await mallGate(request, env, params, "lead"), true);
  const body = await readJson(request);
  const place = await opt(sql, body.place, 80, "Where"), hours = await opt(sql, body.hours, 80, "Hours"), about = await opt(sql, body.about, 300, "About");
  const leasing = body.leasing !== false;
  await sql`UPDATE biz_malls SET place = ${place}::text, hours = ${hours}::text, about = ${about}::text, leasing_open = ${leasing}::boolean WHERE company_id = ${id}`;
  return json({ ok: true, message: "Mall details saved." });
}

// POST /api/biz/mall/:id/buildings { id?, name, levels, basements, note }   (leads)
export async function buildingSave(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "lead"), true);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 16, "Building name"), note = await opt(sql, body.note, 120, "Note");
  const levels = int(body.levels), basements = int(body.basements);
  if (!(levels >= 1 && levels <= MAX_LEVELS)) throw new HttpError(400, `A building has 1 to ${MAX_LEVELS} levels.`);
  if (!(basements >= 0 && basements <= MAX_BASEMENTS)) throw new HttpError(400, `A building has up to ${MAX_BASEMENTS} basements.`);
  const dup = (e) => { if (/duplicate key/.test(String(e.message))) throw new HttpError(409, "You already have a building with that name."); throw e; };
  if (body.id) {
    const bid = int(body.id);
    const [out] = await sql`SELECT label FROM biz_mall_units WHERE building_id = ${bid}::bigint AND mall_id = ${id} AND (floor > ${levels}::int OR floor < ${-basements}::int) LIMIT 1`;
    if (out) throw new HttpError(409, `${out.label} is on a level you're taking away. Move or remove its stores first.`);
    const done = await sql`UPDATE biz_mall_buildings SET name = ${name}, levels = ${levels}::int, basements = ${basements}::int, note = ${note} WHERE id = ${bid}::bigint AND mall_id = ${id} RETURNING id`.catch(dup);
    if (!done.length) throw new HttpError(404, "That building isn't in your mall.");
    return json({ ok: true, message: `${name} is saved.` });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_mall_buildings WHERE mall_id = ${id}`;
  if (n >= MAX_BUILDINGS) throw new HttpError(400, `A mall can have ${MAX_BUILDINGS} buildings.`);
  await sql`INSERT INTO biz_mall_buildings (mall_id, name, levels, basements, note) VALUES (${id}::bigint, ${name}, ${levels}::int, ${basements}::int, ${note})`.catch(dup);
  await logCo(sql, id, who.name, "building added", name);
  return json({ ok: true, message: `${name} is added. Now add its stores.` });
}
// POST /api/biz/mall/:id/buildings/:bid/remove   (leads; only an empty building)
export async function buildingRemove(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "lead"));
  const bid = int(params.bid);
  const [b] = await sql`SELECT name, (SELECT count(*) FROM biz_mall_units WHERE building_id = ${bid}::bigint)::int AS n FROM biz_mall_buildings WHERE id = ${bid}::bigint AND mall_id = ${id}`;
  if (!b) throw new HttpError(404, "That building isn't in your mall.");
  if (b.n) throw new HttpError(409, `${b.name} still has ${b.n} ${b.n === 1 ? "store" : "stores"}. Move or remove them first.`);
  await sql`DELETE FROM biz_mall_buildings WHERE id = ${bid}::bigint AND mall_id = ${id}`;
  await logCo(sql, id, who.name, "building removed", b.name);
  return json({ ok: true, message: `${b.name} is removed.` });
}

// POST /api/biz/mall/:id/units { id?, building, floor, label?, size, category, rent, use, store, contact, note, count? }
// Adding: floor may be "all" (count stores on every level). Without a label, stores get numbers like B2-301.
export async function unitSave(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "leasing"), true);
  const body = await readJson(request);
  const [b] = await sql`SELECT * FROM biz_mall_buildings WHERE id = ${int(body.building)}::bigint AND mall_id = ${id}`;
  if (!b) throw new HttpError(400, "Pick a building.");
  const all = !body.id && body.floor === "all", floor = all ? 0 : int(body.floor);
  const floors = all ? levelsOf(b) : [floor];
  if (!all && !levelsOf(b).includes(floor)) throw new HttpError(400, `${b.name} doesn't have that level.`);
  const size = pick(SIZES, body.size, "small"), category = pick(CATEGORIES, body.category, "other"), use = pick(USES, body.use, "lease"), rent = rentOf(body.rent || 0);
  const named = use === "own" || use === "guest";
  const store = named ? await opt(sql, body.store, 40, "Store name") : "", contact = named ? await opt(sql, body.contact, 32, "Who runs it") : "", note = await opt(sql, body.note, 200, "Note");
  if (named && !store) throw new HttpError(400, "Give this store a name.");
  const own = await opt(sql, body.label, 24, "Store number");
  const dup = (e) => { if (/duplicate key/.test(String(e.message))) throw new HttpError(409, "You already have a store with that number."); throw e; };
  if (body.id) {
    const uid = int(body.id);
    if (!own) throw new HttpError(400, "Give this store a number.");
    const [busy] = await sql`SELECT 1 AS x FROM biz_mall_leases WHERE unit_id = ${uid}::bigint AND status = 'active'`;
    if (busy && use !== "lease") throw new HttpError(409, "A company rents this store. End its lease first.");
    const done = await sql`UPDATE biz_mall_units SET building_id = ${b.id}::bigint, label = ${own}, floor = ${floor}::int, size = ${size}, category = ${category}, rent_cents = ${rent}::bigint, use = ${use}, store_name = ${store}, contact = ${contact}, note = ${note}
                            WHERE id = ${uid}::bigint AND mall_id = ${id} RETURNING id`.catch(dup);
    if (!done.length) throw new HttpError(404, "That store isn't in your mall.");
    return json({ ok: true, message: `${own} is saved.` });
  }
  const count = named ? 1 : Math.max(1, int(body.count) || 1);
  if (named && all) throw new HttpError(400, "Pick one level for this store.");
  if (count > MAX_BULK) throw new HttpError(400, `Add up to ${MAX_BULK} stores to a level at a time.`);
  const used = (await sql`SELECT label FROM biz_mall_units WHERE mall_id = ${id}`).map((r) => r.label), total = count * floors.length;
  if (used.length + total > MAX_UNITS) throw new HttpError(400, `A mall can have ${MAX_UNITS} stores.`);
  const rows = own && total === 1 ? [{ label: own, floor }] : floors.flatMap((f) => storeNumbers(b.name, f, count, used).map((label) => ({ label, floor: f })));
  await sql`INSERT INTO biz_mall_units (mall_id, building_id, label, floor, size, category, rent_cents, use, store_name, contact, note)
            SELECT ${id}::bigint, ${b.id}::bigint, x.label, x.floor, ${size}::text, ${category}::text, ${rent}::bigint, ${use}::text, ${store}::text, ${contact}::text, ${note}::text
              FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) x(label text, floor int)`.catch(dup);
  await logCo(sql, id, who.name, "stores added", total > 1 ? `${total} in ${b.name}` : rows[0].label);
  return json({ ok: true, message: total > 1 ? `Added ${total} stores to ${b.name}: ${rows[0].label} to ${rows.at(-1).label}.` : `${rows[0].label} is added.` });
}

// POST /api/biz/mall/:id/units/bulk { building, floor (or "all"), rent?, size?, category?, use? ("lease" | "closed") }
// Changes the free and closed stores of a level or a building at once. Rented stores and stores run by the mall stay as they are.
export async function unitsBulk(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "leasing"), true);
  const body = await readJson(request);
  const all = body.floor === "all", floor = all ? 0 : int(body.floor);
  const rent = body.rent == null ? null : rentOf(body.rent), size = body.size ? pick(SIZES, body.size, null) : null, category = body.category ? pick(CATEGORIES, body.category, null) : null;
  const use = ["lease", "closed"].includes(body.use) ? body.use : null;
  if (rent == null && !size && !category && !use) throw new HttpError(400, "Pick something to change.");
  const done = await sql`UPDATE biz_mall_units u SET rent_cents = COALESCE(${rent}::bigint, u.rent_cents), size = COALESCE(${size}::text, u.size), category = COALESCE(${category}::text, u.category), use = COALESCE(${use}::text, u.use)
     WHERE u.mall_id = ${id} AND u.building_id = ${int(body.building)}::bigint AND (${all}::boolean OR u.floor = ${floor}::int) AND u.use IN ('lease', 'closed')
       AND NOT EXISTS (SELECT 1 FROM biz_mall_leases l WHERE l.unit_id = u.id AND l.status = 'active') RETURNING u.id`;
  if (!done.length) throw new HttpError(404, "There are no free stores there to change.");
  await logCo(sql, id, who.name, "stores changed", `${done.length} at once`);
  return json({ ok: true, message: `Changed ${done.length} ${done.length === 1 ? "store" : "stores"}.` });
}

// POST /api/biz/mall/:id/units/:uid/remove
export async function unitRemove(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "lead"));
  const [u] = await sql`SELECT id, label FROM biz_mall_units WHERE id = ${int(params.uid)}::bigint AND mall_id = ${id}`;
  if (!u) throw new HttpError(404, "That store isn't in your mall.");
  const done = await sql`DELETE FROM biz_mall_units u WHERE u.id = ${u.id} AND NOT EXISTS (SELECT 1 FROM biz_mall_leases l WHERE l.unit_id = u.id AND l.status = 'active') RETURNING id`;
  if (!done.length) throw new HttpError(409, "A company rents this store. End its lease first.");
  await logCo(sql, id, who.name, "store removed", u.label);
  return json({ ok: true, message: `${u.label} is removed.` });
}

// POST /api/biz/mall/:id/units/:uid/offer { company (name or ticker), rent, message }
export async function offer(request, env, ctx, url, params) {
  const { sql, who, c, id } = needMall(await mallGate(request, env, params, "leasing"), true);
  const body = await readJson(request);
  const [u] = await sql`SELECT * FROM biz_mall_units WHERE id = ${int(params.uid)}::bigint AND mall_id = ${id} AND use = 'lease'`;
  if (!u) throw new HttpError(404, "That store isn't for rent.");
  const q = String(body.company || "").trim();
  const [t] = await sql`SELECT * FROM companies WHERE status = 'active' AND (lower(name) = lower(${q}) OR ticker = upper(${q})) ORDER BY (ticker = upper(${q})) DESC LIMIT 1`;
  if (!t || !(await canSee(sql, t, who.xuid))) throw new HttpError(404, "No company with that name or ticker.");
  if (Number(t.id) === id) throw new HttpError(400, "That's this mall. Set the store to \"Run by the mall\" instead.");
  if (t.institution) throw new HttpError(400, "Banks and the government can't rent a store.");
  const rent = rentOf(body.rent), message = await opt(sql, body.message, 200, "Message");
  const r = await sql`INSERT INTO biz_mall_leases (mall_id, unit_id, tenant_id, status, rent_cents, message, by_name)
                      SELECT ${id}::bigint, ${u.id}::bigint, ${t.id}::bigint, 'offered', ${rent}::bigint, ${message}::text, ${who.name}::text
                       WHERE NOT EXISTS (SELECT 1 FROM biz_mall_leases WHERE unit_id = ${u.id}::bigint AND (status = 'active' OR (tenant_id = ${t.id}::bigint AND status IN ('applied', 'offered'))))
                      RETURNING id`;
  if (!r.length) throw new HttpError(409, "That store is taken, or this company already has an offer or application for it.");
  await tell(env, sql, [t.owner_xuid], `${c.name} offers you a store`, `${u.label}, ${dollars(rent)} a week. Accept it in Locations.`, `malloffer-${r[0].id}`, rentUrl(t.id));
  return json({ ok: true, message: `Offer sent to ${t.name}.` });
}

async function myLease(sql, id, lid, side) {
  const [l] = await sql`SELECT l.*, u.label, m.name AS mall, t.name AS tenant, t.owner_xuid AS tenant_xuid FROM biz_mall_leases l JOIN biz_mall_units u ON u.id = l.unit_id JOIN companies m ON m.id = l.mall_id JOIN companies t ON t.id = l.tenant_id
                         WHERE l.id = ${int(lid)}::bigint AND CASE WHEN ${side} = 'mall' THEN l.mall_id ELSE l.tenant_id END = ${id}::bigint`;
  if (!l) throw new HttpError(404, "That store isn't here any more.");
  return l;
}

// POST /api/biz/mall/:id/leases/:lid/decide { accept }   an application (accept or decline) or our own offer (accept: false takes it back)
export async function decide(request, env, ctx, url, params) {
  const { sql, id } = needMall(await mallGate(request, env, params, "leasing"));
  const accept = (await readJson(request)).accept === true;
  const l = await myLease(sql, id, params.lid, "mall");
  if (accept) {
    if (l.status !== "applied") throw new HttpError(409, "That was already answered.");
    await activate(env, sql, Number(l.id), "applied");
    await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `${l.mall} said yes`, `${l.label} is yours. The first week of rent (${dollars(num(l.rent_cents))}) is paid.`, `mallapp-${l.id}`, rentUrl(l.tenant_id));
    return json({ ok: true, message: `${l.tenant} now rents ${l.label}.` });
  }
  const done = await sql`UPDATE biz_mall_leases SET status = CASE WHEN status = 'offered' THEN 'withdrawn' ELSE 'declined' END, ended_at = now() WHERE id = ${l.id} AND status IN ('applied', 'offered') RETURNING status`;
  if (!done.length) throw new HttpError(409, "That was already answered.");
  if (l.status === "applied") await tell(env, sql, [l.tenant_xuid], `${l.mall} said no for ${l.label}`, "You can apply for another store.", `mallapp-${l.id}`, rentUrl(l.tenant_id));
  return json({ ok: true, message: l.status === "offered" ? "Offer taken back." : `Declined ${l.tenant}.` });
}

// POST /api/biz/mall/:id/leases/:lid/rent { rent }   starts after RENT_NOTICE_DAYS, at the next payment
export async function changeRent(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "leasing"));
  const rent = rentOf((await readJson(request)).rent);
  const l = await myLease(sql, id, params.lid, "mall");
  const done = await sql`UPDATE biz_mall_leases SET new_rent_cents = ${rent}::bigint, new_rent_from = now() + make_interval(days => ${RENT_NOTICE_DAYS}::int) WHERE id = ${l.id} AND status = 'active' RETURNING id`;
  if (!done.length) throw new HttpError(409, "That lease has ended.");
  await logCo(sql, id, who.name, "rent changed", `${l.tenant}, ${l.label}: ${dollars(rent)} a week`);
  await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `New rent at ${l.mall}`, `${l.label} will be ${dollars(rent)} a week (now ${dollars(num(l.rent_cents))}), from the first payment at least ${RENT_NOTICE_DAYS} days from today.`, `mallrent-new-${l.id}`, rentUrl(l.tenant_id));
  return json({ ok: true, message: `${l.tenant} was told. The new rent starts with the first payment after ${RENT_NOTICE_DAYS} days.` });
}

// POST /api/biz/mall/:id/leases/:lid/remind   tries to collect, and reminds them if the account is still short
export async function remind(request, env, ctx, url, params) {
  const { sql, id } = needMall(await mallGate(request, env, params, "leasing"));
  const l = await myLease(sql, id, params.lid, "mall");
  if (l.status !== "active" || !(num(l.owed_cents) > 0)) throw new HttpError(409, `${l.tenant} doesn't owe rent.`);
  const r = await collect(sql, Number(l.id));
  if (r.paid) return json({ ok: true, message: `Collected ${dollars(r.cents)} from ${l.tenant}.` });
  await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `Rent reminder from ${l.mall}`, `${l.label} owes ${dollars(r.cents)}. Put money in the company's bank account, then tap Pay now.`, `mallrent-${l.id}`, rentUrl(l.tenant_id));
  return json({ ok: true, message: `${l.tenant}'s account is still short. We sent a reminder.` });
}

// POST /api/biz/mall/:id/leases/:lid/forgive   (leads)
export async function forgive(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "lead"));
  const l = await myLease(sql, id, params.lid, "mall");
  const done = await sql`UPDATE biz_mall_leases SET owed_cents = 0, missed = 0 WHERE id = ${l.id} AND status = 'active' AND owed_cents = ${l.owed_cents} AND owed_cents > 0 RETURNING id`;
  if (!done.length) throw new HttpError(409, "There's nothing to forgive.");
  await logCo(sql, id, who.name, "rent forgiven", `${l.tenant}: ${dollars(num(l.owed_cents))}`);
  await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `${l.mall} cancelled your late rent`, `You no longer owe ${dollars(num(l.owed_cents))} for ${l.label}.`, `mallrent-${l.id}`, rentUrl(l.tenant_id));
  return json({ ok: true, message: `${l.tenant} no longer owes ${dollars(num(l.owed_cents))}.` });
}

// POST /api/biz/mall/:id/leases/:lid/end { reason }   (leads): the unused part of a paid week goes back to the store
export async function endLease(request, env, ctx, url, params) {
  const { sql, who, id } = needMall(await mallGate(request, env, params, "lead"));
  const reason = await opt(sql, (await readJson(request)).reason, 200, "Reason");
  const l = await myLease(sql, id, params.lid, "mall");
  const done = await sql`UPDATE biz_mall_leases SET status = 'ended', ended_at = now(), end_reason = ${reason} WHERE id = ${l.id} AND status = 'active' RETURNING rent_cents, paid_until`;
  if (!done.length) throw new HttpError(409, "That lease has already ended.");
  const back = unusedRent(num(done[0].rent_cents), done[0].paid_until);
  if (back > 0) {
    let moved = null;
    try {
      const from = await companyAccount(sql, id, l.mall), to = await companyAccount(sql, Number(l.tenant_id), l.tenant);
      moved = await transfer(sql, from.id, to.id, back, { kindOut: "refund", kindIn: "refund", memoOut: `Unused rent back to ${l.tenant}`, memoIn: `Unused rent back from ${l.mall}` });
    } catch (e) { console.error("mall refund failed", e); }
    if (moved === null) {
      await sql`UPDATE biz_mall_leases SET status = 'active', ended_at = NULL, end_reason = '' WHERE id = ${l.id}`;
      throw new HttpError(409, `${l.tenant} already paid for this week, so ${dollars(back)} goes back to them. ${l.mall}'s bank account doesn't have that right now.`);
    }
  }
  await logCo(sql, id, who.name, "lease ended", `${l.tenant}, ${l.label}`);
  await tell(env, sql, await leadsOf(sql, Number(l.tenant_id)), `${l.mall} ended your lease`, `${l.label}.${reason ? ` ${reason}` : ""}${back ? ` ${dollars(back)} of unused rent is back in your account.` : ""}`, `malllease-${l.id}`, rentUrl(l.tenant_id));
  return json({ ok: true, message: `${l.label} is free again.${back ? ` ${dollars(back)} of unused rent went back to ${l.tenant}.` : ""}` });
}

// POST /api/biz/mall/:id/announce { title, body }   to every company that rents here
export async function announce(request, env, ctx, url, params) {
  const { sql, who, c, id } = needMall(await mallGate(request, env, params, "mallops"));
  const body = await readJson(request);
  const title = await clean(sql, body.title, 60, "Title"), text = await clean(sql, body.body, 400, "Message");
  const r = await sql`INSERT INTO biz_mall_posts (mall_id, title, body, by_name) SELECT ${id}::bigint, ${title}::text, ${text}::text, ${who.name}::text
                       WHERE (SELECT count(*) FROM biz_mall_posts WHERE mall_id = ${id}::bigint AND created_at > now() - interval '1 day') < ${MAX_ANNOUNCE_DAY}::int RETURNING id`;
  if (!r.length) throw new HttpError(429, `You can send ${MAX_ANNOUNCE_DAY} announcements a day.`);
  const people = await sql`SELECT DISTINCT x.xuid FROM biz_mall_leases l JOIN LATERAL (SELECT owner_xuid AS xuid FROM companies WHERE id = l.tenant_id UNION SELECT xuid FROM company_members WHERE company_id = l.tenant_id AND role = 'cofounder') x ON true
                            WHERE l.mall_id = ${id} AND l.status = 'active'`;
  await tell(env, sql, people.map((p) => p.xuid), `${c.name}: ${title}`, text, `mallpost-${r[0].id}`, "/biz/#/companies");
  return json({ ok: true, message: people.length ? "Sent to your stores." : "Posted. Stores will see it when they move in." });
}

// POST /api/biz/mall/:id/requests/:rid { status: "open" | "working" | "done", reply }
export async function requestUpdate(request, env, ctx, url, params) {
  const { sql, c, id } = needMall(await mallGate(request, env, params, "mallops"));
  const body = await readJson(request);
  const status = ["open", "working", "done"].includes(body.status) ? body.status : "working";
  const reply = await opt(sql, body.reply, 200, "Answer");
  const [r] = await sql`UPDATE biz_mall_requests r SET status = ${status}, reply = CASE WHEN ${reply} = '' THEN r.reply ELSE ${reply} END FROM biz_mall_leases l
                         WHERE r.id = ${int(params.rid)}::bigint AND l.id = r.lease_id AND l.mall_id = ${id} RETURNING r.id, r.kind, r.reply, l.tenant_id`;
  if (!r) throw new HttpError(404, "That request isn't here.");
  const word = { open: "is open again", working: "is being worked on", done: "is done" }[status];
  await tell(env, sql, await leadsOf(sql, Number(r.tenant_id)), `${c.name}: your request ${word}`, r.reply || REQUEST_KINDS[r.kind] || "Request", `mallreq-${r.id}`, rentUrl(r.tenant_id));
  return json({ ok: true, message: "Updated. The store was told." });
}

// ---------- the store's side ----------
// GET /api/biz/mall/renting/:id   what a company rents, its offers, and malls with free stores
export async function renting(request, env, ctx, url, params) {
  const { sql, who, id, isFounder } = await renterGate(request, env, params, false, false);
  const [leases, malls, requests, posts] = await Promise.all([
    sql`SELECT l.*, u.label, u.floor, u.size, g.name AS building, m.name AS mall, m.emoji AS mall_emoji, m.logo AS mall_logo, b.place, b.hours FROM biz_mall_leases l JOIN biz_mall_units u ON u.id = l.unit_id LEFT JOIN biz_mall_buildings g ON g.id = u.building_id JOIN companies m ON m.id = l.mall_id
          JOIN biz_malls b ON b.company_id = l.mall_id WHERE l.tenant_id = ${id} AND l.status IN ('active', 'applied', 'offered') ORDER BY l.id`,
    sql`SELECT c.*, count(*)::int AS free, min(u.rent_cents)::bigint AS low FROM biz_malls b JOIN companies c ON c.id = b.company_id JOIN biz_mall_units u ON u.mall_id = c.id AND u.use = 'lease'
         WHERE b.leasing_open AND c.industry = 'mall' AND c.status = 'active' AND c.frozen_at IS NULL AND c.id <> ${id} AND NOT EXISTS (SELECT 1 FROM biz_mall_leases l WHERE l.unit_id = u.id AND l.status = 'active')
         GROUP BY c.id ORDER BY free DESC LIMIT 20`,
    sql`SELECT r.* FROM biz_mall_requests r JOIN biz_mall_leases l ON l.id = r.lease_id WHERE l.tenant_id = ${id} AND l.status = 'active' ORDER BY r.id DESC LIMIT 20`,
    sql`SELECT p.*, c.name AS mall FROM biz_mall_posts p JOIN companies c ON c.id = p.mall_id WHERE p.created_at > now() - interval '30 days' AND EXISTS (SELECT 1 FROM biz_mall_leases l WHERE l.mall_id = p.mall_id AND l.tenant_id = ${id} AND l.status = 'active') ORDER BY p.id DESC LIMIT 5`,
  ]);
  const seen = [];
  for (const m of malls) if (await canSee(sql, m, who.xuid, who.user) && await hasLicense(sql, m.id, "mall")) seen.push({ id: Number(m.id), name: m.name, emoji: m.emoji || "", logo: m.logo || "", free: m.free, from: num(m.low) });
  return json({ ok: true, isFounder, kinds: REQUEST_KINDS, malls: seen,
    leases: leases.map((l) => ({ id: Number(l.id), status: l.status, label: l.label, floor: [l.building, floorName(l.floor)].filter(Boolean).join(", "), size: SIZES[l.size], rent: num(l.rent_cents), owed: num(l.owed_cents), nextDue: l.next_due_at, message: l.message,
      newRent: l.new_rent_cents == null ? null : num(l.new_rent_cents), newRentFrom: l.new_rent_from, mall: { id: Number(l.mall_id), name: l.mall, emoji: l.mall_emoji || "", logo: l.mall_logo || "", place: l.place, hours: l.hours },
      requests: requests.filter((r) => Number(r.lease_id) === Number(l.id)).map((r) => ({ id: Number(r.id), kind: REQUEST_KINDS[r.kind] || r.kind, body: r.body, status: r.status, reply: r.reply, at: r.created_at })) })),
    posts: posts.map((p) => ({ mall: p.mall, title: p.title, body: p.body, at: p.created_at })) });
}

// POST /api/biz/mall/renting/:id/apply { unit, message }   (Founder): the rent shown now is the rent on the lease
export async function apply(request, env, ctx, url, params) {
  const { sql, who, c, id } = await renterGate(request, env, params, true);
  if (c.institution) throw new HttpError(400, "Banks and the government can't rent a store.");
  const body = await readJson(request);
  const [u] = await sql`SELECT u.*, b.leasing_open FROM biz_mall_units u JOIN biz_malls b ON b.company_id = u.mall_id WHERE u.id = ${int(body.unit)}::bigint AND u.use = 'lease'`;
  if (!u) throw new HttpError(404, "That store isn't for rent.");
  const mallId = Number(u.mall_id), mall = await loadActive(sql, mallId);
  if (!(await canSee(sql, mall, who.xuid, who.user))) throw new HttpError(404, "That store isn't for rent.");
  if (mallId === id) throw new HttpError(400, "That's your own mall.");
  if (!(await hasLicense(sql, mallId, "mall"))) throw new HttpError(409, `${mall.name} can't take new stores until its Mall license is approved.`);
  if (!u.leasing_open) throw new HttpError(409, `${mall.name} isn't taking new stores right now.`);
  if (body.rent != null && Number(body.rent) !== num(u.rent_cents)) throw new HttpError(409, `The rent changed to ${dollars(num(u.rent_cents))} a week. Look again before you apply.`);
  const message = await opt(sql, body.message, 200, "Message");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_mall_leases WHERE tenant_id = ${id} AND status = 'applied'`;
  if (n >= MAX_OPEN_APPS) throw new HttpError(429, `You have ${MAX_OPEN_APPS} applications waiting. Wait for answers first.`);
  const r = await sql`INSERT INTO biz_mall_leases (mall_id, unit_id, tenant_id, status, rent_cents, message, by_name)
                      SELECT ${mallId}::bigint, ${u.id}::bigint, ${id}::bigint, 'applied', ${u.rent_cents}::bigint, ${message}::text, ${who.name}::text
                       WHERE NOT EXISTS (SELECT 1 FROM biz_mall_leases WHERE unit_id = ${u.id}::bigint AND (status = 'active' OR (tenant_id = ${id}::bigint AND status IN ('applied', 'offered')))) RETURNING id`;
  if (!r.length) throw new HttpError(409, "That store is taken, or you already applied for it.");
  await tell(env, sql, await leadsOf(sql, mallId), `${c.name} wants to rent ${u.label}`, `At ${mall.name}, ${dollars(num(u.rent_cents))} a week.`, `mallapp-${r[0].id}`, mallUrl(mallId));
  return json({ ok: true, message: `Sent to ${mall.name}. If they accept, the first week (${dollars(num(u.rent_cents))}) comes from ${c.name}'s bank account.` });
}

// POST /api/biz/mall/renting/:id/answer { lease, accept }   the mall's offer (Founder), or take back our own application (accept: false)
export async function answer(request, env, ctx, url, params) {
  const body = await readJson(request.clone());
  const accept = body.accept === true;
  const { sql, c, id } = await renterGate(request, env, params, accept);
  const l = await myLease(sql, id, body.lease, "tenant");
  if (accept) {
    if (l.status !== "offered") throw new HttpError(409, "That offer isn't open any more.");
    await activate(env, sql, Number(l.id), "offered");
    await tell(env, sql, await leadsOf(sql, Number(l.mall_id)), `${c.name} took ${l.label}`, `They pay ${dollars(num(l.rent_cents))} a week.`, `malloffer-m-${l.id}`, mallUrl(l.mall_id));
    return json({ ok: true, message: `${l.label} at ${l.mall} is yours. The first week of rent is paid.` });
  }
  const done = await sql`UPDATE biz_mall_leases SET status = CASE WHEN status = 'applied' THEN 'withdrawn' ELSE 'declined' END, ended_at = now() WHERE id = ${l.id} AND status IN ('applied', 'offered') RETURNING id`;
  if (!done.length) throw new HttpError(409, "That was already answered.");
  if (l.status === "offered") await tell(env, sql, await leadsOf(sql, Number(l.mall_id)), `${c.name} said no to ${l.label}`, "The store is still free.", `malloffer-m-${l.id}`, mallUrl(l.mall_id));
  return json({ ok: true, message: l.status === "applied" ? "Application taken back." : "Offer declined." });
}

// POST /api/biz/mall/renting/:id/pay { lease }
export async function payNow(request, env, ctx, url, params) {
  const { sql, c, id } = await renterGate(request, env, params);
  const l = await myLease(sql, id, (await readJson(request)).lease, "tenant");
  if (l.status !== "active" || !(num(l.owed_cents) > 0)) throw new HttpError(409, "You don't owe rent here.");
  const r = await collect(sql, Number(l.id));
  if (!r.paid) throw new HttpError(409, `${c.name}'s bank account needs ${dollars(r.cents)}. Put money in it in #Bank > Business (or /bank in game).`);
  return json({ ok: true, message: `Paid ${dollars(r.cents)} to ${l.mall}.` });
}

// POST /api/biz/mall/renting/:id/leave { lease }   (Founder): ends now; the paid week isn't given back
export async function leave(request, env, ctx, url, params) {
  const { sql, who, c, id } = await renterGate(request, env, params, true);
  const l = await myLease(sql, id, (await readJson(request)).lease, "tenant");
  if (num(l.owed_cents) > 0) throw new HttpError(409, `Pay the ${dollars(num(l.owed_cents))} you owe first.`);
  const done = await sql`UPDATE biz_mall_leases SET status = 'ended', ended_at = now(), end_reason = 'The store moved out' WHERE id = ${l.id} AND status = 'active' AND owed_cents = 0 RETURNING id`;
  if (!done.length) throw new HttpError(409, "That lease has already ended, or rent just came due.");
  await logCo(sql, id, who.name, "moved out", `${l.label} at ${l.mall}`);
  await tell(env, sql, await leadsOf(sql, Number(l.mall_id)), `${c.name} moved out`, `${l.label} is free again.`, `malllease-m-${l.id}`, mallUrl(l.mall_id));
  return json({ ok: true, message: `You moved out of ${l.label}. No more rent is taken.` });
}

// POST /api/biz/mall/renting/:id/request { lease, kind, body }
export async function requestAdd(request, env, ctx, url, params) {
  const { sql, who, c, id } = await renterGate(request, env, params);
  const body = await readJson(request);
  const l = await myLease(sql, id, body.lease, "tenant");
  if (l.status !== "active") throw new HttpError(409, "You don't rent that store.");
  const kind = pick(REQUEST_KINDS, body.kind, "other"), text = await clean(sql, body.body, 300, "Request");
  const r = await sql`INSERT INTO biz_mall_requests (lease_id, kind, body, by_name) SELECT ${l.id}::bigint, ${kind}::text, ${text}::text, ${who.name}::text
                       WHERE (SELECT count(*) FROM biz_mall_requests WHERE lease_id = ${l.id}::bigint AND status <> 'done') < ${MAX_OPEN_REQUESTS}::int RETURNING id`;
  if (!r.length) throw new HttpError(429, `You have ${MAX_OPEN_REQUESTS} open requests. Wait for the mall to answer.`);
  await tell(env, sql, await leadsOf(sql, Number(l.mall_id)), `${c.name} needs something: ${REQUEST_KINDS[kind]}`, `${l.label}: ${text}`, `mallreq-m-${r[0].id}`, mallUrl(l.mall_id));
  return json({ ok: true, message: `Sent to ${l.mall}.` });
}

// GET /api/biz/mall/:id/public   the store directory on the company page
export async function publicView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, int(params.id)), id = Number(c.id);
  if (!(await canSee(sql, c, who.xuid, who.user))) throw new HttpError(404, "That company isn't on the market.");
  const [mall] = await sql`SELECT * FROM biz_malls WHERE company_id = ${id}`;
  const licensed = Boolean(mall) && c.industry === "mall" && await hasLicense(sql, id, "mall");
  const [rented] = mall && !licensed ? await sql`SELECT 1 AS x FROM biz_mall_leases WHERE mall_id = ${id} AND status = 'active' LIMIT 1` : [];
  if (!licensed && !rented) return json({ ok: true, on: false });
  const buildings = await sql`SELECT * FROM biz_mall_buildings WHERE mall_id = ${id} ORDER BY id`;
  const units = await sql`SELECT u.*, t.id AS tid, t.name AS tname, t.emoji AS temoji, t.logo AS tlogo, t.visibility AS tvis FROM biz_mall_units u LEFT JOIN biz_mall_leases l ON l.unit_id = u.id AND l.status = 'active' LEFT JOIN companies t ON t.id = l.tenant_id
                           WHERE u.mall_id = ${id} AND u.use <> 'closed' ORDER BY u.building_id, u.floor, length(u.label), u.label`;
  const mine = who.xuid && licensed && mall.leasing_open ? await sql`SELECT id, name, ticker FROM companies WHERE owner_xuid = ${who.xuid} AND status = 'active' AND institution IS NULL AND id <> ${id} ORDER BY id` : [];
  return json({ ok: true, on: true, place: mall.place, hours: mall.hours, about: mall.about, leasing: licensed && mall.leasing_open, buildings: buildings.map((b) => ({ ...shapeBuilding(b), note: undefined })), mine: mine.map((m) => ({ id: Number(m.id), name: m.name, ticker: m.ticker })),
    units: units.map((u) => ({ id: Number(u.id), label: u.label, building: Number(u.building_id), floor: u.floor, size: SIZES[u.size], category: CATEGORIES[u.category], free: u.use === "lease" && !u.tid, rent: u.use === "lease" && !u.tid ? num(u.rent_cents) : null,
      store: u.tid ? { id: u.tvis === "public" ? Number(u.tid) : null, name: u.tname, emoji: u.temoji || "", logo: u.tlogo || "" } : u.use === "lease" ? null : { id: null, name: u.store_name, emoji: "", logo: "" } })) });
}

export const routes = [
  ["GET", "/api/biz/mall/renting/:id", renting],
  ["POST", "/api/biz/mall/renting/:id/apply", apply],
  ["POST", "/api/biz/mall/renting/:id/answer", answer],
  ["POST", "/api/biz/mall/renting/:id/pay", payNow],
  ["POST", "/api/biz/mall/renting/:id/leave", leave],
  ["POST", "/api/biz/mall/renting/:id/request", requestAdd],
  ["GET", "/api/biz/mall/:id", view],
  ["GET", "/api/biz/mall/:id/public", publicView],
  ["POST", "/api/biz/mall/:id/setup", setup],
  ["POST", "/api/biz/mall/:id/buildings", buildingSave],
  ["POST", "/api/biz/mall/:id/buildings/:bid/remove", buildingRemove],
  ["POST", "/api/biz/mall/:id/units", unitSave],
  ["POST", "/api/biz/mall/:id/units/bulk", unitsBulk],
  ["POST", "/api/biz/mall/:id/units/:uid/remove", unitRemove],
  ["POST", "/api/biz/mall/:id/units/:uid/offer", offer],
  ["POST", "/api/biz/mall/:id/leases/:lid/decide", decide],
  ["POST", "/api/biz/mall/:id/leases/:lid/rent", changeRent],
  ["POST", "/api/biz/mall/:id/leases/:lid/remind", remind],
  ["POST", "/api/biz/mall/:id/leases/:lid/forgive", forgive],
  ["POST", "/api/biz/mall/:id/leases/:lid/end", endLease],
  ["POST", "/api/biz/mall/:id/announce", announce],
  ["POST", "/api/biz/mall/:id/requests/:rid", requestUpdate],
];
