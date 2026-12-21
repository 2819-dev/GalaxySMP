// In-game phones (GalaxyLink /phone, the Phone item): what the Community and Camera apps need from the website.
// The game reaches these through POST /api/plugin/biz (bizgame.js), which runs them as the player.
//
// GET  /api/phone/community              channels the member can read, with unread counts (join/leave lines never count)
// GET  /api/phone/community/:id          the newest messages of a channel (no join/leave lines), and marks it read
// POST /api/phone/community/:id/send     { text } posts as the member through the chat hub: same filter, spam limits, slow
//                                        mode, mutes and posting rights as the website, and it shows in game chat like any message
// POST /api/phone/photo                  { image (PNG base64, w, h), channelId, caption } a Camera photo shared in a channel.
//                                        Only from the game (the picture is drawn by the game server from the world), so it
//                                        isn't the Galaxy+ chat-picture perk; staff can still turn uploads off for a member.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { HISTORY_PAGE, loadHistory } from "../chat/messages.js";
import { hubStub, unreadCounts } from "./chat.js";
import { readImage } from "./uploads.js";
import { fromGame } from "./bizgame.js";

const SHOWN = 20;   // messages a phone shows at once

async function readableChannel(sql, user, id) {
  const [c] = await sql`SELECT id, slug, name, kind, staff_only, hidden, min_post_power FROM channels WHERE id = ${Number(id) || 0}`;
  if (!c || c.kind !== "text" || c.hidden || (c.staff_only && !can(user, "staff_chat"))) throw new HttpError(404, "That channel isn't there any more.");
  return c;
}

// The text a phone shows for one message (pictures, voice and polls as a word).
export function phoneLine(m) {
  const extra = m.image ? "[picture]" : m.audio ? "[voice message]" : m.pollId ? "[poll]" : "";
  const text = String(m.content || "").replace(/§/g, "").replace(/\s+/g, " ").trim();
  return [text, extra].filter(Boolean).join(" ").slice(0, 300);
}

// GET /api/phone/community
export async function channels(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const rows = await sql`
    SELECT c.id, c.slug, c.name, c.topic, c.min_post_power, cat.name AS category
      FROM channels c LEFT JOIN categories cat ON cat.id = c.category_id
     WHERE c.kind = 'text' AND NOT c.hidden AND (NOT c.staff_only OR ${can(user, "staff_chat")})
     ORDER BY cat.position NULLS LAST, c.position, c.id`;
  const unread = await unreadCounts(sql, user, rows.map((r) => r.id));
  const canPost = (c) => Number(c.min_post_power) <= 10 || can(user, "post_staff_channels");
  return json({
    ok: true,
    channels: rows.map((c) => ({ id: Number(c.id), slug: c.slug, name: c.name, topic: String(c.topic || "").slice(0, 120), category: c.category || "",
      unread: unread[c.id]?.n || 0, mentions: unread[c.id]?.mentions || 0, canPost: canPost(c) })),
  });
}

// GET /api/phone/community/:id
export async function channel(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const c = await readableChannel(sql, user, params.id);
  // a page of history, without the join/leave lines; older pages if the newest are all join/leave lines
  let msgs = [], before = null;
  for (let i = 0; i < 3 && msgs.length < SHOWN; i++) {
    const page = await loadHistory(sql, c.id, before);
    if (!page.length) break;
    msgs = [...page.filter((m) => m.kind !== "presence"), ...msgs];
    if (page.length < HISTORY_PAGE) break;
    before = page[0].id;
  }
  msgs = msgs.slice(-SHOWN);
  const [{ last }] = await sql`SELECT coalesce(max(id), 0) AS last FROM messages WHERE channel_id = ${c.id}`;
  await sql`INSERT INTO channel_reads (user_id, channel_id, last_id) VALUES (${user.id}, ${c.id}, ${last})
            ON CONFLICT (user_id, channel_id) DO UPDATE SET last_id = greatest(channel_reads.last_id, EXCLUDED.last_id)`;
  return json({
    ok: true,
    channel: { id: Number(c.id), slug: c.slug, name: c.name, canPost: Number(c.min_post_power) <= 10 || can(user, "post_staff_channels") },
    messages: msgs.map((m) => ({ id: m.id, from: m.author.username, bot: m.bot, game: m.fromGame, at: m.createdAt, text: phoneLine(m),
      replyTo: m.replyTo ? m.replyTo.username : null })),
  });
}

// Sends a message as this member through the chat hub (it checks and saves it exactly like a message typed on the website).
async function hubSend(env, user, msg) {
  const hubUser = { id: Number(user.id), username: user.username, power: Number(user.role_power), perms: user.perms || [], owner: Boolean(user.owner),
    readOnly: Boolean(user.acting_by) };
  const res = await hubStub(env).fetch("https://hub/internal/send", { method: "POST", body: JSON.stringify({ user: hubUser, msg }) });
  const r = await res.json().catch(() => ({}));
  if (r.type === "sent") return Number(r.id);
  throw new HttpError(400, r.message || "That message couldn't be sent. Try again.");
}

// POST /api/phone/community/:id/send { text }
export async function send(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const c = await readableChannel(sql, user, params.id);
  const body = await readJson(request, 4096);
  const text = String(body.text || "").replace(/§/g, "").trim();
  if (!text) throw new HttpError(400, "Write a message first.");
  await hubSend(env, user, { channelId: Number(c.id), content: text.slice(0, 2000), nonce: `phone-${Date.now()}` });
  return json({ ok: true, message: `Sent to #${c.name}.` });
}

// POST /api/phone/photo { image: { mime, data, width, height }, channelId, caption }
export async function photo(request, env) {
  if (!fromGame(request)) throw new HttpError(403, "Photos are shared from the Camera app on a phone in game.");
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const [u] = await sql`SELECT uploads_blocked FROM users WHERE id = ${user.id}`;
  if (u?.uploads_blocked) throw new HttpError(403, "Staff turned off picture uploads for your account.");
  await rateLimit(env, "AUTH_LIMITER", `phonephoto:${user.id}`);
  const body = await readJson(request, 400_000);
  const c = await readableChannel(sql, user, body.channelId);
  const img = readImage(body.image, 256 * 1024);
  if (img.mime !== "image/png") throw new HttpError(400, "That photo couldn't be read.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM message_images WHERE user_id = ${user.id} AND created_at > now() - interval '1 hour'`;
  if (n >= 20) throw new HttpError(429, "You've shared a lot of photos this hour. Try again later.");
  const [row] = await sql`INSERT INTO message_images (user_id, mime, width, height, data, source)
                          VALUES (${user.id}, ${img.mime}, ${img.w}, ${img.h}, decode(${img.b64}, 'base64'), 'camera') RETURNING id`;
  const caption = String(body.caption || "").replace(/§/g, "").trim().slice(0, 300);
  try {
    await hubSend(env, user, { channelId: Number(c.id), content: caption, imageId: Number(row.id), nonce: `photo-${row.id}` });
  } catch (e) {
    await sql`DELETE FROM message_images WHERE id = ${row.id} AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.image_id = ${row.id})`.catch(() => {});
    throw e;
  }
  return json({ ok: true, message: `Your photo is in #${c.name}.` });
}
