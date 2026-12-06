// Rewards and Rank: see your rank, pick a name colour and a particle trail. Plus the trail itself.
import { world, ActionFormData } from "./mc.js";
import { CONFIG } from "./config.js";
import { getPlayerData, savePlayerData } from "./state.js";
import { rankInfo, rankIndexFor, chosenColorIndex, refreshNameTag } from "./ranks.js";
import { showForm } from "./forms.js";
import { say, sound, safe, debugLog } from "./util.js";

const trailById = (id) => CONFIG.trails.find((t) => t.id === id) || CONFIG.trails[0];
const rankText = (r) => `${r.color}${r.bold ? "§l" : ""}${r.name}§r`;

export async function openRewardsMenu(player) {
  const data = getPlayerData(player);
  const info = rankInfo(data.points);
  const next = info.next ? `§7${info.toNext} more points for ${rankText(info.next)}` : "§6You reached the top rank!";
  const form = new ActionFormData()
    .title("§l§dRewards and Rank")
    .body(`§fRank: ${rankText(info.rank)}\n§fPoints: §e${data.points}\n${next}\n§fTrail: §b${trailById(data.trail).name}`)
    .button("§lParticle trail§r\n§7Pick one you unlocked")
    .button("§lName colour§r\n§7The colour of [Rank] above your head")
    .button("§lAll ranks§r\n§7What each rank unlocks");
  const response = await showForm(player, form);
  if (response.canceled) return;
  if (response.selection === 0) return openTrailMenu(player);
  if (response.selection === 1) return openColorMenu(player);
  if (response.selection === 2) return openLadder(player);
}

async function openTrailMenu(player) {
  const data = getPlayerData(player);
  const top = rankIndexFor(data.points);
  const form = new ActionFormData().title("§l§dParticle trail").body("§7Pick the trail that follows you.");
  for (const t of CONFIG.trails) {
    const open = t.rank <= top;
    const state = t.id === data.trail ? "§2Selected" : open ? "§aUnlocked" : `§cLocked: reach ${CONFIG.ranks[t.rank].name}`;
    form.button(`${open ? "§l" : "§8"}${t.name}§r\n${state}`);
  }
  form.button("§l< Back");
  const response = await showForm(player, form);
  if (response.canceled) return;
  const trail = CONFIG.trails[response.selection];
  if (!trail) return openRewardsMenu(player);
  if (trail.rank > top) {
    sound(player, CONFIG.sounds.deny);
    say(player, `§cThe ${trail.name} trail unlocks at rank ${CONFIG.ranks[trail.rank].name}.`);
    return;
  }
  data.trail = trail.id;
  savePlayerData(player);
  say(player, trail.id === "none" ? "§7Trail turned off." : `§aTrail: §f${trail.name}`);
}

async function openColorMenu(player) {
  const data = getPlayerData(player);
  const top = rankIndexFor(data.points);
  const current = chosenColorIndex(data);
  const form = new ActionFormData().title("§l§dName colour").body("§7Use the colour of any rank you have reached.");
  form.button(`§lAutomatic§r\n§7Always your newest rank${data.color === null ? " §2(selected)" : ""}`);
  for (let i = 0; i <= top; i++) {
    const r = CONFIG.ranks[i];
    form.button(`${r.color}${r.bold ? "§l" : ""}[${r.name}]§r\n${data.color !== null && current === i ? "§2Selected" : "§7Tap to use"}`);
  }
  form.button("§l< Back");
  const response = await showForm(player, form);
  if (response.canceled) return;
  const pick = response.selection;
  if (pick === top + 2) return openRewardsMenu(player);
  data.color = pick === 0 ? null : pick - 1;
  savePlayerData(player);
  refreshNameTag(player);
  say(player, "§aName colour changed.");
}

async function openLadder(player) {
  const data = getPlayerData(player);
  const top = rankIndexFor(data.points);
  const lines = CONFIG.ranks.map((r, i) => {
    const trail = CONFIG.trails.find((t) => t.rank === i && t.id !== "none");
    const mark = i <= top ? "§a+" : "§8-";
    return `${mark} ${rankText(r)} §7${r.points} points${trail ? ` | ${trail.name} trail` : ""}`;
  });
  const form = new ActionFormData().title("§l§dAll ranks").body(lines.join("\n")).button("§l< Back");
  const response = await showForm(player, form);
  if (!response.canceled) return openRewardsMenu(player);
}

// ---------- the trail itself ----------
const badParticles = new Set(); // ids the game did not accept (never tried again)

// A few particles behind a moving player. Called every CONFIG.trailEvery ticks.
export function tickTrails() {
  for (const player of world.getAllPlayers()) {
    safe(() => {
      const data = getPlayerData(player);
      if (data.trail === "none") return;
      const trail = trailById(data.trail);
      if (trail.rank > rankIndexFor(data.points)) return;
      const v = player.getVelocity();
      const speed = Math.hypot(v.x, v.z);
      if (speed < 0.03) return;
      const at = player.location;
      const back = 0.7 / speed;
      const pos = { x: at.x - v.x * back, y: at.y + 0.3, z: at.z - v.z * back };
      for (const id of trail.particles) {
        if (badParticles.has(id)) continue;
        try {
          player.dimension.spawnParticle(id, pos);
        } catch (e) {
          badParticles.add(id);
          debugLog(`particle ${id} not accepted`);
        }
      }
    });
  }
}
