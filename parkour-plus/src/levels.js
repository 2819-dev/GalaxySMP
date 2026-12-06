// Looking things up in the generated map data (data/levels.js), and the unlock rules.
import { LEVELS } from "./data.js";
import { CONFIG } from "./config.js";
import { hasCleared } from "./state.js";

export const hub = LEVELS.hub;
export const worlds = LEVELS.worlds || [];
export const allLevels = LEVELS.levels || [];

const byId = new Map(allLevels.map((l) => [l.id, l]));

export function getLevel(id) {
  return byId.get(id) || null;
}

export function getWorld(id) {
  return worlds.find((w) => w.id === id) || null;
}

// The levels of a world, in play order (ids the data does not contain are skipped).
export function worldLevels(worldId) {
  const w = getWorld(worldId);
  return w ? w.levels.map(getLevel).filter(Boolean) : [];
}

export function worldIsBuilt(world) {
  return world.levels.length > 0 && world.levels.every((id) => byId.has(id));
}

// Is this level open to the player? (data = the player's saved progress)
export function isLevelUnlocked(level, data, admin) {
  if (admin || CONFIG.unlockMode === "open") return true;
  return unlockBlocker(level, data) === null;
}

// null when the level is open, otherwise the level that has to be cleared first.
export function unlockBlocker(level, data) {
  const world = getWorld(level.world);
  if (!world) return null;
  const at = world.levels.indexOf(level.id);
  if (at > 0) {
    const before = world.levels[at - 1];
    return hasCleared(data, before) ? null : getLevel(before);
  }
  const wi = worlds.indexOf(world);
  if (wi <= 0) return null;
  const prev = worlds[wi - 1];
  if (prev.levels.length === 0) return { name: `World ${prev.id}`, comingSoon: true };
  const last = prev.levels[prev.levels.length - 1];
  return hasCleared(data, last) ? null : getLevel(last) || { name: `World ${prev.id}` };
}

export function isWorldUnlocked(world, data, admin) {
  if (world.levels.length === 0) return false;
  const first = getLevel(world.levels[0]);
  return first ? isLevelUnlocked(first, data, admin) : false;
}

// The level after this one: the next in its world, or the first level of the next world that has levels. Null at the end.
export function nextLevel(level) {
  const world = getWorld(level.world);
  if (!world) return null;
  const at = world.levels.indexOf(level.id);
  if (at >= 0 && at + 1 < world.levels.length) return getLevel(world.levels[at + 1]);
  for (let wi = worlds.indexOf(world) + 1; wi < worlds.length; wi++) {
    if (worlds[wi].levels.length) return getLevel(worlds[wi].levels[0]);
  }
  return null;
}

export function levelTitle(level) {
  const world = getWorld(level.world);
  return `${world ? world.name : "World " + level.world} ${level.index}: ${level.name}`;
}
