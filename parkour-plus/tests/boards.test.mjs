import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const ENTITY = "parkourplus:board";
const plain = (t) => String(t).replace(/§./g, "");

test("there is a board for the welcome text, every level in the hub, and every level at its start", async () => {
  const env = await boot();
  const specs = env.boards.boardSpecs();
  assert.deepEqual(specs.map((s) => s.key), ["welcome", "hub:1", "hub:2", "hub:3", "level:1", "level:2", "level:3"]);
  assert.deepEqual(specs[0].pos, { x: 104.5, y: 54, z: 191.5 }, "anchor + the position in the data");
});

test("no map position: no boards", async () => {
  const env = await boot({ anchor: null });
  assert.deepEqual(env.boards.boardSpecs(), []);
  env.join("Ann");
  env.tick(200);
  assert.equal(env.dim.live().length, 0);
});

test("boards appear near players, with the right text, at the right height", async () => {
  const env = await boot();
  env.join("Ann"); // at the hub
  env.tick(env.CONFIG.boardEvery * 4);
  const boards = env.dim.live(ENTITY);
  const hubOnes = boards.filter((b) => b.location.z === 191.5 + env.CONFIG.boards.yOffset * 0 && true);
  assert.ok(boards.length >= 5, `welcome, three hub boards and the nearby level start: ${boards.length}`);
  for (const b of boards) assert.ok(b.nameTag.length > 0 && b.nameTag.length <= env.CONFIG.boards.maxNameTag);
  const welcome = boards.find((b) => b.nameTag.includes("PARKOUR PLUS"));
  assert.ok(welcome);
  assert.equal(welcome.location.y, 54 + env.CONFIG.boards.yOffset);
  const first = boards.find((b) => plain(b.nameTag).includes("First Steps"));
  assert.match(plain(first.nameTag), /No times yet/);
  assert.match(plain(first.nameTag), /Par 0:20\.0/);
});

test("far away boards are left alone until a player comes near", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.tick(400);
  assert.ok(!env.dim.live(ENTITY).some((b) => plain(b.nameTag).includes("Cloud Run") && b.location.x > 150), "level 3's own board (90 blocks away) is not placed");
  p.location = env.abs([90.5, 10, 0]);
  env.tick(env.CONFIG.boardEvery * 3);
  assert.ok(env.dim.live(ENTITY).some((b) => b.location.x === 190.5), "now it is");
});

test("a new record changes the text on the boards", async () => {
  const env = await boot();
  const p = env.join("Ann");
  p.location = env.abs([30, 10, 0]);
  env.tick(env.CONFIG.boardEvery * 4);
  env.play(p, 1, 15);
  env.tick(env.CONFIG.boardEvery * 2); // near the start board: it is updated first
  assert.match(plain(env.dim.live(ENTITY).find((b) => b.location.x === 130.5).nameTag), /Ann/);
  p.location = env.abs([0, 1, 0]); // back in the hub: its board is updated now
  env.tick(env.CONFIG.boardEvery * 3);
  const boards = env.dim.live(ENTITY).filter((b) => plain(b.nameTag).includes("First Steps"));
  assert.equal(boards.length, 2, "the hub board and the one at the start");
  for (const b of boards) assert.match(plain(b.nameTag), /1 Ann 0:15\.0|1\. Ann 0:15\.0/, plain(b.nameTag));
});

test("doubles are removed", async () => {
  const env = await boot();
  env.join("Ann");
  env.tick(env.CONFIG.boardEvery * 4);
  const welcome = env.boards.boardSpecs()[0];
  const at = { x: welcome.pos.x, y: welcome.pos.y + env.CONFIG.boards.yOffset, z: welcome.pos.z };
  env.dim.spawnEntity(ENTITY, at).nameTag = "old text";
  env.dim.spawnEntity(ENTITY, { ...at, x: at.x + 0.2 }).nameTag = "older";
  assert.equal(env.dim.getEntities({ type: ENTITY, location: at, maxDistance: 0.75 }).length, 3);
  env.tick(env.CONFIG.boards.verifyEveryTicks + 100);
  const near = env.dim.getEntities({ type: ENTITY, location: at, maxDistance: 0.75 });
  assert.equal(near.length, 1);
  assert.ok(near[0].nameTag.includes("PARKOUR PLUS"), "and its text is the right one");
});

test("a missing board is put back, a board with old text is fixed", async () => {
  const env = await boot();
  env.join("Ann");
  env.tick(env.CONFIG.boardEvery * 4);
  const [first] = env.dim.live(ENTITY);
  first.nameTag = "something wrong";
  const second = env.dim.live(ENTITY)[1];
  second.remove();
  const count = env.dim.live(ENTITY).length;
  env.tick(env.CONFIG.boards.verifyEveryTicks + 200);
  assert.ok(first.nameTag !== "something wrong");
  assert.equal(env.dim.live(ENTITY).length, count + 1);
});

test("an unloaded area is not touched; the board appears when it loads", async () => {
  const env = await boot();
  env.dim.loaded = () => false;
  env.join("Ann");
  env.tick(env.CONFIG.boardEvery * 5);
  assert.equal(env.dim.live(ENTITY).length, 0);
  env.dim.loaded = () => true;
  env.tick(env.CONFIG.boardEvery * 5);
  assert.ok(env.dim.live(ENTITY).length >= 5);
});

test("rebuild all: stray boards are removed and every board is made right", async () => {
  const env = await boot();
  env.join("Ann");
  env.tick(env.CONFIG.boardEvery * 4);
  const stray = env.dim.spawnEntity(ENTITY, { x: 5, y: 5, z: 5 });
  const r = env.boards.rebuildAll();
  assert.equal(r.total, 7);
  assert.equal(r.done, 7);
  assert.equal(r.pending, 0);
  assert.equal(r.removed, 1);
  assert.ok(stray.removed);
  assert.equal(env.dim.live(ENTITY).length, 7);
  assert.equal(env.boards.rebuildAll().removed, 0);
  assert.equal(env.dim.live(ENTITY).length, 7, "twice gives the same boards");
});

test("rebuild all counts the boards in unloaded areas as pending", async () => {
  const env = await boot();
  env.dim.loaded = (x) => x < 150;
  const r = env.boards.rebuildAll();
  assert.equal(r.pending, 2);
  assert.equal(r.done, 5);
});

test("board text never goes over the name tag limit, whatever the names", async () => {
  const env = await boot();
  const level = env.level(1);
  for (let n = 0; n <= 12; n++) {
    for (let i = 1; i <= n; i++) env.state.recordTime(1, "N".repeat(15) + String.fromCharCode(64 + i), 600000 + i * 1000);
    const text = env.boards.levelBoardText(level);
    assert.ok(text.length <= 255, `${n} entries: ${text.length}`);
    if (n >= 1) assert.ok(plain(text).includes("1"), "has rows");
  }
});

test("a short board keeps the nice colours and shows every entry", async () => {
  const env = await boot();
  env.state.recordTime(1, "Ann", 15000);
  env.state.recordTime(1, "Bo", 16200);
  env.state.recordTime(1, "Cy", 17100);
  const text = env.boards.levelBoardText(env.level(1));
  assert.equal(text, ["§l§6First Steps", "§7World 1  -  Par 0:20.0", "§61.§f Ann §a0:15.0", "§72.§f Bo §a0:16.2", "§c3.§f Cy §a0:17.1"].join("\n"));
});

test("a full board with normal names still lists as many rows as fit (at least 8 of 10)", async () => {
  const env = await boot();
  for (let i = 1; i <= 10; i++) env.state.recordTime(1, `Player${i}Name`, 20000 + i * 1000);
  const text = plain(env.boards.levelBoardText(env.level(1)));
  const rows = text.split("\n").slice(2);
  assert.ok(rows.length >= 8, `rows: ${rows.length}`);
  assert.ok(text.length <= 255);
});

test("the welcome board lists the whole rank ladder and fits", async () => {
  const env = await boot();
  const text = env.boards.welcomeText();
  assert.ok(text.length <= 255, String(text.length));
  for (const r of env.CONFIG.ranks) assert.ok(plain(text).includes(`${r.name} ${r.points}`), r.name);
  assert.match(plain(text), /compass/);
  env.CONFIG.ranks.push({ name: "Cosmic Overlord", points: 99999, color: "§5" }, { name: "Another Long Rank", points: 123456, color: "§5" });
  assert.ok(env.boards.welcomeText().length <= 255, "still fits when the ladder grows (it drops the how-to lines)");
});
