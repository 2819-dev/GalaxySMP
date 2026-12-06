import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { boot } from "./helpers.mjs";
import { checkLevels, checkBuild, heightRange } from "./contract.mjs";

const realLevels = new URL("../data/levels.js", import.meta.url);
const realBuild = new URL("../data/build.js", import.meta.url);
const haveReal = existsSync(realLevels) && existsSync(realBuild);

test("the test fixtures follow the contract", async () => {
  const L = (await import("./fixtures/levels.js")).default;
  const B = (await import("./fixtures/build.js")).default;
  assert.deepEqual(checkLevels(L), []);
  assert.deepEqual(checkBuild(B, L), []);
});

test("the contract checker really finds problems", async () => {
  const L = structuredClone((await import("./fixtures/levels.js")).default);
  L.levels[0].killY = 50;
  L.levels[0].start.box = [0, 0, 0, 1, 1, 1];
  L.levels[1].par = 0;
  delete L.levels[2].finish;
  L.hub.boards.push({ levelId: 99, pos: [0, 0, 0] });
  const found = checkLevels(L).join("\n");
  assert.match(found, /killY 50 is not below/);
  assert.match(found, /start.pos is not inside start.box/);
  assert.match(found, /par must be/);
  assert.match(found, /finish needs pos and box/);
  assert.match(found, /level 99 does not exist/);
  const B = structuredClone((await import("./fixtures/build.js")).default);
  B.steps[1].boxes.push([77, 0, 0, 0, 0, 1, 1, 1], [1, 0, 5, 5, 5, 4, 4, 4]);
  const foundB = checkBuild(B, (await import("./fixtures/levels.js")).default).join("\n");
  assert.match(foundB, /palette or state number that does not exist/);
  assert.match(foundB, /x1<=x2/);
});

test("the fixtures fit in the world at the test map position", async () => {
  const B = (await import("./fixtures/build.js")).default;
  const r = heightRange(B);
  assert.ok(50 >= r.anchorMin && 50 <= r.anchorMax, JSON.stringify(r));
});

// ---- the real generated files, when they exist ----
test("the real data/levels.js and data/build.js follow the contract", { skip: !haveReal && "data/levels.js and data/build.js are not there yet" }, async () => {
  const L = (await import(realLevels.href)).default;
  const B = (await import(realBuild.href)).default;
  assert.deepEqual(checkLevels(L), [], "levels.js does not match the contract");
  assert.deepEqual(checkBuild(B, L), [], "build.js does not match the contract");
  const r = heightRange(B);
  assert.ok(r.anchorMin <= r.anchorMax, `the map is ${r.hi - r.lo + 1} blocks tall: it does not fit between -64 and 319 (needs ${r.lo}..${r.hi})`);
});

test("the engine works on the real data: menus, starts, boards, build plan", { skip: !haveReal && "data/levels.js and data/build.js are not there yet" }, async () => {
  const B = (await import(realBuild.href)).default;
  const r = heightRange(B);
  const anchor = { x: 0, y: Math.max(r.anchorMin, Math.min(r.anchorMax, -60)), z: 0 };
  assert.ok(r.anchorMin <= r.anchorMax);
  const env = await boot({ data: "real", anchor });
  const op = env.join("Boss", { op: true });
  // every level can be started and the player lands inside its start box and bounds
  for (const level of env.levels.allLevels) {
    assert.ok(env.runs.startLevel(op, level.id), `level ${level.id} starts`);
    const p = op.teleports.at(-1).loc;
    const rel = [p.x - anchor.x, p.y - anchor.y, p.z - anchor.z];
    assert.ok(env.util.boxContains(level.start.box, ...rel), `level ${level.id}: the start position is inside the start box`);
    assert.ok(env.util.boxContains(level.bounds, ...rel), `level ${level.id}: the start position is inside the level bounds`);
  }
  // the menu works
  env.ui.answer({ canceled: true });
  await env.menus.openLevelMenu(op);
  assert.equal(env.ui.last.buttons.length, env.levels.worlds.length);
  // boards: one welcome, one hub board per listed level, one per level
  const specs = env.boards.boardSpecs();
  assert.equal(specs.length, 1 + env.levels.hub.boards.length + env.levels.allLevels.filter((l) => l.board).length);
  for (const s of specs) assert.ok(s.text().length <= 255);
  // the build plan passes the safety checks
  const steps = env.builder.selectSteps({ kind: "all" });
  assert.equal(steps.length, B.steps.length);
  assert.deepEqual(env.builder.checkPlan(steps, anchor), []);
  assert.ok(env.builder.selectSteps({ kind: "hub" }).length === 1);
  for (const level of env.levels.allLevels) assert.equal(env.builder.selectSteps({ kind: "level", levelId: level.id }).length, 1, `level ${level.id} has its own build step`);
});
