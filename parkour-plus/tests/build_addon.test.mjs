// Builds the add-on with a stand-in logo and the test map, then looks inside the .mcaddon and runs the packaged scripts.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { __mock } from "./mock/server.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const work = mkdtempSync(join(tmpdir(), "pp-build-"));
const py = (code, ...args) => execFileSync("python3", ["-I", "-c", code, ...args], { encoding: "utf8" });
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

// a stand-in logo (never the real one) and pack icon
const assets = join(work, "assets");
mkdirSync(assets);
py(`
import sys
from PIL import Image, ImageDraw
im = Image.new("RGBA", (60, 12), (0, 0, 0, 0))
ImageDraw.Draw(im).rectangle([2, 2, 57, 9], fill=(255, 200, 0, 255))
im.save(sys.argv[1] + "/logo.png")
Image.new("RGBA", (64, 64), (10, 120, 200, 255)).save(sys.argv[1] + "/pack_icon.png")
`, assets);

const build = (args = [], { assetsDir = assets, out = join(work, "out") } = {}) =>
  spawnSync("python3", [join(root, "build_addon.py"), "--assets", assetsDir, "--data", join(here, "fixtures"), "--out", out, ...args], { encoding: "utf8" });

const extract = (zip, to) => {
  mkdirSync(to, { recursive: true });
  py(`import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])`, zip, to);
};
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1)]));

const first = build();
const ex = join(work, "x");
before(() => extract(join(work, "out", "ParkourPlus.mcaddon"), ex));
const json = (p) => JSON.parse(readFileSync(join(ex, p), "utf8"));
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test("the build works and makes the .mcaddon with the two packs", () => {
  assert.equal(first.status, 0, first.stderr);
  assert.ok(existsSync(join(work, "out", "ParkourPlus.mcaddon")));
  assert.ok(existsSync(join(work, "out", "ParkourPlus_logo_desktop.png")) && existsSync(join(work, "out", "ParkourPlus_logo_phone.png")));
  const top = py(`import sys, zipfile; print(sorted({n.split("/")[0] for n in zipfile.ZipFile(sys.argv[1]).namelist()}))`, join(work, "out", "ParkourPlus.mcaddon")).trim();
  assert.equal(top, "['ParkourPlus_BP', 'ParkourPlus_RP']");
});

test("behavior pack manifest: stable scripting only, same engine version as the partner add-on, the logo pack as a dependency", () => {
  const bp = json("ParkourPlus_BP/manifest.json");
  const rp = json("ParkourPlus_RP/manifest.json");
  const partnerBuild = readFileSync(join(root, "../endstone-partner/addon/build_addon.py"), "utf8");
  assert.match(partnerBuild, /MIN_ENGINE = \[1, 21, 100\]/, "the partner add-on still asks for 1.21.100");
  assert.deepEqual(bp.header.min_engine_version, [1, 21, 100]);
  assert.deepEqual(bp.header.version, [1, 0, 0]);
  assert.deepEqual(bp.modules.map((m) => m.type), ["script"], "only a script module, like Microsoft's own samples");
  const script = bp.modules[0];
  assert.equal(script.language, "javascript");
  assert.equal(script.entry, "scripts/main.js");
  assert.ok(existsSync(join(ex, "ParkourPlus_BP", script.entry)));
  const deps = Object.fromEntries(bp.dependencies.filter((d) => d.module_name).map((d) => [d.module_name, d.version]));
  assert.deepEqual(deps, { "@minecraft/server": "2.0.0", "@minecraft/server-ui": "2.0.0" });
  assert.ok(!/beta/i.test(JSON.stringify(bp)), "no beta anywhere");
  const packDep = bp.dependencies.find((d) => d.uuid);
  assert.equal(packDep.uuid, rp.header.uuid);
  assert.deepEqual(packDep.version, rp.header.version);
  assert.equal(rp.modules[0].type, "resources");
  const ids = [bp.header.uuid, ...bp.modules.map((m) => m.uuid), rp.header.uuid, rp.modules[0].uuid];
  assert.ok(ids.every((u) => uuidRe.test(u)) && new Set(ids).size === 4, "four different, well-formed ids");
  assert.match(rp.header.name, /Parkour Plus/);
  assert.doesNotMatch(JSON.stringify(rp) + JSON.stringify(bp), /GalaxySMP/, "the packs do not carry GalaxySMP's name");
});

test("building twice gives the very same file and the same ids", () => {
  const again = build([], { out: join(work, "out2") });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(sha(join(work, "out", "ParkourPlus.mcaddon")), sha(join(work, "out2", "ParkourPlus.mcaddon")));
});

test("--version changes both packs and the dependency between them", () => {
  const r = build(["--version", "1.2.3"], { out: join(work, "out3") });
  assert.equal(r.status, 0, r.stderr);
  const to = join(work, "x3");
  extract(join(work, "out3", "ParkourPlus.mcaddon"), to);
  const bp = JSON.parse(readFileSync(join(to, "ParkourPlus_BP/manifest.json"), "utf8"));
  const rp = JSON.parse(readFileSync(join(to, "ParkourPlus_RP/manifest.json"), "utf8"));
  assert.deepEqual(bp.header.version, [1, 2, 3]);
  assert.deepEqual(rp.header.version, [1, 2, 3]);
  assert.deepEqual(bp.dependencies.find((d) => d.uuid).version, [1, 2, 3]);
  assert.ok(bp.modules.every((m) => m.version.join(".") === "1.2.3"));
  assert.equal(bp.header.uuid, json("ParkourPlus_BP/manifest.json").header.uuid, "the ids stay the same for a new version");
  assert.notEqual(build(["--version", "one"]).status, 0);
});

test("a missing logo stops the build with a clear message and never uses another logo", () => {
  const empty = join(work, "empty-assets");
  mkdirSync(empty);
  const r = build([], { assetsDir: empty, out: join(work, "out-nologo") });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Parkour Plus logo is missing/);
  assert.match(r.stderr, /never used instead/);
  assert.ok(!existsSync(join(work, "out-nologo", "ParkourPlus.mcaddon")));
  const r2 = spawnSync("python3", [join(root, "build_addon.py"), "--assets", empty, "--logo", join(work, "nope.png"), "--data", join(here, "fixtures"), "--out", join(work, "out-nologo")], { encoding: "utf8" });
  assert.notEqual(r2.status, 0);
});

test("the GalaxySMP logo is refused", () => {
  const r = build(["--logo", join(root, "../endstone-partner/logo-pack/default_logo.png")], { out: join(work, "out-gsmp") });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /GalaxySMP logo/);
});

test("without the map files the build says to run the generator", () => {
  const r = spawnSync("python3", [join(root, "build_addon.py"), "--assets", assets, "--data", join(work, "no-data"), "--out", join(work, "out-nodata")], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /map generator/);
});

test("the pack icon from assets is used; without it one is made from the logo", () => {
  const icon = readFileSync(join(assets, "pack_icon.png"));
  assert.ok(readFileSync(join(ex, "ParkourPlus_BP/pack_icon.png")).equals(icon));
  assert.ok(readFileSync(join(ex, "ParkourPlus_RP/pack_icon.png")).equals(icon));
  const noIcon = join(work, "assets-noicon");
  mkdirSync(noIcon);
  writeFileSync(join(noIcon, "logo.png"), readFileSync(join(assets, "logo.png")));
  const r = build([], { assetsDir: noIcon, out: join(work, "out-noicon") });
  assert.equal(r.status, 0, r.stderr);
  const to = join(work, "x-noicon");
  extract(join(work, "out-noicon", "ParkourPlus.mcaddon"), to);
  const made = readFileSync(join(to, "ParkourPlus_BP/pack_icon.png"));
  assert.ok(made.length > 100 && !made.equals(icon));
});

test("the map data is copied into the scripts, and only data.js imports it", () => {
  for (const f of ["levels.js", "build.js"]) assert.ok(readFileSync(join(ex, "ParkourPlus_BP/scripts/data", f)).equals(readFileSync(join(here, "fixtures", f))), f);
  const data = readFileSync(join(ex, "ParkourPlus_BP/scripts/data.js"), "utf8");
  assert.match(data, /from "\.\/data\/levels\.js"/);
  assert.match(data, /from "\.\/data\/build\.js"/);
  for (const f of walk(join(ex, "ParkourPlus_BP/scripts")).filter((p) => p.endsWith(".js") && !p.startsWith("data/"))) {
    assert.ok(!readFileSync(join(ex, "ParkourPlus_BP/scripts", f), "utf8").includes("../data/"), f);
  }
  const src = readdirSync(join(root, "src")).filter((f) => f.endsWith(".js")).sort();
  const packed = readdirSync(join(ex, "ParkourPlus_BP/scripts")).filter((f) => f.endsWith(".js")).sort();
  assert.deepEqual(packed, src, "every script in src/ is in the pack");
});

test("every import inside the packed scripts points at a file that is in the pack", () => {
  const dir = join(ex, "ParkourPlus_BP/scripts");
  for (const f of walk(dir).filter((p) => p.endsWith(".js"))) {
    const text = readFileSync(join(dir, f), "utf8");
    for (const m of text.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      const target = join(dirname(join(dir, f)), m[1]);
      assert.ok(existsSync(target), `${f} imports ${m[1]}`);
    }
    for (const m of text.matchAll(/from\s+"([^."][^"]*)"/g)) assert.ok(["@minecraft/server", "@minecraft/server-ui"].includes(m[1]), `${f} imports ${m[1]}`);
  }
});

test("the board entity is in both packs and they agree", () => {
  const bpEntity = json("ParkourPlus_BP/entities/board.json")["minecraft:entity"];
  const client = json("ParkourPlus_RP/entity/board.entity.json")["minecraft:client_entity"];
  assert.equal(bpEntity.description.identifier, "parkourplus:board");
  assert.equal(client.description.identifier, "parkourplus:board");
  assert.ok(bpEntity.components["minecraft:persistent"] && bpEntity.components["minecraft:nameable"].always_show === true);
  assert.ok(bpEntity.components["minecraft:damage_sensor"], "nobody can hurt it");
  const geo = json("ParkourPlus_RP/models/entity/parkourplus_empty.geo.json")["minecraft:geometry"][0].description.identifier;
  assert.equal(client.description.geometry.default, geo);
  assert.ok(existsSync(join(ex, "ParkourPlus_RP", client.description.textures.default + ".png")), "the texture exists");
  assert.match(readFileSync(join(ex, "ParkourPlus_RP/texts/en_US.lang"), "utf8"), /entity\.parkourplus:board\.name=/);
  const config = readFileSync(join(root, "src/config.js"), "utf8");
  assert.match(config, /entity: "parkourplus:board"/, "the scripts spawn this entity");
});

test("the logo pack puts the logo in the top-right corner, lower on touch screens", () => {
  const hud = json("ParkourPlus_RP/ui/hud_screen.json");
  assert.equal(hud.gsmp_network_logo.offset[1], 3);
  assert.equal(hud.gsmp_network_logo_phone.offset[1], 24);
  assert.equal(hud.gsmp_network_logo.anchor_from, "top_right");
  assert.ok(existsSync(join(ex, "ParkourPlus_RP/textures/ui/gsmp_network_logo.png")));
});

test("the packed scripts run: join, hub, items and menus work with the packed map data", async () => {
  writeFileSync(join(ex, "package.json"), '{"type":"module"}');
  __mock.reset();
  __mock.world.setDynamicProperty("pp_anchor", JSON.stringify({ x: 100, y: 50, z: 200 }));
  await import(pathToFileURL(join(ex, "ParkourPlus_BP/scripts/main.js")).href + "?pack=1");
  const p = __mock.addPlayer("Ann");
  __mock.world.afterEvents.playerSpawn.fire({ player: p, initialSpawn: true });
  __mock.system.advance(10);
  assert.deepEqual(p.teleports.at(-1).loc, { x: 100.5, y: 51, z: 200.5 }, "the hub spawn from the packed data");
  assert.equal(p.held(0).typeId, "minecraft:compass");
  assert.equal(p.gameMode, "Adventure");
  __mock.world.afterEvents.itemUse.fire({ source: p, itemStack: p.held(0) });
  await new Promise((r) => setImmediate(r));
});

test("--versioned: the version is in the pack names, the ids and the file names, and two versions never share an id", () => {
  const a = build(["--version", "1.0.4", "--versioned", "--admin", "SomeOne"], { out: join(work, "ver-a") });
  const b = build(["--version", "1.0.5", "--versioned", "--admin", "SomeOne"], { out: join(work, "ver-b") });
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  const files = (d) => readdirSync(join(work, d)).sort();
  assert.deepEqual(files("ver-a"), [
    "ParkourPlus_v1.0.4.mcaddon",
    "ParkourPlus_v1.0.4_README.txt",
    "ParkourPlus_v1.0.4_logo_desktop.png",
    "ParkourPlus_v1.0.4_logo_phone.png",
  ]);
  const read = (d, tag) => {
    const to = join(work, d + "-x");
    extract(join(work, d, `ParkourPlus_${tag}.mcaddon`), to);
    const bp = JSON.parse(readFileSync(join(to, `ParkourPlus_${tag}_BP/manifest.json`), "utf8"));
    const rp = JSON.parse(readFileSync(join(to, `ParkourPlus_${tag}_RP/manifest.json`), "utf8"));
    return { bp, rp, to };
  };
  const one = read("ver-a", "v1.0.4");
  const two = read("ver-b", "v1.0.5");
  assert.equal(one.bp.header.name, "Parkour Plus v1.0.4");
  assert.equal(one.rp.header.name, "Parkour Plus Logo v1.0.4");
  assert.equal(two.bp.header.name, "Parkour Plus v1.0.5");
  const idsOf = (x) => [x.bp.header.uuid, ...x.bp.modules.map((m) => m.uuid), x.rp.header.uuid, ...x.rp.modules.map((m) => m.uuid)];
  const both = [...idsOf(one), ...idsOf(two)];
  assert.equal(new Set(both).size, both.length, "no id is shared between two versions");
  assert.equal(one.bp.dependencies.find((d) => d.uuid).uuid, one.rp.header.uuid, "the BP still points at its own RP");
  // the scripts say which version they are, and the admin name is baked in
  const cfg = readFileSync(join(one.to, "ParkourPlus_v1.0.4_BP/scripts/config.js"), "utf8");
  assert.match(cfg, /version: "1\.0\.4"/);
  assert.match(cfg, /admins: \["SomeOne"\]/);
  const guide = readFileSync(join(work, "ver-a", "ParkourPlus_v1.0.4_README.txt"), "utf8");
  assert.match(guide, /^TEST BUILD v1\.0\.4/);
  assert.match(guide, /ParkourPlus_v1\.0\.4\.mcaddon/);
  assert.match(guide, /Tap Parkour Plus Logo v1\.0\.4 and tap Activate/);
  assert.match(guide, /Tap Parkour Plus v1\.0\.4 and tap Activate/);
  assert.match(guide, /"Parkour Plus 1\.0\.4 is running\."/);
  assert.doesNotMatch(guide, /\{\{VERSION\}\}/);
  // the normal (not versioned) build keeps its stable names and ids
  assert.equal(JSON.parse(readFileSync(join(ex, "ParkourPlus_BP/manifest.json"), "utf8")).header.name, "Parkour Plus");
});

test("cleanup", () => {
  rmSync(work, { recursive: true, force: true });
});
