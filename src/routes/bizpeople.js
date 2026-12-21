// Galaxy Business people: the professional profile every player has (like LinkedIn), the people directory, suggestions and
// "My network" (who you follow and who follows you). Read-only here: the intro is saved through /api/biz/talent/me
// (biz_talent), follows go through /api/biz/showcase/follow (biz_follows) and posts through /api/biz/showcase.
// Experience is never typed in: it comes from the real companies a player founded, co-founded or works at.
import { getDb } from "../lib/db.js";
import { json, HttpError } from "../lib/http.js";
import { me } from "./stocks.js";
import { headUrlFor } from "./heads.js";

const picUrl = (id) => (id ? `/api/biz/images/${Number(id)}` : null);
const xuidOf = (v) => String(v || "").trim().slice(0, 40);

// the best line under a name: their own headline, else their top job
export function headlineFor(t, jobs) {
  if (t?.headline) return t.headline;
  const top = (jobs || [])[0];
  if (!top) return "GalaxySMP player";
  return `${top.title} at ${top.company.name}`;
}

// every job a player has: Founder, Co-Founder or an employee title (newest first, founders first)
async function jobsOf(sql, xuids) {
  if (!xuids.length) return new Map();
  const rows = await sql`
    SELECT x.xuid, x.title, x.since, x.rank, c.id, c.name, c.ticker, c.emoji, c.logo, c.industry, c.tagline FROM (
      SELECT owner_xuid AS xuid, 'Founder' AS title, created_at AS since, 0 AS rank, id AS cid FROM companies WHERE owner_xuid = ANY(${xuids}::text[])
      UNION ALL SELECT xuid, 'Co-Founder', created_at, 1, company_id FROM company_members WHERE role = 'cofounder' AND xuid = ANY(${xuids}::text[])
      UNION ALL SELECT xuid, COALESCE(NULLIF(title, ''), 'Employee'), hired_at, 2, company_id FROM company_employees WHERE xuid = ANY(${xuids}::text[])
    ) x JOIN companies c ON c.id = x.cid
    WHERE c.status = 'active' AND c.visibility = 'public'
    ORDER BY x.rank, x.since DESC NULLS LAST`;
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.xuid)) out.set(r.xuid, []);
    out.get(r.xuid).push({ title: r.title, since: r.since, company: { id: Number(r.id), name: r.name, ticker: r.ticker, emoji: r.emoji || "", logo: r.logo || "", industry: r.industry || "", tagline: r.tagline || "" } });
  }
  return out;
}

// the small card used in lists (search, suggestions, followers)
async function cards(sql, rows, viewerXuid) {
  const xs = rows.map((r) => r.xuid);
  if (!xs.length) return [];
  const [jobs, talent, fol] = await Promise.all([
    jobsOf(sql, xs),
    sql`SELECT xuid, headline, avatar_image, available, hidden FROM biz_talent WHERE xuid = ANY(${xs}::text[])`,
    sql`SELECT target FROM biz_follows WHERE follower_xuid = ${viewerXuid || ""}::text AND kind = 'member' AND target = ANY(${xs}::text[])`,
  ]);
  const t = new Map(talent.filter((r) => !r.hidden).map((r) => [r.xuid, r]));
  const following = new Set(fol.map((r) => r.target));
  return rows.map((r) => ({
    xuid: r.xuid, name: r.gamertag, head: headUrlFor(r), avatar: picUrl(t.get(r.xuid)?.avatar_image),
    headline: headlineFor(t.get(r.xuid), jobs.get(r.xuid)), openToWork: Boolean(t.get(r.xuid)?.available),
    following: following.has(r.xuid), me: r.xuid === viewerXuid, why: r.why || "",
  }));
}

// GET /api/biz/people/me: the mini profile card on Home
export async function myCard(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, name: who.name });
  const [[p], [t], jobs, [n]] = await Promise.all([
    sql`SELECT xuid, gamertag, head_at, gamerpic_at FROM players WHERE xuid = ${who.xuid}`,
    sql`SELECT headline, avatar_image, banner_image, about, skills FROM biz_talent WHERE xuid = ${who.xuid}`,
    jobsOf(sql, [who.xuid]),
    sql`SELECT (SELECT count(*) FROM biz_follows WHERE kind = 'member' AND target = ${who.xuid})::int AS followers,
               (SELECT count(*) FROM biz_follows WHERE follower_xuid = ${who.xuid})::int AS following,
               (SELECT count(*) FROM biz_posts WHERE xuid = ${who.xuid} AND status = 'live')::int AS posts`,
  ]);
  const mine = jobs.get(who.xuid) || [];
  const steps = [[Boolean(t?.headline), "Add a headline"], [(t?.about || "").length >= 40, "Write your About"], [(t?.skills || []).length >= 3, "Add 3 skills"],
    [Boolean(t?.avatar_image), "Add a profile photo"], [mine.length > 0, "Join or start a company"], [n.posts > 0, "Share your first post"]];
  return json({ ok: true, linked: true, xuid: who.xuid, name: p?.gamertag || who.name, head: headUrlFor(p), avatar: picUrl(t?.avatar_image), banner: picUrl(t?.banner_image),
    headline: headlineFor(t, mine), followers: n.followers, following: n.following, posts: n.posts, jobs: mine.slice(0, 6),
    strength: Math.round((steps.filter((s) => s[0]).length / steps.length) * 100), nextStep: (steps.find((s) => !s[0]) || [])[1] || "" });
}

// GET /api/biz/people/:xuid: a full profile
export async function profile(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const x = xuidOf(params.xuid);
  const [p] = await sql`SELECT xuid, gamertag, first_seen, last_seen, head_at, gamerpic_at, playtime_s FROM players WHERE xuid = ${x}`;
  if (!p) throw new HttpError(404, "We couldn't find that person.");
  const own = who.xuid === p.xuid;
  const [[t], jobs, [n], [f], posts] = await Promise.all([
    sql`SELECT * FROM biz_talent WHERE xuid = ${x}`,
    jobsOf(sql, [x]),
    sql`SELECT (SELECT count(*) FROM biz_follows WHERE kind = 'member' AND target = ${x})::int AS followers,
               (SELECT count(*) FROM biz_follows WHERE follower_xuid = ${x})::int AS following,
               (SELECT count(*) FROM biz_posts WHERE xuid = ${x} AND status = 'live')::int AS posts`,
    sql`SELECT EXISTS (SELECT 1 FROM biz_follows WHERE follower_xuid = ${who.xuid || ""}::text AND kind = 'member' AND target = ${x}) AS f`,
    sql`SELECT id, kind, title, caption, images, hearts, comments, created_at FROM biz_posts WHERE xuid = ${x} AND status = 'live' ORDER BY id DESC LIMIT 3`,
  ]);
  const shown = t && (!t.hidden || own);
  const mine = jobs.get(x) || [];
  // people who share a company with them (coworkers), a few
  const ids = mine.map((j) => j.company.id);
  const coRows = ids.length ? await sql`
    SELECT DISTINCT p.xuid, p.gamertag, p.head_at, p.gamerpic_at FROM players p
     WHERE p.xuid <> ${x} AND (p.xuid IN (SELECT owner_xuid FROM companies WHERE id = ANY(${ids}::bigint[]))
        OR p.xuid IN (SELECT xuid FROM company_members WHERE company_id = ANY(${ids}::bigint[]))
        OR p.xuid IN (SELECT xuid FROM company_employees WHERE company_id = ANY(${ids}::bigint[])))
     LIMIT 6` : [];
  return json({ ok: true, own, linked: Boolean(who.xuid), following: Boolean(f.f),
    person: {
      xuid: p.xuid, name: p.gamertag, head: headUrlFor(p), avatar: shown ? picUrl(t.avatar_image) : null, banner: shown ? picUrl(t.banner_image) : null,
      headline: headlineFor(shown ? t : null, mine), about: shown ? t.about || "" : "", skills: shown ? t.skills || [] : [], location: shown ? t.location || "" : "",
      languages: shown ? t.languages || "" : "", openToWork: Boolean(shown && t.available), status: shown ? t.status_text || "" : "",
      hasIntro: Boolean(t?.headline), memberSince: p.first_seen, lastSeen: p.last_seen, hours: Math.floor(Number(p.playtime_s || 0) / 3600),
      followers: n.followers, following: n.following, posts: n.posts,
    },
    experience: mine,
    activity: posts.map((r) => ({ id: Number(r.id), kind: r.kind, title: r.title, caption: String(r.caption || "").slice(0, 200), cover: (r.images || [])[0] ? picUrl(r.images[0].id) : null,
      hearts: Number(r.hearts), comments: Number(r.comments), createdAt: new Date(r.created_at).toISOString() })),
    coworkers: await cards(sql, coRows, who.xuid),
  });
}

// GET /api/biz/people?q=  search by name, headline or skill
export async function search(request, env, ctx, url) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 40);
  if (q.length < 2) return json({ ok: true, people: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await sql`
    SELECT p.xuid, p.gamertag, p.head_at, p.gamerpic_at FROM players p LEFT JOIN biz_talent t ON t.xuid = p.xuid AND NOT t.hidden
     WHERE p.gamertag ILIKE ${like} OR t.headline ILIKE ${like} OR array_to_string(t.skills, ' ') ILIKE ${like}
     ORDER BY (lower(p.gamertag) = lower(${q})) DESC, (p.gamertag ILIKE ${q + "%"}) DESC, p.last_seen DESC NULLS LAST LIMIT 30`;
  return json({ ok: true, people: await cards(sql, rows, who.xuid) });
}

// GET /api/biz/people/suggest: people you may know (coworkers, people your follows follow, active players with a profile)
export async function suggest(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const x = who.xuid || "";
  const rows = await sql`
    WITH mycos AS (
      SELECT id FROM companies WHERE owner_xuid = ${x} AND status = 'active'
      UNION SELECT company_id FROM company_members WHERE xuid = ${x}
      UNION SELECT company_id FROM company_employees WHERE xuid = ${x}),
    followed AS (SELECT target FROM biz_follows WHERE follower_xuid = ${x} AND kind = 'member'),
    cand AS (
      SELECT owner_xuid AS xuid, 3 AS score, 'Works with you' AS why FROM companies WHERE id IN (SELECT id FROM mycos)
      UNION ALL SELECT xuid, 3, 'Works with you' FROM company_members WHERE company_id IN (SELECT id FROM mycos)
      UNION ALL SELECT xuid, 3, 'Works with you' FROM company_employees WHERE company_id IN (SELECT id FROM mycos)
      UNION ALL SELECT f.target, 2, 'Followed by people you follow' FROM biz_follows f WHERE f.kind = 'member' AND f.follower_xuid IN (SELECT target FROM followed)
      UNION ALL SELECT t.xuid, 1, 'Has a business profile' FROM biz_talent t WHERE t.headline <> '' AND NOT t.hidden
      UNION ALL SELECT c.owner_xuid, 1, 'Runs a company' FROM companies c WHERE c.status = 'active' AND c.visibility = 'public'
      UNION ALL SELECT p.xuid, 0, 'Active on the server' FROM players p WHERE p.last_seen > now() - interval '14 days')
    SELECT p.xuid, p.gamertag, p.head_at, p.gamerpic_at, (array_agg(c.why ORDER BY c.score DESC))[1] AS why, sum(c.score) AS score
      FROM cand c JOIN players p ON p.xuid = c.xuid
     WHERE c.xuid IS NOT NULL AND c.xuid <> ${x} AND c.xuid NOT IN (SELECT target FROM followed)
     GROUP BY p.xuid, p.gamertag, p.head_at, p.gamerpic_at, p.last_seen
     ORDER BY score DESC, p.last_seen DESC NULLS LAST LIMIT 12`;
  return json({ ok: true, people: await cards(sql, rows, who.xuid) });
}

// GET /api/biz/network: people and companies you follow, and your followers
export async function network(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, following: [], followers: [], companies: [] });
  const [fing, fers, cos] = await Promise.all([
    sql`SELECT p.xuid, p.gamertag, p.head_at, p.gamerpic_at FROM biz_follows f JOIN players p ON p.xuid = f.target WHERE f.follower_xuid = ${who.xuid} AND f.kind = 'member' ORDER BY f.created_at DESC LIMIT 200`,
    sql`SELECT p.xuid, p.gamertag, p.head_at, p.gamerpic_at FROM biz_follows f JOIN players p ON p.xuid = f.follower_xuid WHERE f.target = ${who.xuid} AND f.kind = 'member' ORDER BY f.created_at DESC LIMIT 200`,
    sql`SELECT c.id, c.name, c.ticker, c.emoji, c.logo, c.tagline, c.industry FROM biz_follows f JOIN companies c ON c.id::text = f.target WHERE f.follower_xuid = ${who.xuid} AND f.kind = 'company' AND c.status = 'active' ORDER BY f.created_at DESC LIMIT 200`,
  ]);
  return json({ ok: true, linked: true, following: await cards(sql, fing, who.xuid), followers: await cards(sql, fers, who.xuid),
    companies: cos.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "", logo: c.logo || "", tagline: c.tagline || "", industry: c.industry || "" })) });
}

export const routes = [
  ["GET", "/api/biz/people", search],
  ["GET", "/api/biz/people/me", myCard],
  ["GET", "/api/biz/people/suggest", suggest],
  ["GET", "/api/biz/people/:xuid", profile],
  ["GET", "/api/biz/network", network],
];
