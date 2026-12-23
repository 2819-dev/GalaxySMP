// Galaxy Business people: the professional profile every player has (like LinkedIn), the people directory, suggestions and
// "My network" (who you follow and who follows you). Read-only here: the intro is saved through /api/biz/talent/me
// (biz_talent), follows go through /api/biz/showcase/follow (biz_follows) and posts through /api/biz/showcase.
// Experience is never typed in: it comes from the real companies a player founded, co-founded or works at.
// The profile picture and banner are always the player's GalaxySMP ones (Account > Profile on galaxymc.us), so the two never differ.
// Also here: skill endorsements, recommendations and "who viewed your profile" (with private browsing).
import { getDb } from "../lib/db.js";
import { json, HttpError, readJson } from "../lib/http.js";
import { me } from "./stocks.js";
import { headUrlFor } from "./heads.js";
import { bannerUrl } from "./uploads.js";
import { notify } from "./notify.js";
import { checkMessage, compileWordList } from "../lib/filter.js";

const picUrl = (id) => (id ? `/api/biz/images/${Number(id)}` : null);
const xuidOf = (v) => String(v || "").trim().slice(0, 40);

// the GalaxySMP website side of a player: their site account (banner, bio). One row per xuid.
async function siteOf(sql, xuids) {
  if (!xuids.length) return new Map();
  const rows = await sql`SELECT DISTINCT ON (p.xuid) p.xuid, u.id, u.banner_at, (u.banner IS NOT NULL) AS has_banner, u.bio
                           FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${xuids}::text[]) ORDER BY p.xuid, u.id`;
  return new Map(rows.map((r) => [r.xuid, { userId: Number(r.id), banner: bannerUrl(r), bio: r.bio || "" }]));
}
const userIdOf = async (sql, xuid) => (await siteOf(sql, [xuid])).get(xuid)?.userId || 0;

// Tell somebody in the Business app (best effort: a failed push never breaks what already happened).
async function tell(env, userId, title, body, tag, url) {
  try { if (userId > 0) await notify(env, [userId], "business", { title, body, url, tag }); } catch (e) { console.error("people notify failed", e?.message || e); }
}

// people-facing text gets the same safety checks as the community (no bad words, phone numbers or addresses)
async function cleanText(sql, v, max, label) {
  const compiled = compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`);
  const t = String(v ?? "").replace(/\r\n?/g, "\n").trim();
  if (!t) throw new HttpError(400, `${label}: write something.`);
  const r = checkMessage(t, compiled, { maxLength: Math.max(max, 501) });
  if (!r.ok) throw new HttpError(400, `${label}: ${r.message || "that isn't allowed."}`);
  if (r.text.length > max) throw new HttpError(400, `${label}: at most ${max} characters.`);
  return r.text;
}
const SKILL_KEY = (s) => String(s || "").trim().toLowerCase().slice(0, 40);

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
    xuid: r.xuid, name: r.gamertag, head: headUrlFor(r), avatar: null,
    headline: headlineFor(t.get(r.xuid), jobs.get(r.xuid)), openToWork: Boolean(t.get(r.xuid)?.available),
    following: following.has(r.xuid), me: r.xuid === viewerXuid, why: r.why || "",
  }));
}

// GET /api/biz/people/me: the mini profile card on Home
export async function myCard(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false, name: who.name });
  const [[p], [t], jobs, [n], site] = await Promise.all([
    sql`SELECT xuid, gamertag, head_at, gamerpic_at FROM players WHERE xuid = ${who.xuid}`,
    sql`SELECT headline, avatar_image, banner_image, about, skills FROM biz_talent WHERE xuid = ${who.xuid}`,
    jobsOf(sql, [who.xuid]),
    sql`SELECT (SELECT count(*) FROM biz_follows WHERE kind = 'member' AND target = ${who.xuid})::int AS followers,
               (SELECT count(*) FROM biz_follows WHERE follower_xuid = ${who.xuid})::int AS following,
               (SELECT count(*) FROM biz_posts WHERE xuid = ${who.xuid} AND status = 'live')::int AS posts,
               (SELECT count(*) FROM biz_profile_views WHERE target_xuid = ${who.xuid} AND day > current_date - 30)::int AS views,
               (SELECT count(*) FROM biz_recommendations WHERE target_xuid = ${who.xuid} AND NOT hidden)::int AS recs`,
    siteOf(sql, [who.xuid]),
  ]);
  const mine = jobs.get(who.xuid) || [];
  const s = site.get(who.xuid) || {};
  const about = t?.about || s.bio || "";
  const steps = [[Boolean(t?.headline), "Add a headline"], [about.length >= 40, "Write your About"], [(t?.skills || []).length >= 3, "Add 3 skills"],
    [mine.length > 0, "Join or start a company"], [n.posts > 0, "Share your first post"], [n.following >= 3, "Follow 3 people"]];
  return json({ ok: true, linked: true, xuid: who.xuid, name: p?.gamertag || who.name, head: headUrlFor(p), avatar: null, banner: s.banner || null,
    headline: headlineFor(t, mine), followers: n.followers, following: n.following, posts: n.posts, views: n.views, recommendations: n.recs, jobs: mine.slice(0, 6),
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
  const [[t], jobs, [n], [f], posts, site, ends, recs, [hiring]] = await Promise.all([
    sql`SELECT * FROM biz_talent WHERE xuid = ${x}`,
    jobsOf(sql, [x]),
    sql`SELECT (SELECT count(*) FROM biz_follows WHERE kind = 'member' AND target = ${x})::int AS followers,
               (SELECT count(*) FROM biz_follows WHERE follower_xuid = ${x})::int AS following,
               (SELECT count(*) FROM biz_posts WHERE xuid = ${x} AND status = 'live')::int AS posts`,
    sql`SELECT EXISTS (SELECT 1 FROM biz_follows WHERE follower_xuid = ${who.xuid || ""}::text AND kind = 'member' AND target = ${x}) AS f`,
    sql`SELECT id, kind, title, caption, images, hearts, comments, created_at FROM biz_posts WHERE xuid = ${x} AND status = 'live' ORDER BY id DESC LIMIT 3`,
    siteOf(sql, [x]),
    sql`SELECT skill, count(*)::int AS n, bool_or(endorser_xuid = ${who.xuid || ""}::text) AS mine FROM biz_endorsements WHERE target_xuid = ${x} GROUP BY skill`,
    sql`SELECT r.id, r.author_xuid, r.relation, r.body, r.hidden, r.created_at, p.gamertag, p.head_at, p.gamerpic_at FROM biz_recommendations r JOIN players p ON p.xuid = r.author_xuid
         WHERE r.target_xuid = ${x} AND (NOT r.hidden OR ${own}::boolean) ORDER BY r.hidden, r.created_at DESC LIMIT 30`,
    sql`SELECT count(*)::int AS n FROM company_jobs j JOIN companies c ON c.id = j.company_id
         WHERE j.open AND c.owner_xuid = ${x} AND c.status = 'active' AND c.frozen_at IS NULL AND c.visibility = 'public'`,
  ]);
  // count the visit once a day (never your own; private browsers are counted but not named)
  if (who.xuid && !own) {
    try { await sql`INSERT INTO biz_profile_views (target_xuid, viewer_xuid) VALUES (${x}, ${who.xuid}) ON CONFLICT (target_xuid, viewer_xuid, day) DO UPDATE SET at = now()`; } catch { /* never block a profile */ }
  }
  const shown = t && (!t.hidden || own);
  const s = site.get(x) || {};
  const endorsed = new Map(ends.map((e) => [e.skill, { count: e.n, mine: Boolean(e.mine) }]));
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
      xuid: p.xuid, name: p.gamertag, head: headUrlFor(p), avatar: null, banner: s.banner || null,
      headline: headlineFor(shown ? t : null, mine), about: (shown ? t.about : "") || s.bio || "", skills: shown ? t.skills || [] : [],
      endorsements: shown ? (t.skills || []).map((k) => ({ skill: k, ...(endorsed.get(SKILL_KEY(k)) || { count: 0, mine: false }) })) : [],
      hiring: Number(hiring?.n || 0), userId: s.userId || null, location: shown ? t.location || "" : "",
      languages: shown ? t.languages || "" : "", openToWork: Boolean(shown && t.available), status: shown ? t.status_text || "" : "",
      hasIntro: Boolean(t?.headline), memberSince: p.first_seen, lastSeen: p.last_seen, hours: Math.floor(Number(p.playtime_s || 0) / 3600),
      followers: n.followers, following: n.following, posts: n.posts,
    },
    experience: mine,
    activity: posts.map((r) => ({ id: Number(r.id), kind: r.kind, title: r.title, caption: String(r.caption || "").slice(0, 200), cover: (r.images || [])[0] ? picUrl(r.images[0].id) : null,
      hearts: Number(r.hearts), comments: Number(r.comments), createdAt: new Date(r.created_at).toISOString() })),
    coworkers: await cards(sql, coRows, who.xuid),
    alsoViewed: await cards(sql, await sql`
      SELECT p.xuid, p.gamertag, p.head_at, p.gamerpic_at FROM (
        SELECT v2.target_xuid AS xuid, count(DISTINCT v2.viewer_xuid) AS n FROM biz_profile_views v1
          JOIN biz_profile_views v2 ON v2.viewer_xuid = v1.viewer_xuid AND v2.target_xuid <> v1.target_xuid
         WHERE v1.target_xuid = ${x} AND v1.day > current_date - 90 AND v2.day > current_date - 90 AND v2.target_xuid <> ${who.xuid || ""}::text
         GROUP BY v2.target_xuid ORDER BY n DESC LIMIT 5) t JOIN players p ON p.xuid = t.xuid ORDER BY t.n DESC`, who.xuid),
    recommendations: recs.map((r) => ({ id: Number(r.id), relation: r.relation, body: r.body, hidden: r.hidden, at: r.created_at, mine: r.author_xuid === who.xuid,
      author: { xuid: r.author_xuid, name: r.gamertag, head: headUrlFor(r) } })),
    canRecommend: Boolean(who.xuid) && !own,
  });
}

// POST /api/biz/people/:xuid/endorse { skill, on }  vouch for one of their skills
export async function endorse(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) throw new HttpError(400, "Link your Minecraft account first.");
  const x = xuidOf(params.xuid);
  if (x === who.xuid) throw new HttpError(400, "You can't endorse yourself.");
  const b = await readJson(request);
  const [t] = await sql`SELECT skills, hidden FROM biz_talent WHERE xuid = ${x}`;
  const key = SKILL_KEY(b.skill);
  const skill = (t && !t.hidden ? t.skills || [] : []).find((k) => SKILL_KEY(k) === key);
  if (!skill) throw new HttpError(404, "That skill isn't on their profile any more.");
  if (b.on === false) {
    await sql`DELETE FROM biz_endorsements WHERE target_xuid = ${x} AND skill = ${key} AND endorser_xuid = ${who.xuid}`;
  } else {
    const [day] = await sql`SELECT count(*)::int AS n FROM biz_endorsements WHERE endorser_xuid = ${who.xuid} AND created_at > now() - interval '1 day'`;
    if (day.n >= 50) throw new HttpError(429, "That's a lot of endorsements for one day. Try again tomorrow.");
    const added = await sql`INSERT INTO biz_endorsements (target_xuid, skill, endorser_xuid) VALUES (${x}, ${key}, ${who.xuid}) ON CONFLICT DO NOTHING RETURNING 1`;
    if (added.length) await tell(env, await userIdOf(sql, x), `${who.name} endorsed you for ${skill}`, "See it on your Galaxy Business profile.", `endorse:${x}:${key}`, "/#/in/me");
  }
  const [n] = await sql`SELECT count(*)::int AS n FROM biz_endorsements WHERE target_xuid = ${x} AND skill = ${key}`;
  return json({ ok: true, count: n.n, mine: b.on !== false });
}

// POST /api/biz/people/:xuid/recommend { relation, body }  write (or rewrite) a recommendation; { remove: true } takes yours down
export async function recommend(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) throw new HttpError(400, "Link your Minecraft account first.");
  const x = xuidOf(params.xuid);
  if (x === who.xuid) throw new HttpError(400, "You can't recommend yourself.");
  const [p] = await sql`SELECT gamertag FROM players WHERE xuid = ${x}`;
  if (!p) throw new HttpError(404, "We couldn't find that person.");
  const b = await readJson(request);
  if (b.remove) { await sql`DELETE FROM biz_recommendations WHERE target_xuid = ${x} AND author_xuid = ${who.xuid}`; return json({ ok: true }); }
  const RELATIONS = ["Worked together", "Managed them", "Was managed by them", "Customer", "Business partner", "Friend on the server"];
  const relation = RELATIONS.includes(b.relation) ? b.relation : "Worked together";
  const body = await cleanText(sql, b.body, 600, "Recommendation");
  if (body.length < 20) throw new HttpError(400, "Recommendation: write at least a sentence (20 characters).");
  const [row] = await sql`INSERT INTO biz_recommendations (target_xuid, author_xuid, relation, body) VALUES (${x}, ${who.xuid}, ${relation}, ${body})
    ON CONFLICT (target_xuid, author_xuid) DO UPDATE SET relation = EXCLUDED.relation, body = EXCLUDED.body, updated_at = now() RETURNING id, (xmax = 0) AS fresh`;
  if (row.fresh) await tell(env, await userIdOf(sql, x), `${who.name} wrote you a recommendation`, body.slice(0, 120), `rec:${x}:${who.xuid}`, "/#/in/me");
  return json({ ok: true, id: Number(row.id) });
}

// POST /api/biz/recommendations/:id { hidden }  the person it's about can hide or show it on their profile
export async function recommendationShow(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const b = await readJson(request);
  const r = await sql`UPDATE biz_recommendations SET hidden = ${b.hidden === true} WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND target_xuid = ${who.xuid || ""}::text RETURNING id`;
  if (!r.length) throw new HttpError(404, "That recommendation isn't on your profile.");
  return json({ ok: true });
}

// GET /api/biz/people/me/views  who viewed your profile (90 days); POST { privateViews } browse privately
export async function views(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!who.xuid) return json({ ok: true, linked: false });
  if (request.method === "POST") {
    const b = await readJson(request);
    await sql`INSERT INTO biz_people_prefs (xuid, private_views) VALUES (${who.xuid}, ${b.privateViews === true}) ON CONFLICT (xuid) DO UPDATE SET private_views = EXCLUDED.private_views, updated_at = now()`;
  }
  const [[pref], [n], days, [imp], rows] = await Promise.all([
    sql`SELECT private_views FROM biz_people_prefs WHERE xuid = ${who.xuid}`,
    sql`SELECT count(*) FILTER (WHERE day > current_date - 30)::int AS now30, count(*) FILTER (WHERE day <= current_date - 30 AND day > current_date - 60)::int AS prev30,
               count(DISTINCT viewer_xuid) FILTER (WHERE day > current_date - 90)::int AS people
          FROM biz_profile_views WHERE target_xuid = ${who.xuid}`,
    sql`SELECT day, count(*)::int AS n FROM biz_profile_views WHERE target_xuid = ${who.xuid} AND day > current_date - 14 GROUP BY day`,
    sql`SELECT COALESCE(sum(views), 0)::int AS n FROM biz_posts WHERE xuid = ${who.xuid} AND status = 'live' AND created_at > now() - interval '30 days'`,
    sql`SELECT v.viewer_xuid AS xuid, max(v.at) AS at, p.gamertag, p.head_at, p.gamerpic_at, COALESCE(bool_or(pp.private_views), false) AS private
          FROM biz_profile_views v JOIN players p ON p.xuid = v.viewer_xuid LEFT JOIN biz_people_prefs pp ON pp.xuid = v.viewer_xuid
         WHERE v.target_xuid = ${who.xuid} AND v.day > current_date - 90 GROUP BY v.viewer_xuid, p.gamertag, p.head_at, p.gamerpic_at ORDER BY max(v.at) DESC LIMIT 50`,
  ]);
  const open = rows.filter((r) => !r.private);
  const list = await cards(sql, open, who.xuid);
  const at = new Map(open.map((r) => [r.xuid, r.at]));
  const byDay = new Map(days.map((d) => [new Date(d.day).toISOString().slice(0, 10), d.n]));
  const chart = [];
  for (let i = 13; i >= 0; i--) { const k = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); chart.push({ day: k, n: byDay.get(k) || 0 }); }
  return json({ ok: true, linked: true, privateViews: Boolean(pref?.private_views), views30: n.now30, prev30: n.prev30, people: n.people, impressions: imp.n,
    hidden: rows.length - open.length, chart, viewers: list.map((c) => ({ ...c, at: at.get(c.xuid) })) });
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
      SELECT id FROM companies WHERE owner_xuid = ${x} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'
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
  ["GET", "/api/biz/people/me/views", views],
  ["POST", "/api/biz/people/me/views", views],
  ["POST", "/api/biz/people/:xuid/endorse", endorse],
  ["POST", "/api/biz/people/:xuid/recommend", recommend],
  ["POST", "/api/biz/recommendations/:id", recommendationShow],
  ["GET", "/api/biz/people/suggest", suggest],
  ["GET", "/api/biz/people/:xuid", profile],
  ["GET", "/api/biz/network", network],
];
