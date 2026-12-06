import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

test("the 32 KB guard: too-big data is refused and the old value stays", async () => {
  const { state, world, CONFIG } = await boot();
  assert.ok(state.writeJson(world, "pp_test", { a: 1 }));
  const huge = { text: "x".repeat(CONFIG.maxPropertyChars + 10) };
  const warn = console.warn;
  let warned = "";
  console.warn = (...a) => (warned += a.join(" "));
  try {
    assert.equal(state.writeJson(world, "pp_test", huge), false);
  } finally {
    console.warn = warn;
  }
  assert.match(warned, /too big/);
  assert.deepEqual(state.readJson(world, "pp_test", null), { a: 1 }, "the earlier value is untouched");
  assert.ok(CONFIG.maxPropertyChars < 32767, "our limit is under the game's");
});

test("a player's full progress (100 levels) is far below the limit", async () => {
  const { state, CONFIG } = await boot();
  const data = state.newPlayerData();
  for (let id = 1; id <= 100; id++) data.levels[id] = { best: 1234567, bonus: true };
  data.points = 8250;
  assert.ok(JSON.stringify(data).length < 8000, `size ${JSON.stringify(data).length}`);
  assert.ok(JSON.stringify(data).length < CONFIG.maxPropertyChars / 3);
});

test("a leaderboard (10 long names) is small", async () => {
  const { state, CONFIG } = await boot();
  const list = Array.from({ length: 10 }, (_, i) => ({ n: "Name".padEnd(16, "x") + i, ms: 123456 + i }));
  assert.ok(JSON.stringify(list).length < 1000);
  assert.ok(JSON.stringify(list).length < CONFIG.maxPropertyChars);
});

test("leaderboard: sorted by time, one line per player, ties keep the earlier player first", async () => {
  const { state } = await boot();
  assert.deepEqual(state.getLeaderboard(1), []);
  state.recordTime(1, "Cara", 30000);
  state.recordTime(1, "Ann", 20000);
  state.recordTime(1, "Bob", 20000); // ties with Ann: Ann stays first
  state.recordTime(1, "Dee", 25000);
  assert.deepEqual(state.getLeaderboard(1).map((e) => e.n), ["Ann", "Bob", "Dee", "Cara"]);

  const slower = state.recordTime(1, "ANN", 99999); // same player (any capitals), slower: ignored
  assert.deepEqual(slower, { onBoard: true, position: 1, improved: false });
  assert.equal(state.getLeaderboard(1).length, 4);

  const faster = state.recordTime(1, "Cara", 19999); // improves: moves to the top, no second line
  assert.deepEqual(faster, { onBoard: true, position: 1, improved: true });
  assert.deepEqual(state.getLeaderboard(1).map((e) => e.n), ["Cara", "Ann", "Bob", "Dee"]);

  const same = state.recordTime(1, "Cara", 19999); // an equal time is not an improvement
  assert.equal(same.improved, false);
});

test("leaderboard: only the top 10 are kept", async () => {
  const { state } = await boot();
  for (let i = 1; i <= 12; i++) state.recordTime(2, `P${i}`, i * 1000);
  const list = state.getLeaderboard(2);
  assert.equal(list.length, 10);
  assert.equal(list[0].n, "P1");
  assert.equal(list[9].n, "P10");
  assert.deepEqual(state.recordTime(2, "Slow", 999999), { onBoard: false, position: null, improved: false });
  const fast = state.recordTime(2, "Fast", 500);
  assert.equal(fast.position, 1);
  const names = state.getLeaderboard(2).map((e) => e.n);
  assert.equal(names.length, 10);
  assert.ok(!names.includes("P10"), "the slowest one dropped out");
});

test("leaderboards are separate properties, one per level", async () => {
  const { state, world } = await boot();
  state.recordTime(1, "Ann", 1000);
  state.recordTime(2, "Bob", 2000);
  assert.ok(world.props.has("pp_lb_1") && world.props.has("pp_lb_2"));
  assert.equal(state.getLeaderboard(1)[0].n, "Ann");
  assert.equal(state.getLeaderboard(2)[0].n, "Bob");
});

test("removeFromBoards takes a player off the given levels", async () => {
  const { state } = await boot();
  state.recordTime(1, "Ann", 1000);
  state.recordTime(2, "Ann", 1000);
  state.recordTime(2, "Bob", 2000);
  assert.equal(state.removeFromBoards("ann", [1, 2, 3]), 2);
  assert.deepEqual(state.getLeaderboard(1), []);
  assert.deepEqual(state.getLeaderboard(2).map((e) => e.n), ["Bob"]);
});

test("player progress is saved on the player and read back", async () => {
  const env = await boot();
  const { state } = env;
  const p = env.mc.addPlayer("Ann");
  const data = state.getPlayerData(p);
  assert.deepEqual(data, state.newPlayerData());
  data.points = 120;
  data.levels["1"] = { best: 41234, bonus: true };
  data.trail = "sparkles";
  assert.ok(state.savePlayerData(p));
  assert.ok(typeof p.props.get("pp_player") === "string");
  const back = state.reloadPlayerData(p);
  assert.deepEqual(back, data);
});

test("broken or odd saved data falls back to safe defaults", async () => {
  const env = await boot();
  const { state } = env;
  const p = env.mc.addPlayer("Ann");
  p.setDynamicProperty("pp_player", "{not json");
  assert.deepEqual(state.reloadPlayerData(p), state.newPlayerData());
  p.setDynamicProperty("pp_player", JSON.stringify({ points: -5, levels: { 1: { best: "fast" }, 2: { best: 5000 } }, trail: 7, color: "red" }));
  const d = state.reloadPlayerData(p);
  assert.equal(d.points, 0);
  assert.deepEqual(Object.keys(d.levels), ["2"]);
  assert.equal(d.trail, "none");
  assert.equal(d.color, null);
});

test("the map position is stored in a world property", async () => {
  const env = await boot({ anchor: null });
  const { state, world } = env;
  assert.equal(state.getAnchor(), null);
  assert.ok(state.setAnchor({ x: 10.9, y: -60.2, z: -3.5 }));
  assert.deepEqual(state.getAnchor(), { x: 10, y: -61, z: -4 });
  assert.ok(world.props.has("pp_anchor"));
  world.setDynamicProperty("pp_anchor", JSON.stringify({ x: "a" }));
  const again = await env.fresh("state.js"); // a restart of the game reads the (broken) property
  assert.equal(again.getAnchor(), null);
});

test("queued resets happen once", async () => {
  const { state } = await boot();
  state.queueReset("Ann");
  assert.equal(state.takeReset("ann"), true);
  assert.equal(state.takeReset("ann"), false);
  assert.equal(state.takeReset("nobody"), false);
});

test("flagged runs keep only the last 20", async () => {
  const { state } = await boot();
  for (let i = 0; i < 25; i++) state.addFlag({ name: "N" + i, levelId: 1, ms: 1000, par: 20 });
  const flags = state.getFlags();
  assert.equal(flags.length, 20);
  assert.equal(flags[19].name, "N24");
});
