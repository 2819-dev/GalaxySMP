"""Tests for the Parkour Plus map generator (parkour-plus/gen).

Run:  python3 parkour-plus/tests/test_gen.py          (about 2 minutes: it builds all 100 levels once and re-checks them)
Only the standard library is needed (node is used for one extra check when it is installed).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # parkour-plus/
sys.path.insert(0, ROOT)

from gen import export, hub as hubmod, level as levelmod, names, palettes as pal, rules, validate   # noqa: E402
from gen import __main__ as cli                                                                    # noqa: E402

DATA_DIR = os.path.join(ROOT, "data")

_cache = {}


def all_levels():
    """All 100 levels (built once, then shared by the tests)."""
    if "levels" not in _cache:
        _cache["levels"] = [levelmod.generate_level(w, i) for w in range(1, 11) for i in range(1, 11)]
    return _cache["levels"]


def world_levels(w):
    return [l for l in all_levels() if l.world == w]


def full_hub():
    if "hub" not in _cache:
        _cache["hub"] = hubmod.Hub({l.id for l in all_levels()})
    return _cache["hub"]


def full_data():
    """(levels.js data, build.js data) for everything."""
    if "data" not in _cache:
        _cache["data"] = (export.levels_data(full_hub(), all_levels()), export.build_data(full_hub(), all_levels()))
    return _cache["data"]


def parse_js(text):
    """Read a generated module back as JSON (they are written as `export default {...};` with quoted keys)."""
    body = "\n".join(l for l in text.splitlines() if not l.startswith("//"))
    body = body.strip()
    assert body.startswith("export default "), "does not start with export default"
    assert body.endswith(";"), "does not end with a semicolon"
    return json.loads(body[len("export default "):-1])


def inside(box, outer):
    return (outer[0] <= box[0] <= box[3] <= outer[3] and outer[1] <= box[1] <= box[4] <= outer[4]
            and outer[2] <= box[2] <= box[5] <= outer[5])


def is_box(v):
    return isinstance(v, list) and len(v) == 6 and all(isinstance(n, int) for n in v) and v[0] <= v[3] and v[1] <= v[4] and v[2] <= v[5]


def is_pos(v):
    return isinstance(v, list) and len(v) == 3 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in v)


def replay(step):
    """Place a build step's boxes the way the engine does (clear, then fill in order): {(x,y,z): (palette idx, state idx)}."""
    grid = {}
    for b in step["boxes"]:
        for x in range(b[2], b[5] + 1):
            for y in range(b[3], b[6] + 1):
                for z in range(b[4], b[7] + 1):
                    grid[(x, y, z)] = (b[0], b[1])
    return grid


# ---------------------------------------------------------------------------------------------------------------- tests
class TestRules(unittest.TestCase):
    def test_caps_get_harder_with_the_tiers(self):
        self.assertLess(rules.GAP_CAP["easy"], rules.GAP_CAP["medium"])
        self.assertLess(rules.GAP_CAP["medium"], rules.GAP_CAP["hard"])
        self.assertLessEqual(max(rules.GAP_CAP.values()), 4)
        self.assertEqual([rules.tier_for_world(w) for w in (1, 3, 4, 7, 8, 10)],
                         ["easy", "easy", "medium", "medium", "hard", "hard"])

    def test_tampered_level_is_rejected(self):
        """The validator must fail loudly when a jump is made impossible."""
        lvl = levelmod.generate_level(1, 1)
        validate.validate_level(lvl)               # fine as it is
        lvl.surfaces[8].shift(7, 0, 0)             # push one platform 7 blocks sideways: gap far too big
        with self.assertRaises(validate.ValidationError):
            validate.validate_level(lvl)

    def test_bad_block_is_rejected(self):
        lvl = levelmod.generate_level(1, 2)
        lvl.canvas.box(lvl.bounds()[0] + 3, 5, lvl.bounds()[2] + 3, lvl.bounds()[0] + 3, 5, lvl.bounds()[2] + 3, "minecraft:tnt")
        with self.assertRaises(validate.ValidationError):
            validate.validate_level(lvl)


class TestNames(unittest.TestCase):
    def test_100_distinct_names(self):
        all_names = [names.level_name(w, i) for w in range(1, 11) for i in range(1, 11)]
        self.assertEqual(len(all_names), 100)
        self.assertEqual(len(set(n.lower() for n in all_names)), 100)
        for n in all_names:
            self.assertTrue(3 <= len(n) <= 24, n)
            self.assertNotIn("webshop", n.lower())


class TestGeneration(unittest.TestCase):
    def test_all_100_levels_generate_and_validate(self):
        levels = all_levels()
        self.assertEqual(len(levels), 100)
        self.assertEqual([l.id for l in levels], list(range(1, 101)))
        for l in levels:
            validate.validate_level(l)             # raises with a clear message if anything is wrong

    def test_hub_validates(self):
        validate.validate_hub(full_hub())

    def test_same_output_twice(self):
        for w, i in ((1, 5), (7, 3), (9, 4)):      # includes levels that need a second or later seed
            a, b = levelmod.generate_level(w, i), levelmod.generate_level(w, i)
            self.assertEqual(a.canvas.ops, b.canvas.ops)
            self.assertEqual(a.to_dict(), b.to_dict())

    def test_same_output_in_another_process(self):
        """Different Python hash seeds must not change the map (so the committed files can be regenerated byte for byte)."""
        code = ("import sys; sys.path.insert(0, %r)\n"
                "from gen import level, export\n"
                "import hashlib, json\n"
                "h = hashlib.sha256()\n"
                "for w, i in ((1, 4), (5, 7), (9, 4)):\n"
                "    l = level.generate_level(w, i)\n"
                "    h.update(repr(l.canvas.ops).encode()); h.update(json.dumps(l.to_dict()).encode())\n"
                "print(h.hexdigest())\n") % ROOT
        outs = set()
        for seed in ("1", "12345"):
            env = dict(os.environ, PYTHONHASHSEED=seed)
            r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=300)
            self.assertEqual(r.returncode, 0, r.stderr)
            outs.add(r.stdout.strip())
        self.assertEqual(len(outs), 1, "output changed with the hash seed")
        import hashlib
        h = hashlib.sha256()
        for w, i in ((1, 4), (5, 7), (9, 4)):
            l = [x for x in all_levels() if x.world == w and x.index == i][0]
            h.update(repr(l.canvas.ops).encode())
            h.update(json.dumps(l.to_dict()).encode())
        self.assertEqual(outs.pop(), h.hexdigest())


class TestContract(unittest.TestCase):
    """The shapes the engine reads (SPEC.md: Data contract)."""

    def check_levels_contract(self, d, built_worlds):
        self.assertEqual(d["version"], 1)
        self.assertEqual([w["id"] for w in d["worlds"]], list(range(1, 11)))
        want_ids = {l for w in built_worlds for l in range((w - 1) * 10 + 1, w * 10 + 1)}
        listed = set()
        for w in d["worlds"]:
            self.assertEqual(set(w), {"id", "name", "theme", "color", "levels"})
            self.assertIsInstance(w["name"], str)
            self.assertIsInstance(w["theme"], str)
            self.assertRegex(w["color"], r"^§[0-9a-f]$")
            if w["id"] in built_worlds:
                self.assertEqual(w["levels"], list(range((w["id"] - 1) * 10 + 1, w["id"] * 10 + 1)))
            else:
                self.assertEqual(w["levels"], [], "unbuilt worlds are listed with no levels")
            listed.update(w["levels"])
        self.assertEqual(listed, want_ids)
        self.assertEqual({l["id"] for l in d["levels"]}, want_ids)

        h = d["hub"]
        self.assertEqual(set(h), {"spawn", "bounds", "boards", "welcomeBoard", "killY"})
        self.assertTrue(is_pos(h["spawn"]["pos"]))
        self.assertEqual(h["spawn"]["yaw"], 0)
        self.assertTrue(is_box(h["bounds"]))
        self.assertTrue(inside(h["spawn"]["pos"] + h["spawn"]["pos"], h["bounds"]))
        self.assertTrue(is_pos(h["welcomeBoard"]))
        self.assertEqual(h["killY"], -64)
        self.assertEqual({b["levelId"] for b in h["boards"]}, want_ids, "a hub board for every built level, and only those")
        for b in h["boards"]:
            self.assertEqual(set(b), {"levelId", "pos"})
            self.assertTrue(is_pos(b["pos"]))
            self.assertTrue(inside(b["pos"] + b["pos"], h["bounds"]))

        for l in d["levels"]:
            req = {"id", "world", "index", "name", "difficulty", "par", "start", "checkpoints", "finish", "killY", "bounds", "board"}
            self.assertTrue(req <= set(l), "missing keys: %s" % (req - set(l)))
            self.assertLessEqual(set(l) - req, {"hazards"})
            self.assertEqual(l["id"], (l["world"] - 1) * 10 + l["index"])
            self.assertTrue(1 <= l["index"] <= 10 and 1 <= l["world"] <= 10)
            self.assertIsInstance(l["name"], str)
            self.assertTrue(1 <= l["difficulty"] <= 10)
            self.assertIsInstance(l["par"], int)
            self.assertGreater(l["par"], 0)
            self.assertTrue(is_box(l["bounds"]))
            for spot in [l["start"]] + l["checkpoints"]:
                self.assertTrue(is_pos(spot["pos"]))
                self.assertIn(spot["yaw"], (0, 90, 180, -90))
                self.assertTrue(is_box(spot["box"]))
                self.assertTrue(inside(spot["box"], l["bounds"]))
            self.assertTrue(is_pos(l["finish"]["pos"]) and is_box(l["finish"]["box"]))
            self.assertTrue(inside(l["finish"]["box"], l["bounds"]))
            self.assertTrue(is_pos(l["board"]) and inside(l["board"] + l["board"], l["bounds"]))
            self.assertIsInstance(l["killY"], int)
            self.assertGreaterEqual(len(l["checkpoints"]), 1)
            self.assertLess(l["killY"], l["start"]["pos"][1])
            for hz in l.get("hazards", []):
                self.assertIn(hz, ("minecraft:lava", "minecraft:magma"))

    def check_build_contract(self, d, labels):
        self.assertEqual(d["version"], 1)
        self.assertEqual(d["palette"][0], "minecraft:air")
        self.assertEqual(len(set(d["palette"])), len(d["palette"]))
        self.assertEqual(d["states"][0], {})
        self.assertEqual([s["label"] for s in d["steps"]], labels)
        for s in d["steps"]:
            self.assertEqual(set(s), {"label", "area", "boxes"})
            self.assertTrue(is_box(s["area"]))
            self.assertGreater(len(s["boxes"]), 0)
            for b in s["boxes"]:
                self.assertEqual(len(b), 8)
                self.assertTrue(all(isinstance(n, int) for n in b))
                self.assertTrue(0 <= b[0] < len(d["palette"]))
                self.assertTrue(0 <= b[1] < len(d["states"]))
                self.assertTrue(is_box(b[2:]))
                self.assertTrue(inside(b[2:], s["area"]), "box %s outside the area %s of %s" % (b, s["area"], s["label"]))
                vol = (b[5] - b[2] + 1) * (b[6] - b[3] + 1) * (b[7] - b[4] + 1)
                self.assertLessEqual(vol, 32768)
        for st in d["states"]:
            self.assertIsInstance(st, dict)
            for k, v in st.items():
                self.assertIsInstance(k, str)
                self.assertIsInstance(v, (bool, int, str))

    def test_everything_matches_the_contract(self):
        lv, bd = full_data()
        self.check_levels_contract(lv, set(range(1, 11)))
        labels = ["Hub"] + ["World %d - Level %d: %s" % (l.world, l.index, l.name) for l in all_levels()]
        self.check_build_contract(bd, labels)

    def test_world_1_only_data(self):
        w1 = world_levels(1)
        hub = hubmod.Hub({l.id for l in w1})
        lv, bd = export.levels_data(hub, w1), export.build_data(hub, w1)
        self.check_levels_contract(lv, {1})
        self.check_build_contract(bd, ["Hub"] + ["World 1 - Level %d: %s" % (l.index, l.name) for l in w1])

    def test_written_text_reads_back(self):
        lv, bd = full_data()
        self.assertEqual(parse_js(export.js_text(lv, "levels.js", "x")), json.loads(json.dumps(lv)))
        self.assertEqual(parse_js(export.js_text(bd, "build.js", "x")), json.loads(json.dumps(bd)))

    def test_written_files_can_be_imported_by_node(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node is not installed")
        tmp = tempfile.mkdtemp()
        try:
            w1 = world_levels(1)
            hub = hubmod.Hub({l.id for l in w1})
            lv, bd = export.levels_data(hub, w1), export.build_data(hub, w1)
            export.write_levels_js(os.path.join(tmp, "levels.js"), lv)
            export.write_build_js(os.path.join(tmp, "build.js"), bd)
            with open(os.path.join(tmp, "package.json"), "w") as f:
                f.write('{"type": "module"}')
            script = ("import L from './levels.js'; import B from './build.js';"
                      "console.log(JSON.stringify({L, B}));")
            r = subprocess.run([node, "--input-type=module", "-e", script], cwd=tmp, capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stderr)
            got = json.loads(r.stdout)
            self.assertEqual(got["L"], json.loads(json.dumps(lv)))
            self.assertEqual(got["B"], json.loads(json.dumps(bd)))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class TestBuildData(unittest.TestCase):
    def test_boxes_replay_to_the_same_blocks_as_the_canvas(self):
        """Sorting bottom-up and splitting big boxes must not change what gets built."""
        lv, bd = full_data()
        hub = full_hub()
        pairs = [(bd["steps"][0], hub.canvas)]
        for l in all_levels():
            if (l.world, l.index) in ((1, 1), (1, 10), (4, 5), (7, 1), (8, 2), (10, 10)):
                pairs.append((bd["steps"][l.id], l.canvas))
        for step, canvas in pairs:
            raster = canvas.raster()
            got = replay(step)
            self.assertEqual(len(got), len(raster), step["label"])
            for pos, (block, skey, _role) in raster.items():
                pi, si = got[pos]
                self.assertEqual(bd["palette"][pi], block, "%s at %s" % (step["label"], pos))
                self.assertEqual(bd["states"][si], dict(skey) if skey else {}, "%s at %s" % (step["label"], pos))

    def test_split_box(self):
        parts = export.split_box((0, 0, 0, 99, 9, 99))
        self.assertGreater(len(parts), 1)
        self.assertEqual(sum((b[3] - b[0] + 1) * (b[4] - b[1] + 1) * (b[5] - b[2] + 1) for b in parts), 100 * 10 * 100)
        for b in parts:
            self.assertLessEqual((b[3] - b[0] + 1) * (b[4] - b[1] + 1) * (b[5] - b[2] + 1), 32768)
        self.assertEqual(export.split_box((1, 2, 3, 4, 5, 6)), [(1, 2, 3, 4, 5, 6)])

    def test_bottom_up_keeps_overlaps_in_order(self):
        # a high box drawn first, a low one drawn second, overlapping with a different block: the order must stay
        ops = [("minecraft:stone", None, 0, 5, 0, 3, 5, 3, "x"), ("minecraft:dirt", None, 0, 0, 0, 3, 9, 3, "x")]
        self.assertEqual(export.bottom_up(ops), ops)
        # no overlap: sorted lowest first
        ops2 = [("minecraft:stone", None, 0, 5, 0, 1, 5, 1, "x"), ("minecraft:dirt", None, 5, 0, 5, 6, 0, 6, "x")]
        self.assertEqual([o[0] for o in export.bottom_up(ops2)], ["minecraft:dirt", "minecraft:stone"])

    def test_size_budget(self):
        lv, bd = full_data()
        size = len(export.js_text(lv, "levels.js", "")) + len(export.js_text(bd, "build.js", ""))
        self.assertLess(size, 3 * 1000 * 1000, "all 10 worlds should stay under about 3 MB (is %d)" % size)

    def test_only_allowed_blocks_and_states(self):
        lv, bd = full_data()
        for name in bd["palette"][1:]:
            self.assertIn(name, pal.ALLOWED_BLOCKS)
            self.assertNotIn(name, pal.FORBIDDEN)
            self.assertNotIn("webshop", name)
        for l in all_levels():
            for op in l.canvas.ops:
                self.assertTrue(op[0] == "minecraft:air" or op[0] in pal.ALLOWED_BLOCKS, op)
        for st in bd["states"]:
            self.assertLessEqual(set(st), {"weirdo_direction", "upside_down_bit", "minecraft:vertical_half", "facing_direction",
                                           "direction", "open_bit"})

    def test_data_files_are_up_to_date(self):
        """data/levels.js and data/build.js must be what the generator makes for World 1 right now."""
        lp, bp = os.path.join(DATA_DIR, "levels.js"), os.path.join(DATA_DIR, "build.js")
        if not (os.path.exists(lp) and os.path.exists(bp)):
            self.skipTest("data files not generated yet (run: cd parkour-plus && python3 -m gen --worlds 1)")
        with open(lp, encoding="utf-8") as f:
            have_l = f.read()
        with open(bp, encoding="utf-8") as f:
            have_b = f.read()
        # the committed files may hold more worlds than World 1; compare for the worlds they list
        d = parse_js(have_l)
        worlds = sorted({l["world"] for l in d["levels"]})
        levels = [l for l in all_levels() if l.world in worlds]
        hub = hubmod.Hub({l.id for l in levels})
        lv, bd = export.levels_data(hub, levels), export.build_data(hub, levels)
        self.assertEqual(have_l, export.js_text(lv, "levels.js", "Levels, worlds and the hub: positions are relative to the map anchor (see SPEC.md)."),
                         "data/levels.js is out of date: run `cd parkour-plus && python3 -m gen --worlds %s`" % ",".join(map(str, worlds)))
        self.assertEqual(have_b, export.js_text(bd, "build.js", "Blocks to place: boxes are [paletteIdx, stateIdx, x1, y1, z1, x2, y2, z2], listed bottom-up."),
                         "data/build.js is out of date")


class TestLevelsMakeSense(unittest.TestCase):
    def test_coordinates_in_range(self):
        lo, hi = rules.REL_Y_RANGE
        lv, bd = full_data()
        for st in bd["steps"]:
            self.assertTrue(lo <= st["area"][1] and st["area"][4] <= hi, st["label"])
            for b in st["boxes"]:
                self.assertTrue(lo <= b[3] and b[6] <= hi, "%s: %s" % (st["label"], b))
        for l in lv["levels"]:
            self.assertTrue(lo <= l["bounds"][1] and l["bounds"][4] <= hi, l["name"])
        self.assertTrue(lo <= lv["hub"]["bounds"][1] and lv["hub"]["bounds"][4] <= hi)

    def test_par_is_positive_and_generous(self):
        for l in all_levels():
            d = l.to_dict()
            self.assertGreater(d["par"], 0)
            self.assertLessEqual(d["par"], 400)

    def test_checkpoint_counts(self):
        """A checkpoint pad (gold, 3x3) every 6-10 jumps; at least one per level, never more than the course has room for."""
        for l in all_levels():
            d = l.to_dict()
            jumps = 0
            for i in range(1, len(l.surfaces)):
                a, b = l.surfaces[i - 1], l.surfaces[i]
                if b.via in ("jump", "hop"):
                    jumps += 1
            n = len(d["checkpoints"])
            self.assertGreaterEqual(n, 1, l.name)
            self.assertGreaterEqual(jumps, 6 * n + 3, "%s: only %d jumps for %d checkpoints" % (l.name, jumps, n))
            self.assertLessEqual(jumps, 10 * n + 12, "%s: %d jumps for %d checkpoints (too few checkpoints)" % (l.name, jumps, n))
            for c in d["checkpoints"]:
                self.assertTrue(inside(c["pos"] + c["pos"], c["box"]))
                self.assertGreaterEqual(c["box"][3] - c["box"][0] + 1, 3)
                self.assertGreaterEqual(c["box"][5] - c["box"][2] + 1, 3)

    def test_special_pads(self):
        for l in all_levels():
            grid = l.canvas.raster()
            start, cps, fin = l.specials()
            sx, sz = (start.rect[0] + start.rect[2]) // 2, (start.rect[1] + start.rect[3]) // 2
            self.assertEqual(grid[(sx, int(start.top) - 1, sz)][0], "minecraft:iron_block", l.name)
            fx, fz = (fin.rect[0] + fin.rect[2]) // 2, (fin.rect[1] + fin.rect[3]) // 2
            self.assertEqual(grid[(fx, int(fin.top) - 1, fz)][0], "minecraft:emerald_block", l.name)
            for c in cps:
                cx, cz = (c.rect[0] + c.rect[2]) // 2, (c.rect[1] + c.rect[3]) // 2
                self.assertEqual(grid[(cx, int(c.top) - 1, cz)][0], "minecraft:gold_block", l.name)

    def test_levels_do_not_overlap(self):
        boxes = [(l.id, l.bounds()) for l in all_levels()]
        hb = full_hub().bounds
        boxes.append(("hub", list(hb)))
        for i, (ia, a) in enumerate(boxes):
            for ib, b in boxes[i + 1:]:
                gx = max(a[0] - b[3], b[0] - a[3]) - 1       # clear blocks between the boxes (negative = overlap)
                gz = max(a[2] - b[5], b[2] - a[5]) - 1
                gy = max(a[1] - b[4], b[1] - a[4]) - 1
                self.assertGreaterEqual(max(gx, gz, gy), 24, "%s and %s are closer than 24 blocks" % (ia, ib))

    def test_every_level_is_in_a_box_of_its_own(self):
        for l in all_levels():
            b = l.bounds()
            self.assertLessEqual((b[3] - b[0] + 1), 140)
            self.assertLessEqual((b[5] - b[2] + 1), 140)

    def test_difficulty_rises(self):
        by_world = {}
        for l in all_levels():
            by_world.setdefault(l.world, []).append(l)
        prev_avg = 0
        for w in range(1, 11):
            ds = [l.to_dict()["difficulty"] for l in by_world[w]]
            self.assertEqual(ds, sorted(ds), "difficulty goes up inside World %d" % w)
            self.assertTrue(w <= ds[0] <= w + 1 or w == 10, ds)
            avg = sum(ds) / len(ds)
            self.assertGreater(avg, prev_avg)
            prev_avg = avg
        # the real course gets harder as well: bigger gaps, more jumps, longer par, more checkpoints
        def stat(w, f):
            return sum(f(l) for l in by_world[w]) / 10.0

        def max_gap(l):
            tier = rules.tier_for_world(l.world)
            return max(rules.check_move(a, b, tier, False).gap for a, b in zip(l.surfaces, l.surfaces[1:]) if b.via == "jump")

        def jumps(l):
            return sum(1 for s in l.surfaces if s.via in ("jump", "hop"))

        self.assertLessEqual(stat(1, max_gap), 2 + 1e-9)
        self.assertLessEqual(stat(3, max_gap), 3 + 1e-9)
        self.assertGreater(stat(8, max_gap), stat(1, max_gap))
        self.assertGreater(stat(10, jumps), stat(1, jumps) * 2)
        self.assertGreater(stat(10, lambda l: l.to_dict()["par"]), stat(1, lambda l: l.to_dict()["par"]) * 2)

    def test_world_1_is_easy(self):
        for l in world_levels(1):
            tier = rules.tier_for_world(1)
            for a, b in zip(l.surfaces, l.surfaces[1:]):
                m = rules.check_move(a, b, tier, True)
                self.assertTrue(m.ok, m)
                self.assertLessEqual(m.gap, 2 + 1e-9, "World 1 never needs a gap over 2")
                self.assertLessEqual(m.dy, 1.0)
            self.assertEqual(l.to_dict().get("hazards"), None)
            self.assertLessEqual(l.to_dict()["par"], 120)

    def test_theme_per_world(self):
        want = {1: "nature", 2: "nature", 3: "desert", 4: "frost", 5: "candy", 6: "sky", 7: "nether", 8: "neon", 9: "space", 10: "mix"}
        names_ = {1: "Sunny Meadow", 2: "Whispering Forest", 3: "Sandstone Canyon", 4: "Frost Peaks", 5: "Candy Kingdom",
                  6: "Cloud Islands", 7: "Ember Depths", 8: "Neon Arcade", 9: "Stardust Void", 10: "The Gauntlet"}
        lv, _ = full_data()
        for w in lv["worlds"]:
            self.assertEqual(w["theme"], want[w["id"]])
            self.assertEqual(w["name"], names_[w["id"]])

    def test_hub_layout(self):
        hub = full_hub()
        d = hub.data
        x1, z1, x2, z2 = hub.plaza
        self.assertGreaterEqual(x2 - x1 + 1, 56)
        self.assertGreaterEqual(z2 - z1 + 1, 56)
        sx, sy, sz = d["spawn"]["pos"]
        self.assertEqual(((x1 + x2) // 2, (z1 + z2) // 2), (sx, sz), "spawn is at the centre of the plaza")
        self.assertEqual(len(d["boards"]), 100)


class TestCommandLine(unittest.TestCase):
    def test_parse_worlds(self):
        self.assertEqual(cli.parse_worlds("1"), [1])
        self.assertEqual(cli.parse_worlds("1-3"), [1, 2, 3])
        self.assertEqual(cli.parse_worlds("1,3-4,10"), [1, 3, 4, 10])
        for bad in ("0", "11", "x", ""):
            with self.assertRaises((SystemExit, ValueError)):
                cli.parse_worlds(bad)

    def test_dry_run_writes_nothing(self):
        tmp = tempfile.mkdtemp()
        try:
            out = os.path.join(tmp, "data")
            r = subprocess.run([sys.executable, "-m", "gen", "--worlds", "1", "--dry-run", "--out", out],
                               cwd=ROOT, capture_output=True, text=True, timeout=300)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertFalse(os.path.exists(out))
            self.assertIn("Dry run", r.stdout)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_writes_both_files_for_world_1(self):
        tmp = tempfile.mkdtemp()
        try:
            r = subprocess.run([sys.executable, "-m", "gen", "--worlds", "1", "--out", tmp], cwd=ROOT,
                               capture_output=True, text=True, timeout=300, env=dict(os.environ, PYTHONHASHSEED="7"))
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(os.path.join(tmp, "levels.js"), encoding="utf-8") as f:
                lv = parse_js(f.read())
            with open(os.path.join(tmp, "build.js"), encoding="utf-8") as f:
                bd = parse_js(f.read())
            self.assertEqual(len(lv["levels"]), 10)
            self.assertEqual(len(bd["steps"]), 11)
            self.assertEqual([w["levels"] == [] for w in lv["worlds"]], [False] + [True] * 9)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
