import { test } from "node:test";
import assert from "node:assert/strict";
import { boot, ANCHOR } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "").replace(/\n/g, " | ");
const finishBuild = (env) => {
  for (let i = 0; i < 4000 && env.builder.isBuilding(); i++) env.tick(2);
};

test("only operators can open the Admin Menu", async () => {
  const env = await boot();
  const guest = env.join("Ann");
  await env.admin.openAdminMenu(guest);
  assert.equal(env.ui.shown.length, 0);
  assert.match(plain(guest.lastMessage), /Only operators/);
  const op = env.join("Boss", { op: true });
  env.ui.answer({ canceled: true });
  await env.admin.openAdminMenu(op);
  const labels = env.ui.last.buttons.map(plain);
  for (const wanted of ["Set map position here", "Build the whole map", "Build only the hub", "Build one world", "Build or rebuild one level", "Go to the hub",
    "Show the map position", "Reset a player's progress", "Rebuild leaderboard boards"]) {
    assert.ok(labels.some((l) => l.includes(wanted)), `a button for: ${wanted}`);
  }
});

test("an operator who is demoted while a form is open can not finish the action", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build only the hub" }, { pick: "Yes, build" });
  const open = env.admin.openAdminMenu(op);
  op.op = false; // demoted before the answers arrive
  await open;
  await env.flush();
  assert.equal(env.builder.isBuilding(), false);
  assert.equal(env.dim.fills.length, 0);
  assert.match(plain(op.allText), /Only operators/);
});

test("Set map position here stores the position where the operator stands", async () => {
  const env = await boot({ anchor: null });
  const op = env.join("Boss", { op: true });
  op.location = { x: 10.7, y: 70, z: -3.2 };
  env.ui.answer({ pick: "Set map position" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.state.getAnchor(), { x: 10, y: 70, z: -4 });
  assert.ok(env.world.props.has("pp_anchor"));
  assert.deepEqual(env.world.defaultSpawn, { x: 10.5, y: 71, z: -3.5 }, "the world spawn is the hub spawn");
  assert.match(plain(op.lastMessage), /Map position saved: 10 70 -4/);
});

test("changing an existing map position asks first and does not move built blocks", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  op.location = { x: 500, y: 70, z: 500 };
  env.ui.answer({ pick: "Set map position" }, { pick: "Cancel" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.state.getAnchor(), ANCHOR, "unchanged after Cancel");
  assert.match(plain(env.ui.last.body), /do not move/);
  env.ui.answer({ pick: "Set map position" }, { pick: "Yes, use this spot" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.state.getAnchor(), { x: 500, y: 70, z: 500 });
});

test("the map position can only be set in the Overworld", async () => {
  const env = await boot({ anchor: null });
  const op = env.join("Boss", { op: true });
  op.dimension = env.mc.dims.nether;
  env.ui.answer({ pick: "Set map position" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getAnchor(), null);
  assert.match(plain(op.lastMessage), /Overworld/);
});

test("Show the map position", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Show the map position" });
  await env.admin.openAdminMenu(op);
  assert.match(plain(op.lastMessage), /Map position: 100 50 200/);
});

test("Build the whole map: asks first, then builds everything and says it is done", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.ok(env.builder.isBuilding());
  assert.match(plain(env.ui.last.body), /the 4 areas is cleared and built again/);
  finishBuild(env);
  assert.match(plain(op.allText), /Build done: the whole map/);
  assert.match(plain(op.allText), /Leaderboards: \d+ placed/);
});

test("answering Cancel builds nothing", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Cancel" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.builder.isBuilding(), false);
  assert.equal(env.dim.fills.length, 0);
});

test("Build only the hub, one world and one level", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build only the hub" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  finishBuild(env);
  assert.ok(env.dim.fills.every((f) => f.box[0] >= 60 && f.box[3] <= 140), "only the hub's area");
  env.dim.fills.length = 0;

  env.ui.answer({ pick: "Build one world" }, { pick: "World 2" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.ui.shown.at(-2).buttons.map(plain), ["World 1: Sunny Meadow", "World 2: Frost Valley"], "worlds with nothing built are not offered");
  finishBuild(env);
  assert.ok(env.dim.fills.every((f) => f.box[0] >= 185 && f.box[3] <= 195));
  env.dim.fills.length = 0;

  env.ui.answer({ pick: "Build or rebuild one level" }, { pick: "World 1" }, { pick: "Second Hop" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  finishBuild(env);
  assert.ok(env.dim.fills.length > 0 && env.dim.fills.every((f) => f.box[0] >= 155 && f.box[3] <= 165));
  assert.match(plain(op.allText), /Level 2 of World 1 \(Second Hop\)/);
});

test("building without a map position only explains", async () => {
  const env = await boot({ anchor: null });
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.builder.isBuilding(), false);
  assert.match(plain(op.lastMessage), /map position is not set/);
});

test("a saved map position that is too high is lowered so the map fits, and the build goes on", async () => {
  const env = await boot();
  const { high } = env.builder.mapHeightRange();
  env.state.setAnchor({ x: 0, y: 310, z: 0 });
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getAnchor().y, 319 - high, "the top of the map is at the top of the world");
  assert.equal(env.builder.isBuilding(), true);
  assert.match(plain(op.allText), /would not fit the world at height 310/);
});

test("flat world (the real map): standing on the ground at -60 puts the map on the ground, not under the world", async () => {
  const env = await boot({ data: "real", anchor: null });
  const { low, high } = env.builder.mapHeightRange();
  assert.deepEqual({ low, high }, { low: -26, high: 48 }, "the real map reaches 26 below and 48 above its position");
  const op = env.join("Boss", { op: true });
  op.location = { x: 5, y: -60, z: 5 }; // a Classic Flat world: feet at -60, the world's bottom is -64
  env.ui.answer({ pick: "Set map position" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getAnchor().y, -34, "the lowest part of the map (the hub's underside) is at the ground");
  assert.match(plain(op.allText), /was raised from height -60 to -34/);
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.builder.isBuilding(), true, "the build starts: nothing sticks out of the world");
  assert.doesNotMatch(plain(op.allText), /world only goes/);
});

test("the old failing case: a saved position of -60 is raised when building, and the build starts", async () => {
  const env = await boot({ data: "real", anchor: { x: 0, y: -60, z: 0 } });
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Build the whole map" }, { pick: "Yes, build" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getAnchor().y, -34);
  assert.equal(env.builder.isBuilding(), true);
  assert.deepEqual(env.builder.checkPlan(env.builder.selectSteps({ kind: "all" }), env.state.getAnchor()), []);
});

test("a position that already fits is kept exactly as it is", async () => {
  const env = await boot({ anchor: null });
  const op = env.join("Boss", { op: true });
  op.location = { x: 1, y: 70, z: 1 };
  env.ui.answer({ pick: "Set map position" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getAnchor().y, 70);
  assert.doesNotMatch(plain(op.allText), /raised/);
});

test("Go to the hub", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  op.location = { x: 0, y: 70, z: 0 };
  env.ui.answer({ pick: "Go to the hub" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(op.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });
});

test("Reset a player's progress: online player", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  const p = env.join("Ann");
  env.play(p, 1, 15);
  assert.equal(env.state.getPlayerData(p).points, 15);
  assert.deepEqual(env.state.getLeaderboard(1).map((e) => e.n), ["Ann"]);
  env.state.getPlayerData(p).points = 400;
  env.ranks.refreshNameTag(p);
  assert.equal(p.nameTag, "§2[Jumper] §fAnn");

  env.ui.answer({ pick: "Reset a player" }, { pick: "Ann" }, { pick: "Yes, reset" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.state.getPlayerData(p), env.state.newPlayerData());
  assert.deepEqual(env.state.getLeaderboard(1), [], "off the leaderboard too");
  assert.equal(p.nameTag, "§7[Rookie] §fAnn");
  assert.match(plain(op.lastMessage), /Ann's progress was reset/);
  assert.match(plain(p.lastMessage), /was reset by an operator/);
  assert.equal(JSON.parse(p.props.get("pp_player")).points, 0, "saved");
});

test("Reset a player's progress: somebody who is offline", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.state.recordTime(1, "Zed", 12345);
  env.ui.answer({ pick: "Reset a player" }, { pick: "not online" }, { values: ["Zed"] }, { pick: "Yes, reset" });
  await env.admin.openAdminMenu(op);
  assert.deepEqual(env.state.getLeaderboard(1), []);
  assert.match(plain(op.lastMessage), /Zed will be reset when they next join/);
  assert.equal(env.state.takeReset("zed"), true);
});

test("the reset can be cancelled", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  const p = env.join("Ann");
  env.state.getPlayerData(p).points = 55;
  env.ui.answer({ pick: "Reset a player" }, { pick: "Ann" }, { pick: "Cancel" });
  await env.admin.openAdminMenu(op);
  assert.equal(env.state.getPlayerData(p).points, 55);
});

test("Rebuild leaderboard boards and Flagged runs", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ pick: "Rebuild leaderboard" });
  await env.admin.openAdminMenu(op);
  assert.match(plain(op.lastMessage), /Boards: 7 of 7 are right now/);
  assert.equal(env.dim.live("parkourplus:board").length, 7);

  env.ui.answer({ pick: "Flagged runs" });
  await env.admin.openAdminMenu(op);
  assert.match(plain(op.lastMessage), /No flagged runs/);
  env.state.addFlag({ name: "Cheater", levelId: 1, ms: 2100, par: 20 });
  env.ui.answer({ pick: "Flagged runs" });
  await env.admin.openAdminMenu(op);
  assert.match(plain(op.lastMessage), /Cheater level 1: 0:02\.1 \(par 0:20\.0\)/);
});
