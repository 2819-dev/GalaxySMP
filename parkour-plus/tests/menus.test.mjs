import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "").replace(/\n/g, " | ");

test("the level menu lists worlds: open, locked and coming soon", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ canceled: true });
  await env.menus.openLevelMenu(p);
  const form = env.ui.last;
  const buttons = form.buttons.map(plain);
  assert.equal(buttons.length, 3);
  assert.match(buttons[0], /World 1: Sunny Meadow \| 0\/2 cleared/);
  assert.match(buttons[1], /World 2: Frost Valley \| Locked/);
  assert.match(buttons[2], /World 3: Sky Islands \| Coming soon/);
  assert.match(plain(form.body), /Rookie.*0 points/);
});

test("a world with no levels says coming soon; a locked world says what to clear", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ pick: "Sky Islands" });
  await env.menus.openLevelMenu(p);
  assert.match(p.lastMessage, /World 3 \(Sky Islands\) is coming soon/);
  env.ui.answer({ pick: "Frost Valley" });
  await env.menus.openLevelMenu(p);
  assert.match(p.lastMessage, /World 2 is locked/);
  assert.equal(env.runs.getRun(p), null);
});

test("the level list shows lock, best time and par; picking a level starts it", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ pick: "Sunny Meadow" }, { canceled: true });
  await env.menus.openLevelMenu(p);
  let buttons = env.ui.last.buttons.map(plain);
  assert.match(buttons[0], /1\. First Steps \| Not cleared yet \| par 0:20\.0/);
  assert.match(buttons[1], /2\. Second Hop \| Locked \| par 0:30\.0/);
  assert.match(buttons[2], /Back to the worlds/);

  env.play(p, 1, 15);
  env.ui.answer({ pick: "Sunny Meadow" }, { canceled: true });
  await env.menus.openLevelMenu(p);
  buttons = env.ui.last.buttons.map(plain);
  assert.match(buttons[0], /First Steps \| Cleared 0:15\.0/);
  assert.match(buttons[1], /Second Hop \| Not cleared yet/);
  assert.match(plain(env.ui.last.body), /1\/2 cleared/);

  env.ui.answer({ pick: "Sunny Meadow" }, { pick: "Second Hop" });
  await env.menus.openLevelMenu(p);
  assert.equal(env.runs.getRun(p).levelId, 2);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 160.5, y: 60, z: 200.5 });
});

test("picking a locked level only explains", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ pick: "Sunny Meadow" }, { pick: "Second Hop" });
  await env.menus.openLevelMenu(p);
  assert.equal(env.runs.getRun(p), null);
  assert.match(p.lastMessage, /locked/);
});

test("Back to the worlds goes back", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ pick: "Sunny Meadow" }, { pick: "Back to the worlds" }, { canceled: true });
  await env.menus.openLevelMenu(p);
  assert.equal(env.ui.shown.length, 3);
  assert.match(env.ui.shown[2].title, /Parkour Plus/);
});

test("operators see everything open; unlockMode open opens the menu for everyone", async () => {
  const env = await boot();
  const op = env.join("Boss", { op: true });
  env.ui.answer({ canceled: true });
  await env.menus.openLevelMenu(op);
  assert.match(plain(env.ui.last.buttons[1]), /Frost Valley \| 0\/1 cleared/);

  const p = env.join("Ann");
  env.CONFIG.unlockMode = "open";
  env.ui.answer({ canceled: true });
  await env.menus.openLevelMenu(p);
  assert.match(plain(env.ui.last.buttons[1]), /Frost Valley \| 0\/1 cleared/);
  env.ui.answer({ pick: "Frost Valley" }, { pick: "Cloud Run" });
  await env.menus.openLevelMenu(p);
  assert.equal(env.runs.getRun(p).levelId, 3);
});
