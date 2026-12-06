import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";

const plain = (t) => String(t).replace(/§./g, "").replace(/\n/g, " | ");

test("the trail list: one per rank, only vanilla particle ids, ids are unique", async () => {
  const { CONFIG } = await boot();
  assert.equal(CONFIG.trails.length, CONFIG.ranks.length, "one trail for every rank (the first is 'none')");
  assert.equal(new Set(CONFIG.trails.map((t) => t.id)).size, CONFIG.trails.length);
  CONFIG.trails.forEach((t, i) => {
    assert.equal(t.rank, i, `${t.id} unlocks at rank ${i}`);
    assert.ok(t.particles.every((id) => /^minecraft:[a-z_]+$/.test(id)));
  });
  assert.ok(CONFIG.trails[8].particles.length >= 1 && CONFIG.trails[9].particles.length > CONFIG.trails[1].particles.length, "Legend and Mythic are brighter");
});

test("the Rewards menu shows rank, points and what is missing for the next rank", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.state.getPlayerData(p).points = 250;
  env.ui.answer({ canceled: true });
  await env.rewards.openRewardsMenu(p);
  const body = plain(env.ui.last.body);
  assert.match(body, /Rank: Runner/);
  assert.match(body, /Points: 250/);
  assert.match(body, /50 more points for Jumper/);
  assert.match(body, /Trail: No trail/);
  env.state.getPlayerData(p).points = 9000;
  env.ui.answer({ canceled: true });
  await env.rewards.openRewardsMenu(p);
  assert.match(plain(env.ui.last.body), /top rank/);
});

test("trails: unlocked ones can be picked and are saved; locked ones are refused", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  data.points = 300; // Jumper: trails up to rank 2
  env.ui.answer({ pick: "Particle trail" }, { pick: "Water Drops" });
  await env.rewards.openRewardsMenu(p);
  const list = env.ui.shown.at(-1).buttons.map(plain);
  assert.match(list[0], /No trail \| Selected/);
  assert.match(list[2], /Water Drops \| Unlocked/);
  assert.match(list[3], /Music Notes \| Locked: reach Climber/);
  assert.equal(data.trail, "drops");
  assert.ok(JSON.parse(p.props.get("pp_player")).trail === "drops", "saved on the player");

  env.ui.answer({ pick: "Particle trail" }, { pick: "Hearts" });
  await env.rewards.openRewardsMenu(p);
  assert.equal(data.trail, "drops", "unchanged");
  assert.match(p.lastMessage, /unlocks at rank Acrobat/);

  env.ui.answer({ pick: "Particle trail" }, { pick: "No trail" });
  await env.rewards.openRewardsMenu(p);
  assert.equal(data.trail, "none");
});

test("name colour: any rank colour you have reached, automatic by default", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  data.points = 300; // Jumper
  env.ranks.refreshNameTag(p);
  assert.equal(p.nameTag, "§2[Jumper] §fAnn");
  env.ui.answer({ pick: "Name colour" }, { pick: "[Runner]" });
  await env.rewards.openRewardsMenu(p);
  assert.equal(data.color, 1);
  assert.equal(p.nameTag, "§a[Jumper] §fAnn", "the colour of Runner on the rank Jumper");
  const buttons = env.ui.shown.at(-1).buttons.map(plain);
  assert.equal(buttons.length, 1 + 3 + 1, "automatic + Rookie, Runner, Jumper + back");

  env.ui.answer({ pick: "Name colour" }, { pick: "Automatic" });
  await env.rewards.openRewardsMenu(p);
  assert.equal(data.color, null);
  assert.equal(p.nameTag, "§2[Jumper] §fAnn");
});

test("a saved colour of a rank that is no longer reached is not used", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  data.color = 7;
  assert.equal(env.ranks.nameTagText("Ann", data), "§7[Rookie] §fAnn");
});

test("Legend and Mythic tags are bold", async () => {
  const { ranks } = await boot();
  assert.equal(ranks.nameTagText("Ann", { points: 5000, color: null }), "§e§l[Legend]§r §fAnn");
  assert.equal(ranks.nameTagText("Ann", { points: 7000, color: null }), "§c§l[Mythic]§r §fAnn");
});

test("the rank ladder lists every rank and what it unlocks", async () => {
  const env = await boot();
  const p = env.join("Ann");
  env.ui.answer({ pick: "All ranks" }, { canceled: true });
  await env.rewards.openRewardsMenu(p);
  const body = plain(env.ui.shown.at(-1).body);
  for (const r of env.CONFIG.ranks) assert.ok(body.includes(`${r.name} ${r.points} points`), r.name);
  assert.match(body, /Green Sparkles trail/);
});

test("a trail puts particles behind a moving player and nothing when standing still", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  data.points = 100;
  data.trail = "sparkles";
  p.location = { x: 110, y: 64, z: 210 };
  p.velocity = { x: 0.2, y: 0, z: 0 };
  env.tick(env.CONFIG.trailEvery);
  assert.equal(env.dim.particles.length, 1);
  const q = env.dim.particles[0];
  assert.equal(q.id, "minecraft:villager_happy");
  assert.ok(q.location.x < 110 && q.location.x > 109, "behind the player (they go +x)");

  env.dim.particles.length = 0;
  p.velocity = { x: 0, y: 0, z: 0 };
  env.tick(env.CONFIG.trailEvery * 2);
  assert.equal(env.dim.particles.length, 0);
});

test("a trail the player has not unlocked (or 'none') spawns nothing", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  p.velocity = { x: 0.2, y: 0, z: 0 };
  data.trail = "none";
  env.tick(env.CONFIG.trailEvery * 2);
  data.trail = "mythic"; // not reached (Rookie)
  env.tick(env.CONFIG.trailEvery * 2);
  assert.equal(env.dim.particles.length, 0);
});

test("a particle the game does not know is dropped after the first try and the others still work", async () => {
  const env = await boot();
  const p = env.join("Ann");
  const data = env.state.getPlayerData(p);
  data.points = 7000;
  data.trail = "mythic";
  p.velocity = { x: 0.2, y: 0, z: 0 };
  let calls = 0;
  const real = env.dim.spawnParticle.bind(env.dim);
  env.dim.spawnParticle = (id, loc) => {
    if (id === "minecraft:dragon_breath_trail") {
      calls += 1;
      throw new Error("no such particle");
    }
    return real(id, loc);
  };
  env.tick(env.CONFIG.trailEvery * 5);
  assert.equal(calls, 1, "never tried again");
  const ids = new Set(env.dim.particles.map((q) => q.id));
  assert.ok(ids.has("minecraft:totem_particle") && ids.has("minecraft:endrod"));
});
