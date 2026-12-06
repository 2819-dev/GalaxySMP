// Small helpers: time text, boxes, positions, safe calls. Nothing in here talks to the game except say/isAdmin/sound.
import { CONFIG } from "./config.js";
import { PlayerPermissionLevel } from "./mc.js";

export const TICK_MS = 50;

// 41234 ms -> "0:41.2" (minutes:seconds.tenths)
export function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "0:00.0";
  const tenths = Math.floor(ms / 100);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

// ---------- boxes: [x1,y1,z1,x2,y2,z2], inclusive block coordinates ----------

// Is the point inside the box? The point is a position (decimals allowed); it counts as the block it is standing in.
export function boxContains(box, x, y, z) {
  const bx = Math.floor(x);
  const by = Math.floor(y + 0.001); // standing exactly on a block's top counts as the block above it
  const bz = Math.floor(z);
  return bx >= box[0] && bx <= box[3] && by >= box[1] && by <= box[4] && bz >= box[2] && bz <= box[5];
}

export function boxVolume(box) {
  return (box[3] - box[0] + 1) * (box[4] - box[1] + 1) * (box[5] - box[2] + 1);
}

export function boxCentre(box) {
  return { x: (box[0] + box[3] + 1) / 2, y: (box[1] + box[4] + 1) / 2, z: (box[2] + box[5] + 1) / 2 };
}

// Cuts a box in halves until every piece has at most `max` blocks and is at most `maxSide` blocks wide in x and in z
// (a long thin bridge is small in blocks but spans many chunks, and the game only has the chunks near the player loaded).
// Order is always the same.
export function splitBox(box, max, maxSide = Infinity) {
  const [x1, y1, z1, x2, y2, z2] = box;
  const sx = x2 - x1, sy = y2 - y1, sz = z2 - z1;
  const tooWide = sx + 1 > maxSide || sz + 1 > maxSide;
  if (boxVolume(box) <= max && !tooWide) return [box];
  const cut = (a, b) => [...splitBox(a, max, maxSide), ...splitBox(b, max, maxSide)];
  if (tooWide ? sx >= sz : sx >= sy && sx >= sz) {
    const m = x1 + Math.floor(sx / 2);
    return cut([x1, y1, z1, m, y2, z2], [m + 1, y1, z1, x2, y2, z2]);
  }
  if (tooWide ? false : sy >= sz) {
    const m = y1 + Math.floor(sy / 2);
    return cut([x1, y1, z1, x2, m, z2], [x1, m + 1, z1, x2, y2, z2]);
  }
  const m = z1 + Math.floor(sz / 2);
  return cut([x1, y1, z1, x2, y2, m], [x1, y1, m + 1, x2, y2, z2]);
}

// A box in map coordinates -> world coordinates.
export function offsetBox(box, a) {
  return [box[0] + a.x, box[1] + a.y, box[2] + a.z, box[3] + a.x, box[4] + a.y, box[5] + a.z];
}

// ---------- positions ----------

export function toAbs(anchor, pos) {
  return { x: anchor.x + pos[0], y: anchor.y + pos[1], z: anchor.z + pos[2] };
}

// Where a player is put for a data position. Whole numbers mean "the block", so the player is centred on it.
export function standPos(anchor, pos) {
  const x = Number.isInteger(pos[0]) ? pos[0] + 0.5 : pos[0];
  const z = Number.isInteger(pos[2]) ? pos[2] + 0.5 : pos[2];
  return { x: anchor.x + x, y: anchor.y + pos[1], z: anchor.z + z };
}

// ---------- errors ----------

export function describeError(e) {
  return `${e && e.name ? e.name : "Error"}: ${e && e.message ? e.message : String(e)}`;
}

// True when the game says "that part of the world is not loaded".
export function isUnloadedError(e) {
  const t = `${e && e.name} ${e && e.message}`.toLowerCase();
  return t.includes("unloaded") || t.includes("not loaded") || t.includes("chunk");
}

export function debugLog(...args) {
  if (CONFIG.debug) console.warn("[ParkourPlus]", ...args);
}

// Runs fn; if it throws (for example because the player just left), returns the fallback.
export function safe(fn, fallback) {
  try {
    return fn();
  } catch (e) {
    debugLog(describeError(e));
    return fallback;
  }
}

// ---------- talking to players ----------

export function say(player, text) {
  safe(() => player.sendMessage(CONFIG.prefix + text));
}

export function sound(player, id, volume = 1, pitch = 1) {
  if (!id) return;
  safe(() => player.playSound(id, { volume, pitch }));
}

export function actionBar(player, text) {
  safe(() => player.onScreenDisplay.setActionBar(text));
}

export function title(player, main, sub = "", stay = 40) {
  safe(() => player.onScreenDisplay.setTitle(main, { subtitle: sub, fadeInDuration: 4, stayDuration: stay, fadeOutDuration: 10 }));
}

// The dynamic property on a player that "/scriptevent pp:admin" sets (see main.js).
export const ADMIN_PROP = "pp_admin_granted";

// Who counts as an admin. Four ways, because the game's own answer depends on the scripting version the add-on asks for:
//  1. the game says the player is an Operator (playerPermissionLevel: scripting module 2.1.0 and newer),
//  2. the old isOp() (module 1.x; module 2.0.0 has neither of these two),
//  3. the name is in CONFIG.admins (built into the add-on with --admin),
//  4. an operator typed /scriptevent pp:admin (only people who may use commands can; the game refuses it for everyone else).
export function isAdmin(player) {
  try {
    const level = player.playerPermissionLevel;
    if (PlayerPermissionLevel && level !== undefined && level === PlayerPermissionLevel.Operator) return true;
  } catch (e) {
    debugLog(describeError(e));
  }
  try {
    if (typeof player.isOp === "function" && player.isOp()) return true;
  } catch (e) {
    debugLog(describeError(e));
  }
  if (safe(() => player.getDynamicProperty(ADMIN_PROP) === true, false)) return true;
  const name = safe(() => String(player.name).toLowerCase(), "");
  return CONFIG.admins.some((n) => String(n).toLowerCase() === name);
}
