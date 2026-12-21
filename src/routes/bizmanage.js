// Galaxy Business company HQ: everything a company's team needs to run it, on one screen.
//   GET /api/biz/manage        every company you run or work at, with how many things need you in each
//   GET /api/biz/manage/:id/access   what your role lets you do here, and if its industry is Mall (which tabs to show)
//   GET /api/biz/manage/:id    one company: key numbers, a to-do list built from real data, a setup checklist,
//                              the team (with payroll) and recent activity. Founders and Co-Founders see money; employees see their own work.
// Read-only: every button in the HQ opens the tool that already does the job (team, money, store, licenses, tasks).
import { getDb } from "../lib/db.js";
import { json, HttpError } from "../lib/http.js";
import { me, roleOf } from "./stocks.js";
import { headUrlFor } from "./heads.js";
import { permsOf } from "./bizteam.js";
import { hasLicense } from "./industry.js";
import { LICENSES, INDUSTRY_TOOLS } from "../../public/js/industry-math.js";

const n = (v) => Number(v || 0);

// the things that need someone, per company (leads see everything, employees only their own tasks)
async function needsFor(sql, ids, xuid, leadIds) {
  if (!ids.length) return new Map();
  const [apps, pay, orders, bills, lic, tasks, mall, rent] = await Promise.all([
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
  for (const r of rent) {
    if (n(r.owed) > 0) add(r.id, { kind: "rent", text: `Mall rent to pay ($${(n(r.owed) / 100).toLocaleString("en-US")})`, tab: "locations", urgent: true });
    if (r.offers) add(r.id, { kind: "rent", text: `${r.offers} mall ${r.offers === 1 ? "store is" : "stores are"} offered to you`, tab: "locations", urgent: false });
  }
  for (const r of lic) {
    const name = `${String(r.kind).replace(/_/g, " ")} license`;
    add(r.id, r.status === "expired" ? { kind: "license", text: `Your ${name} expired: renew it`, tab: "licenses", urgent: true }
      : { kind: "license", text: `Your ${name} expires ${new Date(r.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, tab: "licenses", urgent: false });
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
    ) r JOIN companies c ON c.id = r.cid WHERE c.status = 'active'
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
  const needs = await needsFor(sql, ids, who.xuid, leadIds);
  return json({ ok: true, linked: true, companies: rows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", logo: r.logo || "", industry: r.industry || "", role: r.role,
    needs: needs.get(Number(r.id)) || [] })) });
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
               (SELECT count(*) FROM biz_tasks WHERE company_id = ${id} AND status <> 'done')::int AS tasks, (SELECT count(*) FROM biz_mall_units WHERE mall_id = ${id})::int AS stores,
               (SELECT count(*) FROM biz_mall_requests r JOIN biz_mall_leases l ON l.id = r.lease_id WHERE l.mall_id = ${id} AND l.status = 'active' AND r.status = 'open')::int AS requests`,
  ]);
  return { industry: c.industry, open: Boolean(open), license: T.license ? { kind: T.license, name: LICENSES[T.license].name, fee: LICENSES[T.license].fee, status: lic?.status || "none", until: lic?.expires_at || null, renewing: Boolean(lic?.renew_at) } : null, counts: { ...k, team } };
}

// GET /api/biz/manage/:id
export async function hq(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const id = Math.floor(Number(params.id) || 0);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't here.");
  const role = await roleOf(sql, c, who.xuid);
  if (!["founder", "cofounder", "employee"].includes(role)) throw new HttpError(403, "Only the company's team can open its HQ.");
  const lead = role !== "employee";
  const [needs, [k], team, log, [setup]] = await Promise.all([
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
    needs: needs.get(id) || [],
    industry: lead ? await industryCard(sql, c, team.length) : null,
    setup: lead ? { done: steps.filter((s) => s.done).length, total: steps.length, steps } : null,
    team: team.map((e) => ({ xuid: e.xuid, name: e.name, title: e.title || "Employee", wage: lead ? n(e.wage_cents) : null, since: e.hired_at, head: headUrlFor(e),
      online: Boolean(e.last_seen && Date.now() - new Date(e.last_seen).getTime() < 10 * 60 * 1000) })),
    activity: lead ? log.map((l) => ({ actor: l.actor, action: l.action, detail: l.detail, at: l.created_at })) : [],
  });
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
  ["GET", "/api/biz/manage/:id/access", access],
  ["GET", "/api/biz/manage", list],
  ["GET", "/api/biz/manage/:id", hq],
];
