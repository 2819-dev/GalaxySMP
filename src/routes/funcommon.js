// Small helpers shared by player events, leagues, clubs and fishing tournaments
// (playerevents.js, leagues.js, clubs.js, fishing.js).
import { HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { checkMessage, compileWordList } from "../lib/filter.js";

export const isStaff = (user) => can(user, "mod_panel") || can(user, "admin_panel");
export const dollars = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const num = (v) => Number(v || 0);
export const xuidOf = (v) => String(v || "").replace(/\D/g, "").slice(0, 24);

// The linked Minecraft player of a website account, or null.
export async function myPlayer(sql, user) {
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  return p ? { xuid: p.xuid, name: p.gamertag } : null;
}
export async function needPlayer(sql, user, why = "so it works in game too") {
  const p = await myPlayer(sql, user);
  if (!p) throw new HttpError(409, `Link your Minecraft account first (type /link in game), ${why}.`);
  return p;
}
// A player from the game server (by Minecraft id). Refuses banned and muted accounts when asked.
export async function gamePlayer(sql, body, { quiet = false } = {}) {
  const xuid = xuidOf(body.xuid);
  if (!xuid) throw new HttpError(400, "Which player?");
  const [p] = await sql`SELECT p.xuid, p.gamertag, u.id AS user_id, u.banned, u.muted_until FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid} LIMIT 1`;
  const name = String(p?.gamertag || body.name || "Player").slice(0, 32);
  if (p?.banned) throw new HttpError(403, "Your account has been banned.");
  if (quiet && p?.muted_until && new Date(p.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
  return { xuid, name, userId: p?.user_id ? Number(p.user_id) : null };
}

// Player text through the word filter (no links).
export async function filtered(sql, text, max, what = "text") {
  const check = checkMessage(String(text || ""), compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`), { allowLinks: false, maxLength: max });
  if (!check.ok) throw new HttpError(400, check.reason === "empty" ? `Write the ${what}.` : (check.message || "That isn't allowed."));
  return check.text;
}
// Optional text: empty is fine.
export async function optional(sql, text, max, what) {
  const t = String(text || "").trim();
  return t ? filtered(sql, t, max, what) : "";
}

// Website accounts (user ids) of some players, for notifications.
export async function userIdsOf(sql, xuids) {
  const list = [...new Set((xuids || []).filter(Boolean).map(String))];
  if (!list.length) return [];
  return (await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${list}::text[]) AND NOT u.banned`).map((r) => Number(r.id));
}

export function whenText(d) {
  return new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
}

// A place in game from the plugin: { dim, x, y, z } (rounded), or null.
export function cleanSpot(s) {
  if (!s || typeof s !== "object") return null;
  const n = (v) => Math.round(Number(v) * 10) / 10;
  const x = n(s.x), y = n(s.y), z = n(s.z);
  if (![x, y, z].every(Number.isFinite) || Math.abs(x) > 3e7 || Math.abs(z) > 3e7 || y < -128 || y > 512) return null;
  const dim = String(s.dim || "Overworld").slice(0, 20);
  return { dim, x, y, z };
}
