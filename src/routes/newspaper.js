// The Galaxy Gazette: the server's daily newspaper. Players write articles (on the website, in Community > #Updates >
// Galaxy Gazette, or in game with /paper), staff accept them or send them back with a note, and every morning at
// 8:00 AM US Eastern the accepted articles come out together as that day's paper, with an automatic
// "Around GalaxySMP" page (new towns and elections, new companies, big share price moves, today's events and new updates).
// Staff articles skip the review. The paper is read on the website and in game (/paper, /api/plugin/newspaper).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList } from "../lib/filter.js";
import { checkSecret } from "./plugin.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";

export const PAPER = "The Galaxy Gazette";
export const SECTIONS = { news: "News", business: "Business", towns: "Towns", events: "Events", builds: "Builds", opinion: "Opinion", fun: "Fun & games" };
const PRINT_HOUR = 8;           // the paper comes out at 8:00 AM US Eastern
const ZONE = "America/New_York";
const TITLE_MAX = 80;
const BODY_MIN = 80;
const BODY_MAX = 3000;
const PER_DAY = 3;              // articles a person can send in a day
const PAPER_URL = (id) => `/community#updates/paper${id ? `/${id}` : ""}`;

const isStaff = (user) => can(user, "mod_panel") || can(user, "admin_panel");

async function filtered(sql, text, max, what) {
  const check = checkMessage(text, compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`), { allowLinks: false, maxLength: max });
  if (!check.ok) throw new HttpError(400, check.reason === "empty" ? `Write the ${what}.` : (check.message || "That isn't allowed."));
  return check.text;
}

// Checks and cleans an article from the website or the game. Returns { title, section, body }.
export async function cleanArticle(sql, input) {
  const title = (await filtered(sql, String(input.title || "").replace(/\s+/g, " ").trim(), TITLE_MAX, "headline")).replace(/\n/g, " ");
  const section = SECTIONS[input.section] ? input.section : "news";
  const body = await filtered(sql, String(input.body || "").trim(), BODY_MAX, "article");
  if (body.length < BODY_MIN) throw new HttpError(400, `An article needs at least ${BODY_MIN} characters (a few sentences).`);
  return { title, section, body };
}

function articleOut(a, { full = true } = {}) {
  return {
    id: Number(a.id), title: a.title, section: a.section, sectionName: SECTIONS[a.section] || "News", author: a.author,
    body: full ? a.body : undefined, front: Boolean(a.front), status: a.status, note: a.note || "",
    fromGame: Boolean(a.from_game), createdAt: a.created_at, publishedAt: a.published_at || null, editionId: a.edition_id ? Number(a.edition_id) : null,
    words: String(a.body || "").split(/\s+/).filter(Boolean).length,
  };
}
const editionOut = (e) => e && ({ id: Number(e.id), number: Number(e.number), day: e.day_text, headline: e.headline || "", digest: e.digest || { sections: [] }, createdAt: e.created_at });

async function editionWithArticles(sql, which) {
  const [e] = which
    ? await sql`SELECT e.*, to_char(e.day, 'YYYY-MM-DD') AS day_text FROM newspaper_editions e WHERE e.id = ${which}`
    : await sql`SELECT e.*, to_char(e.day, 'YYYY-MM-DD') AS day_text FROM newspaper_editions e ORDER BY e.day DESC LIMIT 1`;
  if (!e) return null;
  const articles = await sql`SELECT * FROM newspaper_articles WHERE edition_id = ${e.id} AND status = 'published' AND deleted_at IS NULL
                              ORDER BY front DESC, reviewed_at NULLS LAST, id`;
  return { ...editionOut(e), articles: articles.map((a) => articleOut(a)) };
}

async function authorOf(sql, user) {
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  return { xuid: p?.xuid || null, name: p?.gamertag || user.username };
}

async function sentToday(sql, { userId, xuid }) {
  const [r] = await sql`SELECT count(*)::int AS n FROM newspaper_articles
                         WHERE created_at > now() - interval '1 day' AND ((${userId || 0}::bigint > 0 AND user_id = ${userId || 0}) OR (${xuid || ""} <> '' AND xuid = ${xuid || ""}))`;
  return r.n;
}

// GET /api/newspaper?edition=<id>: an edition (the newest by default), the list of past editions,
// your own articles, and for staff the articles waiting for review.
export async function get(request, env, ctx, url) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const staff = isStaff(user);
  const which = Number(url.searchParams.get("edition")) || null;
  const [edition, editions, mine, queue, [next]] = await Promise.all([
    editionWithArticles(sql, which),
    sql`SELECT e.id, e.number, to_char(e.day, 'YYYY-MM-DD') AS day_text, e.headline,
               (SELECT count(*)::int FROM newspaper_articles a WHERE a.edition_id = e.id AND a.status = 'published' AND a.deleted_at IS NULL) AS articles
          FROM newspaper_editions e ORDER BY e.day DESC LIMIT 60`,
    sql`SELECT * FROM newspaper_articles WHERE user_id = ${user.id} AND deleted_at IS NULL ORDER BY id DESC LIMIT 30`,
    staff ? sql`SELECT * FROM newspaper_articles WHERE status = 'submitted' AND deleted_at IS NULL ORDER BY id LIMIT 50` : [],
    sql`SELECT count(*)::int AS n FROM newspaper_articles WHERE status = 'approved' AND deleted_at IS NULL`,
  ]);
  return json({
    ok: true, paper: PAPER, sections: SECTIONS, printHour: PRINT_HOUR, limits: { title: TITLE_MAX, min: BODY_MIN, max: BODY_MAX, perDay: PER_DAY },
    edition, editions: editions.map((e) => ({ id: Number(e.id), number: Number(e.number), day: e.day_text, headline: e.headline || "", articles: e.articles })),
    mine: mine.map((a) => articleOut(a)), queue: queue.map((a) => articleOut(a)), nextCount: next.n, staff,
  }, 200, { "Cache-Control": "no-store" });
}

// POST /api/newspaper { action, ... }
//   write { title, section, body }              send an article (staff articles are accepted right away)
//   edit { id, title, section, body }          change your article before it's printed (it goes back for review)
//   withdraw { id }                            take your article back (or staff: remove any article, even a printed one)
//   approve { id, front }                      staff: it goes in the next paper (front = the front-page story)
//   reject { id, note }                        staff: send it back to the writer with a note
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "POLL_LIMITER", `paper:${user.id}`);
  const sql = getDb(env);
  const body = await readJson(request);
  const staff = isStaff(user);
  const id = Number(body.id) || 0;
  const article = id ? (await sql`SELECT * FROM newspaper_articles WHERE id = ${id} AND deleted_at IS NULL`)[0] : null;
  if (id && !article) throw new HttpError(404, "That article is gone.");
  const own = article && Number(article.user_id) === Number(user.id);

  if (body.action === "write" || body.action === "edit") {
    if (user.muted_until && new Date(user.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
    const a = await cleanArticle(sql, body);
    if (body.action === "edit") {
      if (!own && !staff) throw new HttpError(403, "That isn't your article.");
      if (article.status === "published") throw new HttpError(409, "This article is already in the paper.");
      const status = staff ? (article.status === "submitted" && !own ? "submitted" : "approved") : "submitted";
      await sql`UPDATE newspaper_articles SET title = ${a.title}, section = ${a.section}, body = ${a.body}, status = ${status}, note = '', updated_at = now()
                 WHERE id = ${id}`;
      return json({ ok: true, status });
    }
    const me = await authorOf(sql, user);
    if (!staff && await sentToday(sql, { userId: user.id, xuid: me.xuid }) >= PER_DAY) throw new HttpError(429, `You can send ${PER_DAY} articles a day. Try again tomorrow.`);
    const status = staff ? "approved" : "submitted";
    const [row] = await sql`INSERT INTO newspaper_articles (user_id, xuid, author, title, section, body, status, reviewed_by, reviewed_at)
                             VALUES (${user.id}, ${me.xuid}, ${me.name}, ${a.title}, ${a.section}, ${a.body}, ${status}, ${staff ? user.id : null}, ${staff ? new Date() : null})
                             RETURNING id`;
    if (!staff) await tellStaff(env, sql, me.name, a.title);
    return json({ ok: true, id: Number(row.id), status });
  }

  if (body.action === "withdraw") {
    if (!own && !staff) throw new HttpError(403, "That isn't your article.");
    if (article.status === "published" && !staff) throw new HttpError(409, "This article is already in the paper. Ask staff if it needs to come out.");
    await sql`UPDATE newspaper_articles SET deleted_at = now() WHERE id = ${id}`;
    if (article.edition_id) await refreshHeadline(sql, article.edition_id);
    return json({ ok: true });
  }

  if (!staff) throw new HttpError(403, "Only staff can review articles.");
  if (body.action === "approve") {
    if (!["submitted", "rejected", "approved"].includes(article.status)) throw new HttpError(409, "This article is already in the paper.");
    await sql`UPDATE newspaper_articles SET status = 'approved', front = ${Boolean(body.front)}, note = '', reviewed_by = ${user.id}, reviewed_at = now() WHERE id = ${id}`;
    if (article.user_id && !own) {
      await notify(env, [Number(article.user_id)], "newspaper", { title: "Your article was accepted", body: `"${article.title}" will be in tomorrow morning's ${PAPER}.`, url: PAPER_URL(), tag: `paper-article-${id}` }).catch(() => {});
    }
    await tellGameAuthor(env, article, `§aYour article "${article.title}" was accepted. It will be in the next ${PAPER}.`);
    return json({ ok: true });
  }
  if (body.action === "reject") {
    if (article.status === "published") throw new HttpError(409, "This article is already in the paper. Remove it instead.");
    const note = String(body.note || "").replace(/\s+/g, " ").trim().slice(0, 300);
    await sql`UPDATE newspaper_articles SET status = 'rejected', note = ${note}, reviewed_by = ${user.id}, reviewed_at = now() WHERE id = ${id}`;
    if (article.user_id && !own) {
      await notify(env, [Number(article.user_id)], "newspaper", { title: "Your article was sent back", body: note || `Staff asked for changes to "${article.title}".`, url: PAPER_URL(), tag: `paper-article-${id}` }).catch(() => {});
    }
    await tellGameAuthor(env, article, `§eYour article "${article.title}" was sent back${note ? `: ${note}` : "."} Fix it on galaxymc.us.`);
    return json({ ok: true });
  }
  throw new HttpError(400, "Unknown action.");
}

async function tellStaff(env, sql, name, title) {
  const ids = (await sql`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.power >= 50 AND NOT u.banned AND NOT u.is_bot`).map((r) => Number(r.id));
  if (ids.length) await notify(env, ids, "newspaper", { title: "New article to review", body: `${name}: "${title}"`, url: PAPER_URL(), tag: "paper-review" }).catch(() => {});
}
async function tellGameAuthor(env, article, text) {
  if (article.xuid) await toPlugin(env, { type: "paper_note", xuid: article.xuid, text }).catch(() => {});
}
async function refreshHeadline(sql, editionId) {
  const [lead] = await sql`SELECT title FROM newspaper_articles WHERE edition_id = ${editionId} AND status = 'published' AND deleted_at IS NULL ORDER BY front DESC, reviewed_at NULLS LAST, id LIMIT 1`;
  await sql`UPDATE newspaper_editions SET headline = ${lead?.title || ""} WHERE id = ${editionId}`;
}

// ---------- "Around GalaxySMP": what happened since the last paper (each part is skipped if it fails) ----------
const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : 0);
export async function buildDigest(sql, since) {
  const sections = [];
  const tryPart = async (title, fn) => {
    try {
      const items = (await fn()).filter(Boolean).slice(0, 6);
      if (items.length) sections.push({ title, items });
    } catch (e) { console.error(`paper digest: ${title} failed`, e?.message || e); }
  };
  await tryPart("Around the server", async () => {
    const out = [];
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM players WHERE first_seen > ${since}`;
    if (n) out.push(`${n} new player${n === 1 ? "" : "s"} joined GalaxySMP. Say hi!`);
    for (const t of await sql`SELECT t.name, p.gamertag FROM towns t LEFT JOIN players p ON p.xuid = t.mayor_xuid WHERE t.created_at > ${since} ORDER BY t.id LIMIT 3`) {
      out.push(`A new town was founded: ${t.name}${t.gamertag ? `, with ${t.gamertag} as mayor` : ""}.`);
    }
    for (const e of await sql`SELECT t.name, p.gamertag FROM town_elections e JOIN towns t ON t.id = e.town_id LEFT JOIN players p ON p.xuid = e.winner_xuid
                                WHERE e.status = 'done' AND e.decided_at > ${since} AND e.winner_xuid IS NOT NULL ORDER BY e.id LIMIT 3`) {
      out.push(`${e.gamertag || "A new mayor"} won the mayor election in ${e.name}.`);
    }
    return out;
  });
  await tryPart("Markets", async () => {
    const out = [];
    for (const c of await sql`SELECT name, ticker, owner_name FROM companies WHERE created_at > ${since} AND status = 'active' ORDER BY id LIMIT 3`) {
      out.push(`${c.owner_name} opened ${c.name} (${c.ticker}).`);
    }
    const moves = await sql`
      SELECT c.name, c.ticker,
             (SELECT t.price_after FROM stock_trades t WHERE t.company_id = c.id ORDER BY t.id DESC LIMIT 1) AS now_p,
             (SELECT t.price_after FROM stock_trades t WHERE t.company_id = c.id AND t.created_at <= ${since} ORDER BY t.id DESC LIMIT 1) AS then_p
        FROM companies c
       WHERE c.status = 'active' AND EXISTS (SELECT 1 FROM stock_trades t WHERE t.company_id = c.id AND t.created_at > ${since} AND t.side IN ('buy', 'sell'))
       LIMIT 50`;
    const ranked = moves.map((m) => ({ ...m, p: pct(Number(m.now_p), Number(m.then_p)) })).filter((m) => Number(m.then_p) > 0 && Math.abs(m.p) >= 1)
      .sort((a, b) => Math.abs(b.p) - Math.abs(a.p)).slice(0, 3);
    for (const m of ranked) out.push(`${m.name} (${m.ticker}) shares ${m.p > 0 ? "rose" : "fell"} ${Math.abs(m.p)}%.`);
    return out;
  });
  await tryPart("Today's events", async () => {
    const rows = await sql`SELECT title, starts_at FROM events WHERE deleted_at IS NULL AND starts_at > now() AND starts_at < now() + interval '24 hours' ORDER BY starts_at LIMIT 4`;
    return rows.map((e) => `${e.title} at ${new Date(e.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ZONE })} ET.`);
  });
  await tryPart("New on GalaxySMP", async () => {
    const rows = await sql`SELECT title FROM news_posts WHERE created_at > ${since} AND deleted_at IS NULL ORDER BY id DESC LIMIT 4`;
    return rows.map((r) => `${r.title}. Read it in #Updates.`);
  });
  return { sections };
}

// Prints today's paper once it's past 8:00 AM Eastern (run every 5 minutes; does nothing once today's paper is out,
// or when there's nothing to print). `force` (staff, for "Print now") skips the clock.
export async function tick(env, { force = false } = {}) {
  const sql = getDb(env);
  const [clock] = await sql`SELECT to_char((now() AT TIME ZONE ${ZONE})::date, 'YYYY-MM-DD') AS day, extract(hour FROM now() AT TIME ZONE ${ZONE})::int AS hour`;
  if (!force && clock.hour < PRINT_HOUR) return null;
  const [done] = await sql`SELECT id FROM newspaper_editions WHERE day = ${clock.day}::date`;
  if (done) return null;
  const [last] = await sql`SELECT created_at FROM newspaper_editions ORDER BY day DESC LIMIT 1`;
  const since = last?.created_at || new Date(Date.now() - 86400000);
  const articles = await sql`SELECT id, title, user_id, xuid FROM newspaper_articles WHERE status = 'approved' AND deleted_at IS NULL ORDER BY front DESC, reviewed_at, id LIMIT 30`;
  const digest = await buildDigest(sql, since);
  if (!articles.length && !digest.sections.length) return null;   // a quiet day: no paper
  const headline = articles[0]?.title || "";
  const [ed] = await sql`INSERT INTO newspaper_editions (day, number, headline, digest)
                          VALUES (${clock.day}::date, (SELECT coalesce(max(number), 0) + 1 FROM newspaper_editions), ${headline}, ${JSON.stringify(digest)}::jsonb)
                          ON CONFLICT (day) DO NOTHING RETURNING id, number`;
  if (!ed) return null;
  if (articles.length) {
    await sql`UPDATE newspaper_articles SET status = 'published', edition_id = ${ed.id}, published_at = now()
               WHERE id = ANY(${articles.map((a) => Number(a.id))}::bigint[]) AND status = 'approved'`;
  }
  const writers = [...new Set(articles.map((a) => Number(a.user_id)).filter(Boolean))];
  if (writers.length) await notify(env, writers, "newspaper", { title: "Your article is in today's paper", body: `${PAPER} No. ${ed.number} is out.`, url: PAPER_URL(ed.id), tag: `paper-${ed.id}-mine` }).catch(() => {});
  if (articles.length) {
    await notify(env, "all", "newspaper", { title: `${PAPER} No. ${ed.number}`, body: headline || "Today's paper is out.", url: PAPER_URL(ed.id), tag: `paper-${ed.id}` }, { exclude: writers }).catch(() => {});
  }
  await toPlugin(env, { type: "paper_out", number: Number(ed.number), headline, articles: articles.length }).catch(() => {});
  return { id: Number(ed.id), number: Number(ed.number) };
}

// POST /api/newspaper/print: staff put out today's paper now (instead of waiting for 8:00 AM).
export async function printNow(request, env) {
  const user = await requireUser(request, env);
  if (!isStaff(user)) throw new HttpError(403, "Only staff can do that.");
  const out = await tick(env, { force: true });
  if (!out) {
    const sql = getDb(env);
    const [done] = await sql`SELECT id FROM newspaper_editions WHERE day = (now() AT TIME ZONE ${ZONE})::date`;
    throw new HttpError(409, done ? "Today's paper is already out. Accepted articles go in tomorrow's." : "There's nothing to print yet: accept an article first.");
  }
  return json({ ok: true, ...out });
}

// ---------- the game ----------
// POST /api/plugin/newspaper
//   { action: "read", edition? }                         an edition (newest by default) and the list of past ones
//   { action: "write", xuid, name, title, section, body } an article from the game (goes to staff review)
//   { action: "mine", xuid }                              that player's own articles and where they are
export async function plugin(request, env) {
  await checkSecret(request, env);
  const sql = getDb(env);
  const body = await readJson(request);
  if (body.action === "write") {
    const xuid = String(body.xuid || "").replace(/\D/g, "").slice(0, 24);
    const name = String(body.name || "").slice(0, 32);
    if (!xuid || !name) throw new HttpError(400, "Which player?");
    const [u] = await sql`SELECT u.id, u.banned, u.muted_until FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid} LIMIT 1`;
    if (u?.banned) throw new HttpError(403, "Your account has been banned.");
    if (u?.muted_until && new Date(u.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
    if (await sentToday(sql, { userId: u ? Number(u.id) : 0, xuid }) >= PER_DAY) throw new HttpError(429, `You can send ${PER_DAY} articles a day. Try again tomorrow.`);
    const a = await cleanArticle(sql, body);
    const [row] = await sql`INSERT INTO newspaper_articles (user_id, xuid, author, title, section, body, status, from_game)
                             VALUES (${u ? u.id : null}, ${xuid}, ${name}, ${a.title}, ${a.section}, ${a.body}, 'submitted', true) RETURNING id`;
    await tellStaff(env, sql, name, a.title);
    return json({ ok: true, id: Number(row.id) });
  }
  if (body.action === "mine") {
    const xuid = String(body.xuid || "").replace(/\D/g, "").slice(0, 24);
    const rows = xuid ? await sql`SELECT * FROM newspaper_articles WHERE xuid = ${xuid} AND deleted_at IS NULL ORDER BY id DESC LIMIT 10` : [];
    return json({ ok: true, mine: rows.map((a) => articleOut(a, { full: false })) });
  }
  const edition = await editionWithArticles(sql, Number(body.edition) || null);
  const editions = await sql`SELECT id, number, to_char(day, 'YYYY-MM-DD') AS day_text, headline FROM newspaper_editions ORDER BY day DESC LIMIT 14`;
  return json({ ok: true, paper: PAPER, sections: SECTIONS, edition, limits: { title: TITLE_MAX, min: BODY_MIN, max: BODY_MAX },
    editions: editions.map((e) => ({ id: Number(e.id), number: Number(e.number), day: e.day_text, headline: e.headline || "" })) });
}
