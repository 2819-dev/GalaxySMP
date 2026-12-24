"""Winter event: the season and gift days, every gift is real (items, packs, keys), a gift is given once a day,
the Winter Furniture blocks exist in both packs with no crafting recipe, and the Frost Fort arena fits in PvP.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_winter.py"""
import datetime
import json
import os
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

# ---------- stand-ins: Endstone forms, and the package without its plugin (which needs the real Endstone) ----------
src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons = title, content, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, icon, on_click))
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: None)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import winter as W
from endstone_galaxylink import money
from endstone_galaxylink import pvp_arenas as A
from endstone_galaxylink.packs import PACKS

# ---------- the season ----------
D = datetime.date
ok(W.in_season(D(2026, 12, 1)) and W.in_season(D(2026, 12, 21)) and W.in_season(D(2027, 1, 6)), "on from 1 December to 6 January")
ok(not W.in_season(D(2026, 11, 30)) and not W.in_season(D(2027, 1, 7)) and not W.in_season(D(2026, 7, 4)), "off the rest of the year")
ok(W.gift_day(D(2026, 12, 21)) == 21 and W.gift_day(D(2026, 12, 31)) == 31, "gift days are the December dates")
ok(W.gift_day(D(2027, 1, 2)) is None and W.gift_day(D(2026, 11, 30)) is None, "no gifts in January or November")

# ---------- every gift is real ----------
ok(sorted(W.GIFTS) == list(range(1, 32)), "a gift for every day, 1 to 31")
block_ids = {json.load(open(os.path.join(bp, "blocks", f)))["minecraft:block"]["description"]["identifier"]
             for f in os.listdir(os.path.join(bp, "blocks"))}
bad = []
for day, g in W.GIFTS.items():
    if not any(g.get(k) for k in ("cents", "items", "packs", "keys")):
        bad.append((day, "empty"))
    for item, n in g.get("items", []):
        if item.startswith("galaxysmp:") and item not in block_ids:
            bad.append((day, item))
        if not (1 <= n <= 64):
            bad.append((day, item, n))
    bad += [(day, p) for p in g.get("packs", {}) if p not in PACKS]
    bad += [(day, k) for k in g.get("keys", {}) if k not in W.KEY_NAMES]
ok(not bad, f"gifts use real items, packs and keys {bad}")
ok(all(i in block_ids for i in W.FURNITURE), "every Winter Shop item is a block in the behavior pack")
ok("Fireplace" in W.describe(W.GIFTS[25]) and "Galaxy key" in W.describe(W.GIFTS[25]), "Christmas is a big one: " + W.describe(W.GIFTS[25]))
ok(any("galaxysmp:decorated_tree" == i for i, _ in W.GIFTS[24]["items"]), "a Decorated Tree on Christmas Eve")

# ---------- the furniture blocks: both packs, no recipe (limited) ----------
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
for key in ("fireplace", "decorated_tree", "gift_box", "snow_globe"):
    b = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    geo_name = b["components"]["minecraft:geometry"]
    geo = json.load(open(os.path.join(rp, "models", "blocks", f"galaxysmp_{key}.geo.json")))["minecraft:geometry"][0]
    ok(geo["description"]["identifier"] == geo_name, f"{key}: geometry matches")
    ok(f"galaxysmp_{key}" in terrain and os.path.exists(os.path.join(rp, "textures", "blocks", f"galaxysmp_{key}.png")), f"{key}: texture")
    ok(f"tile.galaxysmp:{key}.name=" in lang, f"{key}: name in en_US.lang")
    ok(not os.path.exists(os.path.join(bp, "recipes", f"{key}.json")), f"{key}: no crafting recipe (limited)")
    lo = [min(c["origin"][i] for c in geo["bones"][0]["cubes"]) for i in range(3)]
    hi = [max(c["origin"][i] + c["size"][i] for c in geo["bones"][0]["cubes"]) for i in range(3)]
    ok(all(h - l <= 30 for l, h in zip(lo, hi)) and hi[1] <= 30 and lo[1] >= 0, f"{key}: inside the 30-pixel block limit {lo} {hi}")
    box = b["components"]["minecraft:collision_box"]
    ok(box["size"][1] + box["origin"][1] <= 16, f"{key}: collision box no taller than a block")

# ---------- giving a gift once ----------
class Stack:
    def __init__(self, item, n):
        self.type, self.amount = item, n
money.make_stacks = lambda item, n: [Stack(item, n)]
given = []
money.give = lambda player, stacks: given.extend(stacks)

class Prog:
    def __init__(self):
        self.s, self.keys = {}, []
    def today(self):
        return D(2026, 12, 25)
    def stats(self, p):
        return self.s
    def touch(self, p): pass
    def save(self): pass
    def add_keys(self, xuid, name, kind, n):
        self.keys.append((kind, n))

class Eco:
    def __init__(self):
        self.cfg, self.bal = {}, {"1": 0}
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = v
    def credit(self, p, c):
        self.bal[p.xuid] += c
    def get(self, x):
        return self.bal[x]
    def charge(self, p, c):
        if self.bal[p.xuid] < c:
            return False
        self.bal[p.xuid] -= c
        return True

class Packs:
    def __init__(self):
        self.got = []
    def give(self, x, packs):
        self.got.append(packs)

class Player:
    xuid, name, is_op = "1", "Steve", False
    def __init__(self):
        self.msgs, self.forms = [], []
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)

plugin = types.SimpleNamespace(progress=Prog(), economy=None, packs=Packs(), logger=types.SimpleNamespace(warning=print), server=None)
plugin.economy = Eco()
w = W.Winter(plugin)
p = Player()
w.on_join(p)
ok(plugin.economy.bal["1"] == 25000 and ("galaxy", 1) in plugin.progress.keys, "Christmas gift: money and a Galaxy key")
ok({s.type for s in given} == {"galaxysmp:fireplace", "galaxysmp:snow_globe"}, "...and the Fireplace and Snow Globe")
ok(25 in w.opened(p) and any("day 25" in m for m in p.msgs), "the day is marked opened and the player is told")
w.on_join(p)
ok(plugin.economy.bal["1"] == 25000 and len(given) == 2, "joining again the same day gives nothing more")
plugin.economy.cfg[W.CONFIG] = "off"
p2 = Player(); p2.xuid = "1"
plugin.progress.s = {}
w.on_join(p2)
ok(not p2.msgs, "switched off: no gift")
plugin.economy.cfg[W.CONFIG] = None
w.menu(p2)
f = p2.forms[-1]
ok("calendar" in f.content and " 25★" in f.content.replace("§e§l", "").replace("§r", ""), "the menu shows the calendar with today starred")
ok(any("Open today's gift" in b[0] for b in f.buttons), "...and a button to open today's gift when it isn't yet")
plugin.economy.bal["1"] = 20000
w.buy(p2, "galaxysmp:gift_box")
ok(plugin.economy.bal["1"] == 5000 and given[-1].type == "galaxysmp:gift_box", "the Winter Shop sells a Gift Box")
w.buy(p2, "galaxysmp:fireplace")
ok(plugin.economy.bal["1"] == 5000 and any("You need" in m for m in p2.msgs), "...and refuses when you can't afford it")

# ---------- the Frost Fort ----------
a = A.BY_ID.get("ffa_snowball")
ok(a is not None and a["extra"] and a["kits"] == ["snowball"], "the Frost Fort is an extra free-for-all arena")
x1, z1, x2, z2 = A.bounds(a, 2)
clash = [b["id"] for b in A.ARENAS if b is not a and not (A.bounds(b, 2)[2] < x1 or x2 < A.bounds(b, 2)[0] or A.bounds(b, 2)[3] < z1 or z2 < A.bounds(b, 2)[1])]
ok(not clash, f"it doesn't overlap another arena {clash}")
ok(A.in_zone(x1, z1) and A.in_zone(x2, z2), "it's inside the PvP area")
cmds = A.commands(a)
ok(len(cmds) > 20 and any("minecraft:snow" in c for c in cmds) and A.probe(a).endswith(A.SEA), f"it builds ({len(cmds)} commands)")
spawn_blocked = [s for s in a["spawns"] if any(f"fill {int(a['cx'] + s[0])} {A.Y + 1} {int(a['cz'] + s[2])}" in c for c in cmds)]
ok(not spawn_blocked, "no snow wall on a spawn point")

class B(A.ArenaBuilder):
    def __init__(self, done):
        self.d = done
    def done_ids(self):
        return set(self.d)
need = [x["id"] for x in A.ARENAS if not x.get("extra")]
ok(B(need).ready() and not B(need).all_built(), "PvP stays open while the Frost Fort is still being built")
ok(B(need + ["ffa_snowball"]).all_built(), "...and it counts as built once it's done")
ok(B(need).progress() == (len(need), len(need)), "the build progress only counts the arenas PvP needs")

print("\n" + ("ALL PASSED" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
