// Galaxy Business company HQ: everything a company's team needs to run it, on one screen.
//   GET /api/biz/manage        every company you run or work at, with how many things need you in each
//   GET /api/biz/manage/:id/access   what your role lets you do here, and if its industry is Mall (which tabs to show)
//   GET /api/biz/manage/:id    one company: key numbers, a to-do list built from real data, a setup checklist,
//                              the team (with payroll) and recent activity. Founders and Co-Founders see money; employees see their own work.
//   GET/POST /api/biz/manage/:id/automations   (Founder and Co-Founders) automatic payday, invoice reminders and bills that pay themselves in one place; the cron sends invoice reminders
// Otherwise read-only: every button in the HQ opens the tool that already does the job (team, money, store, licenses, tasks).
import { getDb } from "../lib/db.js";
import { json, HttpError, readJson } from "../lib/http.js";
import { notify } from "./notify.js";
import { me, roleOf } from "./stocks.js";
import { headUrlFor } from "./heads.js";
import { permsOf } from "./bizteam.js";
import { hasLicense } from "./industry.js";
import { filingState } from "../../public/js/entity-math.js";
import { LICENSES, INDUSTRY_TOOLS } from "../../public/js/industry-math.js";

const GOV_APP = "https://gov.galaxymc.us";

const n = (v) => Number(v || 0);
const dollars = (detail) => { const m = /\$([\d,]+(?:\.\d+)?)\s*$/.exec(String(detail || "")); return m ? Math.round(Number(m[1].replace(/,/g, "")) * 100) : 0; };

// money in and out for the last 8 weeks (Monday to Sunday, UTC): paid invoices in; paid bills and payroll out; plus what the team logged in Books
async function weeklyTrend(sql, id) {
  const [inn, out, pay, books] = await Promise.all([
    sql`SELECT date_trunc('week', settled_at AT TIME ZONE 'UTC')::date AS w, sum(amount_cents - fee_cents)::bigint AS c FROM company_invoices
         WHERE from_id = ${id} AND status = 'paid' AND settled_at > now() - interval '56 days' GROUP BY 1`,
    sql`SELECT date_trunc('week', settled_at AT TIME ZONE 'UTC')::date AS w, sum(amount_cents)::bigint AS c FROM company_invoices
         WHERE to_id = ${id} AND status = 'paid' AND settled_at > now() - interval '56 days' GROUP BY 1`,
    sql`SELECT date_trunc('week', created_at AT TIME ZONE 'UTC')::date AS w, detail FROM company_log WHERE company_id = ${id} AND action = 'payroll' AND created_at > now() - interval '56 days'`,
    sql`SELECT date_trunc('week', day)::date AS w, kind, sum(amount_cents)::bigint AS c FROM biz_expenses WHERE company_id = ${id} AND day > current_date - 56 GROUP BY 1, 2`.catch(() => []),
  ]);
  const key = (d) => new Date(d).toISOString().slice(0, 10);
  const weeks = [];
  const now = new Date(); const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  for (let i = 7; i >= 0; i--) weeks.push({ week: key(new Date(monday.getTime() - i * 7 * 86400000)), in: 0, out: 0 });
  const at = Object.fromEntries(weeks.map((w) => [w.week, w]));
  for (const r of inn) if (at[key(r.w)]) at[key(r.w)].in += n(r.c);
  for (const r of out) if (at[key(r.w)]) at[key(r.w)].out += n(r.c);
  for (const r of pay) if (at[key(r.w)]) at[key(r.w)].out += dollars(r.detail);
  for (const r of books) if (at[key(r.w)]) at[key(r.w)][r.kind === "income" ? "in" : "out"] += n(r.c);
  return weeks;
}

// the things that need someone, per company (leads see everything, employees only their own tasks)
async function needsFor(sql, ids, xuid, leadIds) {
  if (!ids.length) return new Map();
  const [apps, pay, orders, bills, lic, tasks, mall, rent, budgets, papers, plans, stages] = await Promise.all([
    sql`SELECT company_id AS id, count(*)::int AS n FROM company_applications WHERE company_id = ANY(${leadIds}::bigint[]) AND status = 'pending' GROUP BY company_id`,
    sql`SELECT c.id FROM companies c WHERE c.id = ANY(${leadIds}::bigint[]) AND EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.wage_cents > 0)
          AND NOT c.auto_payroll AND (c.last_payroll_at IS NULL OR c.last_payroll_at < now() - interval '24 hours')`,
    sql`SELECT seller_id AS id, count(*)::int AS n FROM biz_orders WHERE seller_id = ANY(${leadIds}::bigint[]) AND status = 'ordered' GROUP BY seller_id`,
    sql`SELECT to_id AS id, count(*)::int AS n, sum(amount_cents)::bigint AS cents FROM company_invoices WHERE to_id = ANY(${leadIds}::bigint[]) AND status = 'pending' GROUP BY to_id`,
    sql`SELECT company_id AS id, kind, status, expires_at FROM biz_licenses WHERE company_id = ANY(${leadIds}::bigint[])
          AND ((status = 'active' AND expires_at < now() + interval '7 days') OR (status = 'expired' AND decided_at > now() - interval '30 days'))`,
    sql`SELECT company_id AS id, count(*) FILTER (WHERE due < current_date)::int AS overdue, count(*)::int AS mine FROM biz_tasks
         WHERE company_id = ANY(${ids}::bigint[]) AND status <> 'done' AND assignee_xuid = ${xuid}::text GROUP BY company_id`,
    // a mall: applications for a store, stores that owe rent, open requests
    sql`SELECT l.mall_id AS id, count(*) FILTER (WHERE l.status = 'applied')::int AS apps, count(*) FILTER (WHERE l.status = 'active' AND l.owed_cents > 0)::int AS late,
               (SELECT count(*) FROM biz_mall_requests r JOIN biz_mall_leases x ON x.id = r.lease_id WHERE x.mall_id = l.mall_id AND x.status = 'active' AND r.status = 'open')::int AS reqs
          FROM biz_mall_leases l WHERE l.mall_id = ANY(${leadIds}::bigint[]) AND l.status IN ('applied', 'active') GROUP BY l.mall_id`,
    // a store in a mall: offers to answer, rent owed
    sql`SELECT tenant_id AS id, count(*) FILTER (WHERE status = 'offered')::int AS offers, COALESCE(sum(owed_cents) FILTER (WHERE status = 'active'), 0)::bigint AS owed
          FROM biz_mall_leases WHERE tenant_id = ANY(${leadIds}::bigint[]) AND status IN ('offered', 'active') GROUP BY tenant_id`,
    // Books: categories over their monthly budget
    sql`SELECT b.company_id AS id, count(*)::int AS n FROM biz_budgets b
          WHERE b.company_id = ANY(${leadIds}::bigint[]) AND b.limit_cents < (SELECT COALESCE(sum(e.amount_cents), 0) FROM biz_expenses e WHERE e.company_id = b.company_id
            AND e.kind = 'expense' AND e.category = b.category AND e.day >= date_trunc('month', current_date)::date) GROUP BY b.company_id`.catch(() => []),
    sql`SELECT id, report_due_at, tax_due_at FROM companies WHERE id = ANY(${leadIds}::bigint[]) AND institution IS NULL`,
    // build jobs: plans the client wants changed, and (as the client) plans and finished stages to answer
    sql`SELECT company_id AS id, count(*)::int AS n FROM build_plans WHERE company_id = ANY(${leadIds}::bigint[]) AND status = 'changes' GROUP BY company_id`,
    sql`SELECT j.client_company_id AS id, j.id AS job, j.title, j.status FROM build_jobs j WHERE j.client_company_id = ANY(${leadIds}::bigint[])
          AND ((j.status = 'open' AND EXISTS (SELECT 1 FROM build_plans p WHERE p.job_id = j.id AND p.status = 'sent')) OR (j.status = 'building' AND EXISTS (SELECT 1 FROM bank_contracts k WHERE k.build_job_id = j.id AND k.status = 'submitted')))`,
  ]);
  const out = new Map(ids.map((id) => [id, []]));
  const add = (id, item) => out.get(Number(id))?.push(item);
  for (const r of apps) add(r.id, { kind: "applications", text: `${r.n} job ${r.n === 1 ? "application" : "applications"} to answer`, tab: "team", urgent: false });
  for (const r of pay) add(r.id, { kind: "payday", text: "Payday is ready: pay your team", tab: "team", urgent: true });
  for (const r of orders) add(r.id, { kind: "orders", text: `${r.n} new ${r.n === 1 ? "order" : "orders"} to deliver`, tab: "money", urgent: true });
  for (const r of bills) add(r.id, { kind: "bills", text: `${r.n} ${r.n === 1 ? "invoice" : "invoices"} to pay ($${(n(r.cents) / 100).toLocaleString("en-US")})`, tab: "money", urgent: false });
  for (const r of mall) {
    if (r.apps) add(r.id, { kind: "mall", text: `${r.apps} ${r.apps === 1 ? "company wants" : "companies want"} to rent a store`, tab: "mall", urgent: true });
    if (r.late) add(r.id, { kind: "mall", text: `${r.late} ${r.late === 1 ? "store owes" : "stores owe"} rent`, tab: "mall", urgent: true });
    if (r.reqs) add(r.id, { kind: "mall", text: `${r.reqs} store ${r.reqs === 1 ? "request" : "requests"} to answer`, tab: "mall", urgent: false });
  }
  for (const r of plans) add(r.id, { kind: "builds", text: `${r.n} build ${r.n === 1 ? "plan needs" : "plans need"} changes`, tab: "builds", urgent: true });
  for (const r of stages) add(r.id, { kind: "builds", text: r.status === "open" ? `Plans to answer: ${r.title}` : `A finished stage to check: ${r.title}`, tab: "overview", href: `#/jobs/build/${Number(r.job)}`, urgent: true });
  for (const r of rent) {
    if (n(r.owed) > 0) add(r.id, { kind: "rent", text: `Mall rent to pay ($${(n(r.owed) / 100).toLocaleString("en-US")})`, tab: "locations", urgent: true });
    if (r.offers) add(r.id, { kind: "rent", text: `${r.offers} mall ${r.offers === 1 ? "store is" : "stores are"} offered to you`, tab: "locations", urgent: false });
  }
  for (const r of budgets) add(r.id, { kind: "budget", text: `${r.n} ${r.n === 1 ? "budget is" : "budgets are"} over the limit this month`, tab: "tools", section: "books", urgent: false });
  for (const r of lic) {
    const name = `${String(r.kind).replace(/_/g, " ")} license`;
    add(r.id, r.status === "expired" ? { kind: "license", text: `Your ${name} expired: renew it`, tab: "licenses", urgent: true }
      : { kind: "license", text: `Your ${name} expires ${new Date(r.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, tab: "licenses", urgent: false });
  }
  // reports and income tax for the government, once they're due (the Government app files them)
  for (const r of papers) for (const [due, what] of [[r.report_due_at, "report"], [r.tax_due_at, "income tax return"]]) {
    const s = filingState(due);
    if (s === "ok" || s === "open") continue;
    add(r.id, { kind: "filing", text: s === "stopped" ? `Sales are stopped: file your ${what}` : s === "late" ? `Your ${what} is late: file it soon` : `Your ${what} is due`, tab: "overview", href: `${GOV_APP}/#/companies/${Number(r.id)}`, urgent: s !== "due" });
  }
  for (const r of tasks) {
    if (r.overdue) add(r.id, { kind: "tasks", text: `${r.overdue} of your tasks ${r.overdue === 1 ? "is" : "are"} overdue`, tab: "tools", urgent: true });
    else if (r.mine) add(r.id, { kind: "tasks", text: `${r.mine} open ${r.mine === 1 ? "task" : "tasks"} for you`, tab: "tools", urgent: false });
  }
  return out;
}

async function myCompanies(sql, xuid) {
  return sql`
    SELECT c.id, c.name, c.ticker, c.emoji, c.logo, c.industry, c.owner_xuid, r.role FROM (
      SELECT id AS cid, 'founder' AS role, 0 AS k FROM companies WHERE owner_xuid = ${xuid}
      UNION ALL SELECT company_id, 'cofounder', 1 FROM company_members WHERE xuid = ${xuid} AND role = 'cofounder'
      UNION ALL SELECT company_id, 'employee', 2 FROM company_employees WHERE xuid = ${xuid}
    ) r JOIN companies c ON c.id = r.cid WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'
    ORDER BY r.k, c.created_at`;
}

// GET /api/biz/manage
export async function list(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, companies: [] });
  const seen = new Map();
  for (const r of await myCompanies(sql, who.xuid)) if (!seen.has(Number(r.id))) seen.set(Number(r.id), r);
  const rows = [...seen.values()];
  const ids = rows.map((r) => Number(r.id));
  const leadIds = rows.filter((r) => r.role !== "employee").map((r) => Number(r.id));
  const [needs, nums, people] = await Promise.all([
    needsFor(sql, ids, who.xuid, leadIds),
    leadIds.length ? sql`SELECT c.id,
        (SELECT COALESCE(sum(amount_cents), 0) FROM company_invoices WHERE from_id = c.id AND status = 'paid' AND settled_at > now() - interval '30 days')::bigint AS rev30,
        (SELECT COALESCE(sum(amount_cents), 0) FROM company_invoices WHERE from_id = c.id AND status = 'pending')::bigint AS owed,
        (SELECT COALESCE(sum(wage_cents), 0) FROM company_employees WHERE company_id = c.id)::bigint AS payroll
      FROM companies c WHERE c.id = ANY(${leadIds}::bigint[])` : [],
    sql`SELECT e.company_id AS id, count(*)::int AS team, count(*) FILTER (WHERE p.last_seen > now() - interval '10 minutes')::int AS online
          FROM company_employees e LEFT JOIN players p ON p.xuid = e.xuid WHERE e.company_id = ANY(${ids}::bigint[]) GROUP BY e.company_id`,
  ]);
  const num = new Map(nums.map((r) => [Number(r.id), r]));
  const ppl = new Map(people.map((r) => [Number(r.id), r]));
  const companies = rows.map((r) => {
    const x = num.get(Number(r.id)), p = ppl.get(Number(r.id));
    return { id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", logo: r.logo || "", industry: r.industry || "", role: r.role,
      needs: needs.get(Number(r.id)) || [], team: p?.team || 0, online: p?.online || 0,
      numbers: x ? { revenue30: n(x.rev30), owed: n(x.owed), payroll: n(x.payroll) } : null };
  });
  const lead = companies.filter((c) => c.numbers);
  return json({ ok: true, linked: true, companies,
    totals: { revenue30: lead.reduce((a, c) => a + c.numbers.revenue30, 0), owed: lead.reduce((a, c) => a + c.numbers.owed, 0), payroll: lead.reduce((a, c) => a + c.numbers.payroll, 0),
      team: companies.reduce((a, c) => a + (c.role === "employee" ? 0 : c.team), 0), needs: companies.reduce((a, c) => a + c.needs.length, 0) } });
}

// The management card for the company's industry: its license (tools are locked without one) and a number for each tool.
async function industryCard(sql, c, team) {
  const T = INDUSTRY_TOOLS[c.industry];
  if (!T || c.institution) return null;
  const id = Number(c.id);
  const [[lic], open, [k]] = await Promise.all([
    T.license ? sql`SELECT status, expires_at, renew_at FROM biz_licenses WHERE company_id = ${id} AND kind = ${T.license} ORDER BY id DESC LIMIT 1` : [],
    T.license ? hasLicense(sql, id, T.license) : true,
    sql`SELECT (SELECT count(*) FROM company_products WHERE company_id = ${id})::int AS products, (SELECT count(*) FROM biz_factories WHERE company_id = ${id})::int AS factories,
               (SELECT count(*) FROM biz_wholesale WHERE company_id = ${id} AND open)::int AS listings, (SELECT count(*) FROM biz_branches WHERE company_id = ${id})::int AS branches,
               (SELECT count(*) FROM biz_permits WHERE company_id = ${id} AND status IN ('pending', 'approved') AND ends_on >= current_date)::int AS permits,
               (SELECT count(*) FROM biz_tasks WHERE company_id = ${id} AND status <> 'done')::int AS tasks, (SELECT count(*) FROM build_jobs WHERE company_id = ${id} AND status = 'building')::int AS builds, (SELECT count(*) FROM biz_mall_units WHERE mall_id = ${id})::int AS stores,
               (SELECT count(*) FROM biz_mall_requests r JOIN biz_mall_leases l ON l.id = r.lease_id WHERE l.mall_id = ${id} AND l.status = 'active' AND r.status = 'open')::int AS requests`,
  ]);
  return { industry: c.industry, open: Boolean(open), license: T.license ? { kind: T.license, name: LICENSES[T.license].name, fee: LICENSES[T.license].fee, status: lic?.status || "none", until: lic?.expires_at || null, renewing: Boolean(lic?.renew_at) } : null, counts: { ...k, team } };
}

// GET /api/biz/manage/:id
// The team board on the HQ: announcements, who works today (weekday in UTC like Team > Schedule, Monday = 0) and your next shift.
// Shift times are as entered (no time zone), so "next" only skips shifts that already ended today by the server clock.
function boardOf(anns, shifts, xuid, teamSize) {
  const now = new Date(), today = (now.getUTCDay() + 6) % 7, nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const online = (t) => Boolean(t && Date.now() - new Date(t).getTime() < 10 * 60 * 1000);
  const mine = shifts.filter((s) => s.xuid === xuid).map((s) => ({ day: n(s.day), start: n(s.start_min), end: n(s.end_min), wait: ((n(s.day) - today + 7) % 7) * 1440 + n(s.start_min) - nowMin }))
    .map((s) => ({ ...s, wait: s.wait < -(s.end - s.start) ? s.wait + 7 * 1440 : s.wait })).sort((a, b) => a.wait - b.wait);
  return {
    announcements: anns.map((a) => ({ id: n(a.id), title: a.title, body: String(a.body || "").slice(0, 240), pinned: a.pinned, needAck: a.need_ack, acked: Boolean(a.acked_at),
      read: Boolean(a.read_at), author: a.author_name, at: a.created_at, acks: a.acks, team: teamSize })),
    today: shifts.filter((s) => n(s.day) === today).map((s) => ({ name: s.name, xuid: s.xuid, start: n(s.start_min), end: n(s.end_min),
      now: nowMin >= n(s.start_min) && nowMin < n(s.end_min), online: online(s.last_seen) })),
    myNext: mine.length ? { day: mine[0].day, start: mine[0].start, end: mine[0].end, today: mine[0].day === today } : null,
    shifts: shifts.length,
  };
}

// "While you were away": what happened at a company since this person last opened its HQ (Founder and Co-Founders; up to 7 days back).
// The visit time only moves on once it's 30 minutes old, so a refresh doesn't wipe the summary.
async function awayOf(sql, id, xuid) {
  const [v] = await sql`SELECT seen_at FROM biz_hq_visits WHERE company_id = ${id} AND xuid = ${xuid}`.catch(() => []);
  await sql`INSERT INTO biz_hq_visits (company_id, xuid) VALUES (${id}, ${xuid}) ON CONFLICT (company_id, xuid)
            DO UPDATE SET seen_at = now() WHERE biz_hq_visits.seen_at < now() - interval '30 minutes'`.catch(() => {});
  if (!v) return null;
  const since = new Date(Math.max(new Date(v.seen_at).getTime(), Date.now() - 7 * 864e5)).toISOString();
  if (Date.now() - new Date(since).getTime() < 30 * 60 * 1000) return null;
  const [r] = await sql`SELECT
      (SELECT count(*) FROM biz_sales WHERE company_id = ${id} AND status IN ('paid', 'delivered') AND created_at > ${since}::timestamptz)::int AS orders,
      (SELECT COALESCE(sum(net_cents), 0) FROM biz_sales WHERE company_id = ${id} AND status IN ('paid', 'delivered') AND created_at > ${since}::timestamptz)::bigint AS order_cents,
      (SELECT count(*) FROM company_invoices WHERE from_id = ${id} AND status = 'paid' AND settled_at > ${since}::timestamptz)::int AS paid,
      (SELECT COALESCE(sum(amount_cents - fee_cents), 0) FROM company_invoices WHERE from_id = ${id} AND status = 'paid' AND settled_at > ${since}::timestamptz)::bigint AS paid_cents,
      (SELECT COALESCE(sum(count), 0) FROM biz_goods_log WHERE company_id = ${id} AND kind = 'made' AND created_at > ${since}::timestamptz)::bigint AS made,
      (SELECT count(*) FROM biz_wholesale_sales WHERE seller_id = ${id} AND created_at > ${since}::timestamptz)::int AS sold,
      (SELECT COALESCE(sum(total_cents), 0) FROM biz_wholesale_sales WHERE seller_id = ${id} AND created_at > ${since}::timestamptz)::bigint AS sold_cents,
      (SELECT count(*) FROM company_applications WHERE company_id = ${id} AND created_at > ${since}::timestamptz)::int AS apps,
      (SELECT count(*) FROM company_reviews WHERE company_id = ${id} AND created_at > ${since}::timestamptz)::int AS reviews,
      (SELECT count(*) FROM biz_follows WHERE kind = 'company' AND target = ${String(id)} AND created_at > ${since}::timestamptz)::int AS follows`.catch(() => [null]);
  if (!r) return null;
  const usd = (c) => `$${Math.round(n(c) / 100).toLocaleString("en-US")}`;
  const lines = [];
  if (r.orders) lines.push({ icon: "🛍️", text: `${r.orders} store ${r.orders === 1 ? "order" : "orders"} (${usd(r.order_cents)} to you)`, tab: "store" });
  if (r.paid) lines.push({ icon: "💸", text: `${r.paid} ${r.paid === 1 ? "invoice" : "invoices"} paid to you (${usd(r.paid_cents)})`, tab: "money" });
  if (n(r.made)) lines.push({ icon: "🏭", text: `Your factories made ${n(r.made).toLocaleString("en-US")} items`, tab: "goods" });
  if (r.sold) lines.push({ icon: "📦", text: `${r.sold} wholesale ${r.sold === 1 ? "sale" : "sales"} (${usd(r.sold_cents)})`, tab: "goods" });
  if (r.apps) lines.push({ icon: "📝", text: `${r.apps} new job ${r.apps === 1 ? "application" : "applications"}`, tab: "team" });
  if (r.reviews) lines.push({ icon: "⭐", text: `${r.reviews} new ${r.reviews === 1 ? "review" : "reviews"}`, tab: "insights" });
  if (r.follows) lines.push({ icon: "➕", text: `${r.follows} new ${r.follows === 1 ? "follower" : "followers"}`, tab: "posts" });
  return { since, lines };
}

export async function hq(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const id = Math.floor(Number(params.id) || 0);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't here.");
  const role = await roleOf(sql, c, who.xuid);
  if (!["founder", "cofounder", "employee"].includes(role)) throw new HttpError(403, "Only the company's team can open its HQ.");
  const lead = role !== "employee";
  const [needs, [k], team, log, [setup], anns, shifts] = await Promise.all([
    needsFor(sql, [id], who.xuid, lead ? [id] : []),
    sql`SELECT
          (SELECT COALESCE(sum(amount_cents), 0) FROM company_invoices WHERE from_id = ${id} AND status = 'paid' AND settled_at > now() - interval '30 days')::bigint AS rev30,
          (SELECT COALESCE(sum(amount_cents), 0) FROM company_invoices WHERE from_id = ${id} AND status = 'paid' AND settled_at <= now() - interval '30 days' AND settled_at > now() - interval '60 days')::bigint AS rev_prev,
          (SELECT COALESCE(sum(amount_cents), 0) FROM company_invoices WHERE from_id = ${id} AND status = 'pending')::bigint AS owed,
          (SELECT count(*) FROM company_invoices WHERE from_id = ${id} AND status = 'pending')::int AS owed_n,
          (SELECT count(*) FROM company_jobs WHERE company_id = ${id} AND open)::int AS jobs,
          (SELECT count(*) FROM biz_follows WHERE kind = 'company' AND target = ${String(id)})::int AS followers,
          (SELECT round(avg(stars)::numeric, 1) FROM company_reviews WHERE company_id = ${id}) AS stars,
          (SELECT count(*) FROM company_reviews WHERE company_id = ${id})::int AS reviews,
          (SELECT count(*) FROM biz_tasks WHERE company_id = ${id} AND status <> 'done')::int AS tasks_open,
          (SELECT count(*) FROM biz_licenses WHERE company_id = ${id} AND status = 'active')::int AS licenses`,
    sql`SELECT e.xuid, e.name, e.title, e.wage_cents, e.hired_at, p.head_at, p.gamerpic_at, p.last_seen FROM company_employees e LEFT JOIN players p ON p.xuid = e.xuid
         WHERE e.company_id = ${id} ORDER BY e.hired_at`,
    sql`SELECT actor, action, detail, created_at FROM company_log WHERE company_id = ${id} ORDER BY id DESC LIMIT 8`,
    sql`SELECT (SELECT count(*) FROM company_products WHERE company_id = ${id})::int AS products,
               (SELECT count(*) FROM company_jobs WHERE company_id = ${id})::int AS jobs_ever,
               (SELECT count(*) FROM biz_posts WHERE company_id = ${id} AND status = 'live')::int AS posts`,
    // team board: pinned announcements, then ones that still wait for you, then the newest
    sql`SELECT a.id, a.title, a.body, a.pinned, a.need_ack, a.author_name, a.created_at, r.read_at, r.acked_at,
               (SELECT count(*) FROM biz_announcement_reads x WHERE x.announcement_id = a.id AND x.acked_at IS NOT NULL)::int AS acks
          FROM biz_announcements a LEFT JOIN biz_announcement_reads r ON r.announcement_id = a.id AND r.xuid = ${who.xuid}
         WHERE a.company_id = ${id} ORDER BY a.pinned DESC, (a.need_ack AND r.acked_at IS NULL) DESC, a.id DESC LIMIT 3`.catch(() => []),
    sql`SELECT s.xuid, s.day, s.start_min, s.end_min, e.name, p.last_seen FROM company_shifts s JOIN company_employees e ON e.company_id = s.company_id AND e.xuid = s.xuid
          LEFT JOIN players p ON p.xuid = s.xuid WHERE s.company_id = ${id} ORDER BY s.day, s.start_min`.catch(() => []),
  ]);
  const payroll = team.reduce((s, e) => s + n(e.wage_cents), 0);
  const steps = [
    { done: Boolean(c.tagline), text: "Write a tagline", tab: "settings" },
    { done: String(c.description || "").length >= 40, text: "Describe what you do", tab: "settings" },
    { done: Boolean(c.logo || c.emoji), text: "Add a logo or icon", tab: "brand" },
    { done: setup.products > 0, text: "Add your first product", tab: "store" },
    { done: setup.jobs_ever > 0 || team.length > 0, text: "Post a job", tab: "team" },
    { done: team.length > 0, text: "Hire your first employee", tab: "team" },
    { done: setup.posts > 0, text: "Share your first post", tab: "posts" },
  ];
  return json({ ok: true, role, lead,
    numbers: lead ? { revenue30: n(k.rev30), revenuePrev: n(k.rev_prev), owed: n(k.owed), owedCount: k.owed_n, payroll, team: team.length, jobs: k.jobs, followers: k.followers,
      stars: k.stars == null ? null : Number(k.stars), reviews: k.reviews, tasksOpen: k.tasks_open, licenses: k.licenses, autoPayroll: Boolean(c.auto_payroll), lastPayroll: c.last_payroll_at }
      : { team: team.length, jobs: k.jobs, followers: k.followers, stars: k.stars == null ? null : Number(k.stars), reviews: k.reviews, tasksOpen: k.tasks_open },
    filings: lead && !c.institution ? `${GOV_APP}/#/companies/${id}` : null,
    needs: needs.get(id) || [],
    industry: lead ? await industryCard(sql, c, team.length) : null,
    setup: lead ? { done: steps.filter((s) => s.done).length, total: steps.length, steps } : null,
    team: team.map((e) => ({ xuid: e.xuid, name: e.name, title: e.title || "Employee", wage: lead ? n(e.wage_cents) : null, since: e.hired_at, head: headUrlFor(e),
      online: Boolean(e.last_seen && Date.now() - new Date(e.last_seen).getTime() < 10 * 60 * 1000) })),
    activity: lead ? log.map((l) => ({ actor: l.actor, action: l.action, detail: l.detail, at: l.created_at })) : [],
    trend: lead ? await weeklyTrend(sql, id) : null,
    board: boardOf(anns, shifts, who.xuid, team.length + 1),
    away: lead && who.xuid ? await awayOf(sql, id, who.xuid) : null,
  });
}

// GET /api/biz/manage/jobs/open: the open jobs at companies you lead (for "Invite to apply" on a profile)
export async function openJobs(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, jobs: [] });
  const rows = await sql`SELECT j.id, j.title, j.wage_cents, c.id AS cid, c.name FROM company_jobs j JOIN companies c ON c.id = j.company_id
     WHERE j.open AND c.status = 'active' AND c.frozen_at IS NULL AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.owner_xuid = ${who.xuid}
        OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${who.xuid} AND m.role = 'cofounder'))
     ORDER BY c.name, j.created_at DESC LIMIT 50`;
  return json({ ok: true, jobs: rows.map((r) => ({ id: Number(r.id), title: r.title, wage: n(r.wage_cents), company: { id: Number(r.cid), name: r.name } })) });
}

// POST /api/biz/jobs/:id/invite { xuid }: ask someone to apply for one of your open jobs (once per job and person; 20 a day)
export async function inviteToApply(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) throw new HttpError(400, "Link your Minecraft account first.");
  const b = await readJson(request);
  const x = String(b.xuid || "").trim().slice(0, 40);
  const jobId = Math.floor(Number(params.id) || 0);
  const [j] = await sql`SELECT j.id, j.title, c.id AS cid, c.name, c.owner_xuid FROM company_jobs j JOIN companies c ON c.id = j.company_id
     WHERE j.id = ${jobId} AND j.open AND c.status = 'active' AND c.frozen_at IS NULL AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'`;
  if (!j) throw new HttpError(404, "That job isn't open any more.");
  const lead = j.owner_xuid === who.xuid || (await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${j.cid} AND xuid = ${who.xuid} AND role = 'cofounder'`).length > 0;
  if (!lead) throw new HttpError(403, "Only the company's Founder or a Co-Founder can invite people to apply.");
  if (x === who.xuid) throw new HttpError(400, "That's you.");
  const [[target], [already], [day]] = await Promise.all([
    sql`SELECT p.gamertag, u.id AS uid FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${x} LIMIT 1`,
    sql`SELECT EXISTS (SELECT 1 FROM company_employees WHERE company_id = ${j.cid} AND xuid = ${x}) AS hired,
               EXISTS (SELECT 1 FROM company_applications WHERE job_id = ${jobId} AND xuid = ${x} AND status = 'pending') AS applied`,
    sql`SELECT count(*)::int AS n FROM biz_job_invites WHERE invited_by = ${who.xuid} AND created_at > now() - interval '1 day'`,
  ]);
  if (!target) throw new HttpError(404, "We couldn't find that person.");
  if (already.hired) throw new HttpError(400, `${target.gamertag} already works at ${j.name}.`);
  if (already.applied) throw new HttpError(400, `${target.gamertag} already applied for this job.`);
  if (day.n >= 20) throw new HttpError(429, "That's 20 invites today. Try again tomorrow.");
  const added = await sql`INSERT INTO biz_job_invites (job_id, xuid, invited_by) VALUES (${jobId}, ${x}, ${who.xuid}) ON CONFLICT DO NOTHING RETURNING 1`;
  if (!added.length) throw new HttpError(409, `You already invited ${target.gamertag} to this job.`);
  if (target.uid) {
    try { await notify(env, [Number(target.uid)], "business", { title: `${j.name} wants you to apply`, body: `${who.name} invited you to apply for ${j.title}.`, url: `/#/jobs/${jobId}`, tag: `jobinvite:${jobId}` }); }
    catch (e) { console.error("job invite notify failed", e?.message || e); }
  }
  return json({ ok: true, message: `Invited ${target.gamertag} to apply for ${j.title}.` });
}

// ---------- automations ----------
async function leadOf(request, env, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const id = Math.floor(Number(params.id) || 0);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't here.");
  const role = await roleOf(sql, c, who.xuid);
  if (!["founder", "cofounder"].includes(role)) throw new HttpError(403, "Only the company's Founder or a Co-Founder can change automations.");
  return { sql, who, c, role };
}
const autoShape = (a, c, role) => ({ invoiceReminders: Boolean(a?.invoice_reminders), remindDays: n(a?.remind_days) || 3,
  autoPayroll: Boolean(c.auto_payroll), canPayroll: role === "founder" });

// GET /api/biz/manage/:id/automations
export async function automations(request, env, ctx, url, params) {
  const { sql, c, role } = await leadOf(request, env, params);
  const [a] = await sql`SELECT * FROM biz_automations WHERE company_id = ${Number(c.id)}`;
  const [r] = await sql`SELECT count(*) FILTER (WHERE auto_pay AND status = 'active')::int AS bills FROM biz_recurring WHERE to_id = ${Number(c.id)}`.catch(() => [{ bills: 0 }]);
  const [low] = await sql`SELECT count(*) FILTER (WHERE m.stock IS NOT NULL)::int AS tracked, count(*) FILTER (WHERE m.stock IS NOT NULL AND m.stock <= m.low_at)::int AS low
     FROM biz_product_meta m JOIN company_products p ON p.id = m.product_id WHERE p.company_id = ${Number(c.id)}`.catch(() => [{ tracked: 0, low: 0 }]);
  return json({ ok: true, ...autoShape(a, c, role), autoBills: n(r?.bills), stockTracked: n(low?.tracked), stockLow: n(low?.low) });
}

// POST /api/biz/manage/:id/automations { invoiceReminders, remindDays (1-14) }
export async function saveAutomations(request, env, ctx, url, params) {
  const { sql, who, c, role } = await leadOf(request, env, params);
  const b = await readJson(request);
  const days = Math.min(14, Math.max(1, Math.floor(Number(b.remindDays) || 3)));
  const [a] = await sql`INSERT INTO biz_automations (company_id, invoice_reminders, remind_days, updated_by)
     VALUES (${Number(c.id)}, ${Boolean(b.invoiceReminders)}::boolean, ${days}::int, ${who.name}::text)
     ON CONFLICT (company_id) DO UPDATE SET invoice_reminders = EXCLUDED.invoice_reminders, remind_days = EXCLUDED.remind_days, updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING *`;
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${Number(c.id)}, ${who.name}, 'automations',
     ${a.invoice_reminders ? `invoice reminders every ${a.remind_days} days` : "invoice reminders off"})`.catch(() => {});
  return json({ ok: true, ...autoShape(a, c, role), message: "Automations saved." });
}

async function leaderUsers(sql, ids) {
  if (!ids.length) return new Map();
  const rows = await sql`SELECT c.id AS cid, u.id AS uid FROM companies c JOIN players p ON p.xuid = c.owner_xuid JOIN users u ON u.mc_uuid = p.uuid WHERE c.id = ANY(${ids}::bigint[])
     UNION SELECT m.company_id AS cid, u.id AS uid FROM company_members m JOIN players p ON p.xuid = m.xuid JOIN users u ON u.mc_uuid = p.uuid WHERE m.company_id = ANY(${ids}::bigint[]) AND m.role = 'cofounder'`;
  const map = new Map();
  for (const r of rows) { const k = n(r.cid); if (!map.has(k)) map.set(k, []); map.get(k).push(n(r.uid)); }
  return map;
}
const money = (cents) => `$${(n(cents) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

// Unpaid invoices from companies with reminders on: the paying company's leaders get a nudge every N days, at most 3 times.
// Each invoice is claimed in one statement first, so a reminder is never sent twice.
async function invoiceReminders(env, sql) {
  const due = await sql`UPDATE company_invoices i SET reminders = i.reminders + 1, reminded_at = now()
      FROM biz_automations a, companies f, companies t
     WHERE a.company_id = i.from_id AND a.invoice_reminders AND f.id = i.from_id AND t.id = i.to_id AND f.status = 'active' AND t.status = 'active'
       AND i.status = 'pending' AND i.reminders < 3 AND i.created_at < now() - make_interval(days => a.remind_days)
       AND (i.reminded_at IS NULL OR i.reminded_at < now() - make_interval(days => a.remind_days))
       AND i.id IN (SELECT id FROM company_invoices WHERE status = 'pending' AND reminders < 3 ORDER BY id LIMIT 200)
    RETURNING i.id, i.to_id, i.amount_cents, i.note, i.reminders, f.name AS seller`;
  if (!due.length) return 0;
  const leads = await leaderUsers(sql, [...new Set(due.map((r) => n(r.to_id)))]);
  for (const r of due) {
    const ids = leads.get(n(r.to_id)) || [];
    if (!ids.length) continue;
    try {
      await notify(env, ids, "business", { title: `Reminder: ${r.seller}'s invoice is unpaid`, body: `${money(r.amount_cents)}${r.note ? ` for ${String(r.note).slice(0, 60)}` : ""}. Pay it in Money.`,
        url: `/#/m/${n(r.to_id)}/money`, tag: `invoice-remind:${n(r.id)}` });
    } catch (e) { console.error("invoice reminder failed", e?.message || e); }
  }
  return due.length;
}

export async function cron(env) {
  const sql = getDb(env);
  for (const [name, fn] of [["invoice reminders", invoiceReminders]]) {
    try { await fn(env, sql); } catch (e) { console.error(`business automations (${name}) failed`, e?.message || e); }
  }
}

// GET /api/biz/manage/:id/access
export async function access(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const id = Math.floor(Number(params.id) || 0);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't here.");
  const p = await permsOf(sql, c, who.xuid);
  if (!["founder", "cofounder", "employee"].includes(p.role)) throw new HttpError(403, "Only the company's team can open its HQ.");
  return json({ ok: true, role: p.role, jobRole: p.jobRoleName, perms: [...p.perms], mall: c.industry === "mall" });
}

export const routes = [
  ["GET", "/api/biz/manage/jobs/open", openJobs],
  ["POST", "/api/biz/jobs/:id/invite", inviteToApply],
  ["GET", "/api/biz/manage/:id/access", access],
  ["GET", "/api/biz/manage/:id/automations", automations],
  ["POST", "/api/biz/manage/:id/automations", saveAutomations],
  ["GET", "/api/biz/manage", list],
  ["GET", "/api/biz/manage/:id", hq],
];
