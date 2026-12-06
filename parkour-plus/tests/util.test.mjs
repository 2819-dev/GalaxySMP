import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

test("formatTime shows minutes:seconds.tenths", async () => {
  const { util } = await boot();
  assert.equal(util.formatTime(0), "0:00.0");
  assert.equal(util.formatTime(41234), "0:41.2");
  assert.equal(util.formatTime(60000), "1:00.0");
  assert.equal(util.formatTime(125999), "2:05.9");
  assert.equal(util.formatTime(3_725_000), "62:05.0");
  assert.equal(util.formatTime(-5), "0:00.0");
  assert.equal(util.formatTime(NaN), "0:00.0");
});

test("boxContains uses inclusive block coordinates and the block the feet are in", async () => {
  const { util } = await boot();
  const box = [10, 5, 10, 12, 7, 12];
  assert.ok(util.boxContains(box, 10, 5, 10));
  assert.ok(util.boxContains(box, 12.99, 7.5, 12.99));
  assert.ok(!util.boxContains(box, 13, 5, 10), "x=13 is the next block");
  assert.ok(!util.boxContains(box, 9.99, 5, 10));
  assert.ok(!util.boxContains(box, 11, 4.5, 11));
  assert.ok(util.boxContains(box, 11, 4.9995, 11), "feet a hair under a whole number still count as that block (standing on a block)");
});

test("splitBox cuts big boxes into pieces of at most the limit, covering every block once", async () => {
  const { util } = await boot();
  const box = [-40, 0, -40, 40, 5, 40];
  const pieces = util.splitBox(box, 32768);
  assert.ok(pieces.length >= 2);
  assert.ok(pieces.every((p) => util.boxVolume(p) <= 32768));
  assert.equal(pieces.reduce((n, p) => n + util.boxVolume(p), 0), util.boxVolume(box), "same number of blocks");
  const seen = new Set();
  for (const p of pieces) for (let x = p[0]; x <= p[3]; x += 3) for (let y = p[1]; y <= p[4]; y++) for (let z = p[2]; z <= p[5]; z += 3) {
    const k = `${x},${y},${z}`;
    assert.ok(!seen.has(k), "no overlap " + k);
    seen.add(k);
  }
  assert.deepEqual(util.splitBox([0, 0, 0, 5, 5, 5], 32768), [[0, 0, 0, 5, 5, 5]], "small boxes stay whole");
  assert.deepEqual(util.splitBox(box, 32768), pieces, "always the same order");
  assert.ok(util.splitBox([0, 0, 0, 0, 0, 100000], 32768).every((p) => util.boxVolume(p) <= 32768), "a very long thin box too");
});

test("splitBox with a side limit: no piece is wider than the limit in x or z, and still every block once", async () => {
  const { util } = await boot();
  const box = [-3, -26, -67, 67, 15, 3]; // the hub area of the real map
  const pieces = util.splitBox(box, 32768, 16);
  assert.ok(pieces.every((p) => p[3] - p[0] < 16 && p[5] - p[2] < 16 && util.boxVolume(p) <= 32768));
  assert.equal(pieces.reduce((n, p) => n + util.boxVolume(p), 0), util.boxVolume(box));
  const seen = new Set();
  for (const p of pieces) for (let x = p[0]; x <= p[3]; x += 2) for (let y = p[1]; y <= p[4]; y += 5) for (let z = p[2]; z <= p[5]; z += 2) {
    const k = `${x},${y},${z}`;
    assert.ok(!seen.has(k), "no overlap " + k);
    seen.add(k);
  }
  assert.deepEqual(util.splitBox([0, 0, 0, 120, 0, 2], 32768, 16).length, 8, "a long thin bridge is cut along its length");
  assert.deepEqual(util.splitBox([0, 0, 0, 5, 5, 5], 32768, 16), [[0, 0, 0, 5, 5, 5]], "small boxes stay whole");
});

test("standPos centres whole numbers on the block and leaves decimals alone", async () => {
  const { util } = await boot();
  assert.deepEqual(util.standPos({ x: 100, y: 50, z: 200 }, [3, 4, 5]), { x: 103.5, y: 54, z: 205.5 });
  assert.deepEqual(util.standPos({ x: 100, y: 50, z: 200 }, [3.25, 4, 5.75]), { x: 103.25, y: 54, z: 205.75 });
});

test("isUnloadedError recognises the game's unloaded-chunk errors only", async () => {
  const { util } = await boot();
  const e1 = new Error("The location is in an unloaded chunk");
  const e2 = Object.assign(new Error("x"), { name: "UnloadedChunksError" });
  assert.ok(util.isUnloadedError(e1) && util.isUnloadedError(e2));
  assert.ok(!util.isUnloadedError(new Error("LocationOutOfWorldBoundariesError")));
});

test("isAdmin: operators and the config list", async () => {
  const env = await boot();
  const op = env.mc.addPlayer("Boss", { op: true });
  const guest = env.mc.addPlayer("Guest");
  assert.ok(env.util.isAdmin(op));
  assert.ok(!env.util.isAdmin(guest));
  env.CONFIG.admins.push("guest");
  assert.ok(env.util.isAdmin(guest), "a name in CONFIG.admins counts, whatever the capitals");
  env.CONFIG.admins.length = 0;
});
