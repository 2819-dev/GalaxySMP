"""Economy balance (Dec 2026): Shop demand (the Shop pays less after $400 of sales a day), daily quests from three
different parts of the server, fishing catches (Fisher job and quests, dropped fish don't count), job pay, car prices
and Galaxy Insurance priced by the car.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_balance.py"""
import json
import os
import sqlite3
import sys
import time
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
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
for n in ("Dropdown", "TextInput", "Toggle", "Slider", "Label", "StepSlider"):
    setattr(form_mod, n, lambda *a, **k: a)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import shop as SH
from endstone_galaxylink import progress as PR
from endstone_galaxylink import jobs as J
from endstone_galaxylink import fishing as F
from endstone_galaxylink import cars as C


class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal, self.cfg = {}, {}
    def get(self, x):
        return self.bal.get(str(x), 0)
    def add(self, x, name, c):
        self.bal[str(x)] = self.get(x) + c
    def credit(self, p, c):
        self.add(p.xuid, p.name, c)
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = json.loads(json.dumps(v))


class Player:
    def __init__(self, xuid, name):
        self.xuid, self.name, self.msgs, self.is_op = xuid, name, [], False
    def send_message(self, m):
        self.msgs.append(m)
    send_tip = send_popup = send_toast = send_message
    def play_sound(self, *a):
        pass


# ---------- Shop demand ----------
dp = SH.demand_pay
ok(dp(0, 40_000) == 40_000, "the first $400 a day sells at full price")
ok(dp(0, 100_000) == 40_000 + 30_000, "$1,000 at once: $400 full, then $600 at half")
ok(dp(0, 200_000) == 40_000 + 55_000 + 10_000, "past $1,500 the Shop pays a fifth")
ok(dp(39_000, 2_000) == 1_000 + 500, "a sale that crosses $400 is split")
ok(dp(500_000, 1_000) == 200, "late in the day: 20%")
ok(dp(0, 0) == 0, "nothing sold, nothing paid")
ok(SH.demand_rate(0) == (100, 40_000) and SH.demand_rate(60_000)[0] == 50 and SH.demand_rate(10 ** 9) == (20, None),
   "the sell menu knows the current rate")

eco = Eco()
plugin = types.SimpleNamespace(economy=eco, progress=None)
shop = SH.Shop.__new__(SH.Shop)
shop.plugin, shop.eco = plugin, eco
a = Player("1", "Ann")
paid1 = shop.demand_take(a, 30_000)
paid2 = shop.demand_take(a, 30_000)
ok(paid1 == 30_000 and paid2 == 10_000 + 10_000, "sales add up over the day")
ok(eco.cfg["shop_demand"]["sold"]["1"] == 60_000, "what was sold today is saved")
eco.cfg["shop_demand"]["day"] = "2000-01-01"
shop._demand = None
ok(shop.demand_take(a, 10_000) == 10_000, "a new day starts at full price")
ok("Players pay full price" in SH.Shop.demand_note(100, 50) and SH.Shop.demand_note(100, 100) == "", "the note only shows when cut")

# ---------- quests ----------
ids = [q[0] for t in PR.QUESTS.values() for q in t]
ok(len(ids) == len(set(ids)), "quest ids are unique")
ok(all(q in PR.QUEST_GROUP for q in ids), "every quest belongs to a part of the server")
ok({"fish", "dish", "mail", "shop_buy", "drive", "school", "dungeon", "flight"} <= {q[2] for t in PR.QUESTS.values() for q in t},
   "quests cover fishing, restaurants, mail, player shops, cars, the School, dungeons and flights")


class Online(list):
    pass


prog = PR.Progress.__new__(PR.Progress)
pl = types.SimpleNamespace(economy=eco, cars=types.SimpleNamespace(mine=lambda x: []), school=None, airports=None,
                           restaurants=None, server=types.SimpleNamespace(online_players=[]),
                           logger=types.SimpleNamespace(error=print))
prog.plugin, prog.eco, prog.cache, prog.dirty, prog.unsent = pl, eco, {}, set(), set()
prog.check_achievements = lambda p: None
prog.load = lambda x: None
spread_ok, never_drive = True, True
for i in range(60):
    p = Player(str(1000 + i), f"P{i}")
    qs = prog.quests_for(p)
    groups = [PR.QUEST_GROUP[q["id"]] for q in qs]
    spread_ok &= len(set(groups)) == 3
    never_drive &= not any(q["id"].startswith(("drive_", "school_", "flight_", "dish_")) for q in qs)
ok(spread_ok, "each day's three quests come from three different parts of GalaxySMP")
ok(never_drive, "no car, no airport, no restaurant: no quests that need them")

b = Player("77", "Bo")
prog.cache["77"] = {**json.loads(json.dumps(PR.NEW_STATS)), "name": "Bo",
                    "daily": {"date": str(prog.today()), "quests": [{"id": "fish_5", "n": 0, "done": False},
                                                                    {"id": "kill_20", "n": 0, "done": False},
                                                                    {"id": "drive_5000", "n": 0, "done": False}]}}
pl.server.online_players = [b]
for _ in range(5):
    prog.did("77", "fish")
ok(prog.cache["77"]["daily"]["quests"][0]["done"] and eco.get("77") == PR.QUEST_REWARD["easy"], "5 fish finish the fishing quest")
prog.did(b, "drive", 4999)
ok(not prog.cache["77"]["daily"]["quests"][2]["done"], "4,999 blocks isn't 5,000")
pl.packs = types.SimpleNamespace(give=lambda *a: None)
prog.did(b, "drive", 1)
ok(prog.cache["77"]["daily"]["quests"][2]["done"], "5,000 blocks driven finishes the driving quest")

# ---------- fishing: catches, the Fisher job, dropped fish ----------
eco2 = Eco()
fplug = types.SimpleNamespace(economy=eco2, logger=types.SimpleNamespace(error=print))
fish = F.Fishing(fplug)
paid, did = [], []
fplug.jobs = types.SimpleNamespace(on_fish=lambda p: paid.append(p.xuid))
fplug.progress = types.SimpleNamespace(did=lambda p, k: did.append(k))
fish.holding_rod = lambda p: True


def pickup(p, kind="minecraft:cod"):
    ev = types.SimpleNamespace(player=p, item=types.SimpleNamespace(item_stack=types.SimpleNamespace(type=kind)))
    fish.on_pickup(ev)


c = Player("9", "Cy")
pickup(c)
ok(paid == ["9"] and did == ["fish"], "a fish reeled in counts for the Fisher job and quests (no tournament needed)")
fish.last["9"] = 0
fish.on_drop(types.SimpleNamespace(player=c, item=types.SimpleNamespace(type="minecraft:cod", amount=1), is_cancelled=False))
pickup(c)
ok(len(paid) == 1, "picking up a fish somebody dropped isn't a catch")
fish.last["9"] = 0
pickup(c)
ok(len(paid) == 2, "the next real catch counts again")
pickup(c)
ok(len(paid) == 2, "two catches within 1.5 seconds count once")
pickup(c, "minecraft:stick")
ok(len(paid) == 2, "only fish count")

# ---------- job pay ----------
jobs = J.Jobs.__new__(J.Jobs)
ok(jobs.break_pay("lumberjack", "minecraft:oak_log", {}) == (J.LOG_PAY, 1) and J.LOG_PAY == 20, "logs pay $0.20")
ok(jobs.break_pay("farmer", "minecraft:wheat", {"growth": 7}) == (10, 1), "grown wheat pays $0.10")
ok(jobs.break_pay("farmer", "minecraft:wheat", {"growth": 3}) == (0, 0), "unripe wheat pays nothing")
ok("fisher" in J.JOB_BY_KEY and J.FISH_PAY == 100, "there's a Fisher job at $1 a fish")
ok(J.PILOT_BLOCKS_PER_CENT == 5, "Pilots earn $2 per 1,000 blocks")

# ---------- cars ----------
prices = [m[1] for i, m in enumerate(C.MODELS) if i not in C.NOT_SOLD]
ok(prices == [100000, 250000, 800000, 300000, 500000, 1000000], "car prices: Golf Cart $1K, Sedan $2.5K, Sports Car $8K, Pickup $3K, Box Truck $5K, Semi Truck $10K")
cars = C.Cars.__new__(C.Cars)
cars.plans = {}
weekly = [cars.plan(C.SERVER_PLAN, {"model": i})["weekly"] for i in range(4)]
ok(weekly == [1500, 3750, 12000, 4500], "Galaxy Insurance is 1.5% of the car's price a week (at least $15)")
ok(cars.plan(C.SERVER_PLAN)["weekly"] == C.SERVER_WEEKLY, "with no car picked the old price shows")

print("\nall passed" if not fails else f"\n{fails} failed")
sys.exit(1 if fails else 0)
