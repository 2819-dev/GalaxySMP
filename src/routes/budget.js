// Government budget (the Government app: Budget for everybody, and the Desk for whoever runs the government).
// Everybody can see where the government's money comes from (property tax, the stock exchange's trading tax, real
// estate licenses...) and where it goes. Every payment the government makes has a category and a public reason.
//   * Spending: the government pays a player or a company from its account, with a category and a reason.
//   * Town projects: a town's mayor asks for money for a project (a road, a park, a town hall...). The government
//     funds it (the money goes to the mayor's checking, for the project) or declines it with a reason; the mayor
//     marks it done when it's built. Everything shows on the public budget.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { POWER_KEYS } from "../../public/js/gov-math.js";
import { me, linked, clean, dollars } from "./stocks.js";
import { playerAccounts, companyAccount, transfer, tell, runsCompany, amountOf } from "./bank.js";
import { government } from "./banks.js";

export const CATEGORIES = [["projects", "Town projects"], ["works", "Public works"], ["events", "Events and prizes"], ["salaries", "Salaries"], ["agencies", "Agency funding"], ["grants", "Business grants"], ["other", "Other"]];
const CAT = Object.fromEntries(CATEGORIES);
// where the government's money comes from (bank_tx kinds on its account)
const INCOME_NAMES = { "property tax": "Property tax", "trading tax": "Stock trading tax", "agent license": "Real estate licenses", fine: "Police fines, bail and court fees", fee: "Fees and licenses", town: "Town utilities and upgrades", "sales tax": "Sales tax", "income tax": "Company income tax", agency: "Returned by agencies", deposit: "Added by the government", received: "Received", transfer: "Transfers" };
const OUT_NAMES = { budget: "Budget spending", "owner draw": "Taken out by the President", sent: "Sent", transfer: "Transfers" };
const MAX_OPEN_PROJECTS = 3;   // per town
const num = (v) => Number(v || 0);
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");

// What officials did, for the Desk's activity list (a line in the government's, or an agency's, company log)
export async function govLog(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${String(detail).slice(0, 200)}::text)`.catch(() => {});
}
async function leadsGov(env, sql, who, gov) {
  if (!gov) return false;
  if (siteOwner(env, who.user)) return true;
  if (!who.xuid) return false;
  try { await runsCompany(sql, who, gov.id); return true; } catch { return false; }
}
// What someone may do in the government: { leader, title, powers }. Its Founder and the server owner can do everything;
// officials what their powers say (government.js officials).
export async function govAccess(env, sql, who, gov) {
  if (!gov) return { leader: false, title: "", powers: new Set() };
  if (await leadsGov(env, sql, who, gov)) return { leader: true, title: gov.owner_xuid === who.xuid ? "President" : "", powers: new Set(POWER_KEYS) };
  const [o] = who.xuid ? await sql`SELECT title, powers FROM gov_officials WHERE gov_id = ${gov.id} AND xuid = ${who.xuid}` : [];
  return { leader: false, title: o?.title || "", powers: new Set((Array.isArray(o?.powers) ? o.powers : []).filter((k) => POWER_KEYS.includes(k))) };
}
const runsGov = async (env, sql, who, gov) => (await govAccess(env, sql, who, gov)).powers.has("budget");
async function myTown(sql, xuid) {
  if (!xuid) return null;
  const [t] = await sql`SELECT t.id, t.name, m.role FROM town_members m JOIN towns t ON t.id = m.town_id WHERE m.xuid = ${xuid}`;
  return t ? { id: Number(t.id), name: t.name, mayor: t.role === "mayor" } : null;
}
const shapeProject = (p) => ({ id: Number(p.id), town: p.town_name, townId: p.town_id == null ? null : Number(p.town_id), title: p.title, about: p.about, cents: num(p.cents),
  by: p.asked_by_name, status: p.status, answer: p.answer, at: p.created_at, decidedAt: p.decided_at, doneAt: p.done_at });

// GET /api/government/budget: the public budget
export async function budgetView(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const gov = await government(sql);
  const town = await myTown(sql, who.xuid);
  if (!gov) return json({ ok: true, government: null, categories: CATEGORIES, town });
  const acct = await companyAccount(sql, gov.id, gov.name);
  const aid = Number(acct.id);
  const [byKind, spendCat, weeks, spending, projects, [all]] = await Promise.all([
    sql`SELECT kind, COALESCE(sum(cents) FILTER (WHERE cents > 0), 0)::bigint AS inc, COALESCE(-sum(cents) FILTER (WHERE cents < 0), 0)::bigint AS out
          FROM bank_tx WHERE account_id = ${aid} AND created_at > now() - interval '30 days' GROUP BY kind`,
    sql`SELECT category, COALESCE(sum(cents), 0)::bigint AS cents, count(*)::int AS n FROM gov_spending WHERE gov_id = ${gov.id} AND created_at > now() - interval '30 days' GROUP BY category`,
    sql`SELECT date_trunc('week', created_at) AS wk, COALESCE(sum(cents) FILTER (WHERE cents > 0), 0)::bigint AS inc, COALESCE(-sum(cents) FILTER (WHERE cents < 0), 0)::bigint AS out
          FROM bank_tx WHERE account_id = ${aid} AND created_at > date_trunc('week', now()) - interval '7 weeks' GROUP BY 1 ORDER BY 1`,
    sql`SELECT * FROM gov_spending WHERE gov_id = ${gov.id} ORDER BY id DESC LIMIT 30`,
    sql`SELECT * FROM gov_projects WHERE status IN ('proposed', 'funded') OR created_at > now() - interval '60 days' ORDER BY (status = 'proposed') DESC, id DESC LIMIT 40`,
    sql`SELECT COALESCE(sum(cents) FILTER (WHERE cents > 0), 0)::bigint AS inc, COALESCE(-sum(cents) FILTER (WHERE cents < 0), 0)::bigint AS out FROM bank_tx WHERE account_id = ${aid}`,
  ]);
  const income = byKind.filter((r) => num(r.inc) > 0).map((r) => ({ kind: r.kind, label: INCOME_NAMES[r.kind] || r.kind, cents: num(r.inc) })).sort((a, b) => b.cents - a.cents);
  // spending: budget payments by category, then anything else that left the account (shown as what it was)
  const out = spendCat.map((r) => ({ kind: r.category, label: CAT[r.category] || r.category, cents: num(r.cents), count: r.n }));
  for (const r of byKind) if (num(r.out) > 0 && r.kind !== "budget") out.push({ kind: r.kind, label: OUT_NAMES[r.kind] || r.kind, cents: num(r.out), count: null });
  out.sort((a, b) => b.cents - a.cents);
  const wk = new Map(weeks.map((w) => [new Date(w.wk).toISOString().slice(0, 10), w]));
  const monday = new Date(); monday.setUTCHours(0, 0, 0, 0); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const series = Array.from({ length: 8 }, (_, i) => {
    const d = new Date(monday.getTime() - (7 - i) * 7 * 864e5).toISOString().slice(0, 10);
    const w = wk.get(d);
    return { week: d, income: num(w?.inc), spent: num(w?.out) };
  });
  return json({
    ok: true, categories: CATEGORIES, town,
    government: { id: gov.id, name: gov.name, owner: gov.owner_name, balance: num(acct.balance_cents), since: gov.created_at },
    canManage: await runsGov(env, sql, who, gov),
    month: { income: income.reduce((n, r) => n + r.cents, 0), spent: out.reduce((n, r) => n + r.cents, 0) },
    allTime: { income: num(all?.inc), spent: num(all?.out) },
    income, spending: out, weeks: series,
    payments: spending.map((s) => ({ id: Number(s.id), category: s.category, label: CAT[s.category] || s.category, cents: num(s.cents), purpose: s.purpose, to: s.to_name, toKind: s.to_kind,
      project: s.project_id == null ? null : Number(s.project_id), by: s.by_name, at: s.created_at })),
    projects: projects.map(shapeProject),
  });
}

export async function payFromGov(env, sql, gov, { cents, category, purpose, toKind, toName, toAcct, toRef, projectId = null, byName }) {
  const acct = await companyAccount(sql, gov.id, gov.name);
  const left = await transfer(sql, Number(acct.id), Number(toAcct), cents, { kindOut: "budget", kindIn: "government", memoOut: `${CAT[category]}: ${purpose}`.slice(0, 140), memoIn: `From ${gov.name}: ${purpose}`.slice(0, 140) });
  if (left === null) throw new HttpError(409, `The government's account doesn't have ${dollars(cents)}. It has ${dollars(num(acct.balance_cents))}.`);
  await sql`INSERT INTO gov_spending (gov_id, category, cents, purpose, to_kind, to_name, to_ref, project_id, by_name)
            VALUES (${gov.id}::bigint, ${category}::text, ${cents}::bigint, ${purpose}::text, ${toKind}::text, ${toName}::text, ${toRef}::text, ${projectId}::bigint, ${byName}::text)`;
}

// POST /api/government/budget/spend { category, amount (cents), to: "player" | "company", name, purpose }   (whoever runs the government)
export async function spend(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `budget:${who.user.id}`);
  const gov = await government(sql);
  if (!gov) throw new HttpError(404, "There's no government yet.");
  if (!(await runsGov(env, sql, who, gov))) throw new HttpError(403, "Only the people who run the government can spend its money.");
  const b = await readJson(request);
  const category = CAT[b.category] ? b.category : null;
  if (!category || category === "projects") throw new HttpError(400, category === "projects" ? "Town projects are funded from the project list." : "Choose a category.");
  const cents = amountOf(b.amount);
  const purpose = await clean(sql, b.purpose, 120, "The reason");
  if (purpose.length < 3) throw new HttpError(400, "Write what the money is for. Everybody can see it on the public budget.");
  const name = String(b.name || "").trim();
  let toAcct, toName, toRef, xuid = null;
  if (b.to === "company") {
    const [c] = await sql`SELECT id, name, ticker, owner_xuid FROM companies WHERE status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency' AND (lower(name) = lower(${name}) OR upper(ticker) = upper(${name.replace(/^\$/, "")})) ORDER BY id LIMIT 1`;
    if (!c) throw new HttpError(404, "No company has that name or ticker.");
    if (Number(c.id) === gov.id) throw new HttpError(400, "That's the government itself.");
    toAcct = (await companyAccount(sql, Number(c.id), c.name)).id; toName = `${c.name} ($${c.ticker})`; toRef = `company:${c.id}`; xuid = c.owner_xuid;
  } else {
    const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${name}) LIMIT 1`;
    if (!p) throw new HttpError(404, "No player has that name.");
    toAcct = (await playerAccounts(sql, p.xuid)).checking.id; toName = p.gamertag; toRef = `player:${p.xuid}`; xuid = p.xuid;
  }
  await payFromGov(env, sql, gov, { cents, category, purpose, toKind: b.to === "company" ? "company" : "player", toName, toAcct, toRef, byName: who.name });
  await govLog(sql, gov.id, who.name, "paid from the budget", `${dollars(cents)} to ${toName}: ${purpose}`);
  if (xuid) await tell(env, sql, xuid, `Payment from ${gov.name}`, `${gov.name} paid ${dollars(cents)} to ${toName}: ${purpose}.`, `gov-pay-${Date.now()}`);
  return json({ ok: true, message: `Paid ${dollars(cents)} to ${toName}. It's on the public budget under ${CAT[category]}.` });
}

// POST /api/government/budget/projects { title, about, amount }   (a town's mayor)
export async function propose(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `budget:${who.user.id}`);
  const gov = await government(sql);
  if (!gov) throw new HttpError(404, "There's no government yet, so there's nobody to ask.");
  const town = await myTown(sql, who.xuid);
  if (!town?.mayor) throw new HttpError(403, "Only a town's mayor can ask the government for a project.");
  const b = await readJson(request);
  const title = await clean(sql, b.title, 60, "The project name");
  if (title.length < 3) throw new HttpError(400, "Name the project.");
  const about = b.about ? await clean(sql, b.about, 400, "The description") : "";
  const cents = amountOf(b.amount, "The amount", 100);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM gov_projects WHERE town_id = ${town.id} AND status = 'proposed'`;
  if (n >= MAX_OPEN_PROJECTS) throw new HttpError(429, `${town.name} already has ${MAX_OPEN_PROJECTS} projects waiting for an answer.`);
  await sql`INSERT INTO gov_projects (town_id, town_name, title, about, cents, asked_by_xuid, asked_by_name) VALUES (${town.id}::bigint, ${town.name}::text, ${title}::text, ${about}::text, ${cents}::bigint, ${who.xuid}::text, ${who.name}::text)`;
  const runners = await sql`SELECT owner_xuid AS xuid FROM companies WHERE id = ${gov.id} UNION SELECT xuid FROM company_members WHERE company_id = ${gov.id} AND role = 'cofounder'`;
  await tell(env, sql, runners.map((r) => r.xuid), "Town project request", `${town.name} asks ${dollars(cents)} for "${title}". Answer it on the Desk in the Government app.`, `gov-proj-${town.id}`, "/gov#/desk");
  return json({ ok: true, message: `Sent to ${gov.name}. Everybody can see the request on the public budget, and you'll hear back when they answer.` });
}

// POST /api/government/budget/projects/:id { action: "fund" | "decline" | "done", answer }
export async function projectAction(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `budget:${who.user.id}`);
  const b = await readJson(request);
  const [p] = await sql`SELECT * FROM gov_projects WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint`;
  if (!p) throw new HttpError(404, "That project doesn't exist.");
  const gov = await government(sql);
  if (b.action === "done") {
    if (p.asked_by_xuid !== who.xuid && !(await runsGov(env, sql, who, gov))) throw new HttpError(403, "Only the mayor who asked for it can mark it done.");
    const [ok] = await sql`UPDATE gov_projects SET status = 'done', done_at = now() WHERE id = ${Number(p.id)} AND status = 'funded' RETURNING id`;
    if (!ok) throw new HttpError(409, "Only a funded project can be marked done.");
    return json({ ok: true, message: "Marked as built. Thanks for keeping everyone posted." });
  }
  if (!(await runsGov(env, sql, who, gov))) throw new HttpError(403, "Only the people who run the government can answer project requests.");
  const answer = b.answer ? await clean(sql, b.answer, 200, "Your answer") : "";
  if (b.action === "decline") {
    const [ok] = await sql`UPDATE gov_projects SET status = 'declined', answer = ${answer}::text, decided_by = ${who.name}::text, decided_at = now() WHERE id = ${Number(p.id)} AND status = 'proposed' RETURNING id`;
    if (!ok) throw new HttpError(409, "That request was already answered.");
    if (gov) await govLog(sql, gov.id, who.name, "declined a town project", `${p.town_name}: ${p.title}`);
    await tell(env, sql, p.asked_by_xuid, "Project declined", `${gov.name} declined "${p.title}"${answer ? `: ${answer}` : "."}`, `gov-proj-${p.id}`, "/gov#/budget");
    return json({ ok: true, message: "Declined. The mayor was told." });
  }
  if (b.action !== "fund") throw new HttpError(400, "Unknown action.");
  // claim it first, so it's never paid twice; give it back if the money isn't there
  const [claim] = await sql`UPDATE gov_projects SET status = 'funded', answer = ${answer}::text, decided_by = ${who.name}::text, decided_at = now() WHERE id = ${Number(p.id)} AND status = 'proposed' RETURNING id`;
  if (!claim) throw new HttpError(409, "That request was already answered.");
  try {
    const to = (await playerAccounts(sql, p.asked_by_xuid)).checking.id;
    await payFromGov(env, sql, gov, { cents: num(p.cents), category: "projects", purpose: `${p.town_name}: ${p.title}`, toKind: "town", toName: `${p.town_name} (mayor ${p.asked_by_name})`, toAcct: to, toRef: `town:${p.town_id}`, projectId: Number(p.id), byName: who.name });
  } catch (e) {
    await sql`UPDATE gov_projects SET status = 'proposed', answer = '', decided_by = NULL, decided_at = NULL WHERE id = ${Number(p.id)} AND status = 'funded'`;
    throw e;
  }
  await govLog(sql, gov.id, who.name, "funded a town project", `${p.town_name}: ${p.title}, ${dollars(num(p.cents))}`);
  await tell(env, sql, p.asked_by_xuid, "Project funded", `${gov.name} funded "${p.title}" with ${dollars(num(p.cents))}. It's in your checking, for the project. Mark it as built in the Government app > Budget when it's done.`, `gov-proj-${p.id}`, "/gov#/budget");
  return json({ ok: true, message: `Funded: ${dollars(num(p.cents))} went to ${p.asked_by_name}'s checking for ${p.town_name}.` });
}

export const routes = [
  ["GET", "/api/government/budget", budgetView],
  ["POST", "/api/government/budget/spend", spend],
  ["POST", "/api/government/budget/projects", propose],
  ["POST", "/api/government/budget/projects/:id", projectAction],
];
