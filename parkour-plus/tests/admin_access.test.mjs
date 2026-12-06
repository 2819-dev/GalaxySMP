// Who gets the Admin Menu book. Scripting module 2.0.0 has neither player.isOp() nor playerPermissionLevel, so the add-on cannot
// see who is an operator there: it also knows names built into the add-on, and "/scriptevent pp:admin" (only operators can run it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "");
const hasBook = (p) => p.held(7) && plain(p.held(7).nameTag) === "Admin Menu" && p.held(7).typeId === "minecraft:enchanted_book";

test("when the game says Operator (module 2.1.0 and newer) the Admin Menu book is in slot 8", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true });
  const ann = env.join("Ann");
  assert.ok(hasBook(boss));
  assert.ok(!ann.held(7), "nobody else gets it");
});

test("module 2.0.0 cannot see who is an operator: nobody gets the book by themselves", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true, noLevel: true });
  assert.ok(!hasBook(boss));
  env.tick(env.CONFIG.maintainEvery * 2);
  assert.ok(!hasBook(boss));
});

test("a name built into the add-on always gets the book (the --admin option), whatever the game says", async () => {
  const env = await boot();
  env.CONFIG.admins.push("visiondevs"); // any capitals
  const me = env.join("VisionDevs", { noLevel: true });
  const other = env.join("Ann", { noLevel: true });
  assert.ok(hasBook(me));
  assert.ok(!other.held(7));
  env.CONFIG.admins.length = 0;
});

test("/scriptevent pp:admin: an operator gets the book, is remembered, and can open the Admin Menu", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true, noLevel: true });
  assert.ok(!hasBook(boss));
  assert.equal(env.mc.runScriptEvent(boss, "pp:admin"), true);
  assert.ok(hasBook(boss), "the book appears at once");
  assert.match(plain(boss.lastMessage), /you are an admin/i);
  assert.match(plain(boss.lastMessage), /8th slot/);
  env.tick(env.CONFIG.maintainEvery * 2);
  assert.ok(hasBook(boss), "and stays");
  env.world.afterEvents.itemUse.fire({ source: boss, itemStack: boss.held(7) });
  await env.flush();
  assert.equal(env.ui.shown.length, 1, "the Admin Menu opens");
});

test("/scriptevent pp:admin off takes the book away again", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true, noLevel: true });
  env.mc.runScriptEvent(boss, "pp:admin");
  assert.ok(hasBook(boss));
  env.mc.runScriptEvent(boss, "pp:admin", "off");
  assert.ok(!hasBook(boss));
  assert.match(plain(boss.lastMessage), /not remembered/);
  env.tick(env.CONFIG.maintainEvery * 2);
  assert.ok(!hasBook(boss));
});

test("the game refuses /scriptevent for people who may not use commands, so they never get the book", async () => {
  const env = await boot();
  const ann = env.join("Ann");
  assert.equal(env.mc.runScriptEvent(ann, "pp:admin"), false, "the game says no");
  assert.ok(!ann.held(7));
});

test("a command block, another script event, or an event with nobody behind it changes nothing", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true, noLevel: true });
  env.mc.system.afterEvents.scriptEventReceive.fire({ id: "pp:admin", message: "", sourceType: "Block", sourceEntity: undefined });
  env.mc.system.afterEvents.scriptEventReceive.fire({ id: "other:thing", message: "", sourceType: "Entity", sourceEntity: boss });
  env.mc.system.afterEvents.scriptEventReceive.fire({ id: "pp:admin", message: "", sourceType: "Entity", sourceEntity: { typeId: "minecraft:cow" } });
  assert.ok(!hasBook(boss));
});

test("the admin things still check admin rights every time (a remembered admin who is not allowed to use commands any more is not undone, but a stranger is refused)", async () => {
  const env = await boot();
  const ann = env.join("Ann");
  await env.admin.openAdminMenu(ann);
  assert.equal(env.ui.shown.length, 0, "a guest cannot open the Admin Menu");
  assert.match(plain(ann.lastMessage), /Only operators/);
});

test("/scriptevent pp:admin always answers, and says what went wrong when the book cannot be placed", async () => {
  const env = await boot();
  const boss = env.join("Boss", { op: true, noLevel: true });
  const real = boss.inventory.container.setItem;
  boss.inventory.container.setItem = (slot, item) => {
    if (slot === 7) throw new Error("that slot is locked");
    return real(slot, item);
  };
  env.mc.runScriptEvent(boss, "pp:admin");
  const said = plain(boss.allText);
  assert.match(said, /the command arrived/, "it says the command arrived");
  assert.match(said, /could not be placed/);
  assert.match(said, /that slot is locked/, "and why");
  assert.ok(!hasBook(boss));
});

test("on joining, the add-on says it is running and which version (so you can tell if the world runs an old copy)", async () => {
  const env = await boot();
  const p = env.join("Ann");
  assert.match(plain(p.allText), /Parkour Plus dev is running\./);
  assert.ok(p.allText.indexOf("is running") < p.allText.indexOf("Welcome to Parkour Plus"), "before the welcome");
});
