// Moderation: reports, deleting messages, mutes, bans, roles, word filter, audit log.
//
// Who can do what
//   Members:    report messages, delete their own messages
//   Moderators: everything below except bans and roles
//               (delete messages, mute/unmute, handle reports, edit the word filter, read the audit log)
//   Admins:     everything, including bans and role changes
// Staff can only act on people with a LOWER role than their own, and the owners listed in
// OWNER_USERNAMES can never be muted, banned or demoted from the website.
import { decisionsWaiting } from "./industry.js";
import { can } from "../lib/perms.js";
import { LOG_ACTIONS } from "./staffroom.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { isOwner } from "../lib/names.js";
import { openTicketCount } from "./support.js";
import { hubBroadcast } from "./chat.js";
import { voiceEvent, voiceStub } from "./voice.js";
import { rankOf } from "../chat/messages.js";
import { openGameReportCount } from "./gamemod.js";

const MOD = 50;
const ADMIN = 100;
export const MUTE_OPTIONS = [1, 3, 5, 10, 60, 1440, 10080, 43200]; // the quick picks (any length from 1 minute to 1 year is allowed)
const MAX_MUTE_MINUTES = 525600;
const validMinutes = (m) => Number.isInteger(m) && m >= 1 && m <= MAX_MUTE_MINUTES;
export const REPORT_REASONS = ["Bad language", "Bullying or harassment", "Personal information", "Spam", "Inappropriate content", "Other"];
const ROLE_IDS = { member: 1, vip: 2, moderator: 3, admin: 4 };

// need: a website permission (e.g. "mute_members"), or MOD / ADMIN for "Mod Panel" / "Admin Panel" access.
async function requireStaff(request, env, need = MOD) {
  const user = await requireUser(request, env);
  const key = need === MOD ? "mod_panel" : need === ADMIN ? "admin_panel" : need;
  if (!can(user, key)) throw new HttpError(403, "Your rank doesn't have permission to do that.");
  return user;
}

function cleanReason(text, max = 300) {
  return String(text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

async function loadTarget(sql, userId) {
  const rows = await sql`
    SELECT u.id, u.username, u.platform, u.banned, u.muted_until, r.key AS role, r.power
      FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ${userId}`;
  if (!rows.length) throw new HttpError(404, "That member doesn't exist.");
  return rows[0];
}

// Throws unless `actor` is allowed to take action against `target`.
function assertCanAct(env, actor, target) {
  if (Number(actor.id) === Number(target.id)) throw new HttpError(400, "You can't do that to yourself.");
  if (isOwner(env, target.username, target.platform === "bedrock")) throw new HttpError(403, "Server owners can't be moderated.");
  if (Number(actor.role_power) <= Number(target.power)) throw new HttpError(403, "You can only moderate members with a lower role than yours.");
}

function audit(sql, actorId, action, { userId = null, messageId = null, details = {} } = {}) {
  return sql`INSERT INTO audit_log (actor_id, action, target_user_id, target_message_id, details)
             VALUES (${actorId}, ${action}, ${userId}, ${messageId}, ${JSON.stringify(details)}::jsonb)`;
}

async function openReportCount(sql) {
  const [{ n }] = await sql`SELECT count(DISTINCT message_id)::int AS n FROM reports WHERE status = 'open'`;
  return n + (await openGameReportCount(sql));
}

async function notifyReports(env, sql) {
  await hubBroadcast(env, { type: "reports_open", count: await openReportCount(sql), staffOnly: true });
}

// ---------- Members: reports and own deletes ----------
export async function createReport(request, env) {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  const messageId = Number(body.messageId);
  const reason = REPORT_REASONS.includes(body.reason) ? body.reason : "Other";
  const details = cleanReason(body.details);
  const sql = getDb(env);
  const [{ recent }] = await sql`
    SELECT count(*)::int AS recent FROM reports WHERE reporter_id = ${user.id} AND created_at > now() - interval '1 hour'`;
  if (recent >= 15) throw new HttpError(429, "You've sent a lot of reports. Please wait a while before sending more.");
  const msgs = await sql`SELECT m.user_id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ${messageId} AND m.deleted_at IS NULL AND (NOT c.staff_only OR ${can(user, "staff_chat")}::boolean)`;
  if (!msgs.length) throw new HttpError(404, "That message no longer exists.");
  if (Number(msgs[0].user_id) === Number(user.id)) throw new HttpError(400, "You can't report your own message.");
  await sql`
    INSERT INTO reports (message_id, reporter_id, reason)
    VALUES (${messageId}, ${user.id}, ${details ? `${reason}: ${details}` : reason})
    ON CONFLICT (message_id, reporter_id) DO UPDATE SET reason = EXCLUDED.reason, created_at = now() WHERE reports.status = 'open'`;
  await notifyReports(env, sql);
  return json({ ok: true, message: "Report sent. Thank you for helping keep GalaxySMP safe." });
}

export async function deleteMessage(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const body = await readJson(request).catch(() => ({}));
  const messageId = Number(params.id);
  const sql = getDb(env);
  const rows = await sql`
    SELECT m.id, m.user_id, m.content, m.channel_id, u.username, u.platform, r.power
      FROM messages m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = u.role_id
     WHERE m.id = ${messageId} AND m.deleted_at IS NULL`;
  if (!rows.length) throw new HttpError(404, "That message no longer exists.");
  const m = rows[0];
  const own = Number(m.user_id) === Number(user.id);
  if (!own) {
    if (!can(user, "delete_messages")) throw new HttpError(403, "You can only delete your own messages.");
    assertCanAct(env, user, { id: m.user_id, username: m.username, platform: m.platform, power: m.power });
  }
  const reason = cleanReason(body.reason);
  const queries = [
    sql`UPDATE messages SET deleted_at = now(), deleted_by = ${user.id} WHERE id = ${messageId}`,
    sql`UPDATE reports SET status = 'resolved', resolved_by = ${user.id}, resolved_at = now(), resolution = 'Message deleted'
         WHERE message_id = ${messageId} AND status = 'open'`,
  ];
  if (!own) {
    queries.push(audit(sql, user.id, "message.delete", {
      userId: m.user_id, messageId, details: { reason, content: m.content.slice(0, 500) },
    }));
  }
  await sql.transaction(queries);
  await import("../chat/engage.js").then((e) => e.takeBackXp(sql, messageId)).catch((e) => console.error("xp take back", e));  // deleted messages don't count
  await hubBroadcast(env, { type: "message_deleted", messageId });
  if (!own) await notifyReports(env, sql);
  return json({ ok: true });
}

// ---------- Staff: members ----------
async function memberUpdated(env, sql, userId) {
  const t = await loadTarget(sql, userId);
  await hubBroadcast(env, {
    type: "member_updated",
    member: { id: Number(t.id), username: t.username, role: t.role },
    mutedUntil: t.muted_until && new Date(t.muted_until) > new Date() ? t.muted_until : null,
  });
}

export async function mute(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "mute_members");
  const body = await readJson(request);
  const minutes = Number(body.minutes);
  if (!validMinutes(minutes)) throw new HttpError(400, "Choose a mute length (1 minute to 1 year).");
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  const reason = cleanReason(body.reason);          // staff note (only staff see it)
  const shown = cleanReason(body.shownReason);      // shown to the member
  await sql.transaction([
    sql`UPDATE users SET muted_until = now() + make_interval(mins => ${minutes}), mute_reason = ${reason || null}, mute_shown = ${shown || null} WHERE id = ${target.id}`,
    audit(sql, actor.id, "user.mute", { userId: target.id, details: { minutes, reason, shown } }),
  ]);
  await memberUpdated(env, sql, target.id);
  await muteInGame(env, sql, target.id, minutes, shown);
  await tellMember(env, target.id, "You've been muted", `You can't send messages for ${muteLength(minutes)}.${shown ? ` Reason: ${shown}` : ""}`);
  return json({ ok: true });
}

export async function unmute(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "mute_members");
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  await sql.transaction([
    sql`UPDATE users SET muted_until = NULL, mute_reason = NULL, mute_shown = NULL WHERE id = ${target.id}`,
    audit(sql, actor.id, "user.unmute", { userId: target.id }),
  ]);
  await memberUpdated(env, sql, target.id);
  await muteInGame(env, sql, target.id, 0, "");
  return json({ ok: true });
}

export async function ban(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "ban_members");
  const body = await readJson(request);
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  const reason = cleanReason(body.reason);
  const shown = cleanReason(body.shownReason);
  if (!reason && !shown) throw new HttpError(400, "Please give a reason for the ban.");
  await sql.transaction([
    sql`UPDATE users SET banned = true, ban_reason = ${reason || shown}, ban_shown = ${shown || null} WHERE id = ${target.id}`,
    sql`DELETE FROM sessions WHERE user_id = ${target.id}`,
    audit(sql, actor.id, "user.ban", { userId: target.id, details: { reason, shown } }),
  ]);
  await hubBroadcast(env, { type: "kick", userId: Number(target.id),
    reason: `Your account has been banned from the community.${shown ? ` Reason: ${shown}` : ""} You can appeal at galaxymc.us/appeal.` });
  await voiceEvent(env, { type: "banned", userId: Number(target.id) });
  await hubBroadcast(env, { type: "member_removed", userId: Number(target.id) });
  return json({ ok: true });
}

export async function unban(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "ban_members");
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  await sql.transaction([
    sql`UPDATE users SET banned = false, ban_reason = NULL, ban_shown = NULL WHERE id = ${target.id}`,
    audit(sql, actor.id, "user.unban", { userId: target.id }),
  ]);
  return json({ ok: true });
}

// Roles now come from in-game ranks (Staff Tools > Ranks), so they can't be set here.
export async function setRole() {
  throw new HttpError(410, "Roles now come from ranks. Give the player a rank in Staff Tools > Ranks or Members.");
}

export async function searchMembers(request, env, ctx, url) {
  await requireStaff(request, env);
  const q = cleanReason(url.searchParams.get("q"), 32).toLowerCase();
  const filter = url.searchParams.get("filter") || "all";
  const sql = getDb(env);
  const rows = await sql`
    SELECT u.id, u.username, u.platform, u.banned, u.ban_reason, u.ban_shown, u.muted_until, u.mute_reason, u.mute_shown,
           u.voice_muted_until, u.voice_mute_reason, u.global_mic,
           u.created_at, u.last_seen_at, r.key AS role, r.power,
           pl.xuid, rk.id AS rank_id, rk.name AS rank_name, rk.prefix AS rank_prefix, rk.color AS rank_color,
           rk.icon AS rank_icon, rk.gradient AS rank_gradient, rk.position AS rank_position,
           (SELECT array_agg(x.rank_id) FROM player_ranks x WHERE x.xuid = pl.xuid) AS rank_ids,
           (SELECT count(*)::int FROM messages m WHERE m.user_id = u.id AND m.deleted_at IS NULL) AS messages,
           (SELECT count(*)::int FROM reports rp JOIN messages m ON m.id = rp.message_id WHERE m.user_id = u.id) AS reported
      FROM users u JOIN roles r ON r.id = u.role_id
      LEFT JOIN players pl ON pl.uuid = u.mc_uuid
      LEFT JOIN player_top_rank prk ON prk.xuid = pl.xuid
      LEFT JOIN ranks rk ON rk.id = prk.rank_id
     WHERE (${q} = '' OR u.username_lower LIKE '%' || ${q} || '%')
       AND (${filter} = 'all'
            OR (${filter} = 'muted' AND u.muted_until > now())
            OR (${filter} = 'banned' AND u.banned)
            OR (${filter} = 'staff' AND r.power >= 50))
     ORDER BY r.power DESC, lower(u.username)
     LIMIT 100`;
  return json({
    ok: true,
    muteOptions: MUTE_OPTIONS,
    members: rows.map((u) => ({
      id: Number(u.id),
      username: u.username,
      platform: u.platform,
      role: u.role,
      power: Number(u.power),
      xuid: u.xuid || null,
      rankId: u.rank_id ? Number(u.rank_id) : null,
      rankIds: (u.rank_ids || []).map(Number),
      rank: rankOf(u),
      owner: isOwner(env, u.username, u.platform === "bedrock"),
      banned: u.banned,
      banReason: u.ban_reason,
      mutedUntil: u.muted_until && new Date(u.muted_until) > new Date() ? u.muted_until : null,
      muteReason: u.mute_reason,
      muteShown: u.mute_shown || null,
      banShown: u.ban_shown || null,
      voiceMutedUntil: u.voice_muted_until && new Date(u.voice_muted_until) > new Date() ? u.voice_muted_until : null,
      voiceMuteReason: u.voice_mute_reason,
      globalMic: Boolean(u.global_mic),
      joined: u.created_at,
      lastSeen: u.last_seen_at,
      messages: u.messages,
      reported: u.reported,
    })),
  });
}

// ---------- Staff: voice chat ----------
export async function voiceMute(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const body = await readJson(request);
  const minutes = Number(body.minutes);
  if (!validMinutes(minutes)) throw new HttpError(400, "Choose a mute length (1 minute to 1 year).");
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  const reason = cleanReason(body.reason);
  const shown = cleanReason(body.shownReason);
  const rows = await sql.transaction([
    sql`UPDATE users SET voice_muted_until = now() + make_interval(mins => ${minutes}), voice_mute_reason = ${reason || null}, voice_mute_shown = ${shown || null}
         WHERE id = ${target.id} RETURNING voice_muted_until`,
    audit(sql, actor.id, "voice.mute", { userId: target.id, details: { minutes, reason, shown } }),
  ]);
  await voiceEvent(env, { type: "voice_mute", userId: Number(target.id), until: rows[0][0].voice_muted_until, reason: shown });
  await tellMember(env, target.id, "You've been muted in voice", `Nobody can hear you in voice for ${muteLength(minutes)}.${shown ? ` Reason: ${shown}` : ""}`);
  return json({ ok: true });
}

export async function voiceUnmute(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  await sql.transaction([
    sql`UPDATE users SET voice_muted_until = NULL, voice_mute_reason = NULL, voice_mute_shown = NULL WHERE id = ${target.id}`,
    audit(sql, actor.id, "voice.unmute", { userId: target.id }),
  ]);
  await voiceEvent(env, { type: "voice_unmute", userId: Number(target.id) });
  return json({ ok: true });
}

export async function voiceKick(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const body = await readJson(request).catch(() => ({}));
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  assertCanAct(env, actor, target);
  const reason = cleanReason(body.reason);
  await audit(sql, actor.id, "voice.kick", { userId: target.id, details: { reason } });
  const shown = cleanReason(body.shownReason);
  await voiceEvent(env, { type: "voice_kick", userId: Number(target.id), reason: shown ? `Removed from voice by staff: ${shown}` : "" });
  return json({ ok: true });
}

export async function setGlobalMic(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "admin_panel");
  const body = await readJson(request);
  const allowed = Boolean(body.allowed);
  const sql = getDb(env);
  const target = await loadTarget(sql, Number(params.id));
  if (Number(actor.id) !== Number(target.id) && Number(actor.role_power) <= Number(target.power) && !allowed) {
    throw new HttpError(403, "You can only change this for members with a lower role than yours.");
  }
  await sql.transaction([
    sql`UPDATE users SET global_mic = ${allowed} WHERE id = ${target.id}`,
    audit(sql, actor.id, allowed ? "voice.global_grant" : "voice.global_revoke", { userId: target.id }),
  ]);
  await voiceEvent(env, { type: "global_mic", userId: Number(target.id), allowed });
  return json({ ok: true });
}

// ---------- Staff: reports ----------
export async function listReports(request, env, ctx, url) {
  await requireStaff(request, env, "handle_reports");
  const sql = getDb(env);
  const open = await sql`
    SELECT m.id AS message_id, m.content, m.created_at AS message_at, (m.deleted_at IS NOT NULL) AS deleted,
           c.name AS channel, au.id AS author_id, au.username AS author, ar.key AS author_role,
           count(rp.id)::int AS report_count, min(rp.created_at) AS first_reported,
           json_agg(json_build_object('reporter', ru.username, 'reason', rp.reason, 'at', rp.created_at)
                    ORDER BY rp.created_at) AS reports
      FROM reports rp
      JOIN messages m ON m.id = rp.message_id
      JOIN channels c ON c.id = m.channel_id
      JOIN users au ON au.id = m.user_id
      JOIN roles ar ON ar.id = au.role_id
      JOIN users ru ON ru.id = rp.reporter_id
     WHERE rp.status = 'open'
     GROUP BY m.id, c.name, au.id, ar.key
     ORDER BY min(rp.created_at)
     LIMIT 100`;
  const closed = await sql`
    SELECT DISTINCT ON (m.id) m.id AS message_id, m.content, c.name AS channel, au.username AS author,
           rp.status, rp.resolution, rp.resolved_at, rs.username AS resolved_by
      FROM reports rp
      JOIN messages m ON m.id = rp.message_id
      JOIN channels c ON c.id = m.channel_id
      JOIN users au ON au.id = m.user_id
      LEFT JOIN users rs ON rs.id = rp.resolved_by
     WHERE rp.status <> 'open'
     ORDER BY m.id, rp.resolved_at DESC`;
  closed.sort((a, b) => new Date(b.resolved_at) - new Date(a.resolved_at));
  return json({
    ok: true,
    open: open.map((r) => ({
      messageId: Number(r.message_id),
      content: r.content,
      messageAt: r.message_at,
      deleted: r.deleted,
      channel: r.channel,
      author: { id: Number(r.author_id), username: r.author, role: r.author_role },
      count: r.report_count,
      firstReported: r.first_reported,
      reports: r.reports,
    })),
    closed: closed.slice(0, 30).map((r) => ({
      messageId: Number(r.message_id),
      content: r.content,
      channel: r.channel,
      author: r.author,
      status: r.status,
      resolution: r.resolution,
      resolvedAt: r.resolved_at,
      resolvedBy: r.resolved_by,
    })),
  });
}

export async function resolveReport(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env, "handle_reports");
  const body = await readJson(request);
  const messageId = Number(params.id);
  const outcome = body.outcome === "dismissed" ? "dismissed" : "resolved";
  const note = cleanReason(body.note, 200) || (outcome === "dismissed" ? "No action needed" : "Handled");
  const sql = getDb(env);
  const results = await sql.transaction([
    sql`UPDATE reports SET status = ${outcome}, resolved_by = ${actor.id}, resolved_at = now(), resolution = ${note}
         WHERE message_id = ${messageId} AND status = 'open' RETURNING id`,
    audit(sql, actor.id, outcome === "dismissed" ? "report.dismiss" : "report.resolve", {
      messageId, userId: null, details: { note },
    }),
  ]);
  if (!results[0].length) throw new HttpError(404, "There are no open reports for that message.");
  await notifyReports(env, sql);
  return json({ ok: true });
}

// ---------- Staff: word filter ----------
export async function listWords(request, env) {
  await requireStaff(request, env);
  const sql = getDb(env);
  const rows = await sql`
    SELECT w.id, w.word, w.match, w.created_at, u.username AS added_by
      FROM filter_words w LEFT JOIN users u ON u.id = w.added_by ORDER BY lower(w.word)`;
  return json({ ok: true, words: rows.map((w) => ({ id: w.id, word: w.word, match: w.match, addedBy: w.added_by, createdAt: w.created_at })) });
}

export async function addWord(request, env) {
  const actor = await requireStaff(request, env);
  const body = await readJson(request);
  const word = String(body.word || "").trim().toLowerCase();
  const match = ["contains", "safe"].includes(body.match) ? body.match : "word";
  if (!/^[\p{L}\p{N}' -]{2,40}$/u.test(word)) throw new HttpError(400, "Words must be 2 to 40 letters or numbers.");
  const sql = getDb(env);
  const rows = await sql`
    INSERT INTO filter_words (word, match, added_by) VALUES (${word}, ${match}, ${actor.id})
    ON CONFLICT (word) DO NOTHING RETURNING id`;
  if (!rows.length) throw new HttpError(409, "That word is already on the list.");
  await audit(sql, actor.id, "filter.add", { details: { word, match } });
  await hubBroadcast(env, { type: "words_changed" });
  await voiceEvent(env, { type: "words_changed" });
  return json({ ok: true });
}

export async function removeWord(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const sql = getDb(env);
  const rows = await sql`DELETE FROM filter_words WHERE id = ${Number(params.id)} RETURNING word, match`;
  if (!rows.length) throw new HttpError(404, "That word isn't on the list.");
  await audit(sql, actor.id, "filter.remove", { details: { word: rows[0].word, match: rows[0].match } });
  await hubBroadcast(env, { type: "words_changed" });
  await voiceEvent(env, { type: "words_changed" });
  return json({ ok: true });
}

// ---------- Staff: audit log ----------
export async function listAudit(request, env, ctx, url) {
  const staff = await requireStaff(request, env);
  // Moderators only see the moderation actions (the same list as #Staff Logs). Private entries (who read whose DMs, password
  // changes, deleted staff-channel messages...) are for the owner.
  const only = staff.owner ? null : LOG_ACTIONS;
  const before = url.searchParams.get("before");
  const sql = getDb(env);
  const rows = await sql.query(
    `SELECT a.id, a.action, a.details, a.created_at, a.target_message_id,
            actor.username AS actor, t.username AS target
       FROM audit_log a
       LEFT JOIN users actor ON actor.id = a.actor_id
       LEFT JOIN users t ON t.id = a.target_user_id
      WHERE ($1::bigint IS NULL OR a.id < $1) AND ($2::text[] IS NULL OR a.action = ANY($2::text[]))
      ORDER BY a.id DESC LIMIT 50`,
    [before ? Number(before) : null, only]
  );
  return json({
    ok: true,
    entries: rows.map((r) => ({
      id: Number(r.id),
      action: r.action,
      actor: r.actor,
      target: r.target,
      messageId: r.target_message_id ? Number(r.target_message_id) : null,
      details: r.details,
      at: r.created_at,
    })),
    hasMore: rows.length === 50,
  });
}

export async function staffSummary(request, env) {
  const user = await requireStaff(request, env);
  const sql = getDb(env);
  const power = Number(user.role_power);
  const owner = isOwner(env, user.username, user.platform === "bedrock");
  const panel = owner ? "Control Panel" : power >= ADMIN ? "Admin Panel" : "Staff Panel";
  return json({ ok: true, power, owner, panel, openReports: await openReportCount(sql), openTickets: await openTicketCount(sql), decisions: owner || can(user, "manage_economy") ? await decisionsWaiting(sql, owner) : 0, muteOptions: MUTE_OPTIONS });
}

// ---------- Word filter on/off (one switch for the game and the website) ----------
// Off: bad words aren't checked anywhere. Links, personal info and spam are always checked.
export async function setWebFilter(env, enabled) {
  const sql = getDb(env);
  if (enabled) await sql`DELETE FROM economy_config WHERE key = 'chatfilter_off'`;
  else await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('chatfilter_off', 'true'::jsonb, 'server') ON CONFLICT (key) DO NOTHING`;
  await hubBroadcast(env, { type: "words_changed" }).catch(() => {});
  await voiceEvent(env, { type: "words_changed" }).catch(() => {});
}

export async function chatFilterState(request, env) {
  await requireStaff(request, env);
  const sql = getDb(env);
  const [off] = await sql`SELECT 1 FROM economy_config WHERE key = 'chatfilter_off'`;
  const state = await voiceStub(env).fetch("https://voice/internal/chatfilter").then((r) => r.json()).catch(() => ({}));
  const online = await voiceStub(env).fetch("https://voice/internal/server").then((r) => r.json()).catch(() => null);
  return json({ ok: true, enabled: !off, updated: state.at, serverOnline: Boolean(online) });
}

export async function chatFilterSet(request, env) {
  const actor = await requireStaff(request, env);
  const body = await readJson(request);
  const enabled = Boolean(body.enabled);
  await setWebFilter(env, enabled);
  // and in game (if the server is online; otherwise staff can use /chatfilter there)
  const res = await voiceStub(env).fetch("https://voice/internal/plugin", {
    method: "POST",
    body: JSON.stringify({ type: "chatfilter", enabled, by: `${actor.username} (website)` }),
  }).then((r) => r.json()).catch(() => ({}));
  const sql = getDb(env);
  await audit(sql, actor.id, enabled ? "chatfilter.on" : "chatfilter.off", {});
  return json({ ok: true, enabled, inGame: Boolean(res.sent) });
}

// ---------- Staff: test a message, and the blocked-messages log ----------
export async function filterTest(request, env) {
  await requireStaff(request, env);
  const { checkMessage, compileWordList } = await import("../lib/filter.js");
  const sql = getDb(env);
  const text = String((await readJson(request)).text || "").slice(0, 2000);
  const words = compileWordList(await sql`SELECT word, match FROM filter_words`);
  const [off] = await sql`SELECT 1 FROM economy_config WHERE key = 'chatfilter_off'`;
  const r = checkMessage(text, words);
  return json({ ok: true, passes: r.ok, reason: r.reason || null, message: r.message || null, detail: r.detail || null, filterOff: Boolean(off) });
}

export async function filterBlocks(request, env) {
  await requireStaff(request, env);
  const rows = await getDb(env)`
    SELECT b.id, b.place, b.content, b.reason, b.detail, b.created_at, u.username
      FROM filter_blocks b LEFT JOIN users u ON u.id = b.user_id
     WHERE b.created_at > now() - interval '7 days' ORDER BY b.created_at DESC LIMIT 100`;
  return json({ ok: true, blocks: rows.map((r) => ({ id: Number(r.id), place: r.place, content: r.content, reason: r.reason, detail: r.detail, at: r.created_at, username: r.username })) });
}

// Remember a blocked message for staff (kept 7 days). Never throws.
export async function logBlock(env, { userId, place, content, reason, detail }) {
  try {
    await getDb(env)`INSERT INTO filter_blocks (user_id, place, content, reason, detail)
                     VALUES (${userId || null}, ${String(place).slice(0, 40)}, ${String(content || "").slice(0, 500)}, ${String(reason || "").slice(0, 30)}, ${detail ? String(detail).slice(0, 200) : null})`;
  } catch (e) { console.error("filter log failed", e); }
}

// ---------- telling the member (a notification in their inbox, and on their phone when they allow it) ----------
function muteLength(minutes) {
  if (minutes >= 1440 * 365) return "a very long time";
  const plural = (v, w) => `${v} ${w}${v === 1 ? "" : "s"}`;
  if (minutes >= 1440) return minutes % 1440 === 0 ? plural(minutes / 1440, "day") : `${plural(Math.floor(minutes / 1440), "day")} ${plural(Math.round((minutes % 1440) / 60), "hour")}`.replace(/ 0 hours$/, "");
  if (minutes >= 60) return minutes % 60 === 0 ? plural(minutes / 60, "hour") : `${plural(Math.floor(minutes / 60), "hour")} ${plural(minutes % 60, "minute")}`;
  return plural(minutes, "minute");
}

async function tellMember(env, userId, title, body) {
  try {
    const { notify } = await import("./notify.js");
    await notify(env, [Number(userId)], "community", { title, body: body.slice(0, 200), url: "/community", tag: `mod-${userId}-${Date.now()}` });
  } catch (e) { console.error("couldn't tell the member", e); }
}

// "You are muted ..." with the reason staff chose to show (chat and DMs).
export function mutedText(until, shown) {
  return `You are muted until ${new Date(until).toUTCString().replace(" GMT", " UTC")}.${shown ? ` Reason: ${shown}` : ""}`;
}

// One mute everywhere: a website mute also mutes them in game (chat, /tell, /dm), right away when the server is online.
// (The game also asks on join, so a mute made while the server was off still counts.)
async function muteInGame(env, sql, userId, minutes, shown) {
  try {
    const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${userId}`;
    if (!p?.xuid) return;
    const { toPlugin } = await import("./economy.js");
    await toPlugin(env, { type: "web_mute", xuid: String(p.xuid), name: p.gamertag, until: minutes ? Date.now() + minutes * 60000 : 0, reason: shown || "" });
  } catch (e) { console.error("couldn't mute in game", e); }
}

// A game mute (/mod) also mutes their linked website account (chat and DMs), and unmute lifts both.
export async function muteFromGame(env, sql, xuid, minutes, reason) {
  const [u] = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${xuid}`;
  if (!u) return;
  if (minutes > 0) {
    await sql`UPDATE users SET muted_until = now() + make_interval(mins => ${minutes}), mute_shown = ${reason || null},
                               mute_reason = coalesce(mute_reason, 'Muted in game') WHERE id = ${u.id}`;
    await tellMember(env, u.id, "You've been muted", `You can't send messages for ${muteLength(minutes)}.${reason ? ` Reason: ${reason}` : ""}`);
  } else {
    await sql`UPDATE users SET muted_until = NULL, mute_reason = NULL, mute_shown = NULL WHERE id = ${u.id}`;
  }
  await memberUpdated(env, sql, u.id);
}

// ---------- Member card: staff notes and the full punishment history ----------
const RECORD_ACTIONS = ["user.mute", "user.unmute", "user.ban", "user.unban", "voice.mute", "voice.unmute", "voice.kick", "message.delete"];
const LABELS = { "user.mute": "Muted", "user.unmute": "Unmuted", "user.ban": "Banned", "user.unban": "Unbanned", "voice.mute": "Muted in voice",
  "voice.unmute": "Unmuted in voice", "voice.kick": "Removed from voice", "message.delete": "Message deleted",
  warn: "Warned in game", mute: "Muted in game", unmute: "Unmuted in game", kick: "Kicked from the game", ban: "Banned from the game", unban: "Unbanned from the game" };

// GET /api/mod/members/:id/record -> { notes, history }  (staff)
export async function memberRecord(request, env, ctx, url, params) {
  await requireStaff(request, env);
  const sql = getDb(env);
  const id = Number(params.id);
  const [u] = await sql`SELECT u.id, pl.xuid FROM users u LEFT JOIN players pl ON pl.uuid = u.mc_uuid WHERE u.id = ${id}`;
  if (!u) throw new HttpError(404, "That member doesn't exist.");
  const [notes, web, game] = await Promise.all([
    sql`SELECT n.id, n.body, n.created_at, a.username AS author, n.author_id FROM staff_notes n LEFT JOIN users a ON a.id = n.author_id
         WHERE n.user_id = ${id} ORDER BY n.created_at DESC LIMIT 100`,
    sql`SELECT l.action, l.details, l.created_at, a.username AS actor FROM audit_log l LEFT JOIN users a ON a.id = l.actor_id
         WHERE l.target_user_id = ${id} AND l.action = ANY(${RECORD_ACTIONS}) ORDER BY l.created_at DESC LIMIT 100`,
    u.xuid ? sql`SELECT kind, reason, minutes, by_name, created_at FROM game_punishments WHERE xuid = ${u.xuid} ORDER BY created_at DESC LIMIT 100` : [],
  ]);
  const len = (m) => (!m ? "" : m >= 525600 ? "permanent" : m >= 1440 ? `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? "" : "s"}`
    : m >= 60 ? `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? "" : "s"}` : `${m} min`);
  const history = [
    ...web.map((r) => ({ where: "website", what: LABELS[r.action] || r.action, at: r.created_at, by: r.actor || "Staff",
      length: len(Number(r.details?.minutes) || 0), shown: r.details?.shown || "", note: r.details?.reason || "" })),
    ...game.map((r) => ({ where: "game", what: LABELS[r.kind] || r.kind, at: r.created_at, by: String(r.by_name || "Staff").replace(/ \(in game\)$/, ""),
      length: len(Number(r.minutes) || 0), shown: r.reason || "", note: "" })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 150);
  return json({ ok: true,
    notes: notes.map((n) => ({ id: Number(n.id), body: n.body, at: n.created_at, author: n.author || "Staff", authorId: n.author_id ? Number(n.author_id) : null })),
    history });
}

// POST /api/mod/members/:id/notes { body }  (staff)
export async function addStaffNote(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const b = await readJson(request);
  const body = String(b.body || "").replace(/\r/g, "").trim().slice(0, 1000);
  if (!body) throw new HttpError(400, "Write a note first.");
  const sql = getDb(env);
  const [u] = await sql`SELECT id FROM users WHERE id = ${Number(params.id)}`;
  if (!u) throw new HttpError(404, "That member doesn't exist.");
  await sql`INSERT INTO staff_notes (user_id, author_id, body) VALUES (${u.id}, ${actor.id}, ${body})`;
  return json({ ok: true });
}

// POST /api/mod/notes/:id/delete  (the note's author, or an Admin who can ban)
export async function deleteStaffNote(request, env, ctx, url, params) {
  const actor = await requireStaff(request, env);
  const sql = getDb(env);
  const [n] = await sql`SELECT id, author_id FROM staff_notes WHERE id = ${Number(params.id)}`;
  if (!n) throw new HttpError(404, "That note is already gone.");
  if (Number(n.author_id) !== Number(actor.id) && !can(actor, "ban_members")) throw new HttpError(403, "You can only delete your own notes.");
  await sql`DELETE FROM staff_notes WHERE id = ${n.id}`;
  return json({ ok: true });
}
