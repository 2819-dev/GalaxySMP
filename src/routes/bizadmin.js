// Galaxy Business staff tools: an overview, freezing a company (money and trading stop until it is unfrozen),
// and one activity log across every company. Staff only (Control Panel permission "manage_economy").
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { isOwner } from "../lib/names.js";
import { keepMall } from "./companies.js";
import { INDUSTRIES } from "../../public/js/stock-math.js";

async function staff(request, env) {
  const user = await requireUser(request, env);
  user.owner = isOwner(env, user.username, user.platform === "bedrock");
  if (!can(user, "manage_economy") && !can(user, "admin_panel")) throw new HttpError(403, "Your rank doesn't have permission to do that.");
  return user;
}

// Used by money and trading code: a frozen company can't move money or shares.
export async function assertNotFrozen(sql, companyId) {
  const [c] = await sql`SELECT frozen_at, frozen_reason FROM companies WHERE id = ${Number(companyId)}`;
  if (c?.frozen_at) throw new HttpError(423, `This company is frozen by staff${c.frozen_reason ? `: ${c.frozen_reason}` : ""}. Contact staff to find out more.`);
}

// GET /api/biz/admin/overview
export async function overview(request, env) {
  await staff(request, env);
  const sql = getDb(env);
  const [t] = await sql`SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'active' AND visibility = 'private')::int AS private,
                               count(*) FILTER (WHERE frozen_at IS NOT NULL)::int AS frozen FROM companies WHERE institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  const [v] = await sql`SELECT COALESCE(sum(cents), 0)::bigint AS vol FROM stock_trades WHERE side IN ('buy','sell') AND created_at > now() - interval '24 hours'`;
  const frozen = await sql`SELECT id, name, ticker, frozen_at, frozen_reason FROM companies WHERE frozen_at IS NOT NULL ORDER BY frozen_at DESC LIMIT 50`;
  const recent = await sql`SELECT id, name, ticker, owner_name, created_at, status FROM companies WHERE institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency' ORDER BY id DESC LIMIT 12`;
  return json({ ok: true, totals: { active: t.active, private: t.private, frozen: t.frozen, volume24: Number(v.vol) },
    frozen: frozen.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, at: c.frozen_at, reason: c.frozen_reason })),
    recent: recent.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, owner: c.owner_name, at: c.created_at, status: c.status })) });
}

// POST /api/biz/admin/freeze { ticker, reason } | { ticker, unfreeze: true }
export async function freeze(request, env) {
  const user = await staff(request, env);
  const body = await readJson(request);
  const sql = getDb(env);
  const ticker = String(body.ticker || "").trim().toUpperCase();
  const [c] = await sql`SELECT id, name, ticker, frozen_at FROM companies WHERE ticker = ${ticker} AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "No company has that ticker.");
  if (body.unfreeze) {
    await sql`UPDATE companies SET frozen_at = NULL, frozen_reason = '' WHERE id = ${c.id}`;
    await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${c.id}::bigint, 'Staff', 'unfreeze', 'Staff unfroze the company')`;
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'biz.unfreeze', ${JSON.stringify({ ticker })}::jsonb)`;
    return json({ ok: true, message: `${c.name} is unfrozen.` });
  }
  const reason = String(body.reason || "").trim().slice(0, 200);
  if (!reason) throw new HttpError(400, "Write a short reason. The owners of the company will see it.");
  await sql`UPDATE companies SET frozen_at = now(), frozen_reason = ${reason} WHERE id = ${c.id}`;
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${c.id}::bigint, 'Staff', 'freeze', ${reason}::text)`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'biz.freeze', ${JSON.stringify({ ticker, reason })}::jsonb)`;
  return json({ ok: true, message: `${c.name} is frozen.` });
}

// GET /api/biz/admin/log?ticker=
export async function log(request, env, ctx, url) {
  await staff(request, env);
  const sql = getDb(env);
  const ticker = String(url.searchParams.get("ticker") || "").trim().toUpperCase();
  const rows = ticker
    ? await sql`SELECT l.actor, l.action, l.detail, l.created_at, c.name, c.ticker FROM company_log l JOIN companies c ON c.id = l.company_id WHERE c.ticker = ${ticker} AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' ORDER BY l.id DESC LIMIT 150`
    : await sql`SELECT l.actor, l.action, l.detail, l.created_at, c.name, c.ticker FROM company_log l JOIN companies c ON c.id = l.company_id WHERE c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' ORDER BY l.id DESC LIMIT 150`;
  return json({ ok: true, items: rows.map((r) => ({ actor: r.actor, action: r.action, detail: r.detail, at: r.created_at, company: r.name, ticker: r.ticker })) });
}

const companyOut = (c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, kind: c.kind, visibility: c.visibility || "public", industry: c.industry || "other",
  description: c.description || "", owner: c.owner_name, frozen: Boolean(c.frozen_at) });

// GET /api/biz/admin/company?ticker=   One company's settings, private or not.
export async function companyGet(request, env, ctx, url) {
  await staff(request, env);
  const sql = getDb(env);
  const ticker = String(url.searchParams.get("ticker") || "").trim().toUpperCase();
  const [c] = await sql`SELECT * FROM companies WHERE ticker = ${ticker} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "No active company has that ticker.");
  return json({ ok: true, company: companyOut(c), industries: INDUSTRIES });
}

// POST /api/biz/admin/company { ticker, name?, kind?, visibility?, industry?, description? }
// Staff change any company's settings, with no filing fees. The owners see "Staff" in their management log.
export async function companySet(request, env) {
  const user = await staff(request, env);
  const body = await readJson(request);
  const sql = getDb(env);
  const ticker = String(body.ticker || "").trim().toUpperCase();
  const [c] = await sql`SELECT * FROM companies WHERE ticker = ${ticker} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "No active company has that ticker.");
  const next = { name: c.name, kind: c.kind, visibility: c.visibility || "public", industry: c.industry || "other", description: c.description || "" };
  if (body.name != null) {
    const name = String(body.name).replace(/\s+/g, " ").trim().slice(0, 28);
    if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
    if (name.toLowerCase() !== String(c.name).toLowerCase()) {
      const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE lower(name) = lower(${name}) AND id <> ${Number(c.id)} LIMIT 1`;
      if (dupe) throw new HttpError(409, "A company already uses that name.");
    }
    next.name = name;
  }
  if (body.kind != null) next.kind = body.kind === "shop" ? "shop" : "company";
  if (body.visibility != null) next.visibility = body.visibility === "private" ? "private" : "public";
  if (body.industry != null) {
    if (!INDUSTRIES.some(([k]) => k === body.industry)) throw new HttpError(400, "Choose an industry from the list.");
    await keepMall(sql, c, body.industry);
    next.industry = body.industry;
  }
  if (body.description != null) next.description = String(body.description).trim().slice(0, 200);
  const changed = Object.keys(next).filter((k) => next[k] !== ((k === "visibility" ? c.visibility || "public" : k === "industry" ? c.industry || "other" : c[k]) ?? ""));
  if (!changed.length) return json({ ok: true, message: "Nothing changed.", company: companyOut(c) });
  const [row] = await sql`UPDATE companies SET name = ${next.name}::text, kind = ${next.kind}::text, visibility = ${next.visibility}::text,
      industry = ${next.industry}::text, description = ${next.description}::text WHERE id = ${Number(c.id)} RETURNING *`;
  const what = changed.map((k) => (k === "description" ? "description" : `${k}: ${next[k]}`)).join(", ");
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${c.id}::bigint, 'Staff', 'settings', ${what}::text)`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'biz.settings', ${JSON.stringify({ ticker, ...Object.fromEntries(changed.map((k) => [k, next[k]])) })}::jsonb)`;
  return json({ ok: true, message: `Saved ${next.name}: ${what}.`, company: companyOut(row) });
}

export const routes = [
  ["GET", "/api/biz/admin/company", companyGet],
  ["POST", "/api/biz/admin/company", companySet],
  ["GET", "/api/biz/admin/overview", overview],
  ["POST", "/api/biz/admin/freeze", freeze],
  ["GET", "/api/biz/admin/log", log],
];
