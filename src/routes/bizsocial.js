// Galaxy Business social tools:
//   1. Collections: lists of talent, companies and showcase posts that members curate and follow
//   2. Similar to this: ranks talent / companies / posts / projects by shared skills, category, tags and size
//   3. Quick switch: the search behind the Cmd/Ctrl+K palette
//   4. Saved replies and templates
//   5. Contracts for a gig: versioned, accepted by both sides with a typed name, never edited after that
//   6. Company team chat (its own tables, never mixed with the community messages)
//   7. Weekly company report card (with an optional public link)
//   8. Export everything (CSV / JSON of your own data only)
//   9. Goal streaks
// There is no money in here. Other builders' tables (talent, gigs, showcase, sales, tasks, expenses) may not exist yet, so every read of
// them is guarded (to_regclass / try-catch) and degrades to "nothing to show".
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit, clientIp } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive } from "./stocks.js";
import { permsOf, tell, weekStart } from "./bizteam.js";
import { spot } from "../../public/js/stock-math.js";

const DAY = 864e5;

// =====================================================================================================================
// small helpers
// =====================================================================================================================
const idOf = (v, label = "That") => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new HttpError(400, `${label} isn't valid.`);
  return n;
};
// one line of plain text (names, labels): control characters out, spaces collapsed
export const oneLine = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isoDay = (v) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);
const dayStr = (d) => d.toISOString().slice(0, 10);

async function hasTable(sql, name) {
  try { const [t] = await sql`SELECT to_regclass(${name}::text) IS NOT NULL AS ok`; return Boolean(t?.ok); } catch { return false; }
}
async function columnsOf(sql, name) {
  if (!(await hasTable(sql, name))) return null;
  const rows = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${name}::text AND table_schema = current_schema()`;
  return new Set(rows.map((r) => r.column_name));
}
async function auth(request, env) {
  const sql = getDb(env);
  return { sql, who: linked(await me(request, env, sql)) };
}
// Only our own picture addresses are ever sent to the browser (never an outside address).
export function imageUrl(x) {
  if (x == null) return null;
  if (typeof x === "number" && Number.isSafeInteger(x) && x > 0) return `/api/biz/images/${x}`;
  if (typeof x === "string") {
    if (/^\d{1,15}$/.test(x)) return `/api/biz/images/${x}`;
    const m = /^\/api\/biz\/images\/(\d{1,15})$/.exec(x);
    return m ? x : null;
  }
  if (typeof x === "object") return imageUrl(x.id ?? x.url ?? null);
  return null;
}
const firstImage = (arr) => (Array.isArray(arr) ? arr.map(imageUrl).find(Boolean) || null : null);
// Where each kind of thing lives in the app (one place to change if a page moves).
export const HREF = {
  talent: (id) => `#/in/${encodeURIComponent(id)}`,
  company: (id) => `#/c/${Number(id)}`,
  post: (id) => `#/post/${Number(id)}`,
  project: (id) => `#/projects/${Number(id)}`,
  gig: (id) => `#/gigs/${Number(id)}`,
};

// inserts that must stay under a cap: insert first, then look; if the cap was passed (a race), undo our own row
async function capOk(sql, countSql, undoSql) {
  const [{ n }] = await countSql();
  if (Number(n) > 0) return true;
  await undoSql();
  return false;
}

// =====================================================================================================================
// 1. COLLECTIONS
// =====================================================================================================================
const MAX_LISTS = 20;
const MAX_LIST_ITEMS = 100;
const LIST_KINDS = ["talent", "company", "post"];

// A card for each (kind, ref). Things that are gone or hidden come back as null.
export async function resolveItems(sql, items) {
  const out = new Map();
  const by = { talent: [], company: [], post: [] };
  for (const it of items) if (by[it.kind]) by[it.kind].push(String(it.ref));
  try {
    if (by.talent.length && (await hasTable(sql, "biz_talent"))) {
      const rows = await sql`SELECT t.xuid, t.headline, t.avatar_image, p.gamertag FROM biz_talent t JOIN players p ON p.xuid = t.xuid
                              WHERE t.xuid = ANY(${by.talent}::text[]) AND t.listed AND NOT t.hidden`;
      for (const r of rows) out.set(`talent:${r.xuid}`, { kind: "talent", ref: r.xuid, title: r.gamertag, sub: r.headline || "Freelancer", image: imageUrl(r.avatar_image ? Number(r.avatar_image) : null), href: HREF.talent(r.xuid) });
    }
  } catch (e) { console.error("collections: talent lookup failed", e); }
  try {
    const ids = by.company.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    if (ids.length) {
      const rows = await sql`SELECT id, name, ticker, tagline, emoji, cover, accent, industry FROM companies WHERE id = ANY(${ids}::bigint[]) AND status = 'active' AND visibility = 'public'`;
      for (const r of rows) out.set(`company:${r.id}`, { kind: "company", ref: String(r.id), title: r.name, sub: r.tagline || r.industry || r.ticker, image: imageUrl(r.cover), accent: /^#[0-9a-fA-F]{3,8}$/.test(r.accent || "") ? r.accent : "", emoji: r.emoji || "", href: HREF.company(r.id) });
    }
  } catch (e) { console.error("collections: company lookup failed", e); }
  try {
    const ids = by.post.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    if (ids.length && (await hasTable(sql, "biz_posts"))) {
      const rows = await sql`SELECT id, title, name, images FROM biz_posts WHERE id = ANY(${ids}::bigint[]) AND status = 'live'`;
      for (const r of rows) out.set(`post:${r.id}`, { kind: "post", ref: String(r.id), title: r.title, sub: `by ${r.name}`, image: firstImage(r.images), href: HREF.post(r.id) });
    }
  } catch (e) { console.error("collections: post lookup failed", e); }
  return out;
}

// can this thing be put into a list right now? (returns its card)
async function checkTarget(sql, kind, ref) {
  if (!LIST_KINDS.includes(kind)) throw new HttpError(400, "You can collect talent, companies and showcase posts.");
  let r = oneLine(ref, 64);
  if (kind !== "talent") r = String(idOf(r, "That item"));
  else if (!/^[A-Za-z0-9_-]{1,40}$/.test(r)) throw new HttpError(400, "That person isn't valid.");
  const card = (await resolveItems(sql, [{ kind, ref: r }])).get(`${kind}:${r}`);
  if (!card) throw new HttpError(404, "That isn't available to collect right now.");
  return { ref: r, card };
}

const listShape = (r, extra = {}) => ({
  id: Number(r.id), name: r.name, description: r.description, isPublic: Boolean(r.is_public), owner: r.owner_name, ownerXuid: r.owner_xuid,
  itemCount: Number(r.item_count), followers: Number(r.followers), cover: imageUrl(r.cover_image ? Number(r.cover_image) : null), updatedAt: r.updated_at, ...extra,
});
// first three pictures of each list (for the generated cover)
async function withPreviews(sql, lists) {
  if (!lists.length) return lists;
  const rows = await sql`SELECT list_id, kind, ref FROM (SELECT list_id, kind, ref, row_number() OVER (PARTITION BY list_id ORDER BY id DESC) AS rn FROM biz_list_items WHERE list_id = ANY(${lists.map((l) => l.id)}::bigint[])) x WHERE rn <= 3`;
  const cards = await resolveItems(sql, rows);
  for (const l of lists) l.previews = rows.filter((r) => Number(r.list_id) === l.id).map((r) => cards.get(`${r.kind}:${r.ref}`)).filter(Boolean).map((c) => ({ title: c.title, image: c.image, kind: c.kind }));
  return lists;
}

// GET /api/biz/lists  -> my lists, the lists I follow, popular public lists
async function listsHome(request, env) {
  const { sql, who } = await auth(request, env);
  const [mine, following, discover] = await Promise.all([
    sql`SELECT * FROM biz_lists WHERE owner_xuid = ${who.xuid}::text ORDER BY updated_at DESC, id DESC LIMIT ${MAX_LISTS}::int`,
    sql`SELECT l.* FROM biz_list_follows f JOIN biz_lists l ON l.id = f.list_id WHERE f.follower_xuid = ${who.xuid}::text AND l.is_public ORDER BY f.created_at DESC LIMIT 40`,
    sql`SELECT * FROM biz_lists WHERE is_public AND item_count > 0 AND owner_xuid <> ${who.xuid}::text ORDER BY followers DESC, id DESC LIMIT 24`,
  ]);
  const [m, f, d] = await Promise.all([withPreviews(sql, mine.map((r) => listShape(r))), withPreviews(sql, following.map((r) => listShape(r, { following: true }))), withPreviews(sql, discover.map((r) => listShape(r)))]);
  const followed = new Set(f.map((l) => l.id));
  for (const l of d) l.following = followed.has(l.id);
  return json({ ok: true, mine: m, following: f, discover: d, limits: { lists: MAX_LISTS, items: MAX_LIST_ITEMS } });
}

// GET /api/biz/lists/feed  -> new items in public lists I follow (last 30 days) and how many I haven't seen
async function listsFeed(request, env) {
  const { sql, who } = await auth(request, env);
  const rows = await sql`SELECT i.id, i.kind, i.ref, i.added_at, l.id AS list_id, l.name AS list_name, l.owner_name, (i.added_at > f.seen_at) AS fresh
                           FROM biz_list_follows f JOIN biz_lists l ON l.id = f.list_id AND l.is_public JOIN biz_list_items i ON i.list_id = l.id
                          WHERE f.follower_xuid = ${who.xuid}::text AND i.added_at > f.created_at AND i.added_at > now() - interval '30 days' AND l.owner_xuid <> ${who.xuid}::text
                          ORDER BY i.added_at DESC, i.id DESC LIMIT 40`;
  const cards = await resolveItems(sql, rows);
  const items = rows.map((r) => ({ ...(cards.get(`${r.kind}:${r.ref}`) || null), listId: Number(r.list_id), listName: r.list_name, listOwner: r.owner_name, addedAt: r.added_at, fresh: Boolean(r.fresh) })).filter((x) => x.kind);
  return json({ ok: true, unread: items.filter((i) => i.fresh).length, items });
}
async function listsFeedSeen(request, env) {
  const { sql, who } = await auth(request, env);
  await sql`UPDATE biz_list_follows SET seen_at = now() WHERE follower_xuid = ${who.xuid}::text`;
  return json({ ok: true });
}

async function ownList(sql, who, id) {
  const [l] = await sql`SELECT * FROM biz_lists WHERE id = ${id}::bigint`;
  if (!l || l.owner_xuid !== who.xuid) throw new HttpError(404, "That collection doesn't exist.");
  return l;
}
async function coverCheck(sql, who, v) {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  const id = idOf(v, "That picture");
  const [img] = await sql`SELECT 1 AS ok FROM biz_images WHERE id = ${id}::bigint AND user_id = ${who.user.id}::bigint`;
  if (!img) throw new HttpError(400, "Use a picture you uploaded.");
  return id;
}
async function listFields(sql, body) {
  const name = await clean(sql, oneLine(body.name, 60), 60, "Name");
  const description = String(body.description || "").trim() ? await clean(sql, oneLine(body.description, 240), 240, "Description") : "";
  return { name, description };
}

// POST /api/biz/lists { name, description, isPublic, coverImage }
async function listCreate(request, env) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzlist:${who.user.id}`);
  const b = await readJson(request);
  const f = await listFields(sql, b);
  const cover = await coverCheck(sql, who, b.coverImage);
  const [row] = await sql`INSERT INTO biz_lists (owner_xuid, owner_name, name, description, is_public, cover_image) VALUES (${who.xuid}::text, ${who.name}::text, ${f.name}::text, ${f.description}::text, ${Boolean(b.isPublic)}::boolean, ${cover}::bigint) RETURNING *`;
  const ok = await capOk(sql, () => sql`SELECT count(*)::int AS n FROM (SELECT id FROM biz_lists WHERE owner_xuid = ${who.xuid}::text ORDER BY id LIMIT ${MAX_LISTS}::int) x WHERE id = ${row.id}::bigint`, () => sql`DELETE FROM biz_lists WHERE id = ${row.id}::bigint`);
  if (!ok) throw new HttpError(409, `You can have up to ${MAX_LISTS} collections. Delete one to make room.`);
  return json({ ok: true, list: listShape(row), message: "Collection created." });
}
// POST /api/biz/lists/:id { name?, description?, isPublic?, coverImage? }
async function listUpdate(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzlist:${who.user.id}`);
  const l = await ownList(sql, who, idOf(params.id));
  const b = await readJson(request);
  const f = await listFields(sql, { name: b.name ?? l.name, description: b.description ?? l.description });
  const cover = b.coverImage === undefined ? (l.cover_image ? Number(l.cover_image) : null) : await coverCheck(sql, who, b.coverImage);
  const pub = b.isPublic === undefined ? l.is_public : Boolean(b.isPublic);
  const [row] = await sql`UPDATE biz_lists SET name = ${f.name}::text, description = ${f.description}::text, is_public = ${pub}::boolean, cover_image = ${cover}::bigint, updated_at = now() WHERE id = ${Number(l.id)}::bigint RETURNING *`;
  return json({ ok: true, list: listShape(row), message: "Saved." });
}
async function listDelete(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const l = await ownList(sql, who, idOf(params.id));
  await sql`DELETE FROM biz_lists WHERE id = ${Number(l.id)}::bigint`;
  return json({ ok: true, message: "Collection deleted." });
}
// GET /api/biz/lists/:id  (owner, or anyone for a public list)
async function listView(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const [l] = await sql`SELECT * FROM biz_lists WHERE id = ${idOf(params.id)}::bigint`;
  if (!l || (!l.is_public && l.owner_xuid !== who.xuid)) throw new HttpError(404, "That collection doesn't exist.");
  const mine = l.owner_xuid === who.xuid;
  const rows = await sql`SELECT id, kind, ref, note, added_at FROM biz_list_items WHERE list_id = ${Number(l.id)}::bigint ORDER BY id DESC LIMIT ${MAX_LIST_ITEMS}::int`;
  const cards = await resolveItems(sql, rows);
  const items = rows.map((r) => {
    const c = cards.get(`${r.kind}:${r.ref}`);
    if (!c && !mine) return null;   // gone or hidden: only the owner sees a placeholder (so they can remove it)
    return c ? { ...c, note: r.note, addedAt: r.added_at } : { kind: r.kind, ref: r.ref, title: "No longer available", sub: "You can remove it", image: null, href: "", unavailable: true, note: r.note, addedAt: r.added_at };
  }).filter(Boolean);
  const [f] = mine ? [null] : await sql`SELECT 1 AS ok FROM biz_list_follows WHERE list_id = ${Number(l.id)}::bigint AND follower_xuid = ${who.xuid}::text`;
  return json({ ok: true, list: listShape(l, { mine, following: Boolean(f) }), items });
}
// POST /api/biz/lists/:id/items { kind, ref, note }
async function listAdd(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzlistadd:${who.user.id}`);
  const l = await ownList(sql, who, idOf(params.id));
  const b = await readJson(request);
  const t = await checkTarget(sql, String(b.kind), b.ref);
  const note = String(b.note || "").trim() ? await clean(sql, oneLine(b.note, 140), 140, "Note") : "";
  // take a slot first (one statement, so two adds at once can't pass the cap), then insert; a duplicate gives the slot back
  const [slot] = await sql`UPDATE biz_lists SET item_count = item_count + 1, updated_at = now() WHERE id = ${Number(l.id)}::bigint AND item_count < ${MAX_LIST_ITEMS}::int RETURNING item_count`;
  if (!slot) throw new HttpError(409, `A collection holds up to ${MAX_LIST_ITEMS} items.`);
  const ins = await sql`INSERT INTO biz_list_items (list_id, kind, ref, note) VALUES (${Number(l.id)}::bigint, ${String(b.kind)}::text, ${t.ref}::text, ${note}::text) ON CONFLICT (list_id, kind, ref) DO NOTHING RETURNING id`;
  if (!ins.length) {
    await sql`UPDATE biz_lists SET item_count = item_count - 1 WHERE id = ${Number(l.id)}::bigint`;
    return json({ ok: true, already: true, message: "It's already in this collection." });
  }
  return json({ ok: true, message: `Added to ${l.name}.`, itemCount: Number(slot.item_count) });
}
async function listRemove(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const l = await ownList(sql, who, idOf(params.id));
  const b = await readJson(request);
  const gone = await sql`DELETE FROM biz_list_items WHERE list_id = ${Number(l.id)}::bigint AND kind = ${String(b.kind)}::text AND ref = ${String(b.ref)}::text RETURNING id`;
  if (gone.length) await sql`UPDATE biz_lists SET item_count = GREATEST(0, item_count - 1), updated_at = now() WHERE id = ${Number(l.id)}::bigint`;
  return json({ ok: true, message: "Removed." });
}
// POST /api/biz/lists/:id/follow { on }
async function listFollow(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzlistfollow:${who.user.id}`);
  const id = idOf(params.id);
  const b = await readJson(request);
  const [l] = await sql`SELECT id, owner_xuid, is_public FROM biz_lists WHERE id = ${id}::bigint`;
  if (!l || !l.is_public) throw new HttpError(404, "That collection doesn't exist.");
  if (l.owner_xuid === who.xuid) throw new HttpError(400, "It's your own collection.");
  if (b.on === false) {
    const gone = await sql`DELETE FROM biz_list_follows WHERE list_id = ${id}::bigint AND follower_xuid = ${who.xuid}::text RETURNING list_id`;
    if (gone.length) await sql`UPDATE biz_lists SET followers = GREATEST(0, followers - 1) WHERE id = ${id}::bigint`;
    return json({ ok: true, following: false, message: "Unfollowed." });
  }
  const ins = await sql`INSERT INTO biz_list_follows (list_id, follower_xuid) VALUES (${id}::bigint, ${who.xuid}::text) ON CONFLICT DO NOTHING RETURNING list_id`;
  if (ins.length) await sql`UPDATE biz_lists SET followers = followers + 1 WHERE id = ${id}::bigint`;
  return json({ ok: true, following: true, message: "Following. New items will show up in your feed." });
}
// GET /api/biz/lists/containing?kind=&ref=  -> which of MY lists already hold this (for the "save to collection" dialog)
async function listsContaining(request, env, ctx, url) {
  const { sql, who } = await auth(request, env);
  const kind = String(url.searchParams.get("kind") || ""), ref = String(url.searchParams.get("ref") || "");
  const rows = await sql`SELECT l.id, l.name, l.item_count, EXISTS (SELECT 1 FROM biz_list_items i WHERE i.list_id = l.id AND i.kind = ${kind}::text AND i.ref = ${ref}::text) AS has
                           FROM biz_lists l WHERE l.owner_xuid = ${who.xuid}::text ORDER BY l.updated_at DESC LIMIT ${MAX_LISTS}::int`;
  return json({ ok: true, lists: rows.map((r) => ({ id: Number(r.id), name: r.name, itemCount: Number(r.item_count), has: Boolean(r.has) })) });
}

// =====================================================================================================================
// 2. SIMILAR TO THIS (pure ranking + loaders)
// =====================================================================================================================
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const termSet = (list) => new Set((Array.isArray(list) ? list : []).map(norm).filter((t) => t.length >= 2));
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both);
}
// closeness of two sizes on a log scale: same size = 1, ten times apart = 0
export function sizeCloseness(a, b) {
  if (!(a > 0) || !(b > 0)) return null;
  return Math.max(0, 1 - Math.abs(Math.log10(a / b)));
}
// features: { terms: [skills/tags], cats: [categories], size: number|null }
// Returns { score 0..1, shared: [terms], sameCategory } ; score 0 when nothing at all overlaps.
export function similarity(a, b) {
  const ta = termSet(a.terms), tb = termSet(b.terms), ca = termSet(a.cats), cb = termSet(b.cats);
  const shared = [...ta].filter((t) => tb.has(t));
  const sharedCats = [...ca].filter((t) => cb.has(t));
  if (!shared.length && !sharedCats.length) return { score: 0, shared: [], sameCategory: false };
  const parts = [];
  if (ta.size && tb.size) parts.push([0.55, jaccard(ta, tb)]);
  if (ca.size && cb.size) parts.push([0.3, sharedCats.length ? Math.max(0.6, jaccard(ca, cb)) : 0]);
  const sz = sizeCloseness(a.size, b.size);
  if (sz !== null) parts.push([0.15, sz]);
  const w = parts.reduce((s, p) => s + p[0], 0);
  const score = w ? parts.reduce((s, p) => s + p[0] * p[1], 0) / w : 0;
  return { score: Math.round(score * 1000) / 1000, shared, sameCategory: sharedCats.length > 0 };
}
// candidates: [{ id, features, ...card }]. Best first, never the thing itself, ties go to the newer one (higher id).
export function rankSimilar(target, candidates, { limit = 12, minScore = 0.02 } = {}) {
  const out = [];
  for (const c of candidates) {
    if (String(c.id) === String(target.id)) continue;
    const s = similarity(target.features, c.features);
    if (s.score < minScore) continue;
    out.push({ ...c, score: s.score, why: [...s.shared.slice(0, 3), ...(s.sameCategory ? ["Same category"] : [])] });
  }
  out.sort((a, b) => b.score - a.score || (Number(b.id) || 0) - (Number(a.id) || 0));
  return out.slice(0, limit);
}
const jsonList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const words = (s) => norm(s).split(" ").filter((w) => w.length >= 4);

async function loadSimilarSet(sql, kind, id) {
  if (kind === "talent") {
    if (!(await hasTable(sql, "biz_talent"))) return { missing: true };
    const rows = await sql`SELECT t.xuid, t.headline, t.skills, t.categories, t.avatar_image, p.gamertag FROM biz_talent t JOIN players p ON p.xuid = t.xuid WHERE t.listed AND NOT t.hidden ORDER BY t.updated_at DESC LIMIT 300`;
    const all = rows.map((r) => ({ id: r.xuid, features: { terms: r.skills || [], cats: r.categories || [], size: null }, kind: "talent", ref: r.xuid, title: r.gamertag, sub: r.headline || "Freelancer", image: imageUrl(r.avatar_image ? Number(r.avatar_image) : null), href: HREF.talent(r.xuid) }));
    let target = all.find((x) => String(x.id) === String(id));
    if (!target) {   // an unlisted person can still be the thing we compare against (only if the profile exists)
      const [r] = await sql`SELECT t.xuid, t.skills, t.categories, t.hidden FROM biz_talent t WHERE t.xuid = ${String(id)}::text`;
      if (r && !r.hidden) target = { id: r.xuid, features: { terms: r.skills || [], cats: r.categories || [], size: null } };
    }
    return { target, all };
  }
  if (kind === "company") {
    const rows = await sql`SELECT c.id, c.name, c.ticker, c.tagline, c.industry, c.kind, c.cover, c.emoji, c.accent,
                                  (SELECT count(*)::int FROM company_employees e WHERE e.company_id = c.id) + 1 AS people
                             FROM companies c WHERE c.status = 'active' AND c.visibility = 'public' ORDER BY c.id DESC LIMIT 300`;
    const prods = rows.length ? await sql`SELECT company_id, name FROM company_products WHERE company_id = ANY(${rows.map((r) => Number(r.id))}::bigint[]) LIMIT 3000` : [];
    const bag = new Map();
    for (const p of prods) bag.set(Number(p.company_id), [...(bag.get(Number(p.company_id)) || []), ...words(p.name)]);
    const all = rows.map((r) => ({ id: Number(r.id), features: { terms: [...new Set([...(bag.get(Number(r.id)) || []), r.kind || ""])], cats: [r.industry || ""], size: Number(r.people) }, kind: "company", ref: String(r.id), title: r.name, sub: r.tagline || r.industry || r.ticker, image: imageUrl(r.cover), accent: /^#[0-9a-fA-F]{3,8}$/.test(r.accent || "") ? r.accent : "", emoji: r.emoji || "", href: HREF.company(r.id) }));
    let target = all.find((x) => String(x.id) === String(id));
    if (!target) {   // a private company is only a target for its own team (nothing about it leaks: results are public ones)
      const [r] = await sql`SELECT c.id, c.industry, c.kind, c.visibility, c.status FROM companies c WHERE c.id = ${Number(id) || 0}::bigint`;
      if (r && r.visibility === 'public' && r.status === 'active') target = { id: Number(r.id), features: { terms: [r.kind || ""], cats: [r.industry || ""], size: 1 } };
    }
    return { target, all };
  }
  if (kind === "post") {
    if (!(await hasTable(sql, "biz_posts"))) return { missing: true };
    const rows = await sql`SELECT p.id, p.title, p.name, p.images, p.tags, p.kind, p.company_id, c.industry FROM biz_posts p LEFT JOIN companies c ON c.id = p.company_id AND c.visibility = 'public'
                            WHERE p.status = 'live' ORDER BY p.id DESC LIMIT 300`;
    const all = rows.map((r) => ({ id: Number(r.id), features: { terms: jsonList(r.tags), cats: [r.industry || r.kind || ""], size: null }, kind: "post", ref: String(r.id), title: r.title, sub: `by ${r.name}`, image: firstImage(r.images), href: HREF.post(r.id) }));
    return { target: all.find((x) => String(x.id) === String(id)), all };
  }
  if (kind === "project") {
    if (!(await hasTable(sql, "biz_projects"))) return { missing: true };
    const rows = await sql`SELECT id, title, category, skills, images, budget_max_cents, client_name FROM biz_projects WHERE visibility = 'public' AND status = 'open' ORDER BY id DESC LIMIT 300`;
    const all = rows.map((r) => ({ id: Number(r.id), features: { terms: jsonList(r.skills), cats: [r.category || ""], size: Number(r.budget_max_cents) || null }, kind: "project", ref: String(r.id), title: r.title, sub: `${r.category} · by ${r.client_name}`, image: firstImage(r.images), href: HREF.project(r.id) }));
    let target = all.find((x) => String(x.id) === String(id));
    if (!target) {
      const [r] = await sql`SELECT id, category, skills, budget_max_cents, visibility FROM biz_projects WHERE id = ${Number(id) || 0}::bigint`;
      if (r && r.visibility === 'public') target = { id: Number(r.id), features: { terms: jsonList(r.skills), cats: [r.category || ""], size: Number(r.budget_max_cents) || null } };
    }
    return { target, all };
  }
  throw new HttpError(400, "Pick talent, company, post or project.");
}

// GET /api/biz/similar?kind=talent|company|post|project&id=
async function similarRoute(request, env, ctx, url) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzsim:${who.user.id}`);
  const kind = String(url.searchParams.get("kind") || ""), id = oneLine(url.searchParams.get("id"), 64);
  if (!id) throw new HttpError(400, "Pick something to compare with.");
  let set;
  try { set = await loadSimilarSet(sql, kind, id); }
  catch (e) { if (e instanceof HttpError) throw e; console.error("similar failed", e); return json({ ok: true, kind, items: [], reason: "unavailable" }); }
  if (set.missing) return json({ ok: true, kind, items: [], reason: "unavailable" });
  if (!set.target) return json({ ok: true, kind, items: [], reason: "not_found" });
  const hasData = set.target.features.terms.length || set.target.features.cats.some(Boolean);
  if (!hasData) return json({ ok: true, kind, items: [], reason: "no_details" });
  const items = rankSimilar(set.target, set.all).map(({ features, ...card }) => card);
  return json({ ok: true, kind, items, reason: items.length ? "" : "no_matches" });
}

// =====================================================================================================================
// 3. QUICK SWITCH
// =====================================================================================================================
// What the member typed, made safe to look for: no control characters, one line, at most 60 characters.
export const cleanQuery = (q) => oneLine(q, 60);
const hit = (ql) => (text) => ql === "" || String(text ?? "").toLowerCase().includes(ql);
const SECTION_LIMIT = 6;

// GET /api/biz/quick?q=  (the text is matched literally with strpos, so %, _ and quotes mean nothing special)
async function quickRoute(request, env, ctx, url) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzquick:${who.user.id}`);
  const q = cleanQuery(url.searchParams.get("q"));
  const ql = q.toLowerCase();
  const out = { ok: true, q, companies: [], talent: [], projects: [], mine: [] };
  const matchAny = ql.length >= 2;
  const tasks = [];
  if (matchAny) {
    tasks.push(sql`SELECT id, name, ticker, tagline, emoji, cover FROM companies WHERE status = 'active' AND visibility = 'public'
                     AND (strpos(lower(name), ${ql}::text) > 0 OR strpos(lower(ticker), ${ql}::text) > 0) ORDER BY (strpos(lower(name), ${ql}::text) = 1) DESC, id DESC LIMIT ${SECTION_LIMIT}::int`
      .then((rows) => { out.companies = rows.map((r) => ({ kind: "company", title: r.name, sub: r.tagline || r.ticker, image: imageUrl(r.cover), emoji: r.emoji || "", href: HREF.company(r.id) })); }).catch(() => {}));
    tasks.push((async () => {
      if (!(await hasTable(sql, "biz_talent"))) return;
      const rows = await sql`SELECT t.xuid, t.headline, t.avatar_image, p.gamertag FROM biz_talent t JOIN players p ON p.xuid = t.xuid
                              WHERE t.listed AND NOT t.hidden AND (strpos(lower(p.gamertag), ${ql}::text) > 0 OR strpos(lower(t.headline), ${ql}::text) > 0 OR strpos(lower(array_to_string(t.skills, ' ')), ${ql}::text) > 0)
                              ORDER BY (strpos(lower(p.gamertag), ${ql}::text) = 1) DESC, t.updated_at DESC LIMIT ${SECTION_LIMIT}::int`;
      out.talent = rows.map((r) => ({ kind: "talent", title: r.gamertag, sub: r.headline || "Freelancer", image: imageUrl(r.avatar_image ? Number(r.avatar_image) : null), href: HREF.talent(r.xuid) }));
    })().catch(() => {}));
    tasks.push((async () => {
      if (!(await hasTable(sql, "biz_projects"))) return;
      const rows = await sql`SELECT id, title, category FROM biz_projects WHERE visibility = 'public' AND status = 'open' AND (strpos(lower(title), ${ql}::text) > 0 OR strpos(lower(category), ${ql}::text) > 0) ORDER BY id DESC LIMIT ${SECTION_LIMIT}::int`;
      out.projects = rows.map((r) => ({ kind: "project", title: r.title, sub: r.category, href: HREF.project(r.id) }));
    })().catch(() => {}));
  }
  // the member's own things (with no text: their most recent ones)
  tasks.push((async () => {
    const mine = [];
    const cos = await sql`SELECT c.id, c.name, c.ticker, c.emoji FROM companies c WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.owner_xuid = ${who.xuid}::text OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${who.xuid}::text)) ORDER BY c.id DESC LIMIT 12`;
    for (const c of cos) mine.push({ kind: "company", title: c.name, sub: `Your company · ${c.ticker}`, emoji: c.emoji || "", href: HREF.company(c.id) });
    if (await hasTable(sql, "biz_gigs")) {
      const g = await sql`SELECT id, title, status FROM biz_gigs WHERE client_xuid = ${who.xuid}::text OR freelancer_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 8`;
      for (const r of g) mine.push({ kind: "gig", title: r.title, sub: `Your gig · ${r.status}`, href: HREF.gig(r.id) });
    }
    if (await hasTable(sql, "biz_projects")) {
      const p = await sql`SELECT id, title, status FROM biz_projects WHERE client_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT 6`;
      for (const r of p) mine.push({ kind: "project", title: r.title, sub: `Your project · ${r.status}`, href: HREF.project(r.id) });
    }
    const l = await sql`SELECT id, name, item_count FROM biz_lists WHERE owner_xuid = ${who.xuid}::text ORDER BY updated_at DESC LIMIT 6`;
    for (const r of l) mine.push({ kind: "list", title: r.name, sub: `Your collection · ${r.item_count} items`, href: `#/collections/${Number(r.id)}` });
    out.mine = mine.filter((m) => hit(ql)(m.title)).slice(0, ql ? 8 : 10);
  })().catch(() => {}));
  await Promise.all(tasks);
  return json(out);
}

// =====================================================================================================================
// 4. SAVED REPLIES & TEMPLATES
// =====================================================================================================================
const MAX_TEMPLATES = 50;
const MAX_TEMPLATE_CHARS = 1000;
export const TEMPLATE_KINDS = ["proposal", "message", "quote", "invoice"];
export const TEMPLATE_VARS = ["name", "company", "budget", "me", "date", "title", "price", "deadline"];
// {name} -> the value; a name without a value (or one we don't know) is left as written so the person can fill it in
export function renderTemplate(body, vars = {}) {
  return String(body ?? "").replace(/\{([a-z]{2,12})\}/g, (m, k) => (TEMPLATE_VARS.includes(k) && vars[k] !== undefined && vars[k] !== null && String(vars[k]) !== "" ? String(vars[k]) : m));
}
const tplShape = (r) => ({ id: Number(r.id), kind: r.kind, name: r.name, body: r.body, updatedAt: r.updated_at });

// GET /api/biz/templates?kind=
async function tplList(request, env, ctx, url) {
  const { sql, who } = await auth(request, env);
  const kind = String(url.searchParams.get("kind") || "");
  const rows = TEMPLATE_KINDS.includes(kind)
    ? await sql`SELECT * FROM biz_templates WHERE owner_xuid = ${who.xuid}::text AND kind = ${kind}::text ORDER BY name LIMIT ${MAX_TEMPLATES}::int`
    : await sql`SELECT * FROM biz_templates WHERE owner_xuid = ${who.xuid}::text ORDER BY kind, name LIMIT ${MAX_TEMPLATES}::int`;
  return json({ ok: true, templates: rows.map(tplShape), vars: TEMPLATE_VARS, limits: { count: MAX_TEMPLATES, chars: MAX_TEMPLATE_CHARS } });
}
// POST /api/biz/templates { id?, kind, name, body }
async function tplSave(request, env) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bztpl:${who.user.id}`);
  const b = await readJson(request, 6000);
  const kind = String(b.kind || "");
  if (!TEMPLATE_KINDS.includes(kind)) throw new HttpError(400, "Pick what it's for: proposal, message, quote or invoice.");
  const name = await clean(sql, oneLine(b.name, 40), 40, "Name");
  const body = await clean(sql, String(b.body ?? ""), MAX_TEMPLATE_CHARS, "Text");
  if (b.id) {
    const rows = await sql`UPDATE biz_templates SET kind = ${kind}::text, name = ${name}::text, body = ${body}::text, updated_at = now() WHERE id = ${idOf(b.id)}::bigint AND owner_xuid = ${who.xuid}::text RETURNING *`;
    if (!rows.length) throw new HttpError(404, "That saved reply doesn't exist.");
    return json({ ok: true, template: tplShape(rows[0]), message: "Saved." });
  }
  const [row] = await sql`INSERT INTO biz_templates (owner_xuid, kind, name, body) VALUES (${who.xuid}::text, ${kind}::text, ${name}::text, ${body}::text) RETURNING *`;
  const ok = await capOk(sql, () => sql`SELECT count(*)::int AS n FROM (SELECT id FROM biz_templates WHERE owner_xuid = ${who.xuid}::text ORDER BY id LIMIT ${MAX_TEMPLATES}::int) x WHERE id = ${row.id}::bigint`, () => sql`DELETE FROM biz_templates WHERE id = ${row.id}::bigint`);
  if (!ok) throw new HttpError(409, `You can keep up to ${MAX_TEMPLATES} saved replies. Delete one to make room.`);
  return json({ ok: true, template: tplShape(row), message: "Saved." });
}
async function tplDelete(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await sql`DELETE FROM biz_templates WHERE id = ${idOf(params.id)}::bigint AND owner_xuid = ${who.xuid}::text`;
  return json({ ok: true, message: "Deleted." });
}

// =====================================================================================================================
// 5. CONTRACTS
// =====================================================================================================================
const MAX_CONTRACT_VERSIONS = 20;
const MAX_CONTRACT_PRICE = 50_000_000;   // $500,000
const MAX_TERMS = 1500;
const GIG_OPEN = ["open", "active"];
const sameName = (typed, name) => oneLine(typed, 40).toLowerCase() === oneLine(name, 40).toLowerCase() && oneLine(typed, 40) !== "";

async function gigOf(sql, gigId) {
  if (!(await hasTable(sql, "biz_gigs"))) throw new HttpError(503, "Contracts aren't available yet.");
  const [g] = await sql`SELECT id, client_xuid, client_name, freelancer_xuid, freelancer_name, title, status, budget_cents FROM biz_gigs WHERE id = ${gigId}::bigint`;
  if (!g) throw new HttpError(404, "That gig doesn't exist.");
  return g;
}
const sideOf = (c, xuid) => (c.client_xuid === xuid ? "client" : c.freelancer_xuid === xuid ? "freelancer" : null);
const versionShape = (v) => ({ version: Number(v.version), scope: v.scope, deliverables: v.deliverables, priceCents: Number(v.price_cents), deadline: v.deadline ? isoDay(v.deadline) : null, revisions: Number(v.revisions), terms: v.terms, by: v.created_by_name, at: v.created_at });
async function contractFull(sql, c, xuid) {
  const [versions, accepts] = await Promise.all([
    sql`SELECT id, contract_id, version, scope, deliverables, price_cents, deadline::text AS deadline, revisions, terms, created_by, created_by_name, created_at FROM biz_contract_versions WHERE contract_id = ${Number(c.id)}::bigint ORDER BY version DESC`,
    sql`SELECT version, xuid, name, typed_name, created_at FROM biz_contract_accepts WHERE contract_id = ${Number(c.id)}::bigint ORDER BY id`,
  ]);
  const cur = Number(c.current_version);
  const forCur = accepts.filter((a) => Number(a.version) === cur);
  return {
    id: Number(c.id), gigId: Number(c.gig_id), client: { xuid: c.client_xuid, name: c.client_name }, freelancer: { xuid: c.freelancer_xuid, name: c.freelancer_name },
    currentVersion: cur, status: c.status, signedAt: c.signed_at, side: sideOf(c, xuid),
    current: versions.length ? versionShape(versions.find((v) => Number(v.version) === cur) || versions[0]) : null,
    iAccepted: forCur.some((a) => a.xuid === xuid), otherAccepted: forCur.some((a) => a.xuid !== xuid),
    versions: versions.map(versionShape), accepts: accepts.map((a) => ({ version: Number(a.version), name: a.name, typedName: a.typed_name, at: a.created_at })),
  };
}
async function contractFields(sql, b) {
  const scope = await clean(sql, String(b.scope ?? ""), 800, "Scope of work");
  const deliverables = await clean(sql, String(b.deliverables ?? ""), 800, "Deliverables");
  const terms = String(b.terms ?? "").trim() ? await clean(sql, String(b.terms), MAX_TERMS, "Extra terms") : "";
  const price = Number(b.priceCents);
  if (!Number.isSafeInteger(price) || price < 100 || price > MAX_CONTRACT_PRICE) throw new HttpError(400, `Price: enter an amount between $1 and ${(MAX_CONTRACT_PRICE / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.`);
  const revisions = b.revisions === undefined || b.revisions === "" ? 1 : Number(b.revisions);
  if (!Number.isInteger(revisions) || revisions < 0 || revisions > 20) throw new HttpError(400, "Revisions: pick a number from 0 to 20.");
  let deadline = null;
  if (b.deadline) {
    const s = String(b.deadline);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || dayStr(d) !== s) throw new HttpError(400, "Deadline: pick a date.");
    if (s < dayStr(new Date())) throw new HttpError(400, "Deadline: pick a day that hasn't passed.");
    if (d.getTime() - Date.now() > 3 * 365 * DAY) throw new HttpError(400, "Deadline: please pick a date within three years.");
    deadline = s;
  }
  return { scope, deliverables, terms, price, revisions, deadline };
}
async function recordAccept(env, sql, c, who, version, typedName) {
  if (!sameName(typedName, who.name)) throw new HttpError(400, `Type your name exactly as it appears (${who.name}) to sign.`);
  // only the current version can be signed, and each person signs once
  const ins = await sql`INSERT INTO biz_contract_accepts (contract_id, version, xuid, name, typed_name)
                         SELECT ${Number(c.id)}::bigint, ${version}::int, ${who.xuid}::text, ${who.name}::text, ${oneLine(typedName, 40)}::text
                          WHERE EXISTS (SELECT 1 FROM biz_contracts WHERE id = ${Number(c.id)}::bigint AND current_version = ${version}::int)
                         ON CONFLICT (contract_id, version, xuid) DO NOTHING RETURNING id`;
  if (!ins.length) {
    const [now] = await sql`SELECT current_version FROM biz_contracts WHERE id = ${Number(c.id)}::bigint`;
    if (Number(now.current_version) !== version) throw new HttpError(409, "There's a newer version of this contract. Read it, then sign that one.");
    return { signed: false, already: true };
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_contract_accepts WHERE contract_id = ${Number(c.id)}::bigint AND version = ${version}::int`;
  const otherXuid = who.xuid === c.client_xuid ? c.freelancer_xuid : c.client_xuid;
  if (Number(n) >= 2) {
    const done = await sql`UPDATE biz_contracts SET status = 'signed', signed_at = now(), updated_at = now() WHERE id = ${Number(c.id)}::bigint AND current_version = ${version}::int AND status = 'pending' RETURNING id`;
    if (done.length) await tell(env, sql, [c.client_xuid, c.freelancer_xuid], "Contract signed", "Both of you accepted the contract. It can't be changed now; a change needs a new version that you both accept again.", `bz-contract-signed-${c.id}-${version}`, "/biz/#/contracts");
    return { signed: true };
  }
  await tell(env, sql, [otherXuid], "Contract waiting for you", `${who.name} signed version ${version}. Read it and sign if you agree.`, `bz-contract-wait-${c.id}-${version}`, "/biz/#/contracts");
  return { signed: false };
}

// GET /api/biz/contracts  -> mine
async function contractsMine(request, env) {
  const { sql, who } = await auth(request, env);
  const rows = await sql`SELECT c.*, v.price_cents, v.deadline::text AS deadline, (SELECT count(*)::int FROM biz_contract_accepts a WHERE a.contract_id = c.id AND a.version = c.current_version) AS accepted
                           FROM biz_contracts c JOIN biz_contract_versions v ON v.contract_id = c.id AND v.version = c.current_version
                          WHERE c.client_xuid = ${who.xuid}::text OR c.freelancer_xuid = ${who.xuid}::text ORDER BY c.updated_at DESC LIMIT 100`;
  let titles = new Map();
  if (rows.length && (await hasTable(sql, "biz_gigs"))) {
    const g = await sql`SELECT id, title, status FROM biz_gigs WHERE id = ANY(${rows.map((r) => Number(r.gig_id))}::bigint[])`;
    titles = new Map(g.map((x) => [Number(x.id), x]));
  }
  return json({ ok: true, contracts: rows.map((r) => ({
    id: Number(r.id), gigId: Number(r.gig_id), gigTitle: titles.get(Number(r.gig_id))?.title || `Gig #${r.gig_id}`, gigStatus: titles.get(Number(r.gig_id))?.status || "",
    other: r.client_xuid === who.xuid ? r.freelancer_name : r.client_name, side: sideOf(r, who.xuid), status: r.status, version: Number(r.current_version), accepted: Number(r.accepted),
    priceCents: Number(r.price_cents), deadline: r.deadline ? isoDay(r.deadline) : null, updatedAt: r.updated_at })) });
}
// GET /api/biz/contracts/gig/:gigId
async function contractForGig(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const gig = await gigOf(sql, idOf(params.gigId, "That gig"));
  const side = sideOf(gig, who.xuid);
  if (!side) throw new HttpError(404, "That gig doesn't exist.");
  const [c] = await sql`SELECT * FROM biz_contracts WHERE gig_id = ${Number(gig.id)}::bigint`;
  const gigShape = { id: Number(gig.id), title: gig.title, status: gig.status, budgetCents: Number(gig.budget_cents), client: gig.client_name, freelancer: gig.freelancer_name, side };
  return json({ ok: true, gig: gigShape, canPropose: GIG_OPEN.includes(gig.status), contract: c ? await contractFull(sql, c, who.xuid) : null });
}
// POST /api/biz/contracts/gig/:gigId { scope, deliverables, priceCents, deadline, revisions, terms, typedName? }
// First call makes version 1. Later calls make a NEW version (older ones are never touched) that both sides must accept again.
async function contractPropose(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzcontract:${who.user.id}`);
  const gig = await gigOf(sql, idOf(params.gigId, "That gig"));
  if (!sideOf(gig, who.xuid)) throw new HttpError(404, "That gig doesn't exist.");
  if (!GIG_OPEN.includes(gig.status)) throw new HttpError(409, "This gig has already moved on, so a contract can't be started now.");
  const b = await readJson(request, 8000);
  const f = await contractFields(sql, b);
  const [existing] = await sql`SELECT * FROM biz_contracts WHERE gig_id = ${Number(gig.id)}::bigint`;
  let c, version;
  if (!existing) {
    const made = await sql`WITH c AS (INSERT INTO biz_contracts (gig_id, client_xuid, client_name, freelancer_xuid, freelancer_name) VALUES (${Number(gig.id)}::bigint, ${gig.client_xuid}::text, ${gig.client_name}::text, ${gig.freelancer_xuid}::text, ${gig.freelancer_name}::text) ON CONFLICT (gig_id) DO NOTHING RETURNING id)
                           INSERT INTO biz_contract_versions (contract_id, version, scope, deliverables, price_cents, deadline, revisions, terms, created_by, created_by_name)
                           SELECT id, 1, ${f.scope}::text, ${f.deliverables}::text, ${f.price}::bigint, ${f.deadline}::date, ${f.revisions}::int, ${f.terms}::text, ${who.xuid}::text, ${who.name}::text FROM c RETURNING contract_id`;
    if (!made.length) throw new HttpError(409, "Someone just started this contract. Reload to see it.");
    [c] = await sql`SELECT * FROM biz_contracts WHERE id = ${Number(made[0].contract_id)}::bigint`;
    version = 1;
  } else {
    const seen = Number(existing.current_version);
    if (seen >= MAX_CONTRACT_VERSIONS) throw new HttpError(409, `A contract can have up to ${MAX_CONTRACT_VERSIONS} versions. Start by agreeing on the latest one.`);
    if (b.basedOn !== undefined && Number(b.basedOn) !== seen) throw new HttpError(409, "There's a newer version already. Reload to see it.");
    // one statement: the new version only exists if the contract was still on the version we read
    const made = await sql`WITH bump AS (UPDATE biz_contracts SET current_version = current_version + 1, status = 'pending', signed_at = NULL, updated_at = now() WHERE id = ${Number(existing.id)}::bigint AND current_version = ${seen}::int RETURNING id, current_version)
                           INSERT INTO biz_contract_versions (contract_id, version, scope, deliverables, price_cents, deadline, revisions, terms, created_by, created_by_name)
                           SELECT id, current_version, ${f.scope}::text, ${f.deliverables}::text, ${f.price}::bigint, ${f.deadline}::date, ${f.revisions}::int, ${f.terms}::text, ${who.xuid}::text, ${who.name}::text FROM bump RETURNING contract_id, version`;
    if (!made.length) throw new HttpError(409, "Someone changed this contract at the same time. Reload to see it.");
    c = existing; version = Number(made[0].version);
    await tell(env, sql, [who.xuid === c.client_xuid ? c.freelancer_xuid : c.client_xuid], "New contract version", `${who.name} proposed version ${version} for "${gig.title}". Read the changes and sign if you agree.`, `bz-contract-v-${c.id}-${version}`, "/biz/#/contracts");
  }
  if (!existing) await tell(env, sql, [who.xuid === c.client_xuid ? c.freelancer_xuid : c.client_xuid], "Contract proposed", `${who.name} wrote a contract for "${gig.title}". Read it and sign if you agree.`, `bz-contract-new-${c.id}`, "/biz/#/contracts");
  let signed = false;
  if (b.typedName) signed = (await recordAccept(env, sql, c, who, version, b.typedName)).signed;
  const [fresh] = await sql`SELECT * FROM biz_contracts WHERE id = ${Number(c.id)}::bigint`;
  return json({ ok: true, version, signed, contract: await contractFull(sql, fresh, who.xuid), message: existing ? `Version ${version} sent. Both of you need to accept it.` : "Contract created. Sign it, then the other person signs." });
}
async function partyContract(sql, who, id) {
  const [c] = await sql`SELECT * FROM biz_contracts WHERE id = ${id}::bigint`;
  if (!c || !sideOf(c, who.xuid)) throw new HttpError(404, "That contract doesn't exist.");
  return c;
}
// POST /api/biz/contracts/:id/accept { version, typedName }
async function contractAccept(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzcontract:${who.user.id}`);
  const c = await partyContract(sql, who, idOf(params.id));
  const b = await readJson(request);
  const version = Number(b.version);
  if (!Number.isInteger(version) || version < 1) throw new HttpError(400, "Pick the version you are signing.");
  const r = await recordAccept(env, sql, c, who, version, b.typedName);
  const [fresh] = await sql`SELECT * FROM biz_contracts WHERE id = ${Number(c.id)}::bigint`;
  return json({ ok: true, ...r, contract: await contractFull(sql, fresh, who.xuid), message: r.signed ? "Signed by both of you." : r.already ? "You already signed this version." : "Signed. Waiting for the other person." });
}
async function contractView(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const c = await partyContract(sql, who, idOf(params.id));
  return json({ ok: true, contract: await contractFull(sql, c, who.xuid) });
}
// GET /api/biz/contracts/:id/print  -> a plain page to print or save as PDF (only the two people in it)
const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
async function contractPrint(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const c = await partyContract(sql, who, idOf(params.id));
  const full = await contractFull(sql, c, who.xuid);
  const v = full.current;
  const [g] = (await hasTable(sql, "biz_gigs")) ? await sql`SELECT title FROM biz_gigs WHERE id = ${Number(c.gig_id)}::bigint` : [];
  const block = (label, text) => `<h3>${esc(label)}</h3><p>${esc(text).replace(/\n/g, "<br>")}</p>`;
  const signed = full.accepts.filter((a) => a.version === full.currentVersion);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Contract ${Number(c.id)} (version ${full.currentVersion})</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 20px;color:#111}h1{font-size:1.5rem;margin:0 0 4px}h3{margin:22px 0 4px;font-size:.8rem;letter-spacing:.06em;text-transform:uppercase;color:#555}p{margin:0}.meta{color:#555}.box{border:1px solid #ccc;border-radius:12px;padding:14px 16px;margin-top:22px}.note{margin-top:28px;color:#666;font-size:.85rem}@media print{.note{display:none}}</style></head><body>
<h1>Work agreement</h1><p class="meta">${esc(g?.title || `Gig #${c.gig_id}`)} · version ${full.currentVersion} · ${esc(full.status === "signed" ? "signed by both" : "waiting for signatures")}</p>
<h3>Between</h3><p>${esc(full.client.name)} (client) and ${esc(full.freelancer.name)} (freelancer)</p>
${block("Scope of work", v.scope)}${block("Deliverables", v.deliverables)}
<h3>Price</h3><p>${esc(money(v.priceCents))}</p><h3>Deadline</h3><p>${esc(v.deadline || "Not set")}</p><h3>Revisions included</h3><p>${Number(v.revisions)}</p>
${v.terms ? block("Extra terms", v.terms) : ""}
<div class="box"><h3 style="margin-top:0">Signatures</h3>${signed.length ? signed.map((a) => `<p>${esc(a.typedName)} accepted on ${esc(isoDay(a.at))}</p>`).join("") : "<p>No signatures yet.</p>"}</div>
<p class="note">Use Print in your browser (or Save as PDF) to keep a copy. Contract #${Number(c.id)}.</p></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
}

// =====================================================================================================================
// 6. COMPANY TEAM CHAT
// =====================================================================================================================
const MAX_EXTRA_CHANNELS = 5;
const MAX_CHAT_CHARS = 1000;
export const CHAT_EMOJI = ["👍", "❤️", "😂", "🎉", "👀", "✅"];
const CHAT_KEEP_DAYS = 90;
const CHAT_PAGE = 60;

export const channelSlug = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
// @Name in a message, matched against the names of the people on the team (names may have spaces; longest first)
export function findMentions(body, names) {
  const text = String(body ?? "").toLowerCase();
  const found = new Set(), taken = new Set();   // taken: where a longer name already matched (so "@Mary Jane" isn't also "@Mary")
  for (const n of [...new Set(names)].sort((a, b) => b.length - a.length)) {
    const needle = `@${String(n).toLowerCase()}`;
    let from = 0;
    for (;;) {
      const i = text.indexOf(needle, from);
      if (i < 0) break;
      const before = text[i - 1], after = text[i + needle.length];
      if (!taken.has(i) && (!before || !/[\p{L}\p{N}_]/u.test(before)) && (!after || !/[\p{L}\p{N}_]/u.test(after))) { found.add(n); taken.add(i); break; }
      from = i + 1;
    }
  }
  return [...found];
}

// who is on the team of a company: the Founder, Co-Founders (who hold shares) and employees
async function teamMembers(sql, c) {
  const rows = await sql`SELECT ${c.owner_xuid}::text AS xuid, ${c.owner_name}::text AS name, 'founder' AS role
                          UNION SELECT e.xuid, e.name, 'employee' FROM company_employees e WHERE e.company_id = ${Number(c.id)}::bigint
                          UNION SELECT m.xuid, m.name, 'cofounder' FROM company_members m JOIN stock_holdings h ON h.company_id = m.company_id AND h.xuid = m.xuid AND h.shares > 0 WHERE m.company_id = ${Number(c.id)}::bigint AND m.role = 'cofounder'`;
  const seen = new Map();
  for (const r of rows) if (!seen.has(r.xuid) || r.role !== "employee") seen.set(r.xuid, { xuid: r.xuid, name: r.name, role: r.role });
  return [...seen.values()];
}
async function chatGate(request, env, params) {
  const { sql, who } = await auth(request, env);
  const c = await loadActive(sql, idOf(params.id, "That company"));
  const p = await permsOf(sql, c, who.xuid);
  if (!["founder", "cofounder", "employee"].includes(p.role)) throw new HttpError(403, "Team chat is for the people who work for this company.");
  const lead = p.role === "founder" || p.jobRole === "manager";
  return { sql, who, c, role: p.role, lead };
}
async function ensureGeneral(sql, companyId) {
  await sql`INSERT INTO biz_chat_channels (company_id, name, slug, is_general, created_by) VALUES (${Number(companyId)}::bigint, 'general', 'general', true, 'System') ON CONFLICT (company_id, slug) DO NOTHING`;
}
async function channelOf(sql, c, chid, { allowArchived = false } = {}) {
  const [ch] = await sql`SELECT * FROM biz_chat_channels WHERE id = ${idOf(chid, "That channel")}::bigint AND company_id = ${Number(c.id)}::bigint`;
  if (!ch || (ch.archived_at && !allowArchived)) throw new HttpError(404, "That channel doesn't exist.");
  return ch;
}
async function chatMsgShape(sql, rows, xuid) {
  if (!rows.length) return [];
  const ids = rows.map((r) => Number(r.id));
  const [reacts, replies] = await Promise.all([
    sql`SELECT message_id, emoji, count(*)::int AS n, bool_or(xuid = ${xuid}::text) AS mine FROM biz_chat_reactions WHERE message_id = ANY(${ids}::bigint[]) GROUP BY message_id, emoji ORDER BY min(created_at)`,
    sql`SELECT parent_id, count(*)::int AS n FROM biz_chat_messages WHERE parent_id = ANY(${ids}::bigint[]) AND deleted_at IS NULL GROUP BY parent_id`,
  ]);
  const rc = new Map(replies.map((r) => [Number(r.parent_id), Number(r.n)]));
  return rows.map((r) => ({
    id: Number(r.id), channelId: Number(r.channel_id), xuid: r.xuid, name: r.name, body: r.deleted_at ? "" : r.body, deleted: Boolean(r.deleted_at),
    parentId: r.parent_id ? Number(r.parent_id) : null, pinned: Boolean(r.pinned_at), createdAt: r.created_at, mine: r.xuid === xuid, replyCount: rc.get(Number(r.id)) || 0,
    reactions: reacts.filter((x) => Number(x.message_id) === Number(r.id)).map((x) => ({ emoji: x.emoji, n: Number(x.n), mine: Boolean(x.mine) })),
  }));
}

// GET /api/biz/chat/unread -> unread counts for every company the member can chat in (for a badge)
async function chatUnreadAll(request, env) {
  const { sql, who } = await auth(request, env);
  const rows = await sql`SELECT ch.company_id, count(m.id)::int AS n
                           FROM biz_chat_channels ch JOIN companies c ON c.id = ch.company_id AND c.status = 'active'
                           JOIN biz_chat_messages m ON m.channel_id = ch.id AND m.parent_id IS NULL AND m.deleted_at IS NULL AND m.xuid <> ${who.xuid}::text
                           LEFT JOIN biz_chat_reads r ON r.channel_id = ch.id AND r.xuid = ${who.xuid}::text
                          WHERE ch.archived_at IS NULL AND m.id > COALESCE(r.last_id, 0) AND COALESCE(r.muted, false) = false
                            AND (c.owner_xuid = ${who.xuid}::text OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${who.xuid}::text)
                                 OR EXISTS (SELECT 1 FROM company_members cm JOIN stock_holdings h ON h.company_id = cm.company_id AND h.xuid = cm.xuid AND h.shares > 0 WHERE cm.company_id = c.id AND cm.xuid = ${who.xuid}::text AND cm.role = 'cofounder'))
                          GROUP BY ch.company_id`;
  return json({ ok: true, companies: rows.map((r) => ({ companyId: Number(r.company_id), unread: Number(r.n) })), total: rows.reduce((s, r) => s + Number(r.n), 0) });
}
// GET /api/biz/chat/:id  -> channels, unread, who's on the team
async function chatHome(request, env, ctx, url, params) {
  const { sql, who, c, role, lead } = await chatGate(request, env, params);
  await ensureGeneral(sql, c.id);
  const [chs, team] = await Promise.all([
    sql`SELECT ch.id, ch.name, ch.slug, ch.is_general, COALESCE(r.muted, false) AS muted,
               (SELECT count(*)::int FROM biz_chat_messages m WHERE m.channel_id = ch.id AND m.parent_id IS NULL AND m.deleted_at IS NULL AND m.xuid <> ${who.xuid}::text AND m.id > COALESCE(r.last_id, 0)) AS unread
          FROM biz_chat_channels ch LEFT JOIN biz_chat_reads r ON r.channel_id = ch.id AND r.xuid = ${who.xuid}::text
         WHERE ch.company_id = ${Number(c.id)}::bigint AND ch.archived_at IS NULL ORDER BY ch.is_general DESC, ch.name`,
    teamMembers(sql, c),
  ]);
  const channels = chs.map((r) => ({ id: Number(r.id), name: r.name, general: Boolean(r.is_general), muted: Boolean(r.muted), unread: r.muted ? 0 : Number(r.unread) }));
  return json({ ok: true, company: { id: Number(c.id), name: c.name }, me: { role, canManage: lead, xuid: who.xuid }, channels, extraAllowed: MAX_EXTRA_CHANNELS, team: team.map((t) => ({ name: t.name, role: t.role })),
    emoji: CHAT_EMOJI, keepDays: CHAT_KEEP_DAYS, unread: channels.reduce((s, x) => s + x.unread, 0) });
}
// POST /api/biz/chat/:id/channels { name }   (Founder or Manager)
async function chatChannelNew(request, env, ctx, url, params) {
  const { sql, who, c, lead } = await chatGate(request, env, params);
  if (!lead) throw new HttpError(403, "Only the Founder or a Manager can add channels.");
  await rateLimit(env, "POLL_LIMITER", `bzchatch:${who.user.id}`);
  const b = await readJson(request);
  const name = oneLine(b.name, 24).replace(/^#/, "");
  const slug = channelSlug(name);
  if (slug.length < 2) throw new HttpError(400, "Name: use at least 2 letters or numbers.");
  await clean(sql, name, 24, "Name");
  await ensureGeneral(sql, c.id);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_chat_channels WHERE company_id = ${Number(c.id)}::bigint AND NOT is_general AND archived_at IS NULL`;
  if (Number(n) >= MAX_EXTRA_CHANNELS) throw new HttpError(409, `A company can have #general and ${MAX_EXTRA_CHANNELS} more channels. Archive one first.`);
  const ins = await sql`INSERT INTO biz_chat_channels (company_id, name, slug, created_by) VALUES (${Number(c.id)}::bigint, ${slug}::text, ${slug}::text, ${who.xuid}::text)
                         ON CONFLICT (company_id, slug) DO UPDATE SET archived_at = NULL, created_by = EXCLUDED.created_by WHERE biz_chat_channels.archived_at IS NOT NULL RETURNING id`;
  if (!ins.length) throw new HttpError(409, "A channel with that name already exists.");
  const [{ n2 }] = await sql`SELECT count(*)::int AS n2 FROM biz_chat_channels WHERE company_id = ${Number(c.id)}::bigint AND NOT is_general AND archived_at IS NULL`;
  if (Number(n2) > MAX_EXTRA_CHANNELS) {   // two people added at once: the later one steps back
    await sql`UPDATE biz_chat_channels SET archived_at = now() WHERE id = ${Number(ins[0].id)}::bigint`;
    throw new HttpError(409, `A company can have #general and ${MAX_EXTRA_CHANNELS} more channels. Archive one first.`);
  }
  return json({ ok: true, id: Number(ins[0].id), message: `#${slug} created.` });
}
async function chatChannelArchive(request, env, ctx, url, params) {
  const { sql, c, lead } = await chatGate(request, env, params);
  if (!lead) throw new HttpError(403, "Only the Founder or a Manager can archive channels.");
  const ch = await channelOf(sql, c, params.cid);
  if (ch.is_general) throw new HttpError(400, "#general stays.");
  await sql`UPDATE biz_chat_channels SET archived_at = now() WHERE id = ${Number(ch.id)}::bigint`;
  return json({ ok: true, message: `#${ch.name} archived.` });
}
// GET /api/biz/chat/:id/channels/:cid/messages?before=&thread=
async function chatMessages(request, env, ctx, url, params) {
  const { sql, who, c } = await chatGate(request, env, params);
  const ch = await channelOf(sql, c, params.cid);
  const thread = url.searchParams.get("thread");
  let rows;
  if (thread) {
    rows = await sql`SELECT * FROM biz_chat_messages WHERE channel_id = ${Number(ch.id)}::bigint AND (id = ${idOf(thread, "That thread")}::bigint OR parent_id = ${Number(thread)}::bigint) ORDER BY id LIMIT 200`;
  } else {
    const before = Number(url.searchParams.get("before")) || 0;
    rows = (await sql`SELECT * FROM biz_chat_messages WHERE channel_id = ${Number(ch.id)}::bigint AND parent_id IS NULL AND (${before}::bigint = 0 OR id < ${before}::bigint) ORDER BY id DESC LIMIT ${CHAT_PAGE}::int`).reverse();
  }
  const [{ last }] = await sql`SELECT COALESCE(max(id), 0)::bigint AS last FROM biz_chat_messages WHERE channel_id = ${Number(ch.id)}::bigint AND parent_id IS NULL`;
  const [rd] = await sql`SELECT muted, last_id FROM biz_chat_reads WHERE channel_id = ${Number(ch.id)}::bigint AND xuid = ${who.xuid}::text`;
  return json({ ok: true, channel: { id: Number(ch.id), name: ch.name }, messages: await chatMsgShape(sql, rows, who.xuid), last: Number(last), more: !thread && rows.length >= CHAT_PAGE, muted: Boolean(rd?.muted), lastRead: Number(rd?.last_id || 0) });
}
// POST /api/biz/chat/:id/channels/:cid/messages { body, parentId? }
async function chatPost(request, env, ctx, url, params) {
  const { sql, who, c } = await chatGate(request, env, params);
  const ch = await channelOf(sql, c, params.cid);
  await rateLimit(env, "POLL_LIMITER", `bzchat:${who.user.id}`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_chat_messages WHERE xuid = ${who.xuid}::text AND created_at > now() - interval '1 minute'`;
  if (Number(n) >= 20) throw new HttpError(429, "Slow down a little. You can send 20 messages a minute.");
  const b = await readJson(request, 4000);
  const body = await clean(sql, String(b.body ?? ""), MAX_CHAT_CHARS, "Message");
  let parent = null;
  if (b.parentId) {
    [parent] = await sql`SELECT id, xuid, parent_id, deleted_at FROM biz_chat_messages WHERE id = ${idOf(b.parentId, "That message")}::bigint AND channel_id = ${Number(ch.id)}::bigint`;
    if (!parent || parent.deleted_at) throw new HttpError(404, "That message isn't there any more.");
  }
  const rootId = parent ? Number(parent.parent_id || parent.id) : null;   // replies hang under the first message
  const [row] = await sql`INSERT INTO biz_chat_messages (channel_id, company_id, xuid, name, body, parent_id) VALUES (${Number(ch.id)}::bigint, ${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${body}::text, ${rootId}::bigint) RETURNING *`;
  // tell the people it's for (best effort, and never with the message text: it is private to the company)
  try {
    const team = await teamMembers(sql, c);
    const mentioned = new Set(findMentions(body, team.map((t) => t.name)).map((n2) => team.find((t) => t.name === n2)?.xuid).filter(Boolean));
    if (parent && parent.xuid !== who.xuid) mentioned.add(parent.xuid);
    mentioned.delete(who.xuid);
    if (mentioned.size) {
      const muted = await sql`SELECT xuid FROM biz_chat_reads WHERE channel_id = ${Number(ch.id)}::bigint AND muted AND xuid = ANY(${[...mentioned]}::text[])`;
      const skip = new Set(muted.map((m) => m.xuid));
      const to = [...mentioned].filter((x) => !skip.has(x) && team.some((t) => t.xuid === x));
      if (to.length) await tell(env, sql, to, `${c.name}: ${who.name} wrote to you`, `In #${ch.name}`, `bz-chat-${ch.id}-${row.id}`, `/biz/#/c/${c.id}`);
    }
  } catch (e) { console.error("chat notification failed", e); }
  return json({ ok: true, message: (await chatMsgShape(sql, [row], who.xuid))[0] });
}
async function messageOf(sql, c, mid) {
  const [m] = await sql`SELECT m.*, ch.archived_at FROM biz_chat_messages m JOIN biz_chat_channels ch ON ch.id = m.channel_id WHERE m.id = ${idOf(mid, "That message")}::bigint AND m.company_id = ${Number(c.id)}::bigint`;
  if (!m || m.archived_at) throw new HttpError(404, "That message isn't there any more.");
  return m;
}
// POST /api/biz/chat/:id/messages/:mid/react { emoji }   toggles
async function chatReact(request, env, ctx, url, params) {
  const { sql, who, c } = await chatGate(request, env, params);
  await rateLimit(env, "POLL_LIMITER", `bzchatreact:${who.user.id}`);
  const m = await messageOf(sql, c, params.mid);
  const b = await readJson(request);
  const emoji = String(b.emoji || "");
  if (!CHAT_EMOJI.includes(emoji)) throw new HttpError(400, "Pick one of the six reactions.");
  if (m.deleted_at) throw new HttpError(404, "That message isn't there any more.");
  const ins = await sql`INSERT INTO biz_chat_reactions (message_id, xuid, emoji) VALUES (${Number(m.id)}::bigint, ${who.xuid}::text, ${emoji}::text) ON CONFLICT DO NOTHING RETURNING message_id`;
  if (!ins.length) await sql`DELETE FROM biz_chat_reactions WHERE message_id = ${Number(m.id)}::bigint AND xuid = ${who.xuid}::text AND emoji = ${emoji}::text`;
  return json({ ok: true, on: ins.length > 0 });
}
// POST /api/biz/chat/:id/messages/:mid/pin { on }   (Founder or Manager, top-level messages only)
async function chatPin(request, env, ctx, url, params) {
  const { sql, who, c, lead } = await chatGate(request, env, params);
  if (!lead) throw new HttpError(403, "Only the Founder or a Manager can pin messages.");
  const m = await messageOf(sql, c, params.mid);
  if (m.parent_id || m.deleted_at) throw new HttpError(400, "Pin a message from the channel, not a reply.");
  const b = await readJson(request);
  const on = b.on !== false;
  if (on) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_chat_messages WHERE channel_id = ${Number(m.channel_id)}::bigint AND pinned_at IS NOT NULL`;
    if (Number(n) >= 10 && !m.pinned_at) throw new HttpError(409, "A channel can have 10 pinned messages. Unpin one first.");
  }
  await sql`UPDATE biz_chat_messages SET pinned_at = ${on ? new Date().toISOString() : null}::timestamptz, pinned_by = ${on ? who.xuid : null}::text WHERE id = ${Number(m.id)}::bigint`;
  return json({ ok: true, pinned: on, message: on ? "Pinned." : "Unpinned." });
}
// POST /api/biz/chat/:id/messages/:mid/delete  (your own, or any if Founder/Manager)
async function chatDelete(request, env, ctx, url, params) {
  const { sql, who, c, lead } = await chatGate(request, env, params);
  const m = await messageOf(sql, c, params.mid);
  if (m.xuid !== who.xuid && !lead) throw new HttpError(403, "You can delete your own messages.");
  await sql`UPDATE biz_chat_messages SET deleted_at = now(), pinned_at = NULL WHERE id = ${Number(m.id)}::bigint AND deleted_at IS NULL`;
  return json({ ok: true, message: "Deleted." });
}
// POST /api/biz/chat/:id/channels/:cid/read { lastId }
async function chatRead(request, env, ctx, url, params) {
  const { sql, who, c } = await chatGate(request, env, params);
  const ch = await channelOf(sql, c, params.cid);
  const b = await readJson(request);
  const last = Math.max(0, Math.floor(Number(b.lastId) || 0));
  await sql`INSERT INTO biz_chat_reads (channel_id, xuid, last_id) VALUES (${Number(ch.id)}::bigint, ${who.xuid}::text, ${last}::bigint)
            ON CONFLICT (channel_id, xuid) DO UPDATE SET last_id = GREATEST(biz_chat_reads.last_id, EXCLUDED.last_id)`;
  return json({ ok: true });
}
// POST /api/biz/chat/:id/channels/:cid/mute { on }
async function chatMute(request, env, ctx, url, params) {
  const { sql, who, c } = await chatGate(request, env, params);
  const ch = await channelOf(sql, c, params.cid);
  const b = await readJson(request);
  const on = b.on !== false;
  await sql`INSERT INTO biz_chat_reads (channel_id, xuid, muted) VALUES (${Number(ch.id)}::bigint, ${who.xuid}::text, ${on}::boolean) ON CONFLICT (channel_id, xuid) DO UPDATE SET muted = EXCLUDED.muted`;
  return json({ ok: true, muted: on, message: on ? "Notifications for this channel are off." : "Notifications for this channel are on." });
}

// =====================================================================================================================
// 7. WEEKLY COMPANY REPORT CARD
// =====================================================================================================================
export const pctChange = (from, to) => (Number(from) > 0 ? Math.round(((Number(to) - Number(from)) / Number(from)) * 1000) / 10 : null);
// the last finished Monday-to-Sunday week (UTC) as of `now`
export function lastFullWeek(now = new Date()) {
  const thisWeek = weekStart(now);
  const from = new Date(thisWeek.getTime() - 7 * DAY);
  return { from: dayStr(from), to: dayStr(new Date(thisWeek.getTime() - DAY)), start: from, end: thisWeek };
}
const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

// Everything is read from existing tables and each part is guarded; a part that can't be worked out is null (the card leaves it out).
export async function computeReport(sql, c, start, end) {
  const id = Number(c.id), s = start.toISOString(), e = end.toISOString();
  const ps = new Date(start.getTime() - 7 * DAY).toISOString();
  const data = { revenueCents: null, prevRevenueCents: null, newCustomers: null, tasksDone: null, priceStart: null, priceEnd: null, pricePct: null, rating: null, ratingCount: 0, newReviews: 0, topProduct: null };
  const sales = (await hasTable(sql, "biz_sales"));
  try {
    let rev = 0, prev = 0;
    if (sales) {
      const [r] = await sql`SELECT COALESCE(sum(total_cents) FILTER (WHERE paid_at >= ${s}::timestamptz AND paid_at < ${e}::timestamptz), 0)::bigint AS cur, COALESCE(sum(total_cents) FILTER (WHERE paid_at >= ${ps}::timestamptz AND paid_at < ${s}::timestamptz), 0)::bigint AS prev
                              FROM biz_sales WHERE company_id = ${id}::bigint AND paid_at IS NOT NULL AND paid_at >= ${ps}::timestamptz AND paid_at < ${e}::timestamptz AND refunded_at IS NULL`;
      rev += Number(r.cur); prev += Number(r.prev);
    }
    const [i] = await sql`SELECT COALESCE(sum(amount_cents) FILTER (WHERE settled_at >= ${s}::timestamptz AND settled_at < ${e}::timestamptz), 0)::bigint AS cur, COALESCE(sum(amount_cents) FILTER (WHERE settled_at >= ${ps}::timestamptz AND settled_at < ${s}::timestamptz), 0)::bigint AS prev
                            FROM company_invoices WHERE from_id = ${id}::bigint AND status = 'paid' AND settled_at >= ${ps}::timestamptz AND settled_at < ${e}::timestamptz`;
    rev += Number(i.cur); prev += Number(i.prev);
    data.revenueCents = rev; data.prevRevenueCents = prev;
  } catch (err) { console.error("report: revenue", err); }
  try {
    if (sales) {
      const [r] = await sql`SELECT count(*)::int AS n FROM (SELECT buyer_xuid FROM biz_sales WHERE company_id = ${id}::bigint AND paid_at IS NOT NULL AND refunded_at IS NULL GROUP BY buyer_xuid HAVING min(paid_at) >= ${s}::timestamptz AND min(paid_at) < ${e}::timestamptz) x`;
      data.newCustomers = Number(r.n);
      const [t] = await sql`SELECT product_name, sum(total_cents)::bigint AS cents FROM biz_sales WHERE company_id = ${id}::bigint AND paid_at >= ${s}::timestamptz AND paid_at < ${e}::timestamptz AND refunded_at IS NULL GROUP BY product_name ORDER BY sum(total_cents) DESC, product_name LIMIT 1`;
      if (t) data.topProduct = { name: String(t.product_name).slice(0, 80), cents: Number(t.cents) };
    }
  } catch (err) { console.error("report: customers", err); }
  try {
    if (await hasTable(sql, "biz_tasks")) {
      const [r] = await sql`SELECT count(*)::int AS n FROM biz_tasks WHERE company_id = ${id}::bigint AND status = 'done' AND done_at >= ${s}::timestamptz AND done_at < ${e}::timestamptz`;
      data.tasksDone = Number(r.n);
    }
  } catch (err) { console.error("report: tasks", err); }
  try {
    const [a] = await sql`SELECT price_after FROM stock_trades WHERE company_id = ${id}::bigint AND created_at < ${s}::timestamptz ORDER BY id DESC LIMIT 1`;
    const [b2] = await sql`SELECT price_after FROM stock_trades WHERE company_id = ${id}::bigint AND created_at < ${e}::timestamptz ORDER BY id DESC LIMIT 1`;
    if (a && b2) { data.priceStart = Number(a.price_after); data.priceEnd = Number(b2.price_after); data.pricePct = pctChange(a.price_after, b2.price_after); }
    else if (b2) { data.priceEnd = Number(b2.price_after); }
  } catch (err) { console.error("report: price", err); }
  try {
    const [r] = await sql`SELECT count(*)::int AS n, avg(stars)::float8 AS avg, count(*) FILTER (WHERE created_at >= ${s}::timestamptz AND created_at < ${e}::timestamptz)::int AS fresh FROM company_reviews WHERE company_id = ${id}::bigint AND created_at < ${e}::timestamptz`;
    data.ratingCount = Number(r.n); data.newReviews = Number(r.fresh); data.rating = r.n > 0 ? Math.round(Number(r.avg) * 10) / 10 : null;
  } catch (err) { console.error("report: rating", err); }
  data.hadActivity = Boolean((data.revenueCents || 0) > 0 || (data.newCustomers || 0) > 0 || (data.tasksDone || 0) > 0 || data.newReviews > 0);
  return data;
}
async function reportFor(sql, c, w) {
  const found = await sql`SELECT id, company_id, week::text AS week, token, data, shared, notified, created_at FROM biz_report_cards WHERE company_id = ${Number(c.id)}::bigint AND week = ${w.from}::date`;
  if (found.length) return found[0];
  const data = await computeReport(sql, c, w.start, w.end);
  const made = await sql`INSERT INTO biz_report_cards (company_id, week, token, data) VALUES (${Number(c.id)}::bigint, ${w.from}::date, ${newToken()}::text, ${JSON.stringify({ ...data, from: w.from, to: w.to })}::jsonb) ON CONFLICT (company_id, week) DO NOTHING RETURNING id, company_id, week::text AS week, token, data, shared, notified, created_at`;
  if (made.length) return made[0];
  return (await sql`SELECT id, company_id, week::text AS week, token, data, shared, notified, created_at FROM biz_report_cards WHERE company_id = ${Number(c.id)}::bigint AND week = ${w.from}::date`)[0];
}
const cardShape = (r, c, { token = false } = {}) => ({ id: Number(r.id), week: isoDay(r.week), data: r.data, shared: Boolean(r.shared), company: { id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "" }, createdAt: r.created_at, ...(token && r.shared ? { link: `/biz-report/${r.token}` } : {}) });
async function reportGate(request, env, params, founderOnly = false) {
  const { sql, who } = await auth(request, env);
  const c = await loadActive(sql, idOf(params.companyId, "That company"));
  const p = await permsOf(sql, c, who.xuid);
  if (!p.role || !p.perms.has("ledger")) throw new HttpError(403, "Only the people who can see the company's money can read its report card.");
  if (founderOnly && p.role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { sql, who, c, role: p.role };
}
// GET /api/biz/report/:companyId/latest
async function reportLatest(request, env, ctx, url, params) {
  const { sql, c, role } = await reportGate(request, env, params);
  const w = lastFullWeek();
  const r = await reportFor(sql, c, w);
  const history = await sql`SELECT week::text AS week, data FROM biz_report_cards WHERE company_id = ${Number(c.id)}::bigint AND id <> ${Number(r.id)}::bigint ORDER BY week DESC LIMIT 6`;
  const canShare = role === "founder" && c.visibility === "public";
  return json({ ok: true, card: cardShape(r, c, { token: canShare }), canShare, history: history.map((h) => ({ week: isoDay(h.week), revenueCents: h.data?.revenueCents ?? null, newCustomers: h.data?.newCustomers ?? null })) });
}
// POST /api/biz/report/:companyId/share { on, renew? }  (Founder; public companies only)
async function reportShare(request, env, ctx, url, params) {
  const { sql, c } = await reportGate(request, env, params, true);
  if (c.visibility !== "public") throw new HttpError(400, "Private companies can't share their report card. Make the company public first.");
  const b = await readJson(request);
  const r = await reportFor(sql, c, lastFullWeek());
  const on = b.on !== false;
  // turning it off (or renewing the link) also retires the link: old addresses stop working
  const rows = await sql`UPDATE biz_report_cards SET shared = ${on}::boolean, token = CASE WHEN ${Boolean(b.renew) || !on}::boolean THEN ${newToken()}::text ELSE token END WHERE id = ${Number(r.id)}::bigint RETURNING id, company_id, week::text AS week, token, data, shared, notified, created_at`;
  return json({ ok: true, card: cardShape(rows[0], c, { token: true }), message: on ? "Share link is on. Anyone with the link can see this card." : "Sharing is off." });
}
const pctText = (p) => (p === null || p === undefined ? "no change data" : `${p > 0 ? "+" : ""}${p}%`);
export function reportSummary(c, d) {
  const bits = [];
  if (d.revenueCents !== null && d.revenueCents !== undefined) bits.push(`${money(d.revenueCents)} revenue`);
  if (d.newCustomers) bits.push(`${d.newCustomers} new customer${d.newCustomers === 1 ? "" : "s"}`);
  if (d.tasksDone) bits.push(`${d.tasksDone} task${d.tasksDone === 1 ? "" : "s"} done`);
  if (d.pricePct !== null && d.pricePct !== undefined) bits.push(`share price ${pctText(d.pricePct)}`);
  return `${c.name}: ${bits.join(", ") || "a quiet week"}.`.slice(0, 200);
}
// GET /biz-report/:token  (and /api/biz/report-page/:token) - a plain public page; everything on it is escaped
async function reportPage(request, env, ctx, url, params) {
  await rateLimit(env, "POLL_LIMITER", `bzreport:${clientIp(request)}`);
  const sql = getDb(env);
  const token = String(params.token || "");
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  const gone = new Response(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Report card</title><body style="font:16px system-ui;padding:32px"><p>This report card isn't shared any more.</p></body>`, { status: 404, headers });
  if (!/^[0-9a-f]{32}$/.test(token)) return gone;
  const [r] = await sql`SELECT r.id, r.week::text AS week, r.data, r.shared, c.name, c.ticker, c.emoji, c.visibility, c.status FROM biz_report_cards r JOIN companies c ON c.id = r.company_id WHERE r.token = ${token}::text AND r.shared`;
  if (!r || r.visibility !== "public" || r.status !== "active") return gone;
  const d = r.data || {};
  const co = { name: r.name, ticker: r.ticker };
  const stat = (label, value, sub = "") => `<div class="s"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</div>`;
  const rv = d.revenueCents, prevPct = pctChange(d.prevRevenueCents, rv);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(r.name)}: weekly report card</title><meta name="description" content="${esc(reportSummary(co, d))}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(`${r.name} (${r.ticker}): week of ${isoDay(r.week)}`)}"><meta property="og:description" content="${esc(reportSummary(co, d))}"><meta name="twitter:card" content="summary">
<style>:root{color-scheme:light dark}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f6f6f8;color:#0d0c22;display:grid;place-items:center;min-height:100vh;padding:20px;box-sizing:border-box}@media(prefers-color-scheme:dark){body{background:#0e0d16;color:#f4f3fa}.card{background:#17161f!important;border-color:#2a2938!important}.s{background:#1d1c28!important}}
.card{width:min(560px,100%);background:#fff;border:1px solid #e7e7ea;border-radius:24px;padding:26px 24px}h1{margin:0;font-size:1.4rem;letter-spacing:-.02em}.sub{margin:2px 0 18px;color:#6e6d7a}.g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.s{background:#f6f6f8;border-radius:16px;padding:12px 14px;display:grid;gap:2px}.s span{font-size:.78rem;color:#6e6d7a}.s b{font-size:1.3rem;font-variant-numeric:tabular-nums}.s i{font-style:normal;font-size:.78rem;color:#6e6d7a}.foot{margin:18px 0 0;font-size:.82rem;color:#6e6d7a}</style></head><body>
<main class="card"><h1>${esc(r.emoji ? `${r.emoji} ` : "")}${esc(r.name)} <small style="font-weight:500;color:#6e6d7a">${esc(r.ticker)}</small></h1><p class="sub">Weekly report card · ${esc(d.from || isoDay(r.week))} to ${esc(d.to || "")}</p>
<div class="g">${stat("Revenue", rv === null || rv === undefined ? "n/a" : money(rv), prevPct === null ? "" : `${pctText(prevPct)} vs last week`)}${stat("New customers", d.newCustomers ?? "n/a")}${stat("Tasks done", d.tasksDone ?? "n/a")}${stat("Share price", d.pricePct === null || d.pricePct === undefined ? "n/a" : pctText(d.pricePct))}${stat("Rating", d.rating ? `${d.rating} / 5` : "n/a", d.ratingCount ? `${d.ratingCount} review${d.ratingCount === 1 ? "" : "s"}` : "")}${stat("Top product", d.topProduct?.name || "n/a", d.topProduct ? money(d.topProduct.cents) : "")}</div>
<p class="foot">Galaxy Business on GalaxySMP</p></main></body></html>`;
  return new Response(html, { headers });
}

// =====================================================================================================================
// 8. EXPORT EVERYTHING
// =====================================================================================================================
const EXPORT_CAP = 20_000;
const EXPORT_PER_HOUR = 5;
// companies whose money the member may see: they own them, or are a Co-Founder (who holds shares)
async function financeCompanyIds(sql, xuid) {
  const rows = await sql`SELECT id FROM companies WHERE owner_xuid = ${xuid}::text AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'
                         UNION SELECT m.company_id FROM company_members m JOIN stock_holdings h ON h.company_id = m.company_id AND h.xuid = m.xuid AND h.shares > 0 WHERE m.xuid = ${xuid}::text AND m.role = 'cofounder'`;
  return rows.map((r) => Number(r.id));
}
const cap = EXPORT_CAP + 1;   // one extra row tells us it was cut
export const EXPORTS = {
  sales: { label: "Sales", cols: ["id", "date", "company", "product", "qty", "unit_cents", "total_cents", "fee_cents", "net_cents", "status", "buyer"],
    async rows(sql, who) {
      if (!(await hasTable(sql, "biz_sales"))) return [];
      const ids = await financeCompanyIds(sql, who.xuid);
      const rows = await sql`SELECT s.id, s.created_at, c.name AS company, s.product_name, s.qty, s.unit_cents, s.total_cents, s.fee_cents, s.net_cents, s.status, s.buyer_name
                               FROM biz_sales s LEFT JOIN companies c ON c.id = s.company_id WHERE s.seller_xuid = ${who.xuid}::text OR s.company_id = ANY(${ids}::bigint[]) ORDER BY s.id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.created_at, r.company, r.product_name, r.qty, r.unit_cents, r.total_cents, r.fee_cents, r.net_cents, r.status, r.buyer_name]);
    } },
  purchases: { label: "Purchases", cols: ["id", "date", "company", "seller", "product", "qty", "unit_cents", "total_cents", "status"],
    async rows(sql, who) {
      if (!(await hasTable(sql, "biz_sales"))) return [];
      const rows = await sql`SELECT s.id, s.created_at, c.name AS company, s.seller_name, s.product_name, s.qty, s.unit_cents, s.total_cents, s.status
                               FROM biz_sales s LEFT JOIN companies c ON c.id = s.company_id WHERE s.buyer_xuid = ${who.xuid}::text ORDER BY s.id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.created_at, r.company, r.seller_name, r.product_name, r.qty, r.unit_cents, r.total_cents, r.status]);
    } },
  gigs: { label: "Gigs", cols: ["id", "title", "my_role", "client", "freelancer", "status", "budget_cents", "created", "completed"],
    async rows(sql, who) {
      if (!(await hasTable(sql, "biz_gigs"))) return [];
      const rows = await sql`SELECT id, title, client_xuid, client_name, freelancer_name, status, budget_cents, created_at, completed_at FROM biz_gigs WHERE client_xuid = ${who.xuid}::text OR freelancer_xuid = ${who.xuid}::text ORDER BY id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.title, r.client_xuid === who.xuid ? "client" : "freelancer", r.client_name, r.freelancer_name, r.status, r.budget_cents, r.created_at, r.completed_at]);
    } },
  invoices: { label: "Invoices", cols: ["id", "date", "from_company", "to_company", "amount_cents", "fee_cents", "status", "note", "settled"],
    async rows(sql, who) {
      const ids = await financeCompanyIds(sql, who.xuid);
      if (!ids.length) return [];
      const rows = await sql`SELECT i.id, i.created_at, f.name AS from_name, t.name AS to_name, i.amount_cents, i.fee_cents, i.status, i.note, i.settled_at
                               FROM company_invoices i JOIN companies f ON f.id = i.from_id JOIN companies t ON t.id = i.to_id
                              WHERE i.from_id = ANY(${ids}::bigint[]) OR i.to_id = ANY(${ids}::bigint[]) ORDER BY i.id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.created_at, r.from_name, r.to_name, r.amount_cents, r.fee_cents, r.status, r.note, r.settled_at]);
    } },
  expenses: { label: "Expenses", cols: ["id", "day", "company", "kind", "amount_cents", "category", "note", "added_by"],
    async rows(sql, who) {
      if (!(await hasTable(sql, "biz_expenses"))) return [];
      const ids = await financeCompanyIds(sql, who.xuid);
      if (!ids.length) return [];
      const rows = await sql`SELECT e.id, e.day, c.name AS company, e.kind, e.amount_cents, e.category, e.note, e.created_by_name FROM biz_expenses e JOIN companies c ON c.id = e.company_id WHERE e.company_id = ANY(${ids}::bigint[]) ORDER BY e.id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.day, r.company, r.kind, r.amount_cents, r.category, r.note, r.created_by_name]);
    } },
  tips: { label: "Tips", cols: ["id", "date", "direction", "other_person", "amount_cents", "note"],
    async rows(sql, who) {
      // Tips are another module's table; we only read it if it exists and has the columns we recognise.
      const cols = await columnsOf(sql, "biz_tips");
      if (!cols) return [];
      const from = ["from_xuid", "tipper_xuid", "sender_xuid"].find((x) => cols.has(x)), to = ["to_xuid", "recipient_xuid", "receiver_xuid"].find((x) => cols.has(x));
      const amount = ["amount_cents", "cents"].find((x) => cols.has(x));
      if (!from || !to || !amount) return [];
      const fromName = ["from_name", "tipper_name", "sender_name"].find((x) => cols.has(x)), toName = ["to_name", "recipient_name", "receiver_name"].find((x) => cols.has(x));
      const note = ["note", "message"].find((x) => cols.has(x)), at = cols.has("created_at") ? "created_at" : null;
      const rows = await sql.query(`SELECT ${cols.has("id") ? "id" : "NULL"} AS id, ${at || "NULL"} AS at, ${from} AS a, ${to} AS b, ${fromName || "NULL"} AS an, ${toName || "NULL"} AS bn, ${amount} AS cents, ${note || "NULL"} AS note FROM biz_tips WHERE ${from} = $1 OR ${to} = $1 ORDER BY 1 DESC LIMIT ${cap}`, [who.xuid]);
      return rows.map((r) => [r.id, r.at, r.a === who.xuid ? "given" : "received", r.a === who.xuid ? r.bn : r.an, r.cents, r.note]);
    } },
  trades: { label: "Share trades", cols: ["id", "date", "ticker", "company", "side", "shares", "cents", "price_after"],
    async rows(sql, who) {
      const rows = await sql`SELECT t.id, t.created_at, c.ticker, c.name, t.side, t.shares, t.cents, t.price_after FROM stock_trades t JOIN companies c ON c.id = t.company_id WHERE t.xuid = ${who.xuid}::text ORDER BY t.id DESC LIMIT ${cap}::int`;
      return rows.map((r) => [r.id, r.created_at, r.ticker, r.name, r.side, r.shares, r.cents, r.price_after]);
    } },
};
// a cell that starts with = + - @ would run as a formula in a spreadsheet: put a ' in front
const cell = (v) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (cols, rows) => [cols.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\r\n") + "\r\n";

// GET /api/biz/export  -> what can be exported, and how many exports are left this hour
async function exportList(request, env) {
  const { sql, who } = await auth(request, env);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_export_log WHERE user_id = ${who.user.id}::bigint AND created_at > now() - interval '1 hour'`;
  return json({ ok: true, kinds: Object.entries(EXPORTS).map(([k, v]) => ({ kind: k, label: v.label })), left: Math.max(0, EXPORT_PER_HOUR - Number(n)), perHour: EXPORT_PER_HOUR, cap: EXPORT_CAP });
}
// GET /api/biz/export/:kind?format=csv|json
async function exportRun(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  const def = EXPORTS[params.kind];
  if (!def || !Object.prototype.hasOwnProperty.call(EXPORTS, params.kind)) throw new HttpError(404, "I don't know that export.");
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  // take one of this hour's five downloads (one statement, so five at once can't all pass)
  const slot = await sql`INSERT INTO biz_export_log (user_id, kind) SELECT ${who.user.id}::bigint, ${params.kind}::text WHERE (SELECT count(*) FROM biz_export_log WHERE user_id = ${who.user.id}::bigint AND created_at > now() - interval '1 hour') < ${EXPORT_PER_HOUR}::int RETURNING id`;
  if (!slot.length) throw new HttpError(429, `You can export ${EXPORT_PER_HOUR} times an hour. Try again a little later.`);
  let rows;
  try { rows = await def.rows(sql, who); }
  catch (e) { await sql`DELETE FROM biz_export_log WHERE id = ${Number(slot[0].id)}::bigint`.catch(() => {}); throw e; }
  const truncated = rows.length > EXPORT_CAP;
  if (truncated) rows = rows.slice(0, EXPORT_CAP);
  const stamp = new Date().toISOString().slice(0, 10);
  const headers = { "Content-Disposition": `attachment; filename="galaxy-business-${params.kind}-${stamp}.${format}"`, "X-Export-Rows": String(rows.length), "X-Export-Truncated": truncated ? "yes" : "no" };
  if (format === "json") {
    const objects = rows.map((r) => Object.fromEntries(def.cols.map((c, i) => [c, r[i] instanceof Date ? r[i].toISOString() : r[i] ?? null])));
    return json({ ok: true, kind: params.kind, exportedAt: new Date().toISOString(), rowCount: rows.length, truncated, rows: objects }, 200, headers);
  }
  return new Response(toCsv(def.cols, rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}

// =====================================================================================================================
// 9. GOAL STREAKS
// =====================================================================================================================
export const HABITS = {
  sold: { label: "Sold something this week", hint: "Make at least one paid sale." },
  replied: { label: "Replied to every proposal", hint: "No proposal on your projects waits more than 2 days for an answer." },
  posted: { label: "Posted in Showcase", hint: "Share one new post." },
};
const weekOf = (d) => dayStr(weekStart(d));
const prevWeekOf = (w) => dayStr(new Date(new Date(`${w}T00:00:00Z`).getTime() - 7 * DAY));
// A week was achieved: the streak grows if last week was achieved too, otherwise it starts again at 1.
export function creditWeek(s, thisWeek) {
  if (s.last_week && isoDay(s.last_week) === thisWeek) return { ...s };
  const consecutive = s.last_week && isoDay(s.last_week) === prevWeekOf(thisWeek);
  const current = consecutive ? Number(s.current) + 1 : 1;
  return { ...s, current, best: Math.max(Number(s.best), current), last_week: thisWeek };
}
// A whole week went by without it: the streak is over.
export function decayStreak(s, thisWeek) {
  if (Number(s.current) > 0 && (!s.last_week || isoDay(s.last_week) < prevWeekOf(thisWeek))) return { ...s, current: 0 };
  return { ...s };
}
// Sunday evening (UTC) and the streak is alive but this week isn't done yet
export function atRisk(s, thisWeek, now = new Date()) {
  const day = now.getUTCDay(), hour = now.getUTCHours();
  return Number(s.current) > 0 && s.last_week && isoDay(s.last_week) === prevWeekOf(thisWeek) && (day === 0 ? hour >= 12 : false);
}

async function achieved(sql, xuid, habit, ws) {
  const s = new Date(`${ws}T00:00:00Z`).toISOString(), e = new Date(new Date(`${ws}T00:00:00Z`).getTime() + 7 * DAY).toISOString();
  try {
    if (habit === "sold") {
      if (!(await hasTable(sql, "biz_sales"))) return null;
      const ids = await financeCompanyIds(sql, xuid);
      const [r] = await sql`SELECT count(*)::int AS n FROM biz_sales WHERE (seller_xuid = ${xuid}::text OR company_id = ANY(${ids}::bigint[])) AND paid_at >= ${s}::timestamptz AND paid_at < ${e}::timestamptz AND refunded_at IS NULL`;
      return Number(r.n) > 0;
    }
    if (habit === "posted") {
      if (!(await hasTable(sql, "biz_posts"))) return null;
      const [r] = await sql`SELECT count(*)::int AS n FROM biz_posts WHERE xuid = ${xuid}::text AND status = 'live' AND created_at >= ${s}::timestamptz AND created_at < ${e}::timestamptz`;
      return Number(r.n) > 0;
    }
    if (habit === "replied") {
      const pc = await columnsOf(sql, "biz_gig_proposals"), pj = await columnsOf(sql, "biz_projects");
      if (!pc || !pj || !pc.has("project_id") || !pc.has("status") || !pc.has("freelancer_xuid") || !pj.has("client_xuid")) return null;
      const [r] = await sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE p.status = 'sent' AND p.created_at < now() - interval '2 days')::int AS waiting
                              FROM biz_gig_proposals p JOIN biz_projects j ON j.id = p.project_id WHERE j.client_xuid = ${xuid}::text`;
      return Number(r.total) > 0 && Number(r.waiting) === 0;
    }
  } catch (e) { console.error("streak check failed", habit, e); }
  return null;
}
// Brings one member's streaks up to date (credits this week if done, ends streaks that missed a week). Returns the habit rows.
export async function settleStreaks(sql, xuid, now = new Date()) {
  const thisWeek = weekOf(now);
  await sql`INSERT INTO biz_streaks (xuid, habit) SELECT ${xuid}::text, h FROM unnest(${Object.keys(HABITS)}::text[]) AS h ON CONFLICT DO NOTHING`;
  const rows = await sql`SELECT xuid, habit, enabled, current, best, last_week::text AS last_week, warned_week::text AS warned_week FROM biz_streaks WHERE xuid = ${xuid}::text`;
  const out = [];
  for (const r of rows.filter((x) => HABITS[x.habit])) {
    let s = decayStreak(r, thisWeek);
    let done = null;
    if (r.enabled) {
      done = await achieved(sql, xuid, r.habit, thisWeek);
      if (done) s = creditWeek(s, thisWeek);
    }
    if (Number(s.current) !== Number(r.current) || Number(s.best) !== Number(r.best) || (s.last_week && isoDay(s.last_week)) !== (r.last_week ? isoDay(r.last_week) : null)) {
      await sql`UPDATE biz_streaks SET current = ${Number(s.current)}::int, best = ${Number(s.best)}::int, last_week = ${s.last_week ? isoDay(s.last_week) : null}::date, updated_at = now() WHERE xuid = ${xuid}::text AND habit = ${r.habit}::text`;
    }
    out.push({ habit: r.habit, enabled: Boolean(r.enabled), current: Number(s.current), best: Number(s.best), doneThisWeek: done, label: HABITS[r.habit].label, hint: HABITS[r.habit].hint, atRisk: Boolean(r.enabled && !done && atRisk(s, thisWeek, now)) });
  }
  return out.sort((a, b) => Object.keys(HABITS).indexOf(a.habit) - Object.keys(HABITS).indexOf(b.habit));
}
async function streaksGet(request, env) {
  const { sql, who } = await auth(request, env);
  await rateLimit(env, "POLL_LIMITER", `bzstreak:${who.user.id}`);
  const habits = await settleStreaks(sql, who.xuid);
  return json({ ok: true, habits, week: weekOf(new Date()) });
}
async function streaksToggle(request, env, ctx, url, params) {
  const { sql, who } = await auth(request, env);
  if (!HABITS[params.habit]) throw new HttpError(404, "I don't know that habit.");
  const b = await readJson(request);
  const on = b.enabled !== false;
  await sql`INSERT INTO biz_streaks (xuid, habit, enabled) VALUES (${who.xuid}::text, ${params.habit}::text, ${on}::boolean) ON CONFLICT (xuid, habit) DO UPDATE SET enabled = EXCLUDED.enabled`;
  return json({ ok: true, enabled: on, message: on ? "Tracking this habit." : "Not tracking this habit." });
}

// =====================================================================================================================
// the 5-minute job
// =====================================================================================================================
async function due(sql, key, everyMs) {
  const rows = await sql`INSERT INTO biz_social_state (key, value, updated_at) VALUES (${key}::text, '1', now())
                          ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE biz_social_state.updated_at < now() - (${Math.round(everyMs / 1000)}::int * interval '1 second') RETURNING key`;
  return rows.length > 0;
}
export async function cron(env) {
  const sql = getDb(env);
  const now = new Date();
  // chat older than 90 days goes (pinned messages stay; a thread stays while it has newer replies)
  if (await due(sql, "chat-retention", 6 * 3600e3)) {
    try { await chatRetention(sql); } catch (e) { console.error("chat retention failed", e); }
  }
  // last week's report cards (a few companies per run, resumable)
  try { await reportRun(env, sql, now); } catch (e) { console.error("report cards failed", e); }
  // streaks: ended ones reset, and a gentle nudge on Sunday evening when one is about to break
  if (await due(sql, "streaks", 30 * 60e3)) {
    try { await streakRun(env, sql, now); } catch (e) { console.error("streak job failed", e); }
  }
  // old export log rows
  if (await due(sql, "export-log-cleanup", 24 * 3600e3)) await sql`DELETE FROM biz_export_log WHERE created_at < now() - interval '2 days'`.catch(() => {});
}
export async function chatRetention(sql, days = CHAT_KEEP_DAYS) {
  await sql`DELETE FROM biz_chat_messages WHERE id IN (SELECT id FROM biz_chat_messages WHERE parent_id IS NOT NULL AND created_at < now() - (${days}::int * interval '1 day') LIMIT 5000)`;
  await sql`DELETE FROM biz_chat_messages WHERE id IN (SELECT m.id FROM biz_chat_messages m WHERE m.parent_id IS NULL AND m.pinned_at IS NULL AND m.created_at < now() - (${days}::int * interval '1 day')
                                                         AND NOT EXISTS (SELECT 1 FROM biz_chat_messages r WHERE r.parent_id = m.id) LIMIT 5000)`;
}
export async function reportRun(env, sql, now) {
  const w = lastFullWeek(now);
  const key = `report:${w.from}`;
  const [done] = await sql`SELECT 1 AS ok FROM biz_social_state WHERE key = ${key}::text AND value = 'done'`;
  if (done) return;
  const batch = await sql`SELECT c.* FROM companies c WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND c.created_at < ${w.end.toISOString()}::timestamptz
                             AND NOT EXISTS (SELECT 1 FROM biz_report_cards r WHERE r.company_id = c.id AND r.week = ${w.from}::date) ORDER BY c.id LIMIT 25`;
  for (const c of batch) {
    try { await reportFor(sql, c, w); } catch (e) { console.error("report card failed", c.id, e); }
  }
  if (batch.length < 25) {
    await sql`INSERT INTO biz_social_state (key, value) VALUES (${key}::text, 'done') ON CONFLICT (key) DO UPDATE SET value = 'done', updated_at = now()`;
  }
  // tell each Founder once (the update claims the row, so a second run can't send it twice)
  const fresh = await sql`UPDATE biz_report_cards SET notified = true WHERE id IN (SELECT r.id FROM biz_report_cards r WHERE r.week = ${w.from}::date AND NOT r.notified AND (r.data->>'hadActivity')::boolean LIMIT 100) AND NOT notified RETURNING company_id, data`;
  for (const r of fresh) {
    const [c] = await sql`SELECT id, name, owner_xuid FROM companies WHERE id = ${Number(r.company_id)}::bigint AND status = 'active'`;
    if (c) await tell(env, sql, [c.owner_xuid], `${c.name}: your weekly report card`, reportSummary(c, r.data || {}), `bz-report-${c.id}-${w.from}`, `/biz/#/c/${c.id}`);
  }
  if (!batch.length) await sql`UPDATE biz_report_cards SET notified = true WHERE week = ${w.from}::date AND NOT notified`;
}
export async function streakRun(env, sql, now) {
  const thisWeek = weekOf(now);
  // a week went by: streaks that missed it are over
  await sql`UPDATE biz_streaks SET current = 0, updated_at = now() WHERE current > 0 AND (last_week IS NULL OR last_week < ${prevWeekOf(thisWeek)}::date)`;
  if (now.getUTCDay() !== 0 || now.getUTCHours() < 12) return;
  const rows = await sql`SELECT xuid, habit, enabled, current, best, last_week::text AS last_week, warned_week::text AS warned_week FROM biz_streaks WHERE enabled AND current > 0 AND last_week = ${prevWeekOf(thisWeek)}::date AND (warned_week IS NULL OR warned_week < ${thisWeek}::date) ORDER BY xuid LIMIT 200`;
  for (const r of rows) {
    const done = await achieved(sql, r.xuid, r.habit, thisWeek);
    if (done) {   // they did it after all: count it now
      const s = creditWeek(r, thisWeek);
      await sql`UPDATE biz_streaks SET current = ${s.current}::int, best = ${s.best}::int, last_week = ${thisWeek}::date, updated_at = now() WHERE xuid = ${r.xuid}::text AND habit = ${r.habit}::text`;
      continue;
    }
    if (done === null) continue;   // can't tell: say nothing
    const claimed = await sql`UPDATE biz_streaks SET warned_week = ${thisWeek}::date WHERE xuid = ${r.xuid}::text AND habit = ${r.habit}::text AND (warned_week IS NULL OR warned_week < ${thisWeek}::date) RETURNING xuid`;
    if (claimed.length) await tell(env, sql, [r.xuid], "Your streak is about to break", `"${HABITS[r.habit].label}" is at ${r.current} week${Number(r.current) === 1 ? "" : "s"}. There's still time today to keep it going.`, `bz-streak-${r.habit}-${thisWeek}`, "/biz/");
  }
}

// =====================================================================================================================
export const routes = [
  ["GET", "/api/biz/lists", listsHome],
  ["POST", "/api/biz/lists", listCreate],
  ["GET", "/api/biz/lists/feed", listsFeed],
  ["POST", "/api/biz/lists/feed/seen", listsFeedSeen],
  ["GET", "/api/biz/lists/containing", listsContaining],
  ["GET", "/api/biz/lists/:id", listView],
  ["POST", "/api/biz/lists/:id", listUpdate],
  ["POST", "/api/biz/lists/:id/delete", listDelete],
  ["POST", "/api/biz/lists/:id/items", listAdd],
  ["POST", "/api/biz/lists/:id/items/remove", listRemove],
  ["POST", "/api/biz/lists/:id/follow", listFollow],
  ["GET", "/api/biz/similar", similarRoute],
  ["GET", "/api/biz/quick", quickRoute],
  ["GET", "/api/biz/templates", tplList],
  ["POST", "/api/biz/templates", tplSave],
  ["POST", "/api/biz/templates/:id/delete", tplDelete],
  ["GET", "/api/biz/contracts", contractsMine],
  ["GET", "/api/biz/contracts/gig/:gigId", contractForGig],
  ["POST", "/api/biz/contracts/gig/:gigId", contractPropose],
  ["GET", "/api/biz/contracts/:id", contractView],
  ["POST", "/api/biz/contracts/:id/accept", contractAccept],
  ["GET", "/api/biz/contracts/:id/print", contractPrint],
  ["GET", "/api/biz/chat/unread", chatUnreadAll],
  ["GET", "/api/biz/chat/:id", chatHome],
  ["POST", "/api/biz/chat/:id/channels", chatChannelNew],
  ["POST", "/api/biz/chat/:id/channels/:cid/archive", chatChannelArchive],
  ["GET", "/api/biz/chat/:id/channels/:cid/messages", chatMessages],
  ["POST", "/api/biz/chat/:id/channels/:cid/messages", chatPost],
  ["POST", "/api/biz/chat/:id/channels/:cid/read", chatRead],
  ["POST", "/api/biz/chat/:id/channels/:cid/mute", chatMute],
  ["POST", "/api/biz/chat/:id/messages/:mid/react", chatReact],
  ["POST", "/api/biz/chat/:id/messages/:mid/pin", chatPin],
  ["POST", "/api/biz/chat/:id/messages/:mid/delete", chatDelete],
  ["GET", "/api/biz/report/:companyId/latest", reportLatest],
  ["POST", "/api/biz/report/:companyId/share", reportShare],
  ["GET", "/api/biz/report-page/:token", reportPage],
  ["GET", "/biz-report/:token", reportPage],
  ["GET", "/api/biz/export", exportList],
  ["GET", "/api/biz/export/:kind", exportRun],
  ["GET", "/api/biz/streaks", streaksGet],
  ["POST", "/api/biz/streaks/:habit", streaksToggle],
];
