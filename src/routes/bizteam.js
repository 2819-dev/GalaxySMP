// Galaxy Business team tools: job roles with permissions, shifts and time off, bonuses, raises and performance reviews,
// employment history for player profiles, and referral hiring.
//
// Money rules (same as the rest of Galaxy Business):
//  * Money is only ever taken from a player through debit() (the game server decides). If the server is offline the action does not happen.
//  * Money paid to a player goes through the rewards queue, which is delivered even when the server is offline.
//  * A step that follows a debit and fails gives the money back. Every shared change is one statement guarded by what was read.
//  * Money leaving a company (bonus, raise, referral funding) is Founder only. Job roles never grant it.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { queueReward, sendRewards } from "./rewards.js";
import { notify } from "./notify.js";
import { me, linked, clean, loadActive, roleOf, canSee, debit, pay, dollars, bizTier } from "./stocks.js";
import { MAX_WAGE, BIZ_TIERS } from "../../public/js/stock-math.js";
import { JOB_ROLES, PERMS, CUSTOM_PERMS, MAX_CUSTOM_ROLES, permsFor, ACCOUNTANT_INVOICE_CAP, MAX_BONUS, MAX_REFERRAL_BONUS, REFERRAL_HOLD_DAYS, MAX_SHIFTS, MAX_TIMEOFF_DAYS } from "../../public/js/biz-roles.js";

const DAY = 864e5;
const MAX_SESSION_HOURS = 12;          // a forgotten clock-in stops counting (and is closed) after this long
const MAX_OPEN_REFERRALS = 5;
const REFERRAL_OPEN_DAYS = 30;

// ---------- small helpers ----------
async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
  await sql`DELETE FROM company_log WHERE company_id = ${id}::bigint AND id < (SELECT id FROM company_log WHERE company_id = ${id}::bigint ORDER BY id DESC OFFSET 200::int LIMIT 1)`;
}
// Tell players about something (the bell inbox and Web Push). Best effort: a failed notification never breaks the action.
export async function tell(env, sql, xuids, title, body, tag, url = "/biz/", kind = "business") {
  try {
    const list = [...new Set((Array.isArray(xuids) ? xuids : [xuids]).filter(Boolean))];
    if (!list.length) return;
    const rows = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${list}::text[])`;
    const ids = rows.map((r) => Number(r.id));
    if (ids.length) await notify(env, ids, kind, { title, body, url, tag });
  } catch (e) { console.error("business notification failed", e); }
}
const onlyText = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");

// Everything about who someone is inside one company.
// Job roles are the built-in ones (JOB_ROLES) and the ones the Founder made (company_roles, stored on the employee as "c<id>").
async function customRoles(sql, companyId) {
  return (await sql`SELECT id, name, perms FROM company_roles WHERE company_id = ${Number(companyId)}::bigint ORDER BY id`)
    .map((r) => ({ key: `c${r.id}`, id: Number(r.id), name: r.name, perms: (Array.isArray(r.perms) ? r.perms : []).filter((p) => CUSTOM_PERMS.includes(p)) }));
}
const isRole = (key, custom) => Object.hasOwn(JOB_ROLES, key) || custom.some((r) => r.key === key);
const roleNameOf = (key, custom) => (Object.hasOwn(JOB_ROLES, key) ? JOB_ROLES[key].name : custom.find((r) => r.key === key)?.name || "");
async function jobRoleOf(sql, companyId, xuid) {
  const none = { key: "", name: "", perms: null };
  if (!xuid) return none;
  const [e] = await sql`SELECT job_role FROM company_employees WHERE company_id = ${Number(companyId)}::bigint AND xuid = ${xuid}::text`;
  if (!e?.job_role) return none;
  if (Object.hasOwn(JOB_ROLES, e.job_role)) return { key: e.job_role, name: JOB_ROLES[e.job_role].name, perms: null };
  return (await customRoles(sql, companyId)).find((r) => r.key === e.job_role) || none;
}
export async function permsOf(sql, c, xuid) {
  const role = await roleOf(sql, c, xuid);
  if (!role) return { role: null, jobRole: "", jobRoleName: "", perms: new Set() };
  const j = role === "founder" ? { key: "", name: "", perms: null } : await jobRoleOf(sql, c.id, xuid);
  return { role, jobRole: j.key, jobRoleName: j.name, perms: permsFor(role, j.key, j.perms) };
}
// Signed in, linked, and part of the company. perm: the permission this call needs (or null for any member).
async function gate(request, env, params, perm = null) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const c = await loadActive(sql, Number(params.id));
  const p = await permsOf(sql, c, who.xuid);
  if (!p.role) throw new HttpError(403, "Only people who work for or own part of this company can do that.");
  if (perm && !p.perms.has(perm)) throw new HttpError(403, p.role === "employee" ? "Your job role can't do that." : "You can't do that here.");
  return { sql, who, c, ...p, isFounder: p.role === "founder" };
}
const founderGate = async (request, env, params) => {
  const x = await gate(request, env, params);
  if (!x.isFounder) throw new HttpError(403, "Only the Founder can do that. It moves the Founder's money.");
  return x;
};
async function employee(sql, c, name) {
  const [e] = await sql`SELECT xuid, name, title, wage_cents, job_role, hired_at FROM company_employees WHERE company_id = ${Number(c.id)}::bigint AND lower(name) = lower(${String(name || "").trim()}::text)`;
  if (!e) throw new HttpError(404, "That person isn't an employee here.");
  return e;
}
async function findPlayer(sql, name) {
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${String(name || "").trim()}::text) LIMIT 1`;
  if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
  return p;
}
const whole = (v) => Math.floor(Number(v));
const today = () => new Date().toISOString().slice(0, 10);
const isoDay = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
function parseDay(v, label) {
  const s = String(v || "");
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new HttpError(400, `${label}: pick a date.`);
  return s;
}
function parseTime(v, label) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ""));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new HttpError(400, `${label}: use a time like 09:00.`);
  return Number(m[1]) * 60 + Number(m[2]);
}
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export function weekStart(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return new Date(x.getTime() - ((x.getUTCDay() + 6) % 7) * DAY);   // Monday 00:00 UTC
}
// Hours on the clock this week from a list of sessions {xuid, in_at, out_at}
export function hoursThisWeek(sessions, now = new Date()) {
  const ws = weekStart(now).getTime(), we = ws + 7 * DAY, out = new Map();
  for (const s of sessions) {
    const a = new Date(s.in_at).getTime();
    const end = s.out_at ? new Date(s.out_at).getTime() : Math.min(now.getTime(), a + MAX_SESSION_HOURS * 3600e3);
    const ms = Math.max(0, Math.min(end, we) - Math.max(a, ws));
    out.set(s.xuid, (out.get(s.xuid) || 0) + ms);
  }
  return new Map([...out].map(([k, ms]) => [k, Math.round((ms / 3600e3) * 10) / 10]));
}

// ---------- history hooks (called by the hire / fire / leave code) ----------
export async function recordHire(sql, { companyId, xuid, name, title }) {
  await sql`INSERT INTO company_employment_history (company_id, xuid, name, title) VALUES (${Number(companyId)}::bigint, ${xuid}::text, ${name}::text, ${title}::text)
            ON CONFLICT (company_id, xuid) WHERE ended_at IS NULL DO UPDATE SET title = EXCLUDED.title, name = EXCLUDED.name`;
}
// Someone stopped working here (fired, left, company dissolved): closes their history, clock, schedule and time off, and cancels referral bonuses still on hold (the Founder gets the money back).
export async function onLeave(env, sql, c, xuid, reason) {
  const id = Number(c.id);
  await sql`UPDATE company_employment_history SET ended_at = now(), end_reason = ${reason}::text WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND ended_at IS NULL`;
  await sql`UPDATE company_clock SET out_at = now() WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND out_at IS NULL`;
  await sql`DELETE FROM company_shifts WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text`;
  await sql`UPDATE company_timeoff SET status = 'cancelled' WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND status IN ('pending', 'approved')`;
  const held = await sql`UPDATE company_referrals SET status = 'cancelled' WHERE company_id = ${id}::bigint AND referee_xuid = ${xuid}::text AND status = 'held' RETURNING id, bonus_cents, referee_name`;
  for (const r of held) await refundFounder(env, sql, c, Number(r.bonus_cents), `referral bonus for ${r.referee_name} (they left early)`);
}
export async function onCompanyEnd(env, sql, c, reason = "dissolved") {
  await sql`UPDATE company_employment_history SET ended_at = now(), end_reason = ${reason}::text WHERE company_id = ${Number(c.id)}::bigint AND ended_at IS NULL`;
  const held = await sql`UPDATE company_referrals SET status = 'cancelled' WHERE company_id = ${Number(c.id)}::bigint AND status IN ('held', 'open') RETURNING bonus_cents, status, referee_name`;
  for (const r of held) if (Number(r.bonus_cents) > 0) await refundFounder(env, sql, c, Number(r.bonus_cents), `referral bonus for ${r.referee_name} (company closed)`);
}
async function refundFounder(env, sql, c, cents, what) {
  if (!(cents > 0)) return;
  const [co] = await sql`SELECT owner_xuid, owner_name, ticker FROM companies WHERE id = ${Number(c.id)}::bigint`;
  await pay(env, sql, co.owner_xuid, co.owner_name, cents, `Business: refund of ${what} at ${co.ticker}`);
  await logCo(sql, Number(c.id), "System", "refund", `${dollars(cents)}: ${what}`);
}

// ---------- public profile: where a player works ----------
export async function workFor(sql, xuid) {
  const rows = await sql`SELECT h.title, h.started_at, h.ended_at, c.id, c.name, c.ticker, c.emoji, c.status
                           FROM company_employment_history h JOIN companies c ON c.id = h.company_id
                          WHERE h.xuid = ${xuid}::text AND c.visibility = 'public' ORDER BY h.started_at DESC LIMIT 20`;
  const mk = (r) => ({ id: Number(r.id), company: r.name, ticker: r.ticker, emoji: r.emoji || "", title: r.title, from: r.started_at, to: r.ended_at });
  const now = rows.filter((r) => !r.ended_at && r.status === "active").map(mk);
  const past = rows.filter((r) => r.ended_at || r.status !== "active").map(mk).slice(0, 8);
  return { current: now, past };
}

// ---------- GET /api/biz/team/:id : the team view for the company ----------
async function mineFor(sql, c, xuid, now = new Date()) {
  const id = Number(c.id);
  const [e] = await sql`SELECT title, wage_cents, job_role, hired_at FROM company_employees WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text`;
  if (!e) return null;
  const ws = weekStart(now).toISOString();
  const [shifts, timeoff, sessions, events, reviews, clock] = await Promise.all([
    sql`SELECT day, start_min, end_min FROM company_shifts WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text ORDER BY day, start_min`,
    sql`SELECT id, from_day, to_day, note, status, decided_by FROM company_timeoff WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text ORDER BY id DESC LIMIT 12`,
    sql`SELECT xuid, in_at, out_at FROM company_clock WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND (out_at IS NULL OR out_at >= ${ws}::timestamptz)`,
    sql`SELECT kind, cents, from_cents, to_cents, note, created_at FROM company_pay_events WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND status = 'done' ORDER BY id DESC LIMIT 20`,
    sql`SELECT rating, note, by_name, created_at FROM company_perf_reviews WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text ORDER BY id DESC LIMIT 10`,
    sql`SELECT in_at FROM company_clock WHERE company_id = ${id}::bigint AND xuid = ${xuid}::text AND out_at IS NULL`,
  ]);
  const hrs = hoursThisWeek(sessions, now).get(xuid) || 0;
  const j = await jobRoleOf(sql, id, xuid);
  return {
    title: e.title, jobRole: j.key, jobRoleName: j.name, wage: Number(e.wage_cents), since: e.hired_at,
    onClock: clock[0] ? clock[0].in_at : null, hoursWeek: hrs,
    shifts: shifts.map((s) => ({ day: s.day, start: hhmm(s.start_min), end: hhmm(s.end_min) })),
    timeoff: timeoff.map((t) => ({ id: Number(t.id), from: isoDay(t.from_day), to: isoDay(t.to_day), note: t.note, status: t.status, by: t.decided_by || "" })),
    pay: events.map((v) => ({ kind: v.kind, cents: Number(v.cents), from: v.from_cents == null ? null : Number(v.from_cents), to: v.to_cents == null ? null : Number(v.to_cents), note: v.note, at: v.created_at })),
    reviews: reviews.map((r) => ({ rating: r.rating, note: r.note, by: r.by_name, at: r.created_at })),
  };
}

export async function teamView(request, env, ctx, url, params) {
  const x = await gate(request, env, params);
  const { sql, c, who, perms } = x, id = Number(c.id);
  const lead = ["schedule", "timeoff", "roles", "reviews"].some((p) => perms.has(p));
  const custom = await customRoles(sql, id);
  const out = {
    ok: true,
    me: { role: x.role, jobRole: x.jobRole, jobRoleName: x.jobRoleName, perms: [...perms], isFounder: x.isFounder },
    company: { id, name: c.name, ticker: c.ticker, emoji: c.emoji || "" },
    roles: Object.fromEntries([...Object.entries(JOB_ROLES).map(([k, v]) => [k, v.name]), ...custom.map((r) => [r.key, r.name])]),
    customRoles: custom, maxCustomRoles: MAX_CUSTOM_ROLES,
    limits: { maxShifts: MAX_SHIFTS, maxBonus: MAX_BONUS, maxWage: MAX_WAGE, maxReferral: MAX_REFERRAL_BONUS, holdDays: REFERRAL_HOLD_DAYS, maxTimeoffDays: MAX_TIMEOFF_DAYS },
    week: weekStart().toISOString().slice(0, 10), today: today(),
    mine: await mineFor(sql, c, who.xuid),
    people: null,
  };
  if (!lead) return json(out);
  const ws = weekStart().toISOString();
  const [emps, shifts, sessions, timeoff, reviews, events] = await Promise.all([
    sql`SELECT xuid, name, title, wage_cents, job_role, hired_at FROM company_employees WHERE company_id = ${id}::bigint ORDER BY hired_at`,
    sql`SELECT xuid, day, start_min, end_min FROM company_shifts WHERE company_id = ${id}::bigint ORDER BY day, start_min`,
    sql`SELECT xuid, in_at, out_at FROM company_clock WHERE company_id = ${id}::bigint AND (out_at IS NULL OR out_at >= ${ws}::timestamptz)`,
    perms.has("timeoff") || perms.has("schedule") ? sql`SELECT id, xuid, name, from_day, to_day, note, status FROM company_timeoff WHERE company_id = ${id}::bigint AND (status = 'pending' OR (status = 'approved' AND to_day >= current_date - 7)) ORDER BY from_day LIMIT 100` : [],
    perms.has("reviews") ? sql`SELECT id, xuid, name, rating, note, by_name, created_at FROM company_perf_reviews WHERE company_id = ${id}::bigint ORDER BY id DESC LIMIT 60` : [],
    x.isFounder ? sql`SELECT id, name, kind, cents, from_cents, to_cents, note, by_name, created_at FROM company_pay_events WHERE company_id = ${id}::bigint AND status = 'done' ORDER BY id DESC LIMIT 40` : [],
  ]);
  const hrs = hoursThisWeek(sessions);
  const seeWage = x.isFounder || x.role === "cofounder";
  out.people = emps.map((e) => ({
    name: e.name, title: e.title, jobRole: isRole(e.job_role, custom) ? e.job_role : "", since: e.hired_at, wage: seeWage ? Number(e.wage_cents) : null,
    onClock: sessions.find((s) => s.xuid === e.xuid && !s.out_at)?.in_at || null, hoursWeek: hrs.get(e.xuid) || 0,
    shifts: shifts.filter((s) => s.xuid === e.xuid).map((s) => ({ day: s.day, start: hhmm(s.start_min), end: hhmm(s.end_min) })),
  }));
  out.timeoff = timeoff.map((t) => ({ id: Number(t.id), name: t.name, from: isoDay(t.from_day), to: isoDay(t.to_day), note: t.note, status: t.status }));
  out.reviews = perms.has("reviews") ? reviews.map((r) => ({ id: Number(r.id), name: r.name, rating: r.rating, note: r.note, by: r.by_name, at: r.created_at })) : null;
  out.payEvents = x.isFounder ? events.map((v) => ({ id: Number(v.id), name: v.name, kind: v.kind, cents: Number(v.cents), from: v.from_cents == null ? null : Number(v.from_cents), to: v.to_cents == null ? null : Number(v.to_cents), note: v.note, by: v.by_name, at: v.created_at })) : null;
  return json(out);
}

// GET /api/biz/my-jobs : every company the signed-in player works at
export async function myJobs(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const cos = await sql`SELECT c.id, c.name, c.ticker, c.emoji, c.visibility FROM company_employees e JOIN companies c ON c.id = e.company_id AND c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' WHERE e.xuid = ${who.xuid}::text ORDER BY e.hired_at`;
  const jobs = [];
  for (const c of cos) jobs.push({ company: { id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "", visibility: c.visibility }, ...(await mineFor(sql, c, who.xuid)) });
  return json({ ok: true, today: today(), week: weekStart().toISOString().slice(0, 10), jobs });
}

// ---------- roles ----------
// POST /api/biz/team/:id/role { name, role }  role "" clears it.   (Founder, or a Co-Founder, never for the Founder)
export async function setRole(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params, "roles");
  await rateLimit(env, "POLL_LIMITER", `bzrole:${who.user.id}`);
  const body = await readJson(request);
  const role = String(body.role || "");
  const custom = await customRoles(sql, c.id);
  if (role && !isRole(role, custom)) throw new HttpError(400, "Pick a role from the list.");
  const roleName = roleNameOf(role, custom);
  const e = await employee(sql, c, body.name);
  if (e.xuid === c.owner_xuid) throw new HttpError(400, "The Founder's role can't be changed.");
  const done = await sql`UPDATE company_employees SET job_role = ${role}::text WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text AND xuid <> ${c.owner_xuid}::text RETURNING xuid`;
  if (!done.length) throw new HttpError(404, "That person isn't an employee here.");
  await logCo(sql, Number(c.id), who.name, "job role", `${e.name}: ${role ? roleName : "none"}`);
  await tell(env, sql, e.xuid, `${c.name}: your role changed`, role ? `You are now ${roleName} at ${c.name}.` : `You no longer have a job role at ${c.name}.`, `bz-role-${c.id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: role ? `${e.name} is now ${roleName}.` : `${e.name} no longer has a job role.` });
}

// POST /api/biz/team/:id/roles { id?, name, perms: [...] }   (Founder): make or change a role of your own
export async function saveCustomRole(request, env, ctx, url, params) {
  const { sql, who, c, isFounder } = await gate(request, env, params);
  if (!isFounder) throw new HttpError(403, "Only the Founder can make roles.");
  await rateLimit(env, "POLL_LIMITER", `bzrole:${who.user.id}`);
  const body = await readJson(request), id = Number(c.id);
  const name = await clean(sql, body.name, 24, "Role name");
  if (name.length < 2) throw new HttpError(400, "Give the role a name.");
  const perms = CUSTOM_PERMS.filter((p) => Array.isArray(body.perms) && body.perms.includes(p));
  if (!perms.length) throw new HttpError(400, "Pick at least one thing this role can do.");
  const custom = await customRoles(sql, id), rid = Math.floor(Number(body.id) || 0);
  if ([...Object.values(JOB_ROLES).map((r) => ({ name: r.name })), ...custom.filter((r) => r.id !== rid)].some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "There's already a role with that name.");
  if (rid) {
    const done = await sql`UPDATE company_roles SET name = ${name}::text, perms = ${JSON.stringify(perms)}::jsonb WHERE id = ${rid}::bigint AND company_id = ${id}::bigint RETURNING id`;
    if (!done.length) throw new HttpError(404, "That role isn't here any more.");
  } else {
    if (custom.length >= MAX_CUSTOM_ROLES) throw new HttpError(400, `A company can have ${MAX_CUSTOM_ROLES} roles of its own.`);
    await sql`INSERT INTO company_roles (company_id, name, perms) VALUES (${id}::bigint, ${name}::text, ${JSON.stringify(perms)}::jsonb)`;
  }
  await logCo(sql, id, who.name, rid ? "role changed" : "role made", `${name}: ${perms.map((p) => PERMS[p]).join(", ")}`.slice(0, 200));
  return json({ ok: true, message: rid ? `${name} is saved.` : `${name} is ready. Give it to someone under People.` });
}
// POST /api/biz/team/:id/roles/remove { id }   (Founder): people with this role keep their job but lose the role
export async function removeCustomRole(request, env, ctx, url, params) {
  const { sql, who, c, isFounder } = await gate(request, env, params);
  if (!isFounder) throw new HttpError(403, "Only the Founder can remove roles.");
  const id = Number(c.id), rid = Math.floor(Number((await readJson(request)).id) || 0);
  const [r] = await sql`WITH d AS (DELETE FROM company_roles WHERE id = ${rid}::bigint AND company_id = ${id}::bigint RETURNING id, name),
                             u AS (UPDATE company_employees SET job_role = '' WHERE company_id = ${id}::bigint AND job_role = (SELECT 'c' || id FROM d) RETURNING 1)
                        SELECT name FROM d`;
  if (!r) throw new HttpError(404, "That role isn't here any more.");
  await logCo(sql, id, who.name, "role removed", r.name);
  return json({ ok: true, message: `${r.name} is removed.` });
}

// ---------- the clock ----------
// POST /api/biz/team/:id/clock { action: "in" | "out" }   (employees)
export async function clock(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bzclock:${who.user.id}`);
  const body = await readJson(request);
  const id = Number(c.id);
  const [e] = await sql`SELECT 1 AS x FROM company_employees WHERE company_id = ${id}::bigint AND xuid = ${who.xuid}::text`;
  if (!e) throw new HttpError(403, "Only employees clock in. The Founder isn't on the payroll.");
  if (body.action === "out") {
    const done = await sql`UPDATE company_clock SET out_at = now() WHERE company_id = ${id}::bigint AND xuid = ${who.xuid}::text AND out_at IS NULL RETURNING in_at`;
    if (!done.length) throw new HttpError(409, "You're not clocked in.");
    return json({ ok: true, message: "Clocked out. Nice work." });
  }
  const done = await sql`INSERT INTO company_clock (company_id, xuid) VALUES (${id}::bigint, ${who.xuid}::text) ON CONFLICT (company_id, xuid) WHERE out_at IS NULL DO NOTHING RETURNING id`;
  if (!done.length) throw new HttpError(409, "You're already clocked in.");
  return json({ ok: true, message: "Clocked in." });
}

// ---------- schedule ----------
// POST /api/biz/team/:id/schedule { name, shifts: [{ day: 0-6 (Mon-Sun), start: "09:00", end: "17:00" }] }  replaces that person's week (Founder / Manager)
export async function setSchedule(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params, "schedule");
  await rateLimit(env, "POLL_LIMITER", `bzsched:${who.user.id}`);
  const body = await readJson(request);
  const e = await employee(sql, c, body.name);
  const list = Array.isArray(body.shifts) ? body.shifts : [];
  if (list.length > MAX_SHIFTS) throw new HttpError(400, `A person can have up to ${MAX_SHIFTS} shifts.`);
  const rows = list.map((s) => {
    const day = whole(s.day);
    if (!(day >= 0 && day <= 6)) throw new HttpError(400, "Pick a day of the week.");
    const a = parseTime(s.start, "Start"), b = parseTime(s.end, "End");
    if (b <= a) throw new HttpError(400, "A shift must end after it starts.");
    if (b - a > 16 * 60) throw new HttpError(400, "A shift can be up to 16 hours.");
    return [day, a, b];
  });
  const seen = new Set();
  for (const r of rows) { const k = `${r[0]}-${r[1]}`; if (seen.has(k)) throw new HttpError(400, "Two shifts start at the same time on the same day."); seen.add(k); }
  await sql`WITH gone AS (DELETE FROM company_shifts WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text)
            INSERT INTO company_shifts (company_id, xuid, day, start_min, end_min)
            SELECT ${Number(c.id)}::bigint, ${e.xuid}::text, t.d, t.s, t.e FROM unnest(${rows.map((r) => r[0])}::int[], ${rows.map((r) => r[1])}::int[], ${rows.map((r) => r[2])}::int[]) AS t(d, s, e)
            ON CONFLICT DO NOTHING`;
  await logCo(sql, Number(c.id), who.name, "schedule", `${e.name}: ${rows.length} shift${rows.length === 1 ? "" : "s"}`);
  await tell(env, sql, e.xuid, `${c.name}: your schedule changed`, rows.length ? `You have ${rows.length} shift${rows.length === 1 ? "" : "s"} a week now.` : "You have no set shifts now.", `bz-sched-${c.id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: `Schedule saved for ${e.name}.` });
}

// ---------- time off ----------
// POST /api/biz/team/:id/timeoff { from, to, note }   (employee asks)
export async function timeoffAsk(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bztimeoff:${who.user.id}`);
  const body = await readJson(request);
  const [e] = await sql`SELECT name FROM company_employees WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text`;
  if (!e) throw new HttpError(403, "Only employees can ask for time off.");
  const from = parseDay(body.from, "From"), to = parseDay(body.to, "To");
  if (to < from) throw new HttpError(400, "The last day can't be before the first day.");
  if (from < today()) throw new HttpError(400, "Time off has to start today or later.");
  const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / DAY + 1;
  if (days > MAX_TIMEOFF_DAYS) throw new HttpError(400, `Time off can be up to ${MAX_TIMEOFF_DAYS} days at a time.`);
  if ((new Date(`${from}T00:00:00Z`) - Date.now()) / DAY > 180) throw new HttpError(400, "Time off can be booked up to 6 months ahead.");
  const note = await onlyText(sql, body.note, 120, "Note");
  const r = await sql`INSERT INTO company_timeoff (company_id, xuid, name, from_day, to_day, note)
                      SELECT ${Number(c.id)}::bigint, ${who.xuid}::text, ${e.name}::text, ${from}::date, ${to}::date, ${note}::text
                       WHERE (SELECT count(*) FROM company_timeoff WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text AND status = 'pending') < 5
                         AND NOT EXISTS (SELECT 1 FROM company_timeoff WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text AND status IN ('pending', 'approved') AND from_day <= ${to}::date AND to_day >= ${from}::date)
                      RETURNING id`;
  if (!r.length) throw new HttpError(409, "You already have time off asked for, or approved, on those days (or 5 requests waiting).");
  // tell the people who answer
  const approvers = await sql`SELECT e2.xuid FROM company_employees e2 WHERE e2.company_id = ${Number(c.id)}::bigint AND e2.job_role = 'manager'`;
  await tell(env, sql, [c.owner_xuid, ...approvers.map((a) => a.xuid)], `${c.name}: time off request`, `${e.name} asked for time off (${from} to ${to}).`, `bz-timeoff-${c.id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: "Time off requested. You'll get a notification when it's answered." });
}
// POST /api/biz/team/:id/timeoff/cancel { id }   (the employee takes their own request back)
export async function timeoffCancel(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params);
  const body = await readJson(request);
  const done = await sql`UPDATE company_timeoff SET status = 'cancelled' WHERE id = ${whole(body.id) || 0}::bigint AND company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text AND status IN ('pending', 'approved') RETURNING id`;
  if (!done.length) throw new HttpError(404, "That request can't be cancelled.");
  return json({ ok: true, message: "Time off cancelled." });
}
// POST /api/biz/team/:id/timeoff/decide { id, approve }   (Founder / Manager)
export async function timeoffDecide(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params, "timeoff");
  const body = await readJson(request);
  const status = body.approve ? "approved" : "declined";
  const done = await sql`UPDATE company_timeoff SET status = ${status}::text, decided_by = ${who.name}::text, decided_at = now()
                          WHERE id = ${whole(body.id) || 0}::bigint AND company_id = ${Number(c.id)}::bigint AND status = 'pending' AND xuid <> ${who.xuid}::text RETURNING xuid, name, from_day, to_day`;
  if (!done.length) throw new HttpError(409, "That request was already answered (or it's your own).");
  const t = done[0];
  await logCo(sql, Number(c.id), who.name, `time off ${status}`, `${t.name}: ${isoDay(t.from_day)} to ${isoDay(t.to_day)}`);
  await tell(env, sql, t.xuid, `${c.name}: time off ${status}`, `Your time off (${isoDay(t.from_day)} to ${isoDay(t.to_day)}) was ${status}.`, `bz-timeoff-${body.id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: body.approve ? `Approved for ${t.name}.` : `Declined for ${t.name}.` });
}

// ---------- bonuses, raises, reviews ----------
// POST /api/biz/team/:id/bonus { name, amount (cents), note, key }   (Founder): the Founder pays, the employee receives it through the rewards queue
export async function giveBonus(request, env, ctx, url, params) {
  const { sql, who, c } = await founderGate(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bzbonus:${who.user.id}`);
  const body = await readJson(request);
  const e = await employee(sql, c, body.name);
  const amount = Math.round(Number(body.amount));
  if (!(amount >= 100 && amount <= MAX_BONUS)) throw new HttpError(400, `A bonus is between $1 and ${dollars(MAX_BONUS)}.`);
  const note = await onlyText(sql, body.note, 80, "Note");
  const idem = String(body.key || "").replace(/[^\w-]/g, "").slice(0, 60);
  // One statement claims the bonus: a double tap (same key, or the same bonus in the last 15 seconds) cannot pay twice.
  const claim = await sql`INSERT INTO company_pay_events (company_id, xuid, name, kind, cents, note, by_name, idem)
                          SELECT ${Number(c.id)}::bigint, ${e.xuid}::text, ${e.name}::text, 'bonus', ${amount}::bigint, ${note}::text, ${who.name}::text, ${idem}::text
                           WHERE NOT EXISTS (SELECT 1 FROM company_pay_events WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text AND kind = 'bonus' AND cents = ${amount}::bigint AND created_at > now() - interval '15 seconds')
                          ON CONFLICT DO NOTHING RETURNING id`;
  if (!claim.length) throw new HttpError(409, "That bonus was just sent. Wait a moment if you meant to send another.");
  const evId = Number(claim[0].id);
  try { await debit(env, who.xuid, amount, `Bonus for ${e.name} at ${c.ticker}`); }
  catch (err) { await sql`DELETE FROM company_pay_events WHERE id = ${evId}::bigint`; throw err; }   // offline or not enough money: nothing happened
  try { await queueReward(sql, { xuid: e.xuid, name: e.name, cents: amount, reason: `Business: bonus from ${c.name}` }); }
  catch (err) {
    await pay(env, sql, who.xuid, who.name, amount, `Business: bonus refund for ${c.ticker}`).catch(() => {});
    await sql`DELETE FROM company_pay_events WHERE id = ${evId}::bigint`;
    throw new HttpError(500, "The bonus couldn't be sent. Your money is on its way back.");
  }
  await sql`UPDATE company_pay_events SET status = 'done' WHERE id = ${evId}::bigint`;
  await sendRewards(env, sql).catch(() => {});
  await logCo(sql, Number(c.id), who.name, "bonus", `${e.name}: ${dollars(amount)}`);
  await tell(env, sql, e.xuid, `${c.name}: you got a bonus`, `${dollars(amount)} bonus${note ? `: ${note}` : ""}.`, `bz-bonus-${evId}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: `Bonus of ${dollars(amount)} sent to ${e.name}.` });
}

// POST /api/biz/team/:id/raise { name, wage (cents per payday) }   (Founder): a higher wage; no money moves now, payroll pays it
export async function giveRaise(request, env, ctx, url, params) {
  const { sql, who, c } = await founderGate(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bzraise:${who.user.id}`);
  const body = await readJson(request);
  const e = await employee(sql, c, body.name);
  const wage = Math.round(Number(body.wage));
  if (!(wage >= 0 && wage <= MAX_WAGE)) throw new HttpError(400, `A wage is between $0 and ${dollars(MAX_WAGE)} per payday.`);
  if (wage <= Number(e.wage_cents)) throw new HttpError(400, `A raise has to be more than the current wage (${dollars(e.wage_cents)}).`);
  const done = await sql`UPDATE company_employees SET wage_cents = ${wage}::bigint WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text AND wage_cents = ${Number(e.wage_cents)}::bigint RETURNING xuid`;
  if (!done.length) throw new HttpError(409, "Their wage just changed. Look again and retry.");
  const note = await onlyText(sql, body.note, 80, "Note");
  await sql`INSERT INTO company_pay_events (company_id, xuid, name, kind, cents, from_cents, to_cents, note, by_name, status) VALUES (${Number(c.id)}::bigint, ${e.xuid}::text, ${e.name}::text, 'raise', ${wage - Number(e.wage_cents)}::bigint, ${Number(e.wage_cents)}::bigint, ${wage}::bigint, ${note}::text, ${who.name}::text, 'done')`;
  await logCo(sql, Number(c.id), who.name, "raise", `${e.name}: ${dollars(e.wage_cents)} to ${dollars(wage)} per payday`);
  await tell(env, sql, e.xuid, `${c.name}: you got a raise`, `Your wage is now ${dollars(wage)} per payday.`, `bz-raise-${c.id}-${Date.now()}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: `${e.name} now earns ${dollars(wage)} per payday.` });
}

// POST /api/biz/team/:id/review { name, rating 1-5, note }   (Founder / Manager). Private: the employee, the Founder and Managers read it.
export async function writeReview(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params, "reviews");
  await rateLimit(env, "POLL_LIMITER", `bzrev:${who.user.id}`);
  const body = await readJson(request);
  const e = await employee(sql, c, body.name);
  if (e.xuid === who.xuid) throw new HttpError(400, "You can't review yourself.");
  const rating = whole(body.rating);
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, "Choose a rating from 1 to 5.");
  const note = await onlyText(sql, body.note, 300, "Review");
  const r = await sql`INSERT INTO company_perf_reviews (company_id, xuid, name, rating, note, by_name)
                      SELECT ${Number(c.id)}::bigint, ${e.xuid}::text, ${e.name}::text, ${rating}::smallint, ${note}::text, ${who.name}::text
                       WHERE NOT EXISTS (SELECT 1 FROM company_perf_reviews WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text AND created_at > now() - interval '1 minute' AND note = ${note}::text AND rating = ${rating}::smallint)
                      RETURNING id`;
  if (!r.length) throw new HttpError(409, "That review was just saved.");
  await sql`DELETE FROM company_perf_reviews WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text AND id < (SELECT id FROM company_perf_reviews WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${e.xuid}::text ORDER BY id DESC OFFSET 20::int LIMIT 1)`;
  await logCo(sql, Number(c.id), who.name, "review", `${e.name}: ${rating}/5`);
  await tell(env, sql, e.xuid, `${c.name}: new performance review`, `You got a ${rating}/5 review. Open your job to read it.`, `bz-review-${r[0].id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: `Review saved for ${e.name}.` });
}

// POST /api/biz/team/:id/leave { }   (an employee quits)
export async function leave(request, env, ctx, url, params) {
  const { sql, who, c } = await gate(request, env, params);
  const done = await sql`DELETE FROM company_employees WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${who.xuid}::text RETURNING name`;
  if (!done.length) throw new HttpError(400, "You don't work here.");
  await onLeave(env, sql, c, who.xuid, "left");
  await logCo(sql, Number(c.id), who.name, "left", done[0].name);
  await tell(env, sql, c.owner_xuid, `${c.name}: ${done[0].name} left`, `${done[0].name} no longer works at ${c.name}.`, `bz-left-${c.id}-${Date.now()}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: `You left ${c.name}.` });
}

// ---------- ledger and invoices for Accountants ----------
// GET /api/biz/team/:id/ledger   (Founder, Co-Founder, Accountant): read only
export async function ledger(request, env, ctx, url, params) {
  const { sql, c, role } = await gate(request, env, params, "ledger");
  const id = Number(c.id);
  const [[sum], inbox, sent] = await Promise.all([
    sql`SELECT COALESCE(sum(amount_cents - fee_cents) FILTER (WHERE from_id = ${id}::bigint AND status = 'paid' AND settled_at > now() - interval '30 days'), 0)::bigint AS income,
               COALESCE(sum(amount_cents) FILTER (WHERE to_id = ${id}::bigint AND status = 'paid' AND settled_at > now() - interval '30 days'), 0)::bigint AS spent,
               count(*) FILTER (WHERE to_id = ${id}::bigint AND status = 'pending')::int AS due, count(*) FILTER (WHERE from_id = ${id}::bigint AND status = 'pending')::int AS owed
          FROM company_invoices WHERE from_id = ${id}::bigint OR to_id = ${id}::bigint`,
    sql`SELECT i.id, i.amount_cents, i.note, i.status, i.created_at, f.name AS other, f.ticker FROM company_invoices i JOIN companies f ON f.id = i.from_id WHERE i.to_id = ${id}::bigint ORDER BY i.id DESC LIMIT 30`,
    sql`SELECT i.id, i.amount_cents, i.fee_cents, i.note, i.status, i.created_at, t.name AS other, t.ticker FROM company_invoices i JOIN companies t ON t.id = i.to_id WHERE i.from_id = ${id}::bigint ORDER BY i.id DESC LIMIT 30`,
  ]);
  const T = BIZ_TIERS[await bizTier(env, sql, c.owner_xuid)];
  const cap = role === "employee" ? Math.min(ACCOUNTANT_INVOICE_CAP, T.invoiceMax) : T.invoiceMax;
  const row = (i) => ({ id: Number(i.id), amount: Number(i.amount_cents), fee: Number(i.fee_cents || 0), note: i.note, status: i.status, at: i.created_at, other: i.other, ticker: i.ticker });
  return json({ ok: true, income: Number(sum.income), spent: Number(sum.spent), due: sum.due, owed: sum.owed, cap, canSend: true, inbox: inbox.map(row), sent: sent.map(row) });
}
// POST /api/biz/team/:id/invoices { toTicker, amount (cents), note }   (Accountant up to the cap, Founder and Co-Founder up to their plan limit)
export async function sendInvoice(request, env, ctx, url, params) {
  const { sql, who, c, role, jobRoleName } = await gate(request, env, params, "invoices");
  await rateLimit(env, "POLL_LIMITER", `bzinv:${who.user.id}`);
  const body = await readJson(request);
  const [to] = await sql`SELECT id, name, ticker, owner_xuid FROM companies WHERE ticker = ${String(body.toTicker || "").trim().toUpperCase()}::text AND status = 'active' AND visibility = 'public'`;
  if (!to) throw new HttpError(404, "No public company with that ticker.");
  if (Number(to.id) === Number(c.id)) throw new HttpError(400, "You can't invoice your own company.");
  if (to.owner_xuid === c.owner_xuid) throw new HttpError(400, "The same Founder runs both companies. Move that money yourself.");
  const T = BIZ_TIERS[await bizTier(env, sql, c.owner_xuid)];
  const cap = role === "employee" ? Math.min(ACCOUNTANT_INVOICE_CAP, T.invoiceMax) : T.invoiceMax;
  const amount = Math.round(Number(body.amount));
  if (!(amount >= 100 && amount <= cap)) throw new HttpError(400, `Your invoices can be between $1 and ${dollars(cap)}.`);
  const note = await onlyText(sql, body.note, 100, "Note");
  const by = jobRoleName ? `${who.name} (${jobRoleName})` : who.name;
  const r = await sql`INSERT INTO company_invoices (from_id, to_id, amount_cents, note, created_by)
                      SELECT ${Number(c.id)}::bigint, ${Number(to.id)}::bigint, ${amount}::bigint, ${note}::text, ${by}::text
                       WHERE (SELECT count(*) FROM company_invoices WHERE from_id = ${Number(c.id)}::bigint AND status = 'pending') < 5 RETURNING id`;
  if (!r.length) throw new HttpError(400, "You have 5 unpaid invoices out. Wait for them to be paid or cancel one.");
  await logCo(sql, Number(c.id), by, "invoice sent", `${to.ticker}: ${dollars(amount)}`);
  return json({ ok: true, message: `Invoice for ${dollars(amount)} sent to ${to.name}.` });
}

// ---------- referrals ----------
async function seeCompany(request, env, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  const p = await permsOf(sql, c, who.xuid);
  return { sql, who, c, ...p, isFounder: p.role === "founder" };
}
const refRow = (r) => ({ id: Number(r.id), jobId: Number(r.job_id), job: r.job || "", referrer: r.referrer_name, referee: r.referee_name, note: r.note, status: r.status, bonus: Number(r.bonus_cents), hiredAt: r.hired_at, releaseAt: r.release_at, at: r.created_at });

// GET /api/biz/team/:id/referrals
export async function referralsView(request, env, ctx, url, params) {
  const { sql, who, c, perms, isFounder } = await seeCompany(request, env, params);
  const id = Number(c.id);
  const manager = isFounder || perms.has("applications") || perms.has("jobs");
  const [jobs, mine, all, apps] = await Promise.all([
    sql`SELECT id, title, wage_cents, referral_cents, description FROM company_jobs WHERE company_id = ${id}::bigint AND open ORDER BY id DESC`,
    sql`SELECT r.*, j.title AS job FROM company_referrals r LEFT JOIN company_jobs j ON j.id = r.job_id WHERE r.company_id = ${id}::bigint AND r.referrer_xuid = ${who.xuid}::text ORDER BY r.id DESC LIMIT 30`,
    manager ? sql`SELECT r.*, j.title AS job FROM company_referrals r LEFT JOIN company_jobs j ON j.id = r.job_id WHERE r.company_id = ${id}::bigint ORDER BY r.id DESC LIMIT 60` : [],
    perms.has("applications") ? sql`SELECT a.id, a.name, a.message, a.answers, j.title, j.referral_cents, r.referrer_name, r.id AS ref_id
                                      FROM company_applications a JOIN company_jobs j ON j.id = a.job_id
                                      LEFT JOIN company_referrals r ON r.job_id = a.job_id AND r.referee_xuid = a.xuid AND r.status = 'open' AND r.created_at > now() - interval '30 days'
                                     WHERE a.company_id = ${id}::bigint AND a.status = 'pending' ORDER BY a.id` : [],
  ]);
  return json({
    ok: true, isFounder, canManage: manager, holdDays: REFERRAL_HOLD_DAYS, maxBonus: MAX_REFERRAL_BONUS,
    jobs: jobs.map((j) => ({ id: Number(j.id), title: j.title, wage: Number(j.wage_cents), bonus: Number(j.referral_cents || 0), description: j.description })),
    mine: mine.map(refRow), all: manager ? all.map(refRow) : null,
    applications: perms.has("applications") ? apps.map((a) => ({ id: Number(a.id), name: a.name, message: a.message, answers: Array.isArray(a.answers) ? a.answers : [], job: a.title, referredBy: a.referrer_name || "", bonus: a.referrer_name ? Number(a.referral_cents || 0) : 0 })) : null,
  });
}
// POST /api/biz/team/:id/referrals { jobId, name, note }   (anyone who can see the company)
export async function referralAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await seeCompany(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bzref:${who.user.id}`);
  const body = await readJson(request);
  const [job] = await sql`SELECT id, title, referral_cents FROM company_jobs WHERE id = ${whole(body.jobId) || 0}::bigint AND company_id = ${Number(c.id)}::bigint AND open`;
  if (!job) throw new HttpError(404, "That job isn't open.");
  const p = await findPlayer(sql, body.name);
  if (p.xuid === who.xuid) throw new HttpError(400, "You can't refer yourself.");
  if (p.xuid === c.owner_xuid) throw new HttpError(400, "That's the Founder.");
  const [already] = await sql`SELECT 1 AS x FROM company_employees WHERE company_id = ${Number(c.id)}::bigint AND xuid = ${p.xuid}::text`;
  if (already) throw new HttpError(400, `${p.gamertag} already works here.`);
  const note = await onlyText(sql, body.note, 100, "Note");
  const r = await sql`INSERT INTO company_referrals (company_id, job_id, referrer_xuid, referrer_name, referee_xuid, referee_name, note)
                      SELECT ${Number(c.id)}::bigint, ${Number(job.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${p.xuid}::text, ${p.gamertag}::text, ${note}::text
                       WHERE (SELECT count(*) FROM company_referrals WHERE company_id = ${Number(c.id)}::bigint AND referrer_xuid = ${who.xuid}::text AND status = 'open') < ${MAX_OPEN_REFERRALS}::int
                      ON CONFLICT (job_id, referee_xuid) WHERE status IN ('open', 'held') DO NOTHING RETURNING id`;
  if (!r.length) throw new HttpError(409, `${p.gamertag} was already referred for this job, or you have ${MAX_OPEN_REFERRALS} open referrals.`);
  const bonus = Number(job.referral_cents || 0);
  await tell(env, sql, p.xuid, `${c.name}: ${who.name} referred you`, `${who.name} thinks you'd be great as ${job.title} at ${c.name}. Open the company to apply.`, `bz-ref-${r[0].id}`, `/biz/#/c/${c.id}`);
  return json({ ok: true, message: bonus ? `Referral sent for ${job.title}. If ${p.gamertag} is hired and stays ${REFERRAL_HOLD_DAYS} days, you get ${dollars(bonus)}.` : `Referral sent for ${job.title}.` });
}
// POST /api/biz/team/:id/referrals/cancel { id }   (the referrer, the Founder, or someone who hires). Only an open referral; a bonus on hold can't be cancelled.
export async function referralCancel(request, env, ctx, url, params) {
  const { sql, who, c, perms, isFounder } = await seeCompany(request, env, params);
  const body = await readJson(request);
  const mayAll = isFounder || perms.has("applications");
  const done = await sql`UPDATE company_referrals SET status = 'cancelled' WHERE id = ${whole(body.id) || 0}::bigint AND company_id = ${Number(c.id)}::bigint AND status = 'open' AND (referrer_xuid = ${who.xuid}::text OR ${mayAll}::boolean) RETURNING id`;
  if (!done.length) throw new HttpError(404, "That referral can't be cancelled.");
  return json({ ok: true, message: "Referral cancelled." });
}

// The hire code (business.js appDecide) uses these four, in this order: find the referral, claim it, charge the Founder (debit), and
// undo the claim if anything after it fails. The bonus then waits in a held row until cron() pays the referrer after the hold.
export async function findReferral(sql, a, job) {
  // a: the application row { xuid, name }, job: { id, title, referral_cents }
  const [ref] = await sql`SELECT id, referrer_xuid, referrer_name FROM company_referrals WHERE job_id = ${Number(job.id)}::bigint AND referee_xuid = ${a.xuid}::text AND status = 'open' AND created_at > now() - interval '30 days' AND referrer_xuid <> ${a.xuid}::text`;
  const bonus = Math.max(0, Math.min(MAX_REFERRAL_BONUS, Number(job.referral_cents || 0)));
  return { ref: ref || null, bonus: ref ? bonus : 0 };
}
export async function claimReferral(sql, ref, bonus) {
  if (!ref) return false;
  const r = await sql`UPDATE company_referrals SET status = ${bonus > 0 ? "held" : "closed"}::text, bonus_cents = ${bonus}::bigint, hired_at = now(), release_at = ${bonus > 0 ? new Date(Date.now() + REFERRAL_HOLD_DAYS * DAY).toISOString() : null}::timestamptz
                        WHERE id = ${Number(ref.id)}::bigint AND status = 'open' RETURNING id`;
  return r.length > 0;
}
export async function undoReferral(sql, ref) {
  if (ref) await sql`UPDATE company_referrals SET status = 'open', bonus_cents = 0, hired_at = NULL, release_at = NULL WHERE id = ${Number(ref.id)}::bigint AND status IN ('held', 'closed')`;
}
export async function referralHired(env, sql, c, ref, bonus, a) {
  if (!ref || !(bonus > 0)) return;
  await tell(env, sql, ref.referrer_xuid, `${c.name}: your referral was hired`, `${a.name} was hired. If they stay ${REFERRAL_HOLD_DAYS} days you get ${dollars(bonus)}.`, `bz-refhire-${ref.id}`, `/biz/#/c/${c.id}`);
}

// ---------- the scheduled job (every 5 minutes) ----------
export async function cron(env) {
  const sql = getDb(env);
  // automatic payday (companies.js): wages pay themselves once a day
  try { const { autoPayroll } = await import("./companies.js"); await autoPayroll(env); } catch (e) { console.error("automatic payday failed", e); }
  // forgotten clock-ins are closed
  await sql`UPDATE company_clock SET out_at = in_at + (${MAX_SESSION_HOURS}::int * interval '1 hour'), auto = true WHERE out_at IS NULL AND in_at < now() - (${MAX_SESSION_HOURS}::int * interval '1 hour')`;
  // open referrals that nobody used expire
  await sql`UPDATE company_referrals SET status = 'cancelled' WHERE status = 'open' AND created_at < now() - (${REFERRAL_OPEN_DAYS}::int * interval '1 day')`;
  // closed companies: history ends
  await sql`UPDATE company_employment_history h SET ended_at = now(), end_reason = 'dissolved' FROM companies c WHERE c.id = h.company_id AND c.status <> 'active' AND h.ended_at IS NULL`;
  // a bonus on hold goes back to the Founder when the hire is gone, or the company closed
  const gone = await sql`UPDATE company_referrals r SET status = 'cancelled'
                          WHERE r.status = 'held' AND (NOT EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = r.company_id AND e.xuid = r.referee_xuid)
                                                    OR NOT EXISTS (SELECT 1 FROM companies c WHERE c.id = r.company_id AND c.status = 'active'))
                          RETURNING r.id, r.company_id, r.bonus_cents, r.referee_name`;
  for (const r of gone) await refundFounder(env, sql, { id: r.company_id }, Number(r.bonus_cents), `referral bonus for ${r.referee_name}`).catch((e) => console.error("referral refund failed", e));
  // the hire stayed long enough: the referrer is paid (one statement claims each row, so it can't be paid twice)
  const due = await sql`UPDATE company_referrals r SET status = 'paid', paid_at = now()
                         WHERE r.id IN (SELECT id FROM company_referrals WHERE status = 'held' AND release_at <= now() ORDER BY id LIMIT 50)
                           AND r.status = 'held' AND EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = r.company_id AND e.xuid = r.referee_xuid)
                           AND EXISTS (SELECT 1 FROM companies c WHERE c.id = r.company_id AND c.status = 'active')
                         RETURNING r.id, r.company_id, r.referrer_xuid, r.referrer_name, r.referee_name, r.bonus_cents`;
  for (const r of due) {
    try {
      await queueReward(sql, { xuid: r.referrer_xuid, name: r.referrer_name, cents: Number(r.bonus_cents), reason: `Business: referral bonus for ${r.referee_name}` });
      await sql`INSERT INTO company_pay_events (company_id, xuid, name, kind, cents, note, by_name, status) VALUES (${Number(r.company_id)}::bigint, ${r.referrer_xuid}::text, ${r.referrer_name}::text, 'referral', ${Number(r.bonus_cents)}::bigint, ${`Referred ${r.referee_name}`}::text, 'System', 'done')`;
      await tell(env, sql, r.referrer_xuid, "Referral bonus paid", `${r.referee_name} stayed ${REFERRAL_HOLD_DAYS} days. ${dollars(r.bonus_cents)} is on its way to you.`, `bz-refpaid-${r.id}`, `/biz/#/c/${r.company_id}`);
    } catch (e) {
      console.error("referral payout failed", e);
      await sql`UPDATE company_referrals SET status = 'held', paid_at = NULL WHERE id = ${Number(r.id)}::bigint AND status = 'paid'`.catch(() => {});
    }
  }
  if (due.length) await sendRewards(env, sql).catch(() => {});
}

export const routes = [
  ["GET", "/api/biz/my-jobs", myJobs],
  ["GET", "/api/biz/team/:id", teamView],
  ["POST", "/api/biz/team/:id/role", setRole],
  ["POST", "/api/biz/team/:id/roles", saveCustomRole],
  ["POST", "/api/biz/team/:id/roles/remove", removeCustomRole],
  ["POST", "/api/biz/team/:id/clock", clock],
  ["POST", "/api/biz/team/:id/schedule", setSchedule],
  ["POST", "/api/biz/team/:id/timeoff", timeoffAsk],
  ["POST", "/api/biz/team/:id/timeoff/cancel", timeoffCancel],
  ["POST", "/api/biz/team/:id/timeoff/decide", timeoffDecide],
  ["POST", "/api/biz/team/:id/bonus", giveBonus],
  ["POST", "/api/biz/team/:id/raise", giveRaise],
  ["POST", "/api/biz/team/:id/review", writeReview],
  ["POST", "/api/biz/team/:id/leave", leave],
  ["GET", "/api/biz/team/:id/ledger", ledger],
  ["POST", "/api/biz/team/:id/invoices", sendInvoice],
  ["GET", "/api/biz/team/:id/referrals", referralsView],
  ["POST", "/api/biz/team/:id/referrals", referralAdd],
  ["POST", "/api/biz/team/:id/referrals/cancel", referralCancel],
];
