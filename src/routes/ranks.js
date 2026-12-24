// In-game ranks: managed by website Admins (Staff Tools → Ranks) and by server
// operators in game (/ranks, through the GalaxyLink plugin). Stored here, sent to
// the server instantly over GalaxyLink's live connection.
import { postTimeline } from "./feed.js";
import { tierFor, PERM_KEYS, PERMS, can } from "../lib/perms.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { safeEqual } from "../lib/crypto.js";
import { checkMessage, compileWordList } from "../lib/filter.js";
import { isOwner } from "../lib/names.js";
import { hubBroadcast } from "./chat.js";
import { rankOf } from "../chat/messages.js";
import { voiceEvent } from "./voice.js";

const ADMIN = 100;
// Java colors 0-f plus Bedrock-only colors (two extra golds, copper, resin and mineral colors).
const COLORS = "0123456789abcdefgpnvmqstuhij";
// Website permissions per rank live in ranks.web_perms (see src/lib/perms.js).

// Rank icons (drawn by the GalaxySMP Icons resource pack; pictures in /img/ranks/).
export const ICONS = ["crown", "star", "shield", "sword", "gem", "heart", "hammer", "flame", "bolt", "rocket", "planet", "leaf",
                       "pickaxe", "axe", "bow", "potion", "book", "key", "trophy", "medal", "code", "music", "paw", "fish",
                       "mushroom", "flower", "moon", "sun", "snowflake", "skull", "ghost", "eye", "coin", "moneybag", "gift", "cake",
                       "cookie", "apple", "bell", "lightbulb", "magnet", "compass", "clock", "hourglass", "flag", "anchor", "feather", "droplet",
                       "tree", "cactus", "cloud", "rainbow", "cat", "slime", "dice", "gamepad", "redstone", "diamond", "emerald", "netherite",
                       "goldingot", "ironingot", "amethyst", "lapis", "shootingstar", "wingeddiamond",
                       // staff icons
                       "banhammer", "gavel", "helmet", "badge", "siren", "handcuffs", "ban", "scales", "lock", "wrench", "headset", "megaphone", "verified"];

// Gradients (one color per letter). Same keys as the plugin (endstone_galaxylink/ranks.py).
export const GRADIENTS = ["galaxy", "gold", "sunset", "fire", "ocean", "forest", "royal", "ice", "shadow", "rainbow", "aurora", "cherry", "ember",
  "mint", "magma", "neon", "candy", "toxic", "midnight", "peach", "emerald", "diamond", "amethyst", "copper", "netherite", "sunrise", "sky", "ruby", "tropical", "nebula"];

// Admins type command names (like "time" or "/gamemode"); each becomes the permission
// that allows the whole command, so "time" also allows "/time set day".
// Same rules as the plugin (endstone_galaxylink/ranks.py).
const ENDSTONE_COMMANDS = new Set(["ban", "banip", "banlist", "plugins", "reload", "seed", "status", "unban", "unbanip", "version"]);
const PLUGIN_COMMANDS = new Set(["shift", "whois", "warp", "setwarp", "delwarp", "goal", "link", "ranks", "money", "pay", "baltop", "setmoney", "addmoney", "takemoney", "shop", "sell", "ah", "shopnpc",
  "guide", "tpa", "tpahere", "tpaccept", "tpdeny", "spawn", "setspawn", "home", "sethome", "delhome", "homes", "back", "plan", "plot", "plotaxe", "minigames", "tpd", "chatfilter", "announce", "report", "mod", "modban", "inspect", "rollback", "daily", "quests", "achievements", "stats", "leaderboard", "jobs", "crates", "givekey", "elevator", "bedwars", "leave", "trade", "giant"]);
const ALIASES = { tp: "teleport", msg: "tell", w: "tell", bal: "money", balance: "money", auction: "ah", menu: "guide", tpyes: "tpaccept", plots: "plot", minigame: "minigames", mg: "minigames", tpno: "tpdeny", "ban-ip": "banip", "unban-ip": "unbanip", pardon: "unban" };

export function commandPermission(text) {
  let name = String(text).trim().replace(/^\/+/, "").split(/\s+/)[0].toLowerCase();
  name = ALIASES[name] || name;
  if (!/^[a-z0-9_-]{1,40}$/.test(name)) return null;
  if (ENDSTONE_COMMANDS.has(name)) return `endstone.command.${name}`;
  if (PLUGIN_COMMANDS.has(name)) return `galaxylink.command.${name}`;
  return `minecraft.command.${name}`;
}

// ---------- shared ----------
function formatRank(r) {
  return {
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    color: r.color,
    icon: r.icon || null,
    gradient: r.gradient || null,
    permissions: r.permissions || [],
    webPerms: r.web_perms || [],
    shiftQuotaMin: Number(r.shift_quota_min || 0),
    position: r.position,
    priority: r.priority ?? 100,
  };
}

// The one tag a player shows: their rank or their plan's tag (Galaxy+ / Pro+), whichever has the better
// (lower) priority. rank = rankOf(row) with .priority; plan = "plus" | "pro" | null.
export function displayRank(rank, plan, planPriority, planDefs) {
  const tag = plan && planDefs?.[plan]?.tag;
  if (!tag) return rank;
  const planRank = { name: planDefs[plan].name, prefix: tag.prefix, color: tag.color, icon: tag.icon || null, gradient: tag.gradient || null,
    position: -1, priority: planPriority?.[plan] ?? DEFAULT_PLAN_PRIORITY[plan], plan: true };
  if (!rank) return planRank;
  return planRank.priority < (rank.priority ?? 100) ? planRank : rank;
}

// Galaxy+ / Pro+ tag priorities (same 1-255 scale as ranks; lower shows first).
export const DEFAULT_PLAN_PRIORITY = { pro: 50, plus: 60 };
export async function loadPlanPriority(sql) {
  const [row] = await sql`SELECT value FROM economy_config WHERE key = 'plan_priority'`;
  return { ...DEFAULT_PLAN_PRIORITY, ...(row?.value || {}) };
}

export async function loadRanksState(sql) {
  const [ranks, assigned] = await Promise.all([
    sql`SELECT * FROM ranks ORDER BY priority, position, lower(name)`,
    sql`SELECT pr.xuid, pr.rank_id FROM player_ranks pr JOIN ranks r ON r.id = pr.rank_id ORDER BY pr.xuid, r.priority, r.position, r.id`,
  ]);
  const sets = {};
  for (const a of assigned) (sets[a.xuid] ||= []).push(a.rank_id);
  return {
    planPriority: await loadPlanPriority(sql),
    ranks: ranks.map(formatRank),
    // assignments = each player's top rank (what plugins before 2.25 read); rankSets = all of them, top first
    assignments: Object.fromEntries(Object.entries(sets).map(([x, ids]) => [x, ids[0]])),
    rankSets: sets,
  };
}

async function validRank(env, sql, body) {
  const name = String(body.name || "").trim().replace(/\s+/g, " ");
  const prefix = String(body.prefix || "").trim().replace(/§./g, "").replace(/\s+/g, " ");
  const color = String(body.color || "f").toLowerCase();
  if (!/^[A-Za-z0-9 _-]{1,24}$/.test(name)) throw new HttpError(400, "Rank names are 1 to 24 letters, numbers, spaces, - or _.");
  if (prefix.length < 1 || prefix.length > 16) throw new HttpError(400, "Prefixes are 1 to 16 characters.");
  if (/[{}\[\]]/.test(prefix)) throw new HttpError(400, "Prefixes can't contain brackets; they're added automatically.");
  if (color.length !== 1 || !COLORS.includes(color)) throw new HttpError(400, "Choose a color.");
  const words = compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`);
  for (const text of [name, prefix]) {
    // Lowercased first: rank names like "TRUSTED MEMBER" are meant to be in capitals.
    if (!checkMessage(text.toLowerCase(), words).ok) throw new HttpError(400, `"${text}" isn't allowed by the word filter.`);
  }
  const commands = Array.isArray(body.commands) ? body.commands : [];
  const badCommand = commands.find((c) => String(c).trim() && !commandPermission(c));
  if (badCommand) throw new HttpError(400, `"${String(badCommand).slice(0, 30)}" isn't a command name.`);
  const perms = [...new Set((Array.isArray(body.permissions) ? body.permissions : []).map((p) => String(p).trim().toLowerCase())
    .concat(commands.map(commandPermission)).filter(Boolean))];
  const icon = body.icon ? String(body.icon) : null;
  if (icon && !ICONS.includes(icon)) throw new HttpError(400, "Unknown icon.");
  const gradient = body.gradient ? String(body.gradient) : null;
  if (gradient && !GRADIENTS.includes(gradient)) throw new HttpError(400, "Unknown gradient.");
  if (perms.length > 40 || perms.some((p) => !/^[a-z0-9_.-]{3,60}$/.test(p))) throw new HttpError(400, "One of the permissions isn't valid.");
  // website permissions (Control Panel); missing = keep the rank's current ones (the in-game /ranks menu doesn't send them)
  const webPerms = Array.isArray(body.webPerms) ? [...new Set(body.webPerms.map(String).filter((k) => PERM_KEYS.has(k)))] : null;
  // missing = keep the rank's current priority (the in-game /ranks menu doesn't send one); new ranks get 100
  const priority = body.priority == null || body.priority === "" ? null : Number(body.priority);
  if (priority !== null && (!Number.isInteger(priority) || priority < 1 || priority > 255)) throw new HttpError(400, "Priority must be a whole number from 1 (highest) to 255 (lowest).");
  // weekly shift quota in minutes (missing = keep the current one)
  const quota = body.shiftQuotaMin == null || body.shiftQuotaMin === "" ? null : Math.round(Number(body.shiftQuotaMin));
  if (quota !== null && (!Number.isInteger(quota) || quota < 0 || quota > 100 * 60)) throw new HttpError(400, "The weekly shift quota must be 0 to 100 hours.");
  return { name, prefix, color, icon, gradient, permissions: perms, webPerms, priority, shiftQuotaMin: quota };
}

// Gives or removes the website role that comes with a player's rank (if they linked an account).
// Ranks are the only roles: a player's website account follows their rank. The rank's
// "Staff powers" (None, Moderator or Admin) decide what they can do on the website.
// The owners are always Admins.
export async function syncWebsiteRole(env, sql, xuid) {
  const rows = await sql`
    SELECT u.id, u.username, u.platform, u.role_id, u.role_from_rank, u.muted_until,
           (SELECT coalesce(array_agg(DISTINCT pm), '{}') FROM player_ranks x JOIN ranks r ON r.id = x.rank_id, unnest(r.web_perms) pm WHERE x.xuid = p.xuid) AS web_perms,
           rk.name AS rank_name, rk.prefix AS rank_prefix, rk.color AS rank_color, rk.icon AS rank_icon,
           rk.gradient AS rank_gradient, rk.position AS rank_position, rk.priority AS rank_priority,
           (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())) AS plan
      FROM players p
      JOIN users u ON u.mc_uuid = p.uuid
      LEFT JOIN player_top_rank pr ON pr.xuid = p.xuid
      LEFT JOIN ranks rk ON rk.id = pr.rank_id
     WHERE p.xuid = ${xuid}`;
  const u = rows[0];
  if (!u) return;
  const owner = isOwner(env, u.username, u.platform === "bedrock");
  // The stored website role follows the rank permissions: Admin Panel access = 4, Mod Panel access = 3, otherwise 1.
  const tier = tierFor(u.web_perms || []);
  const target = owner ? 4 : tier >= 100 ? 4 : tier >= 50 ? 3 : 1;
  const changed = target !== Number(u.role_id);
  if (changed) await sql`UPDATE users SET role_id = ${target}, role_from_rank = ${target !== 1} WHERE id = ${u.id}`;
  const r = await sql`SELECT key FROM roles WHERE id = ${target}`;
  // Website chat updates the player's tag and name color straight away (the one tag the Rank order picks,
  // which can be their Galaxy+ / Pro+ tag).
  const { PLANS } = await import("./plans.js");
  const shown = displayRank(rankOf(u), u.plan, await loadPlanPriority(sql), PLANS);
  await hubBroadcast(env, { type: "member_updated", member: { id: Number(u.id), username: u.username, role: r[0].key, rank: shown }, mutedUntil: u.muted_until });
  if (changed) await voiceEvent(env, { type: "role_changed", userId: Number(u.id) });
  if (!owner) await hubBroadcast(env, { type: "perms_changed", userId: Number(u.id), perms: u.web_perms || [] });   // staff sockets reconnect with the new permissions
}

async function audit(sql, actorId, action, details) {
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actorId}, ${action}, ${JSON.stringify(details)}::jsonb)`;
}

export async function ranksChanged(env) { return changed(env); }
async function changed(env) {
  await hubBroadcast(env, { type: "perms_changed", all: true });
  await voiceEvent(env, { type: "ranks_changed" });
}

// One place for every change, used by both the website and the in-game menu.
// A Control Panel member who isn't the owner can only hand out (or take away) website permissions they have themselves.
function checkLimit(actor, perms) {
  if (!actor.limit) return;
  if ((perms || []).some((p) => !actor.limit.has(p))) throw new HttpError(403, "That rank has website permissions your rank doesn't have, so only someone with those permissions can change it.");
}
async function checkRankIds(sql, actor, ids) {
  if (!actor.limit || !ids.length) return;
  const rows = await sql`SELECT web_perms FROM ranks WHERE id = ANY(${ids})`;
  for (const r of rows) checkLimit(actor, r.web_perms);
}

async function applyAction(env, sql, action, body, actor) {
  if (action === "update" || action === "delete") await checkRankIds(sql, actor, [Number(body.id) || 0]);
  if (action === "create" || action === "update") {
    const r = await validRank(env, sql, body);
    checkLimit(actor, r.webPerms);
    let rank;
    try {
      if (action === "create") {
        [rank] = await sql`
          INSERT INTO ranks (name, prefix, color, icon, gradient, permissions, web_perms, priority, shift_quota_min, position)
          VALUES (${r.name}, ${r.prefix}, ${r.color}, ${r.icon}, ${r.gradient}, ${r.permissions}, ${r.webPerms || []}, ${r.priority ?? 100}, ${r.shiftQuotaMin ?? 0},
                  (SELECT coalesce(max(position), 0) + 1 FROM ranks))
          RETURNING *`;
      } else {
        [rank] = await sql`
          UPDATE ranks SET name = ${r.name}, prefix = ${r.prefix}, color = ${r.color}, icon = ${r.icon}, gradient = ${r.gradient}, permissions = ${r.permissions},
                 web_perms = coalesce(${r.webPerms}::text[], web_perms), priority = coalesce(${r.priority}::smallint, priority),
                 shift_quota_min = coalesce(${r.shiftQuotaMin}::int, shift_quota_min), updated_at = now()
           WHERE id = ${Number(body.id)} RETURNING *`;
        if (!rank) throw new HttpError(404, "That rank no longer exists.");
      }
    } catch (e) {
      if (String(e.message).includes("ranks_name_idx")) throw new HttpError(409, "A rank with that name already exists.");
      throw e;
    }
    await audit(sql, actor.id, `rank.${action}`, { by: actor.label, rank: r.name, prefix: r.prefix });
    if (action === "update") {
      const holders = await sql`SELECT xuid FROM player_ranks WHERE rank_id = ${rank.id}`;
      for (const h of holders) await syncWebsiteRole(env, sql, h.xuid);
    }
    await changed(env);
    return { rank: formatRank(rank) };
  }
  if (action === "plan-priority") {
    const next = {};
    for (const k of ["plus", "pro"]) {
      const v = Number(body[k]);
      if (!Number.isInteger(v) || v < 1 || v > 255) throw new HttpError(400, "Priority must be a whole number from 1 (highest) to 255 (lowest).");
      next[k] = v;
    }
    await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('plan_priority', ${JSON.stringify(next)}::jsonb, ${actor.label})
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`;
    await audit(sql, actor.id, "rank.plan_priority", { by: actor.label, ...next });
    await changed(env);
    return { planPriority: next };
  }
  if (action === "order") {
    // The full top-to-bottom order of every rank plus the Galaxy+ / Pro+ plan tags, e.g.
    // ["rank:1", "rank:2", "plan:pro", "plan:plus", "rank:3"]. Saved as priorities 5, 10, 15...
    const order = Array.isArray(body.order) ? body.order.map(String) : [];
    const ranks = await sql`SELECT id FROM ranks`;
    const expected = new Set([...ranks.map((r) => `rank:${r.id}`), "plan:pro", "plan:plus"]);
    if (order.length !== expected.size || new Set(order).size !== order.length || !order.every((k) => expected.has(k))) {
      throw new HttpError(409, "The ranks changed while you were editing. Reload and try again.");
    }
    const step = Math.max(1, Math.min(5, Math.floor(255 / order.length)));
    const plans = {};
    for (const [i, key] of order.entries()) {
      const priority = (i + 1) * step;
      if (key.startsWith("plan:")) plans[key.slice(5)] = priority;
      else await sql`UPDATE ranks SET priority = ${priority}, position = ${i + 1}, updated_at = now() WHERE id = ${Number(key.slice(5))}`;
    }
    await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('plan_priority', ${JSON.stringify(plans)}::jsonb, ${actor.label})
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`;
    await audit(sql, actor.id, "rank.order", { by: actor.label, order });
    await changed(env);
    return { planPriority: plans };
  }
  if (action === "delete") {
    const holders = await sql`SELECT xuid FROM player_ranks WHERE rank_id = ${Number(body.id)}`;
    const [gone] = await sql`DELETE FROM ranks WHERE id = ${Number(body.id)} RETURNING name`;
    if (!gone) throw new HttpError(404, "That rank no longer exists.");
    await audit(sql, actor.id, "rank.delete", { by: actor.label, rank: gone.name });
    for (const h of holders) await syncWebsiteRole(env, sql, h.xuid);
    await changed(env);
    return {};
  }
  if (action === "assign" || action === "give" || action === "take") {
    const xuid = String(body.xuid || "");
    const [player] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${xuid}`;
    if (!player) throw new HttpError(404, "That player hasn't joined the server yet.");
    const all = await sql`SELECT id, name FROM ranks`;
    const byId = new Map(all.map((r) => [Number(r.id), r]));
    const have = (await sql`SELECT rank_id FROM player_ranks WHERE xuid = ${xuid}`).map((r) => Number(r.rank_id));
    let next;
    if (action === "give" || action === "take") {
      const id = body.rankId == null || body.rankId === "" ? null : Number(body.rankId);
      if (id != null && !byId.has(id)) throw new HttpError(404, "That rank no longer exists.");
      next = action === "give" ? [...new Set([...have, id])].filter((x) => x != null) : id == null ? [] : have.filter((x) => x !== id);
    } else if (Array.isArray(body.rankIds)) {
      next = [...new Set(body.rankIds.map(Number))];
      if (next.some((id) => !byId.has(id))) throw new HttpError(404, "One of those ranks no longer exists. Reload and try again.");
    } else {
      next = body.rankId == null || body.rankId === "" ? [] : [Number(body.rankId)];  // older in-game menus: one rank
      if (next.length && !byId.has(next[0])) throw new HttpError(404, "That rank no longer exists.");
    }
    const added = next.filter((id) => !have.includes(id));
    const removed = have.filter((id) => !next.includes(id));
    await checkRankIds(sql, actor, [...added, ...removed]);
    if (removed.length) await sql`DELETE FROM player_ranks WHERE xuid = ${xuid} AND rank_id = ANY(${removed})`;
    for (const id of added) {
      await sql`INSERT INTO player_ranks (xuid, rank_id, assigned_by) VALUES (${xuid}, ${id}, ${actor.label}) ON CONFLICT DO NOTHING`;
    }
    for (const id of added) await audit(sql, actor.id, "rank.assign", { by: actor.label, player: player.gamertag, rank: byId.get(id).name });
    for (const id of added) {
      await postTimeline(sql, { kind: "rank", xuid, name: player.gamertag, title: `is now ${byId.get(id).name}`, detail: "Congratulations!", icon: "crown",
        dedupe: `rank:${xuid}:${id}:${new Date().toISOString().slice(0, 10)}` });
    }
    for (const id of removed) await audit(sql, actor.id, "rank.remove", { by: actor.label, player: player.gamertag, rank: byId.get(id).name });
    await syncWebsiteRole(env, sql, xuid);
    await changed(env);
    return { rankIds: next };
  }
  throw new HttpError(400, "Unknown action.");
}

// ---------- website (Admins) ----------
async function requireAdmin(request, env) {
  const user = await requireUser(request, env);
  if (!can(user, "manage_ranks")) throw new HttpError(403, "Your rank can't manage ranks.");
  return { id: Number(user.id), label: user.username, limit: user.owner ? null : new Set(user.perms || []) };
}

export async function listRanks(request, env, ctx, url) {
  await requireAdmin(request, env);
  const q = String(url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 32);
  const sql = getDb(env);
  const state = await loadRanksState(sql);
  const players = await sql`
    SELECT p.xuid, p.gamertag, p.last_seen, u.username AS linked
      FROM players p
      LEFT JOIN users u ON u.mc_uuid = p.uuid
     WHERE (${q} = '' OR lower(p.gamertag) LIKE '%' || ${q} || '%')
     ORDER BY NOT EXISTS (SELECT 1 FROM player_ranks x WHERE x.xuid = p.xuid), p.last_seen DESC
     LIMIT 200`;
  const counts = {};
  for (const ids of Object.values(state.rankSets)) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  return json({
    ok: true,
    ranks: state.ranks.map((r) => ({ ...r, players: counts[r.id] || 0 })),
    planPriority: state.planPriority,
    icons: ICONS,
    gradients: GRADIENTS,
    webPerms: PERMS,
    players: players.map((p) => ({ xuid: p.xuid, gamertag: p.gamertag, lastSeen: p.last_seen, rankIds: state.rankSets[p.xuid] || [], linked: Boolean(p.linked) })),
  });
}

export async function websiteAction(request, env, ctx, url, params) {
  const actor = await requireAdmin(request, env);
  const body = await readJson(request);
  const sql = getDb(env);
  const result = await applyAction(env, sql, params.action, body, actor);
  return json({ ok: true, ...result });
}

// ---------- in game (server operators, through the plugin) ----------
export async function checkPlugin(request, env) {
  const header = request.headers.get("Authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!env.PLUGIN_SECRET || !given || !(await safeEqual(given, env.PLUGIN_SECRET))) throw new HttpError(401, "Wrong plugin secret.");
}

export async function pluginAction(request, env) {
  await checkPlugin(request, env);
  const body = await readJson(request);
  const sql = getDb(env);
  const by = body.by || {};
  const linked = by.xuid ? await sql`
    SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${String(by.xuid)}` : [];
  const actor = { id: linked[0] ? Number(linked[0].id) : null, label: `${String(by.name || "Server").slice(0, 32)} (in game)` };
  try {
    const result = await applyAction(env, sql, String(body.action), body, actor);
    return json({ ok: true, message: "Saved.", ...result });
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, message: e.message });
    throw e;
  }
}

// Records players the server has seen (sent by the plugin when someone joins).
export async function recordPlayers(env, list) {
  const players = (Array.isArray(list) ? list : [])
    .filter((p) => p && /^\d{1,20}$/.test(String(p.xuid || "")) && p.name)
    .slice(0, 100)
    .sort((a, b) => (String(a.xuid) < String(b.xuid) ? -1 : 1));  // same order as recordBalances, so they can't block each other
  if (!players.length) return;
  const sql = getDb(env);
  const results = await sql.transaction(players.map((p) => sql`
    INSERT INTO players (xuid, uuid, gamertag) VALUES (${String(p.xuid)}, ${String(p.uuid || "") || null}::uuid, ${String(p.name).slice(0, 32)})
    ON CONFLICT (xuid) DO UPDATE SET gamertag = EXCLUDED.gamertag, uuid = coalesce(EXCLUDED.uuid, players.uuid), last_seen = now()
    RETURNING xuid, gamertag, (xmax = 0) AS inserted`));
  // brand-new players go on #Timeline
  for (const [row] of results) {
    if (row?.inserted) {
      await postTimeline(sql, { kind: "first_join", xuid: row.xuid, name: row.gamertag, title: "joined GalaxySMP for the first time", detail: "Say hi and welcome them!", icon: "sparkles", dedupe: `join:${row.xuid}` });
      // a welcome card in #Chat with a Wave button
      const { welcomeCard } = await import("../chat/engage.js");
      const { hubBroadcast } = await import("./chat.js");
      await welcomeCard(sql, { xuid: row.xuid, name: row.gamertag }, (message) => hubBroadcast(env, { type: "message", message })).catch((e) => console.error("welcome card failed", e));
    }
  }
}

// When someone links with /link after already having a rank, give them its website role.
export async function syncRoleForUuid(env, uuid) {
  const sql = getDb(env);
  const rows = await sql`SELECT xuid FROM players WHERE uuid = ${uuid}::uuid`;
  for (const r of rows) await syncWebsiteRole(env, sql, r.xuid);
}
