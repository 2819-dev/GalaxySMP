import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "");
const use = (env, player, slot) => env.world.afterEvents.itemUse.fire({ source: player, itemStack: player.held(slot) });

test("joining: Adventure mode, constant Resistance and Saturation without particles, the items, the hub, a name tag", async () => {
  const env = await boot();
  const p = env.join("Ann");
  assert.equal(p.gameMode, "Adventure");
  const res = p.getEffect("resistance");
  assert.ok(res && res.amplifier === 4 && res.showParticles === false && res.duration >= 1_000_000, "Resistance level 5, hidden, very long");
  const sat = p.getEffect("saturation");
  assert.ok(sat && sat.showParticles === false);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 }, "teleported to the hub spawn");
  assert.match(plain(p.allText), /Welcome to Parkour Plus/);
  assert.equal(p.nameTag, "§7[Rookie] §fAnn");
});

test("the hotbar: items in their slots, locked to the slot and kept on death; admin item only for operators", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const op = env.join("Boss", { op: true });
  const expected = { 0: "minecraft:compass", 1: "minecraft:clock", 2: "minecraft:feather", 3: "minecraft:nether_star", 8: "minecraft:emerald" };
  for (const [slot, type] of Object.entries(expected)) {
    const item = p.held(Number(slot));
    assert.equal(item.typeId, type, `slot ${slot}`);
    assert.equal(item.lockMode, "slot");
    assert.equal(item.keepOnDeath, true);
    assert.ok(item.nameTag && item.getLore().length);
  }
  assert.equal(p.held(7), undefined, "no admin item for a normal player");
  assert.equal(op.held(7).typeId, "minecraft:enchanted_book");
  assert.equal(op.held(7).lockMode, "slot");
  assert.match(plain(op.held(7).nameTag), /Admin Menu/);
  for (const slot of [4, 5, 6]) assert.equal(p.held(slot), undefined);
  const placeable = ["minecraft:ender_pearl", "minecraft:snowball", "minecraft:egg", "minecraft:ender_eye"];
  for (const item of [...Object.values(env.CONFIG.hotbar)]) assert.ok(!placeable.includes(item.item), item.item);
});

test("the names in the hotbar match the spec", async () => {
  const env = await boot();
  const names = Object.fromEntries(Object.entries(env.CONFIG.hotbar).map(([k, v]) => [k, plain(v.name)]));
  assert.deepEqual(names, { menu: "Level Menu", restart: "Restart Level", checkpoint: "Last Checkpoint", rewards: "Rewards and Rank", admin: "Admin Menu", hub: "Back to the Hub" });
  assert.deepEqual(Object.fromEntries(Object.entries(env.CONFIG.hotbar).map(([k, v]) => [k, v.slot])), { menu: 0, restart: 1, checkpoint: 2, rewards: 3, admin: 7, hub: 8 });
});

test("items come back if they went missing; the admin item goes when a player stops being an operator", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  op.slots[0] = undefined;
  op.slots[1] = { typeId: "minecraft:stick", nameTag: "junk" };
  env.tick(env.CONFIG.maintainEvery);
  assert.equal(op.held(0).typeId, "minecraft:compass");
  assert.equal(op.held(1).typeId, "minecraft:clock");
  op.op = false;
  env.tick(env.CONFIG.maintainEvery);
  assert.equal(op.held(7), undefined);
});

test("Resistance is put back if it ever disappears", async () => {
  const env = await boot();
  const p = env.join("Ann");
  p.removeEffect("resistance");
  env.tick(env.CONFIG.maintainEvery);
  assert.ok(p.getEffect("resistance"));
});

test("respawn after dying: back to the hub, or to the last checkpoint when in a run; Adventure and items again", async () => {
  const env = await boot();
  const p = env.join("Ann");
  p.gameMode = "Survival";
  p.slots.fill(undefined);
  env.world.afterEvents.playerSpawn.fire({ player: p, initialSpawn: false });
  env.tick(6);
  assert.equal(p.gameMode, "Adventure");
  assert.equal(p.held(0).typeId, "minecraft:compass");
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });

  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.moveTo(p, [30.5, 10, 10.5]);
  env.world.afterEvents.playerSpawn.fire({ player: p, initialSpawn: false });
  env.tick(6);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 210.5 }, "to checkpoint 1");
  assert.ok(env.runs.getRun(p), "still in the run");
});

test("joining again after a run: the old run is gone and the player is at the hub", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.start(p, 1);
  env.leave(p);
  const again = env.join("Ann");
  assert.equal(env.runs.getRun(again), null);
});

test("with no map position set, joining only explains", async () => {
  const env = await boot({ anchor: null });
  const p = env.join("Ann");
  const op = env.join("Boss", { op: true });
  assert.equal(p.teleports.length, 0);
  assert.match(p.lastMessage, /not built yet.*wait for an operator/);
  assert.match(op.lastMessage, /Admin Menu book/);
  assert.equal(op.held(7).typeId, "minecraft:enchanted_book", "the operator still gets the admin item");
});

test("a reset that was queued while the player was offline happens when they join", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.state.getPlayerData(p).points = 500;
  env.state.savePlayerData(p);
  env.leave(p);
  env.state.queueReset("ann");
  const back = env.mc.addPlayer("Ann");
  back.props = p.props; // the same saved player data
  env.world.afterEvents.playerSpawn.fire({ player: back, initialSpawn: true });
  env.tick(8);
  assert.equal(env.state.getPlayerData(back).points, 0);
});

test("using an item opens its menu or does its action", async () => {
  const env = await boot();
  const p = env.join("Ann");
  use(env, p, 0); // compass
  await env.flush();
  assert.equal(env.ui.last.title, "§l§bParkour Plus");

  env.start(p, 1);
  env.moveTo(p, [35, 10, 5]);
  env.tick(10);
  use(env, p, 1); // clock: restart
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 200.5 });
  assert.equal(env.runs.getRun(p).startTick, null);

  env.tick(10);
  use(env, p, 2); // feather: last checkpoint
  assert.deepEqual(p.teleports.at(-1).loc, { x: 130.5, y: 60, z: 200.5 });

  env.tick(10);
  use(env, p, 3); // nether star
  await env.flush();
  assert.equal(env.ui.last.title, "§l§dRewards and Rank");

  env.tick(10);
  use(env, p, 8); // emerald: hub
  assert.equal(env.runs.getRun(p), null);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 });
});

test("the game reporting one tap twice does not open two menus", async () => {
  const env = await boot();
  const p = env.join("Ann");
  use(env, p, 0);
  use(env, p, 0);
  env.world.afterEvents.playerInteractWithBlock.fire({ player: p, itemStack: p.held(0) });
  await env.flush();
  assert.equal(env.ui.shown.length, 1);
  env.tick(10);
  use(env, p, 0);
  await env.flush();
  assert.equal(env.ui.shown.length, 2, "a later tap works again");
});

test("other items do nothing", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.world.afterEvents.itemUse.fire({ source: p, itemStack: { typeId: "minecraft:compass", nameTag: "My own compass" } });
  env.world.afterEvents.itemUse.fire({ source: p, itemStack: undefined });
  await env.flush();
  assert.equal(env.ui.shown.length, 0);
});

test("the Admin Menu item does nothing for someone who is not an operator", async () => {
  const env = await boot();
  const p = env.join("Ann");
  p.slots[7] = env.mc.world && p.held(0); // a stolen copy: still the compass, not the admin book
  const book = (() => {
    const op = env.join("Boss", { op: true });
    return op.held(7);
  })();
  env.world.afterEvents.itemUse.fire({ source: p, itemStack: book });
  await env.flush();
  assert.equal(env.ui.shown.length, 0);
  assert.match(plain(p.lastMessage), /Only operators/);
});

test("a form that the game says is busy is tried again", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ busy: true }, { busy: true }, { pick: "Sunny Meadow" }, { canceled: true });
  const done = env.menus.openLevelMenu(p);
  for (let i = 0; i < 6; i++) {
    await env.flush();
    env.tick(10);
  }
  await done;
  assert.equal(env.ui.shown.length, 4, "3 tries for the worlds, then the level list");
  assert.match(env.ui.shown[3].title, /Sunny Meadow/);
});

test("a player leaving forgets their cached data", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.state.getPlayerData(p).points = 7;
  env.leave(p);
  const back = env.mc.addPlayer("Ann");
  back.id = p.id;
  assert.equal(env.state.getPlayerData(back).points, 0, "read again from the saved property, not the old memory");
});
