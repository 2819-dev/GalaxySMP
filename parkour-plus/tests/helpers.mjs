// Shared test helpers: boot a fresh copy of the add-on against the fake game, join players, move them, step time.
import { __mock } from "./mock/server.js";
import { __ui } from "./mock/server-ui.js";

let counter = 0;
const SRC = new URL("../src/", import.meta.url);

export const ANCHOR = { x: 100, y: 50, z: 200 };
const MODULES = ["config", "util", "state", "levels", "ranks", "items", "boards", "builder", "scoring", "forms", "runs", "menus", "rewards", "admin"];

export const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

// A new world and a new copy of every script. data: "fixtures" (tests/fixtures) or "real" (parkour-plus/data).
export async function boot({ data = "fixtures", anchor = ANCHOR } = {}) {
  __mock.reset();
  __ui.reset();
  const q = `?pp=${++counter}&data=${data}`;
  const load = (file) => import(new URL(file + q, SRC).href);
  const env = { mc: __mock, ui: __ui, system: __mock.system, world: __mock.world, dim: __mock.overworld, load };
  for (const name of MODULES) env[name] = await load(`${name}.js`);
  env.CONFIG = env.config.CONFIG;
  // a separate copy of one script (for checking what a restart of the game reads back)
  env.fresh = (file) => import(new URL(`${file}?pp=${++counter}&data=${data}`, SRC).href);
  await load("main.js");
  if (anchor) env.state.setAnchor(anchor);

  env.tick = (n = 1) => __mock.system.advance(n);
  env.flush = flush;
  // a player joins: the join event, then a moment for the delayed set-up
  env.join = (name, { op = false, pos, initial = true, noLevel = false } = {}) => {
    const player = __mock.addPlayer(name, { op, pos, noLevel });
    __mock.world.afterEvents.playerSpawn.fire({ player, initialSpawn: initial });
    env.tick(env.CONFIG.checkEvery * 4);
    return player;
  };
  env.leave = (player) => {
    __mock.world.afterEvents.playerLeave.fire({ playerId: player.id, playerName: player.name });
    __mock.removePlayer(player);
  };
  // put a player at a map position (relative to the anchor), then let the checks run
  env.moveTo = (player, rel, ticks = env.CONFIG.checkEvery) => {
    const a = env.state.getAnchor() || ANCHOR;
    player.location = { x: a.x + rel[0], y: a.y + rel[1], z: a.z + rel[2] };
    env.tick(ticks);
  };
  env.abs = (rel) => {
    const a = env.state.getAnchor() || ANCHOR;
    return { x: a.x + rel[0], y: a.y + rel[1], z: a.z + rel[2] };
  };
  // pick a level and wait until the start grace has passed
  env.start = (player, levelId) => {
    const ok = env.runs.startLevel(player, levelId);
    env.tick(env.CONFIG.startGraceTicks + 2);
    return ok;
  };
  env.level = (id) => env.levels.getLevel(id);
  // Walk the whole course of a level: leave the start box, touch every checkpoint in order, step on the finish.
  // The finish is reached exactly `seconds` after the timer started (the timer starts at the check that sees the player outside the start box).
  env.play = (player, levelId, seconds = 20) => {
    const level = env.level(levelId);
    env.start(player, levelId);
    env.moveTo(player, [level.start.pos[0] + 5, level.start.pos[1], level.start.pos[2] + 5]);
    const points = [...level.checkpoints.map((c) => c.pos), level.finish.pos];
    const total = Math.round(seconds * 20); // ticks from the start of the timer to the finish check
    let used = 0;
    points.forEach((pos, i) => {
      const target = i === points.length - 1 ? total : Math.round((total * (i + 1)) / points.length / 2) * 2;
      env.tick(target - used - env.CONFIG.checkEvery); // wait where we are
      env.moveTo(player, pos, env.CONFIG.checkEvery); // step into the next box: seen at the next check
      used = target;
    });
  };
  return env;
}
