// Account settings (the profile menu in the top right > Account): profile, subscription, purchases,
// password, signed-in devices and blocked members. Notification settings live in notify.js.
import { trustFor } from "../lib/trust.js";
import { balance as creditBalance, history as creditHistory } from "../store/credits.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser, readCookie, getUser } from "../lib/auth.js";
import { sha256 } from "../lib/crypto.js";
import { baseName, isOwner } from "../lib/names.js";
import { limit, clientIp } from "../lib/ratelimit.js";
import { headUrlFor } from "./heads.js";
import { rankOf } from "../chat/messages.js";
import { displayRank, loadPlanPriority } from "./ranks.js";
import { PLANS } from "./plans.js";
import { SHOP_ITEMS } from "../store/shop.js";

async function profileRow(sql, userId) {
  const [u] = await sql`
    SELECT u.id, u.username, u.platform, u.created_at, u.muted_until, r.power, u.real_name, u.real_name_hidden, u.wishlist_hidden, u.look_theme, u.look_title, u.look_frame, u.onboarded_at, u.show_activity, u.bio, u.interests, u.profile_color,
           p.xuid, p.gamertag, p.head_at, p.gamerpic_at, p.balance_cents, p.playtime_s, p.streak, p.extra_plots, p.extra_shop_plots,
           p.cosmetics, p.night_vision_until, p.first_seen, p.last_seen, (p.online_at > now() - interval '150 seconds') AS in_game,
           rk.name AS rank_name, rk.prefix AS rank_prefix, rk.color AS rank_color, rk.icon AS rank_icon, rk.gradient AS rank_gradient,
           rk.position AS rank_position, rk.priority AS rank_priority,
           s.plan, s.expires_at AS plan_expires
      FROM users u JOIN roles r ON r.id = u.role_id
      LEFT JOIN players p ON p.uuid = u.mc_uuid
      LEFT JOIN player_top_rank pr ON pr.xuid = p.xuid LEFT JOIN ranks rk ON rk.id = pr.rank_id
      LEFT JOIN subscriptions s ON s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())
     WHERE u.id = ${userId}`;
  return u;
}

// Small and fast: what the header's profile button needs (every page).
export async function headerMe(request, env) {
  const user = await getUser(request, env);
  if (!user) return json({ ok: true, user: null });
  const sql = getDb(env);
  const u = await profileRow(sql, user.id);
  const rank = displayRank(rankOf(u), u.plan, await loadPlanPriority(sql), PLANS);
  return json({
    ok: true,
    user: {
      id: Number(u.id), username: u.username, head: headUrlFor(u), rank, plan: u.plan || null,
      money: u.balance_cents == null ? null : Number(u.balance_cents) / 100, inGame: Boolean(u.in_game),
      staff: Number(u.power) >= 50,
      panel: Number(u.power) < 50 ? null : isOwner(env, user.username, user.platform === "bedrock") ? "Control Panel" : Number(u.power) >= 100 ? "Admin Panel" : "Staff Panel",
      onboarding: !u.onboarded_at && !user.acting_by, // still has to do the welcome steps
      acting: user.acting_by ? { by: user.acting_by_name } : null,  // the owner is looking as this member
      skin: u.look_theme || null,  // the website theme they picked (Season Pass unlock)
      inbox: await (await import("./notify.js")).unreadCount(sql, user.id).catch(() => 0),  // the bell's number
    },
  }, 200, { "Cache-Control": "no-store" });
}

export async function getAccount(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const u = await profileRow(sql, user.id);
  const [orders, sessions, blocked] = await Promise.all([
    u.xuid ? sql`SELECT item, option, price_cents, source, given_by, created_at FROM shop_orders WHERE xuid = ${u.xuid} ORDER BY id DESC LIMIT 50` : [],
    sql`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${user.id} AND expires_at > now()`,
    sql`SELECT b.blocked_id, x.username FROM dm_blocks b JOIN users x ON x.id = b.blocked_id WHERE b.user_id = ${user.id} ORDER BY x.username`,
  ]);
  const credits = { balance: await creditBalance(sql, user.id) / 100, history: await creditHistory(sql, user.id, 30) };
  const plan = u.plan ? PLANS[u.plan] : PLANS.free;
  return json({
    ok: true,
    profile: {
      username: u.username, platform: u.platform, joined: u.created_at, gamertag: u.gamertag || null, head: headUrlFor(u),
      rank: displayRank(rankOf(u), u.plan, await loadPlanPriority(sql), PLANS),
      money: u.balance_cents == null ? null : Number(u.balance_cents) / 100,
      playtimeH: Math.round(Number(u.playtime_s || 0) / 360) / 10, streak: u.streak || 0,
      firstSeen: u.first_seen, lastSeen: u.last_seen, inGame: Boolean(u.in_game),
      mutedUntil: u.muted_until && new Date(u.muted_until) > new Date() ? u.muted_until : null,
    },
    subscription: {
      plan: u.plan || "free", name: plan.name, price: plan.price, gameCost: plan.gameCost, perks: plan.perks,
      expires: u.plan_expires || null, extraPlots: u.extra_plots || 0, extraShopPlots: u.extra_shop_plots || 0,
      cosmetics: (u.cosmetics || []).map((id) => SHOP_ITEMS[id]?.name || id),
      nightVisionUntil: u.night_vision_until && new Date(u.night_vision_until) > new Date() ? u.night_vision_until : null,
    },
    orders: orders.map((o) => ({
      item: SHOP_ITEMS[o.item]?.name || (o.item.startsWith("plan:") ? PLANS[o.item.slice(5)]?.name : null) || o.item,
      option: o.option ? SHOP_ITEMS[o.item]?.options?.find((x) => x.id === o.option)?.name || o.option : null,
      price: o.price_cents / 100, source: o.source, at: o.created_at,
    })),
    credits,
    realName: u.real_name || null, realNameHidden: Boolean(u.real_name_hidden), wishlistHidden: Boolean(u.wishlist_hidden), showActivity: u.show_activity !== false, hasXbox: Boolean(u.xuid),
    social: { bio: u.bio || "", interests: u.interests || [], color: u.profile_color || null },
    sessions: sessions[0].n,
    trust: await trustFor(env, sql, user.id).catch(() => null),
    blocked: blocked.map((b) => ({ id: Number(b.blocked_id), username: b.username })),
  });
}

export async function changePassword(request, env) {
  const user = await requireUser(request, env);
  await limit(env, "AUTH_LIMITER", "password:" + clientIp(request));
  const body = await readJson(request);
  const current = String(body.current || "");
  const next = String(body.next || "");
  if (next.length < 8) throw new HttpError(400, "Your new password must be at least 8 characters.");
  if (new TextEncoder().encode(next).length > 72) throw new HttpError(400, "Passwords can be at most 72 characters.");
  if (next.toLowerCase().includes(baseName(user.username))) throw new HttpError(400, "Your password cannot contain your username.");
  if (next === current) throw new HttpError(400, "Choose a password that's different from your current one.");
  const sql = getDb(env);
  const [ok] = await sql`SELECT password_hash = crypt(${current}, password_hash) AS ok FROM users WHERE id = ${user.id}`;
  if (!ok?.ok) throw new HttpError(400, "Your current password isn't right.");
  await sql`UPDATE users SET password_hash = crypt(${next}, gen_salt('bf', 10)) WHERE id = ${user.id}`;
  // other devices are signed out; this one stays signed in
  const mine = await sha256(readCookie(request) || "");
  await sql`DELETE FROM sessions WHERE user_id = ${user.id} AND token_hash <> ${mine}`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'account.password', '{}'::jsonb)`;
  return json({ ok: true });
}

export async function signOutOthers(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const mine = await sha256(readCookie(request) || "");
  const gone = await sql`DELETE FROM sessions WHERE user_id = ${user.id} AND token_hash <> ${mine} RETURNING 1`;
  return json({ ok: true, signedOut: gone.length });
}

// POST /api/account/real-name { hidden } : who can see the real name staff added
export async function setRealNameVisibility(request, env) {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  const sql = getDb(env);
  await sql`UPDATE users SET real_name_hidden = ${Boolean(body.hidden)} WHERE id = ${user.id}`;
  return json({ ok: true, hidden: Boolean(body.hidden) });
}

// ---------- Download my data (Account settings > Privacy) ----------
// GET /api/account/export: a JSON copy of what the website keeps about you. Never includes your password, sign-in
// tokens, two-step secret or other people's private details; direct messages are only the ones you sent.
export async function exportMyData(request, env) {
  const me = await requireUser(request, env);
  if (me.acting_by || me.owner_as) throw new HttpError(403, "This can only be done from your own sign-in.");
  await limit(env, "AUTH_LIMITER", "export:" + me.id);
  const sql = getDb(env);
  const safe = (q) => q.catch(() => []);   // one missing table must never break the whole download
  const u = await profileRow(sql, me.id);
  const [orders, ledger, friends, blocked, prefs, wishes, chat, dms, tickets, devices, badges, referrals] = await Promise.all([
    u.xuid ? safe(sql`SELECT item, option, price_cents, source, created_at FROM shop_orders WHERE xuid = ${u.xuid} ORDER BY id DESC LIMIT 1000`) : [],
    safe(sql`SELECT delta_cents, reason, detail, created_at FROM credit_ledger WHERE user_id = ${me.id} ORDER BY id DESC LIMIT 2000`),
    safe(sql`SELECT x.username, f.status, f.created_at, f.accepted_at FROM friends f JOIN users x ON x.id = CASE WHEN f.a = ${me.id} THEN f.b ELSE f.a END
              WHERE f.a = ${me.id} OR f.b = ${me.id} ORDER BY x.username`),
    safe(sql`SELECT x.username, b.created_at FROM dm_blocks b JOIN users x ON x.id = b.blocked_id WHERE b.user_id = ${me.id} ORDER BY x.username`),
    safe(sql`SELECT prefs FROM notification_prefs WHERE user_id = ${me.id}`),
    safe(sql`SELECT item, created_at FROM wishlist WHERE user_id = ${me.id} ORDER BY created_at DESC`),
    safe(sql`SELECT c.name AS channel, m.content, m.created_at FROM messages m JOIN channels c ON c.id = m.channel_id
              WHERE m.user_id = ${me.id} AND m.deleted_at IS NULL AND m.kind IS DISTINCT FROM 'presence' ORDER BY m.id DESC LIMIT 5000`),
    safe(sql`SELECT x.username AS "to", m.body, m.via, m.created_at FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id
              JOIN users x ON x.id = CASE WHEN t.user_a = ${me.id} THEN t.user_b ELSE t.user_a END
              WHERE m.sender_id = ${me.id} AND m.body <> '' ORDER BY m.id DESC LIMIT 5000`),
    safe(sql`SELECT subject, status, label, created_at FROM tickets WHERE user_id = ${me.id} ORDER BY id DESC LIMIT 200`),
    safe(sql`SELECT user_agent, created_at, last_used_at FROM sessions WHERE user_id = ${me.id} AND expires_at > now() AND acting_by IS NULL AND owner_as IS NULL`),
    safe(sql`SELECT b.name, ub.awarded_at FROM user_badges ub JOIN badges b ON b.id = ub.badge_id WHERE ub.user_id = ${me.id}`),
    safe(sql`SELECT count(*)::int AS n FROM users WHERE referred_by = ${me.id}`),
  ]);
  const body = {
    about: "A copy of the data GalaxySMP keeps for your account, made " + new Date().toISOString() + ". Your password, sign-in tokens and two-step secret are never included.",
    account: {
      username: u.username, platform: u.platform, joined: u.created_at, bio: u.bio || "", interests: u.interests || [],
      profileColor: u.profile_color || null, realName: u.real_name || null, realNameHidden: Boolean(u.real_name_hidden),
      wishlistHidden: Boolean(u.wishlist_hidden), showXboxActivity: u.show_activity !== false,
    },
    player: u.xuid ? {
      gamertag: u.gamertag || null, xuid: u.xuid, firstSeen: u.first_seen, lastSeen: u.last_seen,
      playtimeHours: Math.round(Number(u.playtime_s || 0) / 360) / 10, streak: u.streak || 0, money: Number(u.balance_cents || 0) / 100,
      plan: u.plan || null, planExpires: u.plan_expires || null, extraPlots: u.extra_plots || 0, extraShopPlots: u.extra_shop_plots || 0, cosmetics: u.cosmetics || [],
    } : null,
    badges: badges.map((b) => ({ name: b.name, awarded: b.awarded_at })),
    purchases: orders.map((o) => ({ item: o.item, option: o.option, price: o.price_cents / 100, source: o.source, at: o.created_at })),
    galaxyCredits: { balance: await creditBalance(sql, me.id).then((c) => c / 100).catch(() => 0),
      history: ledger.map((l) => ({ amount: Number(l.delta_cents) / 100, reason: l.reason, detail: l.detail, at: l.created_at })) },
    friends: friends.map((f) => ({ username: f.username, status: f.status, since: f.accepted_at || f.created_at })),
    blockedMembers: blocked.map((b) => ({ username: b.username, at: b.created_at })),
    notificationPreferences: prefs[0]?.prefs || {},
    wishlist: wishes.map((w) => ({ item: w.item, at: w.created_at })),
    communityMessages: chat.map((m) => ({ channel: m.channel, text: m.content, at: m.created_at })),
    directMessagesYouSent: dms.map((m) => ({ to: m.to, text: m.body, from: m.via, at: m.created_at })),
    supportTickets: tickets.map((t) => ({ subject: t.subject, status: t.status, topic: t.label, opened: t.created_at })),
    signedInDevices: devices.map((d) => ({ device: deviceName(d.user_agent), signedIn: d.created_at, lastUsed: d.last_used_at })),
    peopleYouInvited: referrals[0]?.n || 0,
  };
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(body, null, 2), { status: 200, headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="galaxysmp-my-data-${day}.json"`,
    "Cache-Control": "no-store",
  } });
}

// ---------- Signed-in devices (Account settings) ----------
// A readable name for a browser: "Chrome on Windows", "Safari on iPhone"...
function deviceName(ua) {
  ua = String(ua || "");
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Xbox/.test(ua) ? "Xbox" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  if (!br && !os) return "Unknown device";
  return br && os ? `${br} on ${os}` : br || os;
}
const deviceKind = (ua) => (/iPhone|Android.*Mobile|Mobile/.test(ua || "") ? "phone" : /iPad|Tablet/.test(ua || "") ? "tablet" : "computer");

// GET /api/account/devices
export async function listDevices(request, env) {
  const me = await requireUser(request, env);
  const sql = getDb(env);
  const rows = await sql`SELECT token_hash, user_agent, created_at, last_used_at FROM sessions
                          WHERE user_id = ${me.id} AND expires_at > now() AND acting_by IS NULL AND owner_as IS NULL
                          ORDER BY coalesce(last_used_at, created_at) DESC LIMIT 50`;
  return json({ ok: true, devices: rows.map((r) => ({ id: r.token_hash.slice(0, 16), name: deviceName(r.user_agent), kind: deviceKind(r.user_agent),
    signedIn: r.created_at, lastUsed: r.last_used_at || r.created_at, current: r.token_hash === me.session_hash })) });
}

// POST /api/account/devices/sign-out { id } (one device) or { others: true } (everywhere except here)
export async function signOutDevices(request, env) {
  const me = await requireUser(request, env);
  if (me.acting_by || me.owner_as) throw new HttpError(403, "You can't do that while looking at the site as someone else.");
  const b = await readJson(request);
  const sql = getDb(env);
  if (b.others) {
    const r = await sql`DELETE FROM sessions WHERE user_id = ${me.id} AND token_hash <> ${me.session_hash} AND acting_by IS NULL AND owner_as IS NULL RETURNING 1`;
    return json({ ok: true, count: r.length });
  }
  const id = String(b.id || "");
  if (!/^[0-9a-f]{16}$/.test(id)) throw new HttpError(400, "Pick a device.");
  if (me.session_hash.startsWith(id)) throw new HttpError(400, "That's this device. Use Sign out instead.");
  await sql`DELETE FROM sessions WHERE user_id = ${me.id} AND left(token_hash, 16) = ${id} AND acting_by IS NULL AND owner_as IS NULL`;
  return json({ ok: true });
}
