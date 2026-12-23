// Galaxy Business talent marketplace ("hire a player"): talent profiles keyed by Minecraft xuid, service packages, a portfolio with
// pictures, hearts and views, following and a private shortlist. Tables (migration 0122_biz_talent): biz_talent, biz_talent_packages,
// biz_talent_items, biz_talent_hearts, biz_talent_views, biz_talent_follows, biz_talent_follow_seen, biz_talent_shortlist.
// No money moves here. Hiring goes through the gigs module (POST /api/biz/gigs/direct). Ratings and completed jobs are read from
// biz_gig_reviews / biz_gigs, which may not exist yet, so they are looked up with to_regclass and never assumed.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { sha256 } from "../lib/crypto.js";
import { me, linked, clean } from "./stocks.js";
import { notify } from "./notify.js";

// ---------- limits ----------
export const CATEGORIES = ["Building", "Redstone", "Terraforming", "Pixel art", "Commands & plugins", "Design", "Writing", "Trading", "Management", "Other"];
export const MAX_HEADLINE = 60, MAX_ABOUT = 600, MAX_SKILLS = 12, MAX_SKILL_LEN = 24, MAX_CATEGORIES = 3, MAX_TEXT = 60;
export const MAX_PACKAGES = 3, MAX_INCLUDED = 6, MAX_INCLUDED_LEN = 80, PRICE_MIN = 500, PRICE_MAX = 500_000, DAYS_MIN = 1, DAYS_MAX = 60, MAX_PACKAGE_NAME = 30;
export const MAX_ITEMS = 12, MAX_PICS = 4, MAX_ITEM_TITLE = 60, MAX_ITEM_DESC = 400, MAX_ITEM_TAGS = 5, MAX_TAG_LEN = 20;
export const MAX_INVITE = 200;
export const MAX_SHORTLIST = 100, PAGE = 24, MILESTONES = [100, 50, 10];
const SORTS = ["popular", "new", "top", "price"];

const int = (v) => Math.floor(Number(v) || 0);
const str = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const esc = (s) => s.replace(/[\\%_]/g, "\\$&");
const picUrl = (id) => `/api/biz/images/${Number(id)}`;

// ---------- who is who ----------
async function audit(sql, actorId, action, details) {
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actorId}, ${action}, ${JSON.stringify(details)}::jsonb)`;
}
async function tell(env, userIds, title, body, tag, url) {
  try { await notify(env, userIds, "business", { title, body, url, tag }); }
  catch (e) { console.error("talent notification failed", e); }   // a failed push never undoes the action
}
async function userIdOf(sql, xuid) {
  const [r] = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}`;
  return r ? Number(r.id) : null;
}
async function hasTable(sql, name) {
  const [t] = await sql`SELECT to_regclass(${name}::text) IS NOT NULL AS ok`;
  return Boolean(t?.ok);
}
const isStaff = (user) => can(user, "manage_economy");
async function staffOnly(request, env, sql) {
  const who = await me(request, env, sql);
  if (!isStaff(who.user)) throw new HttpError(403, "Your rank can't manage the economy.");
  return who;
}
// The profile of this xuid if the viewer may see it (public, own, or staff); otherwise 404 (hidden profiles do not exist for others).
async function visibleTalent(sql, who, xuid) {
  const [t] = await sql`SELECT t.*, p.gamertag AS name FROM biz_talent t JOIN players p ON p.xuid = t.xuid WHERE t.xuid = ${String(xuid)}`;
  const own = t && who.xuid && who.xuid === t.xuid;
  const open = t && !t.hidden && t.listed && t.headline !== "";
  if (!t || !(open || own || isStaff(who.user))) throw new HttpError(404, "That talent profile isn't available.");
  return t;
}
async function myProfile(sql, who) {
  linked(who);
  const [t] = await sql`SELECT * FROM biz_talent WHERE xuid = ${who.xuid}`;
  return t || null;
}

// ---------- text checks ----------
async function text(sql, value, max, label, { required = false } = {}) {
  const v = str(value);
  if (!v) { if (required) throw new HttpError(400, `${label} can't be empty.`); return ""; }
  if (v.length > max) throw new HttpError(400, `${label} can be at most ${max} characters.`);
  return clean(sql, v, max, label);
}
async function list(sql, value, maxCount, maxLen, label) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const out = [], seen = new Set();
  for (const x of raw) {
    const v = str(x);
    if (!v || seen.has(v.toLowerCase())) continue;
    if (v.length > maxLen) throw new HttpError(400, `Each ${label} can be at most ${maxLen} characters.`);
    seen.add(v.toLowerCase()); out.push(v);
  }
  if (out.length > maxCount) throw new HttpError(400, `You can add up to ${maxCount} ${label}s.`);
  if (out.length) await clean(sql, out.join(", "), 2000, label);
  return out;
}
// picture ids this member really owns (never trust ids from the browser)
async function ownedPics(sql, user, ids, max) {
  const uniq = [...new Set((Array.isArray(ids) ? ids : []).map(int).filter((n) => n > 0))];
  if (uniq.length > max) throw new HttpError(400, `You can add up to ${max} pictures.`);
  if (!uniq.length) return [];
  const rows = await sql`SELECT id FROM biz_images WHERE id = ANY(${uniq}::bigint[]) AND user_id = ${user.id}`;
  if (rows.length !== uniq.length) throw new HttpError(400, "One of those pictures isn't yours or was removed. Upload it again.");
  return uniq;   // keep the order the member chose
}
async function ownedPic(sql, user, id) {
  if (!id) return null;
  const [one] = await ownedPics(sql, user, [id], 1);
  return one || null;
}

// ---------- shaping ----------
async function stats(sql, xuid) {
  let rating = null, completed = null;
  if (await hasTable(sql, "biz_gig_reviews")) {
    const [r] = await sql`SELECT avg(rating)::float AS avg, count(*)::int AS n FROM biz_gig_reviews WHERE reviewee_xuid = ${xuid}`;
    if (r && Number(r.n) > 0) rating = { avg: Math.round(Number(r.avg) * 10) / 10, count: Number(r.n) };
  }
  if (await hasTable(sql, "biz_gigs")) {
    const [c] = await sql`SELECT count(*)::int AS n FROM biz_gigs WHERE freelancer_xuid = ${xuid} AND status = 'completed'`;
    completed = Number(c?.n || 0);
  }
  return { rating, completed };
}
const picsOf = (v) => (Array.isArray(v) ? v : []).map((id) => ({ id: Number(id), url: picUrl(id) }));
function shapeCard(r) {
  const cover = Array.isArray(r.cover_pics) && r.cover_pics.length ? Number(r.cover_pics[0]) : null;
  return {
    xuid: r.xuid, name: r.name, headline: r.headline, available: Boolean(r.available), statusText: r.status_text || "",
    categories: r.categories || [], skills: (r.skills || []).slice(0, 4),
    cover: cover ? picUrl(cover) : null, avatar: r.avatar_image ? picUrl(r.avatar_image) : null,
    rating: r.rn > 0 ? { avg: Math.round(Number(r.avg) * 10) / 10, count: Number(r.rn) } : null,
    startingCents: r.from_cents == null ? null : Number(r.from_cents),
    followers: Number(r.followers || 0), hearts: Number(r.hearts_total || 0), saved: Boolean(r.saved),
  };
}
const CARD_SELECT = (rev, who) => `
  SELECT t.xuid, t.headline, t.available, t.status_text, t.categories, t.skills, t.avatar_image, t.followers, t.hearts_total, t.created_at, t.about, p.gamertag AS name,
         rv.avg, rv.n AS rn,
         (SELECT min(k.price_cents) FROM biz_talent_packages k WHERE k.xuid = t.xuid) AS from_cents,
         (SELECT i.pics FROM biz_talent_items i WHERE i.xuid = t.xuid AND jsonb_array_length(i.pics) > 0 ORDER BY i.pinned DESC, i.position, i.id LIMIT 1) AS cover_pics,
         EXISTS (SELECT 1 FROM biz_talent_shortlist s WHERE s.owner_xuid = ${who} AND s.talent_xuid = t.xuid) AS saved
    FROM biz_talent t JOIN players p ON p.xuid = t.xuid ${rev}
   WHERE NOT t.hidden AND t.listed AND t.headline <> ''`;
const revJoin = (has) => (has
  ? "LEFT JOIN LATERAL (SELECT avg(rating)::float AS avg, count(*)::int AS n FROM biz_gig_reviews WHERE reviewee_xuid = t.xuid) rv ON true"
  : "LEFT JOIN LATERAL (SELECT NULL::float AS avg, 0::int AS n) rv ON true");

// ---------- browse ----------
// GET /api/biz/talent?q=&category=&skill=&available=1&minRating=&minPrice=&maxPrice=&sort=&cursor=   (prices in cents)
export async function browse(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const g = (k) => url.searchParams.get(k) || "";
  const params = [who.xuid || ""];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  const where = [];
  const q = str(g("q")).slice(0, 60);
  if (q) { const p = add(`%${esc(q)}%`); where.push(`(x.name ILIKE ${p} OR x.headline ILIKE ${p} OR x.about ILIKE ${p} OR array_to_string(x.skills, ' ') ILIKE ${p} OR array_to_string(x.categories, ' ') ILIKE ${p})`); }
  const cat = g("category");
  if (cat) { if (!CATEGORIES.includes(cat)) throw new HttpError(400, "That category doesn't exist."); where.push(`${add(cat)} = ANY(x.categories)`); }
  const skill = str(g("skill")).toLowerCase().slice(0, MAX_SKILL_LEN);
  if (skill) where.push(`EXISTS (SELECT 1 FROM unnest(x.skills) sk WHERE lower(sk) = ${add(skill)})`);
  if (g("available") === "1") where.push("x.available");
  const minRating = Math.min(5, Math.max(0, Number(g("minRating")) || 0));
  if (minRating > 0) where.push(`coalesce(x.avg, 0) >= ${add(minRating)}::float`);
  const minPrice = int(g("minPrice")), maxPrice = int(g("maxPrice"));
  if (minPrice > 0) where.push(`x.from_cents >= ${add(minPrice)}::int`);
  if (maxPrice > 0) where.push(`x.from_cents <= ${add(maxPrice)}::int`);
  const sort = SORTS.includes(g("sort")) ? g("sort") : "popular";
  const hasReviews = await hasTable(sql, "biz_gig_reviews");
  const order = {
    popular: "(x.followers * 3 + x.hearts_total * 2) DESC, x.created_at DESC, x.xuid",
    new: "x.created_at DESC, x.xuid",
    top: "coalesce(x.avg, 0) DESC, x.rn DESC, (x.followers * 3 + x.hearts_total * 2) DESC, x.xuid",
    price: "x.from_cents ASC NULLS LAST, x.xuid",
  }[hasReviews || sort !== "top" ? sort : "popular"];
  const offset = Math.min(5000, Math.max(0, int(g("cursor"))));
  const text = `SELECT x.* FROM (${CARD_SELECT(revJoin(hasReviews), "$1::text")}) x ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order} LIMIT ${PAGE + 1} OFFSET ${offset}`;
  const rows = await sql.query(text, params);
  const more = rows.length > PAGE;
  return json({ ok: true, items: rows.slice(0, PAGE).map(shapeCard), next: more ? String(offset + PAGE) : null, categories: CATEGORIES });
}

// ---------- one profile ----------
async function itemsOf(sql, xuid, viewerXuid) {
  const rows = await sql`
    SELECT i.*, c.name AS company_name,
           EXISTS (SELECT 1 FROM biz_talent_hearts h WHERE h.item_id = i.id AND h.xuid = ${viewerXuid || ""}) AS hearted
      FROM biz_talent_items i LEFT JOIN companies c ON c.id = i.company_id
     WHERE i.xuid = ${xuid} ORDER BY i.pinned DESC, i.position, i.id`;
  return rows.map((i) => ({
    id: Number(i.id), title: i.title, description: i.description, pics: picsOf(i.pics), tags: i.tags || [],
    company: i.company_id && i.company_name ? { id: Number(i.company_id), name: i.company_name } : null,
    pinned: Boolean(i.pinned), position: Number(i.position), hearts: Number(i.hearts), views: Number(i.views), hearted: Boolean(i.hearted), createdAt: i.created_at,
  }));
}
async function packagesOf(sql, xuid) {
  const rows = await sql`SELECT tier, name, price_cents, days, included FROM biz_talent_packages WHERE xuid = ${xuid} ORDER BY tier`;
  return rows.map((k) => ({ tier: Number(k.tier), name: k.name, priceCents: Number(k.price_cents), days: Number(k.days), included: k.included || [] }));
}
async function reviewsOf(sql, xuid) {
  if (!(await hasTable(sql, "biz_gig_reviews"))) return [];
  const rows = await sql`SELECT reviewer_name, rating, body, created_at FROM biz_gig_reviews WHERE reviewee_xuid = ${xuid} ORDER BY id DESC LIMIT 30`;
  return rows.map((r) => ({ name: r.reviewer_name, rating: Number(r.rating), body: r.body || "", at: r.created_at }));
}
async function similarTo(sql, t, who) {
  const hasReviews = await hasTable(sql, "biz_gig_reviews");
  const rows = await sql.query(
    `SELECT x.* FROM (${CARD_SELECT(revJoin(hasReviews), "$1::text")}) x
      WHERE x.xuid <> $2 AND (x.categories && $3::text[] OR x.skills && $4::text[])
      ORDER BY (x.followers * 3 + x.hearts_total * 2) DESC, x.xuid LIMIT 6`, [who.xuid || "", t.xuid, t.categories || [], t.skills || []]);
  return rows.map(shapeCard);
}
function publicProfile(t, st, since) {
  return {
    xuid: t.xuid, name: t.name, headline: t.headline, about: t.about, skills: t.skills || [], categories: t.categories || [], location: t.location, languages: t.languages,
    available: Boolean(t.available), statusText: t.status_text || "", listed: Boolean(t.listed), hidden: Boolean(t.hidden), hiddenReason: t.hidden ? t.hidden_reason : "",
    avatar: t.avatar_image ? picUrl(t.avatar_image) : null, banner: t.banner_image ? picUrl(t.banner_image) : null,
    followers: Number(t.followers), heartsTotal: Number(t.hearts_total), memberSince: since || t.created_at,
    rating: st.rating, completed: st.completed, responseTime: null,   // response time needs the gigs module's reply times; left out until they exist
  };
}
async function memberSince(sql, xuid) {
  const [r] = await sql`SELECT u.created_at FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}`;
  return r?.created_at || null;
}

// GET /api/biz/talent/:xuid
export async function profile(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const t = await visibleTalent(sql, who, params.xuid);
  const [st, since, items, packages, reviews, similar] = await Promise.all([
    stats(sql, t.xuid), memberSince(sql, t.xuid), itemsOf(sql, t.xuid, who.xuid), packagesOf(sql, t.xuid), reviewsOf(sql, t.xuid), similarTo(sql, t, who)]);
  const own = Boolean(who.xuid && who.xuid === t.xuid);
  let following = false, saved = false;
  if (who.xuid && !own) {
    const [f] = await sql`SELECT EXISTS (SELECT 1 FROM biz_talent_follows WHERE follower_xuid = ${who.xuid} AND talent_xuid = ${t.xuid}) AS a, EXISTS (SELECT 1 FROM biz_talent_shortlist WHERE owner_xuid = ${who.xuid} AND talent_xuid = ${t.xuid}) AS b`;
    following = Boolean(f.a); saved = Boolean(f.b);
  }
  return json({ ok: true, profile: publicProfile(t, st, since), packages, items, reviews, similar,
    viewer: { own, following, saved, linked: Boolean(who.xuid), staff: isStaff(who.user) } });
}

// ---------- my profile ----------
function tips(t, packages, items) {
  const list = [
    [Boolean(t?.headline), 10, "Write a headline that says what you do."],
    [(t?.about || "").length >= 80, 15, "Tell people about yourself in a few sentences."],
    [(t?.skills || []).length >= 3, 10, "Add at least 3 skills."],
    [(t?.categories || []).length >= 1, 10, "Pick a category."],
    [Boolean(t?.avatar_image), 10, "Add a profile picture."],
    [items.length >= 1, 15, "Add your first portfolio item."],
    [items.length >= 3, 10, "Show at least 3 pieces of work."],
    [items.some((i) => i.pics.length > 0), 5, "Add pictures to your work. People hire with their eyes."],
    [packages.length >= 1, 15, "Add a service package with a price."],
  ];
  return { score: list.filter((x) => x[0]).reduce((a, x) => a + x[1], 0), tips: list.filter((x) => !x[0]).map((x) => x[2]) };
}

// GET /api/biz/talent/me
export async function mine(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, profile: null, categories: CATEGORIES });
  const t = await myProfile(sql, who);
  if (!t) return json({ ok: true, linked: true, name: who.name, profile: null, packages: [], items: [], completeness: tips(null, [], []), categories: CATEGORIES });
  const [st, since, items, packages] = await Promise.all([stats(sql, t.xuid), memberSince(sql, t.xuid), itemsOf(sql, t.xuid, who.xuid), packagesOf(sql, t.xuid)]);
  return json({ ok: true, linked: true, name: who.name, profile: publicProfile({ ...t, name: who.name }, st, since), packages, items, completeness: tips(t, packages, items),
    limits: { headline: MAX_HEADLINE, about: MAX_ABOUT, skills: MAX_SKILLS, items: MAX_ITEMS, pics: MAX_PICS, packages: MAX_PACKAGES, included: MAX_INCLUDED }, categories: CATEGORIES });
}

// POST /api/biz/talent/me  { headline, about, skills[], categories[], location, languages, available, statusText, listed, avatarImage, bannerImage }
export async function saveMine(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talent:${who.user.id}`);
  const b = await readJson(request, 8192);
  const old = await myProfile(sql, who);
  const headline = await text(sql, b.headline, MAX_HEADLINE, "Headline", { required: true });
  const about = await text(sql, b.about, MAX_ABOUT, "About");
  const skills = await list(sql, b.skills, MAX_SKILLS, MAX_SKILL_LEN, "skill");
  const categories = [...new Set((Array.isArray(b.categories) ? b.categories : []).map(str).filter(Boolean))];
  if (categories.some((c) => !CATEGORIES.includes(c))) throw new HttpError(400, "One of those categories doesn't exist.");
  if (categories.length > MAX_CATEGORIES) throw new HttpError(400, `Pick up to ${MAX_CATEGORIES} categories.`);
  const location = await text(sql, b.location, MAX_TEXT, "Location");
  const languages = await text(sql, b.languages, MAX_TEXT, "Languages");
  const statusText = await text(sql, b.statusText, MAX_TEXT, "Status");
  const available = Boolean(b.available), listed = b.listed === undefined ? (old ? old.listed : true) : Boolean(b.listed);
  const avatar = b.avatarImage === undefined ? (old?.avatar_image ?? null) : await ownedPic(sql, who.user, b.avatarImage);
  const banner = b.bannerImage === undefined ? (old?.banner_image ?? null) : await ownedPic(sql, who.user, b.bannerImage);
  await sql`
    INSERT INTO biz_talent (xuid, headline, about, skills, categories, location, languages, available, status_text, listed, avatar_image, banner_image)
    VALUES (${who.xuid}, ${headline}, ${about}, ${skills}::text[], ${categories}::text[], ${location}, ${languages}, ${available}, ${statusText}, ${listed}, ${avatar}::bigint, ${banner}::bigint)
    ON CONFLICT (xuid) DO UPDATE SET headline = EXCLUDED.headline, about = EXCLUDED.about, skills = EXCLUDED.skills, categories = EXCLUDED.categories,
      location = EXCLUDED.location, languages = EXCLUDED.languages, available = EXCLUDED.available, status_text = EXCLUDED.status_text, listed = EXCLUDED.listed,
      avatar_image = EXCLUDED.avatar_image, banner_image = EXCLUDED.banner_image, updated_at = now()`;
  return json({ ok: true, created: !old, message: old ? "Profile saved." : "Your talent profile is live." });
}

// POST /api/biz/talent/me/packages  { packages: [{ name, priceCents, days, included[] }] }  (the list replaces the old one; position = tier)
export async function savePackages(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talent:${who.user.id}`);
  if (!(await myProfile(sql, who))) throw new HttpError(400, "Save your profile first, then add packages.");
  const b = await readJson(request, 16384);
  const given = Array.isArray(b.packages) ? b.packages : [];
  if (given.length > MAX_PACKAGES) throw new HttpError(400, `You can offer up to ${MAX_PACKAGES} packages.`);
  const clean3 = [];
  for (const [n, k] of given.entries()) {
    const name = await text(sql, k.name, MAX_PACKAGE_NAME, `Package ${n + 1} name`, { required: true });
    const price = Number(k.priceCents), days = Number(k.days);
    if (!Number.isInteger(price) || price < PRICE_MIN || price > PRICE_MAX) throw new HttpError(400, `Package ${n + 1}: the price must be between $${PRICE_MIN / 100} and $${(PRICE_MAX / 100).toLocaleString("en-US")}.`);
    if (!Number.isInteger(days) || days < DAYS_MIN || days > DAYS_MAX) throw new HttpError(400, `Package ${n + 1}: delivery must be between ${DAYS_MIN} and ${DAYS_MAX} days.`);
    const included = (Array.isArray(k.included) ? k.included : []).map(str).filter(Boolean);
    if (included.length > MAX_INCLUDED) throw new HttpError(400, `Package ${n + 1}: list up to ${MAX_INCLUDED} things that are included.`);
    if (included.some((x) => x.length > MAX_INCLUDED_LEN)) throw new HttpError(400, `Package ${n + 1}: each line can be at most ${MAX_INCLUDED_LEN} characters.`);
    if (included.length) await clean(sql, included.join(" | "), 2000, `Package ${n + 1}`);
    clean3.push({ tier: n + 1, name, price, days, included });
  }
  await sql`DELETE FROM biz_talent_packages WHERE xuid = ${who.xuid} AND tier > ${clean3.length}`;
  for (const k of clean3) {
    await sql`INSERT INTO biz_talent_packages (xuid, tier, name, price_cents, days, included) VALUES (${who.xuid}, ${k.tier}::smallint, ${k.name}, ${k.price}::int, ${k.days}::int, ${k.included}::text[])
              ON CONFLICT (xuid, tier) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents, days = EXCLUDED.days, included = EXCLUDED.included`;
  }
  return json({ ok: true, packages: await packagesOf(sql, who.xuid), message: "Packages saved." });
}

// ---------- portfolio ----------
async function itemFields(sql, who, b) {
  const title = await text(sql, b.title, MAX_ITEM_TITLE, "Title", { required: true });
  const description = await text(sql, b.description, MAX_ITEM_DESC, "Description");
  const pics = await ownedPics(sql, who.user, b.pics, MAX_PICS);
  if (!pics.length) throw new HttpError(400, "Add at least one picture.");
  const tags = await list(sql, b.tags, MAX_ITEM_TAGS, MAX_TAG_LEN, "tag");
  let companyId = null;
  if (b.companyId) {
    companyId = int(b.companyId);
    const [c] = await sql`SELECT id FROM companies WHERE id = ${companyId} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`;
    if (!c) throw new HttpError(400, "That company isn't on the market.");
  }
  return { title, description, pics, tags, companyId };
}

// POST /api/biz/talent/me/items  { title, description, pics: [imageId], tags, companyId }
export async function addItem(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talent:${who.user.id}`);
  if (!(await myProfile(sql, who))) throw new HttpError(400, "Save your profile first, then add your work.");
  const f = await itemFields(sql, who, await readJson(request, 8192));
  // one statement: only inserts while the portfolio has room
  const [row] = await sql`
    INSERT INTO biz_talent_items (xuid, title, description, pics, tags, company_id, position)
    SELECT ${who.xuid}, ${f.title}, ${f.description}, ${JSON.stringify(f.pics)}::jsonb, ${f.tags}::text[], ${f.companyId}::bigint,
           coalesce((SELECT max(position) + 1 FROM biz_talent_items WHERE xuid = ${who.xuid}), 0)
     WHERE (SELECT count(*) FROM biz_talent_items WHERE xuid = ${who.xuid}) < ${MAX_ITEMS}
    RETURNING id`;
  if (!row) throw new HttpError(409, `Your portfolio is full (${MAX_ITEMS} items). Remove one to add another.`);
  return json({ ok: true, id: Number(row.id), message: "Added to your portfolio." });
}

// POST /api/biz/talent/me/items/:id  (edit)
export async function editItem(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talent:${who.user.id}`);
  const f = await itemFields(sql, who, await readJson(request, 8192));
  const done = await sql`UPDATE biz_talent_items SET title = ${f.title}, description = ${f.description}, pics = ${JSON.stringify(f.pics)}::jsonb, tags = ${f.tags}::text[], company_id = ${f.companyId}::bigint
                          WHERE id = ${int(params.id)} AND xuid = ${who.xuid} RETURNING id`;
  if (!done.length) throw new HttpError(404, "That isn't one of your portfolio items.");
  return json({ ok: true, message: "Saved." });
}

async function recount(sql, xuid) {
  await sql`UPDATE biz_talent SET hearts_total = coalesce((SELECT sum(hearts) FROM biz_talent_items WHERE xuid = ${xuid}), 0)::int,
                                  followers = (SELECT count(*) FROM biz_talent_follows WHERE talent_xuid = ${xuid})::int WHERE xuid = ${xuid}`;
}

// POST /api/biz/talent/me/items/:id/delete
export async function deleteItem(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const done = await sql`DELETE FROM biz_talent_items WHERE id = ${int(params.id)} AND xuid = ${who.xuid} RETURNING id`;
  if (!done.length) throw new HttpError(404, "That isn't one of your portfolio items.");
  await recount(sql, who.xuid);
  return json({ ok: true, message: "Removed." });
}

// POST /api/biz/talent/me/order  { ids: [itemId...], pinned: itemId | null }   the order of the whole list, and the one pinned hero item
export async function orderItems(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talent:${who.user.id}`);
  const b = await readJson(request, 4096);
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(int).filter((n) => n > 0))].slice(0, MAX_ITEMS);
  const pinned = b.pinned ? int(b.pinned) : 0;
  if (ids.length) {
    await sql`UPDATE biz_talent_items i SET position = o.ord::int FROM unnest(${ids}::bigint[]) WITH ORDINALITY AS o(id, ord) WHERE i.id = o.id AND i.xuid = ${who.xuid}`;
  }
  if (b.pinned !== undefined) {
    // one statement: exactly the chosen item (if it is theirs) is pinned, every other item of theirs is not
    await sql`UPDATE biz_talent_items SET pinned = (id = ${pinned}::bigint) WHERE xuid = ${who.xuid}`;
  }
  return json({ ok: true, items: await itemsOf(sql, who.xuid, who.xuid) });
}

// ---------- hearts and views ----------
async function openItem(sql, who, id) {
  const [i] = await sql`SELECT i.id, i.xuid, i.title, t.hidden, t.listed, t.headline FROM biz_talent_items i JOIN biz_talent t ON t.xuid = i.xuid WHERE i.id = ${int(id)}`;
  const own = i && who.xuid && who.xuid === i.xuid;
  if (!i || !((!i.hidden && i.listed && i.headline !== "") || own || isStaff(who.user))) throw new HttpError(404, "That work isn't available.");
  return { ...i, own };
}

// POST /api/biz/talent/items/:id/heart  { on: true|false }  (one heart per member per item; hearting twice changes nothing)
export async function heart(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talentheart:${who.user.id}`);
  const on = (await readJson(request, 512)).on !== false;
  const item = await openItem(sql, who, params.id);
  if (item.own) throw new HttpError(400, "You can't heart your own work.");
  if (on) await sql`INSERT INTO biz_talent_hearts (item_id, xuid) VALUES (${Number(item.id)}::bigint, ${who.xuid}) ON CONFLICT DO NOTHING`;
  else await sql`DELETE FROM biz_talent_hearts WHERE item_id = ${Number(item.id)}::bigint AND xuid = ${who.xuid}`;
  // the count is always recounted from the hearts themselves, so it can't drift
  const [c] = await sql`UPDATE biz_talent_items SET hearts = (SELECT count(*) FROM biz_talent_hearts WHERE item_id = ${Number(item.id)}::bigint)::int WHERE id = ${Number(item.id)}::bigint RETURNING hearts`;
  await recount(sql, item.xuid);
  const hearts = Number(c.hearts);
  const reached = MILESTONES.find((m) => hearts >= m);
  if (on && reached) {
    // the notification goes out once per milestone: only the request that moves the stored milestone up sends it
    const [first] = await sql`UPDATE biz_talent_items SET milestone = ${reached}::int WHERE id = ${Number(item.id)}::bigint AND milestone < ${reached}::int RETURNING id`;
    if (first) {
      const owner = await userIdOf(sql, item.xuid);
      if (owner) await tell(env, [owner], "Your work is getting love", `"${item.title}" just reached ${reached} hearts.`, `talent-heart-${item.id}-${reached}`, `/biz#/talent/${item.xuid}`);
    }
  }
  return json({ ok: true, hearted: on, hearts });
}

// POST /api/biz/talent/items/:id/view  (counts once per viewer per item per day; the viewer is stored as a hash)
export async function view(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const item = await openItem(sql, who, params.id);
  if (item.own) return json({ ok: true, counted: false });
  await rateLimit(env, "POLL_LIMITER", `talentview:${who.user.id}`);
  const day = new Date().toISOString().slice(0, 10);
  const viewer = await sha256(`${env.TALENT_SALT || ""}:${who.user.id}:${item.id}:${day}`);
  const [fresh] = await sql`INSERT INTO biz_talent_views (item_id, viewer, day) VALUES (${Number(item.id)}::bigint, ${viewer}, ${day}::date) ON CONFLICT DO NOTHING RETURNING item_id`;
  if (!fresh) return json({ ok: true, counted: false });
  const [c] = await sql`UPDATE biz_talent_items SET views = views + 1 WHERE id = ${Number(item.id)}::bigint RETURNING views`;
  return json({ ok: true, counted: true, views: Number(c.views) });
}

// ---------- follow and shortlist ----------
// POST /api/biz/talent/:xuid/follow  { on }
export async function follow(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talentfollow:${who.user.id}`);
  const on = (await readJson(request, 512)).on !== false;
  const t = await visibleTalent(sql, who, params.xuid);
  if (t.xuid === who.xuid) throw new HttpError(400, "You can't follow yourself.");
  if (on) {
    const [added] = await sql`INSERT INTO biz_talent_follows (follower_xuid, talent_xuid) VALUES (${who.xuid}, ${t.xuid}) ON CONFLICT DO NOTHING RETURNING follower_xuid`;
    if (added) {
      // the person is told the first time only, however often someone unfollows and follows again
      const [first] = await sql`INSERT INTO biz_talent_follow_seen (follower_xuid, talent_xuid) VALUES (${who.xuid}, ${t.xuid}) ON CONFLICT DO NOTHING RETURNING follower_xuid`;
      if (first) {
        const owner = await userIdOf(sql, t.xuid);
        if (owner) await tell(env, [owner], "New follower", `${who.name} started following your talent profile.`, `talent-follow-${t.xuid}`, `/biz#/talent/${who.xuid}`);
      }
    }
  } else {
    await sql`DELETE FROM biz_talent_follows WHERE follower_xuid = ${who.xuid} AND talent_xuid = ${t.xuid}`;
  }
  await recount(sql, t.xuid);
  const [r] = await sql`SELECT followers FROM biz_talent WHERE xuid = ${t.xuid}`;
  return json({ ok: true, following: on, followers: Number(r.followers) });
}

// POST /api/biz/talent/:xuid/save  { on }  (my private shortlist, up to 100)
export async function save(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talentsave:${who.user.id}`);
  const on = (await readJson(request, 512)).on !== false;
  const t = await visibleTalent(sql, who, params.xuid);
  if (t.xuid === who.xuid) throw new HttpError(400, "That's your own profile.");
  if (!on) { await sql`DELETE FROM biz_talent_shortlist WHERE owner_xuid = ${who.xuid} AND talent_xuid = ${t.xuid}`; return json({ ok: true, saved: false }); }
  const [have] = await sql`SELECT 1 AS x FROM biz_talent_shortlist WHERE owner_xuid = ${who.xuid} AND talent_xuid = ${t.xuid}`;
  if (have) return json({ ok: true, saved: true });
  const [row] = await sql`
    INSERT INTO biz_talent_shortlist (owner_xuid, talent_xuid)
    SELECT ${who.xuid}, ${t.xuid} WHERE (SELECT count(*) FROM biz_talent_shortlist WHERE owner_xuid = ${who.xuid}) < ${MAX_SHORTLIST}
    ON CONFLICT DO NOTHING RETURNING owner_xuid`;
  if (!row) throw new HttpError(409, `Your shortlist is full (${MAX_SHORTLIST}). Remove someone to add another.`);
  return json({ ok: true, saved: true });
}

// GET /api/biz/talent/me/shortlist  (people who were hidden or went private since are left out)
export async function shortlist(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const hasReviews = await hasTable(sql, "biz_gig_reviews");
  const rows = await sql.query(
    `SELECT x.* FROM (${CARD_SELECT(revJoin(hasReviews), "$1::text")}) x
      WHERE x.xuid IN (SELECT talent_xuid FROM biz_talent_shortlist WHERE owner_xuid = $1) ORDER BY x.name LIMIT ${MAX_SHORTLIST}`, [who.xuid]);
  return json({ ok: true, items: rows.map(shapeCard), max: MAX_SHORTLIST });
}

// POST /api/biz/talent/:xuid/invite  { message }  (a friendly "come and look at my project" nudge; one per person per day)
export async function invite(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `talentinvite:${who.user.id}`);
  const t = await visibleTalent(sql, who, params.xuid);
  if (t.xuid === who.xuid) throw new HttpError(400, "You can't invite yourself.");
  const message = await text(sql, (await readJson(request, 2048)).message, MAX_INVITE, "Message");
  const [day] = await sql`INSERT INTO biz_talent_invites (from_xuid, to_xuid) VALUES (${who.xuid}, ${t.xuid}) ON CONFLICT DO NOTHING RETURNING day`;
  if (!day) throw new HttpError(429, `You already invited ${t.name} today. Try again tomorrow.`);
  const owner = await userIdOf(sql, t.xuid);
  if (owner) await tell(env, [owner], "You were invited to a project", `${who.name} would like to talk to you${message ? `: ${message}` : "."}`, `talent-invite-${who.xuid}`, `/biz#/talent/${who.xuid}`);
  return json({ ok: true, message: `Invitation sent to ${t.name}.` });
}

// ---------- staff ----------
// POST /api/biz/talent/:xuid/hide  { hidden: true|false, reason }
export async function hide(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await staffOnly(request, env, sql);
  const b = await readJson(request, 2048);
  const hidden = b.hidden !== false;
  const reason = str(b.reason).slice(0, 200);
  if (hidden && !reason) throw new HttpError(400, "Write a short reason. The member will see it.");
  const [t] = await sql`UPDATE biz_talent SET hidden = ${hidden}, hidden_reason = ${hidden ? reason : ""} WHERE xuid = ${String(params.xuid)} RETURNING xuid`;
  if (!t) throw new HttpError(404, "No talent profile for that player.");
  await audit(sql, who.user.id, hidden ? "biz.talent.hide" : "biz.talent.unhide", { xuid: t.xuid, reason });
  const owner = await userIdOf(sql, t.xuid);
  if (owner) await tell(env, [owner], hidden ? "Your talent profile is hidden" : "Your talent profile is back", hidden ? `Staff hid it: ${reason}` : "Staff made your talent profile visible again.", `talent-hide-${t.xuid}`, "/biz#/talent");
  return json({ ok: true, hidden, message: hidden ? "Profile hidden." : "Profile visible again." });
}

// POST /api/biz/talent/items/:id/remove  { reason }  (staff take a portfolio item down, pictures included)
export async function removeItem(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await staffOnly(request, env, sql);
  const reason = str((await readJson(request, 2048)).reason).slice(0, 200);
  if (!reason) throw new HttpError(400, "Write a short reason. The member will see it.");
  const [i] = await sql`DELETE FROM biz_talent_items WHERE id = ${int(params.id)} RETURNING id, xuid, title, pics`;
  if (!i) throw new HttpError(404, "That work isn't there any more.");
  const ids = (i.pics || []).map(Number).filter((n) => n > 0);
  if (ids.length) await sql`DELETE FROM biz_images WHERE id = ANY(${ids}::bigint[])`;
  await recount(sql, i.xuid);
  await audit(sql, who.user.id, "biz.talent.remove_item", { xuid: i.xuid, item: Number(i.id), title: i.title, reason });
  const owner = await userIdOf(sql, i.xuid);
  if (owner) await tell(env, [owner], "A portfolio item was removed", `Staff removed "${i.title}": ${reason}`, `talent-remove-${i.id}`, "/biz#/talent");
  return json({ ok: true, message: "Removed." });
}

export const routes = [
  ["GET", "/api/biz/talent", browse],
  ["GET", "/api/biz/talent/me", mine],
  ["POST", "/api/biz/talent/me", saveMine],
  ["GET", "/api/biz/talent/me/shortlist", shortlist],
  ["POST", "/api/biz/talent/me/packages", savePackages],
  ["POST", "/api/biz/talent/me/items", addItem],
  ["POST", "/api/biz/talent/me/order", orderItems],
  ["POST", "/api/biz/talent/me/items/:id", editItem],
  ["POST", "/api/biz/talent/me/items/:id/delete", deleteItem],
  ["POST", "/api/biz/talent/items/:id/heart", heart],
  ["POST", "/api/biz/talent/items/:id/view", view],
  ["POST", "/api/biz/talent/items/:id/remove", removeItem],
  ["GET", "/api/biz/talent/:xuid", profile],
  ["POST", "/api/biz/talent/:xuid/follow", follow],
  ["POST", "/api/biz/talent/:xuid/save", save],
  ["POST", "/api/biz/talent/:xuid/invite", invite],
  ["POST", "/api/biz/talent/:xuid/hide", hide],
];

// Every 5 minutes (cheap, safe to run twice): once an hour, forget the view rows that are older than two days (they only de-duplicate a day).
export async function cron(env) {
  if (new Date().getUTCMinutes() >= 5) return;
  const sql = getDb(env);
  await sql`DELETE FROM biz_talent_views WHERE day < current_date - 2`;
}
