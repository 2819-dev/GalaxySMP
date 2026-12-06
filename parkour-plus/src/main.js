// Parkour Plus: the entry point. It listens for players joining, respawning and using the hotbar items,
// and runs the small checks on a timer. Everything else is in the other files.
import { world, system, GameMode } from "./mc.js";
import { CONFIG } from "./config.js";
import { getPlayerData, forgetPlayer, resetPlayerData, takeReset } from "./state.js";
import { giveHotbar, actionForItem, hasAdminBook } from "./items.js";
import { refreshNameTag } from "./ranks.js";
import { tickRuns, guardHub, getRun, dropRun, teleportToHub, leaveToHub, restartLevel, toLastCheckpoint } from "./runs.js";
import { openLevelMenu } from "./menus.js";
import { openRewardsMenu, tickTrails } from "./rewards.js";
import { openAdminMenu } from "./admin.js";
import { tickBoards, markAllDirty } from "./boards.js";
import { safe, say, isAdmin, debugLog, describeError, ADMIN_PROP } from "./util.js";

const SPAWN_DELAY_TICKS = 5; // the player is fully in the world a moment after the join event

// ---------- keeping players alive and set up ----------

function applyEffects(player) {
  for (const e of CONFIG.effects) {
    safe(() => {
      const have = player.getEffect(e.id);
      if (!have || have.amplifier !== e.amplifier || have.duration < 1000000) {
        player.addEffect(e.id, CONFIG.effectTicks, { amplifier: e.amplifier, showParticles: false });
      }
    });
  }
}

function setAdventure(player) {
  if (!CONFIG.setAdventure) return;
  safe(() => {
    const mode = GameMode ? GameMode.Adventure : "Adventure";
    if (typeof player.setGameMode === "function" && player.getGameMode() !== mode) player.setGameMode(mode);
  });
}

function prepare(player, { adventure }) {
  if (adventure) setAdventure(player);
  applyEffects(player);
  giveHotbar(player);
  refreshNameTag(player);
}

function onSpawn(event) {
  const player = event.player;
  system.runTimeout(() => {
    safe(() => {
      if (event.initialSpawn) {
        dropRun(player.id);
        if (takeReset(player.name)) resetPlayerData(player);
        getPlayerData(player);
        safe(() => player.sendMessage(`§8Parkour Plus ${CONFIG.version} is running.`));
        prepare(player, { adventure: true });
        if (teleportToHub(player)) safe(() => player.sendMessage(CONFIG.welcome.join("\n")));
        else say(player, isAdmin(player) ? "§eThe map is not built yet. Use the Admin Menu book in your hotbar." : "§eThe map is not built yet. Please wait for an operator to set it up.");
      } else {
        prepare(player, { adventure: true });
        if (getRun(player)) toLastCheckpoint(player);
        else teleportToHub(player);
      }
    });
  }, SPAWN_DELAY_TICKS);
}

// ---------- "/scriptevent pp:admin": makes the add-on look for you ----------
// Only people who may use commands can run /scriptevent (the game refuses it for everyone else), so whoever runs it is allowed
// to be an admin. "/scriptevent pp:admin" adds the Admin Menu book to your hotbar and remembers you; "/scriptevent pp:admin off" undoes it.

function onScriptEvent(event) {
  if (event.id !== "pp:admin") return;
  const player = event.sourceEntity;
  if (!player || player.typeId !== "minecraft:player") return; // a command block or a function: no one to give the book to
  const wantsOff = String(event.message || "").trim().toLowerCase() === "off";
  if (wantsOff) {
    safe(() => player.setDynamicProperty(ADMIN_PROP, undefined));
    giveHotbar(player); // takes the book away again, unless the game itself says they are an operator
    return say(player, "§eParkour Plus: you are not remembered as an admin any more.");
  }
  say(player, `§7Parkour Plus ${CONFIG.version}: the command arrived.`);
  let problems = [];
  try {
    player.setDynamicProperty(ADMIN_PROP, true);
  } catch (e) {
    problems.push(`could not remember you (${describeError(e)})`);
  }
  problems = problems.concat(giveHotbar(player));
  if (hasAdminBook(player)) {
    say(player, "§aYou are an admin. §fThe §cAdmin Menu§f book is in the 8th slot of your hotbar.");
  } else {
    say(player, "§cThe Admin Menu book could not be placed in your hotbar.");
  }
  for (const p of problems.slice(0, 4)) say(player, `§c- ${p}`);
}

function onLeave(event) {
  dropRun(event.playerId);
  forgetPlayer(event.playerId);
  lastUse.delete(event.playerId);
}

// ---------- hotbar items ----------

const lastUse = new Map(); // player id -> tick of the last item use (the game can report one tap twice)

function handleItem(player, itemStack) {
  const action = actionForItem(itemStack);
  if (!action) return;
  const now = system.currentTick;
  if (now - (lastUse.get(player.id) ?? -100) < 8) return;
  lastUse.set(player.id, now);
  let result;
  switch (action) {
    case "menu": result = openLevelMenu(player); break;
    case "restart": result = restartLevel(player); break;
    case "checkpoint": result = toLastCheckpoint(player); break;
    case "rewards": result = openRewardsMenu(player); break;
    case "admin": result = openAdminMenu(player); break;
    case "hub": result = leaveToHub(player); break;
  }
  if (result && typeof result.catch === "function") result.catch((e) => debugLog(`menu: ${describeError(e)}`));
}

// ---------- timers ----------

function maintain() {
  for (const player of world.getAllPlayers()) {
    safe(() => {
      applyEffects(player);
      giveHotbar(player);
      refreshNameTag(player);
    });
  }
}

function init() {
  markAllDirty();
  for (const player of world.getAllPlayers()) safe(() => prepare(player, { adventure: false }));
}

world.afterEvents.playerSpawn.subscribe(onSpawn);
if (system.afterEvents && system.afterEvents.scriptEventReceive) {
  system.afterEvents.scriptEventReceive.subscribe((event) => safe(() => onScriptEvent(event)));
}
world.afterEvents.playerLeave.subscribe(onLeave);
world.afterEvents.itemUse.subscribe((event) => safe(() => handleItem(event.source, event.itemStack)));
if (world.afterEvents.playerInteractWithBlock) {
  world.afterEvents.playerInteractWithBlock.subscribe((event) => safe(() => handleItem(event.player, event.itemStack)));
}

system.runInterval(() => safe(tickRuns), CONFIG.checkEvery);
system.runInterval(() => safe(guardHub), 20);
system.runInterval(() => safe(maintain), CONFIG.maintainEvery);
system.runInterval(() => safe(tickTrails), CONFIG.trailEvery);
system.runInterval(() => safe(tickBoards), CONFIG.boardEvery);
system.runTimeout(() => safe(init), 20);
