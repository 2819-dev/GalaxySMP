// Galaxy Business insights: business notifications (bell), the daily briefing, price alerts and the watchlist,
// the weekly digest, portfolio insights and company analytics (visit tracking).
// No money moves here. Everything is read-only apart from alerts, preferences and (de-duplicated) visit counts.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser, getUser } from "../lib/auth.js";
import { limit as rateLimit, clientIp } from "../lib/ratelimit.js";
import { notify } from "./notify.js";
import { me, linked, canSee, roleOf, memberOnly, bizTier, dollars } from "./stocks.js";
import { spot, quoteSell, BIZ_TIERS, INDUSTRIES } from "../../public/js/stock-math.js";

const MAX_ALERTS = 20;
const MAX_WATCH = 50;
const OVERDUE_DAYS = 7;
const industryName = (k) => (INDUSTRIES.find(([key]) => key === k) || [k, "Other"])[1];
const num = (v) => Number(v || 0);
const pct = (v) => `${v >= 0 ? "+" : "-"}${Math.abs(v * 100).toFixed(1)}%`;
const downsample = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round((i * (a.length - 1)) / (n - 1))]));

// ---------- small helpers ----------
async function hasTable(sql, name) {
  const [r] = await sql`SELECT to_regclass(${name}::text) IS NOT NULL AS ok`;
  return Boolean(r?.ok);
}
async function columnsOf(sql, table) {
  const rows = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${table}::text`;
  return new Set(rows.map((r) => r.column_name));
}
// Never let a notification problem break the job that triggered it. Respects the "business" switch in Notification Preferences.
async function tell(env, sql, userId, message) {
  try {
    const [p] = await sql`SELECT prefs ->> 'business' AS b FROM notification_prefs WHERE user_id = ${userId}`;
    if (p?.b === "false") return 0;
    return await notify(env, [userId], "business", message);
  } catch (e) { console.error("business notification failed", e); return 0; }
}

// Companies this member runs (Founder, or Co-Founder who still owns shares): the same rule as the manage/business pages.
async function managedCompanies(sql, xuid) {
  if (!xuid) return [];
  const rows = await sql`
    SELECT c.id, c.name, c.ticker, c.owner_xuid, c.last_payroll_at, (c.owner_xuid = ${xuid}::text) AS founder FROM companies c
     WHERE c.status = 'active' AND (c.owner_xuid = ${xuid}::text
        OR (EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}::text AND m.role = 'cofounder')
            AND EXISTS (SELECT 1 FROM stock_holdings h WHERE h.company_id = c.id AND h.xuid = ${xuid}::text AND h.shares > 0)))`;
  return rows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, founder: Boolean(r.founder), lastPayrollAt: r.last_payroll_at }));
}

// What the member's shares did over `days` days (price now against the last trade before then, or the founding price).
async function portfolioMove(sql, xuid, days) {
  if (!xuid) return { value: 0, base: 0, delta: 0, change: 0, positions: [] };
  const rows = await sql`
    SELECT h.company_id, h.shares, c.name, c.ticker, c.reserve_cents, c.pool_shares,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - ${days + " days"}::interval ORDER BY t.id DESC LIMIT 1) AS pbase,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0
      FROM stock_holdings h JOIN companies c ON c.id = h.company_id
     WHERE h.xuid = ${xuid}::text AND h.shares > 0 AND c.status = 'active'`;
  let value = 0, base = 0;
  const positions = rows.map((r) => {
    const price = spot(num(r.reserve_cents), num(r.pool_shares));
    const b = r.pbase != null ? num(r.pbase) : r.p0 != null ? num(r.p0) : price;
    value += num(r.shares) * price; base += num(r.shares) * b;
    return { id: Number(r.company_id), name: r.name, ticker: r.ticker, change: b > 0 ? (price - b) / b : 0 };
  });
  return { value: Math.round(value), base: Math.round(base), delta: Math.round(value - base), change: base > 0 ? (value - base) / base : 0, positions };
}

// Counts waiting items in tables other builders add in parallel (quotes, orders, loans, time off, disputes).
// We don't know their exact columns, so a table is only used when it has `status` and `to_id` (or `company_id`).
const PENDING_TABLES = [
  { table: "quotes", statuses: ["pending", "sent", "open"], kind: "quote", one: "quote waiting for your answer", many: "quotes waiting for your answer", href: "#/network", cta: "Open Network", severity: "warn" },
  { table: "orders", statuses: ["pending", "placed", "open"], kind: "order", one: "order waiting for you", many: "orders waiting for you", href: "#/network", cta: "Open Network", severity: "warn" },
  { table: "loans", statuses: ["pending", "offered", "open"], kind: "loan", one: "loan waiting for your answer", many: "loans waiting for your answer", href: "#/network", cta: "Open Network", severity: "warn" },
  { table: "company_time_off", statuses: ["pending"], kind: "time_off", one: "time-off request to review", many: "time-off requests to review", href: "", cta: "Review", severity: "info" },
  { table: "company_disputes", statuses: ["open", "pending"], kind: "dispute", one: "open dispute", many: "open disputes", href: "#/network", cta: "Open Network", severity: "urgent" },
  { table: "disputes", statuses: ["open", "pending"], kind: "dispute", one: "open dispute", many: "open disputes", href: "#/network", cta: "Open Network", severity: "urgent" },
];
async function waitingElsewhere(sql, managed) {
  const out = [];
  const ids = managed.map((m) => m.id);
  const byId = new Map(managed.map((m) => [m.id, m]));
  for (const t of PENDING_TABLES) {
    try {
      if (!(await hasTable(sql, t.table))) continue;
      const cols = await columnsOf(sql, t.table);
      const col = cols.has("to_id") ? "to_id" : cols.has("company_id") ? "company_id" : null;
      if (!cols.has("status") || !col) continue;
      const rows = await sql.query(`SELECT ${col} AS cid, count(*)::int AS n FROM ${t.table} WHERE ${col} = ANY($1::bigint[]) AND status = ANY($2::text[]) GROUP BY ${col}`, [ids, t.statuses]);
      for (const r of rows) {
        const co = byId.get(Number(r.cid));
        if (!co || !r.n) continue;
        out.push({ kind: t.kind, title: `${r.n} ${r.n === 1 ? t.one : t.many}`, detail: co.name, company: { id: co.id, name: co.name, ticker: co.ticker }, cta: { label: t.cta, href: t.href || `#/c/${co.id}` }, severity: t.severity, action: true });
      }
    } catch (e) { console.error("briefing source skipped", t.table, e.message); }
  }
  return out;
}

const SEVERITY_ORDER = { urgent: 0, warn: 1, info: 2, good: 3 };

// GET /api/biz/briefing
export async function briefing(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const items = [];
  const xuid = who.xuid;
  const managed = await managedCompanies(sql, xuid);
  const founded = managed.filter((m) => m.founder);
  const co = (m) => ({ id: m.id, name: m.name, ticker: m.ticker });

  if (founded.length) {
    const rows = await sql`SELECT c.id, count(*)::int AS n, sum(e.wage_cents)::bigint AS total FROM companies c JOIN company_employees e ON e.company_id = c.id AND e.wage_cents > 0
                            WHERE c.id = ANY(${founded.map((m) => m.id)}::bigint[]) AND (c.last_payroll_at IS NULL OR c.last_payroll_at < now() - interval '24 hours') GROUP BY c.id`;
    for (const r of rows) {
      const m = founded.find((x) => x.id === Number(r.id));
      items.push({ kind: "payday", title: `Payday is ready for ${m.name}`, detail: `${r.n} ${r.n === 1 ? "employee" : "employees"}, ${dollars(num(r.total))} in wages`, company: co(m), cta: { label: "Run payroll", href: `#/c/${m.id}` }, severity: "warn", action: true });
    }
  }
  if (managed.length) {
    const ids = managed.map((m) => m.id);
    const apps = await sql`SELECT company_id, count(*)::int AS n FROM company_applications WHERE company_id = ANY(${ids}::bigint[]) AND status = 'pending' GROUP BY company_id`;
    for (const r of apps) {
      const m = managed.find((x) => x.id === Number(r.company_id));
      items.push({ kind: "applications", title: `${r.n} new ${r.n === 1 ? "applicant" : "applicants"} for ${m.name}`, detail: "Review who wants to join your team.", company: co(m), cta: { label: "Review applicants", href: `#/c/${m.id}` }, severity: "info", action: true });
    }
    // invoices: to pay (addressed to a company the member founded), to collect (sent by a company they run)
    const toPay = founded.length ? await sql`SELECT i.to_id AS cid, count(*)::int AS n, sum(i.amount_cents)::bigint AS total, count(*) FILTER (WHERE i.created_at < now() - ${OVERDUE_DAYS + " days"}::interval)::int AS late
                                              FROM company_invoices i WHERE i.status = 'pending' AND i.to_id = ANY(${founded.map((m) => m.id)}::bigint[]) GROUP BY i.to_id` : [];
    for (const r of toPay) {
      const m = founded.find((x) => x.id === Number(r.cid));
      items.push({ kind: "invoice_pay", title: `${r.n} ${r.n === 1 ? "invoice" : "invoices"} to pay for ${m.name}`, detail: `${dollars(num(r.total))} owed${r.late ? `, ${r.late} overdue` : ""}`, company: co(m), cta: { label: "Open invoices", href: "#/network" }, severity: r.late ? "urgent" : "warn", action: true });
    }
    const toCollect = await sql`SELECT i.from_id AS cid, count(*)::int AS n, sum(i.amount_cents)::bigint AS total, count(*) FILTER (WHERE i.created_at < now() - ${OVERDUE_DAYS + " days"}::interval)::int AS late
                                  FROM company_invoices i WHERE i.status = 'pending' AND i.from_id = ANY(${ids}::bigint[]) GROUP BY i.from_id`;
    for (const r of toCollect) {
      const m = managed.find((x) => x.id === Number(r.cid));
      items.push({ kind: "invoice_collect", title: `${dollars(num(r.total))} still to collect for ${m.name}`, detail: `${r.n} unpaid ${r.n === 1 ? "invoice" : "invoices"}${r.late ? `, ${r.late} overdue` : ""}`, company: co(m), cta: { label: "Open invoices", href: "#/network" }, severity: r.late ? "warn" : "info", action: Boolean(r.late) });
    }
    items.push(...(await waitingElsewhere(sql, managed)));
  }
  if (xuid) {
    const [d] = await sql`SELECT coalesce(sum(cents), 0)::bigint AS total, count(*)::int AS n FROM game_rewards WHERE xuid = ${xuid}::text AND reason LIKE 'Stock market: dividend from %' AND created_at > now() - interval '24 hours'`;
    if (d.n) items.push({ kind: "dividends", title: `You received ${dollars(num(d.total))} in dividends`, detail: `From ${d.n} ${d.n === 1 ? "payout" : "payouts"} in the last day.`, company: null, cta: { label: "See portfolio", href: "#/portfolio" }, severity: "good", action: false });
    const move = await portfolioMove(sql, xuid, 1);
    if (move.positions.length && move.delta !== 0) {
      items.push({ kind: "portfolio", title: `Your portfolio is ${move.delta > 0 ? "up" : "down"} ${Math.abs(move.change * 100).toFixed(1)}% today`, detail: `${move.delta > 0 ? "+" : "-"}${dollars(Math.abs(move.delta))} across ${move.positions.length} ${move.positions.length === 1 ? "holding" : "holdings"}`, company: null, cta: { label: "See portfolio", href: "#/portfolio" }, severity: move.change <= -0.05 ? "warn" : move.delta > 0 ? "good" : "info", action: false });
    }
  }
  const hits = await sql`SELECT a.id, a.kind, a.value, a.triggered_price, c.id AS cid, c.name, c.ticker FROM biz_price_alerts a JOIN companies c ON c.id = a.company_id
                          WHERE a.user_id = ${who.user.id} AND a.triggered_at > now() - interval '24 hours' ORDER BY a.triggered_at DESC LIMIT 10`;
  for (const a of hits) {
    items.push({ kind: "alert", title: `${a.name} reached your price alert`, detail: `${dollars(num(a.triggered_price))} per share`, company: { id: Number(a.cid), name: a.name, ticker: a.ticker }, cta: { label: "Open company", href: `#/c/${a.cid}` }, severity: "info", action: false });
  }
  items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return json({ ok: true, name: who.name, linked: Boolean(xuid), items, allClear: !items.some((i) => i.action) });
}

// ---------- notifications (the bell): only kind 'business' ----------
// GET /api/biz/notifications
export async function notifications(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const rows = await sql`SELECT id, title, body, url, created_at, read_at FROM notifications WHERE user_id = ${user.id} AND kind = 'business' AND created_at > now() - interval '30 days' ORDER BY created_at DESC LIMIT 60`;
  return json({ ok: true, unread: rows.filter((r) => !r.read_at).length,
    items: rows.map((r) => ({ id: Number(r.id), title: r.title, body: r.body, url: r.url, at: r.created_at, read: Boolean(r.read_at) })) });
}
// POST /api/biz/notifications { action: "read", id? } | { action: "clear" }   (never touches the game site's notifications)
export async function notificationsAction(request, env) {
  const user = await requireUser(request, env);
  const b = await readJson(request);
  const sql = getDb(env);
  if (b.action === "clear") await sql`DELETE FROM notifications WHERE user_id = ${user.id} AND kind = 'business'`;
  else if (b.id) await sql`UPDATE notifications SET read_at = now() WHERE user_id = ${user.id} AND kind = 'business' AND id = ${Math.floor(Number(b.id) || 0)}::bigint AND read_at IS NULL`;
  else await sql`UPDATE notifications SET read_at = now() WHERE user_id = ${user.id} AND kind = 'business' AND read_at IS NULL`;
  return json({ ok: true });
}

// GET/POST /api/biz/prefs { digest }
export async function prefs(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  if (request.method === "POST") {
    const b = await readJson(request);
    await sql`INSERT INTO biz_prefs (user_id, digest) VALUES (${user.id}::bigint, ${b.digest !== false}::boolean) ON CONFLICT (user_id) DO UPDATE SET digest = EXCLUDED.digest, updated_at = now()`;
  }
  const [p] = await sql`SELECT digest FROM biz_prefs WHERE user_id = ${user.id}`;
  return json({ ok: true, digest: p ? p.digest : true });
}

// ---------- price alerts and the watchlist ----------
const KIND_NAMES = { above: "rises above", below: "falls below", up_pct: "gains", down_pct: "drops" };
async function companyPrices(sql, ids) {
  if (!ids.length) return new Map();
  const rows = await sql`
    SELECT c.id, c.name, c.ticker, c.emoji, c.industry, c.visibility, c.owner_xuid, c.reserve_cents, c.pool_shares, c.status,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - interval '24 hours' ORDER BY t.id DESC LIMIT 1) AS p24,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0
      FROM companies c WHERE c.id = ANY(${ids}::bigint[])`;
  return new Map(rows.map((c) => {
    const price = spot(num(c.reserve_cents), num(c.pool_shares));
    const base = c.p24 != null ? num(c.p24) : c.p0 != null ? num(c.p0) : price;
    return [Number(c.id), { ...c, id: Number(c.id), price, change24: base > 0 ? (price - base) / base : 0 }];
  }));
}
const alertHit = (a, co) => {
  const v = num(a.value);
  return a.kind === "above" ? co.price >= v : a.kind === "below" ? co.price <= v : a.kind === "up_pct" ? co.change24 * 100 >= v : co.change24 * 100 <= -v;
};
const alertShape = (a) => ({ id: Number(a.id), kind: a.kind, value: num(a.value), triggered: Boolean(a.triggered_at), triggeredAt: a.triggered_at || null, triggeredPrice: a.triggered_price != null ? num(a.triggered_price) : null, createdAt: a.created_at });
const alertText = (a) => `${KIND_NAMES[a.kind]} ${a.kind === "above" || a.kind === "below" ? dollars(num(a.value)) : `${num(a.value)}% in 24 hours`}`;

// GET /api/biz/watchlist
export async function watchlist(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const watched = (await sql`SELECT company_id FROM stock_watch WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT ${MAX_WATCH}`).map((r) => Number(r.company_id));
  const alerts = await sql`SELECT * FROM biz_price_alerts WHERE user_id = ${user.id} ORDER BY id`;
  const ids = [...new Set([...watched, ...alerts.map((a) => Number(a.company_id))])];
  const prices = await companyPrices(sql, ids);
  const trades = ids.length ? await sql`SELECT company_id, price_after FROM stock_trades WHERE company_id = ANY(${ids}::bigint[]) AND created_at > now() - interval '7 days' AND side <> 'delist' ORDER BY id LIMIT 6000` : [];
  const lines = new Map();
  for (const t of trades) { const l = lines.get(Number(t.company_id)) || []; l.push(num(t.price_after)); lines.set(Number(t.company_id), l); }
  const items = [];
  for (const id of ids) {
    const c = prices.get(id);
    if (!c || c.status !== "active") continue;
    if (c.visibility === "private" && !(await canSee(sql, c, who.xuid))) continue;
    items.push({ id, name: c.name, ticker: c.ticker, emoji: c.emoji || "", industry: c.industry, price: c.price, change24: c.change24, watched: watched.includes(id),
      spark: downsample([...(lines.get(id) || []), c.price], 24), alerts: alerts.filter((a) => Number(a.company_id) === id).map(alertShape) });
  }
  return json({ ok: true, items, alerts: { count: alerts.length, max: MAX_ALERTS }, watchMax: MAX_WATCH });
}

// POST /api/biz/watchlist { companyId | ticker, on }
export async function watchlistToggle(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  await rateLimit(env, "POLL_LIMITER", `bizwatch:${user.id}`);
  const who = await me(request, env, sql);
  const b = await readJson(request);
  const [c] = b.ticker ? await sql`SELECT * FROM companies WHERE ticker = ${String(b.ticker).trim().toUpperCase()} AND status = 'active'`
    : await sql`SELECT * FROM companies WHERE id = ${Math.floor(Number(b.companyId) || 0)}::bigint AND status = 'active'`;
  if (!c || !(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  if (b.on === false) { await sql`DELETE FROM stock_watch WHERE user_id = ${user.id} AND company_id = ${Number(c.id)}`; return json({ ok: true }); }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_watch WHERE user_id = ${user.id}`;
  if (n >= MAX_WATCH) throw new HttpError(400, `Your watchlist is full (${MAX_WATCH}).`);
  await sql`INSERT INTO stock_watch (user_id, company_id) VALUES (${user.id}::bigint, ${Number(c.id)}::bigint) ON CONFLICT DO NOTHING`;
  return json({ ok: true, id: Number(c.id), name: c.name });
}

// POST /api/biz/alerts { companyId, kind, value }   value: cents per share for above/below, a percent for up_pct/down_pct
export async function alertAdd(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  await rateLimit(env, "POLL_LIMITER", `bizalert:${user.id}`);
  const who = await me(request, env, sql);
  const b = await readJson(request);
  const kind = String(b.kind);
  if (!KIND_NAMES[kind]) throw new HttpError(400, "Choose when to be alerted: above a price, below a price, or a move in 24 hours.");
  const [c] = await sql`SELECT * FROM companies WHERE id = ${Math.floor(Number(b.companyId) || 0)}::bigint AND status = 'active'`;
  if (!c || !(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  const price = spot(num(c.reserve_cents), num(c.pool_shares));
  let value;
  if (kind === "above" || kind === "below") {
    value = Math.round(Number(b.value));
    if (!(value >= 1 && value <= 10_000_000)) throw new HttpError(400, "Choose a price between $0.01 and $100,000.");
    if (kind === "above" && price >= value) throw new HttpError(400, `${c.ticker} is already at ${dollars(price)}. Choose a higher price.`);
    if (kind === "below" && price <= value) throw new HttpError(400, `${c.ticker} is already at ${dollars(price)}. Choose a lower price.`);
  } else {
    value = Math.round(Number(b.value) * 10) / 10;
    if (!(value >= 0.5 && value <= 1000)) throw new HttpError(400, "Choose a move between 0.5% and 1000%.");
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_price_alerts WHERE user_id = ${user.id}`;
  if (n >= MAX_ALERTS) throw new HttpError(400, `You can have ${MAX_ALERTS} alerts. Delete one first.`);
  const [dupe] = await sql`SELECT 1 AS x FROM biz_price_alerts WHERE user_id = ${user.id} AND company_id = ${Number(c.id)} AND kind = ${kind} AND value = ${value}::numeric`;
  if (dupe) throw new HttpError(409, "You already have that alert.");
  const [a] = await sql`INSERT INTO biz_price_alerts (user_id, company_id, kind, value, created_price) VALUES (${user.id}::bigint, ${Number(c.id)}::bigint, ${kind}::text, ${value}::numeric, ${price}::numeric) RETURNING *`;
  return json({ ok: true, alert: alertShape(a), message: `We'll tell you when ${c.ticker} ${alertText(a)}.` });
}

export async function alertDelete(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const done = await sql`DELETE FROM biz_price_alerts WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND user_id = ${user.id} RETURNING id`;
  if (!done.length) throw new HttpError(404, "That alert isn't there any more.");
  return json({ ok: true, message: "Alert deleted." });
}

// POST /api/biz/alerts/:id/rearm: a triggered alert can be switched on again, as long as the price isn't already past it
export async function alertRearm(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  await rateLimit(env, "POLL_LIMITER", `bizalert:${user.id}`);
  const [a] = await sql`SELECT * FROM biz_price_alerts WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND user_id = ${user.id}`;
  if (!a) throw new HttpError(404, "That alert isn't there any more.");
  const co = (await companyPrices(sql, [Number(a.company_id)])).get(Number(a.company_id));
  if (!co || co.status !== "active") throw new HttpError(404, "That company isn't on the market.");
  if (alertHit(a, co)) throw new HttpError(409, "The price is already past this alert. Change the target to turn it on again.");
  await sql`UPDATE biz_price_alerts SET triggered_at = NULL, triggered_price = NULL, created_price = ${co.price}::numeric WHERE id = ${Number(a.id)} AND triggered_at IS NOT NULL`;
  return json({ ok: true, message: "Alert is on again." });
}

// Runs every 5 minutes: each alert fires once (the claim is one statement guarded by "not triggered yet").
export async function checkAlerts(env) {
  const sql = getDb(env);
  const open = await sql`SELECT a.id, a.user_id, a.company_id, a.kind, a.value FROM biz_price_alerts a JOIN companies c ON c.id = a.company_id AND c.status = 'active'
                          JOIN users u ON u.id = a.user_id WHERE a.triggered_at IS NULL AND NOT u.banned ORDER BY a.id LIMIT 3000`;
  if (!open.length) return 0;
  const prices = await companyPrices(sql, [...new Set(open.map((a) => Number(a.company_id)))]);
  let fired = 0;
  for (const a of open) {
    const co = prices.get(Number(a.company_id));
    if (!co || !alertHit(a, co)) continue;
    if (co.visibility === "private") {   // someone who lost access to a private company must not learn its price
      const [x] = await sql`SELECT p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${Number(a.user_id)}`;
      if (!(await canSee(sql, co, x?.xuid || null))) continue;
    }
    const claim = await sql`UPDATE biz_price_alerts SET triggered_at = now(), triggered_price = ${co.price}::numeric WHERE id = ${Number(a.id)} AND triggered_at IS NULL RETURNING id`;
    if (!claim.length) continue;   // another run got it
    fired++;
    await tell(env, sql, Number(a.user_id), { title: `${co.ticker} price alert`, body: `${co.name} is now ${dollars(co.price)} per share (${alertText(a).replace(/^(gains|drops) /, "$1 ")}).`, url: `/#/c/${co.id}`, tag: `biz-alert:${a.id}` });
  }
  return fired;
}

// ---------- the weekly digest ----------
// "2026-W50": the ISO week of a date (UTC)
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 864e5 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

async function weekSummary(sql, xuid) {
  const move = await portfolioMove(sql, xuid, 7);
  const managed = await managedCompanies(sql, xuid);
  const founded = managed.filter((m) => m.founder).map((m) => m.id);
  const ids = managed.map((m) => m.id);
  const [d] = await sql`SELECT coalesce(sum(cents), 0)::bigint AS total FROM game_rewards WHERE xuid = ${xuid}::text AND reason LIKE 'Stock market: dividend from %' AND created_at > now() - interval '7 days'`;
  const [paid] = founded.length ? await sql`SELECT count(*)::int AS n, coalesce(sum(amount_cents), 0)::bigint AS total FROM company_invoices WHERE status = 'paid' AND settled_at > now() - interval '7 days' AND to_id = ANY(${founded}::bigint[])` : [{ n: 0, total: 0 }];
  const [got] = ids.length ? await sql`SELECT count(*)::int AS n, coalesce(sum(amount_cents - fee_cents), 0)::bigint AS total FROM company_invoices WHERE status = 'paid' AND settled_at > now() - interval '7 days' AND from_id = ANY(${ids}::bigint[])` : [{ n: 0, total: 0 }];
  const [ap] = ids.length ? await sql`SELECT count(*)::int AS n FROM company_applications WHERE created_at > now() - interval '7 days' AND company_id = ANY(${ids}::bigint[])` : [{ n: 0 }];
  // best company this week among the ones they hold or run
  const mine = [...new Set([...move.positions.map((p) => p.id), ...ids])];
  let top = null;
  if (mine.length) {
    const rows = await sql`SELECT c.id, c.name, c.ticker, c.reserve_cents, c.pool_shares,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - interval '7 days' ORDER BY t.id DESC LIMIT 1) AS pbase,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0
      FROM companies c WHERE c.status = 'active' AND c.id = ANY(${mine}::bigint[])`;
    for (const r of rows) {
      const price = spot(num(r.reserve_cents), num(r.pool_shares));
      const base = r.pbase != null ? num(r.pbase) : r.p0 != null ? num(r.p0) : price;
      const change = base > 0 ? (price - base) / base : 0;
      if (!top || change > top.change) top = { id: Number(r.id), name: r.name, ticker: r.ticker, change };
    }
  }
  return { portfolio: { value: move.value, delta: move.delta, change: move.change, positions: move.positions.length }, dividends: num(d.total),
    invoicesPaid: { n: paid.n, cents: num(paid.total) }, invoicesReceived: { n: got.n, cents: num(got.total) }, applicants: ap.n, top };
}
const hasNews = (s) => s.portfolio.positions > 0 || s.dividends > 0 || s.invoicesPaid.n > 0 || s.invoicesReceived.n > 0 || s.applicants > 0 || Boolean(s.top);
function digestBody(s) {
  const parts = [];
  if (s.portfolio.positions) parts.push(`Portfolio ${pct(s.portfolio.change)}`);
  if (s.dividends) parts.push(`${dollars(s.dividends)} in dividends`);
  if (s.invoicesReceived.n) parts.push(`${s.invoicesReceived.n} ${s.invoicesReceived.n === 1 ? "invoice" : "invoices"} paid to you`);
  if (s.invoicesPaid.n) parts.push(`${s.invoicesPaid.n} ${s.invoicesPaid.n === 1 ? "invoice" : "invoices"} you paid`);
  if (s.applicants) parts.push(`${s.applicants} new ${s.applicants === 1 ? "applicant" : "applicants"}`);
  if (s.top) parts.push(`Top: ${s.top.name} (${pct(s.top.change)})`);
  return parts.join(". ") + ".";
}

// Once per user per ISO week (the biz_digests row is the claim). Only Monday 14:00 UTC to Tuesday 14:00 UTC.
export async function runDigests(env, now = new Date()) {
  const dow = now.getUTCDay(), hour = now.getUTCHours();
  if (!((dow === 1 && hour >= 14) || (dow === 2 && hour < 14))) return 0;
  const sql = getDb(env);
  const week = isoWeek(now);
  const users = await sql`
    SELECT u.id, p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid
     WHERE NOT u.banned AND NOT EXISTS (SELECT 1 FROM biz_digests d WHERE d.user_id = u.id AND d.week = ${week}::text)
       AND (EXISTS (SELECT 1 FROM stock_holdings h WHERE h.xuid = p.xuid AND h.shares > 0)
         OR EXISTS (SELECT 1 FROM companies c WHERE c.owner_xuid = p.xuid AND c.status = 'active')
         OR EXISTS (SELECT 1 FROM company_members m WHERE m.xuid = p.xuid)
         OR EXISTS (SELECT 1 FROM company_employees e WHERE e.xuid = p.xuid))
     ORDER BY u.id LIMIT 100`;
  let sent = 0;
  for (const u of users) {
    const claim = await sql`INSERT INTO biz_digests (user_id, week) VALUES (${Number(u.id)}::bigint, ${week}::text) ON CONFLICT DO NOTHING RETURNING user_id`;
    if (!claim.length) continue;
    try {
      const [pref] = await sql`SELECT (SELECT digest FROM biz_prefs WHERE user_id = ${Number(u.id)}) AS digest, (SELECT prefs ->> 'business' FROM notification_prefs WHERE user_id = ${Number(u.id)}) AS biz`;
      const summary = await weekSummary(sql, u.xuid);
      await sql`UPDATE biz_digests SET summary = ${JSON.stringify(summary)}::jsonb WHERE user_id = ${Number(u.id)} AND week = ${week}::text`;
      if (pref?.digest === false || pref?.biz === "false" || !hasNews(summary)) continue;
      await tell(env, sql, Number(u.id), { title: "Your week in business", body: digestBody(summary), url: "/#/portfolio", tag: `biz-digest:${week}` });
      await sql`UPDATE biz_digests SET notified = true WHERE user_id = ${Number(u.id)} AND week = ${week}::text`;
      sent++;
    } catch (e) { console.error("digest failed", e); }
  }
  return sent;
}

// GET /api/biz/digest: the latest digest, or a live "this week so far" preview
export async function digest(request, env) {
  const who = await me(request, env, getDb(env));
  const sql = getDb(env);
  const [last] = await sql`SELECT week, summary, created_at FROM biz_digests WHERE user_id = ${who.user.id} AND summary <> '{}'::jsonb ORDER BY created_at DESC LIMIT 1`;
  const [p] = await sql`SELECT digest FROM biz_prefs WHERE user_id = ${who.user.id}`;
  const out = { ok: true, enabled: p ? p.digest : true, linked: Boolean(who.xuid), digest: last ? { week: last.week, at: last.created_at, summary: last.summary } : null, preview: null };
  if (!last && who.xuid) { const s = await weekSummary(sql, who.xuid); out.preview = hasNews(s) ? s : null; }
  return json(out);
}

// ---------- portfolio insights ----------
// GET /api/biz/portfolio-insights
export async function portfolioInsights(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, positions: 0 });
  const rows = await sql`
    SELECT h.company_id, h.shares, h.cost_cents, c.name, c.ticker, c.industry, c.reserve_cents, c.pool_shares,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at < now() - interval '24 hours' ORDER BY t.id DESC LIMIT 1) AS p24,
      (SELECT price_after FROM stock_trades t WHERE t.company_id = c.id AND t.side = 'found' LIMIT 1) AS p0
      FROM stock_holdings h JOIN companies c ON c.id = h.company_id WHERE h.xuid = ${who.xuid}::text AND h.shares > 0 AND c.status = 'active' ORDER BY h.company_id`;
  if (!rows.length) return json({ ok: true, linked: true, positions: 0 });
  let value = 0, cost = 0, sellValue = 0;
  const holdings = rows.map((r) => {
    const price = spot(num(r.reserve_cents), num(r.pool_shares)), shares = num(r.shares), v = Math.round(price * shares);
    const sell = quoteSell(num(r.reserve_cents), num(r.pool_shares), shares)?.net ?? 0;
    value += v; cost += num(r.cost_cents); sellValue += sell;
    return { id: Number(r.company_id), name: r.name, ticker: r.ticker, industry: r.industry || "other", shares, price, value: v, cost: num(r.cost_cents), pnl: v - num(r.cost_cents), returnPct: num(r.cost_cents) > 0 ? (v - num(r.cost_cents)) / num(r.cost_cents) : 0, weight: 0 };
  });
  for (const h of holdings) h.weight = value > 0 ? h.value / value : 0;
  const ranked = [...holdings].sort((a, b) => b.returnPct - a.returnPct);
  const byIndustry = new Map();
  for (const h of holdings) byIndustry.set(h.industry, (byIndustry.get(h.industry) || 0) + h.value);
  const allocation = [...byIndustry.entries()].map(([key, v]) => ({ key, label: industryName(key), value: v, pct: value > 0 ? v / value : 0 })).sort((a, b) => b.value - a.value);
  const [div] = await sql`SELECT coalesce(sum(cents), 0)::bigint AS total, coalesce(sum(cents) FILTER (WHERE created_at > now() - interval '30 days'), 0)::bigint AS d30 FROM game_rewards WHERE xuid = ${who.xuid}::text AND reason LIKE 'Stock market: dividend from %'`;
  const biggest = [...holdings].sort((a, b) => b.weight - a.weight)[0];
  const risk = biggest.weight > 0.5 && holdings.length >= 1
    ? { level: "high", company: biggest.name, share: biggest.weight, note: `${Math.round(biggest.weight * 100)}% of your portfolio is in ${biggest.name}. Spreading it across more companies lowers the risk if one of them drops.` }
    : { level: "ok", company: biggest.name, share: biggest.weight, note: "Your portfolio is reasonably spread out. No single company is more than half of it." };

  // value over time: rebuilt from your own trades and each company's trade prices (an estimate: a company with no trade on a day keeps its last price)
  const ids = holdings.map((h) => h.id);
  const [mine, hist, before] = await Promise.all([
    sql`SELECT company_id, side, shares, created_at FROM stock_trades WHERE xuid = ${who.xuid}::text AND company_id = ANY(${ids}::bigint[]) AND side IN ('found', 'buy', 'sell') ORDER BY id LIMIT 3000`,
    sql`SELECT company_id, price_after, created_at FROM stock_trades WHERE company_id = ANY(${ids}::bigint[]) AND created_at > now() - interval '31 days' AND side <> 'delist' ORDER BY id LIMIT 8000`,
    sql`SELECT DISTINCT ON (company_id) company_id, price_after FROM stock_trades WHERE company_id = ANY(${ids}::bigint[]) AND created_at <= now() - interval '30 days' AND side <> 'delist' ORDER BY company_id, id DESC`,
  ]);
  const baseP = new Map(before.map((r) => [Number(r.company_id), num(r.price_after)]));
  const series = [];
  const today = new Date();
  for (let i = 29; i >= 0; i--) {
    const end = i === 0 ? today.getTime() : Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i, 23, 59, 59, 999);
    let total = 0;
    for (const h of holdings) {
      let sh = 0;
      for (const t of mine) if (Number(t.company_id) === h.id && new Date(t.created_at).getTime() <= end) sh += t.side === "sell" ? -num(t.shares) : num(t.shares);
      if (sh <= 0) continue;
      let p = baseP.get(h.id);
      for (const t of hist) if (Number(t.company_id) === h.id && new Date(t.created_at).getTime() <= end) p = num(t.price_after);
      if (p == null) p = holdings.find((x) => x.id === h.id).price;
      total += sh * p;
    }
    series.push({ day: new Date(end).toISOString().slice(0, 10), value: Math.round(total) });
  }
  series[series.length - 1].value = value;   // today is exact
  return json({ ok: true, linked: true, positions: holdings.length,
    totals: { value, cost, pnl: value - cost, returnPct: cost > 0 ? (value - cost) / cost : 0, sellValue },
    best: ranked[0], worst: ranked.length > 1 ? ranked[ranked.length - 1] : null, holdings: [...holdings].sort((a, b) => b.value - a.value),
    allocation, dividends: { total: num(div.total), last30: num(div.d30) }, risk,
    series, seriesEstimated: true,
    notes: ["Values use each company's share price before trading fees. Selling everything today would bring in less (see 'If sold now').", "The history is rebuilt from your trades and each company's trade prices, so it is an estimate."] });
}

// ---------- company analytics ----------
const SOURCES = { discover: "Discover", search: "Search", rankings: "Rankings", direct: "Direct link", followers: "Followers" };
const MAX_EVENTS_PER_DAY = 40;
async function visitorHash(env, companyId, user, request, day) {
  const raw = user ? `u${user.id}` : `ip${clientIp(request)}`;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.SESSION_SECRET || env.PLUGIN_SECRET || "biz"}|${day}|${companyId}|${raw}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);   // one-way, and different every day
}

// POST /api/biz/:id/track { event: "view" | "product", productId?, source }
export async function track(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await getUser(request, env);
  const id = Math.floor(Number(params.id) || 0);
  const b = await readJson(request, 1024);
  const event = b.event === "product" ? "product" : b.event === "view" ? "view" : null;
  if (!event) throw new HttpError(400, "Unknown event.");
  const source = Object.hasOwn(SOURCES, b.source) ? b.source : "direct";
  const now = new Date(), day = now.toISOString().slice(0, 10);
  const visitor = await visitorHash(env, id, user, request, day);
  await rateLimit(env, "POLL_LIMITER", `biztrack:${visitor}`);
  const [c] = await sql`SELECT * FROM companies WHERE id = ${id}::bigint AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't on the market.");
  const xuid = user ? (await sql`SELECT p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`)[0]?.xuid : null;
  if (!(await canSee(sql, c, xuid || null))) throw new HttpError(404, "That company isn't on the market.");
  if (xuid && (await roleOf(sql, c, xuid))) return json({ ok: true, counted: false });   // your own team and shareholders don't count as visitors
  let productId = 0;
  if (event === "product") {
    productId = Math.floor(Number(b.productId) || 0);
    const [p] = await sql`SELECT 1 AS x FROM company_products WHERE id = ${productId}::bigint AND company_id = ${id}::bigint`;
    if (!p) throw new HttpError(404, "That product isn't there.");
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_visits WHERE company_id = ${id}::bigint AND day = ${day}::date AND visitor = ${visitor}::text`;
  if (n >= MAX_EVENTS_PER_DAY) return json({ ok: true, counted: false });
  const done = await sql`INSERT INTO biz_visits (company_id, day, visitor, kind, product_id, source, hour) VALUES (${id}::bigint, ${day}::date, ${visitor}::text, ${event}::text, ${productId}::bigint, ${source}::text, ${now.getUTCHours()}::smallint)
                          ON CONFLICT DO NOTHING RETURNING 1 AS x`;
  return json({ ok: true, counted: done.length > 0 });
}

// GET /api/biz/:id/insights   (Founder and Co-Founders; how much you see depends on the Founder's BIZ plan)
export async function insights(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const id = Number(params.id);
  const { c, mod } = await memberOnly(sql, who, id);
  if (!mod) throw new HttpError(403, "Only the Founder and Co-Founders can see insights.");
  const tier = await bizTier(env, sql, c.owner_xuid);
  const T = BIZ_TIERS[tier];
  const [tot] = await sql`SELECT (SELECT coalesce(sum(n), 0)::int FROM company_views WHERE company_id = ${id}) AS loads,
                                 (SELECT count(*)::int FROM biz_visits WHERE company_id = ${id}::bigint AND kind = 'view' AND day > current_date - 30) AS uniq30,
                                 (SELECT count(*)::int FROM stock_watch WHERE company_id = ${id}) AS followers,
                                 (SELECT count(DISTINCT xuid)::int FROM stock_holdings WHERE company_id = ${id} AND shares > 0) AS holders`;
  const out = { ok: true, tier, tierName: T.name, totals: { pageLoads: tot.loads, visitors30: tot.uniq30, followers: tot.followers, holders: tot.holders },
    locked: { week: tier === "free", deep: tier !== "pro" }, needs: { week: "plus", deep: "pro" } };
  if (tier !== "free") {
    const [trend, src] = await Promise.all([
      sql`SELECT to_char(d, 'YYYY-MM-DD') AS day, count(v.visitor)::int AS n FROM generate_series(current_date - 6, current_date, interval '1 day') d LEFT JOIN biz_visits v ON v.company_id = ${id}::bigint AND v.day = d::date AND v.kind = 'view' GROUP BY d ORDER BY d`,
      sql`SELECT source, count(*)::int AS n FROM biz_visits WHERE company_id = ${id}::bigint AND kind = 'view' AND day > current_date - 7 GROUP BY source ORDER BY n DESC LIMIT 1`,
    ]);
    const [fol] = await sql`SELECT count(*)::int AS n FROM stock_watch WHERE company_id = ${id} AND created_at > now() - interval '7 days'`;
    out.week = { days: trend.map((r) => ({ day: r.day, n: r.n })), views: trend.reduce((a, r) => a + r.n, 0), topSource: src[0] ? { key: src[0].source, label: SOURCES[src[0].source] || "Direct link", n: src[0].n } : null, newFollowers: fol.n };
  }
  if (tier === "pro") {
    const [trend, prods, srcs, hours, fol, apps, inv] = await Promise.all([
      sql`SELECT to_char(d, 'YYYY-MM-DD') AS day, count(v.visitor)::int AS n FROM generate_series(current_date - 29, current_date, interval '1 day') d LEFT JOIN biz_visits v ON v.company_id = ${id}::bigint AND v.day = d::date AND v.kind = 'view' GROUP BY d ORDER BY d`,
      sql`SELECT p.id, p.name, count(v.visitor)::int AS n FROM company_products p LEFT JOIN biz_visits v ON v.company_id = p.company_id AND v.product_id = p.id AND v.kind = 'product' AND v.day > current_date - 30
           WHERE p.company_id = ${id}::bigint GROUP BY p.id, p.name ORDER BY n DESC, p.id LIMIT 10`,
      sql`SELECT source, count(*)::int AS n FROM biz_visits WHERE company_id = ${id}::bigint AND kind = 'view' AND day > current_date - 30 GROUP BY source ORDER BY n DESC`,
      sql`SELECT hour::int AS hour, count(*)::int AS n FROM biz_visits WHERE company_id = ${id}::bigint AND kind = 'view' AND day > current_date - 30 GROUP BY hour`,
      sql`SELECT count(*)::int AS n FROM stock_watch WHERE company_id = ${id} AND created_at > now() - interval '30 days'`,
      (await hasTable(sql, "company_applications")) ? sql`SELECT count(*)::int AS n FROM company_applications WHERE company_id = ${id} AND created_at > now() - interval '30 days'` : [{ n: null }],
      (await hasTable(sql, "company_invoices")) ? sql`SELECT count(*)::int AS n FROM company_invoices WHERE (from_id = ${id} OR to_id = ${id}) AND created_at > now() - interval '30 days'` : [{ n: null }],
    ]);
    const views = trend.reduce((a, r) => a + r.n, 0);
    const total = srcs.reduce((a, r) => a + r.n, 0);
    const peak = Array(24).fill(0);
    for (const r of hours) peak[r.hour] = r.n;
    out.deep = {
      trend: trend.map((r) => ({ day: r.day, n: r.n })), views,
      products: prods.filter((p) => p.n > 0 || prods.length <= 5).map((p) => ({ id: Number(p.id), name: p.name, views: p.n })),
      sources: srcs.map((s) => ({ key: s.source, label: SOURCES[s.source] || "Direct link", n: s.n, pct: total ? s.n / total : 0 })),
      conversion: { views, followers: fol[0].n, applications: apps[0].n, invoices: inv[0].n, followRate: views ? fol[0].n / views : 0 },
      peakHours: peak, hoursUtc: true,
    };
  }
  return json(out);
}

// ---------- scheduled work (every 5 minutes) ----------
export async function cron(env, now = new Date()) {
  const out = {};
  try { out.alerts = await checkAlerts(env); } catch (e) { console.error("price alerts failed", e); }
  try { out.digests = await runDigests(env, now); } catch (e) { console.error("weekly digest failed", e); }
  if (now.getUTCMinutes() < 5) { try { await getDb(env)`DELETE FROM biz_visits WHERE day < current_date - 45`; } catch (e) { console.error("visit cleanup failed", e); } }
  return out;
}

export const routes = [
  ["GET", "/api/biz/briefing", briefing],
  ["GET", "/api/biz/notifications", notifications],
  ["POST", "/api/biz/notifications", notificationsAction],
  ["GET", "/api/biz/prefs", prefs],
  ["POST", "/api/biz/prefs", prefs],
  ["GET", "/api/biz/watchlist", watchlist],
  ["POST", "/api/biz/watchlist", watchlistToggle],
  ["POST", "/api/biz/alerts", alertAdd],
  ["POST", "/api/biz/alerts/:id/delete", alertDelete],
  ["POST", "/api/biz/alerts/:id/rearm", alertRearm],
  ["GET", "/api/biz/digest", digest],
  ["GET", "/api/biz/portfolio-insights", portfolioInsights],
  ["POST", "/api/biz/:id/track", track],
  ["GET", "/api/biz/:id/insights", insights],
];
