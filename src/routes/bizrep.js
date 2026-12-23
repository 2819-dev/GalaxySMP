// Galaxy Business reputation: verified badge, trust score, disputes, search filters + saved searches, company themes and a pinned announcement.
// No money moves in this file. A dispute only records what staff decided; the lead links it to escrow/orders.
// Tables owned here: company_verifications, company_trust_cache, company_disputes(+_messages), company_branding, company_saved_searches (migration 0117_biz_rep).
// Tables that may or may not exist yet (escrow/orders from the money builder) are looked up with to_regclass and never assumed.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { isOwner } from "../lib/names.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, canSee, bizTier } from "./stocks.js";
import { notify } from "./notify.js";
import { INDUSTRIES, BIZ_TIERS, spot } from "../../public/js/stock-math.js";

// ---------- limits ----------
export const MAX_OPEN_DISPUTES = 3, MAX_DISPUTE_MESSAGES = 20, MAX_SAVED_SEARCHES = 10, SEARCH_LIMIT = 60;
export const TRUST_TTL_MINUTES = 10;
export const THEMES = [
  { id: "aurora", name: "Aurora" }, { id: "dusk", name: "Dusk" }, { id: "mint", name: "Mint" }, { id: "ember", name: "Ember" },   // BIZ+ gets these four
  { id: "ocean", name: "Ocean" }, { id: "mono", name: "Mono" }, { id: "grid", name: "Blueprint" }, { id: "waves", name: "Waves" },  // BIZ Pro+ gets all eight
];
export const FONTS = [{ id: "modern", name: "Modern" }, { id: "editorial", name: "Editorial" }, { id: "technical", name: "Technical" }];
export const DENSITIES = [{ id: "comfortable", name: "Comfortable" }, { id: "compact", name: "Compact" }];
const THEMES_FOR = { free: [], plus: THEMES.slice(0, 4).map((t) => t.id), pro: THEMES.map((t) => t.id) };
const SORTS = ["cap", "trust", "rating", "new", "price", "name"];
const TIER_RANK = { free: 0, plus: 1, pro: 2 };

const int = (v) => Math.floor(Number(v) || 0);
const ts = (v) => { if (v === null || v === undefined || v === "") return null; const d = new Date(v); if (Number.isNaN(d.getTime())) throw new HttpError(400, "That date isn't valid."); return d.toISOString(); };

// ---------- who is who ----------
async function staffOnly(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  if (!can(user, "manage_economy")) throw new HttpError(403, "Your rank can't manage the economy.");
  return user;
}
// "founder" | "cofounder" | null for a company row
async function runRole(sql, c, xuid) {
  if (!xuid) return null;
  if (xuid === c.owner_xuid) return "founder";
  const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND role = 'cofounder'`;
  return m ? "cofounder" : null;
}
async function runner(sql, who, id, needFounder) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${int(id)} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't on the market.");
  const role = await runRole(sql, c, who.xuid);
  if (!role) throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  if (needFounder && role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { c, role };
}
// website user ids of the people who run these companies (Founder + Co-Founders)
async function runnersOf(sql, companyIds) {
  const ids = [...new Set(companyIds.map(Number))];
  if (!ids.length) return [];
  const rows = await sql`
    SELECT DISTINCT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid
     WHERE p.xuid IN (SELECT owner_xuid FROM companies WHERE id = ANY(${ids}::bigint[])
                      UNION SELECT xuid FROM company_members WHERE company_id = ANY(${ids}::bigint[]) AND role = 'cofounder')`;
  return rows.map((r) => Number(r.id));
}
async function tell(env, userIds, title, body, tag, exclude = []) {
  try { await notify(env, userIds.filter((x) => !exclude.includes(x)), "business", { title, body, url: "/", tag }); }
  catch (e) { console.error("business notification failed", e); }   // a failed push never undoes the action
}
async function audit(sql, actorId, action, details) {
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actorId}, ${action}, ${JSON.stringify(details)}::jsonb)`;
}

// ---------- tables that may not exist (escrow / orders from the money builder) ----------
async function columnsOf(sql, name) {
  const [t] = await sql`SELECT to_regclass(${name}::text) IS NOT NULL AS ok`;
  if (!t?.ok) return null;
  const rows = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${name}::text AND table_schema = current_schema()`;
  return new Set(rows.map((r) => r.column_name));
}
const pick = (cols, list) => list.find((c) => cols.has(c));
// completed escrow deals of a company as seller (0 when there is no such table or the columns don't look like we expect)
async function escrowDone(sql, id) {
  try {
    const cols = await columnsOf(sql, "biz_escrow");
    if (!cols || !cols.has("state") || !cols.has("seller_id")) return 0;
    const rows = await sql.query(`SELECT count(*)::int AS n FROM biz_escrow WHERE seller_id = $1 AND state = 'released'`, [id]);
    return Number(rows[0]?.n || 0);
  } catch { return 0; }
}
// buyer + seller company of an escrow/order, or null if we can't tell
async function orderParties(sql, refId) {
  for (const table of ["biz_orders"]) {
    try {
      const cols = await columnsOf(sql, table);
      if (!cols) continue;
      const buyer = pick(cols, ["buyer_company_id", "buyer_id", "from_company_id"]), seller = pick(cols, ["seller_company_id", "seller_id", "to_company_id"]);
      if (!buyer || !seller) continue;
      const rows = await sql.query(`SELECT ${buyer} AS buyer, ${seller} AS seller FROM ${table} WHERE id = $1`, [refId]);
      if (rows[0]) {
        const [ok] = await sql`SELECT count(*)::int AS n FROM companies WHERE id = ANY(${[Number(rows[0].buyer), Number(rows[0].seller)]}::bigint[])`;
        if (ok.n === 2) return { buyer: Number(rows[0].buyer), seller: Number(rows[0].seller) };
      }
    } catch { /* not usable: try the next table */ }
  }
  return null;
}

// ---------- trust score ----------
export const trustLevel = (s) => (s >= 75 ? "Excellent" : s >= 50 ? "Trusted" : s >= 25 ? "Building" : "New");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export async function computeTrust(sql, c) {
  const id = Number(c.id);
  const [pay, sell, rep, part, ver, dis, escrow] = await Promise.all([
    // as the paying company: on time = paid within 7 days; an invoice left unpaid for 14 days counts as late
    sql`SELECT count(*) FILTER (WHERE status = 'paid' AND settled_at <= created_at + interval '7 days')::int AS on_time,
               count(*) FILTER (WHERE (status = 'paid' AND settled_at > created_at + interval '7 days') OR (status = 'pending' AND created_at < now() - interval '14 days'))::int AS late,
               count(*) FILTER (WHERE status = 'declined')::int AS declined
          FROM company_invoices WHERE to_id = ${id}`,
    sql`SELECT count(*) FILTER (WHERE status = 'paid')::int AS sales,
               (SELECT count(*)::int FROM (SELECT to_id FROM company_invoices WHERE from_id = ${id} AND status = 'paid' GROUP BY to_id HAVING count(*) >= 2) x) AS repeat
          FROM company_invoices WHERE from_id = ${id}`,
    sql`SELECT coalesce(avg(stars), 0)::float AS avg, count(*)::int AS n FROM company_reviews WHERE company_id = ${id}`,
    sql`SELECT count(*)::int AS n FROM company_partners WHERE status = 'active' AND (from_id = ${id} OR to_id = ${id})`,
    sql`SELECT 1 AS x FROM company_verifications WHERE company_id = ${id}`,
    sql`SELECT count(*) FILTER (WHERE status = 'resolved' AND resolved_at > now() - interval '180 days' AND ((outcome = 'buyer' AND seller_id = ${id}) OR (outcome = 'seller' AND buyer_id = ${id})))::int AS lost,
               count(*) FILTER (WHERE status = 'resolved' AND resolved_at > now() - interval '180 days' AND ((outcome = 'buyer' AND buyer_id = ${id}) OR (outcome = 'seller' AND seller_id = ${id})))::int AS won
          FROM company_disputes WHERE buyer_id = ${id} OR seller_id = ${id}`,
    escrowDone(sql, id),
  ]);
  const f = [];
  const onTime = pay[0].on_time, late = pay[0].late, declined = pay[0].declined, total = onTime + late + declined;
  f.push({ key: "payments", label: "Pays invoices on time", max: 25,
    points: total ? Math.round(25 * ((onTime + 0.5 * late) / total) * Math.min(1, total / 3)) : 0,
    detail: total ? `${onTime} of ${plural(total, "invoice", "invoices")} paid on time${declined ? `, ${declined} declined` : ""}${late ? `, ${late} late` : ""}.` : "No invoices received yet." });
  const sales = sell[0].sales + escrow;
  f.push({ key: "sales", label: "Completed sales", max: 15, points: Math.min(15, sales * 3),
    detail: sales ? `${plural(sales, "completed sale", "completed sales")}${escrow ? ` (${escrow} through escrow)` : ""}.` : "No completed sales yet." });
  const repeat = sell[0].repeat;
  f.push({ key: "repeat", label: "Repeat customers", max: 10, points: Math.min(10, repeat * 5),
    detail: repeat ? `${plural(repeat, "company has", "companies have")} bought more than once.` : "No repeat customers yet." });
  const avg = rep[0].avg, n = rep[0].n;
  f.push({ key: "reviews", label: "Customer reviews", max: 25, points: n ? Math.round(25 * (avg / 5) * Math.min(1, n / 5)) : 0,
    detail: n ? `${avg.toFixed(1)} stars from ${plural(n, "review", "reviews")}${n < 5 ? " (counts fully from 5 reviews)" : ""}.` : "No reviews yet." });
  const days = Math.max(0, Math.floor((Date.now() - new Date(c.created_at).getTime()) / 864e5));
  f.push({ key: "age", label: "Time on the market", max: 10, points: Math.round(10 * Math.min(1, days / 30)), detail: days >= 30 ? `${days} days.` : `${plural(days, "day", "days")} (full points at 30 days).` });
  f.push({ key: "partners", label: "Partners", max: 5, points: Math.min(5, part[0].n * 2), detail: part[0].n ? `${plural(part[0].n, "active partnership", "active partnerships")}.` : "No partners yet." });
  f.push({ key: "verified", label: "Verified by staff", max: 10, points: ver.length ? 10 : 0, detail: ver.length ? "Checked by the GalaxySMP team." : "Not verified." });
  const lost = dis[0].lost;
  f.push({ key: "disputes", label: "Disputes lost", max: 0, points: -Math.min(30, lost * 10),
    detail: lost ? `${plural(lost, "dispute", "disputes")} decided against this company in the last 180 days.` : dis[0].won ? `${plural(dis[0].won, "dispute", "disputes")} won, none lost.` : "None lost." });
  const score = Math.max(0, Math.min(100, f.reduce((a, x) => a + x.points, 0)));
  return { score, level: trustLevel(score), factors: f };
}

const shapeTrust = (r) => ({ score: Number(r.score), level: r.level, factors: Array.isArray(r.factors) ? r.factors : JSON.parse(r.factors || "[]"), at: r.computed_at });
// the cached trust score (10 minutes), or a fresh one
export async function getTrust(sql, c, { force = false } = {}) {
  const id = Number(c.id);
  if (!force) {
    const [r] = await sql`SELECT * FROM company_trust_cache WHERE company_id = ${id} AND computed_at > now() - ${`${TRUST_TTL_MINUTES} minutes`}::interval`;
    if (r) return shapeTrust(r);
  }
  const t = await computeTrust(sql, c);
  const [r] = await sql`INSERT INTO company_trust_cache (company_id, score, level, factors, computed_at) VALUES (${id}::bigint, ${t.score}::int, ${t.level}::text, ${JSON.stringify(t.factors)}::jsonb, now())
                        ON CONFLICT (company_id) DO UPDATE SET score = EXCLUDED.score, level = EXCLUDED.level, factors = EXCLUDED.factors, computed_at = now() RETURNING *`;
  return shapeTrust(r);
}
const forgetTrust = (sql, ...ids) => sql`DELETE FROM company_trust_cache WHERE company_id = ANY(${ids.map(Number)}::bigint[])`;

// ---------- branding ----------
async function brandingOf(env, sql, c) {
  const [b] = await sql`SELECT b.*, pc.name AS pin_name, pc.ticker AS pin_ticker, pc.visibility AS pin_vis, pc.status AS pin_status FROM company_branding b LEFT JOIN companies pc ON pc.id = b.pin_company_id WHERE b.company_id = ${Number(c.id)}`;
  const tier = await bizTier(env, sql, c.owner_xuid);
  return { b: b || null, tier, T: BIZ_TIERS[tier] };
}
function effectiveTheme(b, tier) {
  const ok = THEMES_FOR[tier] || [];
  const plus = tier !== "free";
  return { id: b && ok.includes(b.theme) ? b.theme : "", font: b && plus && FONTS.some((x) => x.id === b.font) ? b.font : "", density: b && plus && DENSITIES.some((x) => x.id === b.density) ? b.density : "" };
}
function pinnedOf(b, tier, { raw = false } = {}) {
  if (!b || !b.pin_title || (tier !== "pro" && !raw)) return null;
  const now = Date.now(), start = b.pin_start ? new Date(b.pin_start).getTime() : null, end = b.pin_end ? new Date(b.pin_end).getTime() : null;
  const active = (start === null || start <= now) && (end === null || end >= now) && tier === "pro";
  if (!active && !raw) return null;
  const link = b.pin_company_id && b.pin_status === "active" && b.pin_vis === "public" ? { id: Number(b.pin_company_id), name: b.pin_name, ticker: b.pin_ticker } : null;
  return { title: b.pin_title, text: b.pin_text, company: link, start: b.pin_start ? new Date(b.pin_start).toISOString() : null, end: b.pin_end ? new Date(b.pin_end).toISOString() : null, active };
}

// GET /api/biz/:id/rep  (anyone who can see the company)
export async function repView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, int(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  const id = Number(c.id);
  const role = await runRole(sql, c, who.xuid);
  const staff = can(who.user, "manage_economy");
  const [ver, trust, br, open] = await Promise.all([
    sql`SELECT 1 AS x FROM company_verifications WHERE company_id = ${id}`,
    getTrust(sql, c),
    brandingOf(env, sql, c),
    role || staff ? sql`SELECT count(*)::int AS n FROM company_disputes WHERE status = 'open' AND (buyer_id = ${id} OR seller_id = ${id})` : [],
  ]);
  return json({ ok: true, verified: ver.length > 0, trust, theme: effectiveTheme(br.b, br.tier), pinned: pinnedOf(br.b, br.tier), disputesOpen: role || staff ? open[0].n : null, canManage: Boolean(role), role });
}

// GET /api/biz/:id/branding  (Founder / Co-Founder): what is set, and what the plan allows
export async function brandingView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const { c } = await runner(sql, who, params.id, false);
  const br = await brandingOf(env, sql, c);
  return json({ ok: true, ...brandingState(br) });
}
function brandingState({ b, tier, T }) {
  return {
    tier, tierName: T.name, themes: THEMES.map((t) => ({ ...t, allowed: (THEMES_FOR[tier] || []).includes(t.id) })), fonts: FONTS, densities: DENSITIES,
    canStyle: tier !== "free", canPin: tier === "pro",
    theme: { id: b?.theme || "", font: b?.font || "", density: b?.density || "" }, pinned: pinnedOf(b, tier, { raw: true }),
  };
}

// POST /api/biz/:id/branding { theme?, font?, density?, pinned?: null | { title, text, companyId?, start?, end? } }
export async function brandingSave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizbrand:${who.user.id}`);
  const body = await readJson(request);
  const { c } = await runner(sql, who, params.id, false);
  const br = await brandingOf(env, sql, c);   // the plan is the Founder's, even when a Co-Founder edits
  const { tier } = br, cur = br.b || {};
  const next = { theme: cur.theme || "", font: cur.font || "", density: cur.density || "", pin_title: cur.pin_title || "", pin_text: cur.pin_text || "", pin_company_id: cur.pin_company_id ?? null, pin_start: cur.pin_start ?? null, pin_end: cur.pin_end ?? null };
  if (body.theme !== undefined) {
    const t = String(body.theme || "");
    if (t && !THEMES.some((x) => x.id === t)) throw new HttpError(400, "Choose one of the themes.");
    if (t && !THEMES_FOR[tier].includes(t)) throw new HttpError(403, tier === "free" ? "Company themes come with BIZ+. Upgrade your Galaxy plan to unlock them." : "That theme is part of BIZ Pro+.");
    next.theme = t;
  }
  if (body.font !== undefined) {
    const f = String(body.font || "");
    if (f && !FONTS.some((x) => x.id === f)) throw new HttpError(400, "Choose one of the font pairings.");
    if (f && tier === "free") throw new HttpError(403, "Font pairings come with BIZ+.");
    next.font = f;
  }
  if (body.density !== undefined) {
    const d = String(body.density || "");
    if (d && !DENSITIES.some((x) => x.id === d)) throw new HttpError(400, "Choose comfortable or compact.");
    if (d && tier === "free") throw new HttpError(403, "Layout density comes with BIZ+.");
    next.density = d;
  }
  if (body.pinned !== undefined) {
    if (body.pinned === null) { next.pin_title = ""; next.pin_text = ""; next.pin_company_id = null; next.pin_start = null; next.pin_end = null; }
    else {
      if (tier !== "pro") throw new HttpError(403, "A pinned announcement is part of BIZ Pro+.");
      const p = body.pinned || {};
      const title = await clean(sql, p.title, 40, "Title");
      if (title.length < 3) throw new HttpError(400, "Give the announcement a title.");
      const text = String(p.text || "").trim() ? await clean(sql, p.text, 160, "Text") : "";
      let link = null;
      if (p.companyId !== undefined && p.companyId !== null && p.companyId !== "") {
        const [t] = await sql`SELECT id FROM companies WHERE id = ${int(p.companyId)} AND status = 'active' AND visibility = 'public'`;
        if (!t) throw new HttpError(400, "That company page isn't available to link to.");
        link = Number(t.id);
      }
      const start = ts(p.start), end = ts(p.end);
      if (end && new Date(end).getTime() < Date.now()) throw new HttpError(400, "The end date is already in the past.");
      if (start && end && new Date(end) <= new Date(start)) throw new HttpError(400, "The end must come after the start.");
      Object.assign(next, { pin_title: title, pin_text: text, pin_company_id: link, pin_start: start, pin_end: end });
    }
  }
  await sql`INSERT INTO company_branding (company_id, theme, font, density, pin_title, pin_text, pin_company_id, pin_start, pin_end, updated_at)
            VALUES (${Number(c.id)}::bigint, ${next.theme}::text, ${next.font}::text, ${next.density}::text, ${next.pin_title}::text, ${next.pin_text}::text, ${next.pin_company_id}::bigint, ${next.pin_start}::timestamptz, ${next.pin_end}::timestamptz, now())
            ON CONFLICT (company_id) DO UPDATE SET theme = EXCLUDED.theme, font = EXCLUDED.font, density = EXCLUDED.density, pin_title = EXCLUDED.pin_title, pin_text = EXCLUDED.pin_text,
              pin_company_id = EXCLUDED.pin_company_id, pin_start = EXCLUDED.pin_start, pin_end = EXCLUDED.pin_end, updated_at = now()`;
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${Number(c.id)}::bigint, ${who.name}::text, 'appearance changed', ${next.theme || "default"}::text)`.catch(() => {});
  const fresh = await brandingOf(env, sql, c);
  return json({ ok: true, message: "Appearance saved.", ...brandingState(fresh) });
}

// ---------- verified (staff) ----------
// POST /api/biz/admin/verify { ticker, verified: true|false, note }
export async function verifySet(request, env) {
  const user = await staffOnly(request, env);
  const sql = getDb(env);
  await rateLimit(env, "POLL_LIMITER", `bizverify:${user.id}`);
  const body = await readJson(request);
  const ticker = String(body.ticker || "").trim().toUpperCase();
  const [c] = await sql`SELECT id, name, ticker FROM companies WHERE ticker = ${ticker} AND status = 'active'`;
  if (!c) throw new HttpError(404, "No active company with that ticker.");
  const on = body.verified !== false;
  if (on) {
    const note = String(body.note || "").trim() ? await clean(sql, body.note, 120, "Note") : "";
    await sql`INSERT INTO company_verifications (company_id, verified_by, note) VALUES (${Number(c.id)}::bigint, ${user.id}::bigint, ${note}::text) ON CONFLICT (company_id) DO UPDATE SET verified_by = EXCLUDED.verified_by, note = EXCLUDED.note`;
  } else await sql`DELETE FROM company_verifications WHERE company_id = ${Number(c.id)}`;
  await forgetTrust(sql, c.id);
  await audit(sql, user.id, on ? "biz_verify" : "biz_unverify", { id: Number(c.id), ticker: c.ticker });
  return json({ ok: true, message: on ? `${c.name} is now verified.` : `${c.name} is no longer verified.` });
}
// GET /api/biz/admin/verified
export async function verifiedList(request, env) {
  await staffOnly(request, env);
  const sql = getDb(env);
  const rows = await sql`SELECT c.id, c.name, c.ticker, c.emoji, v.note, v.created_at FROM company_verifications v JOIN companies c ON c.id = v.company_id ORDER BY v.created_at DESC LIMIT 200`;
  return json({ ok: true, companies: rows.map((r) => ({ id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", note: r.note, at: r.created_at })) });
}

// ---------- disputes ----------
const OUTCOMES = { buyer: "In favour of the buyer", seller: "In favour of the seller", dismissed: "Dismissed" };
const shapeDispute = (d, names = {}) => ({
  id: Number(d.id), kind: d.kind, refId: Number(d.ref_id), status: d.status, outcome: d.outcome, outcomeLabel: d.outcome ? OUTCOMES[d.outcome] : null, resolutionNote: d.resolution_note || "",
  reason: d.reason, evidence: d.evidence, openedBy: d.opened_by_name, openedByCompany: Number(d.opened_by_company), at: d.created_at, resolvedAt: d.resolved_at,
  buyer: { id: Number(d.buyer_id), name: d.buyer_name ?? names[Number(d.buyer_id)]?.name, ticker: d.buyer_ticker ?? names[Number(d.buyer_id)]?.ticker },
  seller: { id: Number(d.seller_id), name: d.seller_name ?? names[Number(d.seller_id)]?.name, ticker: d.seller_ticker ?? names[Number(d.seller_id)]?.ticker },
  messages: Number(d.messages ?? 0),
});

// can this person see/answer this dispute? returns "staff" | the company id they act for | null
async function sideOf(sql, who, user, d) {
  if (can(user, "manage_economy")) return "staff";
  if (!who?.xuid) return null;
  const rows = await sql`SELECT c.id FROM companies c WHERE c.id = ANY(${[Number(d.buyer_id), Number(d.seller_id)]}::bigint[])
                           AND (c.owner_xuid = ${who.xuid} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${who.xuid} AND m.role = 'cofounder'))`;
  return rows.length ? Number(rows[0].id) : null;
}
async function loadDispute(sql, id) {
  const [d] = await sql`SELECT d.*, b.name AS buyer_name, b.ticker AS buyer_ticker, s.name AS seller_name, s.ticker AS seller_ticker FROM company_disputes d
                          JOIN companies b ON b.id = d.buyer_id JOIN companies s ON s.id = d.seller_id WHERE d.id = ${int(id)}`;
  if (!d) throw new HttpError(404, "That dispute doesn't exist.");
  return d;
}

// POST /api/biz/disputes { companyId, kind: "invoice"|"order", refId, reason, evidence }
export async function disputeOpen(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizdispute:${who.user.id}`);
  const body = await readJson(request);
  const { c: mine } = await runner(sql, who, body.companyId, true);   // only a Founder opens a dispute
  const kind = body.kind === "order" || body.kind === "escrow" ? "order" : body.kind === "invoice" ? "invoice" : null;
  if (!kind) throw new HttpError(400, "Choose what the dispute is about: an invoice or an order.");
  const refId = int(body.refId);
  if (refId < 1) throw new HttpError(400, "Choose which one.");
  let buyer, seller;
  if (kind === "invoice") {
    const [inv] = await sql`SELECT from_id, to_id, status FROM company_invoices WHERE id = ${refId}`;
    if (!inv || (Number(inv.from_id) !== Number(mine.id) && Number(inv.to_id) !== Number(mine.id))) throw new HttpError(404, "That invoice isn't one of your company's.");
    if (inv.status === "cancelled" || inv.status === "paying") throw new HttpError(400, inv.status === "paying" ? "That invoice is being paid right now. Try again in a moment." : "A cancelled invoice can't be disputed.");
    buyer = Number(inv.to_id); seller = Number(inv.from_id);
  } else {
    const p = await orderParties(sql, refId);
    if (!p) throw new HttpError(400, "Disputes on orders aren't available yet.");
    if (p.buyer !== Number(mine.id) && p.seller !== Number(mine.id)) throw new HttpError(404, "That order isn't one of your company's.");
    buyer = p.buyer; seller = p.seller;
  }
  const reason = await clean(sql, body.reason, 120, "Reason");
  if (reason.length < 5) throw new HttpError(400, "Say briefly what went wrong.");
  const evidence = String(body.evidence || "").trim() ? await clean(sql, body.evidence, 400, "Evidence") : "";
  // the caps and the "one open dispute per invoice/order" rule are enforced by ONE statement
  const made = await sql`
    INSERT INTO company_disputes (kind, ref_id, buyer_id, seller_id, opened_by_company, opened_by_xuid, opened_by_name, reason, evidence)
    SELECT ${kind}::text, ${refId}::bigint, ${buyer}::bigint, ${seller}::bigint, ${Number(mine.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${reason}::text, ${evidence}::text
     WHERE (SELECT count(*) FROM company_disputes WHERE opened_by_company = ${Number(mine.id)} AND status = 'open') < ${MAX_OPEN_DISPUTES}
    ON CONFLICT (kind, ref_id) WHERE status = 'open' DO NOTHING RETURNING id`;
  if (!made.length) {
    const [dupe] = await sql`SELECT 1 AS x FROM company_disputes WHERE kind = ${kind} AND ref_id = ${refId} AND status = 'open'`;
    throw new HttpError(dupe ? 409 : 429, dupe ? "A dispute is already open for that." : `You can have ${MAX_OPEN_DISPUTES} open disputes at a time. Wait for one to be resolved.`);
  }
  const id = Number(made[0].id);
  if (kind === "order") await sql`UPDATE biz_escrow SET disputed = true WHERE order_id = ${refId} AND state = 'held'`.catch(() => {});   // pause automatic release while staff look
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${Number(mine.id)}::bigint, ${who.name}::text, 'dispute opened', ${`#${id}`}::text)`.catch(() => {});
  const other = Number(mine.id) === buyer ? seller : buyer;
  const [o] = await sql`SELECT name FROM companies WHERE id = ${other}`;
  await tell(env, await runnersOf(sql, [other]), `${mine.name} opened a dispute`, "Open the dispute to read it and reply.", `dispute-${id}-open`);
  await tell(env, await runnersOf(sql, [Number(mine.id)]), "Dispute opened", `Your dispute with ${o?.name || "the other company"} is with the team now.`, `dispute-${id}-open-own`, [who.user.id]);
  await forgetTrust(sql, buyer, seller);
  return json({ ok: true, id, message: "Dispute opened. The other company has been told and can reply." });
}

// GET /api/biz/:id/rep/disputes  (Founder / Co-Founder): disputes this company is part of
export async function disputesOfCompany(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const { c } = await runner(sql, who, params.id, false);
  const list = await sql`SELECT d.*, b.name AS buyer_name, b.ticker AS buyer_ticker, s.name AS seller_name, s.ticker AS seller_ticker,
                                (SELECT count(*)::int FROM company_dispute_messages m WHERE m.dispute_id = d.id) AS messages
                           FROM company_disputes d JOIN companies b ON b.id = d.buyer_id JOIN companies s ON s.id = d.seller_id
                          WHERE d.buyer_id = ${Number(c.id)} OR d.seller_id = ${Number(c.id)} ORDER BY (d.status = 'open') DESC, d.id DESC LIMIT 50`;
  const myOpen = list.filter((d) => d.status === "open" && Number(d.opened_by_company) === Number(c.id)).length;
  return json({ ok: true, disputes: list.map((d) => shapeDispute(d)), caps: { open: MAX_OPEN_DISPUTES, used: myOpen, messages: MAX_DISPUTE_MESSAGES }, canOpen: c.owner_xuid === who.xuid });
}

// GET /api/biz/:id/rep/targets  (Founder): invoices (and orders if available) a dispute could be about
export async function disputeTargets(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const { c } = await runner(sql, who, params.id, true);
  const id = Number(c.id);
  const inv = await sql`SELECT i.id, i.amount_cents, i.note, i.status, i.from_id, i.created_at, f.name AS from_name, t.name AS to_name
                          FROM company_invoices i JOIN companies f ON f.id = i.from_id JOIN companies t ON t.id = i.to_id
                         WHERE (i.from_id = ${id} OR i.to_id = ${id}) AND i.status IN ('paid', 'pending', 'declined')
                           AND NOT EXISTS (SELECT 1 FROM company_disputes d WHERE d.kind = 'invoice' AND d.ref_id = i.id AND d.status = 'open')
                         ORDER BY i.id DESC LIMIT 30`;
  return json({ ok: true, invoices: inv.map((i) => ({ id: Number(i.id), amount: Number(i.amount_cents), note: i.note, status: i.status, at: i.created_at, role: Number(i.from_id) === id ? "seller" : "buyer", other: Number(i.from_id) === id ? i.to_name : i.from_name })) });
}

// GET /api/biz/disputes/:id  (either company's Founder/Co-Founder, or staff)
export async function disputeView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  const who = (await me(request, env, sql).catch(() => null)) || { xuid: null };
  const d = await loadDispute(sql, params.id);
  const side = await sideOf(sql, who, user, d);
  if (!side) throw new HttpError(404, "That dispute doesn't exist.");
  const msgs = await sql`SELECT id, company_id, author_name, staff, body, created_at FROM company_dispute_messages WHERE dispute_id = ${Number(d.id)} ORDER BY id LIMIT ${MAX_DISPUTE_MESSAGES}`;
  return json({ ok: true, dispute: shapeDispute(d), side: side === "staff" ? "staff" : Number(side) === Number(d.buyer_id) ? "buyer" : "seller",
    messages: msgs.map((m) => ({ id: Number(m.id), companyId: m.company_id == null ? null : Number(m.company_id), name: m.staff ? "Staff" : m.author_name, staff: m.staff, body: m.body, at: m.created_at })),
    canReply: d.status === "open" && msgs.length < MAX_DISPUTE_MESSAGES, cap: MAX_DISPUTE_MESSAGES });
}

// POST /api/biz/disputes/:id/reply { body }
export async function disputeReply(request, env, ctx, url, params) {
  const sql = getDb(env);
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  const who = (await me(request, env, sql).catch(() => null)) || { xuid: null, name: user.username, user };
  await rateLimit(env, "POLL_LIMITER", `bizdisputemsg:${user.id}`);
  const body = await readJson(request);
  const d = await loadDispute(sql, params.id);
  const side = await sideOf(sql, who, user, d);
  if (!side) throw new HttpError(404, "That dispute doesn't exist.");
  const text = await clean(sql, body.body, 400, "Message");
  if (text.length < 2) throw new HttpError(400, "Write a message first.");
  const isStaff = side === "staff";
  // one statement: only while open and under the message cap (two replies at once can't both take the last place)
  const made = await sql`
    INSERT INTO company_dispute_messages (dispute_id, company_id, author_xuid, author_name, staff, body)
    SELECT ${Number(d.id)}::bigint, ${isStaff ? null : Number(side)}::bigint, ${who.xuid || ""}::text, ${isStaff ? user.username : who.name}::text, ${isStaff}::boolean, ${text}::text
     WHERE EXISTS (SELECT 1 FROM company_disputes WHERE id = ${Number(d.id)} AND status = 'open')
       AND (SELECT count(*) FROM company_dispute_messages WHERE dispute_id = ${Number(d.id)}) < ${MAX_DISPUTE_MESSAGES}
    RETURNING id`;
  if (!made.length) {
    const [cur] = await sql`SELECT status FROM company_disputes WHERE id = ${Number(d.id)}`;
    throw new HttpError(409, cur?.status !== "open" ? "This dispute is already resolved." : `A dispute thread can have ${MAX_DISPUTE_MESSAGES} messages. The team will take it from here.`);
  }
  const recipients = await runnersOf(sql, [Number(d.buyer_id), Number(d.seller_id)]);
  await tell(env, recipients, "New reply on a dispute", isStaff ? "The team wrote on your dispute." : "The other company replied. Open the dispute to read it.", `dispute-${Number(d.id)}-m${Number(made[0].id)}`, [user.id]);
  return json({ ok: true, message: "Reply sent." });
}

// GET /api/biz/admin/disputes?status=open|resolved|all  (staff)
export async function disputeQueue(request, env, ctx, url) {
  await staffOnly(request, env);
  const sql = getDb(env);
  const status = ["open", "resolved"].includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "all";
  const rows = await sql`SELECT d.*, b.name AS buyer_name, b.ticker AS buyer_ticker, s.name AS seller_name, s.ticker AS seller_ticker,
                                (SELECT count(*)::int FROM company_dispute_messages m WHERE m.dispute_id = d.id) AS messages
                           FROM company_disputes d JOIN companies b ON b.id = d.buyer_id JOIN companies s ON s.id = d.seller_id
                          WHERE (${status}::text = 'all' OR d.status = ${status}::text) ORDER BY (d.status = 'open') DESC, d.id DESC LIMIT 100`;
  return json({ ok: true, disputes: rows.map((d) => shapeDispute(d)) });
}

// POST /api/biz/disputes/:id/resolve { outcome: "buyer"|"seller"|"dismissed", note }  (staff)
export async function disputeResolve(request, env, ctx, url, params) {
  const user = await staffOnly(request, env);
  const sql = getDb(env);
  await rateLimit(env, "POLL_LIMITER", `bizresolve:${user.id}`);
  const body = await readJson(request);
  const outcome = String(body.outcome || "");
  if (!Object.hasOwn(OUTCOMES, outcome)) throw new HttpError(400, "Choose an outcome: buyer, seller or dismissed.");
  const note = await clean(sql, body.note, 300, "Note");
  if (note.length < 3) throw new HttpError(400, "Add a short note explaining the decision.");
  const d = await loadDispute(sql, params.id);
  const done = await sql`UPDATE company_disputes SET status = 'resolved', outcome = ${outcome}::text, resolution_note = ${note}::text, resolved_by = ${user.id}::bigint, resolved_at = now() WHERE id = ${Number(d.id)} AND status = 'open' RETURNING id`;
  if (!done.length) throw new HttpError(409, "That dispute was already resolved.");
  await forgetTrust(sql, d.buyer_id, d.seller_id);
  // a dispute about an order also settles the money held in escrow for it
  let settled = "none";
  if (d.kind === "order" && outcome !== "dismissed") {
    try { settled = await (await import("./bizmoney.js")).settleOrderEscrow(env, sql, Number(d.ref_id), outcome, `Staff (${user.username})`); }
    catch (e) { console.error("escrow settle failed", e); }
  } else if (d.kind === "order") {
    await sql`UPDATE biz_escrow SET disputed = false WHERE order_id = ${Number(d.ref_id)} AND state = 'held'`.catch(() => {});   // dismissed: normal timing resumes
  }
  await audit(sql, user.id, "biz_dispute_resolve", { id: Number(d.id), kind: d.kind, refId: Number(d.ref_id), outcome, escrow: settled });
  await tell(env, await runnersOf(sql, [Number(d.buyer_id), Number(d.seller_id)]), "Dispute resolved", `${OUTCOMES[outcome]}. Open the dispute to read the team's note.`, `dispute-${Number(d.id)}-resolved`);
  return json({ ok: true, message: `Resolved: ${OUTCOMES[outcome].toLowerCase()}.` });
}

// ---------- search + saved searches ----------
export function normFilters(raw = {}) {
  const f = {};
  const q = String(raw.q || "").trim().slice(0, 40); if (q) f.q = q;
  if (INDUSTRIES.some(([k]) => k === raw.industry)) f.industry = raw.industry;
  const r = Number(raw.minRating); if (r > 0 && r <= 5) f.minRating = Math.round(r * 2) / 2;
  if (TIER_RANK[raw.tier] > 0) f.tier = raw.tier;
  if (raw.hiring === true || raw.hiring === "1" || raw.hiring === 1 || raw.hiring === "true") f.hiring = true;
  if (raw.verified === true || raw.verified === "1" || raw.verified === 1 || raw.verified === "true") f.verified = true;
  if (SORTS.includes(raw.sort) && raw.sort !== "cap") f.sort = raw.sort;
  return f;
}
const filtersFromUrl = (u) => normFilters(Object.fromEntries(u.searchParams));

// the same visibility rule as listStocks: public companies, plus private ones the viewer founded, holds shares in, was invited to or works at
export async function runSearch(env, sql, xuid, f, { sinceId = 0, limit = SEARCH_LIMIT, trustMissing = 8 } = {}) {
  const rows = await sql`
    SELECT c.id, c.name, c.ticker, c.emoji, c.logo, c.tagline, c.industry, c.reserve_cents, c.pool_shares, c.shares_total, c.owner_xuid, c.visibility, c.created_at,
           r.avg, r.n, EXISTS (SELECT 1 FROM company_jobs j WHERE j.company_id = c.id AND j.open) AS hiring, (v.company_id IS NOT NULL) AS verified
      FROM companies c
      LEFT JOIN company_verifications v ON v.company_id = c.id
      LEFT JOIN LATERAL (SELECT avg(stars)::float AS avg, count(*)::int AS n FROM company_reviews WHERE company_id = c.id) r ON true
     WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.visibility = 'public' OR (${xuid}::text IS NOT NULL AND (c.owner_xuid = ${xuid}::text
            OR EXISTS (SELECT 1 FROM stock_holdings h WHERE h.company_id = c.id AND h.xuid = ${xuid}::text AND h.shares > 0)
            OR EXISTS (SELECT 1 FROM company_invites i WHERE i.company_id = c.id AND i.xuid = ${xuid}::text)
            OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${xuid}::text))))
       AND c.id > ${int(sinceId)}::bigint
       AND (${f.q ?? null}::text IS NULL OR position(lower(${f.q ?? ""}::text) in lower(c.name)) > 0 OR position(lower(${f.q ?? ""}::text) in lower(c.ticker)) > 0 OR position(lower(${f.q ?? ""}::text) in lower(c.tagline)) > 0)
       AND (${f.industry ?? null}::text IS NULL OR c.industry = ${f.industry ?? ""}::text)
       AND (${f.minRating ?? 0}::float <= 0 OR coalesce(r.avg, 0) >= ${f.minRating ?? 0}::float)
       AND (NOT ${Boolean(f.hiring)}::boolean OR EXISTS (SELECT 1 FROM company_jobs j WHERE j.company_id = c.id AND j.open))
       AND (NOT ${Boolean(f.verified)}::boolean OR v.company_id IS NOT NULL)
     ORDER BY (c.reserve_cents::numeric / c.pool_shares) * c.shares_total DESC LIMIT 300`;
  const owners = [...new Set(rows.map((r) => r.owner_xuid))];
  const tierRows = owners.length ? await sql`SELECT p.xuid, u.username, u.platform, (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan
                                               FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${owners}::text[])` : [];
  const tierOf = new Map(tierRows.map((t) => [t.xuid, t.username && isOwner(env, t.username, t.platform === "bedrock") ? "pro" : BIZ_TIERS[t.plan] ? t.plan : "free"]));
  let list = rows.map((r) => ({ r, tier: tierOf.get(r.owner_xuid) || "free" }));
  if (f.tier) list = list.filter((x) => TIER_RANK[x.tier] >= TIER_RANK[f.tier]);
  const total = list.length;
  // trust: use what is cached; work out a few missing ones now (the 5-minute job fills the rest)
  const ids = list.map((x) => Number(x.r.id));
  const cached = ids.length ? await sql`SELECT company_id, score, level FROM company_trust_cache WHERE company_id = ANY(${ids}::bigint[])` : [];
  const trust = new Map(cached.map((t) => [Number(t.company_id), { score: Number(t.score), level: t.level }]));
  let budget = trustMissing;
  for (const x of list) {
    if (trust.has(Number(x.r.id)) || budget <= 0) continue;
    budget -= 1;
    const t = await getTrust(sql, x.r).catch(() => null);
    if (t) trust.set(Number(x.r.id), { score: t.score, level: t.level });
  }
  const sorters = {
    cap: null,
    trust: (a, b) => (trust.get(Number(b.r.id))?.score ?? -1) - (trust.get(Number(a.r.id))?.score ?? -1),
    rating: (a, b) => (b.r.avg || 0) - (a.r.avg || 0) || b.r.n - a.r.n,
    new: (a, b) => Number(b.r.id) - Number(a.r.id),
    price: (a, b) => spot(Number(b.r.reserve_cents), Number(b.r.pool_shares)) - spot(Number(a.r.reserve_cents), Number(a.r.pool_shares)),
    name: (a, b) => a.r.name.localeCompare(b.r.name),
  };
  const s = sorters[f.sort || "cap"];
  if (s) list = [...list].sort(s);
  return {
    total,
    companies: list.slice(0, limit).map(({ r, tier }) => ({
      id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", logo: r.logo || "", tagline: r.tagline || "", industry: r.industry || "other", price: spot(Number(r.reserve_cents), Number(r.pool_shares)),
      rating: r.n ? Math.round(r.avg * 10) / 10 : 0, reviewCount: r.n, tier, verified: r.verified, hiring: r.hiring, trust: trust.get(Number(r.id))?.score ?? null, trustLevel: trust.get(Number(r.id))?.level ?? null,
      visibility: r.visibility,
    })),
  };
}

// GET /api/biz/search?q=&industry=&minRating=&tier=&hiring=1&verified=1&sort=
export async function searchRoute(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const f = filtersFromUrl(url);
  const res = await runSearch(env, sql, who.xuid, f);
  return json({ ok: true, filters: f, industries: INDUSTRIES.map(([key, name]) => ({ key, name })), sorts: SORTS, ...res });
}

// GET /api/biz/searches
export async function searchesList(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`SELECT id, name, filters, notify, created_at FROM company_saved_searches WHERE user_id = ${who.user.id} ORDER BY id DESC LIMIT ${MAX_SAVED_SEARCHES}`;
  return json({ ok: true, max: MAX_SAVED_SEARCHES, searches: rows.map((r) => ({ id: Number(r.id), name: r.name, filters: r.filters, notify: r.notify, at: r.created_at })) });
}
// POST /api/biz/searches { name, filters, notify }
export async function searchesSave(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  await rateLimit(env, "POLL_LIMITER", `bizsearch:${who.user.id}`);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 30, "Name");
  if (name.length < 2) throw new HttpError(400, "Give the search a short name.");
  const filters = normFilters(body.filters || {});
  const notifyMe = Boolean(body.notify);
  const [{ max }] = await sql`SELECT coalesce(max(id), 0)::bigint AS max FROM companies`;
  // the cap is part of the same statement, so two quick saves can't go over 10
  const made = await sql`INSERT INTO company_saved_searches (user_id, name, filters, notify, last_seen_id)
                         SELECT ${who.user.id}::bigint, ${name}::text, ${JSON.stringify(filters)}::jsonb, ${notifyMe}::boolean, ${Number(max)}::bigint
                          WHERE (SELECT count(*) FROM company_saved_searches WHERE user_id = ${who.user.id}) < ${MAX_SAVED_SEARCHES} RETURNING id`;
  if (!made.length) throw new HttpError(400, `You can keep ${MAX_SAVED_SEARCHES} saved searches. Delete one first.`);
  return json({ ok: true, id: Number(made[0].id), message: notifyMe ? "Saved. We'll tell you when a new company matches." : "Search saved." });
}
// POST /api/biz/searches/:id/notify { notify }
export async function searchesNotify(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const body = await readJson(request);
  const [{ max }] = await sql`SELECT coalesce(max(id), 0)::bigint AS max FROM companies`;
  const on = Boolean(body.notify);
  const r = await sql`UPDATE company_saved_searches SET notify = ${on}::boolean, last_seen_id = CASE WHEN ${on}::boolean AND NOT notify THEN ${Number(max)}::bigint ELSE last_seen_id END WHERE id = ${int(params.id)} AND user_id = ${who.user.id} RETURNING id`;
  if (!r.length) throw new HttpError(404, "That saved search doesn't exist.");
  return json({ ok: true, message: on ? "We'll tell you when a new company matches." : "Alerts are off for that search." });
}
// POST /api/biz/searches/:id/delete
export async function searchesDelete(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  await sql`DELETE FROM company_saved_searches WHERE id = ${int(params.id)} AND user_id = ${who.user.id}`;
  return json({ ok: true, message: "Search deleted." });
}

// ---------- every 5 minutes ----------
// 1) tell people when a NEW public company matches a saved search (at most one notification per search per day)
// 2) keep a few stale trust scores fresh. Safe to run twice: each step claims its work with one guarded statement.
export async function cron(env) {
  const sql = getDb(env);
  const searches = await sql`SELECT id, user_id, name, filters, last_seen_id FROM company_saved_searches
                              WHERE notify AND (last_notified_at IS NULL OR last_notified_at < now() - interval '1 day') ORDER BY id LIMIT 200`;
  for (const s of searches) {
    try {
      const f = normFilters(s.filters || {});
      const { companies } = await runSearch(env, sql, null, { ...f, sort: "new" }, { sinceId: Number(s.last_seen_id), limit: 50, trustMissing: 0 });
      if (!companies.length) continue;
      const top = Math.max(...companies.map((c) => c.id));
      const claim = await sql`UPDATE company_saved_searches SET last_notified_at = now(), last_seen_id = ${top}::bigint
                               WHERE id = ${Number(s.id)} AND notify AND last_seen_id = ${Number(s.last_seen_id)}::bigint AND (last_notified_at IS NULL OR last_notified_at < now() - interval '1 day') RETURNING id`;
      if (!claim.length) continue;
      const names = companies.slice(0, 2).map((c) => c.name).join(", ");
      await tell(env, [Number(s.user_id)], companies.length === 1 ? "A new company matches your search" : `${companies.length} new companies match your search`,
        `${names}${companies.length > 2 ? " and more" : ""} in "${s.name}".`, `saved-search-${Number(s.id)}-${top}`);
    } catch (e) { console.error("saved search failed", e); }
  }
  const stale = await sql`SELECT c.* FROM companies c LEFT JOIN company_trust_cache t ON t.company_id = c.id
                           WHERE c.status = 'active' AND c.visibility = 'public' AND (t.computed_at IS NULL OR t.computed_at < now() - interval '10 minutes')
                           ORDER BY t.computed_at NULLS FIRST LIMIT 10`;
  for (const c of stale) await getTrust(sql, c, { force: true }).catch(() => {});
}

export const routes = [
  ["GET", "/api/biz/search", searchRoute],
  ["GET", "/api/biz/searches", searchesList],
  ["POST", "/api/biz/searches", searchesSave],
  ["POST", "/api/biz/searches/:id/notify", searchesNotify],
  ["POST", "/api/biz/searches/:id/delete", searchesDelete],
  ["GET", "/api/biz/admin/disputes", disputeQueue],
  ["GET", "/api/biz/admin/verified", verifiedList],
  ["POST", "/api/biz/admin/verify", verifySet],
  ["POST", "/api/biz/disputes", disputeOpen],
  ["GET", "/api/biz/disputes/:id", disputeView],
  ["POST", "/api/biz/disputes/:id/reply", disputeReply],
  ["POST", "/api/biz/disputes/:id/resolve", disputeResolve],
  ["GET", "/api/biz/:id/rep", repView],
  ["GET", "/api/biz/:id/branding", brandingView],
  ["POST", "/api/biz/:id/branding", brandingSave],
  ["GET", "/api/biz/:id/rep/disputes", disputesOfCompany],
  ["GET", "/api/biz/:id/rep/targets", disputeTargets],
];
