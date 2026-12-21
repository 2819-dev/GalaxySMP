// Clubs: player groups around a shared interest (builders, fishers, a band...), with a badge, a private chat and a
// hangout spot in game.
//   * Anyone linked can start a club (up to MAX_OWNED) and be in up to MAX_CLUBS. A club is open (anyone joins) or
//     ask-to-join (the owner or an officer accepts). The owner and officers can also invite people.
//   * The badge is a small icon in the club's colour. It shows next to members' names in the club chat, on the club
//     card, and in game in /club.
//   * The chat is only for members: on the website and in game (/club <message>, or /club to pick a club).
//   * The hangout is a place in game: the owner or an officer stands there and sets it (/club > the club > Set hangout
//     here); members teleport there with /club.
// Lives in Community > #Town Chat > Clubs (no page of its own).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { headUrlFor } from "./heads.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";
import { checkSecret } from "./plugin.js";
import { isStaff, myPlayer, needPlayer, gamePlayer, filtered, optional, userIdsOf, cleanSpot } from "./funcommon.js";

export const BADGES = ["star", "flame", "heart", "music", "fish", "sword", "gem", "crown", "leaf", "paw", "rocket", "castle", "palette", "camera",
  "compass", "anchor", "dragon", "ghost", "clover", "trophy", "flower", "bolt", "pickaxe", "car"];
export const COLORS = ["#2457eb", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#64748b"];
const MAX_CLUBS = 5;        // clubs a player can be in
const MAX_OWNED = 2;        // clubs a player can own
const MAX_MEMBERS = 100;
const ROLE = { owner: "Owner", officer: "Officer", member: "Member" };
const URL = (id) => `/community#town-chat/clubs${id ? `/${id}` : ""}`;

async function membership(sql, clubId, xuid) {
  if (!xuid) return null;
  const [m] = await sql`SELECT role, joined_at FROM club_members WHERE club_id = ${clubId} AND xuid = ${xuid}`;
  return m || null;
}
async function memberXuids(sql, clubId) {
  return (await sql`SELECT xuid FROM club_members WHERE club_id = ${clubId}`).map((r) => r.xuid);
}
function clubOut(c) {
  return { id: Number(c.id), name: c.name, about: c.about, badge: c.badge, color: c.color, joinMode: c.join_mode, members: Number(c.members || 0),
    hangout: c.home ? { label: c.home_label || "Hangout", x: Math.round(c.home.x), y: Math.round(c.home.y), z: Math.round(c.home.z), dim: c.home.dim } : null,
    owner: c.owner_name || null, createdAt: c.created_at };
}
async function sayInClub(env, sql, club, who, text, fromGame = false) {
  await sql`INSERT INTO club_messages (club_id, xuid, name, body, from_game) VALUES (${club.id}, ${who.xuid}, ${who.name}, ${text}, ${fromGame})`;
  await toPlugin(env, { type: "clubtalk", clubId: Number(club.id), club: club.name, badge: club.badge, color: club.color, name: who.name, text, members: await memberXuids(sql, club.id) }).catch(() => {});
}
async function systemLine(env, sql, club, text) {
  await sql`INSERT INTO club_messages (club_id, xuid, name, body) VALUES (${club.id}, NULL, 'Club', ${text})`;
}

// GET /api/clubs   (every club, mine first)
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const rows = await sql`SELECT c.*, p.gamertag AS owner_name, (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members,
                                (SELECT role FROM club_members m WHERE m.club_id = c.id AND m.xuid = ${me?.xuid || ""}) AS my_role,
                                (SELECT kind FROM club_requests r WHERE r.club_id = c.id AND r.xuid = ${me?.xuid || ""}) AS my_request,
                                (SELECT max(cm.created_at) FROM club_messages cm WHERE cm.club_id = c.id AND cm.deleted_at IS NULL) AS last_message
                           FROM clubs c LEFT JOIN players p ON p.xuid = c.owner_xuid
                          ORDER BY (SELECT role FROM club_members m WHERE m.club_id = c.id AND m.xuid = ${me?.xuid || ""}) IS NULL, members DESC, c.id LIMIT 300`;
  return json({
    ok: true, badges: BADGES, colors: COLORS, limits: { clubs: MAX_CLUBS, owned: MAX_OWNED, members: MAX_MEMBERS },
    me: { linked: Boolean(me), staff: isStaff(user), name: me?.name || null },
    clubs: rows.map((c) => ({ ...clubOut(c), myRole: c.my_role || null, myRequest: c.my_request || null, lastMessage: c.last_message })),
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/clubs/:id   (members; requests for the owner and officers)
export async function detail(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const [c] = await sql`SELECT c.*, p.gamertag AS owner_name, (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members FROM clubs c LEFT JOIN players p ON p.xuid = c.owner_xuid WHERE c.id = ${Number(params.id) || 0}`;
  if (!c) throw new HttpError(404, "That club doesn't exist any more.");
  const mine = await membership(sql, c.id, me?.xuid);
  const staff = isStaff(user);
  const lead = Boolean(mine && mine.role !== "member") || staff;
  const people = await sql`SELECT m.xuid, m.role, m.joined_at, p.gamertag, p.head_at, p.gamerpic_at, (p.online_at > now() - interval '150 seconds') AS online
                             FROM club_members m JOIN players p ON p.xuid = m.xuid WHERE m.club_id = ${c.id}
                            ORDER BY (m.role = 'owner') DESC, (m.role = 'officer') DESC, p.gamertag`;
  const requests = lead ? await sql`SELECT r.xuid, r.kind, r.created_at, p.gamertag, p.head_at, p.gamerpic_at FROM club_requests r JOIN players p ON p.xuid = r.xuid WHERE r.club_id = ${c.id} ORDER BY r.created_at` : [];
  return json({
    ok: true, club: clubOut(c),
    me: { member: Boolean(mine), role: mine?.role || null, lead, owner: mine?.role === "owner", staff },
    people: people.map((p) => ({ xuid: p.xuid, name: p.gamertag, head: headUrlFor(p), role: p.role, roleName: ROLE[p.role], online: Boolean(p.online), me: p.xuid === me?.xuid })),
    requests: requests.map((r) => ({ xuid: r.xuid, name: r.gamertag, head: headUrlFor(r), kind: r.kind, at: r.created_at })),
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/clubs/:id/chat?after=<id>   (members and staff)
export async function chat(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const id = Number(params.id) || 0;
  if (!(await membership(sql, id, me?.xuid)) && !isStaff(user)) throw new HttpError(403, "Only the club's members can read its chat.");
  const after = Number(url.searchParams.get("after")) || 0;
  const rows = after
    ? await sql`SELECT id, xuid, name, body, from_game, created_at FROM club_messages WHERE club_id = ${id} AND id > ${after} AND deleted_at IS NULL ORDER BY id LIMIT 100`
    : (await sql`SELECT id, xuid, name, body, from_game, created_at FROM club_messages WHERE club_id = ${id} AND deleted_at IS NULL ORDER BY id DESC LIMIT 80`).reverse();
  return json({ ok: true, messages: rows.map((m) => ({ id: Number(m.id), name: m.name, text: m.body, fromGame: m.from_game, at: m.created_at, mine: Boolean(me && m.xuid === me.xuid), system: !m.xuid })) },
    200, { "Cache-Control": "no-store" });
}

// POST /api/clubs/:id/chat { text }
export async function send(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  if (user.muted_until && new Date(user.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
  await rateLimit(env, "POLL_LIMITER", `clubchat:${user.id}`);
  const sql = getDb(env);
  const me = await needPlayer(sql, user);
  const [c] = await sql`SELECT * FROM clubs WHERE id = ${Number(params.id) || 0}`;
  if (!c) throw new HttpError(404, "That club doesn't exist any more.");
  if (!(await membership(sql, c.id, me.xuid))) throw new HttpError(403, "Only the club's members can post here.");
  const text = await filtered(sql, String((await readJson(request)).text || "").trim(), 400, "message");
  await sayInClub(env, sql, c, me, text);
  return json({ ok: true });
}

// ---------- actions ----------
async function cleanClub(sql, b, c = null) {
  const name = (await filtered(sql, String(b.name ?? c?.name ?? "").replace(/\s+/g, " ").trim(), 28, "club's name"));
  if (name.length < 3) throw new HttpError(400, "Give the club a name (at least 3 characters).");
  const [taken] = await sql`SELECT id FROM clubs WHERE lower(name) = lower(${name}) AND id <> ${c?.id || 0}`;
  if (taken) throw new HttpError(409, "There's already a club with that name.");
  return {
    name,
    about: await optional(sql, b.about ?? c?.about, 300, "description"),
    badge: BADGES.includes(b.badge) ? b.badge : (c?.badge || "star"),
    color: COLORS.includes(b.color) ? b.color : (c?.color || COLORS[0]),
    joinMode: b.joinMode === "ask" || b.joinMode === "open" ? b.joinMode : (c?.join_mode || "open"),
  };
}
async function roomFor(sql, xuid) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM club_members WHERE xuid = ${xuid}`;
  if (n >= MAX_CLUBS) throw new HttpError(409, `You can be in ${MAX_CLUBS} clubs at once. Leave one first.`);
}
async function addMember(env, sql, c, xuid, name) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM club_members WHERE club_id = ${c.id}`;
  if (n >= MAX_MEMBERS) throw new HttpError(409, "This club is full.");
  await roomFor(sql, xuid);
  await sql`INSERT INTO club_members (club_id, xuid, role) VALUES (${c.id}, ${xuid}, 'member') ON CONFLICT DO NOTHING`;
  await sql`DELETE FROM club_requests WHERE club_id = ${c.id} AND xuid = ${xuid}`;
  await systemLine(env, sql, c, `${name} joined the club.`);
}

// POST /api/clubs { action, clubId?, ... }
//   create | edit (name, about, badge, color, joinMode), join, cancel, accept (xuid), decline (xuid), invite (name),
//   accept-invite, decline-invite, leave, kick (xuid), officer (xuid, on), transfer (xuid), close, hangout-label (label)
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `clubs:${user.id}`);
  const sql = getDb(env);
  const b = await readJson(request);
  const staff = isStaff(user);
  const me = await needPlayer(sql, user, "so your club works in game too");
  const action = String(b.action || "");
  const [c] = b.clubId ? await sql`SELECT * FROM clubs WHERE id = ${Math.floor(Number(b.clubId) || 0)}` : [];
  const mine = c ? await membership(sql, c.id, me.xuid) : null;
  const needClub = () => { if (!c) throw new HttpError(404, "That club doesn't exist any more."); };
  const needLead = () => { needClub(); if (!(mine && mine.role !== "member") && !staff) throw new HttpError(403, "Only the owner and officers can do that."); };
  const needOwner = () => { needClub(); if (mine?.role !== "owner" && !staff) throw new HttpError(403, "Only the club's owner can do that."); };
  const target = async () => {
    const x = String(b.xuid || "");
    const [m] = await sql`SELECT m.xuid, m.role, p.gamertag FROM club_members m JOIN players p ON p.xuid = m.xuid WHERE m.club_id = ${c.id} AND m.xuid = ${x}`;
    if (!m) throw new HttpError(404, "They're not in this club.");
    return m;
  };
  const ok = (message, extra = {}) => json({ ok: true, message, ...extra });

  if (action === "create") {
    if (user.muted_until && new Date(user.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM clubs WHERE owner_xuid = ${me.xuid}`;
    if (n >= MAX_OWNED && !staff) throw new HttpError(409, `You can own ${MAX_OWNED} clubs.`);
    await roomFor(sql, me.xuid);
    const v = await cleanClub(sql, b);
    const [row] = await sql`INSERT INTO clubs (name, about, badge, color, join_mode, owner_xuid) VALUES (${v.name}, ${v.about}, ${v.badge}, ${v.color}, ${v.joinMode}, ${me.xuid}) RETURNING *`;
    await sql`INSERT INTO club_members (club_id, xuid, role) VALUES (${row.id}, ${me.xuid}, 'owner')`;
    await systemLine(env, sql, row, `${me.name} started the club.`);
    { const { postTimeline } = await import("./feed.js"); await postTimeline(sql, { kind: "club", xuid: me.xuid, name: me.name, title: `started the club ${v.name}`, detail: v.about || "", icon: "users", dedupe: `club:${row.id}` }); }
    return ok(`${v.name} is ready. Invite people, and set a hangout in game with /club.`, { clubId: Number(row.id) });
  }
  if (action === "edit") {
    needLead();
    const v = await cleanClub(sql, b, c);
    await sql`UPDATE clubs SET name = ${v.name}, about = ${v.about}, badge = ${v.badge}, color = ${v.color}, join_mode = ${v.joinMode} WHERE id = ${c.id}`;
    return ok("Saved.");
  }
  if (action === "hangout-label") {
    needLead();
    const label = await optional(sql, String(b.label || "").replace(/\s+/g, " "), 40, "name");
    await sql`UPDATE clubs SET home_label = ${label} WHERE id = ${c.id}`;
    return ok("Saved.");
  }
  if (action === "join") {
    needClub();
    if (mine) throw new HttpError(409, "You're already in this club.");
    const [inv] = await sql`SELECT kind FROM club_requests WHERE club_id = ${c.id} AND xuid = ${me.xuid}`;
    if (c.join_mode === "open" || inv?.kind === "invite") {
      await addMember(env, sql, c, me.xuid, me.name);
      return ok(`Welcome to ${c.name}!`);
    }
    await roomFor(sql, me.xuid);
    await sql`INSERT INTO club_requests (club_id, xuid, kind) VALUES (${c.id}, ${me.xuid}, 'ask') ON CONFLICT (club_id, xuid) DO NOTHING`;
    const leads = (await sql`SELECT xuid FROM club_members WHERE club_id = ${c.id} AND role IN ('owner', 'officer')`).map((r) => r.xuid);
    const ids = await userIdsOf(sql, leads);
    if (ids.length) await notify(env, ids, "clubs", { title: `${c.name}: someone wants to join`, body: `${me.name} asked to join.`, url: URL(c.id), tag: `club-req-${c.id}` }).catch(() => {});
    return ok("Asked. The owner or an officer will let you in.");
  }
  if (action === "cancel" || action === "decline-invite") {
    needClub();
    await sql`DELETE FROM club_requests WHERE club_id = ${c.id} AND xuid = ${me.xuid}`;
    return ok(action === "cancel" ? "Request cancelled." : "Invite declined.");
  }
  if (action === "accept-invite") {
    needClub();
    const [inv] = await sql`SELECT kind FROM club_requests WHERE club_id = ${c.id} AND xuid = ${me.xuid} AND kind = 'invite'`;
    if (!inv) throw new HttpError(404, "That invite isn't there any more.");
    await addMember(env, sql, c, me.xuid, me.name);
    return ok(`Welcome to ${c.name}!`);
  }
  if (action === "accept" || action === "decline") {
    needLead();
    const x = String(b.xuid || "");
    const [r] = await sql`SELECT r.xuid, p.gamertag FROM club_requests r JOIN players p ON p.xuid = r.xuid WHERE r.club_id = ${c.id} AND r.xuid = ${x} AND r.kind = 'ask'`;
    if (!r) throw new HttpError(404, "That request isn't there any more.");
    if (action === "decline") {
      await sql`DELETE FROM club_requests WHERE club_id = ${c.id} AND xuid = ${x}`;
      return ok("Declined.");
    }
    await addMember(env, sql, c, r.xuid, r.gamertag);
    const ids = await userIdsOf(sql, [r.xuid]);
    if (ids.length) await notify(env, ids, "clubs", { title: `You're in ${c.name}!`, body: "Say hi in the club chat.", url: URL(c.id), tag: `club-${c.id}` }).catch(() => {});
    return ok(`${r.gamertag} is in.`);
  }
  if (action === "invite") {
    needLead();
    const name = String(b.name || "").trim().slice(0, 32);
    const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${name}) LIMIT 1`;
    if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
    if (await membership(sql, c.id, p.xuid)) throw new HttpError(409, `${p.gamertag} is already in the club.`);
    await sql`INSERT INTO club_requests (club_id, xuid, kind) VALUES (${c.id}, ${p.xuid}, 'invite') ON CONFLICT (club_id, xuid) DO UPDATE SET kind = 'invite', created_at = now()`;
    const ids = await userIdsOf(sql, [p.xuid]);
    if (ids.length) await notify(env, ids, "clubs", { title: `Invite: ${c.name}`, body: `${me.name} invited you to their club.`, url: URL(c.id), tag: `club-inv-${c.id}` }).catch(() => {});
    return ok(`Invited ${p.gamertag}.`);
  }
  if (action === "leave") {
    needClub();
    if (!mine) throw new HttpError(409, "You're not in this club.");
    if (mine.role === "owner") {
      const [next] = await sql`SELECT xuid FROM club_members WHERE club_id = ${c.id} AND xuid <> ${me.xuid} ORDER BY (role = 'officer') DESC, joined_at LIMIT 1`;
      if (!next) {
        await sql`DELETE FROM clubs WHERE id = ${c.id}`;
        return ok(`You were the last one in ${c.name}, so it's closed.`);
      }
      await sql`UPDATE club_members SET role = 'owner' WHERE club_id = ${c.id} AND xuid = ${next.xuid}`;
      await sql`UPDATE clubs SET owner_xuid = ${next.xuid} WHERE id = ${c.id}`;
    }
    await sql`DELETE FROM club_members WHERE club_id = ${c.id} AND xuid = ${me.xuid}`;
    await systemLine(env, sql, c, `${me.name} left the club.`);
    return ok(`You left ${c.name}.`);
  }
  if (action === "kick") {
    needLead();
    const m = await target();
    if (m.role === "owner") throw new HttpError(403, "The owner can't be removed.");
    if (m.role === "officer" && mine?.role !== "owner" && !staff) throw new HttpError(403, "Only the owner can remove an officer.");
    await sql`DELETE FROM club_members WHERE club_id = ${c.id} AND xuid = ${m.xuid}`;
    await systemLine(env, sql, c, `${m.gamertag} was removed from the club.`);
    return ok(`${m.gamertag} is out of the club.`);
  }
  if (action === "officer") {
    needOwner();
    const m = await target();
    if (m.role === "owner") throw new HttpError(400, "That's the owner.");
    await sql`UPDATE club_members SET role = ${b.on ? "officer" : "member"} WHERE club_id = ${c.id} AND xuid = ${m.xuid}`;
    return ok(b.on ? `${m.gamertag} is an officer now.` : `${m.gamertag} is a member now.`);
  }
  if (action === "transfer") {
    needOwner();
    const m = await target();
    await sql`UPDATE club_members SET role = 'officer' WHERE club_id = ${c.id} AND role = 'owner'`;
    await sql`UPDATE club_members SET role = 'owner' WHERE club_id = ${c.id} AND xuid = ${m.xuid}`;
    await sql`UPDATE clubs SET owner_xuid = ${m.xuid} WHERE id = ${c.id}`;
    await systemLine(env, sql, c, `${m.gamertag} is the club's new owner.`);
    return ok(`${m.gamertag} owns ${c.name} now.`);
  }
  if (action === "close") {
    needOwner();
    await sql`DELETE FROM clubs WHERE id = ${c.id}`;
    return ok(`${c.name} is closed.`);
  }
  throw new HttpError(400, "Unknown action.");
}

// ---------- the game (/club) ----------
// POST /api/plugin/clubs { action, xuid, name, clubId?, text?, spot?, op? }
//   mine (my clubs, with hangouts), say (text), sethome (spot)
export async function plugin(request, env) {
  await checkSecret(request, env);
  const sql = getDb(env);
  const b = await readJson(request);
  const who = await gamePlayer(sql, b, { quiet: b.action === "say" });
  const action = String(b.action || "mine");
  if (action === "say" || action === "sethome") {
    const [c] = await sql`SELECT * FROM clubs WHERE id = ${Math.floor(Number(b.clubId) || 0)}`;
    if (!c) throw new HttpError(404, "That club doesn't exist any more.");
    const mine = await membership(sql, c.id, who.xuid);
    if (!mine) throw new HttpError(403, "You're not in that club.");
    if (action === "say") {
      const text = await filtered(sql, String(b.text || "").trim(), 300, "message");
      await sayInClub(env, sql, c, who, text, true);
      return json({ ok: true });
    }
    if (mine.role === "member" && !b.op) throw new HttpError(403, "Only the owner and officers can set the hangout.");
    const spot = cleanSpot(b.spot);
    if (!spot) throw new HttpError(400, "That place can't be used.");
    await sql`UPDATE clubs SET home = ${JSON.stringify(spot)}::jsonb WHERE id = ${c.id}`;
    await systemLine(env, sql, c, `${who.name} set the club's hangout. Members can go there with /club.`);
    return json({ ok: true, message: `${c.name}'s hangout is here now. Members get here with /club.` });
  }
  const rows = await sql`SELECT c.*, m.role AS my_role, (SELECT count(*)::int FROM club_members x WHERE x.club_id = c.id) AS members
                           FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.xuid = ${who.xuid} ORDER BY m.joined_at`;
  const all = rows.length ? await sql`SELECT club_id, xuid FROM club_members WHERE club_id = ANY(${rows.map((c) => Number(c.id))}::bigint[])` : [];
  const people = (id) => all.filter((r) => Number(r.club_id) === id).map((r) => r.xuid);
  return json({ ok: true, clubs: rows.map((c) => ({ id: Number(c.id), name: c.name, about: c.about, badge: c.badge, color: c.color, role: c.my_role, roleName: ROLE[c.my_role], members: Number(c.members),
    home: c.home || null, homeLabel: c.home_label || "", people: people(Number(c.id)) })) });
}
