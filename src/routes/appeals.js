// Ban appeals: a banned player (game, website or both) explains on /appeal without signing in.
// Staff answer in the Control Panel (Moderation > Appeals); accepting can lift the ban.
// The person keeps a private link (random token) to check the answer.
import { can } from "../lib/perms.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit, clientIp } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { toPlugin } from "./economy.js";

const ADMIN = 100;
const STAFF = 50;

function token() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function bansFor(sql, gamertag) {
  const name = String(gamertag).replace(/^\./, "").trim();
  const [p] = await sql`SELECT xuid, gamertag, uuid FROM players WHERE lower(gamertag) = lower(${name})`;
  const [u] = await sql`SELECT id, username, banned FROM users
                         WHERE banned AND (username_lower = lower(${name}) OR (${p?.uuid || null}::text IS NOT NULL AND mc_uuid = ${p?.uuid || null}))
                         LIMIT 1`;
  const [g] = p ? await sql`SELECT kind FROM game_punishments WHERE xuid = ${p.xuid} AND kind IN ('ban', 'unban') ORDER BY id DESC LIMIT 1` : [];
  return { player: p || null, websiteUser: u || null, game: g?.kind === "ban", website: Boolean(u) };
}

// POST /api/appeals { gamertag, which, message } (no sign-in: banned people can't sign in)
export async function createAppeal(request, env) {
  await rateLimit(env, "AUTH_LIMITER", `appeal:${clientIp(request)}`);
  const body = await readJson(request);
  const gamertag = String(body.gamertag || "").replace(/\s+/g, " ").trim().slice(0, 32);
  const message = String(body.message || "").replace(/\r/g, "").trim().slice(0, 1500);
  if (gamertag.length < 2) throw new HttpError(400, "Enter your Xbox gamertag.");
  if (message.length < 30) throw new HttpError(400, "Explain what happened in at least a few sentences (30 characters or more).");
  const sql = getDb(env);
  const bans = await bansFor(sql, gamertag);
  if (!bans.game && !bans.website) throw new HttpError(404, "We couldn't find a ban for that gamertag. Check the spelling, including spaces.");
  const which = bans.game && bans.website ? "both" : bans.game ? "game" : "website";
  const [open] = await sql`SELECT id FROM appeals WHERE lower(gamertag) = lower(${gamertag}) AND status = 'open'`;
  if (open) throw new HttpError(409, "There's already an open appeal for this gamertag. Use the link you got to check on it.");
  const [recent] = await sql`SELECT count(*)::int AS n FROM appeals WHERE lower(gamertag) = lower(${gamertag}) AND created_at > now() - interval '7 days'`;
  if (recent.n >= 2) throw new HttpError(429, "You can appeal twice a week. Please wait before appealing again.");
  const t = token();
  await sql`INSERT INTO appeals (token, gamertag, xuid, which, message) VALUES (${t}, ${bans.player?.gamertag || gamertag}, ${bans.player?.xuid || null}, ${which}, ${message})`;
  return json({ ok: true, token: t });
}

const TOKEN = /^[A-Za-z0-9_-]{20,40}$/;
const PLAYER_NOTES = 10;  // follow-up messages a player can add to one appeal

const messageOut = (m) => ({ fromStaff: m.from_staff, body: m.body, at: m.created_at });

// GET /api/appeals/:token
export async function getAppeal(request, env, ctx, url, params) {
  const t = String(params.token || "");
  if (!TOKEN.test(t)) throw new HttpError(404, "Appeal not found.");
  const sql = getDb(env);
  const [a] = await sql`SELECT id, gamertag, which, message, status, staff_reply, created_at, handled_at FROM appeals WHERE token = ${t}`;
  if (!a) throw new HttpError(404, "Appeal not found.");
  const msgs = await sql`SELECT from_staff, body, created_at FROM appeal_messages WHERE appeal_id = ${a.id} ORDER BY id LIMIT 60`;
  return json({ ok: true, appeal: { gamertag: a.gamertag, which: a.which, message: a.message, status: a.status, reply: a.staff_reply,
    createdAt: a.created_at, answeredAt: a.handled_at, messages: msgs.map(messageOut),
    canAdd: a.status === "open" && msgs.filter((m) => !m.from_staff).length < PLAYER_NOTES } });
}

// POST /api/appeals/:token/messages { body }: the player adds details or answers a staff question (open appeals only)
export async function addAppealMessage(request, env, ctx, url, params) {
  const t = String(params.token || "");
  if (!TOKEN.test(t)) throw new HttpError(404, "Appeal not found.");
  await rateLimit(env, "AUTH_LIMITER", `appeal-msg:${clientIp(request)}`);
  const body = await readJson(request);
  const text = String(body.body || "").replace(/\r/g, "").trim().slice(0, 1000);
  if (text.length < 5) throw new HttpError(400, "Write a little more.");
  const sql = getDb(env);
  const [a] = await sql`SELECT id, status FROM appeals WHERE token = ${t}`;
  if (!a) throw new HttpError(404, "Appeal not found.");
  if (a.status !== "open") throw new HttpError(409, "This appeal has been answered, so it can't get new messages.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM appeal_messages WHERE appeal_id = ${a.id} AND NOT from_staff`;
  if (n >= PLAYER_NOTES) throw new HttpError(429, "You've added as much as you can to this appeal. Staff will answer soon.");
  await sql.transaction([
    sql`INSERT INTO appeal_messages (appeal_id, from_staff, body) VALUES (${a.id}, false, ${text})`,
    sql`UPDATE appeals SET staff_unread = true WHERE id = ${a.id}`,
  ]);
  return json({ ok: true });
}

// POST /api/appeals/summary { tokens: [...] }: the appeal page lists the appeals this browser sent (their private tokens)
export async function appealSummary(request, env) {
  const body = await readJson(request);
  const tokens = [...new Set((Array.isArray(body.tokens) ? body.tokens : []).map(String).filter((x) => TOKEN.test(x)))].slice(0, 20);
  if (!tokens.length) return json({ ok: true, appeals: [] });
  const sql = getDb(env);
  const rows = await sql`
    SELECT a.token, a.gamertag, a.which, a.status, a.created_at, a.handled_at,
           (SELECT max(m.created_at) FROM appeal_messages m WHERE m.appeal_id = a.id AND m.from_staff) AS staff_at
      FROM appeals a WHERE a.token = ANY(${tokens}) ORDER BY a.id DESC`;
  return json({ ok: true, appeals: rows.map((a) => ({ token: a.token, gamertag: a.gamertag, which: a.which, status: a.status,
    createdAt: a.created_at, answeredAt: a.handled_at, staffMessageAt: a.staff_at })) });
}

// ---------- staff ----------
async function requireStaff(request, env, power = STAFF) {
  const user = await requireUser(request, env);
  if (!can(user, "review_appeals")) throw new HttpError(403, "Your rank can't review ban appeals.");
  return user;
}

// GET /api/mod/appeals?status=open
export async function listAppeals(request, env, ctx, url) {
  const user = await requireStaff(request, env);
  const status = ["open", "accepted", "declined"].includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "open";
  const sql = getDb(env);
  const rows = await sql`
    SELECT a.*, u.username AS handled_name,
           (SELECT g.reason FROM game_punishments g WHERE g.xuid = a.xuid AND g.kind = 'ban' ORDER BY g.id DESC LIMIT 1) AS game_reason,
           (SELECT g.by_name FROM game_punishments g WHERE g.xuid = a.xuid AND g.kind = 'ban' ORDER BY g.id DESC LIMIT 1) AS game_by
      FROM appeals a LEFT JOIN users u ON u.id = a.handled_by
     WHERE a.status = ${status} ORDER BY a.id DESC LIMIT 100`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM appeals WHERE status = 'open'`;
  const ids = rows.map((a) => a.id);
  const msgs = ids.length ? await sql`
    SELECT m.appeal_id, m.from_staff, m.body, m.created_at, u.username AS author
      FROM appeal_messages m LEFT JOIN users u ON u.id = m.author_id
     WHERE m.appeal_id = ANY(${ids}) ORDER BY m.id` : [];
  const byAppeal = new Map();
  for (const m of msgs) {
    const k = String(m.appeal_id);
    if (!byAppeal.has(k)) byAppeal.set(k, []);
    byAppeal.get(k).push({ ...messageOut(m), author: m.from_staff ? m.author || "Staff" : null });
  }
  return json({
    ok: true, open: n, canDecide: can(user, "review_appeals"),
    appeals: rows.map((a) => ({ id: Number(a.id), gamertag: a.gamertag, xuid: a.xuid, which: a.which, message: a.message, status: a.status,
      reply: a.staff_reply, handledBy: a.handled_name, createdAt: a.created_at, answeredAt: a.handled_at,
      messages: byAppeal.get(String(a.id)) || [], newFromPlayer: Boolean(a.staff_unread),
      gameBan: a.game_reason || a.game_by ? { reason: a.game_reason, by: a.game_by } : null })),
  });
}

// POST /api/mod/appeals/:id { status: "accepted" | "declined", reply, unban }  (Admins: unbanning is an Admin power)
export async function decideAppeal(request, env, ctx, url, params) {
  const user = await requireStaff(request, env, ADMIN);
  const body = await readJson(request);
  const status = ["accepted", "declined"].includes(body.status) ? body.status : null;
  if (!status) throw new HttpError(400, "Accept or decline the appeal.");
  const reply = String(body.reply || "").replace(/\r/g, "").trim().slice(0, 1000);
  if (reply.length < 3) throw new HttpError(400, "Write a short answer. The player sees it.");
  const sql = getDb(env);
  const [a] = await sql`SELECT * FROM appeals WHERE id = ${Number(params.id) || 0}`;
  if (!a) throw new HttpError(404, "That appeal no longer exists.");
  if (a.status !== "open") throw new HttpError(409, "This appeal was already answered.");
  const notes = [];
  if (status === "accepted" && body.unban !== false && !can(user, "ban_members")) {
    throw new HttpError(403, "Your rank can't lift bans. Accept without unbanning, or ask someone who can ban players.");
  }
  if (status === "accepted" && body.unban !== false) {
    const bans = await bansFor(sql, a.gamertag);
    if (bans.website && bans.websiteUser && !isOwner(env, bans.websiteUser.username, false)) {
      await sql`UPDATE users SET banned = false, ban_reason = NULL WHERE id = ${bans.websiteUser.id}`;
      notes.push("website ban lifted");
    }
    if (bans.game && bans.player) {
      const sent = await toPlugin(env, { type: "mod_action", action: "unban", xuid: bans.player.xuid, name: bans.player.gamertag, reason: "Appeal accepted", by: user.username });
      if (!sent) throw new HttpError(409, "The Minecraft server isn't connected, so the game ban can't be lifted right now. Try again when it's online.");
      notes.push("game ban lifted");
    }
  }
  await sql`UPDATE appeals SET status = ${status}, staff_reply = ${reply}, handled_by = ${user.id}, handled_at = now(), staff_unread = false WHERE id = ${a.id}`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, ${`appeal.${status}`}, ${JSON.stringify({ player: a.gamertag, unbanned: notes })}::jsonb)`;
  return json({ ok: true, message: `Appeal ${status}${notes.length ? ` (${notes.join(", ")})` : ""}.` });
}

// POST /api/mod/appeals/:id/message { body }: staff ask the player a question (or answer theirs) before deciding.
// The player sees it on their appeal page, shown as "Staff".
export async function staffAppealMessage(request, env, ctx, url, params) {
  const user = await requireStaff(request, env);
  const body = await readJson(request);
  const text = String(body.body || "").replace(/\r/g, "").trim().slice(0, 1000);
  if (text.length < 3) throw new HttpError(400, "Write a message for the player.");
  const sql = getDb(env);
  const [a] = await sql`SELECT id, gamertag, status FROM appeals WHERE id = ${Number(params.id) || 0}`;
  if (!a) throw new HttpError(404, "That appeal no longer exists.");
  if (a.status !== "open") throw new HttpError(409, "This appeal was already answered.");
  await sql.transaction([
    sql`INSERT INTO appeal_messages (appeal_id, from_staff, author_id, body) VALUES (${a.id}, true, ${user.id}, ${text})`,
    sql`UPDATE appeals SET staff_unread = false WHERE id = ${a.id}`,
    sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'appeal.message', ${JSON.stringify({ player: a.gamertag })}::jsonb)`,
  ]);
  return json({ ok: true, message: "Sent. The player sees it on their appeal page." });
}

// POST /api/mod/appeals/:id/seen: staff opened the new messages
export async function seenAppeal(request, env, ctx, url, params) {
  await requireStaff(request, env);
  const sql = getDb(env);
  await sql`UPDATE appeals SET staff_unread = false WHERE id = ${Number(params.id) || 0}`;
  return json({ ok: true });
}
