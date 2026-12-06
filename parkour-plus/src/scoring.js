// What a finished run is worth: personal best, points, par bonus, leaderboard, rank.
import { CONFIG } from "./config.js";
import { getPlayerData, savePlayerData, recordTime } from "./state.js";
import { rankIndexFor } from "./ranks.js";

export function basePoints(level) {
  return CONFIG.points.perWorld * level.world;
}

export function bonusPoints(level) {
  return Math.round(basePoints(level) * CONFIG.points.parBonusFactor);
}

// Saves a finished run (it must already be checked: not too fast, all checkpoints). Returns what happened.
export function completeLevel(player, level, ms) {
  const data = getPlayerData(player);
  const key = String(level.id);
  const old = data.levels[key] || null;
  const firstClear = !old;
  const newBest = !old || ms < old.best;
  const underPar = ms < level.par * 1000;

  const base = firstClear ? basePoints(level) : 0;
  const bonus = underPar && !(old && old.bonus) ? bonusPoints(level) : 0;

  const rankBefore = rankIndexFor(data.points);
  data.levels[key] = { best: newBest ? ms : old.best, bonus: Boolean((old && old.bonus) || underPar) };
  data.points += base + bonus;
  const rankAfter = rankIndexFor(data.points);
  savePlayerData(player);

  const board = newBest ? recordTime(level.id, player.name, ms) : { onBoard: false, position: null, improved: false };

  return {
    ms,
    oldBest: old ? old.best : null,
    best: data.levels[key].best,
    firstClear,
    newBest,
    underPar,
    base,
    bonus,
    earned: base + bonus,
    points: data.points,
    rankBefore,
    rankAfter,
    rankedUp: rankAfter > rankBefore,
    board,
  };
}
