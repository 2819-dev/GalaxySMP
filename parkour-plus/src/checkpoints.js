// Which checkpoint is the player standing in? Checkpoints count only in order along the course.
import { boxContains } from "./util.js";

// reached = how many checkpoints are already saved (0..n). rx,ry,rz = the player's position relative to the map.
// Returns { hit: i } for the next checkpoint in line, { skipped: i } when the player is in a later one, or null.
export function checkpointAt(level, reached, rx, ry, rz) {
  const cps = level.checkpoints;
  if (reached < cps.length && boxContains(cps[reached].box, rx, ry, rz)) return { hit: reached };
  for (let i = reached + 1; i < cps.length; i++) {
    if (boxContains(cps[i].box, rx, ry, rz)) return { skipped: reached };
  }
  return null;
}

// Where a player goes after falling: the last saved checkpoint, or the start.
export function respawnSpot(level, reached) {
  return reached > 0 ? level.checkpoints[reached - 1] : level.start;
}

// Every checkpoint touched in order?
export function allReached(level, reached) {
  return reached >= level.checkpoints.length;
}
