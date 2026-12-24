// The company registry (Government app > Companies): forming a company, what it files every 30 days, changing its kind,
// and the desk where the government approves it. Fees and dates: public/js/entity-math.js.
//   * Forming: a sole proprietorship opens right away (stocks.js runFound). An LLC or a corporation is an application
//     (co_filings, status 'pending'); its starting money and fee are held, and given back if the answer is no.
//   * Who answers: the President and the server owner, officials with the "business" power, and the team of the
//     Business licensing agency. Nobody answers their own (except the President and the server owner).
//   * Every 30 days a company files a report and an income tax return, both filled in already. A week late adds a fee,
//     two weeks late stops its sales until it files (companies.sales_stopped_at, checked in lib/entity.js and by the game).
//   * Banks, card networks and government agencies have no entity and file nothing.
// Fees go to the Business licensing agency (or the government), income tax to the government.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { me, linked, clean, debit, pay, dollars, roleOf, createCompany } from "./stocks.js";
import { playerAccounts, companyAccount, credit, take, tell, num } from "./bank.js";
import { government } from "./banks.js";
import { govAccess } from "./budget.js";
import { govIncome } from "./government.js";
import { idDeskOpen } from "../lib/entity.js";
import { ENTITIES, ENTITY_KEYS, entityOf, filingState, lateFee, nextDue, incomeTax, filingNumber, STOP_DAYS } from "../../public/js/entity-math.js";

const DAY = 864e5;
const APP = "/gov#/companies";
const DESK = "/gov#/desk";
const idOf = (v) => Math.floor(Number(v) || 0);
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");
const iso = (d) => new Date(d).toISOString();

async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = write ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `reg${write}:${who.user.id}`);
  return { sql, who };
}
async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${String(detail).slice(0, 200)}::text)`.catch(() => {});
}

// ---------- who answers applications ----------
const licensingTeam = (sql) => sql`
  SELECT a.head_xuid AS xuid FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.kind = 'licensing' AND c.status = 'active' AND a.head_xuid IS NOT NULL
  UNION SELECT e.xuid FROM gov_agencies a JOIN companies c ON c.id = a.company_id JOIN company_employees e ON e.company_id = c.id WHERE a.kind = 'licensing' AND c.status = 'active'`;
// { ok, boss }: may answer applications; the boss may answer their own
export async function registrar(env, sql, who, gov, access) {
  if (siteOwner(env, who.user)) return { ok: true, boss: true };
  const g = gov === undefined ? await government(sql) : gov;
  const a = access || await govAccess(env, sql, who, g);
  if (a.leader) return { ok: true, boss: true };
  if (a.powers.has("business")) return { ok: true, boss: false };
  return { ok: Boolean(who.xuid) && (await licensingTeam(sql)).some((r) => r.xuid === who.xuid), boss: false };
}
async function tellRegistrars(env, sql, who, title, body, tag) {
  const { tellOwner } = await import("./industry.js");
  await tellOwner(env, sql, title, body, tag, DESK);
  const gov = await government(sql);
  if (!gov) return;
  const officials = await sql`SELECT xuid FROM gov_officials WHERE gov_id = ${gov.id} AND powers ? 'business'`;
  const team = await licensingTeam(sql);
  const to = [...new Set([gov.owner_xuid, ...officials.map((o) => o.xuid), ...team.map((t) => t.xuid)])].filter((x) => x && x !== who.xuid);
  await tell(env, sql, to, title, body, tag, DESK);
}

// ---------- filings ----------
const shapeFiling = (f) => ({ id: num(f.id), kind: f.kind, entity: f.entity, entityName: ENTITIES[f.entity]?.short || "", companyId: f.company_id == null ? null : num(f.company_id), company: f.co_name, ticker: f.ticker, by: f.name,
  data: f.data || {}, fee: num(f.fee_cents), seed: num(f.seed_cents), status: f.status, answer: f.answer, decidedBy: f.decided_by, at: f.created_at, decidedAt: f.decided_at });

async function addFiling(sql, who, { kind, entity, companyId = null, name, ticker, data = {}, fee = 0, seed = 0, status = "filed", by = "" }) {
  const [f] = await sql`
    INSERT INTO co_filings (kind, entity, company_id, xuid, name, user_id, co_name, ticker, data, fee_cents, seed_cents, status, decided_by, decided_at)
    VALUES (${kind}::text, ${entity}::text, ${companyId}::bigint, ${who.xuid}::text, ${who.name}::text, ${who.user?.id == null ? null : Number(who.user.id)}::bigint, ${name}::text, ${ticker}::text, ${JSON.stringify(data)}::jsonb,
            ${fee}::bigint, ${seed}::bigint, ${status}::text, ${by}::text, CASE WHEN ${status}::text = 'pending' THEN NULL ELSE now() END)
    ON CONFLICT DO NOTHING RETURNING id`;
  return f ? num(f.id) : null;
}
const feeToGov = (sql, id, cents, memo) => govIncome(sql, "licensing", cents, "fee", memo, `filing:${id}`).catch((e) => console.error("filing fee to government failed", e));

// An application for an LLC or a corporation (the money was taken by stocks.js runFound, which gives it back if this throws)
export async function fileFormation(env, sql, who, p, fee) {
  const { name, ticker, seed, entity, kind, description, industry, visibility } = p;
  const id = await addFiling(sql, who, { kind: "formation", entity, name, ticker, fee, seed, status: "pending", data: { kind, description, industry, visibility } });
  if (!id) throw new HttpError(409, "Someone is already waiting for a company with that name or ticker.");
  await tellRegistrars(env, sql, who, `New ${ENTITIES[entity].short} to approve`, `${who.name} wants to start ${name} (${ticker}).`, `filing-${id}`).catch((e) => console.error("telling the government failed", e));
  return { ok: true, id: null, pending: true, filing: id, message: `Your application for ${name} (${ticker}) is with the government. ${dollars(seed + fee)} is held until they answer: ${dollars(fee)} filing fee and ${dollars(seed)} starting money. You get it all back if they say no.` };
}
// A sole proprietorship that just opened
export async function recordFormation(env, sql, who, p, fee, companyId) {
  const id = await addFiling(sql, who, { kind: "formation", entity: p.entity, companyId, name: p.name, ticker: p.ticker, fee, seed: p.seed, status: "approved", by: "Automatic", data: { kind: p.kind, description: p.description, industry: p.industry, visibility: p.visibility } });
  if (id) await feeToGov(sql, id, fee, `${ENTITIES[p.entity].short} filing: ${p.name}`);
}
// A change the Founder made somewhere else (a new name, public or private, dissolved)
export async function recordFiling(env, sql, who, c, kind, fee, what) {
  if (!c.entity) return;
  const id = await addFiling(sql, who, { kind, entity: c.entity, companyId: num(c.id), name: c.name, ticker: c.ticker, fee, data: what ? { what } : {} });
  if (id && fee) await feeToGov(sql, id, fee, `${c.name}: ${what || kind}`);
}

// ---------- reports and taxes ----------
// Money in and out of the company's bank account that counts, plus its website store's sales. Money its owners put in or
// take out, loans and refunds don't count.
const INCOME = ["sale", "invoice", "wholesale", "tickets", "royalty", "rent", "franchise fee", "build job"];
const COSTS = ["payroll", "payroll refund", "invoice", "wholesale", "wholesale refund", "sales tax", "royalty", "rent", "franchise fee", "fee", "refund", "interest paid", "build job"];
async function taxable(sql, c, to) {
  const id = num(c.id), from = iso(c.tax_from || c.created_at);
  const [r] = await sql`
    SELECT COALESCE(sum(t.cents) FILTER (WHERE t.cents > 0 AND t.kind = ANY(${INCOME}::text[])), 0)::bigint AS inc,
           GREATEST(0, COALESCE(-sum(t.cents) FILTER (WHERE (t.cents < 0 AND t.kind = ANY(${COSTS}::text[])) OR (t.cents > 0 AND t.kind IN ('payroll refund', 'wholesale refund', 'refund', 'build job refund'))), 0))::bigint AS out,
           (SELECT COALESCE(sum(s.net_cents), 0) FROM biz_sales s WHERE s.company_id = ${id} AND s.status IN ('paid', 'delivered') AND s.paid_at > ${from}::timestamptz AND s.paid_at <= ${to}::timestamptz)::bigint AS store
      FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
     WHERE a.kind = 'company' AND a.company_id = ${id} AND t.created_at > ${from}::timestamptz AND t.created_at <= ${to}::timestamptz`;
  const income = num(r.inc) + num(r.store), costs = num(r.out);
  return { from, to, income, costs, store: num(r.store), ...incomeTax(income, costs) };
}
const standing = (c) => {
  const s = [filingState(c.report_due_at), filingState(c.tax_due_at)];
  return c.sales_stopped_at || s.includes("stopped") ? "stopped" : s.includes("late") ? "late" : s.includes("due") ? "due" : s.includes("open") ? "open" : "ok";
};
function reportOf(c) {
  const state = filingState(c.report_due_at), fee = ENTITIES[c.entity].report;
  return { due: c.report_due_at, state, fee, late: lateFee(fee, state), total: fee + lateFee(fee, state) };
}
async function taxOf(sql, c) {
  const state = filingState(c.tax_due_at), t = await taxable(sql, c, iso(Date.now()));
  const late = lateFee(t.tax, state);
  return { due: c.tax_due_at, state, ...t, late, total: t.tax + late };
}
const shapeCo = (c) => ({ id: num(c.id), name: c.name, ticker: c.ticker, logo: c.logo || "", industry: c.industry, entity: c.entity, entityName: ENTITIES[c.entity]?.name || "", number: c.entity_number || "", founder: c.owner_name,
  since: c.created_at, visibility: c.visibility, description: c.description, standing: standing(c), reportDue: c.report_due_at, taxDue: c.tax_due_at });

async function myCompany(sql, who, id, write = false) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${idOf(id)}::bigint AND status = 'active' AND entity IS NOT NULL`;
  if (!c) throw new HttpError(404, "That company isn't registered.");
  const role = who.xuid ? await roleOf(sql, c, who.xuid) : null;
  const lead = role === "founder" || role === "cofounder";
  if (write && !lead) throw new HttpError(403, "Only the Founder and Co-Founders can file for a company.");
  return { c, role, lead };
}
// From the company's bank account, or the person filing it (checking, then the balance in game).
// Returns where it came from and how to undo it.
async function payFor(env, sql, c, who, cents, memo) {
  if (!(cents > 0)) return { from: "", undo: async () => {} };
  const acct = await companyAccount(sql, num(c.id), c.name);
  if ((await take(sql, acct.id, cents, "filing", memo)) !== null) return { from: `from ${c.name}'s account`, undo: () => credit(sql, acct.id, cents, "filing refund", memo) };
  const mine = (await playerAccounts(sql, who.xuid)).checking.id;
  if ((await take(sql, mine, cents, "fee", `${memo} (${c.name})`)) !== null) return { from: "from your checking", undo: () => credit(sql, mine, cents, "refund", `${memo} (${c.name})`) };
  await debit(env, who.xuid, cents, `${memo} (${c.name})`);
  return { from: "from your balance", undo: () => giveBack(env, sql, who, cents, `Refund: ${memo} (${c.name})`) };
}
async function giveBack(env, sql, who, cents, memo) {
  if (cents > 0) await pay(env, sql, who.xuid, who.name, cents, memo);
}
// Sales open again once nothing is two weeks late any more
const reopen = (sql, id) => sql`UPDATE companies SET sales_stopped_at = NULL WHERE id = ${id} AND sales_stopped_at IS NOT NULL
  AND report_due_at > now() - make_interval(days => ${STOP_DAYS}::int) AND tax_due_at > now() - make_interval(days => ${STOP_DAYS}::int) RETURNING id`;

// GET /api/government/business: my companies, my applications, the rules, and (for the desk) what waits for an answer
export async function mine(request, env) {
  const { sql, who } = await start(request, env);
  const x = who.xuid || "", reg = await registrar(env, sql, who);
  const [cos, filings, waiting, late, ids, desk] = await Promise.all([
    x ? sql`SELECT c.*, c.owner_xuid = ${x} AS own FROM companies c WHERE c.status = 'active' AND c.entity IS NOT NULL AND (c.owner_xuid = ${x} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${x} AND m.role = 'cofounder')) ORDER BY c.name` : [],
    x ? sql`SELECT * FROM co_filings WHERE xuid = ${x} AND kind IN ('formation', 'convert') AND (status = 'pending' OR (status = 'denied' AND decided_at > now() - interval '14 days')) ORDER BY id DESC LIMIT 20` : [],
    reg.ok ? sql`SELECT * FROM co_filings WHERE status = 'pending' ORDER BY id LIMIT 100` : [],
    reg.ok ? sql`SELECT * FROM companies WHERE status = 'active' AND entity IS NOT NULL AND LEAST(report_due_at, tax_due_at) < now() ORDER BY LEAST(report_due_at, tax_due_at) LIMIT 60` : [],
    x ? sql`SELECT status FROM gov_ids WHERE xuid = ${x}` : [],
    idDeskOpen(sql),
  ]);
  return json({
    ok: true, linked: Boolean(x), needsId: desk && ids[0]?.status !== "valid", entities: ENTITIES,
    companies: cos.map((c) => ({ ...shapeCo(c), founderMe: c.own })), filings: filings.map(shapeFiling),
    desk: reg.ok ? { boss: reg.boss, waiting: waiting.map((f) => ({ ...shapeFiling(f), mine: f.xuid === x })), late: late.map(shapeCo) } : null,
  });
}
// GET /api/government/business/:id: one company's certificate, what's due, its members and every filing
export async function one(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const { c, role, lead } = await myCompany(sql, who, params.id);
  const reg = await registrar(env, sql, who);
  if (!lead && !reg.ok) throw new HttpError(403, "Only the people who run the company and the government can see its filings.");
  const id = num(c.id);
  const [tax, filings, holders, members, [n]] = await Promise.all([
    taxOf(sql, c),
    sql`SELECT * FROM co_filings WHERE company_id = ${id} ORDER BY id DESC LIMIT 60`,
    sql`SELECT name, shares, xuid FROM stock_holdings WHERE company_id = ${id} AND shares > 0 ORDER BY shares DESC LIMIT 20`,
    sql`SELECT name FROM company_members WHERE company_id = ${id} AND role = 'cofounder' ORDER BY name`,
    sql`SELECT (SELECT count(*) FROM company_employees WHERE company_id = ${id})::int AS employees, (SELECT count(*) FROM stock_holdings WHERE company_id = ${id} AND shares > 0)::int AS holders,
               (SELECT balance_cents FROM bank_accounts WHERE kind = 'company' AND company_id = ${id})::bigint AS balance`,
  ]);
  const own = holders.reduce((a, r) => a + num(r.shares), 0) || 1;
  return json({
    ok: true, company: shapeCo(c), role, canFile: lead, isFounder: role === "founder", balance: num(n.balance), report: reportOf(c), tax,
    people: { founder: c.owner_name, cofounders: members.map((m) => m.name), employees: n.employees, holders: n.holders, owners: holders.map((o) => ({ name: o.name, percent: Math.round((num(o.shares) / own) * 1000) / 10 })) },
    filings: filings.map(shapeFiling), entities: ENTITIES,
  });
}
// POST /api/government/business/:id/report { description }
export async function fileReport(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "report");
  const { c } = await myCompany(sql, who, params.id, true);
  const id = num(c.id), body = await readJson(request), r = reportOf(c);
  if (r.state === "ok") throw new HttpError(409, "The next report isn't open yet. You can file it 10 days before it's due.");
  const description = body.description === undefined ? c.description : String(body.description || "").trim() ? await clean(sql, body.description, 200, "What the company does") : "";
  const { from, undo } = await payFor(env, sql, c, who, r.total, "Company report");
  const [ok] = await sql`UPDATE companies SET report_due_at = ${iso(nextDue(c.report_due_at))}::timestamptz, description = ${description}::text, filing_cents = filing_cents + ${r.total}::bigint WHERE id = ${id} AND status = 'active' AND date_trunc('milliseconds', report_due_at) = ${iso(c.report_due_at)}::timestamptz RETURNING report_due_at`
    .catch(async (e) => { await undo(); throw e; });
  if (!ok) { await undo(); throw new HttpError(409, "Someone filed it a moment ago. Your money is on its way back."); }
  const [n] = await sql`SELECT count(*)::int AS employees FROM company_employees WHERE company_id = ${id}`;
  const fid = await addFiling(sql, who, { kind: "report", entity: c.entity, companyId: id, name: c.name, ticker: c.ticker, fee: r.total, data: { due: c.report_due_at, late: r.late, employees: n.employees, founder: c.owner_name, industry: c.industry } });
  await feeToGov(sql, fid, r.total, `Company report: ${c.name}`);
  const back = (await reopen(sql, id)).length > 0;
  await logCo(sql, id, who.name, "report filed", dollars(r.total));
  return json({ ok: true, message: `Report filed. ${dollars(r.total)} was paid ${from}. The next one is due ${new Date(ok.report_due_at).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.${back ? ` ${c.name} can sell again.` : ""}` });
}
// POST /api/government/business/:id/tax { expect }: file the return as it's filled in
export async function fileTax(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "tax");
  const { c } = await myCompany(sql, who, params.id, true);
  const id = num(c.id), body = await readJson(request), t = await taxOf(sql, c);
  if (t.state === "ok") throw new HttpError(409, "The next tax return isn't open yet. You can file it 10 days before it's due.");
  if (body.expect != null && Number(body.expect) < t.total) throw new HttpError(409, "The company made more sales since you opened this. Check the new amount and file again.");
  const { from, undo } = await payFor(env, sql, c, who, t.total, "Income tax");
  const [ok] = await sql`UPDATE companies SET tax_due_at = ${iso(nextDue(c.tax_due_at))}::timestamptz, tax_from = ${t.to}::timestamptz WHERE id = ${id} AND status = 'active' AND date_trunc('milliseconds', tax_due_at) = ${iso(c.tax_due_at)}::timestamptz RETURNING tax_due_at`
    .catch(async (e) => { await undo(); throw e; });
  if (!ok) { await undo(); throw new HttpError(409, "Someone filed it a moment ago. Your money is on its way back."); }
  const fid = await addFiling(sql, who, { kind: "tax", entity: c.entity, companyId: id, name: c.name, ticker: c.ticker, fee: t.total, data: { from: t.from, to: t.to, income: t.income, costs: t.costs, profit: t.profit, tax: t.tax, late: t.late } });
  await govIncome(sql, null, t.total, "income tax", `Income tax: ${c.name}`, `filing:${fid}`).catch((e) => console.error("income tax to government failed", e));
  const back = (await reopen(sql, id)).length > 0;
  await logCo(sql, id, who.name, "taxes filed", dollars(t.total));
  return json({ ok: true, message: `Tax return filed. ${t.total ? `${dollars(t.total)} was paid ${from}.` : "Nothing to pay this time."} The next one is due ${new Date(ok.tax_due_at).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.${back ? ` ${c.name} can sell again.` : ""}` });
}
// POST /api/government/business/:id/convert { entity }: turn it into another kind (the Founder)
export async function convert(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "convert");
  const { c, role } = await myCompany(sql, who, params.id, true);
  if (role !== "founder") throw new HttpError(403, "Only the Founder can change what kind of company it is.");
  const id = num(c.id), entity = String((await readJson(request)).entity || ""), E = entityOf(entity);
  if (!E) throw new HttpError(400, "Pick a kind of company.");
  if (entity === c.entity) throw new HttpError(400, `${c.name} is already that kind.`);
  if (c.sales_stopped_at) throw new HttpError(409, "File what's overdue first.");
  if (entity === "sole") {
    const [n] = await sql`SELECT (SELECT count(*) FROM company_employees WHERE company_id = ${id})::int AS employees, (SELECT count(*) FROM company_products WHERE company_id = ${id})::int AS products,
      (SELECT count(*) FROM stock_holdings WHERE company_id = ${id} AND shares > 0 AND xuid <> ${c.owner_xuid})::int AS others, (SELECT count(*) FROM company_members WHERE company_id = ${id})::int AS members,
      (SELECT count(*) FROM biz_factories WHERE company_id = ${id})::int AS factories, (SELECT count(*) FROM bank_loans WHERE company_id = ${id} AND kind = 'business' AND status <> 'paid')::int AS loans,
      (SELECT count(*) FROM companies WHERE owner_xuid = ${c.owner_xuid} AND entity = 'sole' AND status = 'active')::int AS soles`;
    const L = E.limits, why = [n.soles ? "you already have a sole proprietorship" : "", n.others || n.members ? "it has other owners or Co-Founders" : "", n.employees > L.employees ? `it has more than ${L.employees} employees` : "", n.products > L.products ? `it has more than ${L.products} products` : "",
      n.factories ? "it has a factory" : "", n.loans ? "it has a business loan" : "", c.franchise_of || c.franchise_open ? "it's part of a franchise" : ""].filter(Boolean);
    if (why.length) throw new HttpError(409, `It can't be a sole proprietorship: ${why.join(", ")}.`);
  }
  const [wait] = await sql`SELECT 1 AS x FROM co_filings WHERE company_id = ${id} AND kind = 'convert' AND status = 'pending'`;
  if (wait) throw new HttpError(409, "It's already waiting for an answer.");
  const { from, undo } = await payFor(env, sql, c, who, E.form, `Change to ${E.short}`);
  const fid = await addFiling(sql, who, { kind: "convert", entity, companyId: id, name: c.name, ticker: c.ticker, fee: E.form, status: E.approval ? "pending" : "approved", by: E.approval ? "" : "Automatic", data: { from: c.entity } })
    .catch(async (e) => { await undo(); throw e; });
  if (!fid) { await undo(); throw new HttpError(409, "It's already waiting for an answer. Your money is on its way back."); }
  if (!E.approval) {
    await setEntity(sql, c, entity, who.name);
    await feeToGov(sql, fid, E.form, `Change to ${E.short}: ${c.name}`);
    return json({ ok: true, message: `${c.name} is a sole proprietorship now. ${dollars(E.form)} was paid ${from}.` });
  }
  await tellRegistrars(env, sql, who, `Change to approve: ${c.name}`, `${who.name} wants to turn ${c.name} into ${entity === "llc" ? "an LLC" : "a corporation"}.`, `filing-${fid}`).catch((e) => console.error("telling the government failed", e));
  return json({ ok: true, message: `Sent to the government. ${dollars(E.form)} (${from}) is held until they answer. You get it back if they say no.` });
}
async function setEntity(sql, c, entity, by) {
  await sql`UPDATE companies SET entity = ${entity}::text, entity_number = ${filingNumber(entity, num(c.id))}::text WHERE id = ${num(c.id)}`;
  await logCo(sql, num(c.id), by, "company type", `${ENTITIES[c.entity]?.short || "none"} → ${ENTITIES[entity].short}`);
}

// ---------- the desk ----------
const govNote = async (sql, who, action, detail) => { const gov = await government(sql); if (gov) await logCo(sql, gov.id, who.name, action, detail); };
const filer = (f) => ({ xuid: f.xuid, name: f.name, user: { id: f.user_id } });
const heldBack = (env, sql, f, why) => giveBack(env, sql, filer(f), num(f.fee_cents) + num(f.seed_cents), `Government: ${f.co_name} ${why}, your money back`);
// POST /api/government/filings/:id { action: "approve" | "deny" | "withdraw", answer }
export async function decide(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "decide");
  const body = await readJson(request), id = idOf(params.id);
  const [f] = await sql`SELECT * FROM co_filings WHERE id = ${id}`;
  if (!f || !["formation", "convert"].includes(f.kind)) throw new HttpError(404, "That application isn't here.");
  if (f.status !== "pending") throw new HttpError(409, "It was already answered.");
  const claim = async (status, answer = "") => {
    const [ok] = await sql`UPDATE co_filings SET status = ${status}::text, answer = ${answer}::text, decided_by = ${who.name}::text, decided_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`;
    if (!ok) throw new HttpError(409, "It was already answered.");
  };
  if (body.action === "withdraw") {
    if (f.xuid !== who.xuid) throw new HttpError(403, "That isn't your application.");
    await claim("withdrawn");
    await heldBack(env, sql, f, "application withdrawn");
    return json({ ok: true, message: "Withdrawn. Your money is on its way back to your balance." });
  }
  const reg = await registrar(env, sql, who);
  if (!reg.ok) throw new HttpError(403, "Only the government can answer applications.");
  if (f.xuid === who.xuid && !reg.boss) throw new HttpError(403, "Someone else has to answer your own application.");
  const answer = String(body.answer || "").trim() ? await clean(sql, body.answer, 200, "Your answer") : "";
  const E = ENTITIES[f.entity], tag = `filing-${id}`;
  if (body.action === "deny") {
    await claim("denied", answer);
    await govNote(sql, who, "denied a company", f.co_name);
    await heldBack(env, sql, f, "application denied");
    await tell(env, sql, f.xuid, `${f.co_name}: not approved`, `${answer || "The government said no."} Your money is on its way back.`, tag, APP);
    return json({ ok: true, message: `Denied. ${f.name} gets the money back.` });
  }
  if (body.action !== "approve") throw new HttpError(400, "Unknown action.");
  await claim("approved", answer);
  let companyId = f.company_id == null ? null : num(f.company_id);
  try {
    if (f.kind === "formation") {
      companyId = await createCompany(sql, filer(f), { ...f.data, name: f.co_name, ticker: f.ticker, seed: num(f.seed_cents), entity: f.entity }, num(f.fee_cents));
      if (!companyId) {
        await sql`UPDATE co_filings SET status = 'denied', answer = 'Another company took that name or ticker first.' WHERE id = ${id}`;
        await heldBack(env, sql, f, "name was taken");
        await tell(env, sql, f.xuid, `${f.co_name}: not approved`, "Another company took that name or ticker first. Your money is on its way back. Apply again with another name.", tag, APP);
        throw new HttpError(409, "Another company took that name or ticker first, so it was denied and the money went back.");
      }
      await sql`UPDATE co_filings SET company_id = ${companyId}::bigint WHERE id = ${id}`;
    } else {
      const [c] = await sql`SELECT * FROM companies WHERE id = ${companyId} AND status = 'active'`;
      if (!c) { await sql`UPDATE co_filings SET status = 'denied', answer = 'The company closed.' WHERE id = ${id}`; await heldBack(env, sql, f, "closed"); throw new HttpError(409, "That company closed, so the money went back."); }
      await setEntity(sql, c, f.entity, who.name);
    }
  } catch (e) {   // nothing was made: it waits for an answer again
    if (!(e instanceof HttpError)) await sql`UPDATE co_filings SET status = 'pending', decided_at = NULL, decided_by = '', answer = '' WHERE id = ${id} AND status = 'approved'`;
    throw e;
  }
  await govNote(sql, who, "approved a company", `${f.co_name}, ${E.name}`);
  await feeToGov(sql, id, num(f.fee_cents), `${E.short} filing: ${f.co_name}`);
  const number = filingNumber(f.entity, companyId);
  await tell(env, sql, f.xuid, `${f.co_name} is approved`, `It's ${f.entity === "llc" ? "an LLC" : "a corporation"} now, No. ${number}.${answer ? ` ${answer}` : ""}${f.kind === "formation" ? " Open its bank account next, so it can take payments." : ""}`, tag, APP);
  return json({ ok: true, companyId, message: `Approved. ${f.co_name} is registered, No. ${number}.` });
}

// GET /api/government/registry?q=: anyone can look a company up (private ones only show to the government)
export async function search(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 40), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const reg = await registrar(env, sql, who);
  const rows = await sql`SELECT * FROM companies WHERE status = 'active' AND entity IS NOT NULL AND (visibility = 'public' OR ${reg.ok}::boolean OR owner_xuid = ${who.xuid || ""})
                            AND (${q} = '' OR name ILIKE ${like} OR ticker = upper(${q}) OR entity_number = upper(${q}) OR owner_name ILIKE ${like}) ORDER BY name LIMIT 60`;
  return json({ ok: true, companies: rows.map(shapeCo) });
}
export const filingsWaiting = async (sql) => (await sql`SELECT count(*)::int AS n FROM co_filings WHERE status = 'pending'`)[0].n;

// ---------- every 5 minutes: reminders, late fees and stopping sales; money back for companies that closed while waiting ----------
const DUE_TEXT = {
  open: (what, d) => [`${what} due soon`, `File by ${d}. It's filled in already, so it takes a minute.`],
  due: (what, d) => [`${what} was due ${d}`, "File it this week to avoid a late fee."],
  late: (what) => [`${what} is late`, `There's a late fee now. After ${STOP_DAYS} days the company can't sell until it's filed.`],
  stopped: (what) => ["Sales are stopped", `${what} is more than ${STOP_DAYS} days late. The company can sell again as soon as you file it.`],
};
export async function cron(env) {
  const sql = getDb(env);
  const rows = await sql`SELECT * FROM companies WHERE status = 'active' AND entity IS NOT NULL AND LEAST(report_due_at, tax_due_at) < now() + interval '5 days' ORDER BY id LIMIT 500`;
  for (const c of rows) {
    const id = num(c.id), soon = (d) => new Date(d) - Date.now() < 5 * DAY;
    const parts = [["Company report", c.report_due_at], ["Income tax return", c.tax_due_at]].filter(([, d]) => soon(d)).map(([what, d]) => ({ what, d, state: filingState(d) }));
    const rank = { open: 0, due: 1, late: 2, stopped: 3 };
    const worst = parts.reduce((a, b) => (rank[b.state] > rank[a.state] ? b : a));
    const key = parts.map((p) => `${p.what[0]}:${p.state}:${iso(p.d).slice(0, 10)}`).join("|");
    if (key === c.filing_notice) continue;
    const [mine] = await sql`UPDATE companies SET filing_notice = ${key}::text, sales_stopped_at = CASE WHEN ${worst.state === "stopped"}::boolean THEN COALESCE(sales_stopped_at, now()) ELSE sales_stopped_at END
                              WHERE id = ${id} AND filing_notice IS NOT DISTINCT FROM ${c.filing_notice}::text RETURNING id`;
    if (!mine) continue;
    const what = parts.filter((p) => p.state === worst.state).map((p) => p.what).join(" and ");
    const [title, text] = DUE_TEXT[worst.state](what, new Date(worst.d).toLocaleDateString("en-US", { month: "long", day: "numeric" }));
    if (worst.state === "stopped" && !c.sales_stopped_at) await logCo(sql, id, "The government", "sales stopped", `${what} overdue`);
    await tell(env, sql, c.owner_xuid, `${c.name}: ${title}`, text, `filing-due-${id}`, `/gov#/companies/${id}`);
  }
  const gone = await sql`SELECT f.* FROM co_filings f JOIN companies c ON c.id = f.company_id WHERE f.status = 'pending' AND f.kind = 'convert' AND c.status <> 'active' LIMIT 20`;
  for (const f of gone) {
    const [ok] = await sql`UPDATE co_filings SET status = 'withdrawn', answer = 'The company closed.', decided_at = now() WHERE id = ${num(f.id)} AND status = 'pending' RETURNING id`;
    if (ok) await heldBack(env, sql, f, "closed");
  }
}

export { ENTITY_KEYS, shapeCo };
export const routes = [
  ["GET", "/api/government/business", mine],
  ["GET", "/api/government/business/:id", one],
  ["POST", "/api/government/business/:id/report", fileReport],
  ["POST", "/api/government/business/:id/tax", fileTax],
  ["POST", "/api/government/business/:id/convert", convert],
  ["POST", "/api/government/filings/:id", decide],
  ["GET", "/api/government/registry", search],
];
