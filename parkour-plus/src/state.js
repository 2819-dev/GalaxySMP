// Saving and loading. Everything lives in dynamic properties:
//   player:  pp_player   (points, cleared levels with best times, trail and name colour)
//   world:   pp_anchor   (where the map's 0,0,0 is)
//            pp_lb_<id>  (one leaderboard per level, top 10 with names)
//            pp_flags    (the last few runs that looked like cheating)
//            pp_resets   (players to reset the next time they join)
// A property holds at most 32767 characters, so writeJson refuses anything bigger than CONFIG.maxPropertyChars.
import { world } from "./mc.js";
import { CONFIG } from "./config.js";
import { debugLog, describeError } from "./util.js";

export const KEYS = { player: "pp_player", anchor: "pp_anchor", flags: "pp_flags", resets: "pp_resets" };
export const leaderboardKey = (levelId) => `pp_lb_${levelId}`;

export function readJson(target, key, fallback) {
  try {
    const raw = target.getDynamicProperty(key);
    if (typeof raw !== "string") return fallback;
    const value = JSON.parse(raw);
    return value === null || value === undefined ? fallback : value;
  } catch (e) {
    debugLog(`could not read ${key}: ${describeError(e)}`);
    return fallback;
  }
}

// Returns true when it was saved. Too-big data is never written (the old value stays).
export function writeJson(target, key, value) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch (e) {
    return false;
  }
  if (text.length > CONFIG.maxPropertyChars) {
    console.warn(`[ParkourPlus] ${key} is too big to save (${text.length} characters); left as it was.`);
    return false;
  }
  try {
    target.setDynamicProperty(key, text);
    return true;
  } catch (e) {
    debugLog(`could not write ${key}: ${describeError(e)}`);
    return false;
  }
}

// ---------- the map position ----------
let anchorCache; // undefined = not read yet, null = not set

export function getAnchor() {
  if (anchorCache === undefined) {
    const a = readJson(world, KEYS.anchor, null);
    anchorCache = a && [a.x, a.y, a.z].every(Number.isInteger) ? { x: a.x, y: a.y, z: a.z } : null;
  }
  return anchorCache;
}

export function setAnchor(a) {
  const next = { x: Math.floor(a.x), y: Math.floor(a.y), z: Math.floor(a.z) };
  if (!writeJson(world, KEYS.anchor, next)) return false;
  anchorCache = next;
  return true;
}

// ---------- a player's progress ----------
// { v, points, levels: { "<levelId>": { best: ms, bonus: true } }, trail: "none", color: null | rank index }
const cache = new Map(); // player id -> data

export function newPlayerData() {
  return { v: 1, points: 0, levels: {}, trail: "none", color: null };
}

function cleanPlayerData(raw) {
  const data = newPlayerData();
  if (!raw || typeof raw !== "object") return data;
  if (Number.isFinite(raw.points) && raw.points > 0) data.points = Math.floor(raw.points);
  if (raw.levels && typeof raw.levels === "object") {
    for (const [id, rec] of Object.entries(raw.levels)) {
      if (rec && Number.isFinite(rec.best) && rec.best > 0) data.levels[id] = { best: Math.floor(rec.best), bonus: Boolean(rec.bonus) };
    }
  }
  if (typeof raw.trail === "string") data.trail = raw.trail;
  if (Number.isInteger(raw.color) && raw.color >= 0) data.color = raw.color;
  return data;
}

export function getPlayerData(player) {
  let data = cache.get(player.id);
  if (!data) {
    data = cleanPlayerData(readJson(player, KEYS.player, null));
    cache.set(player.id, data);
  }
  return data;
}

export function savePlayerData(player) {
  const data = cache.get(player.id);
  return data ? writeJson(player, KEYS.player, data) : false;
}

export function reloadPlayerData(player) {
  cache.delete(player.id);
  return getPlayerData(player);
}

export function forgetPlayer(playerId) {
  cache.delete(playerId);
}

export function resetPlayerData(player) {
  const data = newPlayerData();
  cache.set(player.id, data);
  writeJson(player, KEYS.player, data);
  return data;
}

export function hasCleared(data, levelId) {
  return Boolean(data.levels[String(levelId)]);
}

export function clearedCount(data, levelIds) {
  return levelIds.filter((id) => hasCleared(data, id)).length;
}

// ---------- leaderboards: [{ n: name, ms: time }], best first, at most 10 ----------

export function getLeaderboard(levelId) {
  const list = readJson(world, leaderboardKey(levelId), []);
  if (!Array.isArray(list)) return [];
  return list.filter((e) => e && typeof e.n === "string" && Number.isFinite(e.ms)).slice(0, CONFIG.leaderboardSize);
}

// Adds a time. One line per player (their best). A tie goes behind the player who was there first.
// Returns { onBoard, position (1-based), improved }.
export function recordTime(levelId, name, ms) {
  const list = getLeaderboard(levelId);
  const key = name.toLowerCase();
  const old = list.findIndex((e) => e.n.toLowerCase() === key);
  if (old >= 0) {
    if (ms >= list[old].ms) return { onBoard: true, position: old + 1, improved: false };
    list.splice(old, 1);
  }
  let at = list.findIndex((e) => e.ms > ms);
  if (at < 0) at = list.length;
  if (at >= CONFIG.leaderboardSize) return { onBoard: false, position: null, improved: false };
  list.splice(at, 0, { n: name, ms });
  list.length = Math.min(list.length, CONFIG.leaderboardSize);
  if (!writeJson(world, leaderboardKey(levelId), list)) return { onBoard: false, position: null, improved: false };
  return { onBoard: true, position: at + 1, improved: true };
}

// Removes a player's lines from the given levels' boards. Returns how many levels changed.
export function removeFromBoards(name, levelIds) {
  const key = name.toLowerCase();
  let changed = 0;
  for (const id of levelIds) {
    const list = getLeaderboard(id);
    const next = list.filter((e) => e.n.toLowerCase() !== key);
    if (next.length !== list.length) {
      writeJson(world, leaderboardKey(id), next);
      changed += 1;
    }
  }
  return changed;
}

// ---------- flagged runs (too fast to believe) ----------
export function addFlag(entry) {
  const list = readJson(world, KEYS.flags, []);
  list.push({ ...entry, at: Date.now() });
  while (list.length > 20) list.shift();
  writeJson(world, KEYS.flags, list);
}

export function getFlags() {
  const list = readJson(world, KEYS.flags, []);
  return Array.isArray(list) ? list : [];
}

// ---------- resets for players who are not online ----------
export function queueReset(name) {
  const list = readJson(world, KEYS.resets, []);
  const key = name.toLowerCase();
  if (!list.includes(key)) list.push(key);
  writeJson(world, KEYS.resets, list);
}

// True (once) when this player was queued for a reset.
export function takeReset(name) {
  const list = readJson(world, KEYS.resets, []);
  const key = name.toLowerCase();
  if (!Array.isArray(list) || !list.includes(key)) return false;
  writeJson(world, KEYS.resets, list.filter((n) => n !== key));
  return true;
}
