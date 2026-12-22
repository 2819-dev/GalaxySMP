// Company management (the #Business channel): private companies and invites, employees and payroll, filing fees for
// renaming and switching between public and private, industries, a management log, and dissolving a company.
// The Founder runs the money side; Co-Founders can invite people and read the log.
// Fees and payroll are taken from the Founder's in-game balance through the plugin (the server must be online).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { queueReward, sendRewards } from "./rewards.js";
import { me, linked, clean, loadActive, debit, pay, memberOnly, dollars, doDelist, bizTier } from "./stocks.js";
import { recordHire, onLeave, onCompanyEnd } from "./bizteam.js";
import { companyAccount, take, credit } from "./bank.js";
import { entityLimits } from "../../public/js/entity-math.js";
import { notSole } from "../lib/entity.js";
import { spot, RENAME_FEE, VISIBILITY_FEE, INDUSTRIES, BIZ_TIERS, MAX_INVITES, MAX_WAGE, FOUNDER_LOCK_DAYS } from "../../public/js/stock-math.js";

async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
  await sql`DELETE FROM company_log WHERE company_id = ${id} AND id < (SELECT id FROM company_log WHERE company_id = ${id} ORDER BY id DESC OFFSET 200::int LIMIT 1)`;
}

async function leaders(request, env, params, needFounder) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id);
  const m = await memberOnly(sql, who, id);
  if (!m.mod) throw new HttpError(403, "Only the Founder and Co-Founders can manage a company.");
  if (needFounder && m.role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { sql, who, ...m };
}

// A line in the company's filings (registry.js); the fee goes to the government.
const amendment = (env, sql, who, c, fee, what, kind = "amendment") => import("./registry.js").then((m) => m.recordFiling(env, sql, who, c, kind, fee, what)).catch((e) => console.error("filing record failed", e));

async function findPlayer(sql, name) {
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${String(name || "").trim()}) LIMIT 1`;
  if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
  return p;
}

// GET /api/stocks/:id/manage
export async function manageView(request, env, ctx, url, params) {
  const { sql, who, c, role } = await leaders(request, env, params, false);
  const id = Number(c.id);
  const tierKey = c.institution === "agency" ? "pro" : await bizTier(env, sql, c.owner_xuid), T = entityLimits(c.entity, BIZ_TIERS[tierKey]);
  const [[ledger], employees, invites, log] = await Promise.all([
    sql`SELECT COALESCE(sum(amount_cents - fee_cents) FILTER (WHERE from_id = ${id} AND status = 'paid' AND settled_at > now() - interval '30 days'), 0)::bigint AS income,
               COALESCE(sum(amount_cents) FILTER (WHERE to_id = ${id} AND status = 'paid' AND settled_at > now() - interval '30 days'), 0)::bigint AS spent,
               count(*) FILTER (WHERE to_id = ${id} AND status = 'pending')::int AS due,
               count(*) FILTER (WHERE from_id = ${id} AND status = 'pending')::int AS owed
          FROM company_invoices WHERE from_id = ${id} OR to_id = ${id}`,
    sql`SELECT name, title, wage_cents, hired_at, job_role FROM company_employees WHERE company_id = ${id} ORDER BY hired_at`,
    sql`SELECT name, created_at FROM company_invites WHERE company_id = ${id} ORDER BY created_at DESC`,
    sql`SELECT actor, action, detail, created_at FROM company_log WHERE company_id = ${id} ORDER BY id DESC LIMIT 40`,
  ]);
  const payroll = employees.reduce((a, e) => a + Number(e.wage_cents), 0);
  const next = c.last_payroll_at ? new Date(new Date(c.last_payroll_at).getTime() + 864e5) : null;
  const lockEnds = new Date(new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5);
  return json({
    ok: true, role, isFounder: role === "founder",
    company: { id, name: c.name, ticker: c.ticker, kind: c.kind, entity: c.entity || null, entityNumber: c.entity_number || null, industry: c.industry, visibility: c.visibility, description: c.description, createdAt: c.created_at, filingPaid: Number(c.filing_cents || 0) },
    treasury: { cash: Number(c.reserve_cents), pool: Number(c.pool_shares), total: Number(c.shares_total), price: spot(Number(c.reserve_cents), Number(c.pool_shares)) },
    ledger: { income: Number(ledger.income), spent: Number(ledger.spent), due: ledger.due, owed: ledger.owed },
    fees: { rename: RENAME_FEE, visibility: VISIBILITY_FEE },
    tier: tierKey, limits: { employees: T.employees, invites: MAX_INVITES, wage: MAX_WAGE },
    employees: employees.map((e) => ({ name: e.name, title: e.title, wage: Number(e.wage_cents), since: e.hired_at, jobRole: e.job_role || "" })),
    invites: invites.map((i) => ({ name: i.name, at: i.created_at })),
    log: log.map((l) => ({ actor: l.actor, action: l.action, detail: l.detail, at: l.created_at })),
    payroll: { total: payroll, next: next && next > new Date() ? next.toISOString() : null, auto: Boolean(c.auto_payroll) },
    canDissolve: role === "founder" && new Date() >= lockEnds, dissolveFrom: lockEnds.toISOString(),
  });
}

// POST /api/stocks/:id/invites { name }   and   /invites/remove { name }
export async function inviteAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, false);
  notSole(c, "have members");
  await rateLimit(env, "POLL_LIMITER", `coinvite:${who.user.id}`);
  const body = await readJson(request);
  const p = await findPlayer(sql, body.name);
  if (p.xuid === c.owner_xuid) throw new HttpError(400, "That's the Founder.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_invites WHERE company_id = ${Number(c.id)}`;
  if (n >= MAX_INVITES) throw new HttpError(400, `You can invite up to ${MAX_INVITES} people. Remove someone first.`);
  await sql`INSERT INTO company_invites (company_id, xuid, name, invited_by) VALUES (${Number(c.id)}::bigint, ${p.xuid}::text, ${p.gamertag}::text, ${who.name}::text) ON CONFLICT (company_id, xuid) DO NOTHING`;
  await logCo(sql, Number(c.id), who.name, "invite", p.gamertag);
  return json({ ok: true, message: `${p.gamertag} was invited to ${c.name}.` });
}
export async function inviteRemove(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, false);
  const body = await readJson(request);
  const done = await sql`DELETE FROM company_invites WHERE company_id = ${Number(c.id)} AND lower(name) = lower(${String(body.name || "")}) RETURNING name`;
  if (!done.length) throw new HttpError(404, "That person isn't invited.");
  await logCo(sql, Number(c.id), who.name, "uninvite", done[0].name);
  return json({ ok: true, message: "Invite removed. If they own shares, they keep them." });
}

// POST /api/stocks/:id/employees { name, title, wage (cents) }   and   /employees/remove { name }   (Founder)
export async function employeeSet(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  await rateLimit(env, "POLL_LIMITER", `coemp:${who.user.id}`);
  const body = await readJson(request);
  const p = await findPlayer(sql, body.name);
  if (p.xuid === c.owner_xuid) throw new HttpError(400, "You're the Founder.");
  const title = (await clean(sql, body.title || "Employee", 24, "Job title")) || "Employee";
  const wage = Math.floor(Number(body.wage) || 0);
  if (!(wage >= 0 && wage <= MAX_WAGE)) throw new HttpError(400, `A wage is between $0 and ${dollars(MAX_WAGE)} per payday.`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_employees WHERE company_id = ${Number(c.id)} AND xuid <> ${p.xuid}`;
  const T = entityLimits(c.entity, BIZ_TIERS[c.institution === "agency" ? "pro" : await bizTier(env, sql, c.owner_xuid)]);
  if (n >= T.employees && c.entity === "sole") throw new HttpError(400, `A sole proprietorship can have up to ${T.employees} employees. Turn it into an LLC to hire more (Government app > Companies).`);
  if (n >= T.employees) throw new HttpError(400, `${T.name} companies can have up to ${T.employees} employees.${T.name === "BIZ Pro+" ? "" : " Galaxy+ and Galaxy Pro+ raise this."}`);
  await sql`INSERT INTO company_employees (company_id, xuid, name, title, wage_cents) VALUES (${Number(c.id)}::bigint, ${p.xuid}::text, ${p.gamertag}::text, ${title}::text, ${wage}::bigint)
            ON CONFLICT (company_id, xuid) DO UPDATE SET title = EXCLUDED.title, wage_cents = EXCLUDED.wage_cents, name = EXCLUDED.name`;
  await recordHire(sql, { companyId: Number(c.id), xuid: p.xuid, name: p.gamertag, title });   // job history for their profile
  await logCo(sql, Number(c.id), who.name, "employee", `${p.gamertag}: ${title}, ${dollars(wage)} per payday`);
  return json({ ok: true, message: `${p.gamertag} is now ${title}${wage ? `, paid ${dollars(wage)} per payday` : ""}.` });
}
export async function employeeRemove(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  const body = await readJson(request);
  const done = await sql`DELETE FROM company_employees WHERE company_id = ${Number(c.id)} AND lower(name) = lower(${String(body.name || "")}) RETURNING name, xuid`;
  if (!done.length) throw new HttpError(404, "That person isn't an employee.");
  await onLeave(env, sql, c, done[0].xuid, "fired");   // closes their history, clock and schedule; a referral bonus still on hold goes back to you
  await logCo(sql, Number(c.id), who.name, "fired", done[0].name);
  return json({ ok: true, message: `${done[0].name} no longer works here.` });
}

// Pays every employee their wage out of the Founder's balance, once a day. Used by "Run payroll" and by automatic payday.
async function payrollFor(env, sql, c, actor) {
  const id = Number(c.id);
  const emps = await sql`SELECT xuid, name, wage_cents FROM company_employees WHERE company_id = ${id} AND wage_cents > 0`;
  const total = emps.reduce((a, e) => a + Number(e.wage_cents), 0);
  if (!total) throw new HttpError(400, "No employee has a wage yet.");
  if (c.last_payroll_at && Date.now() < new Date(c.last_payroll_at).getTime() + 864e5) throw new HttpError(429, "Payroll can run once a day.");
  // wages come from the company's bank account when it has enough, otherwise from the Founder's balance
  const acct = await companyAccount(sql, id, c.name);
  const fromBank = (await take(sql, acct.id, total, "payroll", `Payroll: ${emps.length} employee${emps.length === 1 ? "" : "s"}`)) !== null;
  if (!fromBank && c.institution === "agency") throw new HttpError(409, `${c.name}'s account doesn't have ${dollars(total)} for payroll. Ask the government for funding.`);
  if (!fromBank) await debit(env, c.owner_xuid, total, `Payroll for ${c.ticker}`);
  const claim = await sql`UPDATE companies SET last_payroll_at = now() WHERE id = ${id} AND (last_payroll_at IS NULL OR last_payroll_at < now() - interval '1 day') RETURNING id`;
  if (!claim.length) {
    if (fromBank) await credit(sql, acct.id, total, "payroll refund", "Payroll already ran today");
    else await pay(env, sql, c.owner_xuid, c.owner_name, total, `Stock market: payroll refund for ${c.ticker}`);
    throw new HttpError(429, fromBank ? "Payroll already ran today. The money went back to the company account." : "Payroll already ran today. Your money is on its way back.");
  }
  for (const e of emps) await queueReward(sql, { xuid: e.xuid, name: e.name, cents: Number(e.wage_cents), reason: `Stock market: wages from ${c.name}` });
  await sendRewards(env, sql).catch(() => {});
  await logCo(sql, id, actor, "payroll", `${emps.length} employee${emps.length === 1 ? "" : "s"}, ${dollars(total)}`);
  return { n: emps.length, total };
}

// POST /api/stocks/:id/payroll   (Founder, once a day): pays every employee their wage out of the Founder's balance
export async function runPayroll(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  await rateLimit(env, "POLL_LIMITER", `copay:${who.user.id}`);
  const { n, total } = await payrollFor(env, sql, c, who.name);
  return json({ ok: true, message: `Paid ${dollars(total)} in wages to ${n} ${n === 1 ? "employee" : "employees"}.` });
}

// POST /api/stocks/:id/autopay { on }   (Founder): wages pay themselves every day, from the Founder's balance
export async function setAutoPay(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  const on = Boolean((await readJson(request)).on);
  await sql`UPDATE companies SET auto_payroll = ${on}::boolean, auto_payroll_tried_at = NULL WHERE id = ${Number(c.id)}`;
  await logCo(sql, Number(c.id), who.name, "auto payday", on ? "on" : "off");
  return json({ ok: true, autoPay: on, message: on ? "Automatic payday is on: wages are paid once a day from the company's bank account (or your balance, while the server is online, if the account is short)." : "Automatic payday is off. Run payroll yourself." });
}

// Every few minutes: companies with automatic payday whose day is up. A payment that fails (not enough money, or the
// server is offline) is tried again an hour later; the Founder is told once when they're short.
export async function autoPayroll(env) {
  const sql = getDb(env);
  const due = await sql`SELECT * FROM companies WHERE status = 'active' AND auto_payroll AND frozen_at IS NULL
                          AND (last_payroll_at IS NULL OR last_payroll_at < now() - interval '1 day')
                          AND (auto_payroll_tried_at IS NULL OR auto_payroll_tried_at < now() - interval '1 hour')
                          AND EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = companies.id AND e.wage_cents > 0)
                        ORDER BY id LIMIT 20`;
  for (const c of due) {
    try {
      await payrollFor(env, sql, c, "Automatic payday");
      await sql`UPDATE companies SET auto_payroll_tried_at = NULL WHERE id = ${Number(c.id)}`;
    } catch (e) {
      await sql`UPDATE companies SET auto_payroll_tried_at = now() WHERE id = ${Number(c.id)}`;
      if (e.offline) break;   // the server is offline: nobody can be paid right now
      if (e.status === 409 && !c.auto_payroll_tried_at) await logCo(sql, Number(c.id), "Automatic payday", "payroll failed", String(e.message || "").slice(0, 160)).catch(() => {});
    }
  }
}

// POST /api/stocks/:id/rename { name }   (Founder, filing fee)
export async function renameCompany(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  await rateLimit(env, "POLL_LIMITER", `corename:${who.user.id}`);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 28, "Name");
  if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
  if (name.toLowerCase() === String(c.name).toLowerCase()) throw new HttpError(400, "That's the current name.");
  const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE lower(name) = lower(${name}) AND id <> ${Number(c.id)} LIMIT 1`;
  if (dupe) throw new HttpError(409, "A company already uses that name.");
  await debit(env, who.xuid, RENAME_FEE, `Renamed ${c.ticker} (filing fee)`);
  const done = await sql`UPDATE companies SET name = ${name}::text, filing_cents = filing_cents + ${RENAME_FEE}::bigint WHERE id = ${Number(c.id)} AND NOT EXISTS (SELECT 1 FROM companies x WHERE lower(x.name) = lower(${name}) AND x.id <> ${Number(c.id)}) RETURNING id`;
  if (!done.length) {
    await pay(env, sql, who.xuid, who.name, RENAME_FEE, `Stock market: rename refund for ${c.ticker}`);
    throw new HttpError(409, "A company already uses that name. Your fee is on its way back.");
  }
  await logCo(sql, Number(c.id), who.name, "rename", `${c.name} → ${name}`);
  await amendment(env, sql, who, { ...c, name }, RENAME_FEE, `New name: ${name} (was ${c.name})`);
  return json({ ok: true, message: `Renamed to ${name}. Filing fee paid: ${dollars(RENAME_FEE)}.` });
}

// POST /api/stocks/:id/visibility { value: "public" | "private" }   (Founder, filing fee)
export async function setVisibility(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  const body = await readJson(request);
  const value = body.value === "private" ? "private" : "public";
  if (value === c.visibility) throw new HttpError(400, `It's already ${value}.`);
  if (c.institution && value === "public") throw new HttpError(403, "Banks, card networks and the government stay off the stock market.");
  await debit(env, who.xuid, VISIBILITY_FEE, `${c.ticker} filing: make ${value}`);
  await sql`UPDATE companies SET visibility = ${value}::text, filing_cents = filing_cents + ${VISIBILITY_FEE}::bigint WHERE id = ${Number(c.id)}`;
  await logCo(sql, Number(c.id), who.name, "visibility", value);
  await amendment(env, sql, who, c, VISIBILITY_FEE, `Now ${value}`);
  return json({ ok: true, message: value === "private" ? `${c.name} is private now: only shareholders, employees and invited people can see it. Filing fee: ${dollars(VISIBILITY_FEE)}.` : `${c.name} is public now. Filing fee: ${dollars(VISIBILITY_FEE)}.` });
}

// A mall that has companies renting from it stays a mall.
export async function keepMall(sql, c, industry) {
  if (c.industry !== "mall" || industry === "mall") return;
  const [r] = await sql`SELECT 1 AS x FROM biz_mall_leases WHERE mall_id = ${Number(c.id)} AND status = 'active' LIMIT 1`;
  if (r) throw new HttpError(409, "Companies rent stores in this mall. End their leases before you change the industry.");
}
// POST /api/stocks/:id/industry { value }   (Founder, free)
export async function setIndustry(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  const body = await readJson(request);
  if (!INDUSTRIES.some(([k]) => k === body.value)) throw new HttpError(400, "Choose an industry from the list.");
  await keepMall(sql, c, body.value);
  await sql`UPDATE companies SET industry = ${body.value}::text WHERE id = ${Number(c.id)}`;
  await logCo(sql, Number(c.id), who.name, "industry", body.value);
  return json({ ok: true, message: "Industry saved." });
}

// POST /api/stocks/:id/dissolve { confirm: ticker }   (Founder, after the first days)
export async function dissolve(request, env, ctx, url, params) {
  const { sql, who, c } = await leaders(request, env, params, true);
  const body = await readJson(request);
  if (c.institution === "agency") throw new HttpError(400, "Close a government agency from the Government page in Galaxy Bank.");
  if (String(body.confirm || "").toUpperCase() !== c.ticker) throw new HttpError(400, `Type the ticker (${c.ticker}) to confirm.`);
  if (Date.now() < new Date(c.created_at).getTime() + FOUNDER_LOCK_DAYS * 864e5) throw new HttpError(403, `A company can be dissolved after its first ${FOUNDER_LOCK_DAYS} days.`);
  const fresh = await loadActive(sql, Number(c.id));
  const paid = await doDelist(env, sql, fresh, "was dissolved by its Founder", who.name);
  await amendment(env, sql, who, c, 0, "", "dissolution");
  await onCompanyEnd(env, sql, c, "dissolved").catch((e) => console.error("closing the team failed", e));
  return json({ ok: true, message: `${c.name} was dissolved. ${paid} shareholders were paid their share of its cash.` });
}
