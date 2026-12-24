"""The fire department: the blocks and items (files match), where flames may go, and the plugin side (alarms, shifts, hose,
extinguisher, pay and its daily cap, burning out, cleaning up after a crash, the Fire Truck).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_firedept.py"""
import json
import os
import random
import sys
import time
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
def load(*p):
    return json.load(open(os.path.join(*p), encoding="utf-8"))

sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons, self.controls, self.on_submit = title, content, [], controls or [], on_submit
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
    setattr(form_mod, n, lambda *a, **k: (a, k))
sys.modules["endstone.form"] = form_mod
event_mod = types.ModuleType("endstone.event")
class PIE:
    class Action:
        RIGHT_CLICK_BLOCK = "rcb"
event_mod.PlayerInteractEvent = PIE
sys.modules["endstone.event"] = event_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
ann = types.ModuleType("endstone_galaxylink.announcements")
ann.show_title = lambda *a, **k: None
sys.modules["endstone_galaxylink.announcements"] = ann
from endstone_galaxylink import firedept as F
from endstone_galaxylink import money

# ---------- the files ----------
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
items = load(rp, "textures", "item_texture.json")["texture_data"]
for ident, name, _ in F.FURNITURE + [(F.FLAMES, "Flames", "")]:
    b = load(bp, "blocks", ident.split(":")[1] + ".json")["minecraft:block"]
    ok(b["description"]["identifier"] == ident and f"tile.{ident}.name={name}" in lang, f"{name}: block file and name")
for ident, name in ((F.HOSE, "Fire Hose"), (F.EXTINGUISHER, "Fire Extinguisher")):
    ok(os.path.exists(os.path.join(bp, "items", ident.split(":")[1] + ".json")) and f"item.{ident}.name={name}" in lang, f"{name}: item file and name")
fl = load(bp, "blocks", "flames.json")["minecraft:block"]["components"]
ok(fl["minecraft:collision_box"] is False and "nothing" in fl["minecraft:loot"], "flames: walk through them, they drop nothing")
ok(not any(k in json.dumps(fl) for k in ("on_step", "minecraft:tick", "damage", "minecraft:custom_components")), "flames: nothing that spreads, ticks or hurts")
recipes = os.listdir(os.path.join(bp, "recipes"))
ok("fire_alarm.json" in recipes and not any(k in r for r in recipes for k in ("fire_desk", "gear_locker", "fire_hydrant", "fire_hose", "flames")), "only the Fire Alarm can be crafted")

# ---------- where flames may go ----------
def room(w=8, h=4, door=False):
    """A stone box with air inside, 0..w wide, floor at y=0. Outside is air on grass."""
    g = {}
    for x in range(-12, w + 13):
        for z in range(-12, w + 13):
            g[(x, 0, z)] = "minecraft:grass_block"
            for y in range(1, h + 1):
                edge = (x in (0, w) and 0 <= z <= w) or (z in (0, w) and 0 <= x <= w)
                if edge or (y == h and 0 <= x <= w and 0 <= z <= w):
                    g[(x, y, z)] = "minecraft:stone"
    return g
g = room()
g[(3, 1, 3)] = "minecraft:chest"
g[(5, 1, 5)] = "minecraft:red_carpet"
g[(5, 0, 2)] = "minecraft:water"
at = lambda x, y, z: g.get((x, y, z), "minecraft:air")
cells = F.room_cells(at, (4, 3, 1))
ok(cells and all(at(*c) == "minecraft:air" for c in cells), "flames only go in empty air")
ok(all(0 < c[0] < 8 and 0 < c[2] < 8 for c in cells), "never through a wall")
ok((5, 1, 5) not in cells and (5, 2, 5) not in cells and (5, 1, 2) not in cells and (3, 1, 3) not in cells, "not on a carpet, on water or in a chest's place")
for n in range(1, 9):
    got = F.pick_cells(cells, n, random.Random(n))
    if not (F.MIN_CELLS <= len(got) <= F.MAX_CELLS and len(got) <= len(cells) // 2 and set(got) <= set(cells)):
        ok(False, f"fire size with {n} firefighters")
        break
else:
    ok(len(F.pick_cells(cells, 1)) < len(F.pick_cells(cells, 3)), "a bigger crew gets a bigger fire, never more than half the room")
ok(F.pick_cells(cells[:5], 1) == [], "a room with no space has no fire")
line = F.spray_line(0, 1.5, 0, 0, 0)
ok(line[4][2] > 2 and abs(line[4][0]) < 1e-6 and line[-1][1] < line[0][1], "yaw 0 sprays to +z and the water bends down")
ok(F.spray_line(0, 1.5, 0, 90, 0)[4][0] < -2, "yaw 90 sprays to -x")

# ---------- the plugin side ----------
class Block:
    def __init__(self, dim, x, y, z):
        self.dimension, self.x, self.y, self.z = dim, x, y, z
    @property
    def type(self):
        return self.dimension.g.get((self.x, self.y, self.z), "minecraft:air")
    def set_type(self, t, physics=True):
        self.dimension.g[(self.x, self.y, self.z)] = t
        if t == "minecraft:air":
            del self.dimension.g[(self.x, self.y, self.z)]
class Dim:
    name = "Overworld"
    def __init__(self, grid):
        self.g = grid
    def get_block_at(self, x, y, z):
        return Block(self, x, y, z)
F.area_loaded = lambda *a: True

class Item:
    def __init__(self, t, n=1):
        self.type, self.amount = t, n
sys.modules["endstone_galaxylink.borders"] = types.SimpleNamespace(item_id=lambda i: i.type)
money.make_stacks = lambda t, n: [Item(t, n)]
def give(p, stacks):
    for s in stacks:
        p.inventory.items[p.inventory.first_empty] = s
money.give = give
class Inv:
    def __init__(self):
        self.items, self.held = [None] * 36, 0
    @property
    def first_empty(self):
        return next((i for i, x in enumerate(self.items) if x is None), -1)
    @property
    def item_in_main_hand(self):
        return self.items[self.held]
    def get_item(self, i):
        return self.items[i]
    def set_item(self, i, x):
        self.items[i] = x
    def hold(self, t):
        self.held = next(i for i, x in enumerate(self.items) if x and x.type == t)
class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.unique_id, self.is_op, self.is_sneaking = name, xuid, f"u{xuid}", op, False
        self.location = types.SimpleNamespace(x=4.5, y=1, z=1.5, yaw=0, pitch=0)
        self.dimension, self.inventory, self.msgs, self.tips, self.forms = None, Inv(), [], [], []
    def send_message(self, m): self.msgs.append(m)
    def send_tip(self, m): self.tips.append(m)
    def send_form(self, f): self.forms.append(f)
    def play_sound(self, *a): pass
    def spawn_particle(self, *a): pass
    def has(self, t): return any(x and x.type == t for x in self.inventory.items)
class Eco:
    def __init__(self): self.bal, self.cfg = {}, {}
    def add(self, x, name, c): self.bal[x] = self.bal.get(x, 0) + c
    def charge(self, p, c, what=""):
        if self.bal.get(p.xuid, 0) < c: return False
        self.bal[p.xuid] -= c
        return True
    def get(self, x): return self.bal.get(x, 0)
    def get_config(self, k): return self.cfg.get(k)
    def set_config(self, k, v): self.cfg[k] = json.loads(json.dumps(v))
class Cars:
    def __init__(self):
        self.cars, self.out, self.driving, self.brought = {}, {}, {}, []
    def plate_taken(self, p): return False
    def register(self, xuid, name, model, color, extra=None):
        self.cars[len(self.cars) + 1] = {"xuid": xuid, "name": name, "model": model, "color": color, **(extra or {})}
        return len(self.cars)
    def save_car(self, cid): pass
    def bring(self, p, cid, force=False, at=None):
        self.brought.append((cid, at))
        self.out[cid] = {"x": 0.0, "y": 1.0, "z": 0.0}
    def put_away(self, cid, quiet=False): self.out.pop(cid, None)
    def overworld(self): return None

world = Dim(g)
eco, server = Eco(), types.SimpleNamespace(online_players=[], level=types.SimpleNamespace(dimensions=[world]))
F.alive = lambda plugin, u: next((p for p in server.online_players if p.unique_id == u), None)
passed = set()
trips = {}
def plugin():
    return types.SimpleNamespace(
        economy=eco, server=server, cars=Cars(), logger=types.SimpleNamespace(warning=print),
        school=types.SimpleNamespace(has=lambda x, c: (x, c) in passed), jobs=types.SimpleNamespace(today=lambda: day[0]),
        police=types.SimpleNamespace(is_staff=lambda p: p.is_op, busy=lambda p: False, online=lambda x: next((p for p in server.online_players if p.xuid == x), None)),
        gps=types.SimpleNamespace(trips=trips, go=lambda p, t: trips.__setitem__(p.unique_id, t)))
day = ["2026-12-24"]
ann_p, bob = Player("Ann", "1"), Player("Bob", "2")
for p in (ann_p, bob):
    p.dimension = world
    server.online_players.append(p)
pl = plugin()
fd = F.FireDept(pl)

def place(t, x, y, z, who):
    g[(x, y, z)] = t
    fd.on_place(types.SimpleNamespace(block_placed_state=Block(world, x, y, z), player=who))
def say(p):
    return " ".join(p.msgs[-3:])
place(F.ALARM, 4, 3, 1, bob)
KEY = "Overworld:4:3:1"
ok(KEY in fd.alarms and eco.cfg["fire_alarms"][KEY]["by"] == "2", "placing a Fire Alarm sets it up")
place(F.LOCKER, 1, 1, 1, bob)

fd.start_shift(ann_p)
ok(not fd.duty and "Fire Academy" in say(ann_p), "no shift without the Fire Academy")
ok(not fd.is_firefighter(ann_p), "not a firefighter for the uniform either")
passed.add(("1", "fire"))
before = dict(g)
for _ in range(3):
    fd.next_fire = 1
    fd.tick()
ok(not fd.fires and g == before, "no fires while nobody is on duty")
fd.start_shift(ann_p)
ok(fd.on_duty(ann_p) and ann_p.has(F.HOSE) and fd.is_firefighter(ann_p), "a shift gives the hose")

fd.next_fire = 1
fd.tick()
f = fd.fires.get(KEY)
ok(f and f["cells"] and trips.get("u1", {}).get("label", "").startswith("Fire: "), "a fire starts, with an alert and GPS")
lit = {c for c, t in g.items() if t == F.FLAMES}
ok(lit == set(f["cells"]) and all(before.get(c) is None for c in lit), "flames are only where air was")
ok(set(eco.cfg["fire_left"]) == {F.key_of("Overworld", *c) for c in lit}, "every flame is written down")

def aim(p, c):
    """Stands two blocks from a flame and looks at it."""
    import math
    p.location.x, p.location.y, p.location.z = c[0] + 0.5, 1, c[2] - 1.5 if c[2] > 2 else c[2] + 2.5
    dz = c[2] + 0.5 - p.location.z
    p.location.yaw, p.location.pitch = (0 if dz > 0 else 180), math.degrees(math.atan2(1.1, abs(dz)))
def use(p):
    e = types.SimpleNamespace(item=p.inventory.item_in_main_hand, player=p, has_block=False, is_cancelled=False)
    return fd.on_use(e)
ann_p.inventory.hold(F.HOSE)
c = next(iter(f["cells"]))
aim(ann_p, c)
use(ann_p); fd.spray_tick()
ok("No water" in ann_p.tips[-1] and len(f["cells"]) == len(lit), "no water without a hydrant or truck")
place(F.HYDRANT, 2, 1, 7, bob)
n = len(lit)
for _ in range(400):
    if not f["cells"]:
        break
    aim(ann_p, next(iter(f["cells"])))
    use(ann_p); fd.spray_tick()
want = F.CALL_PAY + F.FLAME_PAY * n
ok(KEY not in fd.fires and eco.bal.get("1") == want, f"the hose puts it out and pays (${want / 100:.0f})")
now_g = {k: v for k, v in g.items() if v not in F.KINDS}
ok(now_g == {k: v for k, v in before.items() if v not in F.KINDS}, "the room is exactly as it was")
ok(not fd.left and not trips, "nothing left written down, GPS off")
ok(fd.ready() == [], "the same building rests before its next fire")

fd.pay["1"]["today"] = F.DAY_CAP - 500
f = fd.start_fire(KEY); fd.tick()
for c in list(f["cells"]):
    fd.douse(f, c, ann_p)
fd.finish(f, "out")
ok(eco.bal["1"] == want + 500 and fd.earned_today("1") == F.DAY_CAP, "pay stops at the daily cap")
day[0] = "2026-12-25"
ok(fd.earned_today("1") == 0, "a new day starts from zero")
f = fd.start_fire(KEY, drill=True); fd.tick()
for c in list(f["cells"]):
    fd.douse(f, c, ann_p)
fd.finish(f, "out")
ok(eco.bal["1"] == want + 500 and "Practice fire out" in say(ann_p), "practice fires don't pay")

# someone off duty with an extinguisher
give(bob, [Item(F.EXTINGUISHER, 2)])
bob.inventory.hold(F.EXTINGUISHER)
f = fd.start_fire(KEY); fd.tick()
k = len(f["cells"])
aim(bob, next(iter(f["cells"])))
use(bob)
ok(len(f["cells"]) < k and bob.inventory.item_in_main_hand.amount == 1, "an extinguisher puts out what's in front and is used up")
fd.last_tap.clear()
for c in list(f["cells"]):
    fd.douse(f, c, bob)
fd.finish(f, "out")
ok(eco.bal.get("2", 0) == 0, "helping while off duty isn't paid")

# a block put over a flame, burning out, and the last firefighter leaving
f = fd.start_fire(KEY); fd.tick()
c = next(iter(f["cells"]))
g[c] = "minecraft:oak_planks"
fd.tick()
ok(c not in f["cells"] and g[c] == "minecraft:oak_planks", "a block placed over a flame stays")
f["at"] = 0
fd.tick()
ok(not fd.fires and F.FLAMES not in g.values() and g.pop(c) == "minecraft:oak_planks", "a fire nobody comes for goes out")
f = fd.start_fire(KEY); fd.tick()
fd.on_quit(ann_p)
ok(not fd.fires and F.FLAMES not in g.values() and not ann_p.has(F.HOSE), "when the last firefighter leaves, the fire and the hose go")

# a crash: flames in the world, only the written list knows them
fd.start_shift(ann_p)
f = fd.start_fire(KEY); fd.tick()
ok(F.FLAMES in g.values(), "burning when the server crashes")
fd = F.FireDept(pl)
fd.on_join(ann_p)
for _ in range(3):
    fd.tick()
ok(F.FLAMES not in g.values() and not eco.cfg["fire_left"] and not ann_p.has(F.HOSE), "after a restart the leftover flames and hose are cleaned up")

# the truck
ann_p.location.x, ann_p.location.z = 1.5, 2.5
fd.start_shift(ann_p)
fd.call_truck(ann_p)
cid = pl.cars.brought[-1][0]
ok(pl.cars.cars[cid]["dept"] == "fire" and pl.cars.cars[cid]["model"] == F.TRUCK_MODEL and pl.cars.cars[cid]["plate"] == "FIRE 1", "calling the truck makes the department's Fire Truck")
fd.places = {k: v for k, v in fd.places.items() if v != "hydrant"}
ok(fd.water_source(ann_p) == ("truck", cid), "the truck feeds the hose")
fd.water[cid] = 0
ok(fd.water_source(ann_p) is None, "an empty tank doesn't")
fd.call_truck(ann_p)
ok(len(pl.cars.brought) == 1 and "already here" in say(ann_p), "one truck at a time in the same spot")
pl.cars.cars[cid]["broken"] = {"at": 1}
fd.on_truck_crash(cid)
fd.call_truck(ann_p)
ok(pl.cars.brought[-1][0] != cid, "after a crash you can call the other truck right away")
fd.end_shift(ann_p)
ok(not pl.cars.out, "the trucks go home when nobody is on duty")

# the alarm's off switch, and taking it down
fd.start_shift(ann_p)
fd.alarms[KEY]["last"] = 0
ok(fd.ready() == [KEY], "a rested building is ready again")
fd.alarms[KEY]["off"] = True
ok(fd.ready() == [], "an alarm that's switched off has no fires")
f = fd.start_fire(KEY); fd.tick()
fd.on_break(types.SimpleNamespace(block=Block(world, 4, 3, 1)))
ok(KEY not in fd.alarms and F.FLAMES not in g.values(), "breaking the alarm ends its fire")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
