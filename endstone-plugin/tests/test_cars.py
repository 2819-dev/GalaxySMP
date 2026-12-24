"""Cars and the DMV: the add-on car (every model and colour can be summoned, no recipe or spawn egg, files match), and the
plugin side (licenses, buying, plates, keys, who may drive, the engine, strays removed).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_cars.py"""
import json
import os
import sqlite3
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons, self.on_submit = title, content, [], on_submit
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
from endstone_galaxylink import cars as C

# ---------- the add-on ----------
ent = json.load(open(os.path.join(bp, "entities", "car.json")))["minecraft:entity"]
desc = ent["description"]
ok(desc["identifier"] == C.CAR and desc["is_spawnable"] is False and desc["is_summonable"] is True, "summonable, but no spawn egg")
ok(not any(f == "car.json" or f.startswith("car_") for f in os.listdir(os.path.join(bp, "recipes"))), "no crafting recipe for cars")
props = desc["properties"]
ok(props["galaxysmp:model"]["range"] == [0, len(C.MODELS) - 1] and props["galaxysmp:color"]["range"] == [0, len(C.COLORS) - 1],
   "model and colour properties match the DMV's lists")
missing = [f"galaxysmp:spawn_{m}_{c}" for m in range(len(C.MODELS)) for c in range(len(C.COLORS)) if f"galaxysmp:spawn_{m}_{c}" not in ent["events"]]
ok(not missing, f"a spawn event for every model and colour {missing[:3]}")
ok(all(f"galaxysmp:paint_{c}" in ent["events"] for c in range(len(C.COLORS))), "a repaint event for every colour")
for e in ("galaxysmp:engine_on", "galaxysmp:engine_off", "galaxysmp:despawn", "galaxysmp:now_empty", "galaxysmp:now_taken"):
    ok(e in ent["events"], f"event {e}")
groups = ent["component_groups"]
def groups_used(ev):
    out = set()
    def walk(x):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("add", "remove"):
                    out.update(v.get("component_groups", []))
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(ev)
    return out
used = set().union(*(groups_used(e) for e in ent["events"].values()))
ok(used <= set(groups), f"every event's component groups exist {used - set(groups)}")
ok(groups["galaxysmp:engine_off"]["minecraft:movement"]["value"] == 0, "engine off: the car can't move")
ok(all(groups[f"galaxysmp:engine_{n}_0"]["minecraft:movement"]["value"] > 0.1 for n in ("golf_cart", "sedan", "sports", "pickup", "box_truck", "semi")),
   "engine on: faster than walking")
ok(all(groups[f"galaxysmp:engine_{n}_{t + 1}"]["minecraft:movement"]["value"] > groups[f"galaxysmp:engine_{n}_{t}"]["minecraft:movement"]["value"]
       for n in ("golf_cart", "sedan", "sports", "pickup", "box_truck", "semi") for t in range(3)), "every engine stage is faster")
ok(len(C.MODELS) == len(C.CARGO_STACKS) == len(C.BLOCKS_PER_PCT) == 7 and C.NOT_SOLD == {6}, "trucks: Box Truck, Semi Truck and the Fire Truck (never sold)")
ok("minecraft:jump.static" not in ent["components"], "cars don't hop")
ok(all(f"galaxysmp:tune_{t}" in ent["events"] for t in range(len(C.TUNE_NAMES))), "a tune event for every stage")
ok(props["galaxysmp:tune"]["range"] == [0, len(C.TUNE_NAMES) - 1], "tune property covers every stage")
horn = json.load(open(os.path.join(bp, "items", "car_horn.json")))["minecraft:item"]
ok(horn["description"]["identifier"] == C.HORN_ITEM, "the Car Horn item exists")
ok(os.path.exists(os.path.join(bp, "blocks", "tuning_station.json")), "the Tuning Station block exists")
for m, name in enumerate(("golf_cart", "sedan", "sports", "pickup", "box_truck", "semi")):
    ride = groups[f"galaxysmp:seats_{name}"]["minecraft:rideable"]
    ok(ride["seat_count"] == C.MODELS[m][2] == len(ride["seats"]) and ride["controlling_seat"] == 0, f"{name}: {ride['seat_count']} seats, first one drives")
comp = ent["components"]
ok(comp["minecraft:damage_sensor"]["triggers"][0]["deals_damage"] == "no", "cars can't be hurt")
ok("minecraft:input_ground_controlled" in comp, "the driver steers")
client = json.load(open(os.path.join(rp, "entity", "car.entity.json")))["minecraft:client_entity"]["description"]
rc = json.load(open(os.path.join(rp, "render_controllers", "car.render_controllers.json")))["render_controllers"]["controller.render.galaxysmp_car"]
ok(len(rc["arrays"]["textures"]["Array.skin"]) == len(C.MODELS) * len(C.COLORS), "a texture for every model and colour")
for t, path in client["textures"].items():
    ok(os.path.exists(os.path.join(rp, path + ".png")), f"texture {t}") if t.endswith("_0") else None
ok(all(os.path.exists(os.path.join(rp, p + ".png")) for p in client["textures"].values()), "every texture file exists")
geos = {}
for f in os.listdir(os.path.join(rp, "models", "entity")):
    if f.startswith("galaxysmp_car_"):
        g = json.load(open(os.path.join(rp, "models", "entity", f)))["minecraft:geometry"][0]
        geos[g["description"]["identifier"]] = g
ok(set(client["geometry"].values()) <= set(geos), "every geometry exists")
for ident, g in geos.items():
    bones = {b["name"] for b in g["bones"]}
    ok({"body", "wheel_fl", "wheel_fr", "wheel_bl", "wheel_br"} <= bones, f"{ident}: wheel bones for the spin animation")
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
ok("entity.galaxysmp:car.name=" in lang, "car name in en_US.lang")
ui_tex = os.path.join(rp, "textures", "ui")
ok(all(os.path.exists(os.path.join(ui_tex, f"gsmp_mi_{n}.png")) for n in ("car", "license", "key")), "menu icons exist")

# ---------- plates ----------
import random
rng = random.Random(1)
p = C.random_plate(rng)
ok(len(p) == 7 and p[3] == " " and not set(p[:3]) & set("IOQ"), f"plates look like ABC 123 ({p})")
ok(C.clean_plate(" galaxy1 ") == "GALAXY1" and C.clean_plate("a") is None and C.clean_plate("TOO LONG1") is None
   and C.clean_plate("HI!") is None, "custom plates: 2-7 letters and numbers")
dx, dz = C.forward(0, 3)
ok(abs(dx) < 1e-9 and abs(dz - 3) < 1e-9, "yaw 0 faces +z")

# ---------- the plugin side, with stand-ins ----------
class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal = {}
    def get(self, x):
        return self.bal.get(str(x), 0)
    def charge(self, p, c):
        if p.is_op:
            return True
        if self.get(p.xuid) < c:
            return False
        self.bal[str(p.xuid)] -= c
        return True
    def credit(self, p, c):
        self.bal[str(p.xuid)] = self.get(p.xuid) + c
    def add(self, x, name, c):
        self.bal[str(x)] = self.get(x) + c
    def take(self, x, c):
        if self.get(x) < c:
            return False
        self.bal[str(x)] -= c
        return True
    def get_config(self, k):
        return getattr(self, "cfg", {}).get(k)
    def set_config(self, k, v):
        self.cfg = getattr(self, "cfg", {}); self.cfg[k] = v

class Sched:
    def __init__(self):
        self.tasks = []
    def run_task(self, plugin, fn, delay=0, period=None):
        self.tasks.append(fn)
    def run(self):
        while self.tasks:
            self.tasks.pop(0)()

class Loc:
    def __init__(self, x, y, z, yaw=0.0):
        self.x, self.y, self.z, self.yaw = x, y, z, yaw

class Dim:
    name = "Overworld"
    def __init__(self):
        self.actors = []
        self.solid = set()
        self.water = set()
    def get_block_at(self, x, y, z):
        return types.SimpleNamespace(type="minecraft:stone" if (x, z) in self.solid else "minecraft:water" if (x, z) in self.water else "minecraft:air")

class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.is_op, self.is_sneaking = name, xuid, op, False
        self.unique_id = "u" + xuid
        self.msgs, self.forms = [], []
        self.location, self.dimension = Loc(0, 64, 0), DIM
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)
    def send_tip(self, m):
        self.msgs.append(m)

class Actor:
    def __init__(self, aid):
        self.id, self.type, self.scoreboard_tags, self.name_tag, self.is_valid = aid, C.CAR, [], "", True
        self.location, self.dimension = Loc(0, 64, 3), DIM
    def add_scoreboard_tag(self, t):
        self.scoreboard_tags.append(t)
    def remove(self):
        DIM.actors.remove(self)

DIM = Dim()
commands = []
class Server:
    def __init__(self):
        self.scheduler = Sched()
        self.online_players = []
        self.level = types.SimpleNamespace(dimensions=[DIM])
        self.command_sender = None
    def dispatch_command(self, sender, line):
        commands.append(line)
        if " summon " in line and plugin.cars.expecting is not None:
            a = Actor(1000 + len(commands))
            DIM.actors.append(a)
            plugin.cars.on_spawn(types.SimpleNamespace(actor=a))
        return True

plugin = types.SimpleNamespace(server=Server(), economy=Eco(), logger=types.SimpleNamespace(warning=print))
plugin.npcs = types.SimpleNamespace(npcs={1: {"actions": ["dmv"], "dim": "Overworld", "x": 5, "z": 5}})
plugin.cars = cars = C.Cars(plugin)
safety = types.ModuleType("endstone_galaxylink.safety")
safety.run_cmd = lambda pl, line, quiet=False: pl.server.dispatch_command(None, line)
def find_actor(pl, aid, dim=None):
    return next((a for a in DIM.actors if a.id == aid), None)
safety.find_actor = find_actor
safety.later = lambda pl, p, fn, d: fn(p)
safety.alive = lambda pl, uid: None
sys.modules["endstone_galaxylink.safety"] = safety

alex, sam, kim = Player("Alex", "1"), Player("Sam", "2"), Player("Kim", "3")
plugin.server.online_players = [alex, sam, kim]
plugin.economy.bal = {"1": 10_000_000, "2": 200_000, "3": 0}

ok(cars.at_dmv(alex), "near the DMV desk")
far = Player("Far", "9"); far.location = Loc(100, 64, 100)
ok(not cars.at_dmv(far), "far from the DMV desk")
cars.dmv_command(far, [])
ok(not far.forms and "Visit the DMV" in far.msgs[-1], "/dmv away from the desk points you to the DMV")

cars.buy(alex, 1, 3)
mine = cars.mine("1")
ok(len(mine) == 1 and cars.cars[mine[0]]["model"] == 1 and cars.cars[mine[0]]["color"] == 3, "bought a White Sedan")
ok(plugin.economy.get("1") == 10_000_000 - C.MODELS[1][1], "paid the Sedan's price")
cid = mine[0]
cars.buy(kim, 0, 0)
ok(not cars.mine("3") and "You need" in kim.msgs[-1], "can't buy without the money")
for _ in range(3):
    cars.buy(alex, 0, 1)
ok(len(cars.mine("1")) == C.MAX_CARS, f"at most {C.MAX_CARS} cars")

# bring it out
cars.bring(alex, cid)
plugin.server.scheduler.run()
ok(cid in cars.out and any(f"spawn_1_3" in c for c in commands), "brought out with the right model and colour")
car_actor = DIM.actors[-1]
ok(f"gsmp_car_{cid}" in car_actor.scoreboard_tags and cars.cars[cid]["plate"] in car_actor.name_tag, "tagged and shows its plate")

def tap(player, actor, sneaking=False):
    player.is_sneaking = sneaking
    ev = types.SimpleNamespace(actor=actor, player=player, is_cancelled=False)
    handled = cars.on_interact_actor(ev)
    return handled, ev.is_cancelled

h, cancelled = tap(alex, car_actor)
ok(h and cancelled and "license" in alex.msgs[-1], "no license: can't drive your own car")
plugin.govrecords = types.SimpleNamespace(needs_id=lambda x: True, number=lambda x: None, make_id=lambda p, then=None: None)
cars.dmv(alex)
cars.id_page(alex)
bal = plugin.economy.get("1")
cars.issue_license(alex)
ok(not cars.can_drive(alex) and plugin.economy.get("1") == bal and "ID first" in alex.msgs[-1], "no license without an ID, and nothing is charged")
plugin.govrecords.needs_id, plugin.govrecords.number = lambda x: False, lambda x: "ID-ABC234"
cars.dmv(alex)
cars.id_page(alex)
cars.license_page(alex)
before = plugin.economy.get("1")
cars.issue_license(alex)
ok(cars.can_drive(alex) and cars.license("1")["number"].startswith("GS-"), "license issued")
ok(plugin.economy.get("1") == before - C.LICENSE_FEE, "license fee paid")
commands.clear()
h, cancelled = tap(alex, car_actor)
plugin.server.scheduler.run()
ok(h and not cancelled and cars.driving.get(cid) == "1", "licensed owner gets in and drives")
ok(any("galaxysmp:engine_on" in c and f"gsmp_car_{cid}" in c for c in commands), "engine turned on for that car")

h, cancelled = tap(sam, car_actor)
ok(cancelled and "locked" in sam.msgs[-1], "locked: strangers can't get in")
cars.toggle_lock(alex, cid)
h, cancelled = tap(sam, car_actor)
ok(not cancelled, "unlocked: anyone can ride along (driver already in)")

# a second car of Alex's: Sam with a key but no license can't drive
cars.recent.clear()
car_actor.scoreboard_tags.remove("gsmp_car_taken") if "gsmp_car_taken" in car_actor.scoreboard_tags else None
cars.driving.clear()
h, cancelled = tap(sam, car_actor)
ok(cancelled and "Only the owner" in sam.msgs[-1], "no key: can't take the driver's seat")
cars.cars[cid]["keys"]["2"] = "Sam"
h, cancelled = tap(sam, car_actor)
ok(cancelled and "license" in sam.msgs[-1], "a key but no license: can't drive")
plugin.economy.bal["2"] = 200_000
cars.issue_license(sam)
h, cancelled = tap(sam, car_actor)
ok(not cancelled and cars.driving.get(cid) == "2", "a key and a license: drives")
car_actor.scoreboard_tags.append("gsmp_car_taken")
h, cancelled = tap(kim, car_actor)
ok(not cancelled, "someone already driving: you get a passenger seat")

# staff suspends Sam: engine off
commands.clear()
cars.set_license(alex if False else Player("Mod", "99", op=True), "Sam", "suspend")
ok(cars.license("2")["status"] == "suspended" and "2" not in cars.driving.values(), "suspended: engine off, can't drive")
ok(any("engine_off" in c for c in commands), "engine_off sent")

# owner crouch-taps: their car page
alex.forms.clear()
h, cancelled = tap(alex, car_actor, sneaking=True)
ok(cancelled and alex.forms and "Sedan" in alex.forms[-1].title, "crouch + tap your car: its page")

# strays: a car nobody brought out is removed
stray = Actor(5)
DIM.actors.append(stray)
cars.ticks = 19
cars.tick()
plugin.server.scheduler.run()
ok(stray not in DIM.actors and car_actor in DIM.actors, "a stray car is removed, the real one stays")

# custom plate, repaint, sell
cars.set_plate(alex, cid, "galaxy1")
ok(cars.cars[cid]["plate"] == "GALAXY1", "custom plate set")
other = cars.mine("1")[1]
cars.set_plate(alex, other, "GALAXY 1")
ok(cars.cars[other]["plate"] != "GALAXY 1", "plates are unique (spaces don't count)")
commands.clear()
cars.repaint(alex, cid, 7)
ok(cars.cars[cid]["color"] == 7 and any("galaxysmp:paint_7" in c for c in commands), "repainted (the car outside too)")
before = plugin.economy.get("1")
cars.sell(alex, cid)
ok(cid not in cars.cars and plugin.economy.get("1") == before + C.MODELS[1][1] // 2, "sold back for half")
ok(cid not in cars.out, "a sold car leaves the world")

# put away on quit
c2 = cars.mine("1")[0]
cars.last_out.clear()
cars.bring(alex, c2)
plugin.server.scheduler.run()
ok(c2 in cars.out, "brought out another")
cars.on_quit(alex)
ok(c2 not in cars.out, "put away when the owner logs off")

# ---------- fuel, crashes, insurance ----------
ok(C.is_crash(9.0, 0.2, True) and not C.is_crash(9.0, 0.2, False) and not C.is_crash(3.0, 0.0, True), "a crash is a sudden stop into a block")
ok(abs(C.burn(1, 45) - 1.0) < 1e-9, "a Sedan uses 1% per 45 blocks")
alex.forms.clear(); cars.last_out.clear()
cars.bring(alex, c2)
plugin.server.scheduler.run()
cars.cars[c2]["xuid"] = "1"
a2 = DIM.actors[-1]
car2 = cars.cars[c2]
ok(C.fuel_of(car2) == 100, "a new car has a full tank")
cars.driving[c2] = "1"
cars.recent[c2] = 0
def drive_to(x, z):
    a2.location = Loc(x, 64, z)
    alex.location = Loc(x, 64, z)      # the driver sits in it
    cars.ticks = 1
    cars.tick()
drive_to(0, 3); drive_to(0, 8); drive_to(0, 13)    # 10 blocks a second
ok(C.fuel_of(car2) < 100, f"driving uses fuel ({C.fuel_of(car2):.2f}%)")
DIM.solid.add((0, 15))
drive_to(0, 13.2)                                    # stopped on purpose a little before a wall
ok(not car2.get("broken"), "parking near a wall isn't a crash")
DIM.solid.discard((0, 15))
drive_to(0, 13.2); drive_to(0, 8.2); drive_to(0, 3.2); drive_to(0, 8.2); drive_to(0, 13.2)
DIM.solid.add((0, 14))
commands.clear()
drive_to(0, 13.3)                                    # stopped dead with stone in front
ok(car2.get("broken") and c2 not in cars.driving and any("engine_off" in c for c in commands), "crashed: broken, engine off")
h, cancelled = tap(alex, a2)
ok(cancelled and "won't start" in alex.msgs[-1], "a crashed car won't start")
cars.put_away(c2, player=alex)
ok(c2 in cars.out, "a crashed car can't just be put away")
# insurance from a company
boss = Player("Boss", "7")
plugin.server.online_players.append(boss)
plugin.economy.bal["7"] = 1_000_000
cars.save_plan({"id": "42", "company": 42, "name": "Acme Insurance", "owner": "7", "owner_name": "Boss", "weekly": 30000, "cover": 75, "open": True})
before = plugin.economy.get("7")
cars.insure(alex, c2, "42")
ok(cars.policy(car2)[0]["name"] == "Acme Insurance" and plugin.economy.get("7") == before + 30000, "insured; the premium goes to the insurer")
before_a, before_b = plugin.economy.get("1"), plugin.economy.get("7")
cars.tow(alex, c2)
ok(car2.get("at_dmv") and c2 not in cars.out, "towed to the DMV")
ok(plugin.economy.get("1") == before_a - C.TOW_FEE // 4 and plugin.economy.get("7") == before_b - C.TOW_FEE * 3 // 4, "insurance paid 75% of the tow")
cost = C.repair_cost(car2)
before_a = plugin.economy.get("1")
cars.repair(alex, c2)
ok(not car2.get("broken") and plugin.economy.get("1") == before_a - (cost - cost * 75 // 100), "repaired; the owner paid 25%")
# billing: a lapsed week renews
car2["insurance"]["paid_until"] = 0
cars.bill_insurance()
ok(car2["insurance"]["paid_until"] > 0 and cars.policy(car2)[0] is not None, "insurance renews weekly")
plugin.economy.bal["1"] = 0
car2["insurance"]["paid_until"] = 0
cars.bill_insurance()
ok("insurance" not in car2, "no money: the policy ends")
plugin.economy.bal["1"] = 5_000_000
# server plan always on sale
ok(cars.all_plans()[0]["name"] == "Galaxy Insurance", "Galaxy Insurance is always sold")
# emergency fuel
car2["fuel"] = 0
cars.emergency_fuel(alex, c2)
ok(C.fuel_of(car2) == C.EMERGENCY_PCT, "emergency fuel adds 10%")

# ---------- gas stations ----------
from endstone_galaxylink import fuel as F
plugin.plots = types.SimpleNamespace()
plugin.fuel = st = F.Fuel(plugin)
ok(F.sale_split(400, 10) == (4000, 3500), "a station keeps its price minus the wholesale cost")
regs = types.ModuleType("endstone_galaxylink.registers")
regs.may_own = lambda pl, p, plot: plot is not None and plot.get("owner") == str(p.xuid)
regs.still_valid = lambda r, plot: plot is not None and plot.get("owner") == r["owner"]
sys.modules["endstone_galaxylink.registers"] = regs
plot = {"id": 3, "owner": "7"}
st.pumps["Overworld:2:64:2"] = {"name": "Boss Gas", "price": 500, "owner": "7", "owner_name": "Boss", "plot": 3, "sold": 0, "profit": 0}
cars.last_out.clear()
cars.bring(alex, c2)
plugin.server.scheduler.run()
cars.out[c2].update({"x": 3, "y": 64, "z": 4})
where = ("Overworld", 2, 64, 2)
ok(st.nearby_cars(alex, where) == [c2], "a parked car by the pump can fill up")
before_a, before_b = plugin.economy.get("1"), plugin.economy.get("7")
st.fill(alex, "Overworld:2:64:2", c2, 50, where)
ok(C.fuel_of(car2) == 60 and plugin.economy.get("1") == before_a - 25000, "filled 50% for $250")
ok(plugin.economy.get("7") == before_b + 50 * (500 - F.WHOLESALE), "the owner gets the profit")
cars.out[c2].update({"x": 40, "z": 40})
st.fill(alex, "Overworld:2:64:2", c2, 10, where)
ok(C.fuel_of(car2) == 60, "too far from the pump: no fuel")
boss.forms.clear()
st.tap(boss, "Overworld:2:64:2", plot, where)
ok(boss.forms and any("Station settings" in b[0] for b in boss.forms[-1].buttons), "the owner sees the station settings")
st.tap(sam, "Overworld:2:64:2", {"id": 3, "owner": "9"}, where)
ok("Overworld:2:64:2" not in st.pumps, "the plot changed hands: the station starts over")

# saved
again = C.Cars(plugin)
ok(len(again.cars) == len(cars.cars) and again.license("1") is not None, "cars and licenses are saved")
ok(cars.profile_lines("1") and "My Cars" in cars.profile_lines("1")[0], "profile shows My Cars")

# ---------- special paints only at tuning shops ----------
kim.forms.clear()
cars.pick_color(kim, 0)
ok(len(kim.forms[-1].buttons) == C.BASIC_COLORS + 1, "the DMV only sells the basic colours")

# ---------- the horn ----------
class Item:
    def __init__(self, t):
        self.type = t
cars.driving[c2] = "1"
commands.clear()
ok(cars.on_use(types.SimpleNamespace(item=Item(C.HORN_ITEM), player=alex)) and any("playsound note.didgeridoo" in c for c in commands),
   "the horn honks the car you drive")
ok(not cars.on_use(types.SimpleNamespace(item=Item("minecraft:stick"), player=alex)), "other items aren't the horn")
cars.driving.pop(c2, None)

# ---------- tuning shops ----------
from endstone_galaxylink import tuning as T
plugin.tuning = tu = T.Tuning(plugin)
ok(T.with_markup(10000, 25) == (12500, 2500), "markup on top of the parts is the shop's profit")
tu.shops["Overworld:6:64:6"] = {"name": "Boss Customs", "markup": 50, "owner": "7", "owner_name": "Boss", "plot": 3, "jobs": 0, "profit": 0}
twhere = ("Overworld", 6, 64, 6)
cars.out[c2].update({"x": 5, "z": 5})
ok(tu.nearby_cars(alex, twhere) == [c2] and tu.nearby_cars(sam, twhere) == [], "only the owner's own parked cars")
plugin.economy.bal["1"] = 50_000_000
before_a, before_b = plugin.economy.get("1"), plugin.economy.get("7")
parts = T.engine_parts(car2)
commands.clear()
tu.upgrade(alex, "Overworld:6:64:6", c2, twhere, "tune", 1)
ok(car2["tune"] == 1 and plugin.economy.get("1") == before_a - parts * 3 // 2, "Stage 1: parts + 50% markup")
ok(plugin.economy.get("7") == before_b + parts // 2 and any("galaxysmp:tune_1" in c for c in commands), "the shop gets the markup; the car is tuned")
tu.upgrade(alex, "Overworld:6:64:6", c2, twhere, "tune", 3)
ok(car2["tune"] == 1, "one stage at a time")
tu.upgrade(alex, "Overworld:6:64:6", c2, twhere, "color", 9)
ok(car2["color"] == 9 and C.car_name(car2).startswith("Chrome"), "special paint: Chrome")
tu.upgrade(alex, "Overworld:6:64:6", c2, twhere, "horn", "air")
cars.driving[c2] = "1"
cars.honked.clear()
commands.clear()
cars.on_use(types.SimpleNamespace(item=Item(C.HORN_ITEM), player=alex))
ok(any("raid.horn" in c for c in commands), "the new horn plays")
cars.driving.pop(c2, None)
commands.clear()
cars.out[c2].update({"x": 60, "z": 60})
tu.upgrade(alex, "Overworld:6:64:6", c2, twhere, "tune", 2)
ok(car2["tune"] == 1, "too far from the station: no upgrade")

# ---------- airports ----------
from endstone_galaxylink import airport as AP
plugin.airports = ap = AP.Airports(plugin)
staff = Player("Staff", "8", op=True)
staff.location = Loc(0, 70, 0, 90.0)
ap.command(staff, ["add", "gsa", "Galaxy", "International"])
staff.location = Loc(3000, 80, 4000)
ap.command(staff, ["add", "NTH", "North", "Field"])
ok(set(ap.ports) == {"GSA", "NTH"} and ap.ports["GSA"]["name"] == "Galaxy International" and ap.ports["GSA"]["yaw"] == 90.0, "staff add airports where they stand")
ok(AP.fare(ap.ports["GSA"], ap.ports["NTH"]) == AP.DEFAULT_BASE + AP.DEFAULT_PER_1000 * 5, "fare: base + per 1,000 blocks (5,000 blocks)")
ap.command(sam, ["add", "XX", "Nope"])
ok("XX" not in ap.ports and "Only staff" in sam.msgs[-1], "players can't add airports")
sam.location = Loc(500, 64, 500)
ap.open(sam)
ok("Go to an airport" in " ".join(getattr(sam.forms[-1], "labels", [])), "no flights away from an airport: a page that says so")
sam.location = Loc(10, 70, 10)
sam.forms.clear()
ap.open(sam)
ok(sam.forms and len(sam.forms[-1].buttons) == 2, "departures board at the airport (NTH + close)")
plugin.economy.bal["2"] = 10_000_000
before = plugin.economy.get("2")
teleported = []
sam.teleport = lambda loc: teleported.append(loc)
el = types.ModuleType("endstone.level")
el.Location = lambda d, x, y, z, pitch=0.0, yaw=0.0: (x, y, z, yaw)
sys.modules["endstone.level"] = el
plugin.server.level.get_dimension = lambda n: DIM
ap.fly(sam, "NTH", 35000)
plugin.server.scheduler.run()
ok(plugin.economy.get("2") == before - 35000 and teleported and teleported[-1][0] == 3000, "paid and landed at North Field")
ap.fly(sam, "GSA", 35000)
ok("already on a flight" in sam.msgs[-1], "a short cooldown between flights")
ap.command(staff, ["remove", "NTH"])
ok("NTH" not in ap.ports, "staff remove airports")

# ---------- deep water floods the engine ----------
cars.buy(sam, 0, 2) if len(cars.mine("2")) < 1 else None
plugin.economy.bal["1"] = 50_000_000
cars.buy(alex, 4, 0) if len(cars.mine("1")) < C.MAX_CARS else None
truck = next((c for c in cars.mine("1") if cars.cars[c]["model"] == 4), None)
if truck is None:   # make room for the truck: sell a golf cart
    gc = next(c for c in cars.mine("1") if cars.cars[c]["model"] == 0 and not cars.cars[c].get("broken"))
    cars.sell(alex, gc)
    cars.buy(alex, 4, 0)
    truck = next(c for c in cars.mine("1") if cars.cars[c]["model"] == 4)
tcar = cars.cars[truck]
cars.last_out.clear()
cars.bring(alex, truck)
plugin.server.scheduler.run()
cars.motion.pop(truck, None)
DIM.water.add((50, 50))
cars.out[truck].update({"x": 49.5, "y": 64, "z": 49.5})
cars.drive_step(truck, cars.out[truck], alex)
cars.out[truck].update({"x": 50.5, "y": 64, "z": 50.5})
ok(cars.drive_step(truck, cars.out[truck], alex) and tcar.get("broken", {}).get("water"), "driving into deep water floods the engine")
tcar.pop("broken", None); cars.save_car(truck)
DIM.water.clear()

# ---------- freight ----------
from endstone_galaxylink import freight as FR
calls = []
class Industry:
    stock = {"minecraft:iron_ingot": 1000}
    def load(self, p, cid, then):
        then(p, {"stock": [{"item": i, "name": i.split(":")[1], "count": n} for i, n in self.stock.items()], "lead": True})
    def secret_call(self, p, body, done):
        calls.append(body)
        if body["op"] == "withdraw":
            if self.stock.get(body["item"], 0) < body["count"]:
                return done(p, {"ok": False, "error": "Not enough"})
            self.stock[body["item"]] -= body["count"]
        else:
            self.stock[body["item"]] = self.stock.get(body["item"], 0) + body["count"]
        done(p, {"ok": True})
plugin.industry = Industry()
plugin.freight = fr = FR.Freight(plugin)
ok(fr.hold(tcar) == 27 and fr.room(tcar, "minecraft:iron_ingot") == 27 * 64, "a Box Truck carries 27 stacks")
A, B = "Overworld:0:64:0", "Overworld:300:64:400"
fr.docks[A] = {"name": "Acme Factory", "company": 5, "company_name": "Acme", "owner": "1", "owner_name": "Alex", "plot": 1, "dim": "Overworld", "x": 0, "y": 64, "z": 0, "bay": {}}
fr.docks[B] = {"name": "Boss Store", "company": 7, "company_name": "Boss Shop", "owner": "7", "owner_name": "Boss", "plot": 3, "dim": "Overworld", "x": 300, "y": 64, "z": 400, "bay": {}}
cars.out[truck].update({"x": 3, "z": 3})
ok(fr.parked(alex, A) == [truck] and fr.parked(alex, B) == [], "the truck is parked by the factory dock")
fr.withdraw(alex, A, truck, "minecraft:iron_ingot", 200)
ok(tcar["cargo"]["minecraft:iron_ingot"] == 200 and Industry.stock["minecraft:iron_ingot"] == 800, "loaded warehouse goods into the truck")
ok(fr.used(tcar) == 4, "200 items take 4 stacks")
fr.unload(alex, A, [truck])
ok(fr.docks[A]["bay"]["minecraft:iron_ingot"] == 200 and not tcar["cargo"], "unloaded into the bay")
fr.to_warehouse(alex, A, "minecraft:iron_ingot")
ok(Industry.stock["minecraft:iron_ingot"] == 1000 and not fr.docks[A]["bay"], "collected into the warehouse")
# a freight job: Alex's company ships 640 iron to Boss Store, Sam drives
before = plugin.economy.get("1")
fr.jobs["j1"] = {"id": "j1", "from": A, "to": B, "goods": {"minecraft:iron_ingot": 640}, "pay": 15000, "poster": "1", "poster_name": "Alex",
                 "at": __import__("time").time(), "driver": None}
plugin.economy.bal["2"] = 10_000_000
cars.issue_license(sam) if cars.license("2") is None else None
cars.licenses["2"]["status"] = "valid"
cars.buy(sam, 3, 0)
pick = next(c for c in cars.mine("2") if cars.cars[c]["model"] == 3)
fr.take(sam, "j1")
ok(fr.jobs["j1"]["driver"] is None and "free stack" in sam.msgs[-1], "640 items need 10 stacks: a Pickup (9) is too small")
cars.buy(sam, 5, 1)
semi = next(c for c in cars.mine("2") if cars.cars[c]["model"] == 5)
fr.take(sam, "j1")
ok(fr.jobs["j1"]["driver"] == "2", "with a Semi Truck the driver can take the job")
cars.last_out.clear()
cars.bring(sam, semi)
plugin.server.scheduler.run()
cars.out[semi].update({"x": 2, "z": 2})
fr.load_job(sam, A, "j1")
scar = cars.cars[semi]
ok("j1" in scar.get("freight", {}) and fr.jobs["j1"]["car"] == semi, "loaded the job at the pickup dock")
cars.out[semi].update({"x": 301, "z": 401})
fr.deliver(sam, B, "j1")
ok("j1" in fr.jobs and "driven" in sam.msgs[-1], "goods teleported there don't count: they must be driven")
scar["odometer"] = scar.get("odometer", 0) + 500
sam_before = plugin.economy.get("2")
fr.deliver(sam, B, "j1")
ok("j1" not in fr.jobs and fr.docks[B]["bay"]["minecraft:iron_ingot"] == 640 and plugin.economy.get("2") == sam_before + 15000,
   "delivered: the goods are in the store's bay and the driver is paid")
cars.sell(sam, pick)
ok(pick not in cars.cars, "an empty pickup can be sold")
scar["cargo"] = {"minecraft:stone": 5}
cars.sell(sam, semi)
ok(semi in cars.cars and "Unload" in sam.msgs[-1], "a car with cargo can't be sold")
# expiry
fr.jobs["j2"] = {"id": "j2", "from": A, "to": B, "goods": {"minecraft:iron_ingot": 64}, "pay": 5000, "poster": "1", "poster_name": "Alex", "at": 0, "driver": None}
before = plugin.economy.get("1")
fr.expire()
ok("j2" not in fr.jobs and fr.docks[A]["bay"]["minecraft:iron_ingot"] == 64 and plugin.economy.get("1") == before + 5000,
   "an expired job: goods back in the pickup bay, pay back to the poster")

# ---------- car dealerships ----------
from endstone_galaxylink import dealer as DL
plugin.dealers = dl = DL.Dealers(plugin)
K = "Overworld:10:64:10"
dl.desks[K] = {"name": "Boss Motors", "offer": 50, "owner": "7", "owner_name": "Boss", "plot": 3, "dim": "Overworld", "x": 10, "y": 64, "z": 10, "sold": 0, "profit": 0}
plugin.economy.bal["7"] = 10_000_000
before = plugin.economy.get("7")
dl.stock(boss, K, 1, 2)
lot = dl.lot(K)
ok(len(lot) == 1 and plugin.economy.get("7") == before - C.MODELS[1][1] * DL.WHOLESALE // 100, "the dealer buys a new Sedan at wholesale")
ok(cars.mine("7") == [], "lot cars don't count towards the dealer's own cars")
lc = lot[0]
cars.cars[lc]["price"] = 240000
# test drive
kim.location = Loc(10, 64, 12)
plugin.economy.bal["3"] = 1_000_000
dl.test_drive(kim, K, lc)
ok("license" in kim.msgs[-1] and lc not in dl.tests, "no license: no test drive")
cars.issue_license(kim)
cars.last_out.clear()
dl.test_drive(kim, K, lc)
plugin.server.scheduler.run()
ok(lc in dl.tests and lc in cars.out and "3" in cars.cars[lc]["keys"], "a test drive: the car comes out and the customer has a key")
cars.out[lc].update({"x": 400, "z": 400})
dl.tick()
ok(lc not in dl.tests and "3" not in cars.cars[lc]["keys"] and "too far" in kim.msgs[-1], "driving too far ends the test drive")
# buy it
before_k, before_b = plugin.economy.get("3"), plugin.economy.get("7")
dl.buy(kim, K, lc)
ok(cars.cars[lc]["xuid"] == "3" and lc in cars.mine("3") and plugin.economy.get("3") == before_k - 240000, "bought from the dealership: registered to the customer")
ok(plugin.economy.get("7") == before_b + 240000 and dl.desks[K]["sold"] == 1, "the dealership gets the sale")
# sell a used car to the dealership
before_k, before_b = plugin.economy.get("3"), plugin.economy.get("7")
offer = DL.used_offer(C.MODELS[1][1], 50)
dl.sell(kim, K, lc)
ok(cars.cars[lc]["xuid"] == DL.lot_id(K) and plugin.economy.get("3") == before_k + offer and plugin.economy.get("7") == before_b - offer,
   "a used car sold to the dealership: the dealer pays its offer")
ok(lc in dl.lot(K) and "insurance" not in cars.cars[lc], "the used car is on the lot")
dl.cleanup()

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
