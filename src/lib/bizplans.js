// Galaxy Business plans: ONE place that says what a member may do (limits, fees, perks).
//   getEntitlements(sql, { xuid, userId, env })  ->  plain object (see ENT_KEYS)
// A member's plan comes from several sources at once, and the best of each limit wins:
//   * their Galaxy plan (BIZ / BIZ+ / BIZ Pro+ follow Free / Galaxy+ / Galaxy Pro+; the server owner counts as Pro+)
//   * passes bought with game money (BIZ Studio, BIZ Creator)
//   * grants: the 7-day trial, staff grants, the Founder badge (+1 company)
//   * extras bought one by one (table `biz_extras`, owned by the monetize module; read defensively), and slots bought in the Store
// Staff can edit the numbers without a deploy: the row `biz_plan_overrides` ('catalog') is laid over the constants below.
// Numbers: -1 means unlimited. Fees are percentages (5 = 5%). Money is integer cents.
// This file never throws because a table is missing: it falls back to the Galaxy plan, so older code keeps working.
import { isOwner } from "./names.js";

export const UNLIMITED = -1;

// What every limit means and how several sources are combined: "max" (bigger wins, -1 beats all), "min" (smaller wins), "or" (any yes wins).
export const SPEC = {
  companies:        { rule: "max", label: "Companies you can run", add: true },
  employees:        { rule: "max", label: "Employees per company" },
  products:         { rule: "max", label: "Company products" },
  services:         { rule: "max", label: "Services you can offer", add: true },
  portfolio:        { rule: "max", label: "Portfolio items", add: true },
  proposalsPerDay:  { rule: "max", label: "Proposals per day", add: true },
  openProjects:     { rule: "max", label: "Open projects at once", add: true },
  gigFeePct:        { rule: "min", label: "Fee on gigs", fee: true },
  tipFeePct:        { rule: "min", label: "Fee on tips", fee: true },
  storeFeePct:      { rule: "min", label: "Fee on Store sales", fee: true },
  sponsoredCredits: { rule: "max", label: "Sponsored credits a month", add: true },
  analytics:        { rule: "or", label: "Analytics" },
  brandKit:         { rule: "or", label: "Shared brand kit" },
  profileThemes:    { rule: "or", label: "Profile themes" },
  teamChat:         { rule: "or", label: "Team chat" },
  exports:          { rule: "or", label: "Exports" },
  verifiedCheck:    { rule: "or", label: "Verified-company check" },
  accentColour:     { rule: "or", label: "Accent colour" },
  rolesApprovals:   { rule: "or", label: "Roles and approvals" },
  companyReport:    { rule: "or", label: "Company-wide report" },
  searchPriority:   { rule: "max", label: "Search priority" },   // 0 normal .. 3 top
  supportLevel:     { rule: "max", label: "Support" },           // 0 standard, 1 priority, 2 dedicated
  seats:            { rule: "max", label: "Team seats" },
};
export const ENT_KEYS = Object.keys(SPEC);
export const SUPPORT_NAMES = ["Standard", "Priority", "Dedicated"];

// Badges, lowest to highest. Display only (a badge never unlocks anything by itself).
export const BADGE_RANK = ["", "silver", "creator", "gold", "studio"];
export const BADGE_NAMES = { silver: "Silver", creator: "Creator", gold: "Gold", studio: "Studio", founder: "Founder" };

const FREE = {
  companies: 1, employees: 10, products: 20, services: 3, portfolio: 3, proposalsPerDay: 5, openProjects: 3,
  gigFeePct: 5, tipFeePct: 3, storeFeePct: 3, sponsoredCredits: 0,
  analytics: false, brandKit: false, profileThemes: false, teamChat: false, exports: false, verifiedCheck: false, accentColour: false,
  rolesApprovals: false, companyReport: false, searchPriority: 0, supportLevel: 0, seats: 1, badge: "",
};

// How a plan is reached: "free", "galaxy" (follows the Galaxy plan), "pass" (bought with game money), "grant" (staff only).
export const PLAN_DEFS = {
  free: { name: "BIZ", via: "free", order: 0, tagline: "Everything you need to start.", limits: { ...FREE } },
  plus: { name: "BIZ+", via: "galaxy", galaxy: "plus", galaxyName: "Galaxy+", order: 1, tagline: "More room, lower fees and a silver badge.",
    limits: { ...FREE, companies: 3, employees: 20, products: 50, services: 10, portfolio: UNLIMITED, proposalsPerDay: 15, openProjects: 6, gigFeePct: 3, tipFeePct: 3, storeFeePct: 2, accentColour: true, searchPriority: 1, badge: "silver" } },
  creator: { name: "BIZ Creator", via: "pass", order: 2, price: 600_000, tagline: "For makers: a bigger showcase and cheaper fees.",
    limits: { ...FREE, companies: 2, services: 15, portfolio: UNLIMITED, proposalsPerDay: 25, openProjects: 5, gigFeePct: 3, tipFeePct: 0, storeFeePct: 2, sponsoredCredits: 2, profileThemes: true, accentColour: true, searchPriority: 2, badge: "creator" } },
  pro: { name: "BIZ Pro+", via: "galaxy", galaxy: "pro", galaxyName: "Galaxy Pro+", order: 3, popular: true, tagline: "No fees, analytics and the full toolkit.",
    limits: { ...FREE, companies: UNLIMITED, employees: 40, products: 100, services: 30, portfolio: UNLIMITED, proposalsPerDay: 40, openProjects: 15, gigFeePct: 0, tipFeePct: 0, storeFeePct: 1, sponsoredCredits: 5,
      analytics: true, profileThemes: true, teamChat: true, exports: true, accentColour: true, searchPriority: 2, supportLevel: 1, badge: "gold" } },
  studio: { name: "BIZ Studio", via: "pass", order: 4, price: 2_500_000, tagline: "Built for teams: shared brand, roles and a verified check.",
    limits: { ...FREE, companies: 10, employees: 60, products: 150, services: 30, portfolio: UNLIMITED, proposalsPerDay: 40, openProjects: 25, gigFeePct: 2, tipFeePct: 1, storeFeePct: 1, sponsoredCredits: 10,
      analytics: true, brandKit: true, profileThemes: true, teamChat: true, exports: true, verifiedCheck: true, accentColour: true, rolesApprovals: true, companyReport: true, searchPriority: 3, supportLevel: 2, seats: 25, badge: "studio" } },
  // Founder is an add-on on top of whatever else the member has: a display badge and one more company.
  founder: { name: "BIZ Founder", via: "grant", order: -1, tagline: "An early-member badge with one extra company slot.", overlay: true, limits: { companies: 1 } },
};
export const PASS_PLANS = Object.keys(PLAN_DEFS).filter((k) => PLAN_DEFS[k].via === "pass");
export const PASS = { monthDays: 30, yearDays: 365, yearMultiplier: 10, maxStackDays: 365, trialDays: 7, trialPlan: "pro", reminderDays: 3, renewWindowHours: 1, renewGiveUpHours: 6 };
export const FOUNDER = { heldDays: 60, graceDays: 3, cap: 250, until: "2027-06-30" };   // auto-grant window for members who held Plus or Pro continuously

// ---------- staff overrides ----------
// shape: { plans: { <key>: { limits: { <ENT key>: value }, price: cents, name, tagline, buyable: bool } } }
const clampNum = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
export function sanitizeOverrides(raw) {
  const out = { plans: {} };
  for (const [key, p] of Object.entries(raw?.plans || {})) {
    if (!PLAN_DEFS[key] || !p || typeof p !== "object") continue;
    const o = {};
    const lim = {};
    for (const [k, v] of Object.entries(p.limits || {})) {
      const s = SPEC[k];
      if (!s) continue;
      if (s.rule === "or") { if (typeof v === "boolean") lim[k] = v; continue; }
      const n = s.fee ? clampNum(v, 0, 50) : k === "searchPriority" ? clampNum(v, 0, 3) : k === "supportLevel" ? clampNum(v, 0, 2) : clampNum(v, UNLIMITED, 100000);
      if (n !== null) lim[k] = s.fee ? Math.round(n * 100) / 100 : Math.round(n);
    }
    if (Object.keys(lim).length) o.limits = lim;
    if (p.badge !== undefined && (p.badge === "" || BADGE_RANK.includes(p.badge))) (o.limits ||= {}).badge = p.badge;
    if (PLAN_DEFS[key].via === "pass" && p.price !== undefined) { const n = clampNum(p.price, 10_000, 100_000_000); if (n !== null) o.price = Math.round(n); }
    if (typeof p.buyable === "boolean" && PLAN_DEFS[key].via === "pass") o.buyable = p.buyable;
    if (typeof p.name === "string" && p.name.trim()) o.name = p.name.trim().slice(0, 30).replace(/webshop/gi, "Store");
    if (typeof p.tagline === "string") o.tagline = p.tagline.trim().slice(0, 120).replace(/webshop/gi, "Store");
    if (Object.keys(o).length) out.plans[key] = o;
  }
  return out;
}

// The catalog after overrides: the defaults with staff changes laid on top.
export function resolveCatalog(overrides) {
  const ov = overrides?.plans || {};
  const cat = {};
  for (const [key, d] of Object.entries(PLAN_DEFS)) {
    const o = ov[key] || {};
    cat[key] = { key, ...d, name: o.name || d.name, tagline: o.tagline ?? d.tagline, limits: { ...d.limits, ...(o.limits || {}) },
      price: d.via === "pass" ? Number(o.price ?? d.price) : null, buyable: d.via === "pass" ? o.buyable !== false : false, overridden: Boolean(ov[key]) };
  }
  return cat;
}
export const passPrice = (plan, term, cat) => {
  const base = Number(cat[plan]?.price || 0);
  return term === "year" ? base * PASS.yearMultiplier : base;
};
export const passDays = (term) => (term === "year" ? PASS.yearDays : PASS.monthDays);

// ---------- extras (biz_extras, written by the monetize module) ----------
const EXTRA_KEYS = {
  company_slot: "companies", companies: "companies", extra_company: "companies",
  service_slot: "services", services: "services", extra_services: "services",
  portfolio_slot: "portfolio", portfolio_slots: "portfolio", featured_credit: "sponsoredCredits", portfolio: "portfolio", extra_portfolio: "portfolio",
  proposals: "proposalsPerDay", proposal_pack: "proposalsPerDay", extra_proposals: "proposalsPerDay",
  sponsored: "sponsoredCredits", sponsored_credits: "sponsoredCredits", credits: "sponsoredCredits",
  project_slot: "openProjects", open_projects: "openProjects", extra_projects: "openProjects",
  employee_slot: "employees", employees: "employees",
};
// Turns raw biz_extras rows (any column layout that has xuid and a kind) into { companies: 2, ... }.
export function normalizeExtras(rows, now = Date.now()) {
  const out = {};
  for (const r of rows || []) {
    const status = String(r.status || "active").toLowerCase();
    if (["refunded", "cancelled", "canceled", "revoked", "expired", "pending", "failed"].includes(status)) continue;
    if (r.revoked_at || r.refunded_at) continue;
    const exp = r.expires_at ?? r.expires;
    if (exp && new Date(exp).getTime() <= now) continue;
    const key = EXTRA_KEYS[String(r.kind ?? r.extra ?? r.sku ?? r.key ?? "").toLowerCase()];
    if (!key) continue;
    const qty = Math.floor(Number(r.qty ?? r.quantity ?? r.amount ?? r.count ?? 1));
    if (qty > 0) out[key] = (out[key] || 0) + Math.min(qty, 1000);
  }
  return out;
}

// ---------- merging ----------
const rankOf = (b) => BADGE_RANK.indexOf(b);
// held: [{ key, source: "galaxy"|"pass"|"grant"|"trial"|"staff"|"founder"|"owner"|"free", expiresAt }]
export function mergeEntitlements(held, catalog, extras = {}, storeCompanies = 0) {
  const base = catalog.free.limits;
  const ent = {};
  const parts = held.filter((p) => catalog[p.key] && !catalog[p.key].overlay);
  const overlays = held.filter((p) => catalog[p.key]?.overlay);
  for (const k of ENT_KEYS) {
    const vals = [base[k], ...parts.map((p) => catalog[p.key].limits[k])].filter((v) => v !== undefined);
    const rule = SPEC[k].rule;
    if (rule === "or") ent[k] = vals.some(Boolean);
    else if (rule === "min") ent[k] = Math.min(...vals.map(Number));
    else ent[k] = vals.some((v) => v === UNLIMITED) ? UNLIMITED : Math.max(...vals.map(Number));
  }
  // overlays (Founder) and add-ons add on top of a finite limit
  for (const o of overlays) for (const [k, v] of Object.entries(catalog[o.key].limits)) if (SPEC[k]?.add && ent[k] !== UNLIMITED && typeof v === "number") ent[k] += v;
  for (const [k, v] of Object.entries(extras)) if (SPEC[k] && ent[k] !== UNLIMITED) ent[k] += v;
  if (storeCompanies && ent.companies !== UNLIMITED) ent.companies += storeCompanies;
  const badges = new Set();
  let top = "";
  for (const p of parts) { const b = catalog[p.key].limits.badge; if (b) { badges.add(b); if (rankOf(b) > rankOf(top)) top = b; } }
  if (overlays.some((o) => o.key === "founder")) badges.add("founder");
  ent.badge = top;
  ent.badges = [...badges];
  ent.founder = badges.has("founder");
  // the plan to show: the highest-order non-overlay plan
  const shown = parts.reduce((a, p) => (catalog[p.key].order > catalog[a.key].order ? p : a), parts[0] || { key: "free" });
  ent.plan = shown.key;
  ent.planName = catalog[shown.key].name;
  ent.supportName = SUPPORT_NAMES[ent.supportLevel] || "Standard";
  return ent;
}

// ---------- loading ----------
async function safe(fn, fallback) { try { return await fn(); } catch (e) { console.warn("bizplans: could not read", e?.message || e); return fallback; } }

export async function loadOverrides(sql) {
  const rows = await safe(() => sql`SELECT data FROM biz_plan_overrides WHERE key = 'catalog'`, []);
  return sanitizeOverrides(rows[0]?.data || {});
}

// Same rule as bizTier() in routes/stocks.js (kept here so this file imports nothing from routes): Galaxy plan, the owner counts as Pro+.
async function galaxyTier(env, sql, xuid) {
  const [r] = await sql`SELECT u.username, u.platform, (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan
                          FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}`;
  if (r?.username && isOwner(env || {}, r.username, r.platform === "bedrock")) return { tier: "pro", owner: true, storeCompanies: 0 };
  return { tier: PLAN_DEFS[r?.plan]?.galaxy ? r.plan : "free", owner: false };
}

export async function getEntitlements(sql, who = {}, envArg) {
  const env = envArg || who.env || {};
  const xuid = who.xuid || null;
  const catalogOverrides = await loadOverrides(sql);
  const catalog = resolveCatalog(catalogOverrides);
  const held = [{ key: "free", source: "free" }];
  const empty = () => mergeEntitlements(held, catalog);
  if (!xuid) return { ...empty(), xuid: null, tier: "free", held, activePlans: [], extras: {}, trial: { used: false, active: false } };
  const g = await safe(() => galaxyTier(env, sql, xuid), { tier: "free" });
  if (g.tier !== "free") held.push({ key: g.tier, source: g.owner ? "owner" : "galaxy" });
  const [passes, grants, extraRows, store] = await Promise.all([
    safe(() => sql`SELECT plan, term, expires_at, auto_renew FROM biz_plan_passes WHERE xuid = ${xuid} AND expires_at > now()`, []),
    safe(() => sql`SELECT id, plan, kind, expires_at FROM biz_plan_grants WHERE xuid = ${xuid} AND revoked_at IS NULL AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())`, []),
    safe(async () => ((await sql`SELECT to_regclass('biz_extras') AS t`)[0]?.t ? await sql`SELECT to_jsonb(e) AS r FROM biz_extras e WHERE e.user_xuid = ${xuid}` : []), []),
    safe(() => sql`SELECT extra_companies FROM players WHERE xuid = ${xuid}`, []),
  ]);
  for (const p of passes) if (PLAN_DEFS[p.plan]?.via === "pass") held.push({ key: p.plan, source: "pass", expiresAt: p.expires_at, term: p.term, autoRenew: Boolean(p.auto_renew) });
  for (const gr of grants) if (PLAN_DEFS[gr.plan]) held.push({ key: gr.plan, source: gr.kind === "trial" ? "trial" : gr.kind === "founder" ? "founder" : "staff", expiresAt: gr.expires_at, grantId: Number(gr.id) });
  const extras = normalizeExtras(extraRows.map((x) => x.r));
  const ent = mergeEntitlements(held, catalog, extras, Number(store[0]?.extra_companies || 0));
  const trialRow = await safe(() => sql`SELECT expires_at FROM biz_plan_grants WHERE xuid = ${xuid} AND kind = 'trial' ORDER BY id DESC LIMIT 1`, []);
  const trialActive = held.find((h) => h.source === "trial");
  return { ...ent, xuid, tier: g.tier, owner: Boolean(g.owner), held, activePlans: held.filter((p) => p.key !== "free").map((p) => ({ key: p.key, source: p.source, expiresAt: p.expiresAt || null })), extras,
    trial: { used: trialRow.length > 0, active: Boolean(trialActive), endsAt: trialActive?.expiresAt || null } };
}

// ---------- using the numbers ----------
export const isUnlimited = (n) => n === UNLIMITED;
export const room = (limit, used) => (limit === UNLIMITED ? Infinity : Math.max(0, Number(limit) - Number(used)));
export const within = (limit, used) => limit === UNLIMITED || Number(used) < Number(limit);
// Feature -> a nudge for the website: which plan unlocks it. Used by upgradeNudge() and by error messages.
export const UNLOCKED_BY = {
  companies: "BIZ+", services: "BIZ+", portfolio: "BIZ+", proposalsPerDay: "BIZ+", openProjects: "BIZ+", analytics: "BIZ Pro+", exports: "BIZ Pro+", teamChat: "BIZ Pro+",
  profileThemes: "BIZ Creator or BIZ Pro+", sponsoredCredits: "BIZ Pro+", brandKit: "BIZ Studio", verifiedCheck: "BIZ Studio", rolesApprovals: "BIZ Studio", companyReport: "BIZ Studio", seats: "BIZ Studio",
};
// Other modules call this to stop an action that is over the limit. Throws an error with status 402 and a friendly message.
export function assertWithin(ent, key, used, what) {
  if (within(ent[key], used)) return;
  const err = new Error(`${ent.planName || "Your plan"} includes ${ent[key]} ${what || SPEC[key]?.label.toLowerCase() || key}. ${UNLOCKED_BY[key] ? `Upgrade to ${UNLOCKED_BY[key]} for more.` : ""}`.trim());
  err.status = 402; err.limitKey = key;
  throw err;
}
export function assertFlag(ent, key, what) {
  if (ent[key]) return;
  const err = new Error(`${what || SPEC[key]?.label || key} isn't part of ${ent.planName || "your plan"}. ${UNLOCKED_BY[key] ? `It comes with ${UNLOCKED_BY[key]}.` : ""}`.trim());
  err.status = 402; err.limitKey = key;
  throw err;
}
// Fee in cents on an amount, using one of gigFeePct / tipFeePct / storeFeePct (rounded up so a fee is never lost to rounding).
export const feeCents = (ent, key, cents) => Math.ceil((Number(cents) * Number(ent[key] || 0)) / 100);

// How much of each limit a member uses right now (best effort: a table another module owns may not exist yet).
export async function usageOf(sql, xuid) {
  if (!xuid) return {};
  const one = async (q) => safe(async () => Number((await q())[0]?.n || 0), null);
  const [companies, proposalsPerDay, openProjects, portfolio, services] = await Promise.all([
    one(() => sql`SELECT count(*)::int AS n FROM companies WHERE owner_xuid = ${xuid} AND status = 'active'`),
    one(async () => ((await sql`SELECT to_regclass('biz_gig_proposals') AS t`)[0]?.t ? sql`SELECT count(*)::int AS n FROM biz_gig_proposals WHERE freelancer_xuid = ${xuid} AND created_at >= date_trunc('day', now())` : [])),
    one(async () => ((await sql`SELECT to_regclass('biz_projects') AS t`)[0]?.t ? sql`SELECT count(*)::int AS n FROM biz_projects WHERE client_xuid = ${xuid} AND status = 'open'` : [])),
    one(async () => ((await sql`SELECT to_regclass('biz_talent_items') AS t`)[0]?.t ? sql`SELECT count(*)::int AS n FROM biz_talent_items WHERE xuid = ${xuid}` : [])),
    one(async () => ((await sql`SELECT to_regclass('biz_talent_packages') AS t`)[0]?.t ? sql`SELECT count(*)::int AS n FROM biz_talent_packages WHERE xuid = ${xuid}` : [])),
  ]);
  return Object.fromEntries(Object.entries({ companies, proposalsPerDay, openProjects, portfolio, services }).filter(([, v]) => v !== null));
}
