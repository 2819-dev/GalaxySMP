// The text on the action bar while a level is being played.
import { formatTime, TICK_MS } from "./util.js";

// run.startTick is null until the player has left the start box.
export function elapsedMs(run, now) {
  return run.startTick === null ? 0 : Math.max(0, (now - run.startTick) * TICK_MS);
}

export function hudText(level, run, now) {
  if (run.startTick === null) return `§7Ready: §f${level.name} §7- the timer starts when you move`;
  const cps = level.checkpoints.length;
  const cp = cps ? ` §7| §bCheckpoint ${run.reached}/${cps}` : "";
  return `§e${formatTime(elapsedMs(run, now))} §7| §f${level.name}${cp}`;
}
