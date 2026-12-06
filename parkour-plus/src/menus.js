// The Level Menu: first the worlds, then the levels of one world.
import { ActionFormData } from "./mc.js";
import { CONFIG } from "./config.js";
import { getPlayerData, clearedCount } from "./state.js";
import { worlds, getWorld, worldLevels, isLevelUnlocked, isWorldUnlocked } from "./levels.js";
import { rankInfo } from "./ranks.js";
import { startLevel } from "./runs.js";
import { showForm } from "./forms.js";
import { formatTime, isAdmin, say, sound } from "./util.js";

export async function openLevelMenu(player) {
  const data = getPlayerData(player);
  const admin = isAdmin(player);
  const info = rankInfo(data.points);
  const form = new ActionFormData()
    .title("§l§bParkour Plus")
    .body(`§fRank: ${info.rank.color}${info.rank.name} §7- §f${data.points} points\n§7Pick a world.`);
  for (const w of worlds) {
    let sub;
    if (w.levels.length === 0) sub = "§7Coming soon";
    else if (!isWorldUnlocked(w, data, admin)) sub = "§cLocked";
    else sub = `§a${clearedCount(data, w.levels)}/${w.levels.length} cleared`;
    form.button(`${w.color || "§f"}§lWorld ${w.id}: ${w.name}§r\n${sub}`);
  }
  const response = await showForm(player, form);
  if (response.canceled) return;
  const world = worlds[response.selection];
  if (!world) return;
  if (world.levels.length === 0) {
    say(player, `§7World ${world.id} (${world.name}) is coming soon.`);
    return;
  }
  if (!isWorldUnlocked(world, data, admin)) {
    sound(player, CONFIG.sounds.deny);
    say(player, `§cWorld ${world.id} is locked. Clear the last level of World ${world.id - 1} first.`);
    return;
  }
  await openWorldMenu(player, world.id);
}

export async function openWorldMenu(player, worldId) {
  const world = getWorld(worldId);
  if (!world) return;
  const data = getPlayerData(player);
  const admin = isAdmin(player);
  const levels = worldLevels(worldId);
  const form = new ActionFormData()
    .title(`${world.color || "§f"}§lWorld ${world.id}: ${world.name}`)
    .body(`§7${clearedCount(data, world.levels)}/${world.levels.length} cleared. Pick a level.`);
  for (const level of levels) {
    const rec = data.levels[String(level.id)];
    let sub;
    if (rec) sub = `§aCleared ${formatTime(rec.best)}`;
    else if (isLevelUnlocked(level, data, admin)) sub = "§7Not cleared yet";
    else sub = "§cLocked";
    form.button(`§l${level.index}. ${level.name}§r\n${sub} §8| par ${formatTime(level.par * 1000)}`);
  }
  form.button("§l< Back to the worlds");
  const response = await showForm(player, form);
  if (response.canceled) return;
  if (response.selection === levels.length) return openLevelMenu(player);
  const level = levels[response.selection];
  if (level) startLevel(player, level.id);
}
