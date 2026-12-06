// A level run: start, timer, checkpoints, falling, hazards, finish. Only players who are in a run are checked.
import { world, system } from "./mc.js";
import { CONFIG } from "./config.js";
import { getAnchor, getPlayerData, addFlag } from "./state.js";
import { getLevel, hub, isLevelUnlocked, unlockBlocker, nextLevel } from "./levels.js";
import { boxContains, formatTime, standPos, TICK_MS, say, sound, title, actionBar, safe, isAdmin, debugLog, describeError } from "./util.js";
import { hudText } from "./timer.js";
import { checkpointAt, respawnSpot, allReached } from "./checkpoints.js";
import { completeLevel } from "./scoring.js";
import { celebrateRankUp, refreshNameTag } from "./ranks.js";
import { markLevelDirty } from "./boards.js";

const NO_MAP = "§cThe map is not set up yet. An operator can do it from the Admin Menu.";

// player id -> { levelId, startTick (null until the player leaves the start box), reached (checkpoints saved),
//                respawns, graceUntil, hintAt }
const runs = new Map();
const hazardSets = new Map(); // level id -> Set of block names

export function getRun(player) {
  return runs.get(player.id) || null;
}

export function dropRun(playerId) {
  runs.delete(playerId);
}

export function runCount() {
  return runs.size;
}

function overworld() {
  return world.getDimension("overworld");
}

function teleport(player, anchor, spot) {
  player.teleport(standPos(anchor, spot.pos), { dimension: overworld(), rotation: { x: 0, y: spot.yaw || 0 }, keepVelocity: false });
  safe(() => player.clearVelocity());
}

function hazardSet(level) {
  let set = hazardSets.get(level.id);
  if (!set) {
    set = new Set(level.hazards || []);
    if (set.has("minecraft:lava")) set.add("minecraft:flowing_lava");
    hazardSets.set(level.id, set);
  }
  return set;
}

// ---------- going places ----------

export function teleportToHub(player) {
  const anchor = getAnchor();
  if (!anchor) return false;
  return safe(() => {
    teleport(player, anchor, hub.spawn);
    return true;
  }, false);
}

export function leaveToHub(player) {
  const had = runs.delete(player.id);
  if (!teleportToHub(player)) {
    say(player, NO_MAP);
    return false;
  }
  if (had) say(player, "§7You left the level. Pick another one from the Level Menu.");
  return true;
}

// Pick a level (from the menu): checks that it is open, puts the player at its start and begins a fresh run.
export function startLevel(player, levelId, { restart = false } = {}) {
  const level = getLevel(levelId);
  if (!level) {
    say(player, "§cThat level is not in the map yet.");
    return false;
  }
  const anchor = getAnchor();
  if (!anchor) {
    say(player, NO_MAP);
    return false;
  }
  if (!restart && !isLevelUnlocked(level, getPlayerData(player), isAdmin(player))) {
    const blocker = unlockBlocker(level, getPlayerData(player));
    say(player, blocker && blocker.comingSoon ? "§cThat world is not open yet." : `§cThat level is locked. Clear §f${blocker ? blocker.name : "the one before it"}§c first.`);
    sound(player, CONFIG.sounds.deny);
    return false;
  }
  const now = system.currentTick;
  runs.set(player.id, { levelId: level.id, startTick: null, reached: 0, respawns: 0, graceUntil: now + CONFIG.startGraceTicks, hintAt: -1000 });
  try {
    teleport(player, anchor, level.start);
  } catch (e) {
    runs.delete(player.id);
    debugLog(describeError(e));
    say(player, "§cCould not take you to the start. Try again in a moment.");
    return false;
  }
  title(player, `§l§b${level.name}`, `§7World ${level.world} - Level ${level.index}  |  par ${formatTime(level.par * 1000)}`, 50);
  sound(player, CONFIG.sounds.menu);
  return true;
}

export function restartLevel(player) {
  const run = runs.get(player.id);
  if (!run) {
    say(player, "§7You are not in a level. Open the Level Menu to pick one.");
    return false;
  }
  return startLevel(player, run.levelId, { restart: true });
}

export function toLastCheckpoint(player) {
  const run = runs.get(player.id);
  const anchor = getAnchor();
  if (!run || !anchor) {
    say(player, "§7You are not in a level. Open the Level Menu to pick one.");
    return false;
  }
  const level = getLevel(run.levelId);
  respawn(player, run, level, anchor, system.currentTick);
  return true;
}

function respawn(player, run, level, anchor, now) {
  teleport(player, anchor, respawnSpot(level, run.reached));
  run.respawns += 1;
  run.graceUntil = now + CONFIG.respawnGraceTicks;
  sound(player, CONFIG.sounds.respawn);
}

// ---------- the checks ----------

// Called every CONFIG.checkEvery ticks. Does nothing when nobody is in a run.
export function tickRuns() {
  if (runs.size === 0) return;
  const anchor = getAnchor();
  if (!anchor) return;
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    const run = runs.get(player.id);
    if (!run) continue;
    try {
      tickRun(player, run, anchor, now);
    } catch (e) {
      debugLog(`run check failed for a player: ${describeError(e)}`);
    }
  }
}

// Players who are not in a run only get one check: did they fall out of the hub? (every second or so)
export function guardHub() {
  const anchor = getAnchor();
  if (!anchor) return;
  for (const player of world.getAllPlayers()) {
    if (runs.has(player.id)) continue;
    safe(() => {
      if (player.location.y - anchor.y < hub.killY) teleportToHub(player);
    });
  }
}

function inHazard(player, level, at) {
  const set = hazardSet(level);
  if (set.size === 0) return false;
  const dim = player.dimension;
  const x = Math.floor(at.x), z = Math.floor(at.z);
  const feet = Math.floor(at.y);
  const below = Math.floor(at.y - 0.2);
  for (const y of feet === below ? [feet] : [feet, below]) {
    const block = safe(() => dim.getBlock({ x, y, z }));
    if (block && set.has(block.typeId)) return true;
  }
  return false;
}

function tickRun(player, run, anchor, now) {
  const level = getLevel(run.levelId);
  if (!level) {
    runs.delete(player.id);
    return;
  }
  if (now < run.graceUntil) {
    actionBar(player, hudText(level, run, now));
    return;
  }
  const at = player.location;
  const rx = at.x - anchor.x, ry = at.y - anchor.y, rz = at.z - anchor.z;

  // falling or standing in lava: back to the last checkpoint (the clock keeps running)
  if (ry < level.killY || inHazard(player, level, at)) {
    respawn(player, run, level, anchor, now);
    return;
  }

  // the timer starts when the player leaves the start box
  if (run.startTick === null) {
    if (boxContains(level.start.box, rx, ry, rz)) {
      actionBar(player, hudText(level, run, now));
      return;
    }
    run.startTick = now;
  }

  // checkpoints, in order
  const cp = checkpointAt(level, run.reached, rx, ry, rz);
  if (cp && cp.hit !== undefined) {
    run.reached += 1;
    title(player, `§a§lCheckpoint ${run.reached}/${level.checkpoints.length}`, "", 15);
    sound(player, CONFIG.sounds.checkpoint);
  } else if (cp && now - run.hintAt > 60) {
    run.hintAt = now;
    say(player, `§eYou skipped checkpoint ${cp.skipped + 1}. Go back and touch it, or your finish will not count.`);
  }

  // the finish
  if (boxContains(level.finish.box, rx, ry, rz)) {
    if (finish(player, run, level, now)) return;
  }
  actionBar(player, hudText(level, run, now));
}

// Returns true when the run is over (finished or thrown out).
function finish(player, run, level, now) {
  if (run.startTick === null) return false; // never left the start box: not a real run
  if (!allReached(level, run.reached)) {
    if (now - run.hintAt > 60) {
      run.hintAt = now;
      say(player, `§eCheckpoint ${run.reached + 1} is still missing. Go back and touch it first.`);
    }
    return false;
  }
  const ms = (now - run.startTick) * TICK_MS;
  runs.delete(player.id);

  if (ms < level.par * 1000 * CONFIG.fastRunFactor) {
    addFlag({ name: player.name, levelId: level.id, ms, par: level.par });
    say(player, "§cThat time was too fast to count, so it was not saved. An operator has been told.");
    for (const other of world.getAllPlayers()) {
      if (isAdmin(other)) say(other, `§c${player.name} finished ${level.name} in ${formatTime(ms)} (par ${formatTime(level.par * 1000)}). Not saved.`);
    }
    return true;
  }

  const result = completeLevel(player, level, ms);
  result.respawns = run.respawns;
  showFinish(player, level, result);
  if (result.board.improved) markLevelDirty(level.id);
  refreshNameTag(player);
  if (result.rankedUp) celebrateRankUp(player, CONFIG.ranks[result.rankAfter]);
  return true;
}

function showFinish(player, level, r) {
  title(player, "§a§lLevel complete!", `§f${formatTime(r.ms)}${r.newBest && r.oldBest !== null ? "  §6New best!" : ""}`, 60);
  sound(player, CONFIG.sounds.finish);
  if (r.newBest && r.oldBest !== null) sound(player, CONFIG.sounds.newBest);

  const lines = [`§a§lLevel complete: §f${level.name}`];
  lines.push(`§fTime: §e${formatTime(r.ms)}` + (r.newBest ? (r.oldBest === null ? " §7(first clear)" : " §6§lNew best!") : ` §7(your best is ${formatTime(r.best)})`));
  if (r.earned > 0) {
    const parts = [];
    if (r.base > 0) parts.push(`+${r.base} first clear`);
    if (r.bonus > 0) parts.push(`+${r.bonus} under par`);
    lines.push(`§fPoints: §e+${r.earned} §7(${parts.join(", ")})  §fTotal: §e${r.points}`);
  } else {
    lines.push(`§7No new points this time (replays give none). Total: ${r.points}`);
  }
  if (r.board.onBoard && r.board.improved) lines.push(`§fLeaderboard: §e#${r.board.position}`);
  if (r.respawns) lines.push(`§7Respawns: ${r.respawns}`);

  const next = nextLevel(level);
  if (!next) lines.push("§6You have finished every level that is built so far. More worlds are coming!");
  else if (next.world !== level.world && r.firstClear) lines.push(`§aWorld ${next.world} is open! Next: §f${next.name} §7(Level Menu)`);
  else lines.push(`§fNext: §b${next.name} §7(open the Level Menu)`);
  safe(() => player.sendMessage(lines.join("\n")));
}
