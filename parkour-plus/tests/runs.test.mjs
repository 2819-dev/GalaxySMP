import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "");
const lastBar = (p) => plain(p.actionBars[p.actionBars.length - 1] || "");

// ---------- starting a level ----------

test("picking a level teleports to its start (centred on the block) and begins a run", async () => {
  const env = await boot();
  const p = env.join("Ann");
  assert.ok(env.runs.startLevel(p, 1));
  const t = p.teleports[p.teleports.length - 1];
  assert.deepEqual(t.loc, { x: 130.5, y: 60, z: 200.5 }, "anchor (100,50,200) + start pos (30,10,0), centred");
  assert.equal(t.options.dimension, env.dim);
  assert.deepEqual(t.options.rotation, { x: 0, y: 0 });
  assert.ok(env.runs.getRun(p));
  assert.match(plain(p.titles.at(-1).text), /First Steps/);
  const second = env.join("Bo", { op: true });
  env.runs.startLevel(second, 2);
  assert.deepEqual(second.teleports.at(-1).options.rotation, { x: 0, y: 90 }, "the start yaw is used");
});

test("a locked level is refused with a plain message", async () => {
  const env = await boot();
  const p = env.join("Ann");
  assert.equal(env.runs.startLevel(p, 2), false);
  assert.match(p.lastMessage, /locked.*First Steps/);
  assert.equal(env.runs.getRun(p), null);
  assert.equal(env.runs.startLevel(p, 999), false);
});

test("without a map position nothing starts", async () => {
  const env = await boot({ anchor: null });
  const p = env.join("Ann");
  assert.equal(env.runs.startLevel(p, 1), false);
  assert.match(p.lastMessage, /not set up/);
});

// ---------- the timer ----------

test("the timer starts when the player leaves the start box, not before", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.tick(40); // standing in the start box for two seconds
  assert.match(lastBar(p), /Ready: First Steps/);
  assert.equal(env.runs.getRun(p).startTick, null);

  env.moveTo(p, [35, 10, 5]); // out of the box
  const run = env.runs.getRun(p);
  assert.notEqual(run.startTick, null);
  env.tick(60); // three seconds
  assert.match(lastBar(p), /^0:03\.[0-1] \| First Steps \| Checkpoint 0\/2$/, lastBar(p));

  env.moveTo(p, [30.5, 10, 0.5], 20); // back inside the start box: the clock keeps running
  assert.equal(env.runs.getRun(p).startTick, run.startTick);
  assert.match(lastBar(p), /^0:0[4-5]\./);
});

test("the action bar shows the level name and checkpoint count in short words; levels without checkpoints omit it", async () => {
  const env = await boot();
  const p = env.join("Ann", { op: true });
  env.start(p, 3);
  env.moveTo(p, [95, 10, 5]);
  env.tick(20);
  assert.match(lastBar(p), /^0:01\.\d \| Cloud Run$/);
});

// ---------- checkpoints ----------

test("checkpoints save in order, with a title flash and a sound", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 10.5]);
  assert.equal(env.runs.getRun(p).reached, 1);
  assert.match(plain(p.titles.at(-1).text), /Checkpoint 1\/2/);
  assert.ok(p.sounds.some((s) => s.id === env.CONFIG.sounds.checkpoint));
  const before = p.titles.length;
  env.moveTo(p, [30.5, 10, 10.5], 10); // standing in it again: not a second save
  assert.equal(p.titles.length, before);
  env.moveTo(p, [30.5, 10, 20.5]);
  assert.equal(env.runs.getRun(p).reached, 2);
});

test("a checkpoint out of order is not saved, and the player is told", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 20.5]); // checkpoint 2 first
  assert.equal(env.runs.getRun(p).reached, 0);
  assert.match(p.lastMessage, /skipped checkpoint 1/);
});

// ---------- falling and hazards ----------

test("falling below killY sends the player to the last checkpoint and the clock keeps running", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 10.5]); // checkpoint 1
  const startTick = env.runs.getRun(p).startTick;
  env.moveTo(p, [33, -3, 14]); // fell (killY is 0)
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 210.5 }, "back on checkpoint 1");
  assert.equal(env.runs.getRun(p).respawns, 1);
  assert.equal(env.runs.getRun(p).startTick, startTick, "the timer was not reset");
  assert.ok(p.sounds.some((s) => s.id === env.CONFIG.sounds.respawn));
});

test("falling before any checkpoint goes back to the start", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [35, -9, 5]);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 200.5 });
});

test("after a respawn the position is not checked for a moment (no endless respawn loop)", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  p.location = env.abs([35, -9, 5]);
  env.tick(2);
  const n = p.teleports.length;
  p.location = env.abs([35, -9, 5]); // still down there during the grace time
  env.tick(4);
  assert.equal(p.teleports.length, n);
});

test("standing in lava or on magma sends the player to the checkpoint; other blocks do not", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  const abs = env.abs([35, 10, 5]);
  env.dim.blocks.set(`${abs.x},${abs.y},${abs.z}`, "minecraft:stone");
  const n = p.teleports.length;
  env.tick(4);
  assert.equal(p.teleports.length, n, "stone is no hazard");

  env.dim.blocks.set(`${abs.x},${abs.y},${abs.z}`, "minecraft:lava");
  env.tick(2);
  assert.equal(p.teleports.length, n + 1, "lava at the feet");

  env.tick(env.CONFIG.respawnGraceTicks + 2);
  p.location = abs;
  env.dim.blocks.clear();
  env.dim.blocks.set(`${abs.x},${abs.y - 1},${abs.z}`, "minecraft:magma");
  env.tick(2);
  assert.equal(p.teleports.length, n + 2, "magma under the feet");
});

test("flowing lava counts when lava is listed", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  const abs = env.abs([35, 10, 5]);
  env.dim.blocks.set(`${abs.x},${abs.y},${abs.z}`, "minecraft:flowing_lava");
  const n = p.teleports.length;
  env.tick(2);
  assert.equal(p.teleports.length, n + 1);
});

// ---------- finishing ----------

test("a finish only counts when every checkpoint was reached", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.tick(500); // 25 seconds: over par
  env.moveTo(p, [30.5, 10, 10.5]); // checkpoint 1 only
  env.moveTo(p, [30.5, 10, 30.5]); // the finish, with checkpoint 2 missing
  assert.ok(env.runs.getRun(p), "the run goes on");
  assert.equal(env.state.getPlayerData(p).points, 0);
  assert.match(p.lastMessage, /Checkpoint 2 is still missing/);
  env.moveTo(p, [30.5, 10, 20.5]);
  env.moveTo(p, [30.5, 10, 30.5]);
  assert.equal(env.runs.getRun(p), null, "now it counts");
  assert.equal(env.state.getPlayerData(p).points, 10 + 0, "over par: first clear only");
});

test("a finish when the player never left the start box is ignored", async () => {
  const env = await boot();
  const p = env.join("Ann", { op: true });
  env.level(3).finish.box = env.level(3).start.box.slice(); // a broken level: the finish is inside the start box
  env.start(p, 3);
  env.tick(100);
  assert.ok(env.runs.getRun(p), "still running");
  assert.equal(env.state.getPlayerData(p).points, 0);
  assert.deepEqual(env.state.getLeaderboard(3), []);
});

test("an absurdly fast time is flagged: no record, no points, and the operators are told", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true });
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 10.5], 2);
  env.moveTo(p, [30.5, 10, 20.5], 2);
  env.moveTo(p, [30.5, 10, 30.5], 2); // a few ticks in total (par is 20 s)
  assert.equal(env.runs.getRun(p), null);
  assert.equal(env.state.getPlayerData(p).points, 0);
  assert.deepEqual(env.state.getLeaderboard(1), []);
  assert.deepEqual(env.state.getPlayerData(p).levels, {});
  assert.match(p.lastMessage, /too fast/);
  assert.match(boss.lastMessage, /Ann finished First Steps/);
  const flags = env.state.getFlags();
  assert.equal(flags.length, 1);
  assert.equal(flags[0].name, "Ann");
  assert.equal(flags[0].levelId, 1);
});

test("exactly 25% of par is still believable", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 5); // par 20 s: 5 s is the limit
  assert.equal(env.state.getFlags().length, 0);
  assert.equal(env.state.getPlayerData(p).levels["1"].best, 5000);
});

test("a normal finish: time, best, points, par bonus, leaderboard, next level hint", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 15); // under par (20 s)
  assert.equal(env.runs.getRun(p), null);
  const data = env.state.getPlayerData(p);
  assert.equal(data.levels["1"].best, 15000);
  assert.equal(data.points, 15, "10 for the first clear + 5 for being under par");
  assert.deepEqual(env.state.getLeaderboard(1), [{ n: "Ann", ms: 15000 }]);
  const text = plain(p.allText);
  assert.match(text, /Level complete: First Steps/);
  assert.match(text, /Time: 0:15\.0/);
  assert.match(text, /\+15.*\+10 first clear, \+5 under par/);
  assert.match(text, /Leaderboard: #1/);
  assert.match(text, /Next: Second Hop/);
  assert.match(plain(p.titles.at(-1).text), /Level complete/);
  assert.ok(p.sounds.some((s) => s.id === env.CONFIG.sounds.finish));
  assert.ok(p.props.get("pp_player"), "saved on the player");
});

test("finishing the last level of a world says the next world is open", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 25);
  env.play(p, 2, 40);
  assert.match(plain(p.allText), /World 2 is open! Next: Cloud Run/);
});

test("the par bonus is given once per level, points only for the first clear", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  env.play(p, 1, 25); // over par: 10 points
  assert.equal(data.points, 10);
  assert.equal(data.levels["1"].bonus, false);
  env.play(p, 1, 18); // under par for the first time: the bonus, no base points
  assert.equal(data.points, 15);
  assert.equal(data.levels["1"].bonus, true);
  assert.equal(data.levels["1"].best, 18000);
  env.play(p, 1, 17); // better again: no more points
  assert.equal(data.points, 15);
  assert.equal(data.levels["1"].best, 17000);
  assert.match(plain(p.allText), /No new points this time/);
});

test("a slower replay keeps the best time and the board", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 15);
  env.play(p, 1, 22);
  assert.equal(env.state.getPlayerData(p).levels["1"].best, 15000);
  assert.deepEqual(env.state.getLeaderboard(1), [{ n: "Ann", ms: 15000 }]);
  assert.match(plain(p.allText), /your best is 0:15\.0/);
});

test("New best! is announced on a faster replay", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 22);
  p.messages.length = 0;
  env.play(p, 1, 16);
  assert.match(plain(p.allText), /New best!/);
  assert.match(plain(p.titles.at(-1).subtitle), /New best!/);
});

test("two players: the board is sorted and each keeps their own best", async () => {
  const env = await boot();
  const a = env.join("Ann");
  const b = env.join("Bo");
  env.play(a, 1, 19);
  env.play(b, 1, 12);
  assert.deepEqual(env.state.getLeaderboard(1).map((e) => e.n), ["Bo", "Ann"]);
  assert.match(plain(b.allText), /Leaderboard: #1/);
});

// ---------- ranks ----------

test("rank thresholds: 99 points is Rookie, 100 is Runner, and so on", async () => {
  const { ranks, CONFIG } = await boot();
  assert.equal(ranks.rankIndexFor(0), 0);
  assert.equal(ranks.rankIndexFor(99), 0);
  assert.equal(ranks.rankIndexFor(100), 1);
  assert.equal(ranks.rankIndexFor(299), 1);
  assert.equal(ranks.rankIndexFor(300), 2);
  assert.equal(ranks.rankIndexFor(6999), 8);
  assert.equal(ranks.rankIndexFor(7000), 9);
  assert.equal(ranks.rankIndexFor(1e9), 9);
  assert.deepEqual(CONFIG.ranks.map((r) => r.points), [0, 100, 300, 600, 1000, 1600, 2400, 3500, 5000, 7000]);
  assert.deepEqual(CONFIG.ranks.map((r) => r.name), ["Rookie", "Runner", "Jumper", "Climber", "Acrobat", "Pro", "Expert", "Master", "Legend", "Mythic"]);
  const info = ranks.rankInfo(250);
  assert.equal(info.rank.name, "Runner");
  assert.equal(info.next.name, "Jumper");
  assert.equal(info.toNext, 50);
  assert.equal(ranks.rankInfo(9000).next, null);
});

test("crossing a rank threshold celebrates: title, sound, particles, message, new name tag", async () => {
  const env = await boot();
  const p = env.join("Ann");
  assert.equal(p.nameTag, "§7[Rookie] §fAnn");
  env.state.getPlayerData(p).points = 95;
  env.play(p, 1, 25); // +10 -> 105
  assert.equal(env.state.getPlayerData(p).points, 105);
  assert.ok(p.titles.some((t) => /RANK UP/.test(t.text) && /Runner/.test(t.subtitle)));
  assert.ok(p.sounds.some((s) => s.id === env.CONFIG.sounds.rankUp));
  assert.ok(env.world.messages.some((m) => /Ann.*Runner/.test(m)));
  assert.equal(p.nameTag, "§a[Runner] §fAnn");
  env.tick(20);
  assert.ok(env.dim.particles.length >= 12, "bursts of particles around the player");
  assert.ok(env.dim.particles.every((q) => q.id.startsWith("minecraft:")));
});

test("no rank-up celebration when the rank stays the same", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.play(p, 1, 25);
  assert.ok(!p.titles.some((t) => /RANK UP/.test(t.text)));
  assert.equal(p.nameTag, "§7[Rookie] §fAnn");
});

// ---------- unlocking ----------

test("unlock rules: in order inside a world, a world opens after the previous world's last level", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  const open = (id, admin = false) => env.levels.isLevelUnlocked(env.level(id), data, admin);
  assert.deepEqual([open(1), open(2), open(3)], [true, false, false]);
  env.play(p, 1, 25);
  assert.deepEqual([open(1), open(2), open(3)], [true, true, false]);
  env.play(p, 2, 40);
  assert.deepEqual([open(1), open(2), open(3)], [true, true, true]);
  assert.ok(env.levels.isWorldUnlocked(env.levels.getWorld(2), data, false));
  assert.ok(!env.levels.isWorldUnlocked(env.levels.getWorld(3), data, false), "a world with no levels is never open");
});

test("operators can play any level; unlockMode open opens everything", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  assert.ok(env.runs.startLevel(op, 3), "an operator skips the locks");
  const p = env.join("Ann");
  assert.equal(env.runs.startLevel(p, 3), false);
  env.CONFIG.unlockMode = "open";
  assert.ok(env.runs.startLevel(p, 3));
});

// ---------- the items and leaving ----------

test("Restart Level goes back to the start with a fresh timer and no checkpoints", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 10.5]);
  assert.equal(env.runs.getRun(p).reached, 1);
  assert.ok(env.runs.restartLevel(p));
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 200.5 });
  const run = env.runs.getRun(p);
  assert.equal(run.reached, 0);
  assert.equal(run.startTick, null);
});

test("Restart Level works on a level that is locked now (you are already in it)", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.start(op, 3);
  op.op = false; // lost operator rights while in the run
  assert.ok(env.runs.restartLevel(op));
});

test("Last Checkpoint goes to the saved checkpoint and keeps the clock", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 20.5]); // not in order: nothing saved, still at the start
  env.moveTo(p, [30.5, 10, 10.5]);
  env.moveTo(p, [35, 10, 15]);
  const startTick = env.runs.getRun(p).startTick;
  assert.ok(env.runs.toLastCheckpoint(p));
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 210.5 });
  assert.equal(env.runs.getRun(p).startTick, startTick);
});

test("Last Checkpoint and Restart outside a level only explain", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const n = p.teleports.length;
  assert.equal(env.runs.toLastCheckpoint(p), false);
  assert.equal(env.runs.restartLevel(p), false);
  assert.equal(p.teleports.length, n);
  assert.match(p.lastMessage, /not in a level/);
});

test("Back to the Hub leaves the run and goes to the hub spawn", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  assert.ok(env.runs.leaveToHub(p));
  assert.equal(env.runs.getRun(p), null);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });
  assert.match(plain(p.allText), /You left the level/);
});

test("a player who leaves mid-run does not break anything", async () => {
  const env = await boot();
  const a = env.join("Ann");
  const b = env.join("Bo");
  env.start(a, 1);
  env.start(b, 1);
  env.moveTo(a, [35, 10, 5]);
  env.moveTo(b, [35, 10, 5]);
  a.left = true; // gone, but the game may still hand out the object for a moment
  assert.doesNotThrow(() => env.tick(10));
  env.leave(b);
  assert.equal(env.runs.runCount(), 1, "only the run of Ann is left until her leave event");
  env.mc.world.afterEvents.playerLeave.fire({ playerId: a.id, playerName: a.name });
  assert.equal(env.runs.runCount(), 0);
  assert.doesNotThrow(() => env.tick(10));
});

test("falling out of the hub brings the player back to the hub spawn", async () => {
  const env = await boot();
  const p = env.join("Ann");
  p.location = env.abs([0, -40, 0]); // hub killY is -30
  env.tick(20);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });
});

// ---------- cost ----------

test("nobody in a run: the checks do not even look at the players; hub players only get the slow fall check", async () => {
  const env = await boot();
  const hubber = env.join("Hub");
  env.tick(1);
  const reads = hubber.locReads;
  env.tick(19);
  assert.ok(hubber.locReads - reads <= 1, `at most one position read in a second, got ${hubber.locReads - reads}`);
});

test("players in a run are checked every 2 ticks, one position read each", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const other = env.join("Hub");
  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  const r = p.locReads, o = other.locReads;
  env.tick(20);
  const reads = p.locReads - r;
  assert.ok(reads >= 10 && reads <= 11, `10 checks in a second, one position read each (+ at most one for the board pass); got ${reads}`);
  assert.ok(other.locReads - o <= 2, "a hub player: the fall guard and the board pass only");
});
