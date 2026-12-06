// The Admin Menu (operators only): map position, building, boards, resetting a player.
import { world, ActionFormData, ModalFormData } from "./mc.js";
import { getAnchor, setAnchor, getFlags, resetPlayerData, removeFromBoards, queueReset } from "./state.js";
import { worlds, allLevels, hub } from "./levels.js";
import { showForm, confirm } from "./forms.js";
import { selectSteps, startBuild, isBuilding, fitAnchorY } from "./builder.js";
import { rebuildAll, markAllDirty } from "./boards.js";
import { refreshNameTag } from "./ranks.js";
import { giveHotbar } from "./items.js";
import { dropRun, teleportToHub } from "./runs.js";
import { formatTime, isAdmin, say, safe, standPos } from "./util.js";

const NOT_ALLOWED = "§cOnly operators can use the Admin Menu.";

export async function openAdminMenu(player) {
  if (!isAdmin(player)) return say(player, NOT_ALLOWED);
  const anchor = getAnchor();
  const form = new ActionFormData()
    .title("§l§cAdmin Menu")
    .body(anchor ? `§7Map position: §f${anchor.x} ${anchor.y} ${anchor.z}${isBuilding() ? "\n§eA build is running." : ""}` : "§eStep 1: stand where the map should start and tap the first button.");
  const actions = [
    ["§lSet map position here§r\n§7The map's 0,0,0 is where you stand", () => setPosition(player)],
    ["§lBuild the whole map§r\n§7Everything that is made so far", () => buildAsk(player, { kind: "all" }, "the whole map")],
    ["§lBuild only the hub§r", () => buildAsk(player, { kind: "hub" }, "the hub")],
    ["§lBuild one world§r", () => pickWorldToBuild(player)],
    ["§lBuild or rebuild one level§r", () => pickLevelToBuild(player)],
    ["§lGo to the hub§r", () => goToHub(player)],
    ["§lShow the map position§r", () => showPosition(player)],
    ["§lReset a player's progress§r", () => pickPlayerToReset(player)],
    ["§lRebuild leaderboard boards§r", () => rebuildBoards(player)],
    ["§lFlagged runs§r\n§7Times that were too fast to believe", () => showFlags(player)],
  ];
  for (const [label] of actions) form.button(label);
  const response = await showForm(player, form);
  if (response.canceled) return;
  const chosen = actions[response.selection];
  if (chosen) await chosen[1]();
}

// ---------- the map position ----------

async function setPosition(player) {
  if (!isAdmin(player)) return say(player, NOT_ALLOWED);
  if (isBuilding()) return say(player, "§eWait until the build is done.");
  if (safe(() => player.dimension.id, "minecraft:overworld").replace("minecraft:", "") !== "overworld") return say(player, "§cThe map goes in the Overworld. Go there first.");
  if (getAnchor() && !(await confirm(player, "§l§cMove the map position?", "The blocks that are already built do not move. After changing it, build the map again.", "Yes, use this spot"))) return;
  const at = player.location;
  const y = fitAnchorY(Math.floor(at.y));
  if (y === null) return say(player, "§cThe map is taller than this world, so it cannot be built here.");
  if (!setAnchor({ x: at.x, y, z: at.z })) return say(player, "§cCould not save the position.");
  const a = getAnchor();
  safe(() => world.setDefaultSpawnLocation(standPos(a, hub.spawn.pos)));
  markAllDirty();
  say(player, `§aMap position saved: §f${a.x} ${a.y} ${a.z}§a. Next: tap "Build the whole map".`);
  if (y !== Math.floor(at.y)) say(player, `§7The map reaches far below its position, so it was raised from height ${Math.floor(at.y)} to ${y} to fit the world. It will stand on the ground you are on.`);
}

// A map position saved earlier may be too low or too high for the whole map (an older version did not check). Fix it before building.
function fitSavedPosition(player) {
  const a = getAnchor();
  if (!a) return true;
  const y = fitAnchorY(a.y);
  if (y === null) {
    say(player, "§cThe map is taller than this world, so it cannot be built here.");
    return false;
  }
  if (y === a.y) return true;
  if (!setAnchor({ x: a.x, y, z: a.z })) {
    say(player, "§cCould not save the position.");
    return false;
  }
  safe(() => world.setDefaultSpawnLocation(standPos(getAnchor(), hub.spawn.pos)));
  markAllDirty();
  say(player, `§7The map would not fit the world at height ${a.y}, so the map position was raised to ${y}. Parts built before at the old height stay where they are: build the whole map again.`);
  return true;
}

function showPosition(player) {
  const a = getAnchor();
  say(player, a ? `§fMap position: §e${a.x} ${a.y} ${a.z}` : "§eThe map position is not set yet.");
}

function goToHub(player) {
  if (!teleportToHub(player)) say(player, '§eSet the map position first, and build the hub.');
}

// ---------- building ----------

async function buildAsk(player, selector, what) {
  if (!isAdmin(player)) return say(player, NOT_ALLOWED);
  const steps = selectSteps(selector);
  if (steps.length === 0) return say(player, "§eThere is nothing to build for that yet.");
  const ok = await confirm(player, "§l§cBuild " + what + "?", `Everything inside ${steps.length === 1 ? "the area" : "the " + steps.length + " areas"} is cleared and built again. It is safe to repeat. Stay near the map while it works.`, "Yes, build");
  if (!ok) return;
  if (!isAdmin(player)) return say(player, NOT_ALLOWED);
  if (!fitSavedPosition(player)) return;
  const result = startBuild(player, steps, what, () => {
    const boards = rebuildAll();
    if (boards.total) say(player, `§7Leaderboards: ${boards.done} placed${boards.pending ? `, ${boards.pending} will appear when somebody walks near them` : ""}.`);
  });
  say(player, (result.ok ? "§a" : "§c") + result.message);
  if (!result.ok && result.problems) for (const p of result.problems.slice(1, 5)) say(player, `§c- ${p}`);
}

async function pickWorldToBuild(player) {
  const choices = worlds.filter((w) => selectSteps({ kind: "world", world: w.id }).length > 0);
  if (!choices.length) return say(player, "§eNo world has anything to build yet.");
  const form = new ActionFormData().title("§l§cBuild one world");
  for (const w of choices) form.button(`World ${w.id}: ${w.name}`);
  const response = await showForm(player, form);
  if (response.canceled) return;
  const w = choices[response.selection];
  if (w) await buildAsk(player, { kind: "world", world: w.id }, `World ${w.id}`);
}

async function pickLevelToBuild(player) {
  const choices = worlds.filter((w) => w.levels.length > 0);
  if (!choices.length) return say(player, "§eNo level has been made yet.");
  const wform = new ActionFormData().title("§l§cWhich world?");
  for (const w of choices) wform.button(`World ${w.id}: ${w.name}`);
  const wr = await showForm(player, wform);
  if (wr.canceled) return;
  const w = choices[wr.selection];
  if (!w) return;
  const levels = allLevels.filter((l) => l.world === w.id);
  const lform = new ActionFormData().title(`§l§cWorld ${w.id}: which level?`);
  for (const l of levels) lform.button(`${l.index}. ${l.name}`);
  const lr = await showForm(player, lform);
  if (lr.canceled) return;
  const level = levels[lr.selection];
  if (level) await buildAsk(player, { kind: "level", levelId: level.id }, `Level ${level.index} of World ${w.id} (${level.name})`);
}

// ---------- boards, flags ----------

function rebuildBoards(player) {
  if (!getAnchor()) return say(player, "§eSet the map position first.");
  const r = rebuildAll();
  say(player, `§aBoards: ${r.done} of ${r.total} are right now${r.pending ? `. The other ${r.pending} are far away and will be fixed when somebody walks near them` : ""}${r.removed ? `. ${r.removed} stray board(s) removed` : ""}.`);
}

function showFlags(player) {
  const flags = getFlags();
  if (!flags.length) return say(player, "§7No flagged runs.");
  const lines = flags.slice(-10).map((f) => `§f${f.name} §7level ${f.levelId}: §c${formatTime(f.ms)} §7(par ${formatTime(f.par * 1000)}) ${new Date(f.at).toISOString().slice(0, 16).replace("T", " ")}`);
  safe(() => player.sendMessage(`${"§c§lFlagged runs (newest last)"}\n${lines.join("\n")}`));
}

// ---------- resetting a player ----------

// Wipes a player's points, times and rewards, and takes them off the leaderboards. Used by the menu.
export function resetProgressFor(target) {
  dropRun(target.id);
  resetPlayerData(target);
  removeFromBoards(target.name, allLevels.map((l) => l.id));
  markAllDirty();
  refreshNameTag(target);
  giveHotbar(target);
}

async function pickPlayerToReset(admin) {
  const online = world.getAllPlayers();
  const form = new ActionFormData().title("§l§cReset a player").body("§7Pick a player. Their points, times and rewards are wiped.");
  for (const p of online) form.button(p.name);
  form.button("§lSomeone who is not online§r\n§7Type their name");
  const response = await showForm(admin, form);
  if (response.canceled) return;
  if (response.selection < online.length) {
    const target = online[response.selection];
    if (!(await confirm(admin, "§l§cReset " + target.name + "?", "All their points, best times and rewards are deleted. This cannot be undone.", "Yes, reset"))) return;
    if (!isAdmin(admin)) return say(admin, NOT_ALLOWED);
    resetProgressFor(target);
    say(admin, `§a${target.name}'s progress was reset.`);
    safe(() => target.sendMessage(`${"§b[Parkour]§r §eYour Parkour Plus progress was reset by an operator."}`));
    return;
  }
  const modal = new ModalFormData().title("§l§cReset a player").textField("Their name exactly as in the game", "Name");
  const typed = await showForm(admin, modal);
  const name = typed.canceled || !typed.formValues ? "" : String(typed.formValues[0] || "").trim();
  if (!name) return;
  if (!(await confirm(admin, "§l§cReset " + name + "?", "They are reset the next time they join. Their leaderboard lines are removed now.", "Yes, reset"))) return;
  if (!isAdmin(admin)) return say(admin, NOT_ALLOWED);
  queueReset(name);
  removeFromBoards(name, allLevels.map((l) => l.id));
  markAllDirty();
  say(admin, `§a${name} will be reset when they next join.`);
}
