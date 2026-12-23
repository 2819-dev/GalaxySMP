// Starting and running the government as a whole (the Government app: Government > Start, and the Desk).
//   * The server owner starts it: a name, a colour, and the agencies to open with it (gov-math.js).
//   * The President and the server owner change its look and can hand it to another player.
//   * The Desk's overview: money, taxes, how every agency is doing, and what officials did lately.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { idDeskOpen } from "../lib/entity.js";
import { AGENCY_KINDS, READY_LAWS } from "../../public/js/gov-math.js";
import { me, linked, clean } from "./stocks.js";
import { companyAccount, num } from "./bank.js";
import { government, createInstitution, handOver, instSettings } from "./banks.js";
import { govAccess, govLog } from "./budget.js";
import { openAgency } from "./government.js";

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");

async function begin(request, env, write = "") {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `govrun${write}:${who.user.id}`);
  const gov = await government(sql);
  return { sql, who, gov, access: await govAccess(env, sql, who, gov) };
}
async function president(request, env, write) {
  const x = await begin(request, env, write);
  if (!x.gov) throw new HttpError(404, "There's no government yet.");
  if (!x.access.leader) throw new HttpError(403, "Only the President can do that.");
  return x;
}

// POST /api/government/start { name, color, slogan, agencies: [kinds], laws: [READY_LAWS keys] }   (the server owner)
export async function start(request, env) {
  const { sql, who, gov } = await begin(request, env, "start");
  if (!siteOwner(env, who.user)) throw new HttpError(403, "Only the server owner can start the government.");
  if (gov) throw new HttpError(409, `${gov.name} already runs the server.`);
  const body = await readJson(request);
  const slogan = String(body.slogan || "").trim() ? await clean(sql, body.slogan, 60, "The line under the name") : "";
  const made = await createInstitution(sql, who, "government", body);
  if (slogan) await sql`UPDATE companies SET inst_settings = COALESCE(inst_settings, '{}'::jsonb) || ${JSON.stringify({ slogan })}::jsonb WHERE id = ${made.id}`;
  await govLog(sql, made.id, who.name, "started the government", made.name);
  // its agencies, ready to work. One that can't open (a company took its name) doesn't stop the others.
  const kinds = [...new Set(Array.isArray(body.agencies) ? body.agencies : [])].filter((k) => k !== "custom" && Object.hasOwn(AGENCY_KINDS, k));
  const now = await government(sql), missed = [];
  for (const kind of kinds) {
    const K = AGENCY_KINDS[kind];
    try { await openAgency(sql, who, now, { kind, name: K.example }); }
    catch (e) { if (!(e instanceof HttpError)) console.error("opening an agency failed", e); missed.push(K.example); }
  }
  const opened = kinds.length - missed.length;
  // the laws picked on the start page, signed by the new President right away
  const laws = READY_LAWS.filter((l) => Array.isArray(body.laws) && body.laws.includes(l.key));
  for (const l of laws) await sql`INSERT INTO gov_laws (gov_id, title, body, category, fine_cents, jail_minutes, status, by_name, enacted_at, how, signed_by)
    VALUES (${made.id}::bigint, ${l.title}::text, ${l.body}::text, ${l.category}::text, ${l.fine}::bigint, ${l.jail}::int, 'active', ${who.name}::text, now(), 'order', ${who.name}::text)`;
  if (laws.length) await govLog(sql, made.id, who.name, "signed the first laws", laws.map((l) => l.title).join(", ").slice(0, 200));
  return json({ ok: true, id: made.id, missed, message: `${made.name} is running${opened ? ` with ${opened} ${opened === 1 ? "agency" : "agencies"}${laws.length ? ` and ${laws.length} ${laws.length === 1 ? "law" : "laws"}` : ""}` : ""}.${missed.length ? ` Not opened, because a company already has that name: ${missed.join(", ")}. Open them from the Desk with another name.` : ""}` });
}

// POST /api/government/settings { name, description, slogan, color }
export async function save(request, env) {
  const { sql, who, gov } = await president(request, env, "set");
  const b = await readJson(request);
  const name = await clean(sql, b.name || "", 28, "Name");
  if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
  if (name !== gov.name) {
    const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE lower(name) = lower(${name}) AND id <> ${gov.id} LIMIT 1`;
    if (dupe) throw new HttpError(409, "Something already uses that name.");
  }
  const slogan = String(b.slogan || "").trim() ? await clean(sql, b.slogan, 60, "The line under the name") : "";
  const look = { slogan, ...(COLOR_RE.test(String(b.color || "")) ? { color: String(b.color) } : {}) };
  await sql`UPDATE companies SET name = ${name}::text, inst_settings = COALESCE(inst_settings, '{}'::jsonb) || ${JSON.stringify(look)}::jsonb WHERE id = ${gov.id}`;
  await govLog(sql, gov.id, who.name, "changed the government's details", name);
  return json({ ok: true, message: `${name} saved.` });
}

// POST /api/government/handover { to: gamertag }: a new President. Every agency goes with it.
export async function handover(request, env) {
  const { sql, who, gov } = await president(request, env, "hand");
  const b = await readJson(request);
  const message = await handOver(env, sql, who, { ...gov, settings: instSettings(gov) }, b.to);
  await govLog(sql, gov.id, who.name, "handed the government over", message);
  return json({ ok: true, message });
}

// GET /api/government/overview: for officials. Money, taxes, how each agency is doing, and what was done lately.
export async function overview(request, env) {
  const { sql, gov, access } = await begin(request, env);
  if (!gov || !(access.leader || access.powers.size)) throw new HttpError(403, "Only officials of the government see this.");
  const acct = await companyAccount(sql, gov.id, gov.name);
  const [[flow], [tax], agencies, log, [people], idDesk] = await Promise.all([
    sql`SELECT COALESCE(sum(cents) FILTER (WHERE cents > 0), 0)::bigint AS inc, COALESCE(-sum(cents) FILTER (WHERE cents < 0), 0)::bigint AS out
          FROM bank_tx WHERE account_id = ${Number(acct.id)}::bigint AND created_at > now() - interval '30 days'`,
    sql`SELECT COALESCE(sum(cents - paid_cents) FILTER (WHERE status IN ('due', 'overdue')), 0)::bigint AS open, count(DISTINCT xuid) FILTER (WHERE status = 'overdue')::int AS late FROM bank_tax_bills`,
    sql`SELECT c.id, c.name, a.head_name, a.x IS NOT NULL AS office,
               (SELECT count(*) FROM company_employees e WHERE e.company_id = c.id)::int AS staff,
               (SELECT balance_cents FROM bank_accounts b WHERE b.company_id = c.id AND b.kind = 'company') AS balance,
               (SELECT COALESCE(sum(t.cents), 0) FROM bank_tx t JOIN bank_accounts b ON b.id = t.account_id WHERE b.company_id = c.id AND b.kind = 'company' AND t.cents > 0 AND t.created_at > now() - interval '30 days')::bigint AS income,
               q.waiting, q.answered, q.hours, q.oldest
          FROM gov_agencies a JOIN companies c ON c.id = a.company_id
          LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE status = 'pending')::int AS waiting, min(created_at) FILTER (WHERE status = 'pending') AS oldest,
                 count(*) FILTER (WHERE status IN ('approved', 'denied', 'revoked') AND decided_at > now() - interval '30 days')::int AS answered,
                 (avg(extract(epoch FROM decided_at - created_at)) FILTER (WHERE status IN ('approved', 'denied') AND decided_at > now() - interval '30 days') / 3600)::float8 AS hours
               FROM gov_requests r WHERE r.agency_id = c.id) q ON true
         WHERE a.gov_id = ${gov.id} AND c.status = 'active' ORDER BY c.name`,
    sql`SELECT l.id, l.actor, l.action, l.detail, l.created_at, CASE WHEN l.company_id = ${gov.id} THEN NULL ELSE c.name END AS agency FROM company_log l JOIN companies c ON c.id = l.company_id
         WHERE l.company_id = ${gov.id} OR l.company_id IN (SELECT company_id FROM gov_agencies WHERE gov_id = ${gov.id}) ORDER BY l.id DESC LIMIT 30`,
    sql`SELECT (SELECT count(*) FROM gov_ids WHERE status = 'valid')::int AS ids, (SELECT count(*) FROM companies WHERE status = 'active' AND entity IS NOT NULL)::int AS companies,
               (SELECT count(*) FROM companies WHERE status = 'active' AND entity IS NOT NULL AND LEAST(report_due_at, tax_due_at) < now())::int AS late`,
    idDeskOpen(sql),
  ]);
  return json({
    ok: true, balance: num(acct.balance_cents), month: { income: num(flow?.inc), spent: num(flow?.out) }, tax: { open: num(tax?.open), late: tax?.late || 0 },
    people: { ids: people?.ids || 0, companies: people?.companies || 0, late: people?.late || 0 }, idDesk,
    agencies: agencies.map((a) => ({ id: Number(a.id), name: a.name, head: a.head_name || "", office: a.office, staff: a.staff, balance: num(a.balance), income: num(a.income), waiting: a.waiting, oldest: a.oldest, answered: a.answered, hours: a.hours == null ? null : Number(a.hours) })),
    activity: log.map((l) => ({ id: Number(l.id), by: l.actor, what: l.action, detail: l.detail, agency: l.agency, at: l.created_at })),
  });
}

// GET /api/government/home: what the front page shows besides my own records. The latest news, open government jobs, my property tax
// and a few numbers. It works before there's a government too.
export async function home(request, env) {
  const sql = getDb(env), who = await me(request, env, sql), gov = await government(sql), g = gov?.id || 0;
  const [news, jobs, bills, [n]] = await Promise.all([
    sql`SELECT * FROM (
      (SELECT 'notice' AS kind, n.title, n.body AS text, COALESCE(c.name, '') AS by, n.created_at AS at, 0::bigint AS ref FROM gov_notices n LEFT JOIN companies c ON c.id = n.agency_id WHERE n.gov_id = ${g} ORDER BY n.id DESC LIMIT 5)
      UNION ALL (SELECT CASE status WHEN 'active' THEN CASE how WHEN 'order' THEN 'order' ELSE 'law' END WHEN 'vetoed' THEN 'veto' ELSE 'bill' END, title, body, by_name, CASE status WHEN 'active' THEN enacted_at WHEN 'vetoed' THEN ended_at ELSE created_at END, id
                   FROM gov_laws WHERE gov_id = ${g} AND status IN ('active', 'voting', 'passed', 'vetoed') ORDER BY 5 DESC LIMIT 4)
      UNION ALL (SELECT 'petition', title, answer, COALESCE(answered_by, ''), answered_at, 0 FROM gov_petitions WHERE gov_id = ${g} AND status IN ('accepted', 'declined') ORDER BY answered_at DESC LIMIT 3)
      UNION ALL (SELECT 'agency', c.name, c.description, '', c.created_at, c.id FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${g} AND c.status = 'active' ORDER BY c.created_at DESC LIMIT 3)
      UNION ALL (SELECT 'company', name, description, owner_name, created_at, 0 FROM companies WHERE status = 'active' AND entity IS NOT NULL AND visibility = 'public' ORDER BY created_at DESC LIMIT 3)
    ) x ORDER BY at DESC LIMIT 8`,
    sql`SELECT j.id, j.title, j.wage_cents, c.id AS company, c.name FROM company_jobs j JOIN companies c ON c.id = j.company_id JOIN gov_agencies a ON a.company_id = c.id WHERE a.gov_id = ${g} AND c.status = 'active' AND j.open ORDER BY j.id DESC LIMIT 12`,
    who.xuid ? sql`SELECT id, week, area, cents, paid_cents, status, due_at FROM bank_tax_bills WHERE xuid = ${who.xuid} AND status IN ('due', 'overdue') ORDER BY week LIMIT 12` : [],
    sql`SELECT (SELECT count(*) FROM gov_ids WHERE status = 'valid')::int AS ids, (SELECT count(*) FROM companies WHERE status = 'active' AND entity IS NOT NULL)::int AS companies`,
  ]);
  return json({ ok: true, news: news.map((x) => ({ kind: x.kind, title: x.title, text: x.text || "", by: x.by || "", at: x.at, ref: Number(x.ref) })), jobs: jobs.map((j) => ({ id: Number(j.id), title: j.title, wage: num(j.wage_cents), agencyId: Number(j.company), agency: j.name })),
    taxes: bills.map((b) => ({ id: Number(b.id), week: b.week, area: b.area, cents: num(b.cents) - num(b.paid_cents), late: b.status === "overdue", due: b.due_at })), counts: { ids: n.ids, companies: n.companies } });
}

export const routes = [
  ["GET", "/api/government/home", home],
  ["POST", "/api/government/start", start],
  ["POST", "/api/government/settings", save],
  ["POST", "/api/government/handover", handover],
  ["GET", "/api/government/overview", overview],
];
