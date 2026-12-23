// The government (the Government app: gov.galaxymc.us, and /government in game). Starting and running it: govmanage.js.
//   * The government is the company with institution = 'government' (banks.js). Its Founder leads it (the President),
//     and so does the server owner. Officials get a title, a weekly salary from the budget, and powers (gov-math.js POWERS).
//   * Agencies ("government companies", like the DMV) are real companies with institution = 'agency': they have a bank
//     account, a team, jobs, payroll and a page in Galaxy Business. The government's Founder is their Founder, and each has
//     a director (a Co-Founder of the company). They're never traded, never dissolved in Galaxy Business, and their money
//     never goes to a person's account except as wages: what's left goes back to the government.
//   * An agency of a kind collects that kind's money by itself (govIncome): a DMV gets license and plate fees, police
//     get fines... It keeps it, or passes it on to the government. With no such agency the government gets it.
//   * Services: an agency offers papers and permits (a fee, how long they last). Players apply, the agency's team answers,
//     and an approved request is a document with a number anyone can check. The fee is held until the answer:
//     paying is never enough, a person always has to approve.
//   * Laws: a bill is put to a public vote, then the President signs or vetoes it (or issues an executive order without a vote). A law can carry a fine or jail time; officers pick from the
//     laws in force when they write a fine in game (police.py).
//   * Petitions (players ask, others sign, the government answers), notices, and tax rates.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { TOTAL_SHARES, POOL_START } from "../../public/js/stock-math.js";
import { TAX_DEFAULTS } from "../../public/js/bank-math.js";
import {
  AGENCY_KINDS, POWER_KEYS, LAW_CATEGORIES, VOTE_DAYS, MIN_VOTES, MAX_LAW_FINE, MAX_LAW_JAIL, MAX_AGENCIES, MAX_SERVICES, MAX_SERVICE_FEE, MAX_OFFICIALS,
  MAX_SALARY, MAX_FUNDING, MAX_OPEN_REQUESTS, SALES_TAX_MAX_BP, PROPERTY_RATE_MAX, ALERT_LEVELS, ALERT_HOURS, votePassed, vetoProof, SIGN_DAYS, docNumber,
} from "../../public/js/gov-math.js";
import { me, linked, clean, debit, dollars } from "./stocks.js";
import { settings, playerAccounts, companyAccount, credit, take, transfer, tell, amountOf, num } from "./bank.js";
import { government, instSettings, codeFor } from "./banks.js";
import { govAccess, govLog, payFromGov } from "./budget.js";
import { onCompanyEnd } from "./bizteam.js";
import { teamOf } from "./govteam.js";
import { ENTITIES } from "../../public/js/entity-math.js";

const DAY = 864e5;
const URL_GOV = "/gov#/government";
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");
const intIn = (v, lo, hi, d) => { const n = Math.round(Number(v)); return v !== "" && v != null && Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
export const idOf = (v) => Math.floor(Number(v) || 0);
export const opt = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
const day = (v) => new Date(v).toISOString().slice(0, 10);

// ---------- money that belongs to the government ----------
const govKind = async (sql, kind) => {
  if (!kind || kind === "custom") return null;
  const [a] = await sql`SELECT a.company_id, a.keeps_income, c.name FROM gov_agencies a JOIN companies c ON c.id = a.company_id
                         WHERE a.kind = ${String(kind)} AND c.status = 'active' ORDER BY a.company_id LIMIT 1`;
  return a || null;
};
// Who gets money of that kind: { id, name } of the agency or the government.
export async function govPayee(sql, kind, gov) {
  const a = await govKind(sql, kind);
  return a && a.keeps_income ? { id: Number(a.company_id), name: a.name } : gov;
}
// Income of the government: to the agency of that kind when there is one that keeps its money, otherwise the government's
// own account. Returns false when there is no government (the money then just leaves the economy).
export async function govIncome(sql, kind, cents, txKind, memo, ref = null) {
  if (!(cents > 0)) return true;
  const gov = await government(sql);
  if (!gov) return false;
  const to = await govPayee(sql, kind, gov);
  if (ref) {   // the agency may have opened (or closed) between two tries of the same deposit
    const [seen] = await sql`SELECT 1 AS x FROM bank_tx t JOIN bank_accounts b ON b.id = t.account_id JOIN companies c ON c.id = b.company_id
                              WHERE t.ref = ${ref} AND c.institution IN ('government', 'agency') LIMIT 1`;
    if (seen) return true;
  }
  await credit(sql, (await companyAccount(sql, to.id, to.name)).id, cents, txKind, memo, ref);
  return true;
}

// ---------- who may do what ----------
async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = write ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `gov${write}:${who.user.id}`);
  const gov = await government(sql);
  const access = await govAccess(env, sql, who, gov);
  return { sql, who, gov, access };
}
export async function act(request, env, power) {
  const x = await start(request, env, power || "x");
  if (!x.gov) throw new HttpError(404, "There's no government yet.");
  if (power && !x.access.powers.has(power)) throw new HttpError(403, "You need to be an official of the government with that power.");
  return { ...x, body: await readJson(request) };
}
async function agencyOf(sql, id, gov) {
  const [a] = await sql`SELECT a.*, c.name, c.ticker, c.description, c.logo, c.owner_xuid, c.owner_name, c.inst_settings, c.institution, c.frozen_at FROM gov_agencies a JOIN companies c ON c.id = a.company_id
                         WHERE a.company_id = ${idOf(id)}::bigint AND c.status = 'active'`;
  if (!a || (gov && Number(a.gov_id) !== gov.id)) throw new HttpError(404, "That agency isn't open.");
  return { ...a, id: Number(a.company_id) };
}
// "lead" (runs it), "staff" (works there: answers requests) or null
export async function agencyRole(sql, a, who, access) {
  if (access.powers.has("agencies")) return "lead";
  if (!who.xuid) return null;
  if (a.head_xuid === who.xuid) return "lead";
  const [e] = await sql`SELECT 1 AS x FROM company_employees WHERE company_id = ${a.id} AND xuid = ${who.xuid}`;
  return e ? "staff" : null;
}
export async function agencyAct(request, env, params, need = "lead") {
  const x = await act(request, env, null);
  const a = await agencyOf(x.sql, params.id, x.gov);
  const role = await agencyRole(x.sql, a, x.who, x.access);
  if (!role || (need === "lead" && role !== "lead")) throw new HttpError(403, need === "lead" ? `Only the director of ${a.name} and the government can do that.` : `Only the people who work at ${a.name} can do that.`);
  return { ...x, a, role };
}
export async function findPlayer(sql, name) {
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${String(name || "").trim().replace(/^@/, "")}) LIMIT 1`;
  if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
  return p;
}
const logCo = govLog;
async function timeline(sql, who, title, detail, dedupe) {
  const { postTimeline } = await import("./feed.js");
  await postTimeline(sql, { kind: "business", xuid: who?.xuid || null, name: who?.name || "The government", title, detail, icon: "bank", dedupe });
}

// ---------- shapes ----------
const shapeLaw = (l) => ({ id: Number(l.id), number: Number(l.id), title: l.title, body: l.body, category: l.category, categoryName: LAW_CATEGORIES[l.category] || "Other", fine: num(l.fine_cents), jail: l.jail_minutes,
  status: l.status, by: l.by_name, yes: l.yes, no: l.no, endsAt: l.vote_ends_at, enactedAt: l.enacted_at, endedAt: l.ended_at, at: l.created_at, how: l.how, signedBy: l.signed_by || "", signBy: l.sign_by, note: l.note || "", vetoProof: vetoProof(l.yes, l.no), myVote: l.my_vote ?? null });
const shapeRequest = (r) => ({ id: Number(r.id), agencyId: Number(r.agency_id), agency: r.agency || "", service: r.service_name, name: r.name, note: r.note, fee: num(r.fee_cents),
  status: r.status === "approved" && r.expires_at && new Date(r.expires_at) < new Date() ? "expired" : r.status, answer: r.answer, by: r.decided_by, number: r.number, at: r.created_at, decidedAt: r.decided_at, expiresAt: r.expires_at });
const shapeService = (s) => ({ id: Number(s.id), name: s.name, about: s.about, fee: num(s.fee_cents), days: s.valid_days });
const shapeAgency = (a) => {
  const s = instSettings({ institution: "agency", inst_settings: a.inst_settings });
  return { id: Number(a.company_id), kind: a.kind, kindName: AGENCY_KINDS[a.kind]?.name || "Agency", name: a.name, code: a.ticker, description: a.description, logo: a.logo || "", color: s.color || AGENCY_KINDS[a.kind]?.color || "#2457eb",
    open: a.open, hours: a.hours, place: a.place, office: a.x == null ? null : { dim: a.dim, x: a.x, y: a.y, z: a.z }, head: a.head_name, keepsIncome: a.keeps_income, income: AGENCY_KINDS[a.kind]?.income || "",
    funding: num(a.funding_cents), balance: num(a.balance), staff: a.staff || 0, services: a.services || 0, jobs: a.jobs || 0, waiting: a.waiting || 0 };
};
const agencyRows = (sql, govId, id = null) => sql`
  SELECT a.*, c.name, c.ticker, c.description, c.logo, c.inst_settings,
         (SELECT balance_cents FROM bank_accounts b WHERE b.kind = 'company' AND b.company_id = c.id) AS balance,
         (SELECT count(*) FROM company_employees e WHERE e.company_id = c.id)::int AS staff,
         (SELECT count(*) FROM gov_services s WHERE s.agency_id = c.id AND s.active)::int AS services,
         (SELECT count(*) FROM gov_requests r WHERE r.agency_id = c.id AND r.status = 'pending')::int AS waiting,
         (SELECT count(*) FROM company_jobs j WHERE j.company_id = c.id AND j.open)::int AS jobs
    FROM gov_agencies a JOIN companies c ON c.id = a.company_id
   WHERE a.gov_id = ${govId} AND c.status = 'active' AND (${id}::bigint IS NULL OR c.id = ${id}::bigint) ORDER BY c.name`;

// GET /api/government: everything on the Government page
export async function view(request, env) {
  const { sql, who, gov, access } = await start(request, env);
  const owner = siteOwner(env, who.user);
  if (!gov) return json({ ok: true, linked: Boolean(who.xuid), owner, government: null });
  const x = who.xuid || "";
  const [acct, officials, agencies, works, laws, petitions, notices, mine, cfg, papers] = await Promise.all([
    companyAccount(sql, gov.id, gov.name),
    sql`SELECT * FROM gov_officials WHERE gov_id = ${gov.id} ORDER BY created_at`,
    agencyRows(sql, gov.id),
    x ? sql`SELECT company_id FROM company_employees WHERE xuid = ${x}` : [],
    sql`SELECT l.*, (SELECT v.yes FROM gov_votes v WHERE v.law_id = l.id AND v.xuid = ${x}) AS my_vote FROM gov_laws l
         WHERE l.gov_id = ${gov.id} AND (l.status IN ('voting', 'passed', 'active') OR l.ended_at > now() - interval '30 days') ORDER BY (l.status IN ('voting', 'passed')) DESC, l.id DESC LIMIT 200`,
    sql`SELECT p.*, (SELECT count(*) FROM gov_petition_signs s WHERE s.petition_id = p.id)::int AS signs, EXISTS (SELECT 1 FROM gov_petition_signs s WHERE s.petition_id = p.id AND s.xuid = ${x}) AS signed
          FROM gov_petitions p WHERE p.gov_id = ${gov.id} AND (p.status = 'open' OR (p.status IN ('accepted', 'declined') AND p.answered_at > now() - interval '30 days')) ORDER BY (p.status = 'open') DESC, signs DESC, p.id DESC LIMIT 60`,
    sql`SELECT n.*, c.name AS agency FROM gov_notices n LEFT JOIN companies c ON c.id = n.agency_id WHERE n.gov_id = ${gov.id} ORDER BY n.id DESC LIMIT 15`,
    x ? sql`SELECT r.*, c.name AS agency FROM gov_requests r JOIN companies c ON c.id = r.agency_id WHERE r.xuid = ${x} ORDER BY (r.status = 'pending') DESC, r.id DESC LIMIT 40` : [],
    settings(sql),
    sql`SELECT s.* FROM gov_services s JOIN gov_agencies a ON a.company_id = s.agency_id JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${gov.id} AND c.status = 'active' AND s.active ORDER BY s.name`,
  ]);
  const at = new Set(works.map((w) => Number(w.company_id)));
  const s = instSettings(gov);
  return json({
    ok: true, linked: Boolean(who.xuid), owner,
    government: { id: gov.id, name: gov.name, color: s.color, slogan: s.slogan, president: gov.owner_name, balance: num(acct.balance_cents), since: gov.created_at },
    me: { name: who.name, leader: access.leader, founder: Boolean(x) && gov.owner_xuid === x, title: access.title, powers: [...access.powers] },
    officials: officials.map((o) => ({ name: o.name, title: o.title, powers: Array.isArray(o.powers) ? o.powers : [], salary: num(o.salary_cents), since: o.created_at })),
    agencies: agencies.map((a) => {
      const role = access.powers.has("agencies") || (x && a.head_xuid === x) ? "lead" : at.has(Number(a.company_id)) ? "staff" : null;
      const out = shapeAgency(a);
      return { ...out, role, waiting: role ? out.waiting : undefined };
    }),
    papers: papers.map((s) => ({ ...shapeService(s), agencyId: Number(s.agency_id) })),
    laws: laws.map(shapeLaw),
    petitions: petitions.map((p) => ({ id: Number(p.id), title: p.title, body: p.body, by: p.name, mine: p.xuid === x, status: p.status, answer: p.answer, answeredBy: p.answered_by, signs: p.signs, signed: p.signed, at: p.created_at })),
    notices: notices.map((n) => ({ id: Number(n.id), title: n.title, body: n.body, by: n.by_name, agency: n.agency || "", at: n.created_at, level: n.level, until: n.until })),
    requests: mine.map(shapeRequest),
    taxes: { sales: Number(s.salesTaxBp) || 0, propertyOn: cfg.taxOn, propertyRate: cfg.taxRate, propertyFree: cfg.taxFreeArea, salesMax: SALES_TAX_MAX_BP, propertyMax: PROPERTY_RATE_MAX, propertyDefault: TAX_DEFAULTS.ratePerBlock },
    canModerate: can(who.user, "manage_economy"),
  });
}

// ---------- agencies ----------
// GET /api/government/agencies/:id: one agency, its services and (for its team) the requests
export async function agencyView(request, env, ctx, url, params) {
  const { sql, who, gov, access } = await start(request, env);
  if (!gov) throw new HttpError(404, "There's no government yet.");
  const [row] = await agencyRows(sql, gov.id, idOf(params.id));
  if (!row) throw new HttpError(404, "That agency isn't open.");
  const id = Number(row.company_id), role = await agencyRole(sql, { ...row, id }, who, access);
  const [services, requests, mine, notices, jobs, team, tx, staff] = await Promise.all([
    sql`SELECT * FROM gov_services WHERE agency_id = ${id} AND active ORDER BY id`,
    role ? sql`SELECT * FROM gov_requests WHERE agency_id = ${id} AND (status = 'pending' OR decided_at > now() - interval '30 days') ORDER BY (status = 'pending') DESC, id DESC LIMIT 80` : [],
    who.xuid ? sql`SELECT * FROM gov_requests WHERE agency_id = ${id} AND xuid = ${who.xuid} ORDER BY id DESC LIMIT 20` : [],
    sql`SELECT * FROM gov_notices WHERE agency_id = ${id} ORDER BY id DESC LIMIT 5`,
    sql`SELECT j.id, j.title, j.wage_cents, j.description, j.questions, (SELECT p.status FROM company_applications p WHERE p.job_id = j.id AND p.xuid = ${who.xuid || ""}) AS applied FROM company_jobs j WHERE j.company_id = ${id} AND j.open ORDER BY j.id DESC LIMIT 20`,
    sql`SELECT name, title FROM company_employees WHERE company_id = ${id} ORDER BY hired_at LIMIT 60`,
    role === "lead" ? sql`SELECT t.id, t.cents, t.kind, t.memo, t.created_at FROM bank_tx t JOIN bank_accounts b ON b.id = t.account_id WHERE b.company_id = ${id} AND b.kind = 'company' ORDER BY t.id DESC LIMIT 15` : [],
    role === "lead" ? teamOf(sql, id) : null,
  ]);
  return json({
    ok: true, role, me: { leader: access.leader, powers: [...access.powers] }, agency: { ...shapeAgency(row), waiting: role ? row.waiting : undefined },
    services: services.map(shapeService), requests: requests.map(shapeRequest), mine: mine.map(shapeRequest),
    notices: notices.map((n) => ({ id: Number(n.id), title: n.title, body: n.body, by: n.by_name, at: n.created_at })),
    jobs: jobs.map((j) => ({ id: Number(j.id), title: j.title, wage: num(j.wage_cents), about: j.description || "", questions: Array.isArray(j.questions) ? j.questions : [], applied: j.applied || null })),
    team: team.map((t) => ({ name: t.name, title: t.title || "Clerk" })), staff,
    money: tx.map((t) => ({ id: Number(t.id), cents: num(t.cents), memo: t.memo || t.kind, at: t.created_at })),
  });
}
async function kindFree(sql, govId, kind, but = 0) {
  if (kind === "custom") return;
  const [a] = await sql`SELECT c.name FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${govId} AND a.kind = ${kind} AND c.status = 'active' AND c.id <> ${but}`;
  if (a) throw new HttpError(409, `${a.name} already does that job. Pick another kind, or "Something else".`);
}
// POST /api/government/agencies { kind, name, description, color, starter }
export async function agencyCreate(request, env) {
  const { sql, who, gov, body } = await act(request, env, "agencies");
  const { id, name, K } = await openAgency(sql, who, gov, body);
  return json({ ok: true, id, message: `${name} is open.${K.income ? ` It now collects: ${K.income.toLowerCase()}.` : ""} Next, give it a director and a team.` });
}
export async function openAgency(sql, who, gov, body) {
  const kind = Object.hasOwn(AGENCY_KINDS, body.kind) ? body.kind : "custom", K = AGENCY_KINDS[kind];
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${gov.id} AND c.status = 'active'`;
  if (n >= MAX_AGENCIES) throw new HttpError(400, `A government can have up to ${MAX_AGENCIES} agencies.`);
  await kindFree(sql, gov.id, kind);
  const name = await clean(sql, body.name || "", 40, "Name");
  if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
  const description = (await opt(sql, body.description, 200, "Description")) || K.about;
  const color = COLOR_RE.test(String(body.color || "")) ? String(body.color) : K.color;
  const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE lower(name) = lower(${name}) LIMIT 1`;
  if (dupe) throw new HttpError(409, "Something already uses that name.");
  const code = await codeFor(sql, name, K.code);   // the letters on its papers (DMV-00012); nobody has to think of them
  const [ownerUser] = await sql`SELECT owner_xuid, owner_user_id, owner_name FROM companies WHERE id = ${gov.id}`;
  const [c] = await sql`
    WITH c AS (
      INSERT INTO companies (owner_xuid, owner_user_id, owner_name, name, ticker, kind, description, shares_total, pool_shares, reserve_cents, industry, visibility, filing_cents, institution, inst_settings)
      VALUES (${ownerUser.owner_xuid}::text, ${ownerUser.owner_user_id == null ? null : Number(ownerUser.owner_user_id)}::bigint, ${ownerUser.owner_name}::text, ${name}::text, ${code}::text, 'company', ${description}::text, ${TOTAL_SHARES}::int, ${POOL_START}::int, 0, 'other', 'private', 0, 'agency', ${JSON.stringify({ color })}::jsonb)
      ON CONFLICT DO NOTHING RETURNING id),
    a AS (INSERT INTO gov_agencies (company_id, gov_id, kind) SELECT id, ${gov.id}::bigint, ${kind}::text FROM c RETURNING 1)
    SELECT id FROM c`;
  if (!c) throw new HttpError(409, "Something already uses that name. Try again.");
  const id = Number(c.id);
  await companyAccount(sql, id, name);
  if (body.starter !== false) for (const [sn, about, fee, days] of K.services) {
    await sql`INSERT INTO gov_services (agency_id, name, about, fee_cents, valid_days) VALUES (${id}::bigint, ${sn}::text, ${about}::text, ${fee}::bigint, ${days}::int)`;
  }
  await logCo(sql, id, who.name, "agency opened", name);
  await timeline(sql, who, `opened a government agency: ${name}`, description, `gov-agency:${id}`);
  return { id, name, K };
}
// POST /api/government/agencies/:id { any of: name, description, color, hours, place, office, open, keepsIncome, funding }
export async function agencySave(request, env, ctx, url, params) {
  const { sql, who, gov, access, body: b, a } = await agencyAct(request, env, params);
  const top = access.powers.has("agencies"), money = access.powers.has("budget");
  const next = { open: b.open === undefined ? a.open : Boolean(b.open), hours: b.hours === undefined ? a.hours : await opt(sql, b.hours, 60, "Hours"), place: b.place === undefined ? a.place : await opt(sql, b.place, 80, "Where it is"),
    description: b.description === undefined ? a.description : await opt(sql, b.description, 200, "Description"), name: a.name, color: null, keeps: a.keeps_income, funding: num(a.funding_cents) };
  if (b.color !== undefined && COLOR_RE.test(String(b.color))) next.color = String(b.color);
  if (b.name !== undefined && String(b.name).trim() !== a.name) {
    if (!top) throw new HttpError(403, "Only the government can rename an agency.");
    next.name = await clean(sql, b.name, 40, "Name");
    if (next.name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
    const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE lower(name) = lower(${next.name}) AND id <> ${a.id} LIMIT 1`;
    if (dupe) throw new HttpError(409, "Something already uses that name.");
  }
  if (b.keepsIncome !== undefined || b.funding !== undefined) {
    if (!money) throw new HttpError(403, "Only people who run the budget can change an agency's money.");
    if (b.keepsIncome !== undefined) next.keeps = Boolean(b.keepsIncome);
    if (b.funding !== undefined) { next.funding = intIn(b.funding, 0, MAX_FUNDING, -1); if (next.funding < 0) throw new HttpError(400, `Weekly funding is between $0 and ${dollars(MAX_FUNDING)}.`); }
  }
  let office = a.x == null ? null : { dim: a.dim, x: a.x, y: a.y, z: a.z };
  if (b.office !== undefined) {
    const o = b.office;
    if (o === null) office = null;
    else if (o && [o.x, o.y, o.z].every((v) => Number.isFinite(Number(v)) && Math.abs(Number(v)) < 3e7)) office = { dim: String(o.dim || "Overworld").slice(0, 20), x: Math.floor(Number(o.x)), y: Math.floor(Number(o.y)), z: Math.floor(Number(o.z)) };
    else throw new HttpError(400, "That isn't a place.");
  }
  await sql`UPDATE gov_agencies SET open = ${next.open}::boolean, hours = ${next.hours}::text, place = ${next.place}::text, dim = ${office?.dim ?? null}::text, x = ${office?.x ?? null}::int, y = ${office?.y ?? null}::int, z = ${office?.z ?? null}::int,
                   keeps_income = ${next.keeps}::boolean, funding_cents = ${next.funding}::bigint, last_funded_at = CASE WHEN funding_cents = 0 THEN NULL ELSE last_funded_at END WHERE company_id = ${a.id}`;
  await sql`UPDATE companies SET name = ${next.name}::text, description = ${next.description}::text WHERE id = ${a.id}`;
  if (next.color) await sql`UPDATE companies SET inst_settings = COALESCE(inst_settings, '{}'::jsonb) || ${JSON.stringify({ color: next.color })}::jsonb WHERE id = ${a.id}`;
  if (next.funding !== num(a.funding_cents)) await logCo(sql, a.id, who.name, "weekly funding", next.funding ? `${dollars(next.funding)} a week from ${gov.name}` : "stopped");
  const said = b.open !== undefined && next.open !== a.open ? `${next.name} is ${next.open ? "open" : "closed"}.` : b.office ? `${next.name}'s office is here now.` : `${next.name} saved.`;
  return json({ ok: true, message: said });
}
// POST /api/government/agencies/:id/head { name }   (an empty name removes the director)
export async function agencyHead(request, env, ctx, url, params) {
  const { sql, who, access, body, a, gov } = await agencyAct(request, env, params);
  if (!access.powers.has("agencies")) throw new HttpError(403, "Only the government picks an agency's director.");
  const p = String(body.name || "").trim() ? await findPlayer(sql, body.name) : null;
  if (a.head_xuid && a.head_xuid !== p?.xuid) await sql`DELETE FROM company_members WHERE company_id = ${a.id} AND xuid = ${a.head_xuid}`;
  await sql`UPDATE gov_agencies SET head_xuid = ${p?.xuid || null}::text, head_name = ${p?.gamertag || ""}::text WHERE company_id = ${a.id}`;
  if (!p) return json({ ok: true, message: `${a.name} has no director now.` });
  if (p.xuid !== a.owner_xuid) await sql`INSERT INTO company_members (company_id, xuid, name, role) VALUES (${a.id}::bigint, ${p.xuid}::text, ${p.gamertag}::text, 'cofounder') ON CONFLICT (company_id, xuid) DO NOTHING`;
  await logCo(sql, a.id, who.name, "director", p.gamertag);
  await tell(env, sql, p.xuid, `You're the director of ${a.name}`, `${gov.name} put you in charge of ${a.name}. Run it in the Government app or with /government in game.`, `gov-head-${a.id}`, URL_GOV);
  return json({ ok: true, message: `${p.gamertag} is now the director of ${a.name}.` });
}
// POST /api/government/agencies/:id/money { action: "fund" | "return", amount }
export async function agencyMoney(request, env, ctx, url, params) {
  const { sql, who, gov, access, body, a } = await agencyAct(request, env, params);
  if (!access.powers.has("budget")) throw new HttpError(403, "Only people who run the budget can move an agency's money.");
  const cents = amountOf(body.amount);
  const acct = await companyAccount(sql, a.id, a.name);
  if (body.action === "fund") {
    await payFromGov(env, sql, gov, { cents, category: "agencies", purpose: `Funding for ${a.name}`, toKind: "company", toName: a.name, toAcct: acct.id, toRef: `company:${a.id}`, byName: who.name });
    return json({ ok: true, message: `Gave ${dollars(cents)} to ${a.name}. It's on the public budget.` });
  }
  if (body.action !== "return") throw new HttpError(400, "Unknown action.");
  const left = await transfer(sql, acct.id, (await companyAccount(sql, gov.id, gov.name)).id, cents, { kindOut: "government", kindIn: "agency", memoOut: `Returned to ${gov.name}`, memoIn: `Returned by ${a.name}` });
  if (left === null) throw new HttpError(409, `${a.name} doesn't have ${dollars(cents)}.`);
  await logCo(sql, a.id, who.name, "returned money", dollars(cents));
  return json({ ok: true, message: `${dollars(cents)} went back to ${gov.name}.` });
}
// POST /api/government/agencies/:id/close: waiting fees go back, what's left goes to the government, the team is let go
export async function agencyClose(request, env, ctx, url, params) {
  const { sql, who, gov, access, a } = await agencyAct(request, env, params);
  if (!access.powers.has("agencies")) throw new HttpError(403, "Only the government can close an agency.");
  const [done] = await sql`UPDATE companies SET status = 'delisted', delisted_at = now(), auto_payroll = false WHERE id = ${a.id} AND status = 'active' RETURNING id`;
  if (!done) throw new HttpError(409, "It's already closed.");
  const waiting = await sql`UPDATE gov_requests SET status = 'denied', answer = 'The agency closed.', decided_at = now() WHERE agency_id = ${a.id} AND status = 'pending' RETURNING *`;
  for (const r of waiting) await feeBack(sql, r, a.name).catch((e) => console.error("agency fee refund failed", e));
  await sweepClosed(sql, gov, a);
  await onCompanyEnd(env, sql, { ...a, id: a.id }, "dissolved").catch((e) => console.error("closing the agency's team failed", e));
  await sql`DELETE FROM company_employees WHERE company_id = ${a.id}`;
  await sql`DELETE FROM company_members WHERE company_id = ${a.id}`;
  await logCo(sql, a.id, who.name, "agency closed", a.name);
  return json({ ok: true, message: `${a.name} is closed. Its money went to ${gov.name}. Papers it issued stay valid.` });
}
async function sweepClosed(sql, gov, a) {
  const from = await companyAccount(sql, a.id, a.name), to = await companyAccount(sql, gov.id, gov.name);
  const [b] = await sql`SELECT balance_cents FROM bank_accounts WHERE id = ${Number(from.id)}`;
  if (num(b?.balance_cents) > 0) await transfer(sql, from.id, to.id, num(b.balance_cents), { kindOut: "closed", kindIn: "agency", memoOut: `Closed: returned to ${gov.name}`, memoIn: `${a.name} closed` });
}

// ---------- services and requests ----------
// POST /api/government/agencies/:id/services { id?, name, about, fee, days } or { id, remove: true }
export async function serviceSave(request, env, ctx, url, params) {
  const { sql, body: b, a } = await agencyAct(request, env, params);
  const sid = idOf(b.id);
  if (sid) {
    const [cur] = await sql`SELECT id FROM gov_services WHERE id = ${sid} AND agency_id = ${a.id} AND active`;
    if (!cur) throw new HttpError(404, "That service isn't offered any more.");
    if (b.remove) {
      await sql`UPDATE gov_services SET active = false WHERE id = ${sid}`;
      return json({ ok: true, message: "Service removed. Papers already issued stay valid." });
    }
  }
  const name = await clean(sql, b.name || "", 40, "Name");
  if (name.length < 3) throw new HttpError(400, "Name the service.");
  const about = await opt(sql, b.about, 200, "Description");
  const fee = intIn(b.fee || 0, 0, MAX_SERVICE_FEE, -1), days = intIn(b.days || 0, 0, 365, -1);
  if (fee < 0) throw new HttpError(400, `A fee is between $0 and ${dollars(MAX_SERVICE_FEE)}.`);
  if (days < 0) throw new HttpError(400, "It can last 1 to 365 days, or 0 for no end.");
  if (sid) await sql`UPDATE gov_services SET name = ${name}, about = ${about}, fee_cents = ${fee}::bigint, valid_days = ${days}::int WHERE id = ${sid}`;
  else {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM gov_services WHERE agency_id = ${a.id} AND active`;
    if (n >= MAX_SERVICES) throw new HttpError(400, `An agency can offer up to ${MAX_SERVICES} services.`);
    await sql`INSERT INTO gov_services (agency_id, name, about, fee_cents, valid_days) VALUES (${a.id}::bigint, ${name}::text, ${about}::text, ${fee}::bigint, ${days}::int)`;
  }
  return json({ ok: true, message: `${name} saved.` });
}
async function feeBack(sql, r, agency) {
  const cents = num(r.fee_cents);
  if (cents > 0) await credit(sql, (await playerAccounts(sql, r.xuid)).checking.id, cents, "refund", `${r.service_name}: fee back from ${agency}`);
}
async function issue(sql, r, a, byName, answer = "") {
  const number = docNumber(a.ticker, r.id);
  const [ok] = await sql`UPDATE gov_requests SET status = 'approved', answer = ${answer}::text, decided_by = ${byName}::text, decided_at = now(), number = ${number}::text,
                                expires_at = CASE WHEN valid_days > 0 THEN now() + make_interval(days => valid_days) END WHERE id = ${Number(r.id)} AND status = 'pending' RETURNING *`;
  if (!ok) return null;
  const cents = num(ok.fee_cents);
  if (cents > 0) {
    const gov = a.keeps_income ? null : await government(sql);
    const to = gov || { id: a.id, name: a.name };
    await credit(sql, (await companyAccount(sql, to.id, to.name)).id, cents, "fee", `${r.service_name}: ${r.name}`);
  }
  return ok;
}
// POST /api/government/services/:id/apply { note }
export async function serviceApply(request, env, ctx, url, params) {
  const { sql, who, gov, body } = await act(request, env, null);
  const [s] = await sql`SELECT * FROM gov_services WHERE id = ${idOf(params.id)} AND active`;
  if (!s) throw new HttpError(404, "That service isn't offered any more.");
  const a = await agencyOf(sql, s.agency_id, gov);
  if (!a.open) throw new HttpError(409, `${a.name} is closed right now. Try again when it's open.`);
  const note = await opt(sql, body.note, 300, "Your message");
  const [{ n, same }] = await sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE service_id = ${Number(s.id)})::int AS same FROM gov_requests WHERE xuid = ${who.xuid} AND status = 'pending'`;
  if (same) throw new HttpError(409, "You already asked for that. Wait for the answer.");
  if (n >= MAX_OPEN_REQUESTS) throw new HttpError(429, `You have ${n} requests waiting. Wait for an answer first.`);
  const fee = num(s.fee_cents);
  if (fee > 0) {   // from checking, or the balance in game when checking doesn't have it
    const paid = await take(sql, (await playerAccounts(sql, who.xuid)).checking.id, fee, "fee", `${s.name} (${a.name})`);
    if (paid === null) await debit(env, who.xuid, fee, `${s.name} (${a.name})`);
  }
  let r;
  try {
    [r] = await sql`INSERT INTO gov_requests (service_id, agency_id, service_name, xuid, name, note, fee_cents, valid_days) VALUES (${Number(s.id)}::bigint, ${a.id}::bigint, ${s.name}::text, ${who.xuid}::text, ${who.name}::text, ${note}::text, ${fee}::bigint, ${s.valid_days}::int) RETURNING *`;
  } catch (e) {
    await feeBack(sql, { xuid: who.xuid, fee_cents: fee, service_name: s.name }, a.name);
    throw e;
  }
  const staff = await sql`SELECT xuid FROM company_employees WHERE company_id = ${a.id}`;
  await tell(env, sql, [...new Set([a.head_xuid || a.owner_xuid, ...staff.map((e) => e.xuid)])].filter((v) => v && v !== who.xuid), `${a.name}: new request`, `${who.name} asks for: ${s.name}.${note ? ` "${note}"` : ""}`, `gov-req-${a.id}`, URL_GOV);
  return json({ ok: true, message: `Sent to ${a.name}.${fee ? ` ${dollars(fee)} is held until they answer. You get it back if they say no.` : " You'll hear back when they answer."}` });
}
// GET /api/government/desk: requests waiting at every agency this person works for (or all of them)
export async function desk(request, env) {
  const { sql, who, gov, access } = await start(request, env);
  if (!gov) return json({ ok: true, requests: [] });
  const all = access.powers.has("agencies"), x = who.xuid || "";
  const rows = await sql`
    SELECT r.*, c.name AS agency FROM gov_requests r JOIN gov_agencies a ON a.company_id = r.agency_id JOIN companies c ON c.id = a.company_id
     WHERE a.gov_id = ${gov.id} AND c.status = 'active' AND r.status = 'pending' AND (${all}::boolean OR (${x} <> '' AND (a.head_xuid = ${x} OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${x})))) ORDER BY r.id LIMIT 100`;
  // job applications: for the people who can hire there
  const jobs = await sql`
    SELECT p.id, p.name, p.message, p.answers, p.created_at, j.title, j.wage_cents, c.name AS agency FROM company_applications p JOIN company_jobs j ON j.id = p.job_id JOIN gov_agencies a ON a.company_id = p.company_id JOIN companies c ON c.id = a.company_id
     WHERE a.gov_id = ${gov.id} AND c.status = 'active' AND p.status = 'pending' AND (${all}::boolean OR (${x} <> '' AND a.head_xuid = ${x})) ORDER BY p.id LIMIT 100`;
  return json({ ok: true, requests: rows.map((r) => ({ ...shapeRequest(r), locked: r.xuid === x && !access.leader })),
    jobs: jobs.map((p) => ({ id: Number(p.id), name: p.name, message: p.message || "", answers: Array.isArray(p.answers) ? p.answers : [], job: p.title, wage: num(p.wage_cents), agency: p.agency, at: p.created_at })) });
}
// POST /api/government/requests/:id { action: "approve" | "deny" | "revoke" | "withdraw", answer }
export async function requestAction(request, env, ctx, url, params) {
  const { sql, who, gov, access, body } = await act(request, env, null);
  const [r] = await sql`SELECT * FROM gov_requests WHERE id = ${idOf(params.id)}`;
  if (!r) throw new HttpError(404, "That request isn't here.");
  if (body.action === "withdraw") {
    if (r.xuid !== who.xuid) throw new HttpError(403, "That isn't your request.");
    const [ok] = await sql`UPDATE gov_requests SET status = 'withdrawn', decided_at = now() WHERE id = ${Number(r.id)} AND status = 'pending' RETURNING id`;
    if (!ok) throw new HttpError(409, "It was already answered.");
    await feeBack(sql, r, "the government");
    return json({ ok: true, message: num(r.fee_cents) ? "Withdrawn. The fee is back in your checking." : "Withdrawn." });
  }
  const a = await agencyOf(sql, r.agency_id, gov);
  if (!(await agencyRole(sql, a, who, access))) throw new HttpError(403, `Only the people who work at ${a.name} can answer requests.`);
  if (r.xuid === who.xuid && !access.leader) throw new HttpError(403, "Someone else has to answer your own request.");
  const answer = await opt(sql, body.answer, 200, "Your answer");
  if (body.action === "approve") {
    const done = await issue(sql, r, a, who.name, answer);
    if (!done) throw new HttpError(409, "It was already answered.");
    await logCo(sql, a.id, who.name, "approved a paper", `${r.service_name} for ${r.name}, No. ${done.number}`);
    await tell(env, sql, r.xuid, `${a.name}: ${r.service_name} approved`, `Your document is No. ${done.number}.${answer ? ` ${answer}` : ""}`, `gov-doc-${r.id}`, URL_GOV);
    return json({ ok: true, message: `Approved. ${r.name} got document No. ${done.number}.` });
  }
  if (body.action === "deny") {
    const [ok] = await sql`UPDATE gov_requests SET status = 'denied', answer = ${answer}::text, decided_by = ${who.name}::text, decided_at = now() WHERE id = ${Number(r.id)} AND status = 'pending' RETURNING id`;
    if (!ok) throw new HttpError(409, "It was already answered.");
    await feeBack(sql, r, a.name);
    await logCo(sql, a.id, who.name, "denied a paper", `${r.service_name} for ${r.name}`);
    await tell(env, sql, r.xuid, `${a.name}: ${r.service_name} denied`, `${answer || "They said no."}${num(r.fee_cents) ? " The fee is back in your checking." : ""}`, `gov-doc-${r.id}`, URL_GOV);
    return json({ ok: true, message: "Denied. The fee went back." });
  }
  if (body.action === "revoke") {
    const [ok] = await sql`UPDATE gov_requests SET status = 'revoked', answer = ${answer}::text, decided_by = ${who.name}::text, decided_at = now() WHERE id = ${Number(r.id)} AND status = 'approved' RETURNING number`;
    if (!ok) throw new HttpError(409, "That document isn't valid any more.");
    await logCo(sql, a.id, who.name, "took back a paper", `${r.service_name} of ${r.name}, No. ${ok.number}`);
    await tell(env, sql, r.xuid, `${a.name} revoked your ${r.service_name}`, answer || `Document No. ${ok.number} isn't valid any more.`, `gov-doc-${r.id}`, URL_GOV);
    return json({ ok: true, message: `Document No. ${ok.number} is revoked.` });
  }
  throw new HttpError(400, "Unknown action.");
}
// GET /api/government/documents/:number: is a document real?
export async function documentCheck(request, env, ctx, url, params) {
  const { sql } = await start(request, env);
  const number = String(params.number || "").trim().toUpperCase().slice(0, 20);
  const [co] = await sql`SELECT name, entity, entity_number, created_at, status, sales_stopped_at FROM companies WHERE entity_number = ${number}`;
  if (co) return json({ ok: true, document: { number, service: `Certificate of a ${ENTITIES[co.entity]?.name || "company"}`, agency: "Company registry", name: co.name, status: co.status !== "active" ? "expired" : co.sales_stopped_at ? "suspended" : "valid", issued: day(co.created_at), expires: null } });
  const [card] = await sql`SELECT name, status, issued_at FROM gov_ids WHERE number = ${number}`;
  if (card) return json({ ok: true, document: { number, service: "GalaxySMP ID", agency: "DMV", name: card.name, status: card.status === "valid" ? "valid" : "revoked", issued: day(card.issued_at), expires: null } });
  const [r] = await sql`SELECT r.*, c.name AS agency FROM gov_requests r JOIN companies c ON c.id = r.agency_id WHERE r.number = ${number}`;
  if (!r) throw new HttpError(404, "No document has that number.");
  const d = shapeRequest(r);
  return json({ ok: true, document: { number: d.number, service: d.service, agency: d.agency, name: d.name, status: d.status === "approved" ? "valid" : d.status, issued: day(d.at), expires: d.expiresAt ? day(d.expiresAt) : null } });
}

// ---------- officials ----------
// POST /api/government/officials { name, title, powers, salary } or { name, remove: true }   (the President)
export async function officialSave(request, env) {
  const { sql, who, gov, access, body } = await act(request, env, null);
  if (!access.leader) throw new HttpError(403, "Only the President appoints officials.");
  const p = await findPlayer(sql, body.name);
  if (body.remove) {
    const [gone] = await sql`DELETE FROM gov_officials WHERE gov_id = ${gov.id} AND xuid = ${p.xuid} RETURNING title`;
    if (!gone) throw new HttpError(404, `${p.gamertag} isn't an official.`);
    await logCo(sql, gov.id, who.name, "removed an official", `${p.gamertag}, ${gone.title}`);
    await tell(env, sql, p.xuid, `You left ${gov.name}`, `You're no longer ${gone.title}.`, "gov-official", URL_GOV);
    return json({ ok: true, message: `${p.gamertag} is no longer ${gone.title}.` });
  }
  if (p.xuid === gov.owner_xuid) throw new HttpError(400, `${p.gamertag} already leads the government.`);
  const title = await clean(sql, body.title || "", 32, "Title");
  if (title.length < 3) throw new HttpError(400, "Give them a title, like Secretary of the Treasury.");
  const powers = [...new Set((Array.isArray(body.powers) ? body.powers : []).filter((k) => POWER_KEYS.includes(k)))];
  const salary = intIn(body.salary || 0, 0, MAX_SALARY, -1);
  if (salary < 0) throw new HttpError(400, `A salary is between $0 and ${dollars(MAX_SALARY)} a week.`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM gov_officials WHERE gov_id = ${gov.id} AND xuid <> ${p.xuid}`;
  if (n >= MAX_OFFICIALS) throw new HttpError(400, `A government can have up to ${MAX_OFFICIALS} officials.`);
  const [row] = await sql`INSERT INTO gov_officials (gov_id, xuid, name, title, powers, salary_cents) VALUES (${gov.id}::bigint, ${p.xuid}::text, ${p.gamertag}::text, ${title}::text, ${JSON.stringify(powers)}::jsonb, ${salary}::bigint)
            ON CONFLICT (gov_id, xuid) DO UPDATE SET name = EXCLUDED.name, title = EXCLUDED.title, powers = EXCLUDED.powers, salary_cents = EXCLUDED.salary_cents RETURNING (xmax = 0) AS fresh`;
  await logCo(sql, gov.id, who.name, row?.fresh ? "appointed an official" : "changed an official", `${p.gamertag}, ${title}`);
  if (row?.fresh) {
    await tell(env, sql, p.xuid, `You're now ${title}`, `${who.name} appointed you to ${gov.name}.${salary ? ` You're paid ${dollars(salary)} a week.` : ""}`, "gov-official", URL_GOV);
    await timeline(sql, { xuid: p.xuid, name: p.gamertag }, `was appointed ${title}`, gov.name, `gov-official:${gov.id}:${p.xuid}:${title}`);
  }
  return json({ ok: true, message: `${p.gamertag} is ${title}${salary ? `, paid ${dollars(salary)} a week` : ""}.` });
}

// ---------- laws ----------
// POST /api/government/laws { title, body, category, fine, jail, mode: "vote" | "sign", days }
export async function lawCreate(request, env) {
  const { sql, who, gov, access, body: b } = await act(request, env, "laws");
  const title = await clean(sql, b.title || "", 60, "Title");
  if (title.length < 3) throw new HttpError(400, "Give the law a title.");
  const text = await clean(sql, b.body || "", 800, "The law");
  if (text.length < 5) throw new HttpError(400, "Write what the law says.");
  const category = Object.hasOwn(LAW_CATEGORIES, b.category) ? b.category : "other";
  const fine = intIn(b.fine || 0, 0, MAX_LAW_FINE, -1), jail = intIn(b.jail || 0, 0, MAX_LAW_JAIL, -1);
  if (fine < 0) throw new HttpError(400, `A law's fine is up to ${dollars(MAX_LAW_FINE)}.`);
  if (jail < 0) throw new HttpError(400, `A law's jail time is up to ${MAX_LAW_JAIL} minutes.`);
  const sign = b.mode === "sign";
  if (sign && !access.leader) throw new HttpError(403, "Only the President can issue an executive order.");
  const days = VOTE_DAYS.includes(Number(b.days)) ? Number(b.days) : 2;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM gov_laws WHERE gov_id = ${gov.id} AND status = 'voting'`;
  if (!sign && n >= 5) throw new HttpError(429, "Five votes are open already. Wait for one to end.");
  const [l] = await sql`INSERT INTO gov_laws (gov_id, title, body, category, fine_cents, jail_minutes, status, by_name, vote_ends_at, enacted_at, how, signed_by)
                        VALUES (${gov.id}::bigint, ${title}::text, ${text}::text, ${category}::text, ${fine}::bigint, ${jail}::int, ${sign ? "active" : "voting"}::text, ${who.name}::text,
                                ${sign ? null : new Date(Date.now() + days * DAY).toISOString()}::timestamptz, ${sign ? new Date().toISOString() : null}::timestamptz, ${sign ? "order" : "bill"}::text, ${sign ? who.name : null}::text) RETURNING id`;
  await logCo(sql, gov.id, who.name, sign ? "issued an executive order" : "introduced a bill", title);
  await timeline(sql, who, sign ? `issued an executive order: ${title}` : `introduced a bill: ${title}`, text.slice(0, 200), `gov-law:${l.id}:${sign ? "signed" : "vote"}`);
  return json({ ok: true, id: Number(l.id), message: sign ? `Executive Order ${l.id} is in force: ${title}.` : `Bill ${l.id} is up for a vote for ${days} day${days === 1 ? "" : "s"}. It passes with at least ${MIN_VOTES} votes and more yes than no, then goes to the President.` });
}
// POST /api/government/laws/:id/vote { yes }
export async function lawVote(request, env, ctx, url, params) {
  const { sql, who, body } = await act(request, env, null);
  if (typeof body.yes !== "boolean") throw new HttpError(400, "Vote yes or no.");
  const id = idOf(params.id);
  const [v] = await sql`INSERT INTO gov_votes (law_id, xuid, yes) SELECT id, ${who.xuid}::text, ${body.yes}::boolean FROM gov_laws WHERE id = ${id} AND status = 'voting' AND vote_ends_at > now()
                        ON CONFLICT (law_id, xuid) DO UPDATE SET yes = EXCLUDED.yes RETURNING law_id`;
  if (!v) throw new HttpError(409, "That vote is over.");
  await sql`UPDATE gov_laws l SET yes = t.y, no = t.n FROM (SELECT count(*) FILTER (WHERE yes)::int AS y, count(*) FILTER (WHERE NOT yes)::int AS n FROM gov_votes WHERE law_id = ${id}) t WHERE l.id = ${id}`;
  return json({ ok: true, message: `You voted ${body.yes ? "yes" : "no"}. You can change it until the vote ends.` });
}
// POST /api/government/laws/:id { action: "sign" | "veto" | "withdraw" | "repeal", note }
// The President signs or vetoes a bill that passed. A veto needs a reason, and a bill that two thirds voted for can't be vetoed.
export async function lawAction(request, env, ctx, url, params) {
  const { sql, who, gov, access, body } = await act(request, env, "laws");
  const id = idOf(params.id);
  let l;
  if (body.action === "sign") {
    if (!access.leader) throw new HttpError(403, "Only the President can sign a bill.");
    [l] = await sql`UPDATE gov_laws SET status = 'active', enacted_at = now(), signed_by = ${who.name}::text WHERE id = ${id} AND status = 'passed' RETURNING title`;
  } else if (body.action === "veto") {
    if (!access.leader) throw new HttpError(403, "Only the President can veto a bill.");
    const note = await clean(sql, body.note || "", 200, "The reason");
    if (note.length < 3) throw new HttpError(400, "Tell the players why you're vetoing it.");
    const [b] = await sql`SELECT yes, no FROM gov_laws WHERE id = ${id} AND status = 'passed'`;
    if (b && vetoProof(b.yes, b.no)) throw new HttpError(409, "At least two thirds voted yes, so it can't be vetoed.");
    [l] = await sql`UPDATE gov_laws SET status = 'vetoed', ended_at = now(), note = ${note}::text WHERE id = ${id} AND status = 'passed' RETURNING title`;
  } else if (body.action === "withdraw") [l] = await sql`UPDATE gov_laws SET status = 'withdrawn', ended_at = now() WHERE id = ${id} AND status = 'voting' RETURNING title`;
  else if (body.action === "repeal") {
    if (!access.leader) throw new HttpError(403, "Only the President can repeal a law.");
    [l] = await sql`UPDATE gov_laws SET status = 'repealed', ended_at = now() WHERE id = ${id} AND status = 'active' RETURNING title`;
  } else throw new HttpError(400, "Unknown action.");
  if (!l) throw new HttpError(409, "That law already changed. Load the page again.");
  await logCo(sql, gov.id, who.name, { sign: "signed a bill into law", veto: "vetoed a bill", withdraw: "called off a vote", repeal: "repealed a law" }[body.action], l.title);
  if (body.action !== "withdraw") await timeline(sql, who, `${{ sign: "signed a bill into law", veto: "vetoed a bill", repeal: "repealed a law" }[body.action]}: ${l.title}`, "", `gov-law:${id}:${body.action}`);
  return json({ ok: true, message: { sign: `You signed it. ${l.title} is now law.`, veto: `You vetoed ${l.title}. Everyone can read why.`, withdraw: `The vote on ${l.title} is off.`, repeal: `${l.title} isn't a law any more.` }[body.action] });
}

// ---------- petitions and notices ----------
// POST /api/government/petitions { title, body }
export async function petitionCreate(request, env) {
  const { sql, who, gov, body } = await act(request, env, null);
  const title = await clean(sql, body.title || "", 60, "Title");
  if (title.length < 3) throw new HttpError(400, "Say what you're asking for.");
  const text = await clean(sql, body.body || "", 500, "Your petition");
  if (text.length < 5) throw new HttpError(400, "Write why the government should do it.");
  const [p] = await sql`INSERT INTO gov_petitions (gov_id, title, body, xuid, name) VALUES (${gov.id}::bigint, ${title}::text, ${text}::text, ${who.xuid}::text, ${who.name}::text) ON CONFLICT DO NOTHING RETURNING id`;
  if (!p) throw new HttpError(409, "You already have an open petition. Close it to start another.");
  await sql`INSERT INTO gov_petition_signs (petition_id, xuid) VALUES (${Number(p.id)}::bigint, ${who.xuid}::text) ON CONFLICT DO NOTHING`;
  const officials = await sql`SELECT xuid FROM gov_officials WHERE gov_id = ${gov.id} AND powers ? 'petitions'`;
  await tell(env, sql, [gov.owner_xuid, ...officials.map((o) => o.xuid)].filter((x) => x !== who.xuid), "New petition", `${who.name}: ${title}`, "gov-petition", URL_GOV);
  return json({ ok: true, id: Number(p.id), message: "Your petition is up. Other players can sign it, and the government answers it." });
}
// POST /api/government/petitions/:id { action: "sign" | "unsign" | "close" | "accept" | "decline" | "remove", answer }
export async function petitionAction(request, env, ctx, url, params) {
  const { sql, who, gov, access, body } = await act(request, env, null);
  const [p] = await sql`SELECT * FROM gov_petitions WHERE id = ${idOf(params.id)} AND gov_id = ${gov.id}`;
  if (!p) throw new HttpError(404, "That petition isn't here.");
  const id = Number(p.id);
  if (body.action === "remove") {   // staff clean up
    if (!access.leader && !can(who.user, "manage_economy")) throw new HttpError(403, "Only the President and staff can remove a petition.");
    await sql`UPDATE gov_petitions SET status = 'closed', answered_by = ${who.name}::text, answered_at = now() WHERE id = ${id}`;
    return json({ ok: true, message: "Petition removed." });
  }
  if (p.status !== "open") throw new HttpError(409, "That petition was already answered.");
  if (body.action === "sign") {
    await sql`INSERT INTO gov_petition_signs (petition_id, xuid) VALUES (${id}::bigint, ${who.xuid}::text) ON CONFLICT DO NOTHING`;
    return json({ ok: true, message: "You signed it." });
  }
  if (body.action === "unsign") {
    await sql`DELETE FROM gov_petition_signs WHERE petition_id = ${id} AND xuid = ${who.xuid}`;
    return json({ ok: true, message: "Your name is off it." });
  }
  if (body.action === "close") {
    if (p.xuid !== who.xuid) throw new HttpError(403, "That isn't your petition.");
    await sql`UPDATE gov_petitions SET status = 'closed', answered_at = now() WHERE id = ${id} AND status = 'open'`;
    return json({ ok: true, message: "Your petition is closed." });
  }
  if (!["accept", "decline"].includes(body.action)) throw new HttpError(400, "Unknown action.");
  if (!access.powers.has("petitions")) throw new HttpError(403, "Only the government answers petitions.");
  const answer = await clean(sql, body.answer || "", 300, "Your answer");
  if (answer.length < 2) throw new HttpError(400, "Write an answer. Everybody can see it.");
  const [ok] = await sql`UPDATE gov_petitions SET status = ${body.action === "accept" ? "accepted" : "declined"}::text, answer = ${answer}::text, answered_by = ${who.name}::text, answered_at = now() WHERE id = ${id} AND status = 'open' RETURNING id`;
  if (!ok) throw new HttpError(409, "That petition was already answered.");
  await logCo(sql, gov.id, who.name, `${body.action === "accept" ? "accepted" : "declined"} a petition`, p.title);
  await tell(env, sql, p.xuid, `${gov.name} answered your petition`, `${body.action === "accept" ? "Accepted" : "Declined"}: ${answer}`, `gov-petition-${id}`, URL_GOV);
  return json({ ok: true, message: "Answered." });
}
// POST /api/government/notices { title, body, agency } or { id, remove: true }
export async function noticeSave(request, env) {
  const { sql, who, gov, access, body } = await act(request, env, null);
  const mayPost = async (agencyId) => {
    if (access.powers.has("petitions")) return true;
    return Boolean(agencyId) && (await agencyRole(sql, await agencyOf(sql, agencyId, gov), who, access)) === "lead";
  };
  if (body.remove) {
    const [n] = await sql`SELECT * FROM gov_notices WHERE id = ${idOf(body.id)} AND gov_id = ${gov.id}`;
    if (!n) throw new HttpError(404, "That notice isn't here.");
    if (!can(who.user, "manage_economy") && !(await mayPost(n.agency_id))) throw new HttpError(403, "Only the government can remove a notice.");
    await sql`DELETE FROM gov_notices WHERE id = ${Number(n.id)}`;
    return json({ ok: true, message: "Notice removed." });
  }
  const agency = idOf(body.agency) || null;
  if (!(await mayPost(agency))) throw new HttpError(403, "Only the government can post notices.");
  if (agency) await agencyOf(sql, agency, gov);
  // an alert is a notice that shows on top of every page of the app until it runs out (the government's officials only)
  const level = Object.hasOwn(ALERT_LEVELS, body.level) ? body.level : "", hours = ALERT_HOURS.includes(Number(body.hours)) ? Number(body.hours) : 24;
  if (level && !access.powers.has("petitions")) throw new HttpError(403, "Only the government's officials can send an alert.");
  const title = await clean(sql, body.title || "", 60, "Title");
  const text = await clean(sql, body.body || "", 500, "The notice");
  if (title.length < 3 || text.length < 3) throw new HttpError(400, "A notice needs a title and a text.");
  await sql`INSERT INTO gov_notices (gov_id, agency_id, title, body, by_name, level, until) VALUES (${gov.id}::bigint, ${agency}::bigint, ${title}::text, ${text}::text, ${who.name}::text, ${level}::text, ${level ? new Date(Date.now() + hours * 3_600_000).toISOString() : null}::timestamptz)`;
  await logCo(sql, agency || gov.id, who.name, level ? "sent an alert" : "posted a notice", title);
  return json({ ok: true, message: level ? "Sent. It's on top of every page of the Government app." : "Posted. Everybody sees it on the Government page and in /government." });
}

// ---------- taxes ----------
// POST /api/government/taxes { sales (basis points), propertyRate (cents per block a week) }
export async function taxesSave(request, env) {
  const { sql, who, gov, body } = await act(request, env, "taxes");
  if (body.sales !== undefined) {
    const bp = intIn(body.sales, 0, SALES_TAX_MAX_BP, -1);
    if (bp < 0) throw new HttpError(400, `Sales tax is between 0% and ${SALES_TAX_MAX_BP / 100}%.`);
    await sql`UPDATE companies SET inst_settings = COALESCE(inst_settings, '{}'::jsonb) || ${JSON.stringify({ salesTaxBp: bp })}::jsonb WHERE id = ${gov.id}`;
  }
  if (body.propertyRate !== undefined) {
    const rate = intIn(body.propertyRate, 0, PROPERTY_RATE_MAX, -1);
    if (rate < 0) throw new HttpError(400, `Property tax is between $0 and ${dollars(PROPERTY_RATE_MAX)} a block.`);
    const next = { ...(await settings(sql)), taxRate: rate };
    await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('bank', ${JSON.stringify(next)}::jsonb, ${who.name}::text) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  }
  await logCo(sql, gov.id, who.name, "set the taxes", [body.sales !== undefined && `sales tax ${Number(body.sales) / 100}%`, body.propertyRate !== undefined && `property tax ${dollars(Number(body.propertyRate))} a block`].filter(Boolean).join(", "));
  return json({ ok: true, message: "Tax rates saved. Everybody can see them on the Government page." });
}
// Sales tax rate right now, in basis points (0 with no government)
export async function salesTaxRate(sql) {
  const gov = await government(sql);
  return gov ? { bp: Number(instSettings(gov).salesTaxBp) || 0, gov } : { bp: 0, gov: null };
}

// ---------- for the game server (added to /api/plugin/bank/cards): laws officers can cite, and agency names ----------
export async function pluginInfo(sql) {
  const gov = await government(sql);
  if (!gov) return { government: { name: "", laws: [], agencies: [] } };
  const [laws, agencies] = await Promise.all([
    sql`SELECT id, title, fine_cents, jail_minutes FROM gov_laws WHERE gov_id = ${gov.id} AND status = 'active' ORDER BY title LIMIT 60`,
    sql`SELECT c.id, c.name, a.kind, a.open FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${gov.id} AND c.status = 'active' ORDER BY c.name`,
  ]);
  return { government: { name: gov.name, laws: laws.map((l) => ({ id: Number(l.id), title: l.title, fine: num(l.fine_cents), jail: l.jail_minutes })), agencies: agencies.map((a) => ({ id: Number(a.id), name: a.name, kind: a.kind, open: a.open })) } };
}

// ---------- every 5 minutes: votes end, salaries and weekly funding ----------
export async function cron(env) {
  const sql = getDb(env);
  const gov = await government(sql);
  if (!gov) return;
  const over = await sql`SELECT * FROM gov_laws WHERE gov_id = ${gov.id} AND status = 'voting' AND vote_ends_at <= now()`;
  for (const l of over) {
    const pass = votePassed(l.yes, l.no);
    const [ok] = await sql`UPDATE gov_laws SET status = ${pass ? "passed" : "rejected"}::text, sign_by = ${pass ? new Date(Date.now() + SIGN_DAYS * DAY).toISOString() : null}::timestamptz, ended_at = ${pass ? null : new Date().toISOString()}::timestamptz WHERE id = ${Number(l.id)} AND status = 'voting' RETURNING id`;
    if (ok) await timeline(sql, null, `${pass ? "passed a bill" : "voted down a bill"}: ${l.title}`, `${l.yes} yes, ${l.no} no${pass ? ". It's on the President's desk." : ""}`, `gov-law:${l.id}:${pass ? "passed" : "failed"}`);
  }
  // a bill the President leaves alone becomes law without a signature
  const left = await sql`UPDATE gov_laws SET status = 'active', enacted_at = now() WHERE gov_id = ${gov.id} AND status = 'passed' AND sign_by <= now() RETURNING id, title`;
  for (const l of left) await timeline(sql, null, `passed a law without a signature: ${l.title}`, "", `gov-law:${l.id}:unsigned`);
  // Claim the week first so nobody is paid twice; give it back if the government can't pay, and try again next time.
  const due = await sql`SELECT * FROM gov_officials WHERE gov_id = ${gov.id} AND salary_cents > 0 AND last_paid_at <= now() - interval '7 days'`;
  for (const o of due) {
    const [claim] = await sql`UPDATE gov_officials SET last_paid_at = now() WHERE gov_id = ${gov.id} AND xuid = ${o.xuid} AND last_paid_at <= now() - interval '7 days' RETURNING xuid`;
    if (!claim) continue;
    try {
      const to = (await playerAccounts(sql, o.xuid)).checking.id;
      await payFromGov(env, sql, gov, { cents: num(o.salary_cents), category: "salaries", purpose: `${o.title}, weekly salary`, toKind: "player", toName: o.name, toAcct: to, toRef: `player:${o.xuid}`, byName: "Automatic" });
    } catch (e) {
      await sql`UPDATE gov_officials SET last_paid_at = ${new Date(o.last_paid_at).toISOString()}::timestamptz WHERE gov_id = ${gov.id} AND xuid = ${o.xuid}`;
      if (!(e instanceof HttpError)) console.error("official's salary failed", e);
    }
  }
  const fund = await sql`SELECT a.*, c.name FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${gov.id} AND c.status = 'active' AND a.funding_cents > 0 AND (a.last_funded_at IS NULL OR a.last_funded_at <= now() - interval '7 days')`;
  for (const a of fund) {
    const id = Number(a.company_id);
    const [claim] = await sql`UPDATE gov_agencies SET last_funded_at = now() WHERE company_id = ${id} AND (last_funded_at IS NULL OR last_funded_at <= now() - interval '7 days') RETURNING company_id`;
    if (!claim) continue;
    try {
      await payFromGov(env, sql, gov, { cents: num(a.funding_cents), category: "agencies", purpose: `Weekly funding for ${a.name}`, toKind: "company", toName: a.name, toAcct: (await companyAccount(sql, id, a.name)).id, toRef: `company:${id}`, byName: "Automatic" });
    } catch (e) {
      await sql`UPDATE gov_agencies SET last_funded_at = ${a.last_funded_at ? new Date(a.last_funded_at).toISOString() : null}::timestamptz WHERE company_id = ${id}`;
      if (!(e instanceof HttpError)) console.error("agency funding failed", e);
    }
  }
}

export const routes = [
  ["GET", "/api/government", view],
  ["GET", "/api/government/desk", desk],
  ["POST", "/api/government/agencies", agencyCreate],
  ["GET", "/api/government/agencies/:id", agencyView],
  ["POST", "/api/government/agencies/:id", agencySave],
  ["POST", "/api/government/agencies/:id/head", agencyHead],
  ["POST", "/api/government/agencies/:id/money", agencyMoney],
  ["POST", "/api/government/agencies/:id/close", agencyClose],
  ["POST", "/api/government/agencies/:id/services", serviceSave],
  ["POST", "/api/government/services/:id/apply", serviceApply],
  ["POST", "/api/government/requests/:id", requestAction],
  ["GET", "/api/government/documents/:number", documentCheck],
  ["POST", "/api/government/officials", officialSave],
  ["POST", "/api/government/laws", lawCreate],
  ["POST", "/api/government/laws/:id", lawAction],
  ["POST", "/api/government/laws/:id/vote", lawVote],
  ["POST", "/api/government/petitions", petitionCreate],
  ["POST", "/api/government/petitions/:id", petitionAction],
  ["POST", "/api/government/notices", noticeSave],
  ["POST", "/api/government/taxes", taxesSave],
];
