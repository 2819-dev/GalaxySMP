// Galaxy Business: projects and gigs. A freelance job board with safe (escrow) payments.
//   1. Projects: a member posts what they need; others send ONE proposal each.
//   2. Gigs: an accepted proposal (or a direct hire the freelancer accepts) becomes a gig with 1 to 5 milestones.
//   3. Escrow per milestone: the client funds it (the game server takes the money), the freelancer delivers, the client approves
//      (paid out minus the platform fee), asks for a revision (max 2), or opens a dispute that staff settle.
//   4. Messages, reviews, and a 5-minute job (auto-release, auto-refund, expiry).
// Money rules (same as invoices, dividends and order escrow):
//   * The game server is the only authority on balances: money is taken with `debit` (503 when the server is offline, and then nothing happened).
//   * Money paid out goes through the rewards queue (game_rewards), so it arrives even when the server is offline.
//   * EVERY settle (release, refund, split) is ONE statement that moves the milestone out of its state AND queues the rewards, guarded by the
//     state we read, so two clicks, two staff, or an approval racing the auto-release can only ever pay once.
//   * Money is conserved: amount = freelancer share (fee + net) + client refund. Nothing is created, only the fee leaves the economy.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, bizTier, debit, pay, dollars } from "./stocks.js";
import { getEntitlements } from "../lib/bizplans.js";
import { sendRewards } from "./rewards.js";
import { notify } from "./notify.js";

export const CATEGORIES = ["Building", "Redstone", "Terraforming", "Pixel art", "Commands & plugins", "Design", "Writing", "Trading", "Management", "Other"];
export const LIMITS = {
  budgetMin: 500, budgetMax: 2_000_000, msMin: 100, titleMax: 80, descMax: 1500, coverMax: 800, skills: 8, images: 3, milestones: 5,
  openProjects: { free: 5, plus: 10, pro: 20 }, proposalsPerDay: { free: 10, plus: 20, pro: 40 }, proposalsPerProject: 100,
  maxRevisions: 2, autoReleaseDays: 5, refundGraceDays: 7, minRunwayDays: 3, expireDays: 30, inviteDays: 14,
  messages: 300, messageMax: 500, activeGigs: 30, invitesOut: 10, projectInvites: 20, reviewEditDays: 7, maxDays: 365,
};
// Platform fee, by the FREELANCER's BIZ plan, in basis points of what the freelancer is paid (BIZ 5%, BIZ+ 3%, BIZ Pro+ 0%).
export const FEE_BP = { free: 500, plus: 300, pro: 0 };
// the member's real limits come from the plans system (Galaxy plan, passes, trial, extras); the tier table above is the fallback
const entOf = async (env, sql, xuid) => { try { return await getEntitlements(sql, { xuid, env }); } catch { return null; } };
const capOf = (v, fallback) => (v === -1 || v === Infinity ? 1_000_000 : Number.isFinite(v) && v >= 0 ? v : fallback);
const feeBpOf = async (env, sql, xuid) => { const e = await entOf(env, sql, xuid); return e && Number.isFinite(e.gigFeePct) ? Math.round(e.gigFeePct * 100) : FEE_BP[await bizTier(env, sql, xuid)]; };

// ---------- small helpers ----------
const num = (v) => Math.floor(Number(v) || 0);
const intIn = (v, lo, hi, label) => {
  const n = Math.round(Number(v));
  if (!(n >= lo && n <= hi)) throw new HttpError(400, `${label} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}.`);
  return n;
};
const dollarsRange = (lo, hi) => `${dollars(lo)} and ${dollars(hi)}`;
const text = async (sql, v, max, label, min = 0) => {
  const s = String(v ?? "").trim();
  if (!s) { if (min > 0) throw new HttpError(400, `${label} can't be empty.`); return ""; }
  const out = await clean(sql, s, max, label);
  if (out.length < min) throw new HttpError(400, `${label} needs at least ${min} characters.`);
  return out;
};
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? String(v) : null);
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n, from = today()) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const safeLink = (v) => {
  const s = String(v || "").trim();
  if (!s) return "";
  if (s.length > 300) throw new HttpError(400, "That link is too long.");
  let u;
  try { u = new URL(s); } catch { throw new HttpError(400, "That link doesn't look right. Use a full address starting with https://"); }
  if (u.protocol !== "https:") throw new HttpError(400, "Links must start with https://");
  return u.toString();
};

async function start(request, env, { write = false, key = "gig", link = true } = {}) {
  const sql = getDb(env);
  const who = link ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `bizg:${key}:${who.user.id}`);
  return { sql, who };
}
// the JSON body (an action with nothing to say, like "approve", may send none at all)
const body = async (request, max = 20_000) => {
  const raw = await request.clone().text();
  if (!raw.trim()) return {};
  return readJson(request, max);
};
const isStaff = (who) => can(who.user, "manage_economy");

// Tell somebody (best effort: a failed push never breaks what already happened).
async function tell(env, userIds, title, bodyText, tag, url = "/") {
  try {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map(Number).filter((x) => x > 0))];
    if (ids.length) await notify(env, ids, "business", { title, body: bodyText, url, tag });
  } catch (e) { console.error("gig notify failed", e?.message || e); }
}
async function logEv(sql, gigId, msId, kind, actor, note = "") {
  await sql`INSERT INTO biz_gig_events (gig_id, milestone_id, kind, actor, note) VALUES (${num(gigId)}::bigint, ${msId ? num(msId) : null}::bigint, ${kind}::text, ${actor}::text, ${String(note).slice(0, 300)}::text)`;
}

// ---------- pictures ----------
async function pictures(sql, who, ids, max = LIMITS.images) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(num).filter((x) => x > 0))];
  if (list.length > max) throw new HttpError(400, `You can add up to ${max} pictures.`);
  if (!list.length) return [];
  const rows = await sql`SELECT id, w, h FROM biz_images WHERE id = ANY(${list}::bigint[]) AND user_id = ${who.user.id}`;
  if (rows.length !== list.length) throw new HttpError(400, "One of those pictures isn't yours or is gone. Upload it again.");
  return list.map((id) => { const r = rows.find((x) => Number(x.id) === id); return { id, url: `/api/biz/images/${id}`, w: Number(r.w), h: Number(r.h) }; });
}

// ---------- milestone plans ----------
// Accepts [{ title, amountCents, due | days }] and returns [{ title, amountCents, due }] (1 to 5 rows, each at least $1).
async function plan(sql, list, { total = null, startDate = today(), fallback = null } = {}) {
  let rows = Array.isArray(list) ? list : [];
  if (!rows.length && fallback) rows = [fallback];
  if (rows.length < 1 || rows.length > LIMITS.milestones) throw new HttpError(400, `A gig has 1 to ${LIMITS.milestones} milestones.`);
  const out = [];
  for (const r of rows) {
    const amountCents = intIn(r.amountCents, LIMITS.msMin, LIMITS.budgetMax, "A milestone amount");
    const title = await text(sql, r.title, 60, "Milestone title", 2);
    let due = isoDate(r.due);
    if (!due) due = addDays(intIn(r.days ?? 7, 1, LIMITS.maxDays, "Milestone days"), startDate);
    if (due < startDate || due > addDays(LIMITS.maxDays, startDate)) throw new HttpError(400, "A milestone due date must be within the next year.");
    out.push({ title, amountCents, due });
  }
  const sum = out.reduce((a, r) => a + r.amountCents, 0);
  if (sum < LIMITS.budgetMin || sum > LIMITS.budgetMax) throw new HttpError(400, `The total of a gig is between ${dollarsRange(LIMITS.budgetMin, LIMITS.budgetMax)}.`);
  if (total != null && sum !== total) throw new HttpError(400, `The milestones add up to ${dollars(sum)}, not ${dollars(total)}.`);
  return out;
}

// ---------- the people ----------
async function playerByXuid(sql, xuid) {
  const [p] = await sql`SELECT p.xuid, p.gamertag, u.id AS user_id FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${String(xuid || "")}`;
  return p ? { xuid: p.xuid, name: p.gamertag || "Player", userId: p.user_id ? Number(p.user_id) : null } : null;
}
async function runsCompany(sql, xuid, id) {
  const [c] = await sql`SELECT c.id, c.name, c.ticker, c.emoji FROM companies c WHERE c.id = ${num(id)} AND c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'
                          AND (c.owner_xuid = ${xuid} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder'))`;
  if (!c) throw new HttpError(403, "You don't run that company.");
  return c;
}

// ---------- projects ----------
function projectShape(r, viewerXuid) {
  return {
    id: Number(r.id), title: r.title, category: r.category, description: r.description,
    budget: { min: Number(r.budget_min_cents), max: Number(r.budget_max_cents), fixed: Number(r.budget_min_cents) === Number(r.budget_max_cents) },
    deadline: r.deadline ? String(r.deadline).slice(0, 10) : null, skills: r.skills || [], images: r.images || [], visibility: r.visibility, status: r.status,
    proposals: Number(r.proposals_count), createdAt: r.created_at, expiresAt: r.expires_at,
    client: { xuid: r.client_xuid, name: r.client_name, verified: Number(r.client_done) > 0, completed: Number(r.client_done) },
    company: r.company_id ? { id: Number(r.company_id), name: r.co_name, ticker: r.co_ticker, emoji: r.co_emoji || "" } : null,
    mine: Boolean(viewerXuid) && r.client_xuid === viewerXuid,
    myProposal: r.my_proposal_id ? { id: Number(r.my_proposal_id), status: r.my_proposal_status } : null,
  };
}
const visibleTo = (xuid) => xuid || "";

// GET /api/biz/gigs/meta: what the forms need (categories, my limits, the companies I can post for)
export async function meta(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  const tier = await bizTier(env, sql, who.xuid);
  let companies = [];
  if (who.xuid) {
    const rows = await sql`SELECT c.id, c.name, c.ticker, c.emoji FROM companies c WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.owner_xuid = ${who.xuid}
        OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${who.xuid} AND m.role = 'cofounder')) ORDER BY c.name LIMIT 20`;
    companies = rows
      .map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "" }));
  }
  const [{ n: open }] = who.xuid ? await sql`SELECT count(*)::int AS n FROM biz_projects WHERE client_xuid = ${who.xuid} AND status = 'open'` : [{ n: 0 }];
  const [{ n: sent }] = who.xuid ? await sql`SELECT count(*)::int AS n FROM biz_gig_proposals WHERE freelancer_xuid = ${who.xuid} AND created_at > now() - interval '1 day'` : [{ n: 0 }];
  return json({ ok: true, linked: Boolean(who.xuid), categories: CATEGORIES, tier,
    limits: { ...LIMITS, openProjects: LIMITS.openProjects[tier], proposalsPerDay: LIMITS.proposalsPerDay[tier], feePct: FEE_BP[tier] / 100 },
    fees: Object.fromEntries(Object.entries(FEE_BP).map(([k, v]) => [k, v / 100])), usage: { openProjects: open, proposalsToday: sent }, companies });
}

// GET /api/biz/projects?cat=&q=&min=&max=&soon=&few=1&sort=new|budget|few&page=0
export async function listProjects(request, env, ctx, url) {
  const { sql, who } = await start(request, env, { link: false });
  const q = url.searchParams, x = visibleTo(who.xuid);
  const cat = CATEGORIES.includes(q.get("cat")) ? q.get("cat") : null;
  const term = String(q.get("q") || "").trim().slice(0, 60);
  const like = term ? `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const minB = q.get("min") ? Math.max(0, Math.round(Number(q.get("min")) * 100)) : null;
  const maxB = q.get("max") ? Math.max(0, Math.round(Number(q.get("max")) * 100)) : null;
  const soon = q.get("soon") ? Math.min(365, Math.max(1, num(q.get("soon")))) : null;
  const few = q.get("few") === "1";
  const sort = ["budget", "few"].includes(q.get("sort")) ? q.get("sort") : "new";
  const page = Math.min(50, Math.max(0, num(q.get("page"))));
  const list = await sql`
    SELECT p.id, p.client_xuid, p.client_name, p.company_id, p.title, p.category, p.description, p.budget_min_cents, p.budget_max_cents, p.deadline, p.skills, p.images,
           p.visibility, p.status, p.proposals_count, p.created_at, p.expires_at, p.hired_at,
           c.name AS co_name, c.ticker AS co_ticker, c.emoji AS co_emoji,
           (SELECT count(*) FROM biz_gigs g WHERE g.client_xuid = p.client_xuid AND g.status = 'completed')::int AS client_done,
           mp.id AS my_proposal_id, mp.status AS my_proposal_status
      FROM biz_projects p LEFT JOIN companies c ON c.id = p.company_id
      LEFT JOIN biz_gig_proposals mp ON mp.project_id = p.id AND mp.freelancer_xuid = ${x}::text
     WHERE p.status = 'open' AND p.expires_at > now()
       AND (p.visibility = 'public' OR p.client_xuid = ${x}::text OR EXISTS (SELECT 1 FROM biz_project_invites i WHERE i.project_id = p.id AND i.xuid = ${x}::text))
       AND (${cat}::text IS NULL OR p.category = ${cat}::text)
       AND (${like}::text IS NULL OR p.title ILIKE ${like}::text OR p.description ILIKE ${like}::text OR p.skills::text ILIKE ${like}::text)
       AND (${minB}::bigint IS NULL OR p.budget_max_cents >= ${minB}::bigint)
       AND (${maxB}::bigint IS NULL OR p.budget_min_cents <= ${maxB}::bigint)
       AND (${soon}::int IS NULL OR (p.deadline IS NOT NULL AND p.deadline <= current_date + ${soon}::int))
       AND (NOT ${few}::boolean OR p.proposals_count < 5)
     ORDER BY CASE WHEN ${sort}::text = 'budget' THEN p.budget_max_cents END DESC NULLS LAST,
              CASE WHEN ${sort}::text = 'few' THEN p.proposals_count END ASC NULLS LAST, p.id DESC
     LIMIT 25 OFFSET ${page * 24}::int`;
  const more = list.length > 24;
  return json({ ok: true, projects: list.slice(0, 24).map((r) => { const s = projectShape(r, who.xuid); s.description = s.description.slice(0, 200); return s; }), more, page });
}

// the project a viewer may see (a public one, their own, or one they were invited to), or a 404
async function loadProject(sql, who, id, { allowClosed = true } = {}) {
  const x = visibleTo(who.xuid);
  const [r] = await sql`
    SELECT p.id, p.client_xuid, p.client_name, p.client_user_id, p.company_id, p.title, p.category, p.description, p.budget_min_cents, p.budget_max_cents, p.deadline, p.skills, p.images,
           p.visibility, p.status, p.proposals_count, p.created_at, p.expires_at, p.hired_at,
           c.name AS co_name, c.ticker AS co_ticker, c.emoji AS co_emoji,
           (SELECT count(*) FROM biz_gigs g WHERE g.client_xuid = p.client_xuid AND g.status = 'completed')::int AS client_done,
           mp.id AS my_proposal_id, mp.status AS my_proposal_status,
           EXISTS (SELECT 1 FROM biz_project_invites i WHERE i.project_id = p.id AND i.xuid = ${x}::text) AS invited
      FROM biz_projects p LEFT JOIN companies c ON c.id = p.company_id
      LEFT JOIN biz_gig_proposals mp ON mp.project_id = p.id AND mp.freelancer_xuid = ${x}::text
     WHERE p.id = ${num(id)}`;
  if (!r) throw new HttpError(404, "That project isn't here any more.");
  const mineP = r.client_xuid === who.xuid;
  if (r.visibility === "invite" && !mineP && !r.invited && !r.my_proposal_id && !isStaff(who)) throw new HttpError(404, "That project isn't here any more.");
  if (!allowClosed && r.status !== "open") throw new HttpError(409, "That project is closed.");
  return r;
}

// GET /api/biz/projects/:id
export async function getProject(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: false });
  const r = await loadProject(sql, who, params.id);
  const p = projectShape(r, who.xuid);
  p.canPropose = Boolean(who.xuid) && !p.mine && r.status === "open" && new Date(r.expires_at) > new Date() && !r.my_proposal_id;
  p.clientRating = await ratingOf(sql, "biz_gig_client_reviews", r.client_xuid);
  let proposals = [], mine = null, invited = [];
  if (p.mine || isStaff(who)) {
    const rows = await sql`
      SELECT pr.*, (SELECT count(*) FROM biz_gigs g WHERE g.freelancer_xuid = pr.freelancer_xuid AND g.status = 'completed')::int AS done,
             (SELECT avg(v.rating) FROM biz_gig_reviews v WHERE v.reviewee_xuid = pr.freelancer_xuid)::float AS rating,
             (SELECT count(*) FROM biz_gig_reviews v WHERE v.reviewee_xuid = pr.freelancer_xuid)::int AS reviews,
             (SELECT count(*) FROM biz_gig_messages m WHERE m.scope = 'proposal' AND m.ref_id = pr.id AND m.sender_xuid <> ${visibleTo(who.xuid)}::text
                AND m.id > COALESCE((SELECT last_id FROM biz_gig_reads x WHERE x.scope = 'proposal' AND x.ref_id = pr.id AND x.xuid = ${visibleTo(who.xuid)}::text), 0))::int AS unread
        FROM biz_gig_proposals pr WHERE pr.project_id = ${num(params.id)} AND pr.status <> 'withdrawn'
       ORDER BY (pr.status = 'shortlisted') DESC, pr.id DESC LIMIT 100`;
    proposals = rows.map(proposalShape);
    if (p.mine) invited = (await sql`SELECT xuid, name FROM biz_project_invites WHERE project_id = ${num(params.id)} ORDER BY created_at LIMIT 30`).map((i) => ({ xuid: i.xuid, name: i.name }));
  } else if (r.my_proposal_id) {
    const [row] = await sql`SELECT pr.*, 0 AS done, NULL::float AS rating, 0 AS reviews, 0 AS unread FROM biz_gig_proposals pr WHERE pr.id = ${Number(r.my_proposal_id)}`;
    if (row) { mine = proposalShape(row); mine.unread = Number((await sql`SELECT count(*)::int AS n FROM biz_gig_messages m WHERE m.scope = 'proposal' AND m.ref_id = ${Number(r.my_proposal_id)} AND m.sender_xuid <> ${visibleTo(who.xuid)}::text
        AND m.id > COALESCE((SELECT last_id FROM biz_gig_reads x WHERE x.scope = 'proposal' AND x.ref_id = ${Number(r.my_proposal_id)} AND x.xuid = ${visibleTo(who.xuid)}::text), 0)`)[0].n); }
  }
  let gigId = null;
  if (r.status === "hired" && (p.mine || mine?.status === "accepted")) { const [g] = await sql`SELECT id FROM biz_gigs WHERE project_id = ${num(params.id)} LIMIT 1`; gigId = g ? Number(g.id) : null; }
  return json({ ok: true, project: p, proposals, myProposal: mine, invited, gigId, staff: isStaff(who) });
}
async function ratingOf(sql, table, xuid) {
  const [r] = table === "biz_gig_reviews"
    ? await sql`SELECT avg(rating)::float AS avg, count(*)::int AS n FROM biz_gig_reviews WHERE reviewee_xuid = ${xuid}`
    : await sql`SELECT avg(rating)::float AS avg, count(*)::int AS n FROM biz_gig_client_reviews WHERE reviewee_xuid = ${xuid}`;
  return { avg: r?.avg ? Math.round(r.avg * 10) / 10 : null, count: r?.n || 0 };
}
function proposalShape(r) {
  return {
    id: Number(r.id), projectId: Number(r.project_id), freelancer: { xuid: r.freelancer_xuid, name: r.freelancer_name }, cover: r.cover, price: Number(r.price_cents),
    days: Number(r.days), milestones: r.milestones || [], portfolio: r.portfolio_xuid ? `#/talent/${r.portfolio_xuid}` : null, status: r.status, createdAt: r.created_at,
    done: Number(r.done || 0), rating: r.rating ? Math.round(r.rating * 10) / 10 : null, reviews: Number(r.reviews || 0), unread: Number(r.unread || 0),
  };
}

// POST /api/biz/projects { title, category, description, budgetMinCents, budgetMaxCents?, deadline?, skills[], images[], visibility, companyId? }
export async function createProject(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "post" });
  const b = await body(request);
  const title = await text(sql, b.title, LIMITS.titleMax, "Title", 3);
  const category = CATEGORIES.includes(b.category) ? b.category : null;
  if (!category) throw new HttpError(400, "Pick a category.");
  const description = await text(sql, b.description, LIMITS.descMax, "Description", 10);
  const lo = intIn(b.budgetMinCents ?? b.budgetCents, LIMITS.budgetMin, LIMITS.budgetMax, "The budget");
  const hi = b.budgetMaxCents == null || b.budgetMaxCents === "" ? lo : intIn(b.budgetMaxCents, LIMITS.budgetMin, LIMITS.budgetMax, "The budget");
  if (hi < lo) throw new HttpError(400, "The top of the budget can't be lower than the bottom.");
  let deadline = null;
  if (b.deadline) {
    deadline = isoDate(b.deadline);
    if (!deadline || deadline < today() || deadline > addDays(LIMITS.maxDays)) throw new HttpError(400, "Pick a deadline within the next year.");
  }
  const rawSkills = (Array.isArray(b.skills) ? b.skills : []).map((s) => String(s).trim()).filter(Boolean);
  if (rawSkills.length > LIMITS.skills) throw new HttpError(400, `Add up to ${LIMITS.skills} skills.`);
  for (const s of rawSkills) if (!/^[\p{L}\p{N} .+#&'-]{2,24}$/u.test(s)) throw new HttpError(400, "Skills are short words (2 to 24 letters or numbers).");
  const skills = rawSkills.length ? (await clean(sql, rawSkills.join(", "), 300, "Skills")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, LIMITS.skills) : [];
  const images = await pictures(sql, who, b.images);
  const visibility = b.visibility === "invite" ? "invite" : "public";
  const company = b.companyId ? await runsCompany(sql, who.xuid, b.companyId) : null;
  const tier = await bizTier(env, sql, who.xuid), cap = capOf((await entOf(env, sql, who.xuid))?.openProjects, LIMITS.openProjects[tier]);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_projects WHERE client_xuid = ${who.xuid} AND status = 'open'`;
  if (n >= cap) throw new HttpError(400, `You can have ${cap} open projects at a time. Close one first${tier === "pro" ? "." : ", or get a higher BIZ plan for more."}`);
  const made = await sql`
    INSERT INTO biz_projects (client_xuid, client_name, client_user_id, company_id, title, category, description, budget_min_cents, budget_max_cents, deadline, skills, images, visibility)
    SELECT ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, ${company ? Number(company.id) : null}::bigint, ${title}::text, ${category}::text, ${description}::text, ${lo}::bigint, ${hi}::bigint,
           ${deadline}::date, ${JSON.stringify(skills)}::jsonb, ${JSON.stringify(images)}::jsonb, ${visibility}::text
     WHERE (SELECT count(*) FROM biz_projects WHERE client_xuid = ${who.xuid} AND status = 'open') < ${cap}::int
    RETURNING id`;
  if (!made.length) throw new HttpError(400, `You can have ${cap} open projects at a time.`);
  return json({ ok: true, id: Number(made[0].id), message: visibility === "invite" ? "Project posted. Only people you invite can see it." : "Project posted. Freelancers can send you proposals now." });
}

// POST /api/biz/projects/:id/:action   (close | invite | propose)
export async function projectAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: `proj${params.action}` });
  const b = await body(request);
  const id = num(params.id);
  if (params.action === "propose") return propose(env, sql, who, id, b);
  const [p] = await sql`SELECT id, client_xuid, title, status, visibility FROM biz_projects WHERE id = ${id}`;
  if (!p || p.client_xuid !== who.xuid) throw new HttpError(404, "That isn't your project.");
  if (params.action === "close") {
    const done = await sql`
      WITH u AS (UPDATE biz_projects SET status = 'closed', closed_at = now() WHERE id = ${id} AND status = 'open' RETURNING id),
           d AS (UPDATE biz_gig_proposals SET status = 'declined' WHERE project_id = ${id} AND status IN ('sent', 'shortlisted') AND EXISTS (SELECT 1 FROM u) RETURNING freelancer_user_id)
      SELECT (SELECT count(*) FROM u)::int AS n, COALESCE((SELECT array_agg(freelancer_user_id) FROM d WHERE freelancer_user_id IS NOT NULL), '{}') AS people`;
    if (!done[0].n) throw new HttpError(409, "That project is already closed.");
    await tell(env, done[0].people || [], "Project closed", `"${p.title}" was closed by its client.`, `gigs:p${id}:closed`, `/#/projects/${id}`);
    return json({ ok: true, message: "Project closed." });
  }
  if (params.action === "invite") {
    if (p.status !== "open") throw new HttpError(409, "That project is closed.");
    const target = b.xuid ? await playerByXuid(sql, b.xuid) : await (async () => { const [r] = await sql`SELECT xuid FROM players WHERE lower(gamertag) = lower(${String(b.name || "").trim()}) LIMIT 1`; return r ? playerByXuid(sql, r.xuid) : null; })();
    if (!target) throw new HttpError(404, "No player with that gamertag.");
    if (target.xuid === who.xuid) throw new HttpError(400, "That's you.");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_project_invites WHERE project_id = ${id}`;
    if (n >= LIMITS.projectInvites) throw new HttpError(400, `You can invite ${LIMITS.projectInvites} people to a project.`);
    const ins = await sql`INSERT INTO biz_project_invites (project_id, xuid, name) VALUES (${id}::bigint, ${target.xuid}::text, ${target.name}::text) ON CONFLICT DO NOTHING RETURNING project_id`;
    if (!ins.length) throw new HttpError(409, `${target.name} is already invited.`);
    await tell(env, [target.userId], "You're invited to a project", `${who.name} invited you to send a proposal for "${p.title}".`, `gigs:p${id}:inv:${target.xuid}`, `/#/projects/${id}`);
    return json({ ok: true, message: `${target.name} was invited.` });
  }
  throw new HttpError(404, "Unknown action.");
}

// ---------- proposals ----------
async function propose(env, sql, who, projectId, b) {
  const r = await loadProject(sql, who, projectId, { allowClosed: true });
  if (r.client_xuid === who.xuid) throw new HttpError(400, "You can't send a proposal to your own project.");
  if (r.status !== "open" || new Date(r.expires_at) <= new Date()) throw new HttpError(409, "That project isn't taking proposals any more.");
  const [dup] = await sql`SELECT id FROM biz_gig_proposals WHERE project_id = ${projectId} AND freelancer_xuid = ${who.xuid}`;
  if (dup) throw new HttpError(409, "You already sent a proposal for this project.");
  const cover = await text(sql, b.cover, LIMITS.coverMax, "Cover note", 20);
  const price = intIn(b.priceCents, LIMITS.budgetMin, LIMITS.budgetMax, "Your price");
  const days = intIn(b.days, 1, LIMITS.maxDays, "Days to finish");
  let milestones = [];
  if (Array.isArray(b.milestones) && b.milestones.length) {
    milestones = (await plan(sql, b.milestones.map((m) => ({ ...m, days: m.days ?? days })), { total: price })).map((m) => ({ title: m.title, amountCents: m.amountCents, days: Math.max(1, Math.round((Date.parse(m.due) - Date.parse(today())) / 864e5)) }));
  }
  const portfolio = b.portfolio ? who.xuid : null;
  const tier = await bizTier(env, sql, who.xuid), cap = capOf((await entOf(env, sql, who.xuid))?.proposalsPerDay, LIMITS.proposalsPerDay[tier]);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_gig_proposals WHERE freelancer_xuid = ${who.xuid} AND created_at > now() - interval '1 day'`;
  if (n >= cap) throw new HttpError(429, `You can send ${cap} proposals a day. Try again tomorrow${tier === "pro" ? "." : ", or get a higher BIZ plan for more."}`);
  const made = await sql`
    INSERT INTO biz_gig_proposals (project_id, freelancer_xuid, freelancer_name, freelancer_user_id, cover, price_cents, days, milestones, portfolio_xuid)
    SELECT ${projectId}::bigint, ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, ${cover}::text, ${price}::bigint, ${days}::int, ${JSON.stringify(milestones)}::jsonb, ${portfolio}::text
     WHERE EXISTS (SELECT 1 FROM biz_projects WHERE id = ${projectId} AND status = 'open' AND expires_at > now())
       AND (SELECT count(*) FROM biz_gig_proposals WHERE freelancer_xuid = ${who.xuid} AND created_at > now() - interval '1 day') < ${cap}::int
       AND (SELECT count(*) FROM biz_gig_proposals WHERE project_id = ${projectId} AND status <> 'withdrawn') < ${LIMITS.proposalsPerProject}::int
    ON CONFLICT (project_id, freelancer_xuid) DO NOTHING RETURNING id`;
  if (!made.length) throw new HttpError(409, "That proposal couldn't be sent. The project may be closed or full.");
  await recount(sql, projectId);
  await tell(env, [r.client_user_id], "New proposal", `${who.name} sent a proposal for "${r.title}".`, `gigs:p${projectId}:new:${who.xuid}`, `/#/projects/${projectId}`);
  return json({ ok: true, id: Number(made[0].id), message: "Proposal sent. The client will see it and can reply." });
}
const recount = (sql, projectId) => sql`UPDATE biz_projects SET proposals_count = (SELECT count(*) FROM biz_gig_proposals WHERE project_id = ${num(projectId)} AND status <> 'withdrawn') WHERE id = ${num(projectId)}`;

// POST /api/biz/proposals/:id/:action  (withdraw | shortlist | unshortlist | decline | accept)
export async function proposalAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: `prop${params.action}` });
  const b = await body(request);
  const [pr] = await sql`SELECT pr.*, p.client_xuid, p.client_name, p.client_user_id, p.title AS project_title, p.status AS project_status, p.company_id, p.deadline
                           FROM biz_gig_proposals pr JOIN biz_projects p ON p.id = pr.project_id WHERE pr.id = ${num(params.id)}`;
  if (!pr) throw new HttpError(404, "Proposal not found.");
  const id = Number(pr.id), pid = Number(pr.project_id), a = params.action;
  if (a === "withdraw") {
    if (pr.freelancer_xuid !== who.xuid) throw new HttpError(403, "That isn't your proposal.");
    const done = await sql`UPDATE biz_gig_proposals SET status = 'withdrawn' WHERE id = ${id} AND status IN ('sent', 'shortlisted') RETURNING id`;
    if (!done.length) throw new HttpError(409, "That proposal can't be withdrawn now.");
    await recount(sql, pid);
    await tell(env, [pr.client_user_id], "Proposal withdrawn", `${pr.freelancer_name} withdrew their proposal for "${pr.project_title}".`, `gigs:p${pid}:wd:${pr.freelancer_xuid}`, `/#/projects/${pid}`);
    return json({ ok: true, message: "Proposal withdrawn." });
  }
  if (pr.client_xuid !== who.xuid) throw new HttpError(403, "Only the client can do that.");
  if (a === "shortlist" || a === "unshortlist") {
    const on = a === "shortlist";
    const done = await sql`UPDATE biz_gig_proposals SET status = ${on ? "shortlisted" : "sent"}::text WHERE id = ${id} AND status = ${on ? "sent" : "shortlisted"}::text RETURNING id`;
    if (!done.length) throw new HttpError(409, "That proposal can't be changed now.");
    if (on) await tell(env, [pr.freelancer_user_id], "You're shortlisted", `${pr.client_name} shortlisted your proposal for "${pr.project_title}".`, `gigs:pr${id}:short`, `/#/projects/${pid}`);
    return json({ ok: true, message: on ? "Shortlisted." : "Removed from the shortlist." });
  }
  if (a === "decline") {
    const done = await sql`UPDATE biz_gig_proposals SET status = 'declined' WHERE id = ${id} AND status IN ('sent', 'shortlisted') RETURNING id`;
    if (!done.length) throw new HttpError(409, "That proposal can't be changed now.");
    await tell(env, [pr.freelancer_user_id], "Proposal declined", `${pr.client_name} chose not to go ahead with your proposal for "${pr.project_title}".`, `gigs:pr${id}:dec`, `/#/projects/${pid}`);
    return json({ ok: true, message: "Proposal declined." });
  }
  if (a === "accept") return acceptProposal(env, sql, who, pr, b);
  throw new HttpError(404, "Unknown action.");
}

async function activeGigCount(sql, xuid) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_gigs WHERE (client_xuid = ${xuid} OR freelancer_xuid = ${xuid}) AND status IN ('open', 'active', 'delivered', 'disputed')`;
  return n;
}
// Creates a gig and its milestones in the same statement as the claim, so two accepts at once make exactly one gig.
async function acceptProposal(env, sql, who, pr, b) {
  const pid = Number(pr.project_id), id = Number(pr.id);
  if (pr.freelancer_xuid === who.xuid) throw new HttpError(400, "You can't hire yourself.");
  if (pr.project_status !== "open") throw new HttpError(409, "That project already has a freelancer, or is closed.");
  if (!["sent", "shortlisted"].includes(pr.status)) throw new HttpError(409, "That proposal isn't open any more.");
  if ((await activeGigCount(sql, who.xuid)) >= LIMITS.activeGigs) throw new HttpError(400, `You can have ${LIMITS.activeGigs} gigs running at once.`);
  const price = Number(pr.price_cents);
  let ms;
  if (Array.isArray(b.milestones) && b.milestones.length) ms = await plan(sql, b.milestones);
  else if ((pr.milestones || []).length) ms = await plan(sql, pr.milestones, { total: price });
  else ms = await plan(sql, [], { fallback: { title: String(pr.project_title).slice(0, 60), amountCents: price, days: Number(pr.days) } });
  const total = ms.reduce((a, m) => a + m.amountCents, 0);
  const got = await sql`
    WITH p AS (UPDATE biz_projects SET status = 'hired', hired_at = now() WHERE id = ${pid} AND status = 'open' AND client_xuid = ${who.xuid} RETURNING id, title, description, company_id),
         pr AS (UPDATE biz_gig_proposals SET status = 'accepted' WHERE id = ${id} AND project_id = ${pid} AND status IN ('sent', 'shortlisted') AND EXISTS (SELECT 1 FROM p) RETURNING id, freelancer_xuid, freelancer_name, freelancer_user_id),
         g AS (INSERT INTO biz_gigs (client_xuid, client_name, client_user_id, freelancer_xuid, freelancer_name, freelancer_user_id, title, description, budget_cents, company_id, project_id, proposal_id)
               SELECT ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, pr.freelancer_xuid, pr.freelancer_name, pr.freelancer_user_id, p.title, p.description, ${total}::bigint, p.company_id, p.id, pr.id FROM p, pr RETURNING id),
         m AS (INSERT INTO biz_gig_milestones (gig_id, pos, title, amount_cents, due_date)
               SELECT (SELECT id FROM g), e.ord::int, e.v->>'title', (e.v->>'amountCents')::bigint, (e.v->>'due')::date
                 FROM jsonb_array_elements(${JSON.stringify(ms)}::jsonb) WITH ORDINALITY AS e(v, ord) WHERE EXISTS (SELECT 1 FROM g) RETURNING 1),
         o AS (UPDATE biz_gig_proposals SET status = 'declined' WHERE project_id = ${pid} AND id <> ${id} AND status IN ('sent', 'shortlisted') AND EXISTS (SELECT 1 FROM g) RETURNING 1)
    SELECT (SELECT id FROM g) AS gig_id, (SELECT count(*) FROM m)::int AS made`;
  if (!got[0]?.gig_id) {
    // we may have claimed the project but lost the proposal (it was withdrawn at the same moment): open the project again
    await sql`UPDATE biz_projects SET status = 'open', hired_at = NULL WHERE id = ${pid} AND status = 'hired' AND NOT EXISTS (SELECT 1 FROM biz_gigs WHERE project_id = ${pid})`;
    throw new HttpError(409, "That project already has a freelancer, or the proposal changed. Refresh and look again.");
  }
  const gigId = Number(got[0].gig_id);
  await recount(sql, pid);
  await logEv(sql, gigId, null, "created", who.name, `Hired ${pr.freelancer_name} for ${dollars(total)}`);
  const others = await sql`SELECT freelancer_user_id FROM biz_gig_proposals WHERE project_id = ${pid} AND id <> ${id} AND status = 'declined' AND freelancer_user_id IS NOT NULL`;
  await tell(env, [pr.freelancer_user_id], "You got the job", `${who.name} accepted your proposal for "${pr.project_title}". The first payment is held safely before you start.`, `gigs:g${gigId}:new`, `/#/projects/g${gigId}`);
  await tell(env, others.map((o) => o.freelancer_user_id), "Project filled", `"${pr.project_title}" went to another freelancer. Thanks for your proposal.`, `gigs:p${pid}:filled`, `/#/projects/${pid}`);
  return json({ ok: true, gigId, message: "Freelancer hired. Fund the first milestone to get them started." });
}

// ---------- direct hire ----------
// POST /api/biz/gigs/direct { freelancerXuid, title, description, budgetCents, days, milestones? }
export async function directHire(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "direct" });
  const b = await body(request);
  const target = await playerByXuid(sql, b.freelancerXuid);
  if (!target) throw new HttpError(404, "We couldn't find that player.");
  if (target.xuid === who.xuid) throw new HttpError(400, "You can't hire yourself.");
  const title = await text(sql, b.title, LIMITS.titleMax, "Title", 3);
  const description = await text(sql, b.description, LIMITS.descMax, "Description", 10);
  const days = intIn(b.days ?? 7, 1, LIMITS.maxDays, "Days to finish");
  const budget = intIn(b.budgetCents, LIMITS.budgetMin, LIMITS.budgetMax, "The budget");
  const ms = Array.isArray(b.milestones) && b.milestones.length ? await plan(sql, b.milestones, { total: budget }) : [];
  const stored = ms.length ? ms.map((m) => ({ title: m.title, amountCents: m.amountCents, days: Math.max(1, Math.round((Date.parse(m.due) - Date.parse(today())) / 864e5)) })) : [];
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_gig_invites WHERE client_xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= LIMITS.invitesOut) throw new HttpError(400, `You have ${LIMITS.invitesOut} invitations waiting. Wait for answers or cancel one.`);
  const made = await sql`
    INSERT INTO biz_gig_invites (client_xuid, client_name, client_user_id, freelancer_xuid, freelancer_name, freelancer_user_id, title, description, budget_cents, days, milestones)
    SELECT ${who.xuid}::text, ${who.name}::text, ${who.user.id}::bigint, ${target.xuid}::text, ${target.name}::text, ${target.userId}::bigint, ${title}::text, ${description}::text, ${budget}::bigint, ${days}::int, ${JSON.stringify(stored)}::jsonb
     WHERE NOT EXISTS (SELECT 1 FROM biz_gig_invites WHERE client_xuid = ${who.xuid} AND freelancer_xuid = ${target.xuid} AND status = 'pending')
       AND (SELECT count(*) FROM biz_gig_invites WHERE client_xuid = ${who.xuid} AND status = 'pending') < ${LIMITS.invitesOut}::int
    RETURNING id`;
  if (!made.length) throw new HttpError(409, `You already have an invitation waiting for ${target.name}.`);
  const id = Number(made[0].id);
  await tell(env, [target.userId], "You've been invited to a job", `${who.name} wants to hire you for "${title}" (${dollars(budget)}).`, `gigs:i${id}:new`, `/#/projects/i${id}`);
  return json({ ok: true, id, message: `Invitation sent to ${target.name}. They can accept or decline.` });
}

// POST /api/biz/gig-invites/:id/:action  (accept | decline | cancel)
export async function inviteAct(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: `inv${params.action}` });
  const [inv] = await sql`SELECT * FROM biz_gig_invites WHERE id = ${num(params.id)}`;
  if (!inv) throw new HttpError(404, "Invitation not found.");
  const id = Number(inv.id), a = params.action;
  if (a === "cancel") {
    if (inv.client_xuid !== who.xuid) throw new HttpError(403, "That isn't your invitation.");
    const done = await sql`UPDATE biz_gig_invites SET status = 'cancelled', answered_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That invitation was already answered.");
    await tell(env, [inv.freelancer_user_id], "Invitation withdrawn", `${inv.client_name} withdrew the invitation for "${inv.title}".`, `gigs:i${id}:cancel`, `/#/projects/i${id}`);
    return json({ ok: true, message: "Invitation cancelled." });
  }
  if (inv.freelancer_xuid !== who.xuid) throw new HttpError(403, "That invitation isn't addressed to you.");
  if (a === "decline") {
    const done = await sql`UPDATE biz_gig_invites SET status = 'declined', answered_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That invitation was already answered.");
    await tell(env, [inv.client_user_id], "Invitation declined", `${inv.freelancer_name} declined "${inv.title}".`, `gigs:i${id}:decline`, `/#/projects/i${id}`);
    return json({ ok: true, message: "Invitation declined." });
  }
  if (a !== "accept") throw new HttpError(404, "Unknown action.");
  if ((await activeGigCount(sql, who.xuid)) >= LIMITS.activeGigs) throw new HttpError(400, `You can have ${LIMITS.activeGigs} gigs running at once.`);
  const budget = Number(inv.budget_cents);
  const ms = (inv.milestones || []).length ? await plan(sql, inv.milestones, { total: budget })
    : await plan(sql, [], { fallback: { title: String(inv.title).slice(0, 60), amountCents: budget, days: Number(inv.days) } });
  const got = await sql`
    WITH i AS (UPDATE biz_gig_invites SET status = 'accepted', answered_at = now() WHERE id = ${id} AND status = 'pending' AND freelancer_xuid = ${who.xuid} AND expires_at > now() RETURNING *),
         g AS (INSERT INTO biz_gigs (client_xuid, client_name, client_user_id, freelancer_xuid, freelancer_name, freelancer_user_id, title, description, budget_cents, invite_id)
               SELECT client_xuid, client_name, client_user_id, freelancer_xuid, freelancer_name, ${who.user.id}::bigint, title, description, budget_cents, id FROM i RETURNING id),
         m AS (INSERT INTO biz_gig_milestones (gig_id, pos, title, amount_cents, due_date)
               SELECT (SELECT id FROM g), e.ord::int, e.v->>'title', (e.v->>'amountCents')::bigint, (e.v->>'due')::date
                 FROM jsonb_array_elements(${JSON.stringify(ms)}::jsonb) WITH ORDINALITY AS e(v, ord) WHERE EXISTS (SELECT 1 FROM g) RETURNING 1)
    SELECT (SELECT id FROM g) AS gig_id`;
  if (!got[0]?.gig_id) throw new HttpError(409, "That invitation was already answered or has expired.");
  const gigId = Number(got[0].gig_id);
  await logEv(sql, gigId, null, "created", who.name, `${who.name} accepted the invitation`);
  await tell(env, [inv.client_user_id], "Invitation accepted", `${who.name} accepted "${inv.title}". Fund the first milestone to get them started.`, `gigs:g${gigId}:new`, `/#/projects/g${gigId}`);
  return json({ ok: true, gigId, message: "You accepted. The client will fund the first milestone, and then you can start." });
}

// ---------- gigs ----------
const MS_FINAL = ["released", "refunded", "split", "cancelled"];
function fee(amount, bp) { return Math.floor((amount * bp + 5000) / 10000); }
async function loadGig(sql, who, id) {
  const [g] = await sql`SELECT * FROM biz_gigs WHERE id = ${num(id)}`;
  if (!g) throw new HttpError(404, "That gig isn't here.");
  const role = g.client_xuid === who.xuid ? "client" : g.freelancer_xuid === who.xuid ? "freelancer" : isStaff(who) ? "staff" : null;
  if (!role) throw new HttpError(404, "That gig isn't here.");
  return { g, role };
}
function msShape(m, bp, role) {
  const amount = Number(m.amount_cents);
  const f = fee(amount, bp);
  const settled = MS_FINAL.includes(m.state);
  return {
    id: Number(m.id), pos: Number(m.pos), title: m.title, amount, due: String(m.due_date).slice(0, 10), state: m.state, revisionsUsed: Number(m.revisions_used), revisionsLeft: Math.max(0, LIMITS.maxRevisions - Number(m.revisions_used)),
    revisionNote: m.revision_note, deliverable: m.submitted_at || m.deliverable_text || m.deliverable_link || (m.deliverable_images || []).length ? { text: m.deliverable_text, link: m.deliverable_link, images: m.deliverable_images || [] } : null,
    fundedAt: m.funded_at, submittedAt: m.submitted_at, settledAt: m.settled_at, autoReleaseAt: m.state === "submitted" ? new Date(new Date(m.submitted_at).getTime() + LIMITS.autoReleaseDays * 864e5).toISOString() : null,
    autoRefundAt: m.state === "held" && m.deadline_at ? m.deadline_at : null,
    fee: settled ? Number(m.fee_cents) : f, net: settled ? Number(m.freelancer_cents) - Number(m.fee_cents) : amount - f, refunded: Number(m.client_refund_cents),
    resolvedBy: m.resolved_by, dispute: m.state === "disputed" ? { reason: m.dispute_reason, by: m.dispute_by, at: m.disputed_at } : null,
    can: {
      fund: role === "client" && m.state === "pending",
      submit: role === "freelancer" && m.state === "held",
      approve: role === "client" && m.state === "submitted",
      revision: role === "client" && m.state === "submitted" && Number(m.revisions_used) < LIMITS.maxRevisions,
      dispute: (role === "client" && ["held", "submitted"].includes(m.state)) || (role === "freelancer" && m.state === "submitted"),
      refund: role === "freelancer" && ["held", "submitted"].includes(m.state),
    },
  };
}
async function threadInfo(sql, who, scope, ref) {
  const [r] = await sql`SELECT count(*)::int AS total,
      (SELECT count(*) FROM biz_gig_messages m WHERE m.scope = ${scope}::text AND m.ref_id = ${ref}::bigint AND m.sender_xuid <> ${visibleTo(who.xuid)}::text
         AND m.id > COALESCE((SELECT last_id FROM biz_gig_reads x WHERE x.scope = ${scope}::text AND x.ref_id = ${ref}::bigint AND x.xuid = ${visibleTo(who.xuid)}::text), 0))::int AS unread
    FROM biz_gig_messages WHERE scope = ${scope}::text AND ref_id = ${ref}::bigint`;
  return { total: r.total, unread: r.unread };
}

// GET /api/biz/gigs/:id
export async function getGig(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: false });
  const { g, role } = await loadGig(sql, who, params.id);
  const bp = await feeBpOf(env, sql, g.freelancer_xuid);
  const ms = await sql`SELECT * FROM biz_gig_milestones WHERE gig_id = ${Number(g.id)} ORDER BY pos`;
  const events = await sql`SELECT kind, actor, note, milestone_id, created_at FROM biz_gig_events WHERE gig_id = ${Number(g.id)} ORDER BY id DESC LIMIT 40`;
  const reviews = await sql`SELECT 'client' AS side, rating, body, created_at, updated_at, reviewer_name FROM biz_gig_reviews WHERE gig_id = ${Number(g.id)}
                            UNION ALL SELECT 'freelancer', rating, body, created_at, updated_at, reviewer_name FROM biz_gig_client_reviews WHERE gig_id = ${Number(g.id)}`;
  const mineReview = reviews.find((r) => r.side === role);
  const settledTotals = ms.reduce((a, m) => { if (MS_FINAL.includes(m.state)) { a.paid += Number(m.freelancer_cents) - Number(m.fee_cents); a.refunded += Number(m.client_refund_cents); a.fees += Number(m.fee_cents); } if (["held", "submitted", "disputed"].includes(m.state)) a.held += Number(m.amount_cents); return a; }, { paid: 0, refunded: 0, fees: 0, held: 0 });
  return json({
    ok: true, role, feePct: bp / 100, totals: settledTotals,
    gig: { id: Number(g.id), title: g.title, description: g.description, status: g.status, budget: Number(g.budget_cents), createdAt: g.created_at, completedAt: g.completed_at,
      client: { xuid: g.client_xuid, name: g.client_name }, freelancer: { xuid: g.freelancer_xuid, name: g.freelancer_name }, projectId: g.project_id ? Number(g.project_id) : null },
    milestones: ms.map((m) => msShape(m, bp, role)), events: events.map((e) => ({ kind: e.kind, actor: e.actor, note: e.note, milestoneId: e.milestone_id ? Number(e.milestone_id) : null, at: e.created_at })),
    thread: await threadInfo(sql, who, "gig", Number(g.id)),
    reviews: reviews.filter((r) => r.side).map((r) => ({ side: r.side, rating: Number(r.rating), body: r.body, at: r.created_at, by: r.reviewer_name })),
    myReview: mineReview ? { rating: Number(mineReview.rating), body: mineReview.body, canEdit: Date.now() - new Date(mineReview.created_at).getTime() < LIMITS.reviewEditDays * 864e5 } : null,
    canReview: g.status === "completed" && role !== "staff",
    canCancel: role === "client" && ["open", "active"].includes(g.status) && !ms.some((m) => ["funding", "held", "submitted", "disputed"].includes(m.state)),
  });
}

// recompute the gig's status from its milestones (safe to run any time)
export async function recompute(sql, gigId) {
  const r = await sql`
    WITH s AS (SELECT CASE
        WHEN EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${num(gigId)} AND state = 'disputed') THEN 'disputed'
        WHEN NOT EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${num(gigId)} AND state NOT IN ('released', 'refunded', 'split', 'cancelled'))
          THEN CASE WHEN EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${num(gigId)} AND freelancer_cents > 0) THEN 'completed' ELSE 'cancelled' END
        WHEN EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${num(gigId)} AND state = 'submitted') THEN 'delivered'
        WHEN EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${num(gigId)} AND state <> 'pending') THEN 'active'
        ELSE 'open' END AS st)
    UPDATE biz_gigs g SET status = s.st, completed_at = CASE WHEN s.st = 'completed' THEN COALESCE(g.completed_at, now()) ELSE g.completed_at END
      FROM s WHERE g.id = ${num(gigId)} AND g.status NOT IN ('completed', 'cancelled') RETURNING g.status`;
  return r[0]?.status || null;
}

// POST /api/biz/gigs/:id/cancel (the client, when no milestone has money in it)
export async function cancelGig(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "cancel" });
  const { g, role } = await loadGig(sql, who, params.id);
  if (role !== "client") throw new HttpError(403, "Only the client can cancel a gig.");
  const gid = Number(g.id);
  const done = await sql`
    WITH u AS (UPDATE biz_gigs SET status = 'cancelled' WHERE id = ${gid} AND client_xuid = ${who.xuid} AND status IN ('open', 'active')
                 AND NOT EXISTS (SELECT 1 FROM biz_gig_milestones WHERE gig_id = ${gid} AND state IN ('funding', 'held', 'submitted', 'disputed')) RETURNING id),
         m AS (UPDATE biz_gig_milestones SET state = 'cancelled' WHERE gig_id = ${gid} AND state = 'pending' AND EXISTS (SELECT 1 FROM u) RETURNING 1)
    SELECT (SELECT count(*) FROM u)::int AS n`;
  if (!done[0].n) throw new HttpError(409, "This gig can't be cancelled while money is held. Settle the milestones first.");
  await logEv(sql, gid, null, "cancelled", who.name);
  await tell(env, [g.freelancer_user_id], "Gig cancelled", `${who.name} cancelled "${g.title}". No money was held.`, `gigs:g${gid}:cancel`, `/#/projects/g${gid}`);
  return json({ ok: true, message: "Gig cancelled." });
}

// ---------- milestones: the escrow ----------
async function loadMs(sql, id) {
  const [m] = await sql`SELECT m.*, g.client_xuid, g.client_name, g.client_user_id, g.freelancer_xuid, g.freelancer_name, g.freelancer_user_id, g.status AS gig_status, g.title AS gig_title
                          FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE m.id = ${num(id)}`;
  if (!m) throw new HttpError(404, "Milestone not found.");
  return m;
}

// Pays out or refunds a milestone: ONE statement that changes the milestone and queues the money, guarded by its state.
// pct = the share (0 to 100) that goes to the freelancer; the rest goes back to the client. The fee is taken from the freelancer's share only.
// mode: 'any' | 'autorelease' (submitted 5+ days ago) | 'autorefund' (past its deadline, never delivered)
export async function settle(env, sql, m, { pct, by, from, mode = "any" }) {
  const bp = await feeBpOf(env, sql, m.freelancer_xuid);
  const final = pct >= 100 ? "released" : pct <= 0 ? "refunded" : "split";
  const rF = `Business gig #${m.gig_id}: payment for "${String(m.title).slice(0, 40)}"`;
  const rC = `Business gig #${m.gig_id}: refund for "${String(m.title).slice(0, 40)}"`;
  const r = await sql`
    WITH u AS (UPDATE biz_gig_milestones SET state = ${final}::text, settled_at = now(), resolved_by = ${by}::text,
                 freelancer_cents = (amount_cents * ${pct}::bigint) / 100,
                 client_refund_cents = amount_cents - (amount_cents * ${pct}::bigint) / 100,
                 fee_cents = (((amount_cents * ${pct}::bigint) / 100) * ${bp}::bigint + 5000) / 10000
               WHERE id = ${num(m.id)} AND state = ANY(${from}::text[])
                 AND (${mode}::text = 'any' OR (${mode}::text = 'autorelease' AND submitted_at < now() - ${LIMITS.autoReleaseDays}::int * interval '1 day')
                      OR (${mode}::text = 'autorefund' AND deadline_at < now()))
               RETURNING id, freelancer_cents, client_refund_cents, fee_cents),
         f AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${m.freelancer_xuid}::text, ${m.freelancer_name}::text, freelancer_cents - fee_cents, ${rF}::text FROM u WHERE freelancer_cents - fee_cents > 0 RETURNING 1),
         c AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${m.client_xuid}::text, ${m.client_name}::text, client_refund_cents, ${rC}::text FROM u WHERE client_refund_cents > 0 RETURNING 1)
    SELECT (SELECT count(*) FROM u)::int AS n, (SELECT fee_cents FROM u) AS fee`;
  if (!r[0]?.n) return false;
  await sendRewards(env, sql).catch(() => {});
  const amount = Number(m.amount_cents), gross = Math.floor((amount * pct) / 100), f = fee(gross, bp);
  const gid = Number(m.gig_id);
  const what = final === "released" ? `Released ${dollars(gross - f)} to ${m.freelancer_name}${f ? ` (${dollars(f)} fee)` : ""}` : final === "refunded" ? `Refunded ${dollars(amount)} to ${m.client_name}`
    : `Split: ${dollars(gross - f)} to ${m.freelancer_name}, ${dollars(amount - gross)} back to ${m.client_name}`;
  await logEv(sql, gid, m.id, final, by, what);
  const status = await recompute(sql, gid);
  const link = `/#/projects/g${gid}`;
  const fMsg = final === "refunded" ? `"${m.title}" was refunded to the client.` : `${dollars(gross - f)} for "${m.title}" is on its way to you${f ? ` (after a ${dollars(f)} fee)` : ""}.`;
  const cMsg = final === "released" ? `${dollars(gross)} for "${m.title}" went to ${m.freelancer_name}.` : final === "refunded" ? `${dollars(amount)} for "${m.title}" is on its way back to you.` : `${dollars(amount - gross)} for "${m.title}" is on its way back to you.`;
  await tell(env, [m.freelancer_user_id], by.startsWith("Auto") || by.startsWith("Staff") ? "Payment update" : "Milestone settled", fMsg, `gigs:ms${m.id}:set:f`, link);
  await tell(env, [m.client_user_id], by.startsWith("Auto") || by.startsWith("Staff") ? "Payment update" : "Milestone settled", cMsg, `gigs:ms${m.id}:set:c`, link);
  if (status === "completed") await tell(env, [m.client_user_id, m.freelancer_user_id], "Gig complete", `"${m.gig_title}" is complete. Leave a review to help others.`, `gigs:g${gid}:done`, link);
  return true;
}

// POST /api/biz/gig-milestones/:id/:action
export async function milestoneAct(request, env, ctx, url, params) {
  const a = params.action;
  const { sql, who } = await start(request, env, { write: true, key: `ms${a}`, link: a !== "resolve" });
  const b = await body(request);
  const m = await loadMs(sql, params.id);
  const id = Number(m.id), gid = Number(m.gig_id), link = `/#/projects/g${gid}`;
  if (a === "resolve") return resolveDispute(env, sql, who, m, b);
  const isClient = m.client_xuid === who.xuid, isFree = m.freelancer_xuid === who.xuid;
  if (!isClient && !isFree) throw new HttpError(404, "Milestone not found.");
  if (a === "fund") {
    if (!isClient) throw new HttpError(403, "Only the client can fund a milestone.");
    if (["completed", "cancelled"].includes(m.gig_status)) throw new HttpError(409, "This gig is closed.");
    if (m.state !== "pending") throw new HttpError(409, "This milestone is already funded.");
    if (b.expectCents != null && Number(b.expectCents) !== Number(m.amount_cents)) throw new HttpError(409, "The amount changed. Refresh and check it again.");
    const amount = Number(m.amount_cents);
    const claim = await sql`UPDATE biz_gig_milestones SET state = 'funding', funding_at = now() WHERE id = ${id} AND state = 'pending' RETURNING id`;
    if (!claim.length) throw new HttpError(409, "This milestone is already being funded.");
    try { await debit(env, who.xuid, amount, `Gig escrow #${gid}: ${String(m.title).slice(0, 40)}`); }
    catch (e) { await sql`UPDATE biz_gig_milestones SET state = 'pending', funding_at = NULL WHERE id = ${id} AND state = 'funding'`; throw e; }   // nothing was taken
    let held = [];
    try {
      held = await sql`UPDATE biz_gig_milestones SET state = 'held', funded_at = now(), deadline_at = GREATEST(due_date::timestamptz + ${LIMITS.refundGraceDays}::int * interval '1 day', now() + ${LIMITS.minRunwayDays}::int * interval '1 day')
                        WHERE id = ${id} AND state = 'funding' RETURNING id`;
    } catch { held = []; }
    if (!held.length) {   // never lose the client's money: give it back
      await pay(env, sql, who.xuid, who.name, amount, `Business gig #${gid}: escrow refund`);
      await sql`UPDATE biz_gig_milestones SET state = 'pending', funding_at = NULL WHERE id = ${id} AND state = 'funding'`;
      throw new HttpError(409, "The milestone couldn't be funded. Your money is on its way back.");
    }
    await logEv(sql, gid, id, "funded", who.name, `${dollars(amount)} held`);
    await recompute(sql, gid);
    await tell(env, [m.freelancer_user_id], "Milestone funded", `${who.name} put ${dollars(amount)} on hold for "${m.title}". You can start.`, `gigs:ms${id}:fund`, link);
    return json({ ok: true, message: `${dollars(amount)} is held safely. ${m.freelancer_name} can start now.` });
  }
  if (a === "submit") {
    if (!isFree) throw new HttpError(403, "Only the freelancer can deliver work.");
    const t = await text(sql, b.text, 1000, "Your note");
    const l = safeLink(b.link);
    const imgs = await pictures(sql, who, b.images, 3);
    if (!t && !l && !imgs.length) throw new HttpError(400, "Add a note, a link or a picture so the client can see what you did.");
    const done = await sql`UPDATE biz_gig_milestones SET state = 'submitted', submitted_at = now(), deliverable_text = ${t}::text, deliverable_link = ${l}::text, deliverable_images = ${JSON.stringify(imgs)}::jsonb, revision_note = ''
                             WHERE id = ${id} AND state = 'held' RETURNING id`;
    if (!done.length) throw new HttpError(409, "That milestone can't be delivered right now.");
    await logEv(sql, gid, id, "submitted", who.name, t.slice(0, 120));
    await recompute(sql, gid);
    await tell(env, [m.client_user_id], "Work delivered", `${who.name} delivered "${m.title}". Approve it, ask for changes, or it's paid out automatically in ${LIMITS.autoReleaseDays} days.`, `gigs:ms${id}:sub`, link);
    return json({ ok: true, message: `Delivered. ${m.client_name} has ${LIMITS.autoReleaseDays} days to review it.` });
  }
  if (a === "approve") {
    if (!isClient) throw new HttpError(403, "Only the client can approve.");
    if (!(await settle(env, sql, m, { pct: 100, by: who.name, from: ["submitted"] }))) throw new HttpError(409, "This milestone was already settled or isn't waiting for approval.");
    return json({ ok: true, message: "Approved. The payment is on its way to the freelancer." });
  }
  if (a === "revision") {
    if (!isClient) throw new HttpError(403, "Only the client can ask for changes.");
    const note = await text(sql, b.note, 400, "What should change", 5);
    const done = await sql`UPDATE biz_gig_milestones SET state = 'held', revision_note = ${note}::text, revisions_used = revisions_used + 1, submitted_at = NULL,
                             deadline_at = GREATEST(deadline_at, now() + ${LIMITS.refundGraceDays}::int * interval '1 day')
                             WHERE id = ${id} AND state = 'submitted' AND revisions_used < ${LIMITS.maxRevisions}::int RETURNING id`;
    if (!done.length) throw new HttpError(409, m.state === "submitted" ? `You've used both revisions. Approve the work or open a dispute.` : "That milestone isn't waiting for a review.");
    await logEv(sql, gid, id, "revision", who.name, note.slice(0, 120));
    await recompute(sql, gid);
    await tell(env, [m.freelancer_user_id], "Changes requested", `${who.name} asked for changes on "${m.title}".`, `gigs:ms${id}:rev`, link);
    return json({ ok: true, message: "Sent back to the freelancer with your note." });
  }
  if (a === "dispute") {
    const reason = await text(sql, b.reason, 400, "Reason", 10);
    const from = isClient ? ["held", "submitted"] : ["submitted"];
    const done = await sql`UPDATE biz_gig_milestones SET state = 'disputed', dispute_reason = ${reason}::text, dispute_by = ${who.name}::text, disputed_at = now() WHERE id = ${id} AND state = ANY(${from}::text[]) RETURNING id`;
    if (!done.length) throw new HttpError(409, "This milestone can't be disputed right now.");
    await logEv(sql, gid, id, "disputed", who.name, reason.slice(0, 160));
    await recompute(sql, gid);
    await tell(env, [isClient ? m.freelancer_user_id : m.client_user_id], "Dispute opened", `${who.name} opened a dispute on "${m.title}". The money stays held until staff settle it.`, `gigs:ms${id}:disp`, link);
    return json({ ok: true, message: "Dispute opened. The money stays held until staff settle it. Add any details in the gig chat." });
  }
  if (a === "refund") {
    if (!isFree) throw new HttpError(403, "Only the freelancer can give the money back.");
    if (!(await settle(env, sql, m, { pct: 0, by: who.name, from: ["held", "submitted"] }))) throw new HttpError(409, "This milestone can't be refunded right now.");
    return json({ ok: true, message: "Refunded to the client." });
  }
  throw new HttpError(404, "Unknown action.");
}

// staff: POST /api/biz/gig-milestones/:id/resolve { to: 'freelancer' | 'client' | 'split', percent? }
async function resolveDispute(env, sql, who, m, b) {
  if (!isStaff(who)) throw new HttpError(403, "Only staff who manage the economy can settle disputes.");
  if (who.xuid && (who.xuid === m.client_xuid || who.xuid === m.freelancer_xuid)) throw new HttpError(403, "You can't settle a dispute you're part of.");
  let pct;
  if (b.to === "freelancer") pct = 100; else if (b.to === "client") pct = 0;
  else if (b.to === "split") pct = intIn(b.percent, 1, 99, "The freelancer's share (percent)");
  else throw new HttpError(400, "Choose: freelancer, client or split.");
  const by = `Staff: ${who.name}`;
  if (!(await settle(env, sql, m, { pct, by, from: ["disputed"] }))) throw new HttpError(409, "That dispute was already settled.");
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}, 'gig_dispute_resolve', ${JSON.stringify({ milestone: Number(m.id), gig: Number(m.gig_id), to: b.to, percent: pct })}::jsonb)`.catch(() => {});
  return json({ ok: true, message: pct === 100 ? "Paid to the freelancer." : pct === 0 ? "Refunded to the client." : `Split: ${pct}% to the freelancer, the rest back to the client.` });
}

// GET /api/biz/gigs/admin/disputes (staff)
export async function adminDisputes(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  if (!isStaff(who)) throw new HttpError(403, "Staff only.");
  const rows = await sql`SELECT m.id, m.gig_id, m.title, m.amount_cents, m.dispute_reason, m.dispute_by, m.disputed_at, m.revisions_used, m.deliverable_text, m.deliverable_link, m.deliverable_images, m.submitted_at,
                                g.title AS gig_title, g.client_name, g.freelancer_name FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE m.state = 'disputed' ORDER BY m.disputed_at LIMIT 100`;
  const stuck = await sql`SELECT m.id, m.gig_id, m.title, m.amount_cents, m.funding_at, g.client_name, g.freelancer_name FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id
                           WHERE m.state = 'funding' AND m.funding_at < now() - interval '15 minutes' ORDER BY m.funding_at LIMIT 50`;
  return json({ ok: true,
    disputes: rows.map((r) => ({ id: Number(r.id), gigId: Number(r.gig_id), gigTitle: r.gig_title, title: r.title, amount: Number(r.amount_cents), reason: r.dispute_reason, by: r.dispute_by, at: r.disputed_at,
      client: r.client_name, freelancer: r.freelancer_name, revisions: Number(r.revisions_used), deliverable: { text: r.deliverable_text, link: r.deliverable_link, images: r.deliverable_images || [] }, submittedAt: r.submitted_at })),
    stuck: stuck.map((r) => ({ id: Number(r.id), gigId: Number(r.gig_id), title: r.title, amount: Number(r.amount_cents), since: r.funding_at, client: r.client_name, freelancer: r.freelancer_name })) });
}
// GET /api/biz/gigs/admin/gig/:id (staff): the full gig with chat and history, for a dispute
export async function adminGig(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: false });
  if (!isStaff(who)) throw new HttpError(403, "Staff only.");
  const [g] = await sql`SELECT id FROM biz_gigs WHERE id = ${num(params.id)}`;
  if (!g) throw new HttpError(404, "That gig isn't here.");
  const messages = await sql`SELECT sender_name, body, created_at FROM biz_gig_messages WHERE scope = 'gig' AND ref_id = ${num(params.id)} ORDER BY id DESC LIMIT 60`;
  const events = await sql`SELECT kind, actor, note, created_at FROM biz_gig_events WHERE gig_id = ${num(params.id)} ORDER BY id DESC LIMIT 40`;
  return json({ ok: true, messages: messages.reverse().map((x) => ({ by: x.sender_name, body: x.body, at: x.created_at })), events: events.map((e) => ({ kind: e.kind, actor: e.actor, note: e.note, at: e.created_at })) });
}
// POST /api/biz/gigs/admin/fix { milestoneId, to: 'held' | 'pending' } (staff): a funding that never finished (the server stopped in the middle)
export async function adminFix(request, env) {
  const { sql, who } = await start(request, env, { write: true, key: "fix", link: false });
  if (!isStaff(who)) throw new HttpError(403, "Staff only.");
  const b = await body(request);
  if (!["held", "pending"].includes(b.to)) throw new HttpError(400, "Choose held or pending.");
  const id = num(b.milestoneId);
  const done = b.to === "held"
    ? await sql`UPDATE biz_gig_milestones SET state = 'held', funded_at = now(), deadline_at = GREATEST(due_date::timestamptz + ${LIMITS.refundGraceDays}::int * interval '1 day', now() + ${LIMITS.minRunwayDays}::int * interval '1 day') WHERE id = ${id} AND state = 'funding' AND funding_at < now() - interval '15 minutes' RETURNING gig_id`
    : await sql`UPDATE biz_gig_milestones SET state = 'pending', funding_at = NULL WHERE id = ${id} AND state = 'funding' AND funding_at < now() - interval '15 minutes' RETURNING gig_id`;
  if (!done.length) throw new HttpError(409, "That milestone isn't stuck any more.");
  await recompute(sql, done[0].gig_id);
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${who.user.id}, 'gig_funding_fix', ${JSON.stringify({ milestone: id, to: b.to })}::jsonb)`.catch(() => {});
  return json({ ok: true, message: b.to === "held" ? "Marked as funded." : "Reset to unfunded." });
}

// ---------- messages ----------
// A thread belongs to a gig, an invitation, or a proposal. Only the two people involved can read and write (staff may read a gig's chat).
async function threadParties(sql, who, scope, ref) {
  let r;
  if (scope === "gig") {
    [r] = await sql`SELECT client_xuid AS a, client_name AS an, client_user_id AS au, freelancer_xuid AS b, freelancer_name AS bn, freelancer_user_id AS bu, title, status IN ('completed', 'cancelled') AS closed FROM biz_gigs WHERE id = ${ref}`;
  } else if (scope === "invite") {
    [r] = await sql`SELECT client_xuid AS a, client_name AS an, client_user_id AS au, freelancer_xuid AS b, freelancer_name AS bn, freelancer_user_id AS bu, title, status NOT IN ('pending', 'accepted') AS closed FROM biz_gig_invites WHERE id = ${ref}`;
  } else if (scope === "proposal") {
    [r] = await sql`SELECT p.client_xuid AS a, p.client_name AS an, p.client_user_id AS au, pr.freelancer_xuid AS b, pr.freelancer_name AS bn, pr.freelancer_user_id AS bu, p.title, pr.status NOT IN ('sent', 'shortlisted', 'accepted') AS closed
                      FROM biz_gig_proposals pr JOIN biz_projects p ON p.id = pr.project_id WHERE pr.id = ${ref}`;
  } else throw new HttpError(404, "Unknown chat.");
  if (!r) throw new HttpError(404, "That chat isn't here.");
  const side = who.xuid === r.a ? "a" : who.xuid === r.b ? "b" : null;
  const staff = !side && scope === "gig" && isStaff(who);
  if (!side && !staff) throw new HttpError(404, "That chat isn't here.");
  const other = side === "a" ? { xuid: r.b, name: r.bn, userId: r.bu } : { xuid: r.a, name: r.an, userId: r.au };
  return { title: r.title, closed: r.closed, other, side, staff };
}
const scopeOk = (s) => ["gig", "invite", "proposal"].includes(s);

// GET /api/biz/gig-threads/:scope/:ref
export async function threadGet(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: false });
  if (!scopeOk(params.scope)) throw new HttpError(404, "Unknown chat.");
  const ref = num(params.ref);
  const t = await threadParties(sql, who, params.scope, ref);
  const rows = await sql`SELECT id, sender_xuid, sender_name, body, created_at FROM biz_gig_messages WHERE scope = ${params.scope}::text AND ref_id = ${ref}::bigint ORDER BY id DESC LIMIT 100`;
  rows.reverse();
  if (rows.length && who.xuid && !t.staff) {
    await sql`INSERT INTO biz_gig_reads (scope, ref_id, xuid, last_id) VALUES (${params.scope}::text, ${ref}::bigint, ${who.xuid}::text, ${Number(rows[rows.length - 1].id)}::bigint)
              ON CONFLICT (scope, ref_id, xuid) DO UPDATE SET last_id = GREATEST(biz_gig_reads.last_id, EXCLUDED.last_id)`;
  }
  return json({ ok: true, title: t.title, closed: t.closed, with: t.other.name, max: LIMITS.messageMax, readOnly: t.staff,
    messages: rows.map((r) => ({ id: Number(r.id), mine: r.sender_xuid === who.xuid, by: r.sender_name, body: r.body, at: r.created_at })) });
}
// POST /api/biz/gig-threads/:scope/:ref { body }
export async function threadPost(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "msg" });
  if (!scopeOk(params.scope)) throw new HttpError(404, "Unknown chat.");
  const ref = num(params.ref);
  const t = await threadParties(sql, who, params.scope, ref);
  if (t.staff) throw new HttpError(403, "Staff can read this chat but not write in it.");
  if (t.closed) throw new HttpError(409, "This chat is closed.");
  const b = await body(request, 4000);
  const msg = await text(sql, b.body, LIMITS.messageMax, "Message", 1);
  const made = await sql`INSERT INTO biz_gig_messages (scope, ref_id, sender_xuid, sender_name, body)
                           SELECT ${params.scope}::text, ${ref}::bigint, ${who.xuid}::text, ${who.name}::text, ${msg}::text
                            WHERE (SELECT count(*) FROM biz_gig_messages WHERE scope = ${params.scope}::text AND ref_id = ${ref}::bigint) < ${LIMITS.messages}::int RETURNING id, created_at`;
  if (!made.length) throw new HttpError(429, `This chat is full (${LIMITS.messages} messages).`);
  await sql`INSERT INTO biz_gig_reads (scope, ref_id, xuid, last_id) VALUES (${params.scope}::text, ${ref}::bigint, ${who.xuid}::text, ${Number(made[0].id)}::bigint)
            ON CONFLICT (scope, ref_id, xuid) DO UPDATE SET last_id = GREATEST(biz_gig_reads.last_id, EXCLUDED.last_id)`;
  const where = params.scope === "gig" ? `g${ref}` : params.scope === "invite" ? `i${ref}` : null;
  let linkTo = where ? `/#/projects/${where}` : "/#/projects/my";
  if (params.scope === "proposal") { const [p] = await sql`SELECT project_id FROM biz_gig_proposals WHERE id = ${ref}`; if (p) linkTo = `/#/projects/${Number(p.project_id)}`; }
  await tell(env, [t.other.userId], `New message from ${who.name}`, msg.slice(0, 80), `gigs:msg:${params.scope}:${ref}`, linkTo);
  return json({ ok: true, id: Number(made[0].id), at: made[0].created_at });
}

// ---------- reviews ----------
// POST /api/biz/gigs/:id/review { rating, body }   (client reviews the freelancer; freelancer reviews the client; editable for 7 days)
export async function reviewGig(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { write: true, key: "review" });
  const { g, role } = await loadGig(sql, who, params.id);
  if (role === "staff") throw new HttpError(403, "Only the people on the gig can review it.");
  if (g.status !== "completed") throw new HttpError(409, "You can review once the gig is complete.");
  const b = await body(request);
  const rating = intIn(b.rating, 1, 5, "The rating");
  const msg = await text(sql, b.body, 400, "Review");
  const gid = Number(g.id);
  const [x, xn] = role === "client" ? [g.freelancer_xuid, g.freelancer_name] : [g.client_xuid, g.client_name];
  void xn;
  const done = role === "client"
    ? await sql`INSERT INTO biz_gig_reviews (gig_id, reviewer_xuid, reviewer_name, reviewee_xuid, rating, body) VALUES (${gid}::bigint, ${who.xuid}::text, ${who.name}::text, ${x}::text, ${rating}::int, ${msg}::text)
                ON CONFLICT (gig_id, reviewer_xuid) DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body, updated_at = now() WHERE biz_gig_reviews.created_at > now() - ${LIMITS.reviewEditDays}::int * interval '1 day' RETURNING id`
    : await sql`INSERT INTO biz_gig_client_reviews (gig_id, reviewer_xuid, reviewer_name, reviewee_xuid, rating, body) VALUES (${gid}::bigint, ${who.xuid}::text, ${who.name}::text, ${x}::text, ${rating}::int, ${msg}::text)
                ON CONFLICT (gig_id, reviewer_xuid) DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body, updated_at = now() WHERE biz_gig_client_reviews.created_at > now() - ${LIMITS.reviewEditDays}::int * interval '1 day' RETURNING id`;
  if (!done.length) throw new HttpError(409, `Reviews can be edited for ${LIMITS.reviewEditDays} days.`);
  await tell(env, [role === "client" ? g.freelancer_user_id : g.client_user_id], "New review", `${who.name} left you a ${rating}-star review.`, `gigs:g${gid}:rev:${role}`, `/#/projects/g${gid}`);
  return json({ ok: true, message: "Thanks. Your review is saved." });
}
// GET /api/biz/gigs/reviews/:xuid -> what people say about a member as a freelancer and as a client
export async function reviewsOf(request, env, ctx, url, params) {
  const { sql } = await start(request, env, { link: false });
  const x = String(params.xuid || "");
  const [f, c] = await Promise.all([
    sql`SELECT reviewer_name, rating, body, created_at FROM biz_gig_reviews WHERE reviewee_xuid = ${x} ORDER BY id DESC LIMIT 20`,
    sql`SELECT reviewer_name, rating, body, created_at FROM biz_gig_client_reviews WHERE reviewee_xuid = ${x} ORDER BY id DESC LIMIT 20`,
  ]);
  const shape = (rows) => rows.map((r) => ({ by: r.reviewer_name, rating: Number(r.rating), body: r.body, at: r.created_at }));
  return json({ ok: true, freelancer: { ...(await ratingOf(sql, "biz_gig_reviews", x)), reviews: shape(f) }, client: { ...(await ratingOf(sql, "biz_gig_client_reviews", x)), reviews: shape(c) } });
}

// ---------- my work, and the home widget ----------
// GET /api/biz/gigs/my
export async function myWork(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  if (!who.xuid) return json({ ok: true, linked: false, projects: [], proposals: [], gigs: [], invites: { incoming: [], outgoing: [] } });
  const x = who.xuid;
  const [projects, proposals, gigs, incoming, outgoing] = await Promise.all([
    sql`SELECT id, title, category, budget_min_cents, budget_max_cents, status, visibility, proposals_count, created_at, expires_at,
               (SELECT count(*) FROM biz_gig_proposals pr WHERE pr.project_id = biz_projects.id AND pr.status = 'sent')::int AS fresh
          FROM biz_projects WHERE client_xuid = ${x} ORDER BY (status = 'open') DESC, id DESC LIMIT 60`,
    sql`SELECT pr.id, pr.project_id, pr.price_cents, pr.days, pr.status, pr.created_at, p.title, p.client_name, p.status AS project_status,
               (SELECT id FROM biz_gigs g WHERE g.proposal_id = pr.id) AS gig_id
          FROM biz_gig_proposals pr JOIN biz_projects p ON p.id = pr.project_id WHERE pr.freelancer_xuid = ${x} ORDER BY pr.id DESC LIMIT 60`,
    sql`SELECT g.id, g.title, g.status, g.budget_cents, g.client_xuid, g.client_name, g.freelancer_name, g.created_at, g.completed_at,
               (SELECT count(*) FROM biz_gig_milestones m WHERE m.gig_id = g.id)::int AS ms_total,
               (SELECT count(*) FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state IN ('released', 'refunded', 'split', 'cancelled'))::int AS ms_done,
               (SELECT count(*) FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state = 'pending')::int AS ms_unfunded,
               (SELECT count(*) FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state = 'held')::int AS ms_held,
               (SELECT count(*) FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state = 'submitted')::int AS ms_review,
               (SELECT count(*) FROM biz_gig_messages m WHERE m.scope = 'gig' AND m.ref_id = g.id AND m.sender_xuid <> ${x}
                  AND m.id > COALESCE((SELECT last_id FROM biz_gig_reads r WHERE r.scope = 'gig' AND r.ref_id = g.id AND r.xuid = ${x}), 0))::int AS unread
          FROM biz_gigs g WHERE g.client_xuid = ${x} OR g.freelancer_xuid = ${x} ORDER BY g.id DESC LIMIT 100`,
    sql`SELECT id, client_name, title, budget_cents, days, status, created_at, expires_at FROM biz_gig_invites WHERE freelancer_xuid = ${x} AND status = 'pending' AND expires_at > now() ORDER BY id DESC LIMIT 30`,
    sql`SELECT id, freelancer_name, title, budget_cents, status, created_at FROM biz_gig_invites WHERE client_xuid = ${x} AND status IN ('pending', 'declined') ORDER BY id DESC LIMIT 30`,
  ]);
  return json({ ok: true, linked: true,
    projects: projects.map((p) => ({ id: Number(p.id), title: p.title, category: p.category, budget: { min: Number(p.budget_min_cents), max: Number(p.budget_max_cents) }, status: p.status, visibility: p.visibility, proposals: Number(p.proposals_count), fresh: Number(p.fresh), at: p.created_at, expiresAt: p.expires_at })),
    proposals: proposals.map((p) => ({ id: Number(p.id), projectId: Number(p.project_id), title: p.title, client: p.client_name, price: Number(p.price_cents), days: Number(p.days), status: p.status, projectStatus: p.project_status, gigId: p.gig_id ? Number(p.gig_id) : null, at: p.created_at })),
    gigs: gigs.map((g) => ({ id: Number(g.id), title: g.title, status: g.status, budget: Number(g.budget_cents), role: g.client_xuid === x ? "client" : "freelancer", other: g.client_xuid === x ? g.freelancer_name : g.client_name,
      milestones: { total: g.ms_total, done: g.ms_done, unfunded: g.ms_unfunded, held: g.ms_held, review: g.ms_review }, unread: Number(g.unread), at: g.created_at, completedAt: g.completed_at })),
    invites: { incoming: incoming.map((i) => ({ id: Number(i.id), from: i.client_name, title: i.title, budget: Number(i.budget_cents), days: Number(i.days), at: i.created_at, expiresAt: i.expires_at })),
      outgoing: outgoing.map((i) => ({ id: Number(i.id), to: i.freelancer_name, title: i.title, budget: Number(i.budget_cents), status: i.status, at: i.created_at })) } });
}

// GET /api/biz/gigs/widget: what needs this member's action, in one short list
export async function widget(request, env) {
  const { sql, who } = await start(request, env, { link: false });
  if (!who.xuid) return json({ ok: true, items: [] });
  const x = who.xuid, items = [];
  const [review, fund, fix, deliver, inv, props, unread] = await Promise.all([
    sql`SELECT m.id, m.title, m.amount_cents, g.id AS gid, g.title AS gt, g.freelancer_name FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE g.client_xuid = ${x} AND m.state = 'submitted' ORDER BY m.submitted_at LIMIT 10`,
    sql`SELECT g.id AS gid, g.title AS gt, g.freelancer_name, (SELECT m.amount_cents FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state = 'pending' ORDER BY m.pos LIMIT 1) AS amount FROM biz_gigs g
         WHERE g.client_xuid = ${x} AND g.status IN ('open', 'active') AND NOT EXISTS (SELECT 1 FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state IN ('held', 'submitted', 'funding', 'disputed')) AND EXISTS (SELECT 1 FROM biz_gig_milestones m WHERE m.gig_id = g.id AND m.state = 'pending') LIMIT 10`,
    sql`SELECT m.id, m.title, g.id AS gid, g.client_name FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE g.freelancer_xuid = ${x} AND m.state = 'held' AND m.revision_note <> '' LIMIT 10`,
    sql`SELECT m.id, m.title, m.due_date, g.id AS gid, g.client_name FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE g.freelancer_xuid = ${x} AND m.state = 'held' AND m.revision_note = '' ORDER BY m.due_date LIMIT 10`,
    sql`SELECT id, client_name, title, budget_cents FROM biz_gig_invites WHERE freelancer_xuid = ${x} AND status = 'pending' AND expires_at > now() LIMIT 10`,
    sql`SELECT p.id, p.title, count(*)::int AS n FROM biz_projects p JOIN biz_gig_proposals pr ON pr.project_id = p.id AND pr.status = 'sent' WHERE p.client_xuid = ${x} AND p.status = 'open' GROUP BY p.id, p.title ORDER BY p.id DESC LIMIT 10`,
    sql`SELECT g.id, g.title, count(*)::int AS n FROM biz_gigs g JOIN biz_gig_messages m ON m.scope = 'gig' AND m.ref_id = g.id AND m.sender_xuid <> ${x}
         WHERE (g.client_xuid = ${x} OR g.freelancer_xuid = ${x}) AND g.status IN ('open', 'active', 'delivered', 'disputed')
           AND m.id > COALESCE((SELECT last_id FROM biz_gig_reads r WHERE r.scope = 'gig' AND r.ref_id = g.id AND r.xuid = ${x}), 0) GROUP BY g.id, g.title LIMIT 10`,
  ]);
  for (const r of review) items.push({ kind: "approve", title: `Review "${r.title}"`, sub: `${r.freelancer_name} delivered · ${dollars(r.amount_cents)}`, href: `#/projects/g${r.gid}` });
  for (const r of inv) items.push({ kind: "invite", title: `${r.client_name} invited you`, sub: `${r.title} · ${dollars(r.budget_cents)}`, href: `#/projects/i${r.id}` });
  for (const r of fund) items.push({ kind: "fund", title: `Fund the next milestone`, sub: `${r.gt} · ${r.freelancer_name} is waiting${r.amount ? ` · ${dollars(r.amount)}` : ""}`, href: `#/projects/g${r.gid}` });
  for (const r of fix) items.push({ kind: "revision", title: `Changes requested on "${r.title}"`, sub: r.client_name, href: `#/projects/g${r.gid}` });
  for (const r of props) items.push({ kind: "proposals", title: `${r.n} new proposal${r.n === 1 ? "" : "s"}`, sub: r.title, href: `#/projects/${Number(r.id)}` });
  for (const r of deliver) items.push({ kind: "deliver", title: `Deliver "${r.title}"`, sub: `${r.client_name} · due ${String(r.due_date).slice(0, 10)}`, href: `#/projects/g${r.gid}` });
  for (const r of unread) items.push({ kind: "message", title: `${r.n} new message${r.n === 1 ? "" : "s"}`, sub: r.title, href: `#/projects/g${Number(r.id)}` });
  return json({ ok: true, items: items.slice(0, 12) });
}

// GET /api/biz/gig-invites/:id
export async function getInvite(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, { link: false });
  const [i] = await sql`SELECT * FROM biz_gig_invites WHERE id = ${num(params.id)}`;
  if (!i || (i.client_xuid !== who.xuid && i.freelancer_xuid !== who.xuid)) throw new HttpError(404, "That invitation isn't here.");
  const [g] = await sql`SELECT id FROM biz_gigs WHERE invite_id = ${Number(i.id)}`;
  return json({ ok: true, role: i.client_xuid === who.xuid ? "client" : "freelancer", gigId: g ? Number(g.id) : null,
    invite: { id: Number(i.id), title: i.title, description: i.description, budget: Number(i.budget_cents), days: Number(i.days), milestones: i.milestones || [], status: i.status === "pending" && new Date(i.expires_at) < new Date() ? "expired" : i.status, at: i.created_at, expiresAt: i.expires_at,
      client: { xuid: i.client_xuid, name: i.client_name }, freelancer: { xuid: i.freelancer_xuid, name: i.freelancer_name } },
    feePct: (await feeBpOf(env, sql, i.freelancer_xuid)) / 100, thread: await threadInfo(sql, who, "invite", Number(i.id)) });
}

// ---------- the 5-minute job ----------
// Safe to run twice: every step is guarded by the state it moves from.
export async function cron(env) {
  const sql = getDb(env);
  // delivered and not answered for 5 days: pay the freelancer
  const rel = await sql`SELECT m.*, g.client_xuid, g.client_name, g.client_user_id, g.freelancer_xuid, g.freelancer_name, g.freelancer_user_id, g.title AS gig_title
                          FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE m.state = 'submitted' AND m.submitted_at < now() - ${LIMITS.autoReleaseDays}::int * interval '1 day' ORDER BY m.submitted_at LIMIT 50`;
  for (const m of rel) { try { await settle(env, sql, m, { pct: 100, by: "Auto-release", from: ["submitted"], mode: "autorelease" }); } catch (e) { console.error("gig auto-release failed", m.id, e?.message || e); } }
  // never delivered, a week past the due date: give the client their money back
  const ref = await sql`SELECT m.*, g.client_xuid, g.client_name, g.client_user_id, g.freelancer_xuid, g.freelancer_name, g.freelancer_user_id, g.title AS gig_title
                          FROM biz_gig_milestones m JOIN biz_gigs g ON g.id = m.gig_id WHERE m.state = 'held' AND m.deadline_at < now() ORDER BY m.deadline_at LIMIT 50`;
  for (const m of ref) { try { await settle(env, sql, m, { pct: 0, by: "Auto-refund", from: ["held"], mode: "autorefund" }); } catch (e) { console.error("gig auto-refund failed", m.id, e?.message || e); } }
  // projects expire after 30 days; invitations after 14
  const exp = await sql`
    WITH e AS (UPDATE biz_projects SET status = 'expired', closed_at = now() WHERE status = 'open' AND expires_at < now() RETURNING id, client_user_id, title),
         d AS (UPDATE biz_gig_proposals SET status = 'declined' WHERE project_id IN (SELECT id FROM e) AND status IN ('sent', 'shortlisted') RETURNING 1)
    SELECT id, client_user_id, title FROM e`;
  for (const p of exp) await tell(env, [p.client_user_id], "Project expired", `"${p.title}" ran for 30 days and was closed. Post it again if you still need help.`, `gigs:p${p.id}:exp`, "/#/projects/my");
  await sql`UPDATE biz_gig_invites SET status = 'expired', answered_at = now() WHERE status = 'pending' AND expires_at < now()`;
  // a project that was marked hired but never got a gig (a race when a proposal was withdrawn at the same moment)
  await sql`UPDATE biz_projects SET status = 'open', hired_at = NULL WHERE status = 'hired' AND hired_at < now() - interval '5 minutes' AND NOT EXISTS (SELECT 1 FROM biz_gigs WHERE project_id = biz_projects.id)`;
}

// Order matters: fixed paths first, then the ones with :id (the first match wins).
export const routes = [
  ["GET", "/api/biz/gigs/meta", meta],
  ["GET", "/api/biz/gigs/my", myWork],
  ["GET", "/api/biz/gigs/widget", widget],
  ["GET", "/api/biz/gigs/admin/disputes", adminDisputes],
  ["GET", "/api/biz/gigs/admin/gig/:id", adminGig],
  ["POST", "/api/biz/gigs/admin/fix", adminFix],
  ["GET", "/api/biz/gigs/reviews/:xuid", reviewsOf],
  ["POST", "/api/biz/gigs/direct", directHire],
  ["GET", "/api/biz/gigs/:id", getGig],
  ["POST", "/api/biz/gigs/:id/cancel", cancelGig],
  ["POST", "/api/biz/gigs/:id/review", reviewGig],
  ["GET", "/api/biz/projects", listProjects],
  ["POST", "/api/biz/projects", createProject],
  ["GET", "/api/biz/projects/:id", getProject],
  ["POST", "/api/biz/projects/:id/:action", projectAct],
  ["POST", "/api/biz/proposals/:id/:action", proposalAct],
  ["GET", "/api/biz/gig-invites/:id", getInvite],
  ["POST", "/api/biz/gig-invites/:id/:action", inviteAct],
  ["POST", "/api/biz/gig-milestones/:id/:action", milestoneAct],
  ["GET", "/api/biz/gig-threads/:scope/:ref", threadGet],
  ["POST", "/api/biz/gig-threads/:scope/:ref", threadPost],
];
