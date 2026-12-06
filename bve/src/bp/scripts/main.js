// Brighter Visuals Experience (BVE): visitor box, whitelist door, starter chest and the Help item.
// Stable scripting only (works on a world or a Realm). Approve someone with:  /tag <gamertag> add bve_member
import { world, system, ItemStack, ItemLockMode, GameMode } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CFG, HELP_PAGES } from "./config.js";

const MEMBER = "bve_member", WELCOMED = "bve_welcomed";
const dim = () => world.getDimension("overworld");

function isMember(p) { return p.hasTag(MEMBER); }

// ---- the gate: glass for visitors, open when a member is within 4 blocks ----
function setGate(open) {
  const g = CFG.gate, type = open ? "minecraft:air" : "minecraft:white_stained_glass";
  try {
    for (let y = 0; y < 2; y++) {
      const b = dim().getBlock({ x: g.x, y: g.y + y, z: g.z });
      if (b && b.typeId !== type) b.setType(type);
    }
  } catch (e) { /* chunk not loaded yet */ }
}

function giveHelp(p) {
  const item = new ItemStack("bve:help", 1);
  item.lockMode = ItemLockMode.slot;
  item.nameTag = "§bHelp";
  p.getComponent("inventory").container.setItem(8, item);
}

function welcomeMember(p) {
  p.addTag(WELCOMED);
  p.runCommand("gamemode survival @s");
  giveHelp(p);
  p.onScreenDisplay.setTitle("§bYou're in!", { subtitle: "The door is open. Grab your starter gear.", fadeInDuration: 10, stayDuration: 80, fadeOutDuration: 20 });
  p.playSound("random.levelup");
}

function welcomeVisitor(p) {
  p.runCommand("gamemode adventure @s");
  p.onScreenDisplay.setTitle("§bWelcome to Brighter Visuals", { subtitle: "Get whitelisted at §fbve.galaxymc.us", fadeInDuration: 10, stayDuration: 120, fadeOutDuration: 20 });
  p.sendMessage("§bWelcome, Visitor! §rTo play, apply at §fbve.galaxymc.us§r. Once you're approved, the door will open for you.");
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  if (isMember(player)) { if (!player.hasTag(WELCOMED)) welcomeMember(player); else giveHelp(player); }
  else welcomeVisitor(player);
});

// ---- Help item: opens the info pages ----
function showHelp(p, page = 0) {
  const f = new ActionFormData().title("§bBrighter Visuals Help").body(HELP_PAGES[page].body);
  HELP_PAGES.forEach((h) => f.button(h.title));
  f.button("Close");
  f.show(p).then((r) => { if (!r.canceled && r.selection < HELP_PAGES.length) showHelp(p, r.selection); });
}
world.afterEvents.itemUse.subscribe(({ source, itemStack }) => {
  if (itemStack.typeId === "bve:help") showHelp(source);
});

// ---- main loop ----
system.runInterval(() => {
  let anyoneNear = false;
  const g = CFG.gate;
  for (const p of world.getAllPlayers()) {
    if (isMember(p)) {
      if (!p.hasTag(WELCOMED)) welcomeMember(p);
      const l = p.location, dx = l.x - g.x, dy = l.y - g.y, dz = l.z - g.z;
      if (dx * dx + dz * dz < 16 && Math.abs(dy) < 4) anyoneNear = true;
      // exit pad: stand on the emerald block to go to the world
      const pad = CFG.pad;
      if (Math.abs(l.x - pad.x - 0.5) < 1 && Math.abs(l.z - pad.z - 0.5) < 1 && Math.abs(l.y - pad.y - 1) < 1.5) leaveBox(p);
    }
  }
  setGate(anyoneNear);
}, 10);

function leaveBox(p) {
  const { x, z } = CFG.exit;
  p.runCommand(`tickingarea add circle ${x} 64 ${z} 2 bve_exit`);
  p.teleport({ x: x + 0.5, y: 320, z: z + 0.5 });
  p.addEffect("slow_falling", 400, { showParticles: false });
  p.sendMessage("§bHave fun!");
}
