import { test } from "node:test";
import assert from "node:assert/strict";
import { boot, ANCHOR } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "");

// Runs a build to the end (2 ticks at a time). Returns { result, summary }.
function runBuild(env, admin, steps, what = "the test map", maxPasses = 4000) {
  let summary = null;
  const result = env.builder.startBuild(admin, steps, what, (s) => (summary = s));
  for (let i = 0; i < maxPasses && env.builder.isBuilding(); i++) env.tick(env.CONFIG.build.runEvery);
  return { result, summary };
}

const all = (env) => env.builder.selectSteps({ kind: "all" });
const at = (rel) => ({ x: ANCHOR.x + rel[0], y: ANCHOR.y + rel[1], z: ANCHOR.z + rel[2] });
const typeAtRel = (env, rel) => env.dim.getBlock(at(rel)).typeId;

// ---------- choosing steps ----------

test("steps are chosen by their labels: all, hub, one world, one level", async () => {
  const env = await boot();
  const labels = (sel) => env.builder.selectSteps(sel).map((s) => s.label);
  assert.equal(labels({ kind: "all" }).length, 4);
  assert.deepEqual(labels({ kind: "hub" }), ["Hub"]);
  assert.deepEqual(labels({ kind: "world", world: 1 }), ["World 1 - Level 1: First Steps", "World 1 - Level 2: Second Hop"]);
  assert.deepEqual(labels({ kind: "world", world: 2 }), ["World 2 - Level 1: Cloud Run"]);
  assert.deepEqual(labels({ kind: "world", world: 7 }), []);
  assert.deepEqual(labels({ kind: "level", levelId: 2 }), ["World 1 - Level 2: Second Hop"]);
  assert.deepEqual(labels({ kind: "level", levelId: 999 }), []);
});

test("a level is also found by its area when the label looks different", async () => {
  const env = await boot();
  const { BUILD } = await env.load("data.js");
  BUILD.steps[2].label = "Second Hop (something else)";
  assert.deepEqual(env.builder.selectSteps({ kind: "level", levelId: 2 }).map((s) => s.label), ["Second Hop (something else)"]);
});

// ---------- refusing ----------

test("it refuses to run when the map position is not set", async () => {
  const env = await boot({ anchor: null });
  const admin = env.join("Boss", { op: true });
  const r = env.builder.startBuild(admin, all(env), "all");
  assert.equal(r.ok, false);
  assert.match(r.message, /map position is not set/);
  assert.equal(env.dim.fills.length, 0);
  assert.equal(env.builder.isBuilding(), false);
});

test("it refuses when the map would go below or above the world, and changes nothing", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.state.setAnchor({ x: 0, y: -70, z: 0 });
  let r = env.builder.startBuild(admin, all(env), "all");
  assert.equal(r.ok, false);
  assert.match(r.message, /only goes from -64 to 319/);
  assert.ok(r.problems.length >= 1);
  env.state.setAnchor({ x: 0, y: 305, z: 0 }); // the levels reach up to 20 above the anchor: 325
  r = env.builder.startBuild(admin, all(env), "all");
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /World 1 - Level 1/.test(p)));
  env.state.setAnchor({ x: 0, y: 299, z: 0 }); // 299 + 20 = 319: exactly at the top is fine
  assert.ok(env.builder.checkPlan(all(env), env.state.getAnchor()).length === 0);
  env.state.setAnchor({ x: 0, y: -64, z: 0 }); // exactly at the bottom
  assert.ok(env.builder.checkPlan(all(env), env.state.getAnchor()).length === 0);
  assert.equal(env.dim.fills.length, 0);
  assert.equal(env.dim.commands.length, 0, "not even a ticking area");
});

test("broken build data is refused with a plain message", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const { BUILD } = await env.load("data.js");
  BUILD.steps[1].boxes.push([99, 0, 0, 0, 0, 1, 1, 1]); // block number 99 does not exist
  let r = env.builder.startBuild(admin, all(env), "all");
  assert.equal(r.ok, false);
  assert.match(r.message, /block number 99/);
  BUILD.steps[1].boxes.pop();
  BUILD.steps[1].boxes.push([1, 5, 0, 0, 0, 1, 1, 1]); // state number 5 does not exist
  r = env.builder.startBuild(admin, all(env), "all");
  assert.match(r.message, /state number 5/);
  BUILD.steps[1].boxes.pop();
  BUILD.steps[1].boxes.push([1, 0, 0, 0, 0]); // too short
  assert.match(env.builder.startBuild(admin, all(env), "all").message, /broken/);
  assert.equal(env.dim.fills.length, 0);
});

test("nothing to build for an empty selection", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const r = env.builder.startBuild(admin, [], "nothing");
  assert.equal(r.ok, false);
  assert.match(r.message, /nothing to build/i);
});

// ---------- building ----------

test("a build clears each area first, then places the boxes, at the right place and with the right blocks", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const { result, summary } = runBuild(env, admin, all(env), "the whole map");
  assert.ok(result.ok);
  assert.ok(summary && summary.ok, JSON.stringify(summary));
  assert.equal(summary.steps, 4);
  assert.deepEqual(summary.failures, []);

  // for the hub: air pieces first (covering the area exactly), then the three boxes
  const hubArea = [60, 50, 160, 140, 62, 240]; // [-40,0,-40, 40,12,40] + (100,50,200)
  const fills = env.dim.fills;
  const airPieces = [];
  let i = 0;
  while (fills[i].perm.type === "minecraft:air") airPieces.push(fills[i++].box);
  const vol = (b) => (b[3] - b[0] + 1) * (b[4] - b[1] + 1) * (b[5] - b[2] + 1);
  assert.ok(airPieces.length >= 3, "85,293 blocks need at least 3 fills");
  assert.equal(airPieces.reduce((n, b) => n + vol(b), 0), vol(hubArea), "the clear covers the area exactly");
  for (const b of airPieces) assert.ok(b[0] >= 60 && b[3] <= 140 && b[1] >= 50 && b[4] <= 62 && b[2] >= 160 && b[5] <= 240);
  assert.ok(fills.every((f) => vol(f.box) <= 32768), "no fill is bigger than 32,768 blocks");
  assert.ok(fills.every((f) => f.box[1] >= -64 && f.box[4] <= 319));

  // what the world looks like now
  assert.equal(typeAtRel(env, [-40, 0, -40]), "minecraft:stone", "floor corner");
  assert.equal(typeAtRel(env, [40, 3, 40]), "minecraft:stone", "floor, the far corner");
  assert.equal(typeAtRel(env, [10, 6, 10]), "minecraft:air", "cleared above the floor");
  assert.equal(typeAtRel(env, [0, 2, 0]), "minecraft:gold_block", "the pillar overwrites the floor");
  assert.equal(typeAtRel(env, [0, 1, 5]), "minecraft:oak_stairs");
  assert.equal(typeAtRel(env, [30, 5, 14]), "minecraft:lava", "level 1's lava pit");
  assert.equal(typeAtRel(env, [30, 9, 0]), "minecraft:stone", "level 1's start platform");
  assert.equal(typeAtRel(env, [30, 9, 6]), "minecraft:air", "the gap");
  assert.equal(typeAtRel(env, [90, 9, 10]), "minecraft:stone", "level 3's checkpoint-less platform");
  const stairs = fills.find((f) => f.perm.type === "minecraft:oak_stairs");
  assert.deepEqual(stairs.perm.states, { weirdo_direction: 2, upside_down_bit: false }, "block states are passed on");
  assert.deepEqual(stairs.box, [100, 51, 205, 100, 51, 205]);
});

test("a box bigger than one fill is split, and the pieces fill exactly the box", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const { BUILD } = await env.load("data.js");
  BUILD.steps[0].boxes.push([4, 0, -40, 6, -40, 40, 12, 40]); // gold, heights 6 to 12: 81 x 7 x 81 = 45,927 blocks
  const { summary } = runBuild(env, admin, env.builder.selectSteps({ kind: "hub" }), "hub");
  assert.ok(summary.ok);
  const vol = (b) => (b[3] - b[0] + 1) * (b[4] - b[1] + 1) * (b[5] - b[2] + 1);
  const inside = (b) => b[0] >= ANCHOR.x - 40 && b[3] <= ANCHOR.x + 40 && b[1] >= ANCHOR.y + 6 && b[4] <= ANCHOR.y + 12 && b[2] >= ANCHOR.z - 40 && b[5] <= ANCHOR.z + 40;
  const gold = env.dim.fills.filter((f) => f.perm.type === "minecraft:gold_block" && inside(f.box) && vol(f.box) > 40);
  assert.ok(gold.length >= 2, "split into at least two fills");
  assert.ok(gold.every((f) => vol(f.box) <= 32768 && f.box[3] - f.box[0] < 16 && f.box[5] - f.box[2] < 16), "and no piece is wider than 16 blocks");
  assert.equal(gold.reduce((n, f) => n + vol(f.box), 0), 81 * 7 * 81, "no block missed or done twice");
  assert.equal(typeAtRel(env, [-40, 12, -40]), "minecraft:gold_block");
  assert.equal(typeAtRel(env, [40, 6, 40]), "minecraft:gold_block");
  assert.equal(typeAtRel(env, [40, 5, 40]), "minecraft:air", "just under the box");
});

test("the admin sees progress on the action bar and a clear 'done' message", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  runBuild(env, admin, all(env), "the whole map");
  const bars = admin.actionBars.map(plain);
  assert.ok(bars.some((b) => /Building 1\/4: Hub \d+%/.test(b)), bars.slice(-5).join(" / "));
  assert.ok(bars.some((b) => /Building 3\/4: World 1 - Level 2: Second Hop/.test(b)));
  const done = plain(admin.lastMessage);
  assert.match(done, /Build done: the whole map/);
  assert.match(done, /4\/4 parts/);
});

test("it never freezes the game: a few fills per pass, spread over many passes", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.builder.startBuild(admin, all(env), "all");
  let passes = 0, most = 0, last = 0;
  while (env.builder.isBuilding() && passes < 4000) {
    env.tick(env.CONFIG.build.runEvery);
    most = Math.max(most, env.dim.fills.length - last);
    last = env.dim.fills.length;
    passes++;
  }
  assert.ok(most <= env.CONFIG.build.fillsPerRun, `at most ${env.CONFIG.build.fillsPerRun} fills in one pass, saw ${most}`);
  assert.ok(env.dim.fills.length > env.CONFIG.build.fillsPerRun * 2, "it needed several passes");
  assert.ok(passes >= 3);
});

test("running the same build twice gives the same blocks (safe to repeat)", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  runBuild(env, admin, all(env));
  const sample = [[0, 2, 0], [0, 1, 5], [30, 5, 14], [10, 6, 10], [60, 9, 10], [-40, 0, -40], [90, 9, 0], [32, 15, 33]];
  const first = sample.map((s) => typeAtRel(env, s));
  const fillsFirst = env.dim.fills.length;
  // somebody changed a block in between
  env.dim.blocks.set(`${at([30, 9, 0]).x},${at([30, 9, 0]).y},${at([30, 9, 0]).z}`, "minecraft:dirt");
  const { summary } = runBuild(env, admin, all(env));
  assert.ok(summary.ok);
  env.dim.blocks.clear();
  assert.deepEqual(sample.map((s) => typeAtRel(env, s)), first);
  assert.equal(env.dim.fills.length, fillsFirst * 2, "the same fills again");
});

test("building only the hub, one world or one level touches only its own areas", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  runBuild(env, admin, env.builder.selectSteps({ kind: "level", levelId: 2 }), "level 2");
  assert.ok(env.dim.fills.every((f) => f.box[0] >= 155 && f.box[3] <= 165), "only level 2's x range");
  assert.equal(typeAtRel(env, [30, 9, 0]), "minecraft:air", "level 1 was not built");
  assert.equal(typeAtRel(env, [60, 9, 0]), "minecraft:stone");
});

// ---------- loading the area ----------

test("it asks for a ticking area around each step, and removes it afterwards", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  runBuild(env, admin, all(env));
  const adds = env.dim.commands.filter((c) => c.startsWith("tickingarea add"));
  assert.equal(adds.length, 4, "one per step");
  assert.equal(adds[0], "tickingarea add 60 50 160 140 62 240 pp_build true");
  assert.ok(env.dim.commands.filter((c) => c === "tickingarea remove pp_build").length >= 4);
  assert.equal(env.dim.commands.at(-1), "tickingarea remove pp_build");
  assert.deepEqual(env.dim.tickingAreas, [], "none left behind");
});

test("if the ticking area is refused, it still builds", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.commandResult = (c) => (c.startsWith("tickingarea add") ? { successCount: 0 } : { successCount: 1 });
  const { summary } = runBuild(env, admin, all(env));
  assert.ok(summary.ok);
  assert.ok(env.dim.fills.length > 10);
});

test("if the ticking command throws, it still builds", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.commandResult = (c) => {
    if (c.startsWith("tickingarea add")) throw new Error("Command failed");
    return { successCount: 1 };
  };
  const { summary } = runBuild(env, admin, all(env));
  assert.ok(summary.ok);
});

test("an area that is not loaded yet: it waits, moves the admin there, and builds when it loads", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.commandResult = (c) => (c.startsWith("tickingarea add") ? { successCount: 0 } : { successCount: 1 });
  env.dim.loaded = () => false;
  admin.location = { x: 5000, y: 70, z: 5000 };
  const teleportsBefore = admin.teleports.length;
  env.builder.startBuild(admin, env.builder.selectSteps({ kind: "hub" }), "hub");
  env.tick(100); // not loaded: nothing placed, still waiting
  assert.equal(env.dim.fills.length, 0);
  assert.ok(env.builder.isBuilding());
  const move = admin.teleports[teleportsBefore];
  assert.ok(move, "the admin was moved");
  const hubArea = env.builder.selectSteps({ kind: "hub" })[0].area;
  assert.ok(move.loc.x >= ANCHOR.x + hubArea[0] && move.loc.x <= ANCHOR.x + hubArea[3] + 1, "to the piece of the hub area it is waiting for");
  assert.ok(move.loc.z >= ANCHOR.z + hubArea[2] && move.loc.z <= ANCHOR.z + hubArea[5] + 1);
  assert.match(plain(admin.actionBars.at(-1)), /waiting for the area to load/);
  env.dim.loaded = () => true; // the chunks arrive
  for (let i = 0; i < 200 && env.builder.isBuilding(); i++) env.tick(2);
  assert.equal(env.builder.isBuilding(), false);
  assert.match(plain(admin.lastMessage), /Build done/);
  assert.equal(typeAtRel(env, [0, 2, 0]), "minecraft:gold_block");
});

test("an area that never loads is given up after a minute and listed, the rest still gets built", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.loaded = (x) => x > 150; // the hub and level 1 never load; levels 2 and 3 do
  const { summary } = runBuild(env, admin, all(env), "the whole map", 20000);
  assert.equal(summary.ok, false);
  assert.equal(summary.failures.length, 2);
  assert.match(summary.failures[0], /Hub: that area would not load/);
  assert.match(summary.failures[1], /World 1 - Level 1: First Steps: that area would not load/);
  assert.equal(typeAtRel(env, [60, 9, 0]), "minecraft:stone", "level 2 was built");
  assert.equal(typeAtRel(env, [90, 9, 0]), "minecraft:stone", "level 3 was built");
  const text = plain(admin.lastMessage);
  assert.match(text, /some things were not placed/);
  assert.match(text, /Hub: that area would not load/);
  assert.match(text, /2\/4 parts|4\/4 parts/);
});

test("the real map: a wide area that only loads near the player is built, because the admin follows the pieces", async () => {
  const env = await boot({ data: "real" });
  const admin = env.join("Boss", { op: true });
  // what the owner's world did: the "keep loaded" command had no effect and only chunks near the player existed (about 3 chunks)
  env.dim.commandResult = (c) => (c.startsWith("tickingarea") ? { successCount: 0 } : { successCount: 1 });
  env.dim.loaded = (x, z) => Math.abs(x - admin.location.x) <= 48 && Math.abs(z - admin.location.z) <= 48;
  admin.location = { x: ANCHOR.x, y: ANCHOR.y, z: ANCHOR.z };
  const steps = [...env.builder.selectSteps({ kind: "hub" }), ...env.builder.selectSteps({ kind: "level", levelId: 1 }), ...env.builder.selectSteps({ kind: "level", levelId: 10 })];
  const { summary } = runBuild(env, admin, steps, "hub and two far levels", 40000);
  assert.ok(summary.ok, JSON.stringify(summary.failures));
  assert.equal(summary.failures.length, 0);
  assert.ok(admin.teleports.length > 6, "the admin was moved along with the pieces");
  assert.deepEqual(admin.teleports.at(-1).loc, env.util.standPos(ANCHOR, env.levels.hub.spawn.pos), "and ends on the hub");
});

test("when an area really never loads, the message says what the game answered and what the keep-loaded command did", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.commandResult = (c) => {
    if (c.startsWith("tickingarea add")) throw new Error("Too many ticking areas");
    return { successCount: 1 };
  };
  env.dim.loaded = () => false;
  const { summary } = runBuild(env, admin, env.builder.selectSteps({ kind: "hub" }), "hub", 20000);
  assert.equal(summary.ok, false);
  assert.match(summary.failures[0], /Hub: that area would not load \(.*unloaded chunk.*; keep-loaded command: .*Too many ticking areas/);
  assert.equal(admin.teleports.at(-1).loc.y > -64, true);
});

test("the admin goes back to the hub after a build even when a far level failed", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.loaded = (x) => x <= 141; // the hub loads, the levels further out never do
  const { summary } = runBuild(env, admin, all(env), "the whole map", 30000);
  assert.equal(summary.ok, false);
  assert.ok(summary.failures.length > 0 && summary.failures.every((f) => !/^Hub/.test(f)), summary.failures.join(" | "));
  assert.deepEqual(admin.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });
});

test("one piece that never loads is skipped and listed; the rest of the step is still built", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  // a 10 x 10 spot inside level 1 that never loads
  const bad = (x, z) => x >= ANCHOR.x + 22 && x <= ANCHOR.x + 28 && z >= ANCHOR.z + 3 && z <= ANCHOR.z + 9;
  env.dim.loaded = (x, z) => !bad(x, z);
  const { summary } = runBuild(env, admin, env.builder.selectSteps({ kind: "level", levelId: 1 }), "level 1", 30000);
  assert.equal(summary.ok, false);
  assert.equal(summary.failures.length, 1);
  assert.match(summary.failures[0], /First Steps: that area would not load \(.*piece .*, admin at .*\), so [1-2] part\(s\) were not placed/);
  assert.equal(typeAtRel(env, [30, 5, 14]), "minecraft:lava", "other parts of the level were built");
});

test("waiting for a piece does not teleport the admin again and again", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  let ready = false;
  env.dim.loaded = () => ready;
  env.dim.commandResult = (c) => (c.startsWith("tickingarea") ? { successCount: 0 } : { successCount: 1 });
  env.builder.startBuild(admin, env.builder.selectSteps({ kind: "hub" }), "hub", () => {});
  const before = admin.teleports.length;
  env.tick(400); // 20 seconds of waiting
  const moves = admin.teleports.length - before;
  assert.ok(moves >= 1 && moves <= 6, `moved ${moves} times in 20 seconds`);
  ready = true;
  for (let i = 0; i < 400 && env.builder.isBuilding(); i++) env.tick(2);
  assert.equal(env.builder.isBuilding(), false);
});

test("a fill that says 'not loaded' in the middle of a step is retried later, without placing anything twice by mistake", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.commandResult = (c) => (c.startsWith("tickingarea add") ? { successCount: 0 } : { successCount: 1 });
  let calls = 0;
  const loadedBefore = env.dim.loaded;
  env.dim.loaded = (x, z) => (calls++ < 12 ? false : loadedBefore(x, z));
  const { summary } = runBuild(env, admin, env.builder.selectSteps({ kind: "level", levelId: 1 }), "level 1");
  assert.ok(summary.ok, JSON.stringify(summary.failures));
  assert.equal(typeAtRel(env, [30, 5, 14]), "minecraft:lava");
});

// ---------- compatibility and problems ----------

test("an older game that only knows fillBlocks(begin, end, block) still works", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.dim.legacyFill = true;
  const { summary } = runBuild(env, admin, all(env));
  assert.ok(summary.ok, JSON.stringify(summary.failures));
  assert.equal(typeAtRel(env, [0, 2, 0]), "minecraft:gold_block");
});

test("a block the game does not know is listed and the rest is still built", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.mc.unknownBlocks.add("minecraft:lava");
  const { summary } = runBuild(env, admin, all(env));
  assert.equal(summary.ok, false);
  assert.deepEqual(summary.failures, ["minecraft:lava: the game does not know this block"]);
  assert.equal(typeAtRel(env, [30, 9, 0]), "minecraft:stone");
  assert.equal(typeAtRel(env, [30, 5, 14]), "minecraft:air", "the lava boxes were skipped");
  assert.match(plain(admin.lastMessage), /minecraft:lava: the game does not know this block/);
});

test("block settings the game refuses: the block is placed without them and a warning is shown", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const { BUILD } = await env.load("data.js");
  BUILD.states[1] = { __bad__: true };
  const { summary } = runBuild(env, admin, all(env));
  assert.ok(summary.ok);
  assert.equal(summary.warnings.length, 1);
  assert.match(summary.warnings[0], /minecraft:oak_stairs.*without them/);
  assert.equal(typeAtRel(env, [0, 1, 5]), "minecraft:oak_stairs");
});

test("a real error from a fill is listed once, not once per box", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  const real = env.dim.fillBlocks.bind(env.dim);
  env.dim.fillBlocks = (a, b, c) => {
    if (b && b.type === "minecraft:oak_stairs") throw new Error("Something odd");
    return real(a, b, c);
  };
  const { summary } = runBuild(env, admin, all(env));
  assert.equal(summary.ok, false);
  assert.deepEqual(summary.failures, ["Hub: Error: Something odd"]);
});

test("only one build at a time", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  assert.ok(env.builder.startBuild(admin, all(env), "all").ok);
  const second = env.builder.startBuild(admin, all(env), "again");
  assert.equal(second.ok, false);
  assert.match(second.message, /already running/);
  for (let i = 0; i < 4000 && env.builder.isBuilding(); i++) env.tick(2);
  assert.ok(env.builder.startBuild(admin, all(env), "after").ok, "fine once the first is done");
});

test("the admin does not fall into the void while the ground is cleared", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  admin.location = env.abs([0, 1, 0]);
  env.builder.startBuild(admin, all(env), "all");
  assert.ok(admin.getEffect("slow_falling"), "slow falling while building");
  const n = admin.teleports.length;
  admin.location = env.abs([0, -20, 0]); // fell
  env.tick(2);
  assert.ok(admin.teleports.length > n);
  assert.ok(admin.location.y >= env.abs([0, 1, 0]).y - 1);
  for (let i = 0; i < 4000 && env.builder.isBuilding(); i++) env.tick(2);
  assert.equal(admin.getEffect("slow_falling"), undefined, "slow falling removed at the end");
  assert.deepEqual(admin.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 }, "and the admin is taken to the hub");
});

test("the builder works if the admin leaves in the middle", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.builder.startBuild(admin, all(env), "all");
  env.tick(6);
  env.leave(admin);
  for (let i = 0; i < 4000 && env.builder.isBuilding(); i++) env.tick(2);
  assert.equal(env.builder.isBuilding(), false);
  assert.equal(typeAtRel(env, [90, 9, 10]), "minecraft:stone");
});

test("after a build the boards are marked to be looked at again", async () => {
  const env = await boot();
  const admin = env.join("Boss", { op: true });
  env.tick(env.CONFIG.boardEvery * 4);
  const before = env.dim.live("parkourplus:board").length;
  assert.ok(before > 0);
  runBuild(env, admin, all(env));
  env.tick(env.CONFIG.boardEvery * 4);
  assert.ok(env.dim.live("parkourplus:board").length >= before);
});
