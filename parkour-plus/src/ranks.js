// Ranks: which rank a point total gives, the name tag above the head, and the rank-up celebration.
import { system, world } from "./mc.js";
import { CONFIG } from "./config.js";
import { getPlayerData } from "./state.js";
import { safe, sound, title } from "./util.js";

export function rankIndexFor(points) {
  let at = 0;
  CONFIG.ranks.forEach((r, i) => {
    if (points >= r.points) at = i;
  });
  return at;
}

// { index, rank, next (or null), toNext (points still needed), points }
export function rankInfo(points) {
  const index = rankIndexFor(points);
  const next = CONFIG.ranks[index + 1] || null;
  return { index, rank: CONFIG.ranks[index], next, toNext: next ? next.points - points : 0, points };
}

// The colour the player picked for [Rank], never one they have not unlocked.
export function chosenColorIndex(data) {
  const top = rankIndexFor(data.points);
  if (data.color === null || data.color > top) return top;
  return data.color;
}

// "[Runner] Name" with the rank colour (bold for the top ranks).
export function nameTagText(playerName, data) {
  const index = chosenColorIndex(data);
  const shown = CONFIG.ranks[rankIndexFor(data.points)];
  const style = CONFIG.ranks[index];
  return style.bold ? `${style.color}§l[${shown.name}]§r §f${playerName}` : `${style.color}[${shown.name}] §f${playerName}`;
}

// Puts the tag above the player's head (only writes when it changed, so it never flickers).
export function refreshNameTag(player) {
  safe(() => {
    const wanted = nameTagText(player.name, getPlayerData(player));
    if (player.nameTag !== wanted) player.nameTag = wanted;
  });
}

// Title, sound, a message for everybody and a few bursts of particles.
export function celebrateRankUp(player, rank) {
  title(player, "§l§6RANK UP!", `§fYou are now ${rank.color}${rank.bold ? "§l" : ""}[${rank.name}]`, 70);
  sound(player, CONFIG.sounds.rankUp);
  safe(() => world.sendMessage(`${CONFIG.prefix}§e${player.name} §freached ${rank.color}${rank.bold ? "§l" : ""}[${rank.name}]§r§f!`));
  const burst = () => {
    sound(player, CONFIG.sounds.rankUpBurst, 1, 1.2);
    safe(() => {
      const at = player.location;
      for (const id of CONFIG.rankUpParticles) {
        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2;
          player.dimension.spawnParticle(id, { x: at.x + Math.cos(angle) * 1.2, y: at.y + 1 + (i % 2) * 0.6, z: at.z + Math.sin(angle) * 1.2 });
        }
      }
    });
  };
  burst();
  system.runTimeout(burst, 8);
  system.runTimeout(burst, 16);
}
