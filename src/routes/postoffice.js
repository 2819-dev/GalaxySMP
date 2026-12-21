// From the game: player profiles (the in-game player card) and Post Office mail alerts.
//
// POST /api/plugin/profile { name } or { xuid }
//   What the in-game player card (/profile, /whois, sneak + tap, Social > Friends) shows from the website:
//   bio, what they like to play, badges, website role, companies they own or work at, and their stats
//   (so the card also works for players who are offline).
// POST /api/plugin/post-notify { xuid, from, kind }
//   A letter or parcel was posted to a player: a notification on galaxymc.us (and their phone) if they have
//   a linked account. The mail itself stays in the game; it's picked up at any Post Office mailbox.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { checkSecret } from "./plugin.js";
import { badgesFor } from "./badges.js";
import { INTEREST_NAME } from "./onboarding.js";
import { notify } from "./notify.js";

const cleanName = (v) => String(v || "").trim().replace(/^\./, "").toLowerCase().slice(0, 32);
const cleanXuid = (v) => String(v || "").replace(/\D/g, "").slice(0, 24);

async function playerRow(sql, { name, xuid }) {
  const rows = xuid
    ? await sql`SELECT p.xuid, p.gamertag, p.uuid, p.playtime_s, p.balance_cents, p.mined, p.kills, p.streak, p.best_streak, p.achievements,
                       p.first_seen, p.last_seen, (p.online_at > now() - interval '150 seconds') AS online
                  FROM players p WHERE p.xuid = ${xuid} ORDER BY p.last_seen DESC NULLS LAST LIMIT 1`
    : await sql`SELECT p.xuid, p.gamertag, p.uuid, p.playtime_s, p.balance_cents, p.mined, p.kills, p.streak, p.best_streak, p.achievements,
                       p.first_seen, p.last_seen, (p.online_at > now() - interval '150 seconds') AS online
                  FROM players p WHERE lower(p.gamertag) = ${name} ORDER BY p.last_seen DESC NULLS LAST LIMIT 1`;
  return rows[0] || null;
}

// The companies a player owns (public ones) and works at now.
export async function companiesOf(sql, xuid) {
  const [owned, jobs] = await Promise.all([
    sql`SELECT id, name, emoji FROM companies WHERE owner_xuid = ${xuid}::text AND visibility = 'public' AND status = 'active' ORDER BY id LIMIT 5`.catch(() => []),
    sql`SELECT c.id, c.name, c.emoji, e.title FROM company_employees e JOIN companies c ON c.id = e.company_id
         WHERE e.xuid = ${xuid}::text AND c.visibility = 'public' AND c.status = 'active' ORDER BY e.hired_at LIMIT 5`.catch(() => []),
  ]);
  const out = owned.map((c) => ({ id: Number(c.id), name: c.name, emoji: c.emoji || "", title: "Founder" }));
  for (const j of jobs) if (!out.some((o) => o.id === Number(j.id))) out.push({ id: Number(j.id), name: j.name, emoji: j.emoji || "", title: j.title || "Employee" });
  return out;
}

export async function pluginProfile(request, env) {
  await checkSecret(request, env);
  const body = await readJson(request);
  const name = cleanName(body.name);
  const xuid = cleanXuid(body.xuid);
  if (!name && !xuid) throw new HttpError(400, "Which player?");
  const sql = getDb(env);
  const p = await playerRow(sql, { name, xuid });
  if (!p) return json({ ok: true, found: false });
  const [u] = p.uuid ? await sql`SELECT u.id, u.username, u.platform, u.bio, u.interests, u.created_at, r.key AS role_key, r.name AS role_name
                                   FROM users u JOIN roles r ON r.id = u.role_id
                                  WHERE u.mc_uuid = ${p.uuid}::uuid AND NOT u.banned AND NOT u.is_bot LIMIT 1` : [];
  const badges = u ? ((await badgesFor(env, sql, [{ id: u.id, username: u.username, platform: u.platform }]).catch(() => new Map())).get(Number(u.id)) || []) : [];
  const [{ n: friends } = { n: 0 }] = u ? await sql`SELECT count(*)::int AS n FROM friends WHERE (a = ${u.id} OR b = ${u.id}) AND status = 'accepted'`.catch(() => [{ n: 0 }]) : [];
  return json({
    ok: true, found: true,
    player: {
      name: p.gamertag, xuid: p.xuid, online: Boolean(p.online), firstSeen: p.first_seen, lastSeen: p.last_seen,
      stats: { playtime: Number(p.playtime_s || 0), money: p.balance_cents == null ? null : Number(p.balance_cents), mined: Number(p.mined || 0),
               kills: Number(p.kills || 0), streak: Number(p.streak || 0), bestStreak: Number(p.best_streak || 0), achievements: (p.achievements || []).length },
      linked: Boolean(u),
      bio: u?.bio || "",
      interests: (u?.interests || []).map((i) => INTEREST_NAME[i]).filter(Boolean),
      // the website role, only when it's more than a regular member (Moderator, Admin...)
      role: u && u.role_key && u.role_key !== "member" ? u.role_name : null,
      badges: badges.map((b) => b.name).filter(Boolean).slice(0, 12),
      memberSince: u?.created_at || null,
      friends: Number(friends || 0),
      companies: await companiesOf(sql, p.xuid),
    },
  });
}

export async function pluginPostNotify(request, env) {
  await checkSecret(request, env);
  const body = await readJson(request);
  const xuid = cleanXuid(body.xuid);
  if (!xuid) throw new HttpError(400, "Which player?");
  const from = String(body.from || "Someone").replace(/[§\n\r]/g, "").slice(0, 32);
  const parcel = body.kind === "parcel";
  const sql = getDb(env);
  const [u] = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${xuid} AND NOT u.banned AND NOT u.is_bot LIMIT 1`;
  if (!u) return json({ ok: true, sent: 0 });
  // Police and court news from the game (cases, being called to court, rulings, fines): the "Police & court" bell kind.
  if (body.kind === "court" || body.kind === "police") {
    const text = String(body.text || "").replace(/§./g, "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!text) throw new HttpError(400, "Say what happened.");
    const court = body.kind === "court";
    const title = String(body.title || "").replace(/§./g, "").trim().slice(0, 80) || (court ? "GalaxySMP Court" : "GalaxySMP Police");
    const sent = await notify(env, [Number(u.id)], "court", { title, body: text, url: "/", tag: body.tag ? `court-${String(body.tag).slice(0, 60)}` : null }).catch(() => 0);
    return json({ ok: true, sent });
  }
  const sent = await notify(env, [Number(u.id)], "mail", {
    title: parcel ? "A parcel arrived for you" : "You've got mail",
    body: `${from} sent you a ${parcel ? "parcel" : "letter"}. Pick it up at any Post Office mailbox in game.`,
    url: "/", tag: `mail-${xuid}`,
  }).catch(() => 0);
  return json({ ok: true, sent });
}
