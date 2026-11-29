// Network Server add-on tests. Run from endstone-partner/addon:   node tests/test_addon.mjs
// There is no Minecraft here, so the scripts run against a stand-in for @minecraft/server that records what they ask it to do.
import { register } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
let fails = 0;
const ok = (cond, label) => { console.log((cond ? "PASS " : "FAIL ") + label); if (!cond) fails++; };
const py = (code, env = {}) => execFileSync("python3", ["-c", code], { encoding: "utf8", env: { ...process.env, ...env } });

// ---- the stand-in for Minecraft's scripting module ----
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === "@minecraft/server") return { url: "data:text/javascript," + encodeURIComponent("export const world = new Proxy({}, { get: (_, k) => globalThis.__mc.world[k] }); export const system = new Proxy({}, { get: (_, k) => globalThis.__mc.system[k] });"), shortCircuit: true };
  return next(spec, ctx);
}`));
function freshMinecraft(players = []) {
  const subs = { spawn: [], chat: [] };
  const intervals = [];
  const sent = [];
  globalThis.__mc = {
    world: {
      afterEvents: { playerSpawn: { subscribe: (f) => subs.spawn.push(f) } },
      beforeEvents: { chatSend: { subscribe: (f) => subs.chat.push(f) } },
      getAllPlayers: () => players,
      sendMessage: (m) => sent.push(m),
    },
    system: { runInterval: (f, ticks) => intervals.push({ f, ticks }), run: (f) => f() },
  };
  return { subs, intervals, sent, players };
}

// ---- build the add-on from the fixture ranks ----
const work = mkdtempSync(join(tmpdir(), "addon-test-"));
const ranksFile = join(work, "ranks.json");
execFileSync("node", [join(root, "export_ranks.mjs"), "--rows", join(here, "fixtures/rank_rows.json"), "--plan-priority", '{"pro":30,"plus":35}', "--out", ranksFile]);
const out = join(work, "out");
execFileSync("python3", [join(root, "build_addon.py"), "--name", "Retro Games", "--owner", "FakeOwner123", "--logo", join(root, "assets/retro_games_logo.png"), "--ranks", ranksFile, "--out", out]);
const ex = join(work, "x");
mkdirSync(ex);
py(`import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2]); zipfile.ZipFile(sys.argv[3]).extractall(sys.argv[4])`.replace("sys.argv[1]", JSON.stringify(join(out, "RetroGames.mcaddon"))).replace("sys.argv[2]", JSON.stringify(ex))
   .replace("sys.argv[3]", JSON.stringify(join(out, "RetroGames_Chat_Tags.mcpack"))).replace("sys.argv[4]", JSON.stringify(join(ex, "ChatPack"))));
const rd = (p) => readFileSync(join(ex, p), "utf8");

// ---------- the ranks snapshot (the website's own rule for rank vs plan tag) ----------
const snap = JSON.parse(readFileSync(ranksFile, "utf8"));
ok(snap.ranks.ownerperson.prefix === "OWNER" && snap.ranks.ownerperson.gradient === "galaxy", "OWNER keeps its galaxy gradient");
ok(snap.ranks.trustedone.prefix === "TRUSTED MEMBER", "a Trusted Member who also has Pro+ keeps the rank (the rank's priority number is lower)");
ok(snap.ranks["low rank pro"].prefix === "PRO+", "a Helper with Pro+ shows PRO+ (the plan outranks the rank)");
ok(snap.ranks["plus person"].prefix === "GALAXY+" && snap.ranks["pro only"].prefix === "PRO+", "plan-only players show Galaxy+ / Pro+");
ok(Object.keys(snap.ranks).every((k) => k === k.toLowerCase()), "names are stored lowercase (matching ignores capitals)");

// ---------- the formatter vs GalaxySMP's own Python painting ----------
const F = await import(pathToFileURL(join(root, "src/format.js")).href);
const grads = JSON.parse(py(`
import ast, json
tree = ast.parse(open(${JSON.stringify(join(root, "../../endstone-plugin/src/endstone_galaxylink/ranks.py"))}).read())
for n in tree.body:
    if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "GRADIENTS":
        print(json.dumps({k: v[1] for k, v in ast.literal_eval(n.value).items()}))`));
const cases = [];
for (const g of Object.keys(grads)) for (const text of ["[OWNER]", "[ADMIN]", "[TRUSTED MEMBER]", "[GALAXY+]", "[PRO+]", "[SERVER OWNER]", "[A]", "[HELPER]"]) for (const bold of [false, true]) cases.push([g, text, bold]);
cases.push([null, "[MOD]", false], [null, "[MOD]", true]);
const pyOut = JSON.parse(py(`
import json, sys
sys.path.insert(0, ${JSON.stringify(join(root, "../../endstone-plugin/src"))})
from endstone_galaxylink import ranks
cases = json.loads(sys.stdin.read())
print(json.dumps([ranks.paint(t, {"gradient": g, "color": "b"}, bold) for g, t, bold in cases]))`.replace("sys.stdin.read()", JSON.stringify(JSON.stringify(cases)))));
const bad = cases.filter(([g, t, b], i) => F.paint(t, { gradient: g, color: "b" }, grads, b) !== pyOut[i]);
ok(bad.length === 0, `paint() gives exactly what GalaxySMP's own ranks.py gives, for ${cases.length} combinations (${bad.length} differ)`);

// ---------- names, tags, chat lines ----------
const cfg = { owner: "FakeOwner123", ownerLabel: "SERVER OWNER", gradients: grads, ranks: snap.ranks };
const fmt = F.makeFormatter(cfg);
ok(fmt.nameTagFor("Nobody") === null && fmt.chatLineFor("Nobody", "hi") === null, "a player with no tag is left alone");
ok(fmt.nameTagFor("AdminPerson").startsWith("§") && fmt.nameTagFor("AdminPerson").endsWith("§r\n§fAdminPerson"), "a ranked player: the tag on one line, the name under it");
ok(fmt.nameTagFor("adminperson") !== null && fmt.nameTagFor("  ADMINPERSON ") !== null, "matching ignores capitals and extra spaces");
ok(fmt.nameTagFor("Plus  Person") !== null && fmt.nameTagFor("plus person") !== null, "a gamertag with a space matches however it's typed");
const owner = fmt.nameTagFor("FakeOwner123");
ok(/^§c§l\[§[a-z0-9]§lS/.test(owner) || owner.includes("§l"), "the owner's tag is bold");
ok(owner.replace(/§./g, "").startsWith("[SERVER OWNER]\nFakeOwner123"), "the owner's tag reads [SERVER OWNER]");
const codes = [...owner.split("\n")[0].matchAll(/§([0-9a-v])/g)].map((m) => m[1]);
ok(new Set(codes).size >= 8, `the owner's tag is a rainbow: ${new Set(codes).size} different colours`);
ok(fmt.nameTagFor("fakeowner123").includes("[SERVER OWNER]".split("").join("")) || fmt.nameTagFor("FAKEOWNER123").replace(/§./g, "").includes("SERVER OWNER"), "the owner role beats the GalaxySMP rank they also have (REDSTONE PRO)");
ok(!fmt.nameTagFor("FakeOwner123").replace(/§./g, "").includes("REDSTONE"), "...and their old tag doesn't show next to it");
const chat = fmt.chatLineFor("OwnerPerson", "§cI am §lloud\u0007\u0000 hello");
ok(chat.endsWith("§r§f" + "OwnerPerson" + "§r§7:§r I am loud hello") === false && chat.endsWith("OwnerPerson§r§7:§r I am loud hello"), "chat: [TAG] name: message, with the player's own colour codes and control characters removed");
ok(fmt.chatLineFor("OwnerPerson", "x".repeat(2000)).replace(/.*§r§7:§r /s, "").length === 512, "a very long message is cut to 512 characters");
ok(F.cleanMessage(null) === "" && F.cleanMessage("  hi  ") === "hi", "empty and padded messages are tidy");
ok(F.gradientCode(["a", "b", "c"], 0, 1) === "a" && F.gradientCode(["a"], 3, 9) === "a", "a single letter or single colour uses the first colour");
// a hostile name can't break the lines (it only goes after §f and is shown as given)
ok(fmt.chatLineFor("OwnerPerson", "[OWNER] I'm the real one").includes("[OWNER] I'm the real one"), "a message that fakes a tag is just text after the real tag");

// ---------- what gets built ----------
const pack = (dir) => JSON.parse(rd(`${dir}/manifest.json`));
const rp = pack("RetroGames_RP"), bp = pack("RetroGames_BP"), cp = JSON.parse(readFileSync(join(ex, "ChatPack/manifest.json"), "utf8"));
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ids = [rp.header.uuid, rp.modules[0].uuid, bp.header.uuid, bp.modules[0].uuid, cp.header.uuid, cp.modules[0].uuid];
ok(ids.every((u) => uuidRe.test(u)) && new Set(ids).size === 6, "six different, well-formed pack and module ids");
ok(rp.modules[0].type === "resources" && bp.modules[0].type === "script" && cp.modules[0].type === "script", "a resource pack and two script packs");
ok(bp.modules[0].entry === "scripts/main.js" && existsSync(join(ex, "RetroGames_BP/scripts/main.js")) && cp.modules[0].entry === "scripts/chat.js" && existsSync(join(ex, "ChatPack/scripts/chat.js")), "each script pack's entry file exists");
ok(bp.dependencies[0].module_name === "@minecraft/server" && /^\d+\.\d+\.\d+$/.test(bp.dependencies[0].version), "the name-tag pack asks for the STABLE scripting module (" + bp.dependencies[0].version + "), so no experiment is needed");
ok(/-beta$/.test(cp.dependencies[0].version), "only the chat pack asks for a beta module (" + cp.dependencies[0].version + ")");
ok(!/beta/i.test(JSON.stringify(bp)) && !/beta/i.test(JSON.stringify(rp)), "nothing else in the add-on mentions a beta");
ok(["scripts/main.js", "scripts/format.js", "scripts/config.js", "pack_icon.png"].every((f) => existsSync(join(ex, "RetroGames_BP", f))) && ["scripts/chat.js", "scripts/format.js", "scripts/config.js", "pack_icon.png"].every((f) => existsSync(join(ex, "ChatPack", f))), "scripts, formatter, config and icon are in both script packs");
const topLevel = py(`import zipfile; print(sorted({n.split('/')[0] for n in zipfile.ZipFile(${JSON.stringify(join(out, "RetroGames.mcaddon"))}).namelist()}))`).trim();
ok(topLevel === "['RetroGames_BP', 'RetroGames_RP']", "the .mcaddon holds the logo pack and the name-tag pack: " + topLevel);
ok(/min_engine_version/.test(rd("RetroGames_BP/manifest.json")) && bp.header.version.join(".") === "1.0.0", "versions are set");
const cfgSrc = rd("RetroGames_BP/scripts/config.js");
ok(cfgSrc.includes('"owner": "FakeOwner123"') && cfgSrc.includes('"ownerLabel": "SERVER OWNER"') && cfgSrc.includes('"rainbow"') && !cfgSrc.includes("gamertag"), "config: the owner, the label, the rainbow chain and the ranks");
ok(rd("RetroGames_BP/scripts/config.js") === readFileSync(join(ex, "ChatPack/scripts/config.js"), "utf8"), "both script packs carry the same snapshot");

// ---------- the logo pack ----------
const hud = JSON.parse(rd("RetroGames_RP/ui/hud_screen.json"));
ok(hud.gsmp_network_logo.offset[1] === 3 && hud.gsmp_network_logo_phone.offset[1] === 24 && hud.gsmp_network_logo.anchor_from === "top_right", "top-right corner at 3 units on PC and console, 24 units down on touch screens");
ok(JSON.stringify(hud.gsmp_network_logo_chooser).includes("$pocket_screen") && hud.gsmp_network_logo_chooser.controls.length === 2, "touch screens pick the lower copy by Minecraft's own $pocket_screen switch");
ok(hud.gsmp_network_logo_phone.offset[1] > 2 + 9 + 12 - 1, "24 is below the hunger bar (2 + 9) and the air bubbles (12 + 9)");
ok(existsSync(join(ex, "RetroGames_RP/textures/ui/gsmp_network_logo.png")) && rd("RetroGames_RP/manifest.json").includes("Retro Games"), "the logo picture and a named manifest are there");
const sz = py(`from PIL import Image; im = Image.open(${JSON.stringify(join(ex, "RetroGames_RP/textures/ui/gsmp_network_logo.png"))}); print(im.size[0], im.size[1], im.mode)`).trim();
ok(/^\d+ \d+ RGBA$/.test(sz), "the logo keeps its transparency (" + sz + ")");
// a plain kit (no --phone-down) is unchanged from before
const plain = mkdtempSync(join(tmpdir(), "plain-"));
execFileSync("python3", [join(root, "../logo-pack/build_logo_pack.py"), "--name", "Plain Server", "--out", plain]);
const plainHud = JSON.parse(py(`import zipfile; print(zipfile.ZipFile(${JSON.stringify(join(plain, "Plain_Server_Network_Logo.mcpack"))}).read('ui/hud_screen.json').decode())`));
ok(!("gsmp_network_logo_chooser" in plainHud) && plainHud.gsmp_network_logo.offset[1] === 3, "network kits made without --phone-down are exactly as before");

// ---------- the scripts, run against the stand-in ----------
const mkPlayer = (name, nameTag = name) => ({ name, nameTag });
async function load(entry, players) {
  const mc = freshMinecraft(players);
  await import(pathToFileURL(join(ex, entry)).href + "?" + Math.random());
  return mc;
}
// ES modules need to know they're modules: the game does; node needs a package.json
writeFileSync(join(ex, "package.json"), '{"type":"module"}');

{
  const steve = mkPlayer("Steve"), vis = mkPlayer("OwnerPerson"), frosty = mkPlayer("FakeOwner123");
  const mc = await load("RetroGames_BP/scripts/main.js", [steve, vis, frosty]);
  ok(mc.subs.spawn.length === 1 && mc.intervals.length === 1 && mc.intervals[0].ticks === 100, "name tags: one join/respawn handler and a 5-second refresh");
  mc.subs.spawn[0]({ player: vis });
  ok(vis.nameTag === fmt.nameTagFor("OwnerPerson"), "a ranked player joins: the tag goes above their head");
  mc.subs.spawn[0]({ player: steve });
  ok(steve.nameTag === "Steve", "a player with no tag keeps their plain name");
  mc.intervals[0].f();
  ok(frosty.nameTag === fmt.nameTagFor("FakeOwner123") && frosty.nameTag.includes("§l"), "the refresh picks up everyone in the world, the owner with the rainbow tag");
  const reset = mkPlayer("OwnerPerson", "OwnerPerson");   // Minecraft reset a name
  mc.players.push(reset);
  mc.intervals[0].f();
  ok(reset.nameTag === fmt.nameTagFor("OwnerPerson"), "a name Minecraft reset is put back");
  const gone = { get name() { throw new Error("player left"); } };
  mc.players.push(gone);
  let threw = false;
  try { mc.intervals[0].f(); } catch { threw = true; }
  ok(!threw, "a player who leaves at that very moment doesn't stop the refresh for the others");
  let writes = 0;
  const watched = { name: "OwnerPerson", get nameTag() { return fmt.nameTagFor("OwnerPerson"); }, set nameTag(v) { writes++; } };
  mc.players.push(watched);
  mc.intervals[0].f();
  ok(writes === 0, "nothing is written when the tag is already right (no flicker)");
}
{
  const mc = await load("ChatPack/scripts/chat.js", []);
  ok(mc.subs.chat.length === 1, "chat tags: one chat handler");
  const ev = (name, message, targets) => ({ sender: { name }, message, cancel: false, targets });
  let e = ev("OwnerPerson", "hello");
  mc.subs.chat[0](e);
  ok(e.cancel === true && mc.sent.length === 1 && mc.sent[0] === fmt.chatLineFor("OwnerPerson", "hello"), "a ranked player's message is replaced by '[OWNER] OwnerPerson: hello'");
  e = ev("Steve", "hi");
  mc.subs.chat[0](e);
  ok(e.cancel === false && mc.sent.length === 1, "a player with no tag chats exactly as before");
  e = ev("OwnerPerson", "psst", [{ name: "Steve" }]);
  mc.subs.chat[0](e);
  ok(e.cancel === false && mc.sent.length === 1, "a private message is left alone");
  e = ev("FakeOwner123", "welcome!");
  mc.subs.chat[0](e);
  ok(e.cancel && /SERVER OWNER/.test(mc.sent[1].replace(/§./g, "")), "the owner's messages carry [SERVER OWNER]");
}
console.log("FAILS:", fails);
process.exit(fails ? 1 : 0);
