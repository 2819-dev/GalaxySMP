// Galaxy Business Showcase: an image-first feed where members and companies share their best work ("shots").
// Post types: Shot (pictures), Update (a text card), Case study (problem / solution / result + pictures).
// Engagement: hearts, collections (named boards), comments, views, follows. Weekly awards. Reports for staff.
// No money moves in this file. Tables (migration 0124_biz_showcase): biz_posts, biz_post_hearts, biz_post_comments, biz_post_views,
// biz_collections, biz_collection_items, biz_follows, biz_post_reports, biz_award_runs, biz_awards.
// Tables owned by other builders (biz_talent, company_trust_cache) are looked up with to_regclass and never assumed.
// Every shared counter changes in ONE statement that only counts what really changed, so two taps at once never double count.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean } from "./stocks.js";
import { notify } from "./notify.js";

// ---------- limits ----------
export const MAX_TITLE = 80, MAX_CAPTION = 500, MAX_SECTION = 1200, MAX_COMMENT = 300, MAX_TAGS = 6, MAX_IMAGES = 6;
export const POSTS_PER_DAY = 10, EDIT_HOURS = 24, COMMENTS_PER_POST = 100, COMMENT_FLOOD = 4, COLLECTIONS_PER_MEMBER = 20;
export const ITEMS_PER_COLLECTION = 300, MAX_FOLLOWING = 500, REPORTS_PER_DAY = 20, PAGE = 24, MAX_PAGE = 48;
export const KINDS = ["shot", "update", "case"];
// reactions on a post (one per member; "like" is the plain one)
export const REACTIONS = ["like", "celebrate", "support", "love", "insightful", "funny"];
export const REPORT_REASONS = ["Not my kind of work", "Stolen or copied work", "Inappropriate picture", "Spam or advertising", "Personal information", "Other"];
const DEFAULT_BOARD = "Saved";

const int = (v) => Math.floor(Number(v) || 0);
const isStaff = (user) => can(user, "manage_economy") || can(user, "delete_messages");

// ---------- ranking and weeks (pure, so they can be tested) ----------
// Popular = hearts + 3 per save + 2 per comment (+1 so a new post can show), divided by (hours old + 2) ^ 1.3.
export function popularScore({ hearts = 0, saves = 0, comments = 0 }, ageHours) {
  return (hearts + 3 * saves + 2 * comments + 1) / Math.pow(Math.max(0, ageHours) + 2, 1.3);
}
// The most recent Sunday 12:00 UTC at or before `now`. Awards for the 7 days before it are picked once.
export function weekBoundary(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  if (d.getTime() > now.getTime()) d.setUTCDate(d.getUTCDate() - 7);
  return d;
}
const dayKey = (d) => d.toISOString().slice(0, 10);

// ---------- who is who ----------
async function viewer(request, env, sql) {   // signed in (linked or not), not banned
  return me(request, env, sql);
}
async function member(request, env, sql) {   // signed in AND linked to a Minecraft account
  const w = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bizshow:${w.user.id}`);
  return w;
}
async function staffOnly(request, env, sql) {
  const w = await me(request, env, sql);
  if (!isStaff(w.user)) throw new HttpError(403, "Your rank can't moderate the Showcase.");
  return w;
}
const postId = (params) => { const n = int(params.id); if (n < 1) throw new HttpError(404, "That post isn't here."); return n; };
async function audit(sql, actorId, action, details) {
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actorId}, ${action}, ${JSON.stringify(details)}::jsonb)`;
}
// Tell players about something (bell inbox + push). Best effort: a failed notification never undoes the action.
async function tell(env, sql, xuids, title, body, tag, url = "/biz/") {
  try {
    const list = [...new Set((Array.isArray(xuids) ? xuids : [xuids]).filter(Boolean))];
    if (!list.length) return;
    const rows = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${list}::text[])`;
    const ids = rows.map((r) => Number(r.id));
    if (ids.length) await notify(env, ids, "business", { title, body, url, tag });
  } catch (e) { console.error("showcase notification failed", e); }
}
async function tableExists(sql, name) {
  const [t] = await sql`SELECT to_regclass(${name}::text) IS NOT NULL AS ok`;
  return Boolean(t?.ok);
}
// Companies a player runs (Founder, Co-Founder) or works at (employee).
async function companiesOf(sql, xuid) {
  return sql`SELECT c.id, c.name, c.ticker FROM companies c
              WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.owner_xuid = ${xuid}
                 OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder')
                 OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${xuid}))
              ORDER BY c.name LIMIT 20`;
}

// ---------- cursors ----------
const enc = (o) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function dec(s) {
  if (!s) return null;
  try { return JSON.parse(atob(String(s).replace(/-/g, "+").replace(/_/g, "/"))); }
  catch { throw new HttpError(400, "That page link isn't valid. Reload the feed."); }
}
const pageSize = (v) => Math.min(MAX_PAGE, Math.max(1, int(v) || PAGE));

// ---------- shaping ----------
const imgUrl = (id) => `/api/biz/images/${Number(id)}`;
const shapeImages = (list) => (Array.isArray(list) ? list : []).map((i) => ({ id: Number(i.id), url: imgUrl(i.id), w: Number(i.w) || 0, h: Number(i.h) || 0 }));
function shapePost(r, who, { full = false } = {}) {
  const images = shapeImages(r.images);
  const created = new Date(r.created_at);
  const own = Boolean(who?.xuid) && r.xuid === who.xuid;
  const out = {
    id: Number(r.id), kind: r.kind, title: r.title, caption: full ? r.caption : String(r.caption || "").slice(0, 220),
    cover: images[0] || null, imageCount: images.length, tags: Array.isArray(r.tags) ? r.tags : [],
    author: { xuid: r.xuid, name: r.name },
    company: r.company_id ? { id: Number(r.company_id), name: r.co_name || "", ticker: r.co_ticker || "" } : null,
    product: r.product_id ? { id: Number(r.product_id), name: r.pr_name || "" } : null,
    talent: Boolean(r.talent_link),
    hearts: Number(r.hearts), saves: Number(r.saves), comments: Number(r.comments), views: Number(r.views), reposts: Number(r.reposts || 0),
    reactions: Array.isArray(r.top_reactions) ? r.top_reactions.filter((x) => REACTIONS.includes(x)) : [],
    repostOf: r.repost_of ? Number(r.repost_of) : null,
    createdAt: created.toISOString(),
    mine: { own, hearted: Boolean(r.hearted), reaction: r.hearted ? (REACTIONS.includes(r.my_reaction) ? r.my_reaction : "like") : null, saved: Boolean(r.saved), canEdit: own && Date.now() - created.getTime() < EDIT_HOURS * 3600e3 },
  };
  if (full) Object.assign(out, { images, problem: r.problem, solution: r.solution, result: r.result, editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null });
  return out;
}
// the columns every post query needs (the viewer's xuid is always $1)
const POST_COLS = `p.*, co.name AS co_name, co.ticker AS co_ticker, pr.name AS pr_name,
  EXISTS (SELECT 1 FROM biz_post_hearts hh WHERE hh.post_id = p.id AND hh.xuid = $1::text) AS hearted,
  (SELECT hh.reaction FROM biz_post_hearts hh WHERE hh.post_id = p.id AND hh.xuid = $1::text) AS my_reaction,
  (SELECT json_agg(x.reaction) FROM (SELECT reaction FROM biz_post_hearts hr WHERE hr.post_id = p.id GROUP BY reaction ORDER BY count(*) DESC LIMIT 3) x) AS top_reactions,
  EXISTS (SELECT 1 FROM biz_collection_items ii JOIN biz_collections cc ON cc.id = ii.collection_id WHERE ii.post_id = p.id AND cc.owner_xuid = $1::text) AS saved`;
const POST_FROM = `biz_posts p LEFT JOIN companies co ON co.id = p.company_id LEFT JOIN company_products pr ON pr.id = p.product_id`;

// reposts carry the post they share (one query for the whole page); a deleted original shows as gone
async function withOriginals(sql, who, shaped) {
  const ids = [...new Set(shaped.map((p) => p.repostOf).filter(Boolean))];
  if (!ids.length) return shaped;
  const rows = await sql.query(`SELECT ${POST_COLS} FROM ${POST_FROM} WHERE p.id = ANY($2::bigint[]) AND p.status = 'live'`, [who?.xuid || "", ids]);
  const map = new Map(rows.map((r) => [Number(r.id), shapePost(r, who)]));
  for (const p of shaped) if (p.repostOf) p.original = map.get(p.repostOf) || null;
  return shaped;
}

async function loadPost(sql, id, who) {
  const [r] = await sql.query(`SELECT ${POST_COLS} FROM ${POST_FROM} WHERE p.id = $2::bigint AND p.status = 'live'`, [who?.xuid || "", id]);
  if (!r) throw new HttpError(404, "That post isn't here any more.");
  return r;
}

// ---------- feeds ----------
// GET /api/biz/showcase/feed?feed=popular|new|following&tag=&by=<xuid>&company=<id>&cursor=&limit=
export async function feed(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const q = url.searchParams;
  const kind = q.get("feed") || "new";
  const limit = pageSize(q.get("limit"));
  const cur = dec(q.get("cursor"));
  const params = [who.xuid || ""];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  const where = ["p.status = 'live'"];
  let order = "p.id DESC", select = POST_COLS, offset = 0, at = null;
  const by = q.get("by"), tag = q.get("tag"), company = q.get("company");
  if (by) where.push(`p.xuid = ${add(String(by).slice(0, 40))}::text`);
  if (company) where.push(`p.company_id = ${add(int(company))}::bigint`);
  if (tag) where.push(`p.tags @> ${add(JSON.stringify([String(tag).toLowerCase().slice(0, 30)]))}::jsonb`);
  if (kind === "following") {
    if (!who.xuid) return json({ ok: true, items: [], next: null, needsLink: true });
    where.push(`(p.xuid IN (SELECT target FROM biz_follows WHERE follower_xuid = $1::text AND kind = 'member')
                 OR p.company_id::text IN (SELECT target FROM biz_follows WHERE follower_xuid = $1::text AND kind = 'company'))`);
  } else if (kind === "popular") {
    at = cur?.at && !Number.isNaN(Date.parse(cur.at)) ? new Date(Math.min(Date.parse(cur.at), Date.now())) : new Date();
    const a = add(at.toISOString());
    offset = Math.min(1000, Math.max(0, int(cur?.off)));
    where.push(`p.created_at > ${a}::timestamptz - interval '7 days'`, `p.created_at <= ${a}::timestamptz`);
    select += `, ((p.hearts + 3 * p.saves + 2 * p.comments + 1)::float8 / power((extract(epoch FROM (${a}::timestamptz - p.created_at)) / 3600.0 + 2)::float8, 1.3::float8)) AS score`;
    order = "score DESC, p.id DESC";
  } else if (kind !== "new") throw new HttpError(400, "That feed doesn't exist.");
  if (kind !== "popular" && cur?.id) where.push(`p.id < ${add(int(cur.id))}::bigint`);
  const rows = await sql.query(`SELECT ${select} FROM ${POST_FROM} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${limit + 1} OFFSET ${offset}`, params);
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const next = !more ? null : kind === "popular" ? enc({ at: at.toISOString(), off: offset + limit }) : enc({ id: Number(page[page.length - 1].id) });
  return json({ ok: true, items: await withOriginals(sql, who, page.map((r) => shapePost(r, who))), next });
}

// GET /api/biz/showcase/tags: the busiest tags of the last 30 days
export async function tags(request, env) {
  const sql = getDb(env);
  await viewer(request, env, sql);
  const rows = await sql`SELECT t.tag, count(*)::int AS n FROM biz_posts p, jsonb_array_elements_text(p.tags) AS t(tag)
                          WHERE p.status = 'live' AND p.created_at > now() - interval '30 days' GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 20`;
  return json({ ok: true, tags: rows.map((r) => ({ tag: r.tag, n: Number(r.n) })) });
}

// GET /api/biz/showcase/me: what the page needs to know about the viewer (who they are, what they can link, posts left today)
export async function myInfo(request, env) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, staff: isStaff(who.user), name: who.name });
  const [n] = await sql`SELECT count(*)::int AS n FROM biz_posts WHERE xuid = ${who.xuid} AND created_at > now() - interval '24 hours'`;
  const cos = await companiesOf(sql, who.xuid);
  const ids = cos.map((c) => Number(c.id));
  const products = ids.length ? await sql`SELECT id, company_id, name FROM company_products WHERE company_id = ANY(${ids}::bigint[]) ORDER BY id LIMIT 200` : [];
  const talent = (await tableExists(sql, "biz_talent")) ? (await sql`SELECT 1 AS x FROM biz_talent WHERE xuid = ${who.xuid}`).length > 0 : false;
  const [f] = await sql`SELECT count(*)::int AS n FROM biz_follows WHERE follower_xuid = ${who.xuid}`;
  return json({ ok: true, linked: true, xuid: who.xuid, name: who.name, staff: isStaff(who.user), postsLeft: Math.max(0, POSTS_PER_DAY - Number(n.n)), following: Number(f.n),
    companies: cos.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, products: products.filter((p) => Number(p.company_id) === Number(c.id)).map((p) => ({ id: Number(p.id), name: p.name })) })),
    hasTalent: talent });
}

// ---------- reading one post ----------
async function commentsPage(sql, who, id, cursor, limit = 50) {
  const rows = await sql`SELECT id, xuid, name, body, created_at FROM biz_post_comments WHERE post_id = ${id}::bigint AND id > ${int(cursor)}::bigint ORDER BY id LIMIT ${limit + 1}`;
  const page = rows.slice(0, limit);
  return {
    items: page.map((c) => ({ id: Number(c.id), xuid: c.xuid, name: c.name, body: c.body, createdAt: new Date(c.created_at).toISOString(), mine: c.xuid === who.xuid, canDelete: c.xuid === who.xuid || isStaff(who.user) })),
    next: rows.length > limit ? Number(page[page.length - 1].id) : null,
  };
}
// GET /api/biz/showcase/:id
export async function getPost(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const id = postId(params);
  const r = await loadPost(sql, id, who);
  const [moreRows, comments, [fol]] = await Promise.all([
    sql.query(`SELECT ${POST_COLS} FROM ${POST_FROM} WHERE p.xuid = $2::text AND p.id <> $3::bigint AND p.status = 'live' ORDER BY p.id DESC LIMIT 8`, [who.xuid || "", r.xuid, id]),
    commentsPage(sql, who, id, 0),
    sql`SELECT EXISTS (SELECT 1 FROM biz_follows WHERE follower_xuid = ${who.xuid || ""} AND kind = 'member' AND target = ${r.xuid}) AS m,
               EXISTS (SELECT 1 FROM biz_follows WHERE follower_xuid = ${who.xuid || ""} AND kind = 'company' AND target = ${String(r.company_id || "")}) AS c`,
  ]);
  const [post] = await withOriginals(sql, who, [shapePost(r, who, { full: true })]);
  return json({ ok: true, post, comments, more: moreRows.map((m) => shapePost(m, who)),
    following: { member: Boolean(fol?.m), company: Boolean(fol?.c) }, staff: isStaff(who.user), reasons: REPORT_REASONS });
}

// GET /api/biz/showcase/:id/comments?cursor=
export async function listComments(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const id = postId(params);
  await loadPost(sql, id, who);
  return json({ ok: true, ...(await commentsPage(sql, who, id, url.searchParams.get("cursor"))) });
}

// POST /api/biz/showcase/:id/view: counted once per member per day, never for the poster, only a hash of the viewer is kept
export async function view(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const id = postId(params);
  if (who.xuid && (await sql`SELECT 1 AS x FROM biz_posts WHERE id = ${id}::bigint AND xuid = ${who.xuid}`).length) return json({ ok: true, counted: false });
  const data = new TextEncoder().encode(`${env.BIZ_VIEW_SALT || "galaxy-biz"}|${who.user.id}|${id}`);
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  const [r] = await sql`WITH ins AS (
      INSERT INTO biz_post_views (post_id, viewer, day) SELECT p.id, ${hash}::text, current_date FROM biz_posts p WHERE p.id = ${id}::bigint AND p.status = 'live'
      ON CONFLICT DO NOTHING RETURNING 1)
    UPDATE biz_posts SET views = views + (SELECT count(*) FROM ins)::int WHERE id = ${id}::bigint AND status = 'live' RETURNING views, (SELECT count(*) FROM ins)::int AS n`;
  return json({ ok: true, counted: Number(r?.n || 0) > 0 });
}

// ---------- writing a post ----------
function cleanTags(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
  const out = [];
  for (const t of list) {
    const s = String(t || "").toLowerCase().replace(/^#+/, "").replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+|-+$/g, "");
    if (!s) continue;
    if (s.length < 2 || s.length > 24) throw new HttpError(400, "Tags need 2 to 24 letters or numbers.");
    if (!out.includes(s)) out.push(s);
  }
  if (out.length > MAX_TAGS) throw new HttpError(400, `Use up to ${MAX_TAGS} tags.`);
  return out;
}
const required = async (sql, v, max, label) => {
  if (!String(v || "").trim()) throw new HttpError(400, `${label} can't be empty.`);
  return clean(sql, v, max, label);
};
const optional = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");

// Checks the pictures are the poster's own and not used by another post. Keeps the poster's order.
async function checkImages(sql, who, raw, kind, selfId = 0) {
  const ids = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const n = int(typeof x === "object" && x ? x.id : x);
    if (n < 1) throw new HttpError(400, "One of the pictures isn't valid.");
    if (!ids.includes(n)) ids.push(n);
  }
  if (ids.length > MAX_IMAGES) throw new HttpError(400, `Use up to ${MAX_IMAGES} pictures.`);
  if (kind === "update") return [];   // an Update is a text card
  if (!ids.length) throw new HttpError(400, kind === "case" ? "Add at least one picture to your case study." : "Add at least one picture.");
  const rows = await sql`SELECT id, w, h FROM biz_images WHERE id = ANY(${ids}::bigint[]) AND user_id = ${who.user.id}::bigint`;
  if (rows.length !== ids.length) throw new HttpError(400, "Those pictures aren't yours. Upload them again.");
  const used = await sql`SELECT p.id FROM biz_posts p, jsonb_array_elements(p.images) e WHERE p.status <> 'deleted' AND (e->>'id')::bigint = ANY(${ids}::bigint[]) AND p.id <> ${selfId}::bigint LIMIT 1`;
  if (used.length) throw new HttpError(409, "One of those pictures is already in another post.");
  const by = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.map((id) => ({ id, w: Number(by.get(id).w), h: Number(by.get(id).h) }));
}
// Links: a company the poster runs or works at, one of its products, or the poster's own talent profile.
async function checkLinks(sql, who, body) {
  let companyId = body.companyId ? int(body.companyId) : null;
  let productId = body.productId ? int(body.productId) : null;
  if (productId) {
    const [pr] = await sql`SELECT company_id FROM company_products WHERE id = ${productId}::bigint`;
    if (!pr) throw new HttpError(404, "That product isn't there.");
    if (companyId && companyId !== Number(pr.company_id)) throw new HttpError(400, "That product belongs to a different company.");
    companyId = Number(pr.company_id);
  }
  if (companyId) {
    const mine = await companiesOf(sql, who.xuid);
    if (!mine.some((c) => Number(c.id) === companyId)) throw new HttpError(403, "You can only link a company you run or work at.");
  }
  let talent = false;
  if (body.talent) {
    if (!(await tableExists(sql, "biz_talent")) || !(await sql`SELECT 1 AS x FROM biz_talent WHERE xuid = ${who.xuid}`).length) throw new HttpError(400, "Create your talent profile first, then you can link it.");
    talent = true;
  }
  return { companyId, productId, talent };
}
async function readPost(sql, who, body, kind, selfId = 0) {
  const title = await required(sql, body.title, MAX_TITLE, "Title");
  const tagList = cleanTags(body.tags);
  if (tagList.length) await clean(sql, tagList.join(" "), 400, "Tags");
  const f = { kind, title, tags: tagList, caption: "", problem: "", solution: "", result: "" };
  if (kind === "update") f.caption = await required(sql, body.caption, MAX_CAPTION, "Your update");
  else f.caption = await optional(sql, body.caption, MAX_CAPTION, "Caption");
  if (kind === "case") {
    f.problem = await required(sql, body.problem, MAX_SECTION, "The problem");
    f.solution = await required(sql, body.solution, MAX_SECTION, "The solution");
    f.result = await required(sql, body.result, MAX_SECTION, "The result");
  }
  f.images = await checkImages(sql, who, body.images, kind, selfId);
  Object.assign(f, await checkLinks(sql, who, body));
  return f;
}
const dropPictures = async (sql, userId, images) => {
  const ids = (images || []).map((i) => Number(i.id)).filter((n) => n > 0);
  if (ids.length) await sql`DELETE FROM biz_images WHERE id = ANY(${ids}::bigint[]) AND user_id = ${userId}::bigint`;
};

// POST /api/biz/showcase { kind, title, caption, problem, solution, result, images: [id], tags: [], companyId, productId, talent }
export async function createPost(request, env) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const body = await readJson(request, 20_000);
  const kind = String(body.kind || "shot");
  if (!KINDS.includes(kind)) throw new HttpError(400, "Choose Shot, Update or Case study.");
  const f = await readPost(sql, who, body, kind);
  // the daily limit is part of the insert, so two posts at once can't both squeeze in as the 11th
  const [row] = await sql`INSERT INTO biz_posts (xuid, name, kind, title, caption, problem, solution, result, images, tags, company_id, product_id, talent_link)
    SELECT ${who.xuid}::text, ${who.name}::text, ${f.kind}::text, ${f.title}::text, ${f.caption}::text, ${f.problem}::text, ${f.solution}::text, ${f.result}::text,
           ${JSON.stringify(f.images)}::jsonb, ${JSON.stringify(f.tags)}::jsonb, ${f.companyId}::bigint, ${f.productId}::bigint, ${f.talent}::boolean
     WHERE (SELECT count(*) FROM biz_posts WHERE xuid = ${who.xuid}::text AND created_at > now() - interval '24 hours') < ${POSTS_PER_DAY}::int
    RETURNING id`;
  if (!row) throw new HttpError(429, `You can share ${POSTS_PER_DAY} posts a day. Come back tomorrow.`);
  return json({ ok: true, id: Number(row.id) });
}

// POST /api/biz/showcase/:id/edit (the poster, within 24 hours; the type of post can't change)
export async function editPost(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const body = await readJson(request, 20_000);
  const [old] = await sql`SELECT * FROM biz_posts WHERE id = ${id}::bigint AND status = 'live'`;
  if (!old || old.xuid !== who.xuid) throw new HttpError(404, "That post isn't yours.");
  if (Date.now() - new Date(old.created_at).getTime() >= EDIT_HOURS * 3600e3) throw new HttpError(403, `Posts can be edited for ${EDIT_HOURS} hours after posting.`);
  const f = await readPost(sql, who, body, old.kind, id);
  const done = await sql`UPDATE biz_posts SET title = ${f.title}::text, caption = ${f.caption}::text, problem = ${f.problem}::text, solution = ${f.solution}::text, result = ${f.result}::text,
      images = ${JSON.stringify(f.images)}::jsonb, tags = ${JSON.stringify(f.tags)}::jsonb, company_id = ${f.companyId}::bigint, product_id = ${f.productId}::bigint, talent_link = ${f.talent}::boolean, edited_at = now()
    WHERE id = ${id}::bigint AND xuid = ${who.xuid}::text AND status = 'live' AND created_at > now() - interval '24 hours' RETURNING id`;
  if (!done.length) throw new HttpError(403, `Posts can be edited for ${EDIT_HOURS} hours after posting.`);
  const keep = new Set(f.images.map((i) => i.id));
  await dropPictures(sql, who.user.id, (old.images || []).filter((i) => !keep.has(Number(i.id))));   // pictures taken out of the post are removed
  return json({ ok: true });
}

// POST /api/biz/showcase/:id/delete (the poster). The row stays (empty) for a day so the daily post limit can't be dodged.
export async function deletePost(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const [old] = await sql`SELECT images FROM biz_posts WHERE id = ${id}::bigint AND xuid = ${who.xuid}::text AND status IN ('live', 'removed')`;
  if (!old) throw new HttpError(404, "That post isn't yours.");
  const gone = await sql`UPDATE biz_posts SET status = 'deleted', caption = '', problem = '', solution = '', result = '', images = '[]'::jsonb, tags = '[]'::jsonb, hearts = 0, saves = 0, comments = 0
    WHERE id = ${id}::bigint AND xuid = ${who.xuid}::text AND status IN ('live', 'removed') RETURNING id`;
  if (!gone.length) throw new HttpError(404, "That post isn't yours.");
  await dropPictures(sql, who.user.id, old.images);
  await sql`DELETE FROM biz_post_hearts WHERE post_id = ${id}::bigint`;
  await sql`DELETE FROM biz_post_comments WHERE post_id = ${id}::bigint`;
  await sql`DELETE FROM biz_collection_items WHERE post_id = ${id}::bigint`;
  await sql`UPDATE biz_post_reports SET status = 'dismissed' WHERE post_id = ${id}::bigint AND status = 'open'`;
  return json({ ok: true });
}

// ---------- staff removal and reports ----------
async function removeAsStaff(env, sql, staff, id, why) {
  const [r] = await sql`UPDATE biz_posts SET status = 'removed', removed_by = ${staff.user.id}::bigint, removed_reason = ${why}::text WHERE id = ${id}::bigint AND status = 'live'
    RETURNING id, xuid, title, images`;
  if (!r) throw new HttpError(404, "That post is already gone.");
  const ids = (r.images || []).map((i) => Number(i.id));
  if (ids.length) await sql`DELETE FROM biz_images WHERE id = ANY(${ids}::bigint[])`;
  await sql`DELETE FROM biz_collection_items WHERE post_id = ${id}::bigint`;
  await sql`UPDATE biz_post_reports SET status = 'actioned', handled_by = ${staff.user.id}::bigint WHERE post_id = ${id}::bigint AND status = 'open'`;
  await audit(sql, staff.user.id, "biz_showcase_remove", { post: id, title: r.title, author: r.xuid, reason: why });
  await tell(env, sql, r.xuid, "Your Showcase post was removed", `"${String(r.title).slice(0, 60)}" didn't follow the Showcase rules.${why ? ` Reason: ${why}` : ""}`, `showcase-removed-${id}`, "/biz/#/showcase");
  return r;
}
// POST /api/biz/showcase/:id/remove { reason } (staff)
export async function staffRemove(request, env, ctx, url, params) {
  const sql = getDb(env);
  const staff = await staffOnly(request, env, sql);
  const body = await readJson(request);
  await removeAsStaff(env, sql, staff, postId(params), String(body.reason || "").trim().slice(0, 200));
  return json({ ok: true });
}
// POST /api/biz/showcase/:id/report { reason, note }
export async function report(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const body = await readJson(request);
  const reason = REPORT_REASONS.includes(body.reason) ? body.reason : null;
  if (!reason) throw new HttpError(400, "Choose a reason.");
  const note = String(body.note || "").trim().slice(0, 300);
  const [p] = await sql`SELECT xuid FROM biz_posts WHERE id = ${id}::bigint AND status = 'live'`;
  if (!p) throw new HttpError(404, "That post isn't here any more.");
  if (p.xuid === who.xuid) throw new HttpError(400, "That's your own post. You can delete it instead.");
  const [row] = await sql`INSERT INTO biz_post_reports (post_id, reporter_xuid, reporter_name, reason, note)
    SELECT ${id}::bigint, ${who.xuid}::text, ${who.name}::text, ${reason}::text, ${note}::text
     WHERE (SELECT count(*) FROM biz_post_reports WHERE reporter_xuid = ${who.xuid}::text AND created_at > now() - interval '24 hours') < ${REPORTS_PER_DAY}::int
    ON CONFLICT (post_id, reporter_xuid) DO NOTHING RETURNING id`;
  if (!row) {
    const [dupe] = await sql`SELECT 1 AS x FROM biz_post_reports WHERE post_id = ${id}::bigint AND reporter_xuid = ${who.xuid}`;
    if (dupe) return json({ ok: true, already: true });
    throw new HttpError(429, "You've sent a lot of reports today. Staff will look at them first.");
  }
  return json({ ok: true });
}
// GET /api/biz/showcase/admin/reports (staff): open reports grouped by post
export async function adminReports(request, env) {
  const sql = getDb(env);
  await staffOnly(request, env, sql);
  const rows = await sql`SELECT p.id, p.title, p.kind, p.xuid, p.name, p.images, p.caption, count(r.id)::int AS n, min(r.created_at) AS first_at,
      json_agg(json_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'by', r.reporter_name) ORDER BY r.id) AS reports
    FROM biz_post_reports r JOIN biz_posts p ON p.id = r.post_id WHERE r.status = 'open' AND p.status = 'live'
    GROUP BY p.id ORDER BY count(r.id) DESC, min(r.created_at) LIMIT 100`;
  return json({ ok: true, items: rows.map((r) => ({ id: Number(r.id), title: r.title, kind: r.kind, caption: String(r.caption || "").slice(0, 200), author: { xuid: r.xuid, name: r.name },
    cover: shapeImages(r.images)[0] || null, count: Number(r.n), firstAt: new Date(r.first_at).toISOString(), reports: r.reports })) });
}
// POST /api/biz/showcase/admin/reports/:id { action: "dismiss" | "remove", reason } (staff; :id is the post)
export async function adminDecide(request, env, ctx, url, params) {
  const sql = getDb(env);
  const staff = await staffOnly(request, env, sql);
  const id = postId(params);
  const body = await readJson(request);
  if (body.action === "remove") { await removeAsStaff(env, sql, staff, id, String(body.reason || "").trim().slice(0, 200)); return json({ ok: true }); }
  if (body.action !== "dismiss") throw new HttpError(400, "Choose dismiss or remove.");
  const done = await sql`UPDATE biz_post_reports SET status = 'dismissed', handled_by = ${staff.user.id}::bigint WHERE post_id = ${id}::bigint AND status = 'open' RETURNING id`;
  if (!done.length) throw new HttpError(404, "There are no open reports for that post.");
  await audit(sql, staff.user.id, "biz_showcase_dismiss", { post: id, reports: done.length });
  return json({ ok: true });
}

// ---------- hearts ----------
// POST /api/biz/showcase/:id/heart { on: true|false }: one heart per member per post; asking twice changes nothing
export async function heart(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const body = await readJson(request);
  const on = body.on !== false;
  const reaction = REACTIONS.includes(body.reaction) ? body.reaction : "like";
  const [r] = on
    ? await sql`WITH ins AS (INSERT INTO biz_post_hearts (post_id, xuid, reaction) SELECT p.id, ${who.xuid}::text, ${reaction}::text FROM biz_posts p WHERE p.id = ${id}::bigint AND p.status = 'live'
                ON CONFLICT (post_id, xuid) DO UPDATE SET reaction = EXCLUDED.reaction RETURNING (xmax = 0) AS fresh)
        UPDATE biz_posts SET hearts = hearts + (SELECT count(*) FROM ins WHERE fresh)::int WHERE id = ${id}::bigint AND status = 'live' RETURNING hearts`
    : await sql`WITH del AS (DELETE FROM biz_post_hearts WHERE post_id = ${id}::bigint AND xuid = ${who.xuid}::text RETURNING 1)
        UPDATE biz_posts SET hearts = GREATEST(hearts - (SELECT count(*) FROM del)::int, 0) WHERE id = ${id}::bigint AND status = 'live' RETURNING hearts`;
  if (!r) throw new HttpError(404, "That post isn't here any more.");
  const top = await sql`SELECT reaction FROM biz_post_hearts WHERE post_id = ${id}::bigint GROUP BY reaction ORDER BY count(*) DESC LIMIT 3`;
  return json({ ok: true, hearted: on, reaction: on ? reaction : null, hearts: Number(r.hearts), reactions: top.map((x) => x.reaction) });
}

// GET /api/biz/showcase/:id/reactions: who reacted, and how
export async function reactionsList(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const id = postId(params);
  await loadPost(sql, id, who);
  const rows = await sql`SELECT h.xuid, h.reaction, p.gamertag FROM biz_post_hearts h JOIN players p ON p.xuid = h.xuid WHERE h.post_id = ${id}::bigint ORDER BY h.created_at DESC LIMIT 200`;
  return json({ ok: true, items: rows.map((r) => ({ xuid: r.xuid, name: r.gamertag, reaction: REACTIONS.includes(r.reaction) ? r.reaction : "like" })) });
}

// POST /api/biz/showcase/:id/repost { thoughts? }: share someone's post to your followers (with your own words, or without)
export async function repost(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const body = await readJson(request);
  const orig = await loadPost(sql, id, who);
  const target = orig.repost_of ? Number(orig.repost_of) : id;   // reposting a repost shares the original
  const thoughts = await optional(sql, body.thoughts, MAX_CAPTION, "Your thoughts");
  const [row] = await sql`INSERT INTO biz_posts (xuid, name, kind, title, caption, images, tags, repost_of)
    SELECT ${who.xuid}::text, ${who.name}::text, 'update', 'Repost', ${thoughts}::text, '[]'::jsonb, '[]'::jsonb, ${target}::bigint
     WHERE (SELECT count(*) FROM biz_posts WHERE xuid = ${who.xuid}::text AND created_at > now() - interval '24 hours') < ${POSTS_PER_DAY}::int
    RETURNING id`;
  if (!row) throw new HttpError(429, `You can share ${POSTS_PER_DAY} posts a day. Come back tomorrow.`);
  await sql`UPDATE biz_posts SET reposts = reposts + 1 WHERE id = ${target}::bigint`;
  return json({ ok: true, id: Number(row.id) });
}

// ---------- comments ----------
// POST /api/biz/showcase/:id/comments { body }
export async function addComment(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const id = postId(params);
  const body = await readJson(request);
  const text = await required(sql, body.body, MAX_COMMENT, "Comment");
  const [dupe] = await sql`SELECT 1 AS x FROM biz_post_comments WHERE post_id = ${id}::bigint AND xuid = ${who.xuid}::text AND body = ${text}::text AND created_at > now() - interval '5 minutes'`;
  if (dupe) throw new HttpError(409, "You already said that.");
  const [row] = await sql`INSERT INTO biz_post_comments (post_id, xuid, name, body)
    SELECT p.id, ${who.xuid}::text, ${who.name}::text, ${text}::text FROM biz_posts p
     WHERE p.id = ${id}::bigint AND p.status = 'live'
       AND (SELECT count(*) FROM biz_post_comments WHERE post_id = p.id) < ${COMMENTS_PER_POST}::int
       AND (SELECT count(*) FROM biz_post_comments WHERE xuid = ${who.xuid}::text AND created_at > now() - interval '1 minute') < ${COMMENT_FLOOD}::int
    RETURNING id, created_at`;
  if (!row) {
    const [p] = await sql`SELECT (SELECT count(*) FROM biz_post_comments WHERE post_id = ${id}::bigint)::int AS n FROM biz_posts WHERE id = ${id}::bigint AND status = 'live'`;
    if (!p) throw new HttpError(404, "That post isn't here any more.");
    if (Number(p.n) >= COMMENTS_PER_POST) throw new HttpError(409, `This post has the most comments it can hold (${COMMENTS_PER_POST}).`);
    throw new HttpError(429, "You're commenting very fast. Wait a minute.");
  }
  const [c] = await sql`UPDATE biz_posts SET comments = (SELECT count(*) FROM biz_post_comments WHERE post_id = ${id}::bigint)::int WHERE id = ${id}::bigint RETURNING comments`;
  return json({ ok: true, comment: { id: Number(row.id), xuid: who.xuid, name: who.name, body: text, createdAt: new Date(row.created_at).toISOString(), mine: true, canDelete: true }, comments: Number(c.comments) });
}
// POST /api/biz/showcase/comments/:id/delete (the writer, or staff)
export async function deleteComment(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const staff = isStaff(who.user);
  const [c] = await sql`DELETE FROM biz_post_comments WHERE id = ${postId(params)}::bigint AND (xuid = ${who.xuid}::text OR ${staff}::boolean) RETURNING post_id, xuid`;
  if (!c) throw new HttpError(404, "That comment isn't yours.");
  const [p] = await sql`UPDATE biz_posts SET comments = (SELECT count(*) FROM biz_post_comments WHERE post_id = ${c.post_id}::bigint)::int WHERE id = ${c.post_id}::bigint RETURNING comments`;
  if (staff && c.xuid !== who.xuid) await audit(sql, who.user.id, "biz_showcase_comment_remove", { post: Number(c.post_id), author: c.xuid });
  return json({ ok: true, comments: Number(p?.comments || 0) });
}

// ---------- collections ----------
const recountSaves = (sql, ids) => (ids.length
  ? sql`UPDATE biz_posts p SET saves = (SELECT count(DISTINCT c.owner_xuid) FROM biz_collection_items i JOIN biz_collections c ON c.id = i.collection_id WHERE i.post_id = p.id)::int WHERE p.id = ANY(${ids}::bigint[])`
  : Promise.resolve());
async function ownBoard(sql, who, params) {
  const [b] = await sql`SELECT * FROM biz_collections WHERE id = ${int(params.cid)}::bigint AND owner_xuid = ${who.xuid}::text`;
  if (!b) throw new HttpError(404, "That collection isn't yours.");
  return b;
}
const shapeBoard = (b, who, extra = {}) => ({ id: Number(b.id), name: b.name, public: Boolean(b.is_public), owner: { xuid: b.owner_xuid, name: b.owner_name }, mine: b.owner_xuid === who.xuid, ...extra });
const COVERS = `COALESCE((SELECT jsonb_agg(s.c) FROM (SELECT p.images->0 AS c FROM biz_collection_items i JOIN biz_posts p ON p.id = i.post_id AND p.status = 'live'
   WHERE i.collection_id = b.id AND jsonb_array_length(p.images) > 0 ORDER BY i.id DESC LIMIT 4) s), '[]'::jsonb) AS covers,
   (SELECT count(*) FROM biz_collection_items i JOIN biz_posts p ON p.id = i.post_id AND p.status = 'live' WHERE i.collection_id = b.id)::int AS n`;

// GET /api/biz/showcase/collections?scope=mine|public&post=<id>&cursor=
export async function listCollections(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const q = url.searchParams;
  const post = int(q.get("post"));
  const params = [who.xuid || "", post];
  let where, order = "b.id DESC";
  const cur = dec(q.get("cursor"));
  if (q.get("scope") === "public") {
    where = `b.is_public AND b.owner_xuid <> $1::text AND EXISTS (SELECT 1 FROM biz_collection_items i JOIN biz_posts p ON p.id = i.post_id AND p.status = 'live' WHERE i.collection_id = b.id)`;
    if (cur?.id) { params.push(int(cur.id)); where += ` AND b.id < $${params.length}::bigint`; }
  } else { where = "b.owner_xuid = $1::text"; order = "b.created_at, b.id"; }
  const limit = pageSize(q.get("limit"));
  const rows = await sql.query(`SELECT b.*, ${COVERS}, EXISTS (SELECT 1 FROM biz_collection_items x WHERE x.collection_id = b.id AND x.post_id = $2::bigint) AS has
    FROM biz_collections b WHERE ${where} ORDER BY ${order} LIMIT ${limit + 1}`, params);
  const page = rows.slice(0, limit);
  return json({ ok: true, items: page.map((b) => shapeBoard(b, who, { count: Number(b.n), covers: shapeImages(b.covers), has: Boolean(b.has) })),
    next: q.get("scope") === "public" && rows.length > limit ? enc({ id: Number(page[page.length - 1].id) }) : null, max: COLLECTIONS_PER_MEMBER });
}
// GET /api/biz/showcase/collections/:cid: a private collection is only ever shown to its owner (everyone else gets "not found")
export async function getCollection(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await viewer(request, env, sql);
  const [b] = await sql`SELECT * FROM biz_collections WHERE id = ${int(params.cid)}::bigint AND (is_public OR owner_xuid = ${who.xuid || ""}::text)`;
  if (!b) throw new HttpError(404, "That collection isn't here.");
  const cur = dec(url.searchParams.get("cursor"));
  const limit = pageSize(url.searchParams.get("limit"));
  const args = [who.xuid || "", Number(b.id)];
  let extra = "";
  if (cur?.id) { args.push(int(cur.id)); extra = ` AND i.id < $${args.length}::bigint`; }
  const rows = await sql.query(`SELECT ${POST_COLS}, i.id AS item_id FROM biz_collection_items i JOIN ${POST_FROM.replace("biz_posts p", "biz_posts p ON p.id = i.post_id AND p.status = 'live'")}
     WHERE i.collection_id = $2::bigint${extra} ORDER BY i.id DESC LIMIT ${limit + 1}`, args);
  const page = rows.slice(0, limit);
  return json({ ok: true, collection: shapeBoard(b, who), items: page.map((r) => shapePost(r, who)), next: rows.length > limit ? enc({ id: Number(page[page.length - 1].item_id) }) : null });
}
// POST /api/biz/showcase/collections { name, public }
export async function createCollection(request, env) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const body = await readJson(request);
  const name = await required(sql, body.name, 40, "Name");
  const b = await makeBoard(sql, who, name, Boolean(body.public));
  return json({ ok: true, collection: shapeBoard(b, who, { count: 0, covers: [], has: false }) });
}
async function makeBoard(sql, who, name, isPublic) {
  const [row] = await sql`INSERT INTO biz_collections (owner_xuid, owner_name, name, is_public)
    SELECT ${who.xuid}::text, ${who.name}::text, ${name}::text, ${isPublic}::boolean
     WHERE (SELECT count(*) FROM biz_collections WHERE owner_xuid = ${who.xuid}::text) < ${COLLECTIONS_PER_MEMBER}::int
    ON CONFLICT DO NOTHING RETURNING *`;
  if (row) return row;
  const [n] = await sql`SELECT count(*)::int AS n FROM biz_collections WHERE owner_xuid = ${who.xuid}::text`;
  if (Number(n.n) >= COLLECTIONS_PER_MEMBER) throw new HttpError(409, `You can have ${COLLECTIONS_PER_MEMBER} collections. Delete one to make a new one.`);
  throw new HttpError(409, "You already have a collection with that name.");
}
// POST /api/biz/showcase/collections/:cid/edit { name?, public? }
export async function editCollection(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const b = await ownBoard(sql, who, params);
  const body = await readJson(request);
  const name = body.name !== undefined ? await required(sql, body.name, 40, "Name") : b.name;
  const isPublic = body.public !== undefined ? Boolean(body.public) : b.is_public;
  try { await sql`UPDATE biz_collections SET name = ${name}::text, is_public = ${isPublic}::boolean WHERE id = ${Number(b.id)}::bigint AND owner_xuid = ${who.xuid}::text`; }
  catch (e) { if (/duplicate|unique/i.test(String(e.message))) throw new HttpError(409, "You already have a collection with that name."); throw e; }
  return json({ ok: true });
}
// POST /api/biz/showcase/collections/:cid/delete
export async function deleteCollection(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const b = await ownBoard(sql, who, params);
  const posts = (await sql`SELECT post_id FROM biz_collection_items WHERE collection_id = ${Number(b.id)}::bigint`).map((r) => Number(r.post_id));
  await sql`DELETE FROM biz_collections WHERE id = ${Number(b.id)}::bigint AND owner_xuid = ${who.xuid}::text`;
  await recountSaves(sql, posts);
  return json({ ok: true });
}
async function addToBoard(sql, who, boardId, pid) {
  await sql`WITH ins AS (
      INSERT INTO biz_collection_items (collection_id, post_id)
      SELECT c.id, p.id FROM biz_collections c, biz_posts p
       WHERE c.id = ${boardId}::bigint AND c.owner_xuid = ${who.xuid}::text AND p.id = ${pid}::bigint AND p.status = 'live'
         AND (SELECT count(*) FROM biz_collection_items WHERE collection_id = c.id) < ${ITEMS_PER_COLLECTION}::int
      ON CONFLICT DO NOTHING RETURNING 1)
    UPDATE biz_posts SET saves = saves + (SELECT count(*) FROM ins)::int
     WHERE id = ${pid}::bigint AND status = 'live'
       AND NOT EXISTS (SELECT 1 FROM biz_collection_items i JOIN biz_collections c ON c.id = i.collection_id WHERE i.post_id = ${pid}::bigint AND c.owner_xuid = ${who.xuid}::text)`;
  const [now] = await sql`SELECT saves FROM biz_posts WHERE id = ${pid}::bigint AND status = 'live'`;
  if (!now) throw new HttpError(404, "That post isn't here any more.");
  const [has] = await sql`SELECT 1 AS x FROM biz_collection_items WHERE collection_id = ${boardId}::bigint AND post_id = ${pid}::bigint`;
  if (!has) throw new HttpError(409, `That collection is full (${ITEMS_PER_COLLECTION} posts).`);   // nothing was added and it isn't there already
  return Number(now.saves);
}
// POST /api/biz/showcase/collections/:cid/add { postId }   and   /remove { postId }
export async function collectionAdd(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const b = await ownBoard(sql, who, params);
  const body = await readJson(request);
  const saves = await addToBoard(sql, who, Number(b.id), int(body.postId));
  return json({ ok: true, saves });
}
export async function collectionRemove(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const b = await ownBoard(sql, who, params);
  const pid = int((await readJson(request)).postId);
  await sql`WITH del AS (DELETE FROM biz_collection_items WHERE collection_id = ${Number(b.id)}::bigint AND post_id = ${pid}::bigint RETURNING 1)
    UPDATE biz_posts SET saves = GREATEST(saves - (SELECT count(*) FROM del)::int, 0)
     WHERE id = ${pid}::bigint AND NOT EXISTS (SELECT 1 FROM biz_collection_items i JOIN biz_collections c ON c.id = i.collection_id
        WHERE i.post_id = ${pid}::bigint AND c.owner_xuid = ${who.xuid}::text AND i.collection_id <> ${Number(b.id)}::bigint)`;
  const [now] = await sql`SELECT saves FROM biz_posts WHERE id = ${pid}::bigint`;
  return json({ ok: true, saves: Number(now?.saves || 0) });
}
// POST /api/biz/showcase/:id/save: one tap. Goes into the private "Saved" collection (made on the first tap).
export async function quickSave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const pid = postId(params);
  await loadPost(sql, pid, who);
  let [b] = await sql`SELECT * FROM biz_collections WHERE owner_xuid = ${who.xuid}::text AND lower(name) = lower(${DEFAULT_BOARD}::text)`;
  if (!b) b = await makeBoard(sql, who, DEFAULT_BOARD, false).catch(async (e) => {
    if (e.status === 409 && /already have/.test(e.message)) return (await sql`SELECT * FROM biz_collections WHERE owner_xuid = ${who.xuid}::text AND lower(name) = lower(${DEFAULT_BOARD}::text)`)[0];
    throw e;
  });
  const saves = await addToBoard(sql, who, Number(b.id), pid);
  return json({ ok: true, saves, collection: { id: Number(b.id), name: b.name } });
}

// ---------- follows and people ----------
// POST /api/biz/showcase/follow { kind: "member" | "company", target, on }
export async function follow(request, env) {
  const sql = getDb(env);
  const who = await member(request, env, sql);
  const body = await readJson(request);
  const kind = body.kind === "company" ? "company" : body.kind === "member" ? "member" : null;
  if (!kind) throw new HttpError(400, "Choose a person or a company.");
  const target = String(body.target || "").trim().slice(0, 40);
  if (kind === "member") {
    if (target === who.xuid) throw new HttpError(400, "You can't follow yourself.");
    if (!(await sql`SELECT 1 AS x FROM players WHERE xuid = ${target}::text`).length) throw new HttpError(404, "We couldn't find that player.");
  } else if (!(await sql`SELECT 1 AS x FROM companies WHERE id = ${int(target)}::bigint AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`).length) throw new HttpError(404, "That company isn't on the market.");
  const key = kind === "company" ? String(int(target)) : target;
  if (body.on === false) await sql`DELETE FROM biz_follows WHERE follower_xuid = ${who.xuid}::text AND kind = ${kind}::text AND target = ${key}::text`;
  else {
    const r = await sql`INSERT INTO biz_follows (follower_xuid, kind, target)
      SELECT ${who.xuid}::text, ${kind}::text, ${key}::text WHERE (SELECT count(*) FROM biz_follows WHERE follower_xuid = ${who.xuid}::text) < ${MAX_FOLLOWING}::int
      ON CONFLICT DO NOTHING RETURNING 1`;
    if (!r.length && !(await sql`SELECT 1 AS x FROM biz_follows WHERE follower_xuid = ${who.xuid}::text AND kind = ${kind}::text AND target = ${key}::text`).length) {
      throw new HttpError(409, `You can follow ${MAX_FOLLOWING} people and companies. Unfollow someone first.`);
    }
  }
  const [n] = await sql`SELECT count(*)::int AS n FROM biz_follows WHERE kind = ${kind}::text AND target = ${key}::text`;
  return json({ ok: true, following: body.on !== false, followers: Number(n.n) });
}
// GET /api/biz/showcase/who/:kind/:target: the header of a profile feed / company feed
export async function person(request, env, ctx, url, params) {
  const sql = getDb(env);
  const v = await viewer(request, env, sql);
  const isCo = params.kind === "company";
  if (!isCo && params.kind !== "member") throw new HttpError(404, "Not found.");
  const key = isCo ? String(int(params.target)) : String(params.target).slice(0, 40);
  const [following] = await sql`SELECT EXISTS (SELECT 1 FROM biz_follows WHERE follower_xuid = ${v.xuid || ""}::text AND kind = ${params.kind}::text AND target = ${key}::text) AS f`;
  const [fol] = await sql`SELECT count(*)::int AS n FROM biz_follows WHERE kind = ${params.kind}::text AND target = ${key}::text`;
  if (isCo) {
    const [c] = await sql`SELECT id, name, ticker, tagline FROM companies WHERE id = ${int(key)}::bigint AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
    if (!c) throw new HttpError(404, "That company isn't on the market.");
    const [s] = await sql`SELECT count(*)::int AS posts, COALESCE(sum(hearts), 0)::int AS hearts FROM biz_posts WHERE company_id = ${int(key)}::bigint AND status = 'live'`;
    return json({ ok: true, kind: "company", id: Number(c.id), name: c.name, ticker: c.ticker, tagline: c.tagline || "", posts: Number(s.posts), hearts: Number(s.hearts), followers: Number(fol.n), following: Boolean(following.f) });
  }
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${key}::text`;
  if (!p) throw new HttpError(404, "We couldn't find that player.");
  const [s] = await sql`SELECT count(*)::int AS posts, COALESCE(sum(hearts), 0)::int AS hearts FROM biz_posts WHERE xuid = ${key}::text AND status = 'live'`;
  const talent = (await tableExists(sql, "biz_talent")) ? (await sql`SELECT 1 AS x FROM biz_talent WHERE xuid = ${key}::text`).length > 0 : false;
  return json({ ok: true, kind: "member", xuid: p.xuid, name: p.gamertag, posts: Number(s.posts), hearts: Number(s.hearts), followers: Number(fol.n), following: Boolean(following.f), me: p.xuid === v.xuid, talent });
}

// ---------- awards ----------
// GET /api/biz/showcase/awards: the latest winners (12 weeks)
export async function awards(request, env) {
  const sql = getDb(env);
  await viewer(request, env, sql);
  const rows = await sql`SELECT a.id, a.week, a.kind, a.post_id, a.company_id, a.xuid, a.name, a.title, a.cover, a.score, p.status AS post_status
      FROM biz_awards a LEFT JOIN biz_posts p ON p.id = a.post_id ORDER BY a.week DESC, a.kind LIMIT 24`;
  return json({ ok: true, items: rows.map((a) => ({ id: Number(a.id), week: dayKey(new Date(a.week)), kind: a.kind, postId: a.post_id && a.post_status === "live" ? Number(a.post_id) : null,
    companyId: a.company_id ? Number(a.company_id) : null, xuid: a.xuid, name: a.name, title: a.title, cover: a.post_status === "live" && a.cover ? shapeImages([a.cover])[0] : null, score: Number(a.score) })) });
}

const WINDOW_SHOT = `
  SELECT p.id, p.xuid, p.name, p.title, p.images,
    ((SELECT count(*) FROM biz_post_hearts h WHERE h.post_id = p.id AND h.xuid <> p.xuid AND h.created_at >= $1::timestamptz AND h.created_at < $2::timestamptz)
   + 3 * (SELECT count(DISTINCT c.owner_xuid) FROM biz_collection_items i JOIN biz_collections c ON c.id = i.collection_id WHERE i.post_id = p.id AND c.owner_xuid <> p.xuid AND i.added_at >= $1::timestamptz AND i.added_at < $2::timestamptz)
   + 2 * (SELECT count(*) FROM biz_post_comments m WHERE m.post_id = p.id AND m.xuid <> p.xuid AND m.created_at >= $1::timestamptz AND m.created_at < $2::timestamptz))::float8 AS score
    FROM biz_posts p WHERE p.status = 'live' AND p.created_at >= $1::timestamptz AND p.created_at < $2::timestamptz
    ORDER BY score DESC, p.id ASC LIMIT 1`;
const companyQuery = (withTrust) => `
  SELECT * FROM (SELECT co.id, co.name, co.owner_xuid, co.owner_name,
    (5 * (SELECT count(*) FROM biz_follows f WHERE f.kind = 'company' AND f.target = co.id::text AND f.follower_xuid <> co.owner_xuid AND f.created_at >= $1::timestamptz AND f.created_at < $2::timestamptz)
   + (SELECT count(*) FROM biz_post_hearts h JOIN biz_posts p ON p.id = h.post_id WHERE p.company_id = co.id AND p.status = 'live' AND h.xuid <> p.xuid AND h.created_at >= $1::timestamptz AND h.created_at < $2::timestamptz))::float8 AS base
    ${withTrust ? ", COALESCE((SELECT t.score FROM company_trust_cache t WHERE t.company_id = co.id), 0) / 10.0 AS trust" : ", 0 AS trust"}
    FROM companies co WHERE co.status = 'active' AND co.institution IS DISTINCT FROM 'government' AND co.institution IS DISTINCT FROM 'agency') s WHERE s.base > 0 ORDER BY (s.base + s.trust) DESC, s.id ASC LIMIT 1`;

// Picks "Shot of the week" and "Company of the week" for the 7 days before `boundary`. Runs once per week.
export async function runAwards(env, sql, boundary) {
  const week = dayKey(boundary);
  const [claim] = await sql`INSERT INTO biz_award_runs (week) VALUES (${week}::date) ON CONFLICT DO NOTHING RETURNING week`;
  if (!claim) return false;
  try {
    const to = boundary.toISOString(), from = new Date(boundary.getTime() - 7 * 864e5).toISOString();
    const [shot] = await sql.query(WINDOW_SHOT, [from, to]);
    if (shot && Number(shot.score) > 0) {
      const cover = shapeImages(shot.images)[0];
      const [ins] = await sql`INSERT INTO biz_awards (week, kind, post_id, xuid, name, title, cover, score)
        VALUES (${week}::date, 'shot', ${Number(shot.id)}::bigint, ${shot.xuid}::text, ${shot.name}::text, ${shot.title}::text, ${cover ? JSON.stringify({ id: cover.id, w: cover.w, h: cover.h }) : null}::jsonb, ${Number(shot.score)}::numeric)
        ON CONFLICT DO NOTHING RETURNING id`;
      if (ins) await tell(env, sql, shot.xuid, "Your shot won Shot of the week", `"${String(shot.title).slice(0, 60)}" was the most loved shot this week. Congratulations!`, `showcase-award-shot-${week}`, `/biz/#/showcase/${Number(shot.id)}`);
    }
    const [co] = await sql.query(companyQuery(await tableExists(sql, "company_trust_cache")), [from, to]);
    if (co) {
      const [ins] = await sql`INSERT INTO biz_awards (week, kind, company_id, xuid, name, title, score)
        VALUES (${week}::date, 'company', ${Number(co.id)}::bigint, ${co.owner_xuid}::text, ${co.owner_name || ""}::text, ${co.name}::text, ${Number(co.base) + Number(co.trust)}::numeric)
        ON CONFLICT DO NOTHING RETURNING id`;
      if (ins) {
        const runners = (await sql`SELECT xuid FROM company_members WHERE company_id = ${Number(co.id)}::bigint AND role = 'cofounder'`).map((r) => r.xuid);
        await tell(env, sql, [co.owner_xuid, ...runners], "Your company is Company of the week", `${co.name} had the most new followers and hearts in the Showcase this week.`, `showcase-award-company-${week}`, `/biz/#/c/${Number(co.id)}`);
      }
    }
    return true;
  } catch (e) {
    await sql`DELETE FROM biz_award_runs WHERE week = ${week}::date`.catch(() => {});   // not finished: let the next run try again
    throw e;
  }
}
// Every 5 minutes (cheap): picks the awards once a week after Sunday 12:00 UTC, and tidies old rows once a day.
export async function cron(env, now = new Date()) {
  const sql = getDb(env);
  const boundary = weekBoundary(now);
  const [done] = await sql`SELECT 1 AS x FROM biz_award_runs WHERE week = ${dayKey(boundary)}::date`;
  if (!done) await runAwards(env, sql, boundary);
  if (now.getUTCHours() === 3 && now.getUTCMinutes() < 5) {
    await sql`DELETE FROM biz_post_views WHERE day < current_date - 1`;
    await sql`DELETE FROM biz_posts WHERE status = 'deleted' AND created_at < now() - interval '2 days'`;
  }
}

// Static paths first: ":id" matches any word.
export const routes = [
  ["GET", "/api/biz/showcase/feed", feed],
  ["GET", "/api/biz/showcase/tags", tags],
  ["GET", "/api/biz/showcase/me", myInfo],
  ["GET", "/api/biz/showcase/awards", awards],
  ["GET", "/api/biz/showcase/collections", listCollections],
  ["POST", "/api/biz/showcase/collections", createCollection],
  ["POST", "/api/biz/showcase/follow", follow],
  ["GET", "/api/biz/showcase/admin/reports", adminReports],
  ["POST", "/api/biz/showcase/admin/reports/:id", adminDecide],
  ["GET", "/api/biz/showcase/collections/:cid", getCollection],
  ["POST", "/api/biz/showcase/collections/:cid/edit", editCollection],
  ["POST", "/api/biz/showcase/collections/:cid/delete", deleteCollection],
  ["POST", "/api/biz/showcase/collections/:cid/add", collectionAdd],
  ["POST", "/api/biz/showcase/collections/:cid/remove", collectionRemove],
  ["POST", "/api/biz/showcase/comments/:id/delete", deleteComment],
  ["GET", "/api/biz/showcase/who/:kind/:target", person],
  ["POST", "/api/biz/showcase", createPost],
  ["GET", "/api/biz/showcase/:id", getPost],
  ["POST", "/api/biz/showcase/:id/edit", editPost],
  ["POST", "/api/biz/showcase/:id/delete", deletePost],
  ["POST", "/api/biz/showcase/:id/remove", staffRemove],
  ["POST", "/api/biz/showcase/:id/report", report],
  ["POST", "/api/biz/showcase/:id/heart", heart],
  ["POST", "/api/biz/showcase/:id/repost", repost],
  ["POST", "/api/biz/showcase/:id/save", quickSave],
  ["POST", "/api/biz/showcase/:id/view", view],
  ["GET", "/api/biz/showcase/:id/comments", listComments],
  ["GET", "/api/biz/showcase/:id/reactions", reactionsList],
  ["POST", "/api/biz/showcase/:id/comments", addComment],
];
