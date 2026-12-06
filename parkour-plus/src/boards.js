// Leaderboards and the welcome board in the world. A board is a small invisible entity (parkourplus:board) whose name
// tag is the text. Boards are only looked after while a player is near (the chunk is loaded then). Doubles are removed.
import { world, system } from "./mc.js";
import { CONFIG } from "./config.js";
import { getAnchor, getLeaderboard } from "./state.js";
import { hub, allLevels, getLevel } from "./levels.js";
import { formatTime, toAbs, safe, debugLog, describeError } from "./util.js";

const dirty = new Set(); // board keys whose text changed
const verified = new Map(); // board key -> tick when it was last made right

// ---------- the text ----------

const clip = (name, n) => (name.length > n ? name.slice(0, n) : name);
const MEDAL = ["§6", "§7", "§c"];

function row(style, i, entry) {
  const name = clip(entry.n, CONFIG.boards.nameLength);
  const time = formatTime(entry.ms);
  if (style === 0) return `${MEDAL[i] || "§e"}${i + 1}.§f ${name} §a${time}`;
  if (style === 1) return `§e${i + 1} §f${name} §a${time}`;
  return `${i + 1} ${name} ${time}`;
}

// Head lines + as many rows as fit: first the nicest style with every row, then plainer styles, then fewer rows.
export function fitBoard(head, entries, max = CONFIG.boards.maxNameTag) {
  const shown = entries.slice(0, CONFIG.boards.rows);
  const join = (style, n) => [...head, ...shown.slice(0, n).map((e, i) => row(style, i, e))].join("\n");
  for (const style of [0, 1, 2]) {
    const text = join(style, shown.length);
    if (text.length <= max) return text;
  }
  for (let n = shown.length - 1; n > 0; n--) {
    const text = join(2, n);
    if (text.length <= max) return text;
  }
  return head.join("\n").slice(0, max);
}

export function levelBoardText(level) {
  const entries = getLeaderboard(level.id);
  const head = [`§l§6${clip(level.name, 24)}`, `§7World ${level.world}  -  Par ${formatTime(level.par * 1000)}`];
  if (entries.length === 0) return [...head, "§7No times yet.", "§7Be the first!"].join("\n");
  return fitBoard(head, entries);
}

export function welcomeText() {
  const ladder = CONFIG.ranks.map((r) => `${r.color}${r.bold ? "§l" : ""}${r.name} ${r.points}§r`);
  const rows = [];
  for (let i = 0; i < ladder.length; i += 3) rows.push(ladder.slice(i, i + 3).join(" "));
  const optional = ["§fBeat par for a bonus.", "§fPick a level with the §bcompass§f."];
  const build = (extra) => ["§l§bPARKOUR PLUS", ...extra, "§7Ranks (points):", ...rows].join("\n");
  let text = build(optional);
  if (text.length > CONFIG.boards.maxNameTag) text = build(optional.slice(1));
  if (text.length > CONFIG.boards.maxNameTag) text = build([]);
  return text.slice(0, CONFIG.boards.maxNameTag);
}

// ---------- where the boards hang ----------

// [{ key, pos (in the world), text() }]
export function boardSpecs(anchor = getAnchor()) {
  if (!anchor) return [];
  const specs = [];
  if (hub.welcomeBoard) specs.push({ key: "welcome", pos: toAbs(anchor, hub.welcomeBoard), text: welcomeText });
  for (const b of hub.boards || []) {
    const level = getLevel(b.levelId);
    if (level) specs.push({ key: `hub:${level.id}`, pos: toAbs(anchor, b.pos), text: () => levelBoardText(level) });
  }
  for (const level of allLevels) {
    if (level.board) specs.push({ key: `level:${level.id}`, pos: toAbs(anchor, level.board), text: () => levelBoardText(level) });
  }
  return specs;
}

const where = (spec) => ({ x: spec.pos.x, y: spec.pos.y + CONFIG.boards.yOffset, z: spec.pos.z });

// ---------- keeping them right ----------

export function markLevelDirty(levelId) {
  dirty.add(`hub:${levelId}`);
  dirty.add(`level:${levelId}`);
}

export function markAllDirty() {
  verified.clear();
}

function setText(entity, text) {
  const max = CONFIG.boards.maxNameTag;
  try {
    entity.nameTag = text.length > max ? text.slice(0, max) : text;
  } catch (e) {
    debugLog(`board text: ${describeError(e)}`);
  }
}

// Makes one board right: spawns it if it is missing, removes doubles, fixes the text.
// Returns false when it could not be done now (the area is not loaded, so it is tried again later).
export function refreshBoard(spec) {
  try {
    const dim = world.getDimension("overworld");
    const at = where(spec);
    if (dim.getBlock(at) === undefined) return false; // not loaded: nobody is near
    const found = dim.getEntities({ type: CONFIG.boards.entity, location: at, maxDistance: 0.75 });
    const text = spec.text();
    if (found.length === 0) {
      setText(dim.spawnEntity(CONFIG.boards.entity, at), text);
      return true;
    }
    const keep = found[0];
    for (const extra of found.slice(1)) safe(() => extra.remove());
    if (keep.nameTag !== text) setText(keep, text);
    return true;
  } catch (e) {
    debugLog(`board ${spec.key}: ${describeError(e)}`);
    return false;
  }
}

// Called every CONFIG.boardEvery ticks: handles a few boards that are near a player and need it.
export function tickBoards() {
  const anchor = getAnchor();
  if (!anchor) return;
  const players = safe(() => world.getAllPlayers().map((p) => p.location), []);
  if (players.length === 0) return;
  const now = system.currentTick;
  const near = CONFIG.boards.nearDistance;
  let handled = 0;
  for (const spec of boardSpecs(anchor)) {
    if (handled >= CONFIG.boards.perRun) break;
    const lastOk = verified.has(spec.key) ? verified.get(spec.key) : -Infinity;
    if (!dirty.has(spec.key) && now - lastOk < CONFIG.boards.verifyEveryTicks) continue;
    if (!players.some((p) => Math.hypot(p.x - spec.pos.x, p.z - spec.pos.z) <= near)) continue;
    handled += 1;
    if (refreshBoard(spec)) {
      dirty.delete(spec.key);
      verified.set(spec.key, now);
    }
  }
}

// The admin's "rebuild boards": removes board entities that belong nowhere, then makes every board right.
export function rebuildAll() {
  const anchor = getAnchor();
  if (!anchor) return { ok: false, done: 0, pending: 0, total: 0, removed: 0 };
  const specs = boardSpecs(anchor);
  verified.clear();
  let removed = 0;
  safe(() => {
    const dim = world.getDimension("overworld");
    for (const entity of dim.getEntities({ type: CONFIG.boards.entity })) {
      const l = entity.location;
      const belongs = specs.some((s) => {
        const w = where(s);
        return Math.hypot(l.x - w.x, l.y - w.y, l.z - w.z) <= 0.75;
      });
      if (!belongs) {
        entity.remove();
        removed += 1;
      }
    }
  });
  let done = 0;
  const now = system.currentTick;
  for (const spec of specs) {
    if (refreshBoard(spec)) {
      done += 1;
      dirty.delete(spec.key);
      verified.set(spec.key, now);
    }
  }
  return { ok: true, done, pending: specs.length - done, total: specs.length, removed };
}
