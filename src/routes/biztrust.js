// Galaxy Business trust, identity and community (migration 0129_biz_trust).
//   1 skill badges      2 talent levels       3 reply-time badge     4 profile themes      5 company story
//   6 brand kit         7 printable invoices  8 mentors              9 co-founder finder  10 hiring fairs
//  11 trending skills
// No money moves in this file. Everything that reads other builders' tables (gigs, talent, projects, sales, awards, DMs) is guarded
// with to_regclass / try-catch and degrades quietly. Staff actions (creating a fair) need "manage_economy" and are written to audit_log.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { notify } from "./notify.js";
import { me, linked, clean, canSee, bizTier } from "./stocks.js";

const DAY = 864e5;
const int = (v) => Math.floor(Number(v) || 0);
const round2 = (v) => Math.round(Number(v) * 100) / 100;

// ================================================================== limits
export const MAX_STORY_ENTRIES = 40;
export const MAX_MENTOR_TOPICS = 5, MAX_OPEN_REQUESTS = 3, MAX_REQUESTS_PER_DAY = 5, MAX_MENTOR_OPEN = 6;
export const MAX_HELLOS_PER_DAY = 5, HELLO_REPEAT_DAYS = 7;
export const MAX_FAIR_JOBS = 3, MAX_FAIR_ENTRIES = 100, MAX_LIVE_FAIRS = 5, MAX_FAIR_DAYS = 14;
export const TRENDING_TOP = 20, TRENDING_WEEKS = 8;

// ================================================================== 1 + 2: badge and level math (pure, exported for tests)
export const BADGE_TIERS = [   // best first
  { tier: "gold", name: "Gold", gigs: 25, reviews: 12, rating: 4.7 },
  { tier: "silver", name: "Silver", gigs: 10, reviews: 5, rating: 4.5 },
  { tier: "bronze", name: "Bronze", gigs: 3, reviews: 2, rating: 4.0 },
];
export function badgeTier(gigs, reviews, avg) {
  if (avg === null || avg === undefined) return null;
  for (const t of BADGE_TIERS) if (gigs >= t.gigs && reviews >= t.reviews && avg >= t.rating) return t.tier;
  return null;
}
export const LEVELS = [   // lowest first. ontime: null = not required. maxDispute is a percent of the member's gigs.
  { id: "rising", name: "Rising", gigs: 3, reviews: 2, rating: 4.0, ontime: null, maxDispute: 25 },
  { id: "established", name: "Established", gigs: 15, reviews: 8, rating: 4.5, ontime: 85, maxDispute: 10 },
  { id: "top", name: "Top Rated", gigs: 40, reviews: 20, rating: 4.8, ontime: 95, maxDispute: 5 },
];
const meets = (L, s) =>
  s.gigs >= L.gigs && s.reviews >= L.reviews && s.avg !== null && s.avg !== undefined && s.avg >= L.rating &&
  (L.ontime === null || (s.ontime !== null && s.ontime !== undefined && s.ontime >= L.ontime)) && s.disputePct <= L.maxDispute;
// s = { gigs, reviews, avg, ontime (percent or null), disputePct }
export function levelFor(s) {
  let got = null;
  for (const L of LEVELS) { if (meets(L, s)) got = L; else break; }   // a level needs every level below it
  return got ? got.id : "none";
}
export const levelName = (id) => LEVELS.find((l) => l.id === id)?.name || "";
const levelRank = (id) => LEVELS.findIndex((l) => l.id === id) + 1;
// What is still missing for the next level (powers the meter on your own profile).
export function levelProgress(s) {
  const cur = levelFor(s);
  const next = LEVELS[levelRank(cur)] || null;
  if (!next) return { level: cur, next: null, pct: 100, checks: [] };
  const part = (have, need) => Math.max(0, Math.min(1, need > 0 ? have / need : 1));
  const checks = [
    { key: "gigs", label: "Completed gigs", have: s.gigs, need: next.gigs, pct: part(s.gigs, next.gigs), ok: s.gigs >= next.gigs },
    { key: "reviews", label: "Reviews", have: s.reviews, need: next.reviews, pct: part(s.reviews, next.reviews), ok: s.reviews >= next.reviews },
    { key: "rating", label: "Average rating", have: s.avg ?? 0, need: next.rating, pct: part(s.avg ?? 0, next.rating), ok: s.avg !== null && s.avg !== undefined && s.avg >= next.rating },
  ];
  if (next.ontime !== null) checks.push({ key: "ontime", label: "Delivered on time (%)", have: s.ontime ?? 0, need: next.ontime, pct: part(s.ontime ?? 0, next.ontime), ok: s.ontime !== null && s.ontime !== undefined && s.ontime >= next.ontime });
  checks.push({ key: "disputes", label: "Disputed gigs (%)", have: s.disputePct, need: next.maxDispute, pct: s.disputePct <= next.maxDispute ? 1 : part(next.maxDispute, s.disputePct), ok: s.disputePct <= next.maxDispute, atMost: true });
  const pct = Math.round((checks.reduce((a, c) => a + c.pct, 0) / checks.length) * 100);
  return { level: cur, next: { id: next.id, name: next.name }, pct, checks };
}

// Rolls gig rows, review rows and milestone rows into badge and level numbers (pure).
// gigs: [{ id, status, category }], reviews: [{ gig_id, rating }], miles: [{ gig_id, submitted_at, deadline_at, disputed }] | null
export function computeTrust({ gigs, reviews, miles }) {
  const done = gigs.filter((g) => g.status === "completed");
  const doneIds = new Set(done.map((g) => String(g.id)));
  const cat = new Map(gigs.map((g) => [String(g.id), g.category || "General"]));
  const rs = reviews.filter((r) => doneIds.has(String(r.gig_id)) && Number(r.rating) >= 1 && Number(r.rating) <= 5);
  const byCat = new Map();
  for (const g of done) { const k = cat.get(String(g.id)); if (!byCat.has(k)) byCat.set(k, { category: k, gigs: 0, reviews: 0, sum: 0 }); byCat.get(k).gigs++; }
  for (const r of rs) { const b = byCat.get(cat.get(String(r.gig_id))); b.reviews++; b.sum += Number(r.rating); }
  const badges = [...byCat.values()].map((b) => {
    const avg = b.reviews ? round2(b.sum / b.reviews) : null;
    return { category: b.category, gigs: b.gigs, reviews: b.reviews, avg, tier: badgeTier(b.gigs, b.reviews, avg) };
  }).sort((a, b) => b.gigs - a.gigs || a.category.localeCompare(b.category));
  const avg = rs.length ? round2(rs.reduce((a, r) => a + Number(r.rating), 0) / rs.length) : null;
  let ontime = null;
  if (miles) {
    const timed = miles.filter((m) => m.submitted_at && m.deadline_at);
    if (timed.length >= 3) ontime = Math.round((100 * timed.filter((m) => new Date(m.submitted_at) <= new Date(m.deadline_at)).length) / timed.length);
  }
  const disputedIds = new Set(gigs.filter((g) => g.status === "disputed").map((g) => String(g.id)));
  for (const m of miles || []) if (m.disputed) disputedIds.add(String(m.gig_id));
  const started = gigs.filter((g) => g.status !== "open" && g.status !== "cancelled").length;
  const disputePct = started ? Math.round((100 * disputedIds.size) / started) : 0;
  const stats = { gigs: done.length, reviews: rs.length, avg, ontime, disputes: disputedIds.size, disputePct };
  return { badges, stats, level: levelFor(stats) };
}
export const badgeLabel = (b) => `${b.category} Pro: ${b.gigs} gig${b.gigs === 1 ? "" : "s"}, ${b.avg === null ? "no" : b.avg.toFixed(1)} stars`;

// ================================================================== 3: reply-time wording
export function replyLabel(minutes) {
  const m = Math.max(1, Math.round(Number(minutes) || 0));
  if (m <= 5) return "a few minutes";
  if (m < 60) return `${Math.min(55, Math.ceil(m / 5) * 5)} minutes`;
  if (m < 90) return "1 hour";
  if (m < 23.5 * 60) { const hrs = Math.round(m / 60); return `${hrs} hour${hrs === 1 ? "" : "s"}`; }
  const d = Math.max(1, Math.round(m / 1440));
  return `${d} day${d === 1 ? "" : "s"}`;
}

// ================================================================== small shared helpers
async function has(sql, table) { try { const [t] = await sql`SELECT to_regclass(${table}::text) IS NOT NULL AS ok`; return Boolean(t?.ok); } catch { return false; } }
async function colsOf(sql, table) {
  if (!(await has(sql, table))) return null;
  const rows = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${table}::text AND table_schema = current_schema()`;
  return new Set(rows.map((r) => r.column_name));
}
async function tell(env, sql, xuids, title, body, tag, url = "/biz/") {
  try {
    const list = [...new Set((Array.isArray(xuids) ? xuids : [xuids]).filter(Boolean))];
    if (!list.length) return;
    const rows = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${list}::text[])`;
    const ids = rows.map((r) => Number(r.id));
    if (ids.length) await notify(env, ids, "business", { title, body, url, tag });
  } catch (e) { console.error("business notification failed", e); }   // a failed push never undoes the action
}
const onlyText = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
async function staffOnly(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  if (!can(user, "manage_economy")) throw new HttpError(403, "Your rank can't manage the economy.");
  return user;
}
async function audit(sql, actorId, action, details) { await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actorId}, ${action}, ${JSON.stringify(details)}::jsonb)`; }
// "founder" | "cofounder" | null
async function runRole(sql, c, xuid) {
  if (!xuid) return null;
  if (xuid === c.owner_xuid) return "founder";
  const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${xuid} AND role = 'cofounder'`;
  return m ? "cofounder" : null;
}
async function runner(sql, who, id, needFounder) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${int(id)} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
  if (!c) throw new HttpError(404, "That company isn't on the market.");
  const role = await runRole(sql, c, who.xuid);
  if (!role) throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  if (needFounder && role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { c, role };
}
async function runnerXuids(sql, companyIds) {
  const ids = [...new Set(companyIds.map(Number))];
  if (!ids.length) return [];
  const rows = await sql`SELECT owner_xuid AS x FROM companies WHERE id = ANY(${ids}::bigint[]) UNION SELECT xuid FROM company_members WHERE company_id = ANY(${ids}::bigint[]) AND role = 'cofounder'`;
  return rows.map((r) => r.x);
}
async function seeCompany(sql, who, id) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${int(id)} AND status = 'active'`;
  if (!c || !(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company doesn't exist.");
  return c;
}
async function ownImage(sql, user, id) {
  const n = int(id);
  if (!n) return null;
  const [r] = await sql`SELECT id FROM biz_images WHERE id = ${n} AND user_id = ${user.id}`;
  if (!r) throw new HttpError(400, "Pick one of your own pictures.");
  return n;
}
const imageUrl = (id) => (id ? `/api/biz/images/${Number(id)}` : null);
const iso = (v) => (v ? new Date(v).toISOString() : null);
// one run of a job per window across all workers: true for exactly one caller
async function claim(sql, job, minutes) {
  const r = await sql`INSERT INTO biz_trust_runs (job, ran_at) VALUES (${job}::text, now()) ON CONFLICT (job) DO UPDATE SET ran_at = now() WHERE biz_trust_runs.ran_at < now() - (${int(minutes)}::int * interval '1 minute') RETURNING job`;
  return r.length > 0;
}
const normTag = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 +#.\-]/g, "").replace(/\s+/g, " ").trim().slice(0, 28);
async function tagList(sql, list, max, label) {
  const out = [...new Set((Array.isArray(list) ? list : String(list || "").split(",")).map(normTag).filter((t) => t.length >= 2))].slice(0, max);
  if (out.length) await clean(sql, out.join(", "), 300, label);
  return out;
}

// ================================================================== 1 + 2 + 3: badges, levels, reply time
async function gatherStats(sql, xuid) {
  const gigRows = (await has(sql, "biz_gigs"))
    ? await sql`SELECT id, status, project_id FROM biz_gigs WHERE freelancer_xuid = ${xuid} ORDER BY id DESC LIMIT 1500` : [];
  if (!gigRows.length) return { gigs: [], reviews: [], miles: null };
  const ids = gigRows.map((g) => Number(g.id));
  const cats = new Map();
  const pids = [...new Set(gigRows.map((g) => g.project_id).filter(Boolean).map(Number))];
  if (pids.length && (await has(sql, "biz_projects"))) {
    try { for (const p of await sql`SELECT id, category FROM biz_projects WHERE id = ANY(${pids}::bigint[])`) cats.set(Number(p.id), String(p.category || "").trim().slice(0, 40)); } catch { /* no category */ }
  }
  const gigs = gigRows.map((g) => ({ id: Number(g.id), status: g.status, category: cats.get(Number(g.project_id)) || "General" }));
  let reviews = [];
  if (await has(sql, "biz_gig_reviews")) reviews = await sql`SELECT gig_id, rating FROM biz_gig_reviews WHERE reviewee_xuid = ${xuid} AND gig_id = ANY(${ids}::bigint[])`;
  let miles = null;
  if (await has(sql, "biz_gig_milestones")) {
    try { miles = await sql`SELECT gig_id, submitted_at, deadline_at, (disputed_at IS NOT NULL) AS disputed FROM biz_gig_milestones WHERE gig_id = ANY(${ids}::bigint[])`; } catch { miles = null; }
  }
  return { gigs, reviews, miles };
}

// Recomputes one member's badges and level, stores them, and tells them when they move up a level.
export async function refreshMember(env, sql, xuid) {
  const t = computeTrust(await gatherStats(sql, xuid));
  const [prev] = await sql`SELECT level FROM biz_levels WHERE xuid = ${xuid}`;
  if (!t.stats.gigs && !t.badges.length) {
    await sql`DELETE FROM biz_skill_badges WHERE xuid = ${xuid}`;
    await sql`DELETE FROM biz_levels WHERE xuid = ${xuid}`;
    return { ...t, level: "none" };
  }
  const keep = [];
  for (const b of t.badges) {
    keep.push(b.category);
    await sql`INSERT INTO biz_skill_badges (xuid, category, gigs, reviews, avg_rating, tier, updated_at) VALUES (${xuid}::text, ${b.category}::text, ${b.gigs}::int, ${b.reviews}::int, ${b.avg}::numeric, ${b.tier}::text, now())
              ON CONFLICT (xuid, category) DO UPDATE SET gigs = EXCLUDED.gigs, reviews = EXCLUDED.reviews, avg_rating = EXCLUDED.avg_rating, tier = EXCLUDED.tier, updated_at = now()`;
  }
  await sql`DELETE FROM biz_skill_badges WHERE xuid = ${xuid} AND NOT (category = ANY(${keep}::text[]))`;
  const s = t.stats;
  await sql`INSERT INTO biz_levels (xuid, level, gigs, reviews, avg_rating, ontime_pct, disputes, dispute_pct, updated_at) VALUES (${xuid}::text, ${t.level}::text, ${s.gigs}::int, ${s.reviews}::int, ${s.avg}::numeric, ${s.ontime}::int, ${s.disputes}::int, ${s.disputePct}::int, now())
            ON CONFLICT (xuid) DO UPDATE SET level = EXCLUDED.level, gigs = EXCLUDED.gigs, reviews = EXCLUDED.reviews, avg_rating = EXCLUDED.avg_rating, ontime_pct = EXCLUDED.ontime_pct, disputes = EXCLUDED.disputes, dispute_pct = EXCLUDED.dispute_pct, updated_at = now()`;
  if (prev && levelRank(t.level) > levelRank(prev.level)) {
    await tell(env, sql, [xuid], "You reached a new level", `You are now ${levelName(t.level)} on Galaxy Business. Well done.`, "biz-level");
  }
  return t;
}

// Median time to reply (in minutes) over the last 60 days of gig messages and direct messages, for people with at least 3 replies.
async function refreshResponse(sql) {
  const parts = [];
  if (await has(sql, "biz_gig_messages")) parts.push(`SELECT sender_xuid AS s, 'g:' || scope || ':' || ref_id AS conv, created_at FROM biz_gig_messages WHERE created_at > now() - interval '60 days'`);
  if (await has(sql, "dm_messages")) parts.push(`SELECT p.xuid AS s, 'd:' || m.thread_id AS conv, m.created_at FROM dm_messages m JOIN users u ON u.id = m.sender_id JOIN players p ON p.uuid = u.mc_uuid WHERE m.created_at > now() - interval '60 days'`);
  if (await has(sql, "biz_quote_msgs")) parts.push(`SELECT author_xuid AS s, 'q:' || thread_id AS conv, created_at FROM biz_quote_msgs WHERE created_at > now() - interval '60 days'`);
  if (!parts.length) return 0;
  const rows = await sql.query(`WITH msgs AS (${parts.join(" UNION ALL ")}),
    seq AS (SELECT s, created_at, lag(s) OVER w AS ps, lag(created_at) OVER w AS pt FROM msgs WINDOW w AS (PARTITION BY conv ORDER BY created_at)),
    gaps AS (SELECT s, extract(epoch FROM (created_at - pt)) / 60 AS mins FROM seq WHERE ps IS NOT NULL AND ps <> s)
    SELECT s, percentile_cont(0.5) WITHIN GROUP (ORDER BY mins) AS med, count(*)::int AS n FROM gaps WHERE mins <= 4320 GROUP BY s HAVING count(*) >= 3 LIMIT 5000`, []);
  const seen = [];
  for (const r of rows) {
    seen.push(r.s);
    await sql`INSERT INTO biz_response (xuid, median_minutes, samples, updated_at) VALUES (${r.s}::text, ${Math.max(1, Math.round(Number(r.med)))}::int, ${int(r.n)}::int, now())
              ON CONFLICT (xuid) DO UPDATE SET median_minutes = EXCLUDED.median_minutes, samples = EXCLUDED.samples, updated_at = now()`;
  }
  await sql`DELETE FROM biz_response WHERE NOT (xuid = ANY(${seen}::text[]))`;
  return rows.length;
}

async function refreshAll(env, sql) {
  if (await has(sql, "biz_gigs")) {
    const rows = await sql`SELECT g.freelancer_xuid AS x FROM biz_gigs g LEFT JOIN biz_levels l ON l.xuid = g.freelancer_xuid
                            WHERE g.status IN ('completed', 'disputed', 'active', 'delivered') GROUP BY g.freelancer_xuid, l.updated_at ORDER BY l.updated_at NULLS FIRST LIMIT 300`;
    for (const r of rows) { try { await refreshMember(env, sql, r.x); } catch (e) { console.error("trust refresh failed", e); } }
  }
  await refreshResponse(sql);
}

async function liveFairFor(sql, xuid) {
  const [f] = await sql`SELECT f.id, f.title, f.ends_at FROM biz_fairs f JOIN biz_fair_talent t ON t.fair_id = f.id AND t.xuid = ${xuid}
                         WHERE f.state <> 'cancelled' AND f.starts_at <= now() AND f.ends_at > now() ORDER BY f.ends_at LIMIT 1`;
  return f ? { id: Number(f.id), title: f.title, endsAt: iso(f.ends_at) } : null;
}

// GET /api/biz/trust/:xuid   ("me" = the signed-in player)
export async function trustView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const xuid = params.xuid === "me" ? who.xuid : String(params.xuid || "").slice(0, 40);
  if (!xuid) return json({ ok: true, xuid: null, level: null, badges: [], response: null, fair: null, theme: null });
  const [lv0] = await sql`SELECT updated_at FROM biz_levels WHERE xuid = ${xuid}`;
  if (!lv0 || Date.now() - new Date(lv0.updated_at).getTime() > 30 * 60_000) await refreshMember(env, sql, xuid).catch((e) => console.error("trust refresh failed", e));
  const [lv] = await sql`SELECT * FROM biz_levels WHERE xuid = ${xuid}`;
  const badges = await sql`SELECT category, gigs, reviews, avg_rating, tier FROM biz_skill_badges WHERE xuid = ${xuid} AND tier IS NOT NULL ORDER BY gigs DESC, category LIMIT 8`;
  const [rp] = await sql`SELECT median_minutes, samples FROM biz_response WHERE xuid = ${xuid}`;
  const [pl] = await sql`SELECT gamertag FROM players WHERE xuid = ${xuid}`;
  const stats = lv ? { gigs: lv.gigs, reviews: lv.reviews, avg: lv.avg_rating === null ? null : Number(lv.avg_rating), ontime: lv.ontime_pct, disputePct: lv.dispute_pct } : { gigs: 0, reviews: 0, avg: null, ontime: null, disputePct: 0 };
  const level = lv && lv.level !== "none" ? { id: lv.level, name: levelName(lv.level) } : null;
  const theme = await getTheme(env, sql, "member", xuid);
  return json({
    ok: true, xuid, name: pl?.gamertag || "", self: xuid === who.xuid, level, stats,
    badges: badges.map((b) => { const x = { category: b.category, gigs: b.gigs, reviews: b.reviews, avg: Number(b.avg_rating), tier: b.tier }; return { ...x, tierName: BADGE_TIERS.find((t) => t.tier === b.tier)?.name || "", label: badgeLabel(x) }; }),
    response: rp ? { minutes: rp.median_minutes, samples: rp.samples, label: `Usually replies in ${replyLabel(rp.median_minutes)}` } : null,
    fair: await liveFairFor(sql, xuid),
    progress: xuid === who.xuid ? levelProgress(stats) : null,
    theme,
  });
}

// ================================================================== 4: profile themes
export const GRADIENTS = ["aurora", "dusk", "mint", "ember", "ocean", "mono", "sunrise", "orchid", "forest", "slate"];
export const BASIC_GRADIENTS = ["aurora", "dusk", "mint", "ember"];
export const BASIC_ACCENTS = ["#e5457a", "#2563eb", "#0f9f6e", "#d97706", "#7c3aed", "#0d0c22"];
export const FONTS = ["modern", "editorial", "technical"];
export const DENSITIES = ["comfortable", "compact"];
const HEX = /^#[0-9a-f]{6}$/;
export function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
// not near white or near black, so the accent reads on both light and dark pages
export const accentOk = (hex) => HEX.test(hex) && luminance(hex) >= 0.04 && luminance(hex) <= 0.55;
export function safeHttpsUrl(v) {
  const s = String(v || "").trim();
  if (!s || s.length > 200 || /\s/.test(s)) return "";
  let u; try { u = new URL(s); } catch { return ""; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || !u.hostname.includes(".")) return "";
  return u.href;
}
const DEFAULT_THEME = { bannerKind: "gradient", gradient: "aurora", bannerImage: null, accent: "", font: "modern", density: "comfortable", pinned: null };
export function clampTheme(t, full) {
  if (full) return t;
  return { ...DEFAULT_THEME, gradient: BASIC_GRADIENTS.includes(t.gradient) ? t.gradient : "aurora", accent: BASIC_ACCENTS.includes(t.accent) ? t.accent : "" };
}
// Who may use the full theme options. Default: any BIZ plan. The plans module can swap this with setThemeEntitlement(fn(env, sql, xuid) -> boolean).
let themesEntitled = async (env, sql, xuid) => (await bizTier(env, sql, xuid)) !== "free";
export function setThemeEntitlement(fn) { themesEntitled = fn; }
async function themeOwnerXuid(sql, kind, key) {
  if (kind === "member") return key;
  const [c] = await sql`SELECT owner_xuid FROM companies WHERE id = ${int(key)}`;
  return c?.owner_xuid || null;
}
async function getTheme(env, sql, kind, key) {
  const [r] = await sql`SELECT * FROM biz_themes WHERE owner_kind = ${kind} AND owner_key = ${String(key)}`;
  const full = Boolean(await themesEntitled(env, sql, await themeOwnerXuid(sql, kind, key)));
  if (!r) return { ...DEFAULT_THEME, full };
  const url = safeHttpsUrl(r.pinned_url);
  const t = {
    bannerKind: r.banner_kind === "image" && r.banner_image ? "image" : "gradient", gradient: GRADIENTS.includes(r.gradient) ? r.gradient : "aurora",
    bannerImage: r.banner_image ? { id: Number(r.banner_image), url: imageUrl(r.banner_image) } : null, accent: HEX.test(r.accent) ? r.accent : "",
    font: FONTS.includes(r.font) ? r.font : "modern", density: DENSITIES.includes(r.density) ? r.density : "comfortable",
    pinned: url ? { url, label: r.pinned_label || new URL(url).hostname } : null,
  };
  return { ...clampTheme(t, full), full };
}
async function themeWho(sql, who, kind, key) {
  if (kind === "member") { if (String(key) !== who.xuid) throw new HttpError(403, "That's not your profile."); return who.xuid; }
  if (kind === "company") { const { c } = await runner(sql, who, key, false); return c.owner_xuid; }
  throw new HttpError(404, "Unknown profile.");
}
// GET /api/biz/themes/:kind/:key
export async function themeGet(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!["member", "company"].includes(params.kind)) throw new HttpError(404, "Unknown profile.");
  const key = params.kind === "member" && params.key === "me" ? who.xuid : params.key;
  if (!key) return json({ ok: true, theme: { ...DEFAULT_THEME, full: false }, gradients: GRADIENTS, basicGradients: BASIC_GRADIENTS, basicAccents: BASIC_ACCENTS });
  return json({ ok: true, theme: await getTheme(env, sql, params.kind, key), gradients: GRADIENTS, basicGradients: BASIC_GRADIENTS, basicAccents: BASIC_ACCENTS });
}
// POST /api/biz/themes/:kind/:key { gradient, bannerImageId, accent, font, density, pinnedUrl, pinnedLabel } | { reset: true }
export async function themeSave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `biztheme:${who.user.id}`);
  const key = String(params.kind === "member" && params.key === "me" ? who.xuid : params.key);
  const ownerX = await themeWho(sql, who, params.kind, key);
  const body = await readJson(request);
  if (body.reset) { await sql`DELETE FROM biz_themes WHERE owner_kind = ${params.kind} AND owner_key = ${key}`; return json({ ok: true, message: "Your profile look is back to the default.", theme: await getTheme(env, sql, params.kind, key) }); }
  const full = Boolean(await themesEntitled(env, sql, ownerX));
  const gradient = String(body.gradient || "aurora");
  if (!GRADIENTS.includes(gradient)) throw new HttpError(400, "Pick one of the banner styles.");
  const accent = String(body.accent || "").toLowerCase();
  if (accent && !accentOk(accent)) throw new HttpError(400, "That colour is too light or too dark to read. Pick a mid-tone colour.");
  const font = FONTS.includes(body.font) ? body.font : "modern", density = DENSITIES.includes(body.density) ? body.density : "comfortable";
  const bannerImage = body.bannerImageId ? await ownImage(sql, who.user, body.bannerImageId) : null;
  const pinned = String(body.pinnedUrl || "").trim() ? safeHttpsUrl(body.pinnedUrl) : "";
  if (String(body.pinnedUrl || "").trim() && !pinned) throw new HttpError(400, "The pinned link must be a full https:// address.");
  const label = await onlyText(sql, body.pinnedLabel, 40, "Link label");
  if (!full) {
    if (!BASIC_GRADIENTS.includes(gradient)) throw new HttpError(403, "That banner style is part of a BIZ plan. Pick one of the basic styles.");
    if (accent && !BASIC_ACCENTS.includes(accent)) throw new HttpError(403, "Custom colours are part of a BIZ plan. Pick one of the basic colours.");
    if (font !== "modern" || density !== "comfortable") throw new HttpError(403, "Font pairings and density are part of a BIZ plan.");
    if (bannerImage) throw new HttpError(403, "Uploaded banners are part of a BIZ plan.");
    if (pinned) throw new HttpError(403, "A pinned link is part of a BIZ plan.");
  }
  await sql`INSERT INTO biz_themes (owner_kind, owner_key, banner_kind, gradient, banner_image, accent, font, density, pinned_url, pinned_label, updated_at)
            VALUES (${params.kind}::text, ${key}::text, ${bannerImage ? "image" : "gradient"}::text, ${gradient}::text, ${bannerImage}::bigint, ${accent}::text, ${font}::text, ${density}::text, ${pinned}::text, ${label}::text, now())
            ON CONFLICT (owner_kind, owner_key) DO UPDATE SET banner_kind = EXCLUDED.banner_kind, gradient = EXCLUDED.gradient, banner_image = EXCLUDED.banner_image, accent = EXCLUDED.accent,
              font = EXCLUDED.font, density = EXCLUDED.density, pinned_url = EXCLUDED.pinned_url, pinned_label = EXCLUDED.pinned_label, updated_at = now()`;
  return json({ ok: true, message: "Profile look saved.", theme: await getTheme(env, sql, params.kind, key) });
}

// ================================================================== 5: company story
async function autoMilestones(sql, c) {
  const out = [{ key: "founded", title: "Company founded", body: `${c.owner_name} started ${c.name}.`, at: c.created_at }];
  const add = (key, title, body, at) => { if (at) out.push({ key, title, body, at }); };
  const tryq = async (f) => { try { return await f(); } catch { return null; } };
  const id = Number(c.id);
  const emp = await tryq(async () => {   // everyone who ever worked there (history, if it exists) plus the current team, first start per person
    const hist = (await has(sql, "company_employment_history")) ? ` UNION ALL SELECT xuid, started_at FROM company_employment_history WHERE company_id = ${id}` : "";
    return sql.query(`SELECT xuid, min(at) AS at FROM (SELECT xuid, hired_at AS at FROM company_employees WHERE company_id = ${id}${hist}) q GROUP BY xuid ORDER BY min(at) LIMIT 10`, []);
  });
  if (emp?.[0]) add("first-employee", "First employee", "The team grew beyond the Founder.", emp[0].at);
  if (emp?.[9]) add("ten-employees", "10 employees", "The team reached ten people.", emp[9].at);
  const sale = await tryq(async () => {
    const dates = [];
    if (await has(sql, "biz_sales")) { const [r] = await sql`SELECT min(paid_at) AS at FROM biz_sales WHERE company_id = ${id} AND paid_at IS NOT NULL`; if (r?.at) dates.push(new Date(r.at)); }
    const [r2] = await sql`SELECT min(settled_at) AS at FROM company_invoices WHERE from_id = ${id} AND status = 'paid'`; if (r2?.at) dates.push(new Date(r2.at));
    return dates.length ? new Date(Math.min(...dates)) : null;
  });
  add("first-sale", "First sale", "The first customer paid.", sale);
  const ipo = await tryq(async () => (await sql`SELECT min(created_at) AS at FROM stock_trades WHERE company_id = ${id} AND side = 'buy' AND xuid <> ${c.owner_xuid}`)[0]?.at);
  add("ipo", "Went public", "The first outside investor bought shares.", ipo);
  const div = await tryq(async () => (await sql`SELECT min(created_at) AS at FROM stock_trades WHERE company_id = ${id} AND side = 'dividend'`)[0]?.at);
  add("first-dividend", "First dividend", "Shareholders received their first dividend.", div);
  if (await has(sql, "biz_awards")) {
    const aw = await tryq(() => sql`SELECT id, title, created_at FROM biz_awards WHERE company_id = ${id} AND kind = 'company' ORDER BY created_at LIMIT 10`);
    for (const a of aw || []) add(`award-${a.id}`, "Award", a.title ? `Won: ${a.title}` : "Company of the week.", a.created_at);
  }
  return out.map((m) => ({ id: `auto:${m.key}`, auto: true, title: m.title, body: m.body, at: iso(m.at) }));
}
// GET /api/biz/story/:id
export async function storyView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await seeCompany(sql, who, params.id);
  const manual = await sql`SELECT id, title, body, image_id, happened_on, author_name FROM biz_company_story WHERE company_id = ${Number(c.id)} ORDER BY happened_on DESC, id DESC LIMIT ${MAX_STORY_ENTRIES}`;
  const items = [...(await autoMilestones(sql, c)), ...manual.map((m) => ({ id: String(m.id), auto: false, title: m.title, body: m.body, image: m.image_id ? { id: Number(m.image_id), url: imageUrl(m.image_id) } : null, at: new Date(`${new Date(m.happened_on).toISOString().slice(0, 10)}T12:00:00Z`).toISOString(), by: m.author_name }))];
  items.sort((a, b) => new Date(b.at) - new Date(a.at));
  const role = await runRole(sql, c, who.xuid);
  return json({ ok: true, company: { id: Number(c.id), name: c.name, ticker: c.ticker }, items, canEdit: role === "founder", max: MAX_STORY_ENTRIES });
}
// POST /api/biz/story/:id { title, body, date, imageId }   (Founder)
export async function storyAdd(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizstory:${who.user.id}`);
  const { c } = await runner(sql, who, params.id, true);
  const body = await readJson(request);
  const title = await clean(sql, body.title, 60, "Title");
  if (title.length < 3) throw new HttpError(400, "Give the milestone a short title.");
  const text = await onlyText(sql, body.body, 300, "Text");
  const date = String(body.date || "").slice(0, 10);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(date).getTime()) ? date : new Date().toISOString().slice(0, 10);
  if (new Date(day) > new Date(Date.now() + DAY)) throw new HttpError(400, "A milestone can't be in the future.");
  if (new Date(day).getTime() < new Date(c.created_at).getTime() - 365 * DAY) throw new HttpError(400, "That date is long before the company existed.");
  const image = body.imageId ? await ownImage(sql, who.user, body.imageId) : null;
  const done = await sql`INSERT INTO biz_company_story (company_id, title, body, image_id, happened_on, author_xuid, author_name)
                         SELECT ${Number(c.id)}::bigint, ${title}::text, ${text}::text, ${image}::bigint, ${day}::date, ${who.xuid}::text, ${who.name}::text
                          WHERE (SELECT count(*) FROM biz_company_story WHERE company_id = ${Number(c.id)}) < ${MAX_STORY_ENTRIES} RETURNING id`;
  if (!done.length) throw new HttpError(400, `A company story can have ${MAX_STORY_ENTRIES} of your own entries. Remove an old one first.`);
  return json({ ok: true, message: "Added to your story." });
}
// POST /api/biz/story/:id/:entry/delete   (Founder)
export async function storyDelete(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const { c } = await runner(sql, who, params.id, true);
  await sql`DELETE FROM biz_company_story WHERE id = ${int(params.entry)} AND company_id = ${Number(c.id)}`;
  return json({ ok: true, message: "Removed from your story." });
}

// ================================================================== 6: brand kit
export const FONT_STACKS = {
  modern: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  editorial: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  technical: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};
const MADE_LOGO = /^\/api\/biz\/logos\/([a-z0-9]{24})$/;
const DEFAULT_COLORS = ["#0d0c22", "#e5457a"];
function normKit(r) {
  const colors = (Array.isArray(r?.colors) ? r.colors : []).map((c) => String(c).toLowerCase()).filter((c) => HEX.test(c)).slice(0, 4);
  const list = colors.length >= 2 ? colors : DEFAULT_COLORS;
  const hf = FONTS.includes(r?.heading_font) ? r.heading_font : "modern", bf = FONTS.includes(r?.body_font) ? r.body_font : "modern";
  return {
    custom: Boolean(r), logoImage: r?.logo_image ? Number(r.logo_image) : null, logoUrl: imageUrl(r?.logo_image), colors: list, primary: list[0], accent: list[1],
    headingFont: hf, bodyFont: bf, headingStack: FONT_STACKS[hf], bodyStack: FONT_STACKS[bf], tagline: r?.tagline || "", boilerplate: r?.boilerplate || "",
  };
}
// Other Galaxy Business parts (invoices, share cards, storefront) call this. Never throws: an unset or missing kit gives the defaults.
export async function getBrandKit(sql, companyId) {
  try {
    const [[r], [c]] = await Promise.all([sql`SELECT * FROM biz_brandkits WHERE company_id = ${Number(companyId)}`, sql`SELECT logo FROM companies WHERE id = ${Number(companyId)}`]);
    const kit = normKit(r), key = MADE_LOGO.exec(c?.logo || "")?.[1] || null;
    return { ...kit, logoKey: key, logoUrl: kit.logoUrl || (key ? c.logo : null) };   // no logo of its own: the company's logo from the logo maker
  }
  catch { return normKit(null); }
}
// GET /api/biz/brandkit/:id
export async function kitView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await seeCompany(sql, who, params.id);
  return json({ ok: true, kit: await getBrandKit(sql, c.id), canEdit: Boolean(await runRole(sql, c, who.xuid)), fonts: FONTS });
}
// POST /api/biz/brandkit/:id { logoImageId, colors[2-4], headingFont, bodyFont, tagline, boilerplate }
export async function kitSave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizkit:${who.user.id}`);
  const { c } = await runner(sql, who, params.id, false);
  const body = await readJson(request);
  const colors = [...new Set((Array.isArray(body.colors) ? body.colors : []).map((x) => String(x).trim().toLowerCase()))];
  if (colors.length < 2 || colors.length > 4 || !colors.every((x) => HEX.test(x))) throw new HttpError(400, "Choose between 2 and 4 different brand colours.");
  const hf = FONTS.includes(body.headingFont) ? body.headingFont : "modern", bf = FONTS.includes(body.bodyFont) ? body.bodyFont : "modern";
  const tagline = await onlyText(sql, body.tagline, 80, "Tagline"), about = await onlyText(sql, body.boilerplate, 500, "About text");
  const logo = body.logoImageId ? await ownImage(sql, who.user, body.logoImageId) : null;
  await sql`INSERT INTO biz_brandkits (company_id, logo_image, colors, heading_font, body_font, tagline, boilerplate, updated_at)
            VALUES (${Number(c.id)}::bigint, ${logo}::bigint, ${JSON.stringify(colors)}::jsonb, ${hf}::text, ${bf}::text, ${tagline}::text, ${about}::text, now())
            ON CONFLICT (company_id) DO UPDATE SET logo_image = EXCLUDED.logo_image, colors = EXCLUDED.colors, heading_font = EXCLUDED.heading_font, body_font = EXCLUDED.body_font,
              tagline = EXCLUDED.tagline, boilerplate = EXCLUDED.boilerplate, updated_at = now()`;
  return json({ ok: true, message: "Brand kit saved. Your invoices and receipts will use it.", kit: await getBrandKit(sql, c.id) });
}

// ================================================================== 7: printable invoices and receipts
export const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const usd = (c) => { const n = Number(c) / 100; return `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const PRINT_SCRIPT = `document.getElementById("save").addEventListener("click",function(){window.print()});`;
let printHash = null;
async function printScriptHash() {
  if (!printHash) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PRINT_SCRIPT));
    printHash = `'sha256-${btoa(String.fromCharCode(...new Uint8Array(d)))}'`;
  }
  return printHash;
}
// The page may run only its own print button script; it is sandboxed (no cookies, no forms, no framing) and loads nothing from anywhere.
export const printCsp = (hash) => `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src ${hash}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-scripts allow-modals`;
async function logoData(sql, id, key) {
  if (!id && !key) return "";
  const [r] = id ? await sql`SELECT mime, encode(data, 'base64') AS b64 FROM biz_images WHERE id = ${Number(id)}` : await sql`SELECT 'image/png' AS mime, encode(data, 'base64') AS b64 FROM biz_designs WHERE key = ${key}`;
  if (!r || !/^image\/(png|jpeg|webp)$/.test(r.mime)) return "";
  const b64 = String(r.b64 || "").replace(/\s+/g, "");
  return b64.length <= 1_300_000 && /^[A-Za-z0-9+/=]+$/.test(b64) ? `data:${r.mime};base64,${b64}` : "";
}
// doc = { kind: "Invoice"|"Receipt", number, status, stamp, issued, paid, from: {name, lines[]}, to: {...}, rows: [{ desc, qty, unit, total }], totals: [[label, cents, strong]], note, kit, logo }
export function renderPrint(doc) {
  const k = doc.kit, c1 = HEX.test(k.primary) ? k.primary : "#0d0c22", c2 = HEX.test(k.accent) ? k.accent : "#e5457a";
  const party = (label, p) => `<div class="party"><h3>${esc(label)}</h3><p class="name">${esc(p.name)}</p>${(p.lines || []).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join("")}</div>`;
  const rows = doc.rows.map((r) => `<tr><td>${esc(r.desc)}</td><td class="num">${esc(r.qty)}</td><td class="num">${esc(r.unit)}</td><td class="num">${esc(r.total)}</td></tr>`).join("");
  const totals = doc.totals.map(([l, v, strong]) => `<div class="${strong ? "tot strong" : "tot"}"><span>${esc(l)}</span><span>${esc(usd(v))}</span></div>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(doc.kind)} ${esc(doc.number)}</title><style>
:root{--c1:${c1};--c2:${c2};--ink:#15141f;--soft:#6b6a78;--line:#e6e6ec;--head:${FONT_STACKS[k.headingFont] || FONT_STACKS.modern};--body:${FONT_STACKS[k.bodyFont] || FONT_STACKS.modern}}
*{box-sizing:border-box}html{background:#eceef2}body{margin:0;font:15px/1.5 var(--body);color:var(--ink);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{max-width:820px;margin:0 auto;padding:16px;display:flex;justify-content:space-between;align-items:center;gap:12px}.bar span{color:var(--soft);font-size:14px}
.bar button{min-height:44px;padding:0 22px;border-radius:999px;border:0;background:var(--c1);color:#fff;font:700 15px var(--body);cursor:pointer}
.sheet{max-width:820px;margin:0 auto 40px;background:#fff;border-radius:18px;padding:48px;box-shadow:0 20px 50px -24px rgba(13,12,34,.35);position:relative;overflow:hidden}
.sheet::before{content:"";position:absolute;left:0;right:0;top:0;height:8px;background:linear-gradient(90deg,var(--c1),var(--c2))}
.head{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;margin-bottom:36px}.brand{display:flex;gap:14px;align-items:center;min-width:0}
.brand img{width:56px;height:56px;border-radius:12px;object-fit:cover}.brand b{font:700 20px var(--head);letter-spacing:-.01em;display:block;overflow-wrap:anywhere}.brand small{color:var(--soft)}
.title{text-align:right}.title h1{margin:0;font:700 30px var(--head);letter-spacing:-.02em;color:var(--c1)}.title p{margin:2px 0 0;color:var(--soft)}
.stamp{display:inline-block;margin-top:10px;padding:4px 14px;border-radius:999px;border:2px solid var(--c2);color:var(--c2);font:700 12px var(--body);letter-spacing:.12em;text-transform:uppercase}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:30px}.party h3{margin:0 0 6px;font:700 11px var(--body);letter-spacing:.12em;text-transform:uppercase;color:var(--soft)}.party p{margin:0;overflow-wrap:anywhere}.party .name{font:700 16px var(--head)}
.dates{display:flex;gap:28px;flex-wrap:wrap;margin-bottom:26px;padding:14px 18px;border-radius:12px;background:#f5f5f8}.dates div span{display:block;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--soft)}
table{width:100%;border-collapse:collapse}th{text-align:left;font:700 11px var(--body);letter-spacing:.1em;text-transform:uppercase;color:var(--soft);padding:10px 8px;border-bottom:2px solid var(--ink)}td{padding:14px 8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}th.num{text-align:right}
.totals{margin:20px 0 0 auto;max-width:320px}.tot{display:flex;justify-content:space-between;padding:6px 8px;color:var(--soft);font-variant-numeric:tabular-nums}.tot.strong{color:var(--ink);font:700 20px var(--head);border-top:2px solid var(--ink);margin-top:6px;padding-top:12px}
.note{margin-top:28px;padding:14px 18px;border-left:4px solid var(--c2);background:#faf9fb;border-radius:0 12px 12px 0;color:var(--ink);overflow-wrap:anywhere}.note small{display:block;color:var(--soft);margin-bottom:2px}
.foot{margin-top:36px;padding-top:18px;border-top:1px solid var(--line);color:var(--soft);font-size:13px;overflow-wrap:anywhere}.foot b{color:var(--ink)}
@media (max-width:640px){.sheet{padding:28px 20px;border-radius:0}.head,.parties{display:block}.title{text-align:left;margin-top:18px}.party{margin-bottom:16px}}
@page{size:A4;margin:14mm}@media print{html,body{background:#fff}.bar{display:none}.sheet{max-width:none;margin:0;padding:0;box-shadow:none;border-radius:0}.sheet::before{position:static;display:block;margin-bottom:24px}}
</style></head><body><div class="bar"><span>${esc(doc.kind)} ${esc(doc.number)}</span><button id="save" type="button">Save as PDF</button></div>
<main class="sheet"><div class="head"><div class="brand">${doc.logo ? `<img src="${doc.logo}" alt="">` : ""}<div><b>${esc(doc.from.name)}</b>${k.tagline ? `<small>${esc(k.tagline)}</small>` : ""}</div></div>
<div class="title"><h1>${esc(doc.kind)}</h1><p>${esc(doc.number)}</p><span class="stamp">${esc(doc.stamp)}</span></div></div>
<div class="parties">${party("From", doc.from)}${party(doc.kind === "Receipt" ? "Paid by" : "Billed to", doc.to)}</div>
<div class="dates"><div><span>Issued</span>${esc(fmtDate(doc.issued))}</div>${doc.paid ? `<div><span>Paid</span>${esc(fmtDate(doc.paid))}</div>` : ""}<div><span>Status</span>${esc(doc.status)}</div></div>
<table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals">${totals}</div>${doc.note ? `<div class="note"><small>Note</small>${esc(doc.note)}</div>` : ""}
<div class="foot">${k.boilerplate ? `<p>${esc(k.boilerplate)}</p>` : ""}<p>Issued through <b>Galaxy Business</b> on GalaxySMP. Amounts are in in-game dollars.</p></div></main>
<script>${PRINT_SCRIPT}</script></body></html>`;
}
async function printResponse(doc, sql) {
  doc.logo = await logoData(sql, doc.kit.logoImage, doc.kit.logoKey);
  return new Response(renderPrint(doc), { headers: {
    "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": printCsp(await printScriptHash()), "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer", "Cache-Control": "private, no-store", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex" } });
}
const coParty = (name, ticker, owner) => ({ name: `${name}${ticker ? ` (${ticker})` : ""}`, lines: [owner ? `Founder: ${owner}` : ""] });
async function isRunnerOf(sql, xuid, companyIds) { return (await runnerXuids(sql, companyIds)).includes(xuid); }
async function invoiceDoc(request, env, params, receipt) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizprint:${who.user.id}`);
  const [i] = await sql`SELECT i.*, f.name AS fname, f.ticker AS fticker, f.owner_name AS fowner, t.name AS tname, t.ticker AS tticker, t.owner_name AS towner
                          FROM company_invoices i JOIN companies f ON f.id = i.from_id JOIN companies t ON t.id = i.to_id WHERE i.id = ${int(params.id)}`;
  // people who are not part of the invoice get the same answer as for one that does not exist
  if (!i || !(await isRunnerOf(sql, who.xuid, [Number(i.from_id), Number(i.to_id)]))) throw new HttpError(404, "That invoice doesn't exist.");
  const seller = await isRunnerOf(sql, who.xuid, [Number(i.from_id)]);
  if (receipt && i.status !== "paid") throw new HttpError(404, "There is no receipt yet. The invoice hasn't been paid.");
  const amount = Number(i.amount_cents), fee = Number(i.fee_cents || 0), paid = i.status === "paid";
  const num = String(Number(i.id)).padStart(6, "0");
  const totals = [["Subtotal", amount, false]];
  if (seller && paid && fee > 0) { totals.push(["Platform fee", -fee, false]); totals.push(["You receive", amount - fee, true]); } else totals.push([receipt || paid ? "Total paid" : "Total due", amount, true]);
  return printResponse({
    kind: receipt ? "Receipt" : "Invoice", number: `${receipt ? "RCT" : "INV"}-${num}`, status: paid ? "Paid" : i.status === "pending" ? "Awaiting payment" : String(i.status), stamp: paid ? "Paid" : i.status === "pending" ? "Due" : String(i.status),
    issued: i.created_at, paid: paid ? i.settled_at : null, from: coParty(i.fname, i.fticker, i.fowner), to: coParty(i.tname, i.tticker, i.towner),
    rows: [{ desc: i.note || "Invoice", qty: 1, unit: usd(amount), total: usd(amount) }], totals, note: "", kit: await getBrandKit(sql, i.from_id),
  }, sql);
}
// GET /api/biz/print/invoice/:id
export const printInvoice = (request, env, ctx, url, params) => invoiceDoc(request, env, params, false);
// GET /api/biz/print/receipt/:kind/:id   kind = invoice | sale | gig
export async function printReceipt(request, env, ctx, url, params) {
  if (params.kind === "invoice") return invoiceDoc(request, env, params, true);
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizprint:${who.user.id}`);
  const nope = () => new HttpError(404, "That receipt doesn't exist.");
  if (params.kind === "sale") {
    if (!(await has(sql, "biz_sales"))) throw nope();
    const [s] = await sql`SELECT s.*, c.name AS cname, c.ticker AS cticker, c.owner_name AS cowner FROM biz_sales s JOIN companies c ON c.id = s.company_id WHERE s.id = ${int(params.id)}`;
    if (!s || !(s.buyer_xuid === who.xuid || s.seller_xuid === who.xuid || (await isRunnerOf(sql, who.xuid, [Number(s.company_id)])))) throw nope();
    if (!s.paid_at) throw new HttpError(404, "There is no receipt yet. This sale hasn't been paid.");
    const qty = Math.max(1, int(s.qty)), unit = Number(s.unit_cents || 0), sub = Number(s.subtotal_cents ?? unit * qty), total = Number(s.total_cents);
    const totals = [["Subtotal", sub, false]];
    if (Number(s.coupon_cents) > 0) totals.push([s.coupon_code ? `Coupon ${s.coupon_code}` : "Coupon", -Number(s.coupon_cents), false]);
    if (Number(s.credit_cents) > 0) totals.push(["Gift card credit", -Number(s.credit_cents), false]);
    totals.push(["Total paid", total, true]);
    return printResponse({ kind: "Receipt", number: `SALE-${String(Number(s.id)).padStart(6, "0")}`, status: String(s.status || "Paid").replace(/^./, (x) => x.toUpperCase()), stamp: s.status === "refunded" ? "Refunded" : "Paid",
      issued: s.created_at, paid: s.paid_at, from: coParty(s.cname, s.cticker, s.cowner), to: { name: s.buyer_name, lines: [] },
      rows: [{ desc: s.product_name + (s.product_note ? ` · ${s.product_note}` : ""), qty, unit: usd(unit), total: usd(unit * qty) }], totals, note: "", kit: await getBrandKit(sql, s.company_id) }, sql);
  }
  if (params.kind === "gig") {
    if (!(await has(sql, "biz_gigs"))) throw nope();
    const [g] = await sql`SELECT * FROM biz_gigs WHERE id = ${int(params.id)}`;
    if (!g || (g.client_xuid !== who.xuid && g.freelancer_xuid !== who.xuid)) throw nope();
    if (g.status !== "completed") throw new HttpError(404, "There is no receipt yet. This gig isn't completed.");
    let rows = [];
    if (await has(sql, "biz_gig_milestones")) rows = await sql`SELECT title, amount_cents, state FROM biz_gig_milestones WHERE gig_id = ${Number(g.id)} AND state IN ('paid', 'released', 'settled', 'approved') ORDER BY pos`;
    if (!rows.length) rows = [{ title: g.title, amount_cents: g.budget_cents }];
    const total = rows.reduce((a, r) => a + Number(r.amount_cents || 0), 0);
    return printResponse({ kind: "Receipt", number: `GIG-${String(Number(g.id)).padStart(6, "0")}`, status: "Completed", stamp: "Paid", issued: g.created_at, paid: g.completed_at,
      from: { name: g.freelancer_name, lines: ["Freelancer"] }, to: { name: g.client_name, lines: ["Client"] },
      rows: rows.map((r) => ({ desc: r.title, qty: 1, unit: usd(r.amount_cents), total: usd(r.amount_cents) })), totals: [["Total", total, true]], note: g.title, kit: g.company_id ? await getBrandKit(sql, g.company_id) : normKit(null) }, sql);
  }
  throw nope();
}

// ================================================================== 8: mentors
const ordinary = (r) => ({ id: Number(r.id), mentor: { xuid: r.mentor_xuid, name: r.mentor_name }, apprentice: { xuid: r.apprentice_xuid, name: r.apprentice_name }, topic: r.topic, message: r.message,
  status: r.status, slots: Array.isArray(r.slots) ? r.slots : [], chosenAt: iso(r.chosen_at), at: iso(r.created_at), rating: r.rating === undefined || r.rating === null ? null : Number(r.rating) });
async function mentorRatings(sql, xuids) {
  if (!xuids.length) return new Map();
  const rows = await sql`SELECT mentor_xuid, count(*)::int AS n, avg(rating)::numeric(3,2) AS avg FROM biz_mentor_ratings WHERE mentor_xuid = ANY(${xuids}::text[]) GROUP BY mentor_xuid`;
  return new Map(rows.map((r) => [r.mentor_xuid, { n: r.n, avg: Number(r.avg) }]));
}
// GET /api/biz/mentors?topic=&q=
export async function mentorList(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const topic = normTag(url.searchParams.get("topic")), q = String(url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 40);
  const rows = await sql`SELECT * FROM biz_mentors WHERE active AND xuid <> ${who.xuid || ""}
                          AND (${topic}::text = '' OR topics @> to_jsonb(${topic}::text)) AND (${q}::text = '' OR lower(name) LIKE ${"%" + q.replace(/[%_]/g, "") + "%"} OR lower(blurb) LIKE ${"%" + q.replace(/[%_]/g, "") + "%"})
                          ORDER BY updated_at DESC LIMIT 60`;
  const rat = await mentorRatings(sql, rows.map((r) => r.xuid));
  const open = await sql`SELECT mentor_xuid, count(*)::int AS n FROM biz_mentor_requests WHERE mentor_xuid = ANY(${rows.map((r) => r.xuid)}::text[]) AND status IN ('pending', 'offered', 'scheduled') GROUP BY mentor_xuid`;
  const busy = new Map(open.map((r) => [r.mentor_xuid, r.n]));
  const tops = await sql`SELECT t AS topic, count(*)::int AS n FROM biz_mentors, jsonb_array_elements_text(topics) t WHERE active GROUP BY t ORDER BY n DESC, t LIMIT 16`;
  return json({ ok: true, linked: Boolean(who.xuid), topics: tops.map((t) => t.topic), mentors: rows.map((r) => ({ xuid: r.xuid, name: r.name, topics: r.topics, blurb: r.blurb, availability: r.availability, rating: rat.get(r.xuid) || null, full: (busy.get(r.xuid) || 0) >= MAX_MENTOR_OPEN })) });
}
// GET /api/biz/mentors/me
export async function mentorMe(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const [p] = await sql`SELECT * FROM biz_mentors WHERE xuid = ${who.xuid}`;
  const reqs = await sql`SELECT r.*, g.rating FROM biz_mentor_requests r LEFT JOIN biz_mentor_ratings g ON g.request_id = r.id
                          WHERE (r.mentor_xuid = ${who.xuid} OR r.apprentice_xuid = ${who.xuid}) AND r.updated_at > now() - interval '90 days' ORDER BY r.id DESC LIMIT 60`;
  const rat = (await mentorRatings(sql, [who.xuid])).get(who.xuid) || null;
  return json({ ok: true, xuid: who.xuid, profile: p ? { topics: p.topics, blurb: p.blurb, availability: p.availability, active: p.active } : null, rating: rat,
    asMentor: reqs.filter((r) => r.mentor_xuid === who.xuid).map(ordinary), asApprentice: reqs.filter((r) => r.apprentice_xuid === who.xuid).map(ordinary),
    limits: { topics: MAX_MENTOR_TOPICS, open: MAX_OPEN_REQUESTS, perDay: MAX_REQUESTS_PER_DAY } });
}
// POST /api/biz/mentors/profile { topics[], blurb, availability, active }
export async function mentorProfile(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizmentor:${who.user.id}`);
  const body = await readJson(request);
  if (body.active === false && !body.topics) { await sql`UPDATE biz_mentors SET active = false, updated_at = now() WHERE xuid = ${who.xuid}`; return json({ ok: true, message: "You're hidden from the mentor list." }); }
  const topics = await tagList(sql, body.topics, MAX_MENTOR_TOPICS, "Topics");
  if (!topics.length) throw new HttpError(400, "Add at least one topic you can help with.");
  const blurb = await onlyText(sql, body.blurb, 200, "About you"), avail = await onlyText(sql, body.availability, 80, "Availability");
  await sql`INSERT INTO biz_mentors (xuid, name, topics, blurb, availability, active, updated_at) VALUES (${who.xuid}::text, ${who.name}::text, ${JSON.stringify(topics)}::jsonb, ${blurb}::text, ${avail}::text, ${body.active !== false}::boolean, now())
            ON CONFLICT (xuid) DO UPDATE SET name = EXCLUDED.name, topics = EXCLUDED.topics, blurb = EXCLUDED.blurb, availability = EXCLUDED.availability, active = EXCLUDED.active, updated_at = now()`;
  return json({ ok: true, message: body.active === false ? "Saved. You're hidden from the mentor list." : "You're listed as a mentor." });
}
// POST /api/biz/mentors/request { mentor, topic, message }
export async function mentorRequest(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizmentorreq:${who.user.id}`);
  const body = await readJson(request);
  const [m] = await sql`SELECT * FROM biz_mentors WHERE xuid = ${String(body.mentor || "")} AND active`;
  if (!m) throw new HttpError(404, "That mentor isn't taking requests.");
  if (m.xuid === who.xuid) throw new HttpError(400, "You can't ask yourself.");
  const topic = normTag(body.topic) || (m.topics[0] || ""), message = await clean(sql, body.message, 300, "Message");
  if (message.length < 5) throw new HttpError(400, "Tell the mentor what you'd like to talk about.");
  // all the caps are checked in the same statement that inserts, so two quick taps can't slip past them
  const done = await sql`INSERT INTO biz_mentor_requests (mentor_xuid, mentor_name, apprentice_xuid, apprentice_name, topic, message)
    SELECT ${m.xuid}::text, ${m.name}::text, ${who.xuid}::text, ${who.name}::text, ${topic}::text, ${message}::text
     WHERE (SELECT count(*) FROM biz_mentor_requests WHERE apprentice_xuid = ${who.xuid} AND status IN ('pending', 'offered', 'scheduled')) < ${MAX_OPEN_REQUESTS}
       AND (SELECT count(*) FROM biz_mentor_requests WHERE apprentice_xuid = ${who.xuid} AND created_at > now() - interval '24 hours') < ${MAX_REQUESTS_PER_DAY}
       AND NOT EXISTS (SELECT 1 FROM biz_mentor_requests WHERE apprentice_xuid = ${who.xuid} AND mentor_xuid = ${m.xuid} AND status IN ('pending', 'offered', 'scheduled'))
       AND (SELECT count(*) FROM biz_mentor_requests WHERE mentor_xuid = ${m.xuid} AND status IN ('pending', 'offered', 'scheduled')) < ${MAX_MENTOR_OPEN}
    RETURNING id`;
  if (!done.length) {
    const [a] = await sql`SELECT count(*) FILTER (WHERE status IN ('pending', 'offered', 'scheduled'))::int AS open, count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS day,
                                 count(*) FILTER (WHERE mentor_xuid = ${m.xuid} AND status IN ('pending', 'offered', 'scheduled'))::int AS same FROM biz_mentor_requests WHERE apprentice_xuid = ${who.xuid}`;
    if (a.same) throw new HttpError(409, "You already have a chat open with this mentor.");
    if (a.open >= MAX_OPEN_REQUESTS) throw new HttpError(429, `You can have ${MAX_OPEN_REQUESTS} chats open at a time. Finish or cancel one first.`);
    if (a.day >= MAX_REQUESTS_PER_DAY) throw new HttpError(429, `You can ask for ${MAX_REQUESTS_PER_DAY} chats a day. Try again tomorrow.`);
    throw new HttpError(409, "This mentor is fully booked right now. Try another mentor.");
  }
  await tell(env, sql, [m.xuid], "A new mentor request", `${who.name} would like a 20-minute chat${topic ? ` about ${topic}` : ""}.`, `biz-mentor-${m.xuid}`);
  return json({ ok: true, message: `Request sent to ${m.name}. You'll be told when they answer.` });
}
async function myReq(sql, id) { const [r] = await sql`SELECT * FROM biz_mentor_requests WHERE id = ${int(id)}`; if (!r) throw new HttpError(404, "That request doesn't exist."); return r; }
// POST /api/biz/mentors/requests/:id/respond { accept, slots: [iso x1-3] }
export async function mentorRespond(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const r = await myReq(sql, params.id);
  if (r.mentor_xuid !== who.xuid) throw new HttpError(403, "That request isn't for you.");
  if (!body.accept) {
    const d = await sql`UPDATE biz_mentor_requests SET status = 'declined', updated_at = now() WHERE id = ${Number(r.id)} AND mentor_xuid = ${who.xuid} AND status = 'pending' RETURNING id`;
    if (!d.length) throw new HttpError(409, "That request was already answered.");
    await tell(env, sql, [r.apprentice_xuid], "Mentor request answered", `${who.name} can't chat right now. Try another mentor.`, `biz-mentor-r${r.id}`);
    return json({ ok: true, message: "Declined. They'll be told kindly." });
  }
  const slots = [...new Set((Array.isArray(body.slots) ? body.slots : []).map((s) => { const t = new Date(s); return Number.isNaN(t.getTime()) ? null : t; }).filter(Boolean).map((t) => t.getTime()))].sort((a, b) => a - b);
  if (!slots.length || slots.length > 3) throw new HttpError(400, "Propose 1 to 3 times that work for you.");
  if (slots.some((t) => t < Date.now() + 30 * 60_000 || t > Date.now() + 21 * DAY)) throw new HttpError(400, "Times must be at least 30 minutes from now and within the next 3 weeks.");
  const list = slots.map((t) => new Date(t).toISOString());
  const d = await sql`UPDATE biz_mentor_requests SET status = 'offered', slots = ${JSON.stringify(list)}::jsonb, updated_at = now() WHERE id = ${Number(r.id)} AND mentor_xuid = ${who.xuid} AND status = 'pending' RETURNING id`;
  if (!d.length) throw new HttpError(409, "That request was already answered.");
  await tell(env, sql, [r.apprentice_xuid], "Your mentor picked some times", `${who.name} accepted. Choose a time for your 20-minute chat.`, `biz-mentor-r${r.id}`);
  return json({ ok: true, message: "Accepted. Your apprentice will choose one of the times." });
}
// POST /api/biz/mentors/requests/:id/pick { slot }
export async function mentorPick(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const r = await myReq(sql, params.id);
  if (r.apprentice_xuid !== who.xuid) throw new HttpError(403, "That request isn't yours.");
  const t = new Date(body.slot);
  const slot = Number.isNaN(t.getTime()) ? "" : t.toISOString();
  const d = await sql`UPDATE biz_mentor_requests SET status = 'scheduled', chosen_at = ${slot}::timestamptz, updated_at = now()
                       WHERE id = ${Number(r.id)} AND apprentice_xuid = ${who.xuid} AND status = 'offered' AND slots @> ${JSON.stringify([slot])}::jsonb AND ${slot}::timestamptz > now() RETURNING id`;
  if (!d.length) throw new HttpError(409, "That time isn't available any more. Ask your mentor for new times.");
  await tell(env, sql, [r.mentor_xuid], "Chat booked", `${who.name} chose a time for your chat.`, `biz-mentor-r${r.id}`);
  return json({ ok: true, message: "Booked. Find each other in the game or by direct message at that time." });
}
// POST /api/biz/mentors/requests/:id/cancel   |   .../done
export async function mentorCancel(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const r = await myReq(sql, params.id);
  if (![r.mentor_xuid, r.apprentice_xuid].includes(who.xuid)) throw new HttpError(403, "That request isn't yours.");
  const d = await sql`UPDATE biz_mentor_requests SET status = 'cancelled', updated_at = now() WHERE id = ${Number(r.id)} AND status IN ('pending', 'offered', 'scheduled') RETURNING id`;
  if (!d.length) throw new HttpError(409, "That chat is already finished.");
  await tell(env, sql, [who.xuid === r.mentor_xuid ? r.apprentice_xuid : r.mentor_xuid], "A chat was cancelled", `${who.name} cancelled the chat.`, `biz-mentor-r${r.id}`);
  return json({ ok: true, message: "Cancelled." });
}
export async function mentorDone(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const r = await myReq(sql, params.id);
  if (![r.mentor_xuid, r.apprentice_xuid].includes(who.xuid)) throw new HttpError(403, "That request isn't yours.");
  const d = await sql`UPDATE biz_mentor_requests SET status = 'done', updated_at = now() WHERE id = ${Number(r.id)} AND status = 'scheduled' AND chosen_at <= now() RETURNING id`;
  if (!d.length) throw new HttpError(409, "You can mark a chat as done once its time has come.");
  if (who.xuid === r.mentor_xuid) await tell(env, sql, [r.apprentice_xuid], "How was your chat?", `Rate your chat with ${r.mentor_name} to help others.`, `biz-mentor-r${r.id}`);
  return json({ ok: true, message: "Marked as done." });
}
// POST /api/biz/mentors/requests/:id/rate { rating, body }   (the apprentice, once)
export async function mentorRate(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const r = await myReq(sql, params.id);
  if (r.apprentice_xuid !== who.xuid) throw new HttpError(403, "Only the person who asked for the chat can rate it.");
  const rating = int(body.rating);
  if (rating < 1 || rating > 5) throw new HttpError(400, "Choose 1 to 5 stars.");
  const text = await onlyText(sql, body.body, 200, "Comment");
  const d = await sql`INSERT INTO biz_mentor_ratings (request_id, mentor_xuid, rating, body) SELECT ${Number(r.id)}::bigint, ${r.mentor_xuid}::text, ${rating}::int, ${text}::text
                       WHERE EXISTS (SELECT 1 FROM biz_mentor_requests WHERE id = ${Number(r.id)} AND status = 'done' AND apprentice_xuid = ${who.xuid}) ON CONFLICT DO NOTHING RETURNING request_id`;
  if (!d.length) throw new HttpError(409, r.status === "done" ? "You already rated this chat." : "You can rate a chat after it's marked as done.");
  return json({ ok: true, message: "Thanks for rating your mentor." });
}

// ================================================================== 9: co-founder finder
export const CF_ROLES = ["Builder", "Designer", "Marketer", "Finance", "Operator", "Developer", "Writer", "Sales"];
export const CF_COMMITMENT = ["a few hours a week", "part-time", "full-time", "weekends"];
// GET /api/biz/cofounders?role=&commitment=&skill=&q=
export async function cofList(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const role = CF_ROLES.includes(url.searchParams.get("role")) ? url.searchParams.get("role") : "", commit = CF_COMMITMENT.includes(url.searchParams.get("commitment")) ? url.searchParams.get("commitment") : "";
  const skill = normTag(url.searchParams.get("skill")), q = String(url.searchParams.get("q") || "").trim().toLowerCase().replace(/[%_]/g, "").slice(0, 40);
  const rows = await sql`SELECT * FROM biz_cofounders WHERE active AND xuid <> ${who.xuid || ""}
      AND (${role}::text = '' OR roles @> to_jsonb(${role}::text)) AND (${commit}::text = '' OR commitment = ${commit}) AND (${skill}::text = '' OR skills @> to_jsonb(${skill}::text))
      AND (${q}::text = '' OR lower(name) LIKE ${"%" + q + "%"} OR lower(bring) LIKE ${"%" + q + "%"} OR lower(looking) LIKE ${"%" + q + "%"})
      ORDER BY updated_at DESC LIMIT 60`;
  return json({ ok: true, linked: Boolean(who.xuid), roles: CF_ROLES, commitments: CF_COMMITMENT,
    people: rows.map((r) => ({ xuid: r.xuid, name: r.name, bring: r.bring, looking: r.looking, roles: r.roles, skills: r.skills, commitment: r.commitment, at: iso(r.updated_at) })) });
}
// GET /api/biz/cofounders/me
export async function cofMe(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const [p] = await sql`SELECT * FROM biz_cofounders WHERE xuid = ${who.xuid}`;
  const hellos = await sql`SELECT id, from_xuid, from_name, body, created_at FROM biz_cofounder_hellos WHERE to_xuid = ${who.xuid} AND NOT dismissed ORDER BY id DESC LIMIT 30`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_cofounder_hellos WHERE from_xuid = ${who.xuid} AND created_at > now() - interval '24 hours'`;
  return json({ ok: true, profile: p ? { bring: p.bring, looking: p.looking, roles: p.roles, skills: p.skills, commitment: p.commitment, active: p.active } : null,
    hellos: hellos.map((x) => ({ id: Number(x.id), xuid: x.from_xuid, name: x.from_name, body: x.body, at: iso(x.created_at) })), sentToday: n, perDay: MAX_HELLOS_PER_DAY });
}
// POST /api/biz/cofounders/profile { bring, looking, roles[], skills[], commitment, active }
export async function cofSave(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizcof:${who.user.id}`);
  const body = await readJson(request);
  if (body.active === false && body.bring === undefined) { await sql`UPDATE biz_cofounders SET active = false, updated_at = now() WHERE xuid = ${who.xuid}`; return json({ ok: true, message: "Your card is hidden." }); }
  const bring = await clean(sql, body.bring, 300, "What you bring"), looking = await clean(sql, body.looking, 300, "What you're looking for");
  if (bring.length < 10 || looking.length < 10) throw new HttpError(400, "Write a sentence or two for both boxes so people know who you are.");
  const roles = [...new Set((Array.isArray(body.roles) ? body.roles : []).filter((r) => CF_ROLES.includes(r)))].slice(0, 4);
  if (!roles.length) throw new HttpError(400, "Pick at least one role.");
  const skills = await tagList(sql, body.skills, 8, "Skills");
  const commit = CF_COMMITMENT.includes(body.commitment) ? body.commitment : "part-time";
  await sql`INSERT INTO biz_cofounders (xuid, name, bring, looking, roles, skills, commitment, active, updated_at) VALUES (${who.xuid}::text, ${who.name}::text, ${bring}::text, ${looking}::text, ${JSON.stringify(roles)}::jsonb, ${JSON.stringify(skills)}::jsonb, ${commit}::text, ${body.active !== false}::boolean, now())
            ON CONFLICT (xuid) DO UPDATE SET name = EXCLUDED.name, bring = EXCLUDED.bring, looking = EXCLUDED.looking, roles = EXCLUDED.roles, skills = EXCLUDED.skills, commitment = EXCLUDED.commitment, active = EXCLUDED.active, updated_at = now()`;
  return json({ ok: true, message: "Your co-founder card is live." });
}
// POST /api/biz/cofounders/:xuid/hello { body }
export async function cofHello(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizhello:${who.user.id}`);
  const to = String(params.xuid || "");
  if (to === who.xuid) throw new HttpError(400, "That's your own card.");
  const [mine] = await sql`SELECT 1 AS x FROM biz_cofounders WHERE xuid = ${who.xuid} AND active`;
  if (!mine) throw new HttpError(400, "Make your own co-founder card first, so they know who is saying hi.");
  const [t] = await sql`SELECT xuid, name FROM biz_cofounders WHERE xuid = ${to} AND active`;
  if (!t) throw new HttpError(404, "That card isn't available.");
  const text = await clean(sql, (await readJson(request)).body, 200, "Message");
  if (text.length < 5) throw new HttpError(400, "Write a short hello (at least a few words).");
  const done = await sql`INSERT INTO biz_cofounder_hellos (from_xuid, from_name, to_xuid, body)
    SELECT ${who.xuid}::text, ${who.name}::text, ${to}::text, ${text}::text
     WHERE (SELECT count(*) FROM biz_cofounder_hellos WHERE from_xuid = ${who.xuid} AND created_at > now() - interval '24 hours') < ${MAX_HELLOS_PER_DAY}
       AND NOT EXISTS (SELECT 1 FROM biz_cofounder_hellos WHERE from_xuid = ${who.xuid} AND to_xuid = ${to} AND created_at > now() - ${HELLO_REPEAT_DAYS}::int * interval '1 day')
    RETURNING id`;
  if (!done.length) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_cofounder_hellos WHERE from_xuid = ${who.xuid} AND created_at > now() - interval '24 hours'`;
    if (n >= MAX_HELLOS_PER_DAY) throw new HttpError(429, `You can say hi to ${MAX_HELLOS_PER_DAY} people a day. Try again tomorrow.`);
    throw new HttpError(409, `You already said hi to ${t.name} this week. Give them time to answer.`);
  }
  await tell(env, sql, [to], "Someone said hi", `${who.name} read your co-founder card and said hi.`, `biz-cof-${to}`);
  return json({ ok: true, message: `Your hello is on its way to ${t.name}.` });
}
// POST /api/biz/cofounders/hellos/:id/dismiss
export async function cofDismiss(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await sql`UPDATE biz_cofounder_hellos SET dismissed = true WHERE id = ${int(params.id)} AND to_xuid = ${who.xuid}`;
  return json({ ok: true });
}

// ================================================================== 10: hiring fairs
const fairState = (f, now = Date.now()) => (f.state === "cancelled" ? "cancelled" : new Date(f.ends_at).getTime() <= now ? "ended" : new Date(f.starts_at).getTime() <= now ? "live" : "scheduled");
const fairShape = (f) => ({ id: Number(f.id), title: f.title, blurb: f.blurb, startsAt: iso(f.starts_at), endsAt: iso(f.ends_at), state: fairState(f) });
// GET /api/biz/fairs   (current and upcoming, plus the ids of companies taking part in a live one)
export async function fairList(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`SELECT * FROM biz_fairs WHERE state <> 'cancelled' AND ends_at > now() - interval '7 days' ORDER BY starts_at LIMIT 12`;
  const fairs = rows.map(fairShape);
  const live = fairs.find((f) => f.state === "live");
  const ids = live ? (await sql`SELECT company_id FROM biz_fair_entries WHERE fair_id = ${live.id}`).map((r) => Number(r.company_id)) : [];
  return json({ ok: true, fairs, liveCompanyIds: ids, canManage: can(who.user, "manage_economy") });
}
// GET /api/biz/fairs/:id
export async function fairView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const [f] = await sql`SELECT * FROM biz_fairs WHERE id = ${int(params.id)}`;
  if (!f || (f.state === "cancelled" && !can(who.user, "manage_economy"))) throw new HttpError(404, "That fair doesn't exist.");
  const entries = await sql`SELECT e.company_id, e.job_ids, e.pitch, c.name, c.ticker, c.emoji, c.industry FROM biz_fair_entries e JOIN companies c ON c.id = e.company_id AND c.status = 'active' AND c.visibility = 'public'
                             WHERE e.fair_id = ${Number(f.id)} ORDER BY e.created_at LIMIT ${MAX_FAIR_ENTRIES}`;
  const jobIds = [...new Set(entries.flatMap((e) => e.job_ids || []).map(Number))];
  const jobs = jobIds.length ? await sql`SELECT id, company_id, title, wage_cents FROM company_jobs WHERE id = ANY(${jobIds}::bigint[]) AND open` : [];
  const [tc] = await sql`SELECT count(*)::int AS n FROM biz_fair_talent WHERE fair_id = ${Number(f.id)}`;
  const talent = await sql`SELECT xuid, name FROM biz_fair_talent WHERE fair_id = ${Number(f.id)} ORDER BY created_at DESC LIMIT 12`;
  const [joined] = who.xuid ? await sql`SELECT 1 AS x FROM biz_fair_talent WHERE fair_id = ${Number(f.id)} AND xuid = ${who.xuid}` : [];
  const mineCos = who.xuid ? await sql`SELECT id, name, ticker FROM companies WHERE status = 'active' AND visibility = 'public' AND (owner_xuid = ${who.xuid} OR id IN (SELECT company_id FROM company_members WHERE xuid = ${who.xuid} AND role = 'cofounder')) ORDER BY name LIMIT 10` : [];
  const open = mineCos.length ? await sql`SELECT id, company_id, title FROM company_jobs WHERE company_id = ANY(${mineCos.map((c) => Number(c.id))}::bigint[]) AND open ORDER BY id DESC LIMIT 60` : [];
  const inFair = new Map(entries.map((e) => [Number(e.company_id), e]));
  return json({
    ok: true, fair: fairShape(f), talentCount: tc.n, talent: talent.map((t) => ({ xuid: t.xuid, name: t.name })), talentJoined: Boolean(joined), linked: Boolean(who.xuid),
    participants: entries.map((e) => ({ companyId: Number(e.company_id), name: e.name, ticker: e.ticker, emoji: e.emoji || "", industry: e.industry, pitch: e.pitch,
      roles: jobs.filter((j) => Number(j.company_id) === Number(e.company_id) && (e.job_ids || []).map(Number).includes(Number(j.id))).map((j) => ({ id: Number(j.id), title: j.title, wage: Number(j.wage_cents) })) })),
    mine: mineCos.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, joined: inFair.has(Number(c.id)), pitch: inFair.get(Number(c.id))?.pitch || "", jobIds: (inFair.get(Number(c.id))?.job_ids || []).map(Number),
      jobs: open.filter((j) => Number(j.company_id) === Number(c.id)).map((j) => ({ id: Number(j.id), title: j.title })) })),
    canManage: can(who.user, "manage_economy"), maxJobs: MAX_FAIR_JOBS,
  });
}
// POST /api/biz/fairs { title, blurb, startsAt, endsAt }   (staff)
export async function fairCreate(request, env) {
  const user = await staffOnly(request, env);
  const sql = getDb(env);
  const body = await readJson(request);
  const title = await clean(sql, body.title, 60, "Title"), blurb = await onlyText(sql, body.blurb, 200, "Description");
  if (title.length < 3) throw new HttpError(400, "Give the fair a title.");
  const s = new Date(body.startsAt), e = new Date(body.endsAt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) throw new HttpError(400, "Choose a start and an end time.");
  if (e <= s || e - s < 3_600_000) throw new HttpError(400, "A fair lasts at least one hour.");
  if (e - s > MAX_FAIR_DAYS * DAY) throw new HttpError(400, `A fair can last at most ${MAX_FAIR_DAYS} days.`);
  if (e < new Date() || s > new Date(Date.now() + 180 * DAY)) throw new HttpError(400, "A fair must be in the next 6 months.");
  const done = await sql`INSERT INTO biz_fairs (title, blurb, starts_at, ends_at, created_by) SELECT ${title}::text, ${blurb}::text, ${s.toISOString()}::timestamptz, ${e.toISOString()}::timestamptz, ${user.id}::bigint
                          WHERE (SELECT count(*) FROM biz_fairs WHERE state IN ('scheduled', 'live') AND ends_at > now()) < ${MAX_LIVE_FAIRS} RETURNING id`;
  if (!done.length) throw new HttpError(400, `There are already ${MAX_LIVE_FAIRS} fairs planned. Cancel one first.`);
  await audit(sql, user.id, "biz.fair.create", { id: Number(done[0].id), title, startsAt: s.toISOString(), endsAt: e.toISOString() });
  return json({ ok: true, id: Number(done[0].id), message: "Hiring fair scheduled." });
}
// POST /api/biz/fairs/:id/cancel   (staff)
export async function fairCancel(request, env, ctx, url, params) {
  const user = await staffOnly(request, env);
  const sql = getDb(env);
  const d = await sql`UPDATE biz_fairs SET state = 'cancelled' WHERE id = ${int(params.id)} AND state <> 'cancelled' RETURNING id, title`;
  if (!d.length) throw new HttpError(404, "That fair doesn't exist or is already cancelled.");
  await audit(sql, user.id, "biz.fair.cancel", { id: Number(d[0].id), title: d[0].title });
  return json({ ok: true, message: "Fair cancelled." });
}
async function openFair(sql, id) {
  const [f] = await sql`SELECT * FROM biz_fairs WHERE id = ${int(id)}`;
  if (!f || f.state === "cancelled") throw new HttpError(404, "That fair doesn't exist.");
  if (fairState(f) === "ended") throw new HttpError(409, "That fair is over.");
  return f;
}
// POST /api/biz/fairs/:id/join { companyId, jobIds[], pitch }   (Founder / Co-Founder; sending it again edits the entry)
export async function fairJoin(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizfair:${who.user.id}`);
  const body = await readJson(request);
  const f = await openFair(sql, params.id);
  const { c } = await runner(sql, who, body.companyId, false);
  if (c.visibility !== "public") throw new HttpError(400, "Only public companies can join a hiring fair.");
  const want = [...new Set((Array.isArray(body.jobIds) ? body.jobIds : []).map(int).filter(Boolean))].slice(0, MAX_FAIR_JOBS);
  const ok = want.length ? (await sql`SELECT id FROM company_jobs WHERE company_id = ${Number(c.id)} AND open AND id = ANY(${want}::bigint[])`).map((r) => Number(r.id)) : [];
  if (!ok.length) throw new HttpError(400, "Pick at least one of your open roles to feature. Post a job first if you have none.");
  const pitch = await onlyText(sql, body.pitch, 140, "Pitch");
  const done = await sql`INSERT INTO biz_fair_entries (fair_id, company_id, job_ids, pitch) SELECT ${Number(f.id)}::bigint, ${Number(c.id)}::bigint, ${JSON.stringify(ok)}::jsonb, ${pitch}::text
                          WHERE (SELECT count(*) FROM biz_fair_entries WHERE fair_id = ${Number(f.id)}) < ${MAX_FAIR_ENTRIES} OR EXISTS (SELECT 1 FROM biz_fair_entries WHERE fair_id = ${Number(f.id)} AND company_id = ${Number(c.id)})
                          ON CONFLICT (fair_id, company_id) DO UPDATE SET job_ids = EXCLUDED.job_ids, pitch = EXCLUDED.pitch RETURNING company_id`;
  if (!done.length) throw new HttpError(409, "This fair is full.");
  return json({ ok: true, message: `${c.name} is in the fair with ${ok.length} role${ok.length === 1 ? "" : "s"}.` });
}
// POST /api/biz/fairs/:id/leave { companyId }
export async function fairLeave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const { c } = await runner(sql, who, body.companyId, false);
  await sql`DELETE FROM biz_fair_entries WHERE fair_id = ${int(params.id)} AND company_id = ${Number(c.id)}`;
  return json({ ok: true, message: "Removed from the fair." });
}
// POST /api/biz/fairs/:id/talent { join }
export async function fairTalent(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const body = await readJson(request);
  const f = await openFair(sql, params.id);
  if (body.join === false) { await sql`DELETE FROM biz_fair_talent WHERE fair_id = ${Number(f.id)} AND xuid = ${who.xuid}`; return json({ ok: true, message: "You left the fair." }); }
  await sql`INSERT INTO biz_fair_talent (fair_id, xuid, name) VALUES (${Number(f.id)}::bigint, ${who.xuid}::text, ${who.name}::text) ON CONFLICT DO NOTHING`;
  return json({ ok: true, message: "You're in. You get a Fair badge while it runs." });
}
// Moves fairs along: starts them, ends them, and tells the people taking part exactly once (each change is one guarded statement).
async function fairTick(env, sql) {
  const started = await sql`UPDATE biz_fairs SET state = 'live' WHERE state = 'scheduled' AND starts_at <= now() AND ends_at > now() RETURNING id, title`;
  const ended = await sql`UPDATE biz_fairs SET state = 'ended' WHERE state IN ('scheduled', 'live') AND ends_at <= now() RETURNING id, title, starts_at`;
  const who = async (id) => [...(await runnerXuids(sql, (await sql`SELECT company_id FROM biz_fair_entries WHERE fair_id = ${Number(id)}`).map((r) => Number(r.company_id)))), ...(await sql`SELECT xuid FROM biz_fair_talent WHERE fair_id = ${Number(id)}`).map((r) => r.xuid)];
  for (const f of started) await tell(env, sql, await who(f.id), "The hiring fair has started", `${f.title} is live now. Talent and open roles are on the fair page.`, `biz-fair-${f.id}`);
  for (const f of ended) if (new Date(f.starts_at) < new Date()) await tell(env, sql, await who(f.id), "The hiring fair has ended", `${f.title} is over. Thanks for taking part.`, `biz-fair-end-${f.id}`);
  return { started: started.length, ended: ended.length };
}

// ================================================================== 11: trending skills
export function normSkill(s) {
  const t = String(s || "").toLowerCase().replace(/[^a-z0-9 +#.\-]/g, "").replace(/\s+/g, " ").trim();
  return t.length >= 2 && t.length <= 30 ? t : "";
}
// age 0 = the last 7 days, age 1 = the 7 days before that, and so on. rows: [{ skill, age, n }]
export function rankSkills(rows, weeks = TRENDING_WEEKS, top = TRENDING_TOP) {
  const m = new Map();
  for (const r of rows) {
    const k = normSkill(r.skill), age = int(r.age);
    if (!k || age < 0 || age >= weeks) continue;
    if (!m.has(k)) m.set(k, new Array(weeks).fill(0));
    m.get(k)[age] += int(r.n);
  }
  const list = [...m.entries()].map(([skill, a]) => ({ skill, n: a[0], prev: a[1], total: a.reduce((x, y) => x + y, 0), spark: [...a].reverse() }));
  const order = (key) => [...list].filter((x) => x[key] > 0).sort((a, b) => b[key] - a[key] || b.total - a.total || a.skill.localeCompare(b.skill));
  const prevRank = new Map(order("prev").map((x, i) => [x.skill, i + 1]));
  return order("n").slice(0, top).map((x, i) => ({ skill: x.skill, rank: i + 1, prevRank: prevRank.get(x.skill) ?? null, n: x.n, prevN: x.prev, spark: x.spark }));
}
async function trendingRows(sql) {
  const parts = [];
  const age = (col) => `floor(extract(epoch FROM (now() - ${col})) / 604800)::int`;
  const arr = (col) => `CASE WHEN jsonb_typeof(${col}) = 'array' THEN ${col} ELSE '[]'::jsonb END`;
  const win = (col) => `${col} > now() - interval '${TRENDING_WEEKS * 7} days'`;
  const pc = await colsOf(sql, "biz_projects");
  if (pc?.has("skills")) parts.push(`SELECT lower(trim(s)) AS skill, ${age("p.created_at")} AS age FROM biz_projects p, jsonb_array_elements_text(${arr("p.skills")}) s WHERE ${win("p.created_at")} AND p.visibility = 'public'`);
  if (pc?.has("skills") && (await has(sql, "biz_gig_proposals"))) parts.push(`SELECT lower(trim(s)) AS skill, ${age("pr.created_at")} AS age FROM biz_gig_proposals pr JOIN biz_projects p ON p.id = pr.project_id, jsonb_array_elements_text(${arr("p.skills")}) s WHERE ${win("pr.created_at")}`);
  const tc = await colsOf(sql, "biz_talent");
  if (tc?.has("skills")) {
    const col = tc.has("updated_at") ? "coalesce(t.updated_at, t.created_at)" : "t.created_at";
    parts.push(`SELECT lower(trim(s)) AS skill, ${age(col)} AS age FROM biz_talent t, unnest(t.skills) s WHERE ${win(col)}${tc.has("hidden") ? " AND NOT t.hidden" : ""}${tc.has("listed") ? " AND t.listed" : ""}`);
  }
  if (!parts.length) return [];
  return sql.query(`SELECT skill, age, count(*)::int AS n FROM (${parts.join(" UNION ALL ")}) q WHERE skill <> '' GROUP BY skill, age LIMIT 20000`, []);
}
export async function refreshTrending(sql) {
  const ranked = rankSkills(await trendingRows(sql));
  const keep = ranked.map((r) => r.skill);
  await sql`DELETE FROM biz_trending WHERE NOT (skill = ANY(${keep}::text[]))`;
  for (const r of ranked) {
    await sql`INSERT INTO biz_trending (skill, rank, prev_rank, n, prev_n, spark, updated_at) VALUES (${r.skill}::text, ${r.rank}::int, ${r.prevRank}::int, ${r.n}::int, ${r.prevN}::int, ${JSON.stringify(r.spark)}::jsonb, now())
              ON CONFLICT (skill) DO UPDATE SET rank = EXCLUDED.rank, prev_rank = EXCLUDED.prev_rank, n = EXCLUDED.n, prev_n = EXCLUDED.prev_n, spark = EXCLUDED.spark, updated_at = now()`;
  }
  return ranked.length;
}
// GET /api/biz/trending
export async function trendingView(request, env) {
  const sql = getDb(env);
  await me(request, env, sql);
  const [any] = await sql`SELECT 1 AS x FROM biz_trending LIMIT 1`;
  if (!any && (await claim(sql, "trending-lazy", 10))) await refreshTrending(sql).catch((e) => console.error("trending failed", e));
  const rows = await sql`SELECT * FROM biz_trending ORDER BY rank LIMIT ${TRENDING_TOP}`;
  return json({ ok: true, updatedAt: rows[0] ? iso(rows[0].updated_at) : null,
    skills: rows.map((r) => ({ skill: r.skill, rank: r.rank, prevRank: r.prev_rank, n: r.n, prevN: r.prev_n, spark: r.spark, move: r.prev_rank === null ? "new" : r.prev_rank > r.rank ? "up" : r.prev_rank < r.rank ? "down" : "same" })) });
}

// ================================================================== cron + routes
async function safe(label, f) { try { return await f(); } catch (e) { console.error(`biztrust ${label} failed`, e); return null; } }
// Called every 5 minutes. Safe to run twice: fairs change state with one guarded statement, hourly jobs are claimed once per window.
export async function cron(env) {
  const sql = getDb(env);
  await safe("fairs", () => fairTick(env, sql));
  if (await safe("claim", () => claim(sql, "badges", 55))) await safe("badges", () => refreshAll(env, sql));
  if (await safe("claim", () => claim(sql, "trending", 55))) await safe("trending", () => refreshTrending(sql));
  if (await safe("claim", () => claim(sql, "mentors", 60))) {
    await safe("mentors", async () => {
      await sql`UPDATE biz_mentor_requests SET status = 'cancelled', updated_at = now() WHERE (status = 'pending' AND updated_at < now() - interval '14 days') OR (status = 'offered' AND updated_at < now() - interval '7 days')`;
      await sql`DELETE FROM biz_cofounder_hellos WHERE created_at < now() - interval '90 days'`;
    });
  }
}

export const routes = [
  ["GET", "/api/biz/trust/:xuid", trustView],
  ["GET", "/api/biz/themes/:kind/:key", themeGet],
  ["POST", "/api/biz/themes/:kind/:key", themeSave],
  ["GET", "/api/biz/story/:id", storyView],
  ["POST", "/api/biz/story/:id", storyAdd],
  ["POST", "/api/biz/story/:id/:entry/delete", storyDelete],
  ["GET", "/api/biz/brandkit/:id", kitView],
  ["POST", "/api/biz/brandkit/:id", kitSave],
  ["GET", "/api/biz/print/invoice/:id", printInvoice],
  ["GET", "/api/biz/print/receipt/:kind/:id", printReceipt],
  ["GET", "/api/biz/mentors", mentorList],
  ["GET", "/api/biz/mentors/me", mentorMe],
  ["POST", "/api/biz/mentors/profile", mentorProfile],
  ["POST", "/api/biz/mentors/request", mentorRequest],
  ["POST", "/api/biz/mentors/requests/:id/respond", mentorRespond],
  ["POST", "/api/biz/mentors/requests/:id/pick", mentorPick],
  ["POST", "/api/biz/mentors/requests/:id/cancel", mentorCancel],
  ["POST", "/api/biz/mentors/requests/:id/done", mentorDone],
  ["POST", "/api/biz/mentors/requests/:id/rate", mentorRate],
  ["GET", "/api/biz/cofounders", cofList],
  ["GET", "/api/biz/cofounders/me", cofMe],
  ["POST", "/api/biz/cofounders/profile", cofSave],
  ["POST", "/api/biz/cofounders/hellos/:id/dismiss", cofDismiss],
  ["POST", "/api/biz/cofounders/:xuid/hello", cofHello],
  ["GET", "/api/biz/fairs", fairList],
  ["POST", "/api/biz/fairs", fairCreate],
  ["GET", "/api/biz/fairs/:id", fairView],
  ["POST", "/api/biz/fairs/:id/cancel", fairCancel],
  ["POST", "/api/biz/fairs/:id/join", fairJoin],
  ["POST", "/api/biz/fairs/:id/leave", fairLeave],
  ["POST", "/api/biz/fairs/:id/talent", fairTalent],
  ["GET", "/api/biz/trending", trendingView],
];
