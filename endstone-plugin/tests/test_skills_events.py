"""Skills (levels and perks), the rest bonus, co-op job pay, world events and bounties (2.159).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_skills_events.py"""
import json
import os
import random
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
for n in ("Dropdown", "TextInput", "Toggle", "Slider", "Label", "StepSlider"):
    setattr(form_mod, n, lambda *a, **k: a)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import skills as SK
from endstone_galaxylink import worldevents as WE
from endstone_galaxylink import bounties as BO
from endstone_galaxylink import jobs as J
from endstone_galaxylink import money as M


class Eco:
    def __init__(self):
        self.bal, self.cfg = {}, {}
    def get(self, x):
        return self.bal.get(str(x), 0)
    def add(self, x, name, c):
        self.bal[str(x)] = self.get(x) + c
    def take(self, x, c):
        if self.get(x) < c:
            return False
        self.bal[str(x)] -= c
        return True
    def charge(self, p, c, what=""):
        return p.is_op or self.take(p.xuid, c)
    def credit(self, p, c):
        self.add(p.xuid, p.name, c)
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = json.loads(json.dumps(v))


class Dim:
    def __init__(self, name="Overworld"):
        self.name = name


class Loc:
    def __init__(self, x, y, z, dim=None):
        self.x, self.y, self.z, self.dimension = x, y, z, dim or Dim()


class Player:
    n = 0
    def __init__(self, xuid, name, loc=None):
        Player.n += 1
        self.xuid, self.name, self.msgs, self.is_op, self.unique_id = xuid, name, [], False, Player.n
        self.location = loc or Loc(0, 64, 0)
    def send_message(self, m):
        self.msgs.append(m)
    send_tip = send_popup = send_message
    def send_toast(self, *a):
        pass
    def play_sound(self, *a):
        pass
    def send_form(self, f):
        self.form = f


class Prog:
    def __init__(self):
        self.s = {}
    def stats(self, p):
        return self.s.setdefault(str(p.xuid), {})
    def touch(self, p):
        pass
    def bump(self, *a, **k):
        pass


eco = Eco()
online = []
plugin = types.SimpleNamespace(economy=eco, progress=Prog(), server=types.SimpleNamespace(online_players=online),
                               logger=types.SimpleNamespace(error=print))
sk = SK.Skills(plugin)
plugin.skills = sk
ev = WE.WorldEvents(plugin)
plugin.worldevents = ev

# ---------- skills ----------
ok(SK.level_of(0) == 1 and SK.level_of(SK.xp_for(10)) == 10 and SK.level_of(10 ** 9) == SK.MAX_LEVEL, "levels follow the job curve, 1 to 20")
a = Player("1", "Ann")
for _ in range(100):
    sk.on_break(a, "minecraft:stone", {})
ok(sk.xp(a, "mining") == 100 and sk.level(a, "mining") == 2 and any("Skill up" in m for m in a.msgs), "mining stone gives Mining XP and levels up")
sk.on_break(a, "minecraft:stone", {}, placed=True)
ok(sk.xp(a, "mining") == 100, "breaking a block you placed gives no Mining XP")
sk.on_break(a, "minecraft:wheat", {"growth": 3})
ok(sk.xp(a, "farming") == 0, "unripe crops give no Farming XP")
sk.on_break(a, "minecraft:wheat", {"growth": 7})
ok(sk.xp(a, "farming") == SK.XP["crop"], "grown crops give Farming XP")
sk.on_drive(a, 25)
sk.on_drive(a, 6)
ok(sk.xp(a, "driving") == 3, "driving: 1 XP per 10 blocks, the rest carried over")
ok(abs(SK.fuel_factor(20) - 0.8) < 1e-9 and abs(SK.fuel_factor(1) - 0.99) < 1e-9, "Driving saves 1% fuel a level")
ok(SK.extra_hunger(4) == 0 and SK.extra_hunger(10) == 2, "Cooking: +1 hunger per 5 levels")
sk.on_cooked(a, 3)
ok(sk.xp(a, "cooking") == 3 * SK.XP["dish"], "cooking an order gives XP per dish")

# rest bonus
b = Player("2", "Bo")
sk.on_join(b, time.time() - 86400)
ok(not sk.rested(b), "one day away: no rest bonus")
sk.on_join(b, time.time() - 4 * 86400)
ok(sk.rested(b) and sk.rest_bonus(b, 100) == 50, "3+ days away: rested, +50% job pay")
sk.gain(b, "fishing", 10)
ok(sk.xp(b, "fishing") == 20, "rested: double skill XP")
sk.on_join(b, 0)

# ---------- co-op jobs ----------
jobs = J.Jobs.__new__(J.Jobs)
jobs.plugin, jobs.eco = plugin, eco
jobs.data, jobs.pending, jobs.team_cache, jobs.team_tip = {}, {}, {}, {}
c, d, e = Player("3", "Cy", Loc(0, 64, 0)), Player("4", "Di", Loc(10, 64, 5)), Player("5", "Ed", Loc(500, 64, 0))
online[:] = [c, d, e]
jobs.data = {"3": {"job": "miner", "xp": 0}, "4": {"job": "miner", "xp": 0}, "5": {"job": "miner", "xp": 0}}
ok(jobs.teammate(c, "miner") == "Di", "another Miner nearby is a teammate")
ok(jobs.teammate(e, "miner") is None, "a Miner far away isn't")
jobs.today = lambda: "2026-12-21"
jobs.pay(c, jobs.data["3"], 100, 1)
jobs.pay(e, jobs.data["5"], 100, 1)
ok(jobs.pending["3"][0] == 125 and jobs.pending["5"][0] == 100, "teamwork pays +25%")
jobs.data["4"]["job"] = "farmer"
jobs.team_cache.clear()
ok(jobs.teammate(c, "miner") is None, "a different job doesn't count")

# ---------- world events ----------
ok(ev.active() is None and ev.job_mult("fisher") == 1.0, "no event: nothing changes")
ev.start("frenzy")
ok(ev.job_mult("fisher") == 2.0 and ev.skill_mult("fishing") == 2 and ev.job_mult("miner") == 1.0, "fishing frenzy doubles Fisher pay and Fishing XP")
ok(any("World event" in m for m in c.msgs), "an event is announced")
ev.stop()
ok(ev.active() is None and ev.state["next_at"] > time.time() + 80 * 60, "after an event, the next is 1.5 to 3 hours away")
ev.rng = random.Random(1)
ev.start("boom")
cat = ev.state["event"]["category"]
ok(ev.sell_mult(cat) == 1.5 and ev.sell_mult("nothing") == 1.0, "a market boom pays 50% more for one category")
ev.stop(quiet=True)
ev.start("crash")
ok(ev.sell_mult(ev.state["event"]["category"]) == 0.5, "a market crash pays half")
ev.stop(quiet=True)
ok("meteor" not in " ".join(WE.KINDS), "no meteor shower")
ev.state["next_at"] = 0
online[:] = [c]
ev.tick()
ok(ev.active() is None, "events wait for 2 players")
online[:] = [c, d]
ev.tick()
ok(ev.active() is not None, "with 2 players on, a due event starts by itself")
ev.stop(quiet=True)
ev.start("merchant")
offers = ev.state["event"]["offers"]
ok(len(offers) == WE.OFFERS, "the merchant brings 4 offers")
shop = json.load(open(os.path.join(src, "shop_default.json")))
shop_price = {it["id"]: round(it["buy"] * 100) for c in shop["categories"] for it in c["items"] if it.get("buy")}
ok(all(p < shop_price[i] * n for i, n, p in WE.MERCHANT if i in shop_price) and sum(i in shop_price for i, _, _ in WE.MERCHANT) >= 8,
   "merchant prices are below the Shop")
M.make_stacks = lambda item, n: [types.SimpleNamespace(type=item, amount=n)]
M.give = lambda p, s: 0
eco.bal["3"] = 10 ** 9
ev.buy(c, 0)
ev.buy(c, 0)
ok(eco.get("3") == 10 ** 9 - offers[0][2], "one of each offer per visitor")
ev.stop(quiet=True)

# ---------- bounties ----------
ok(BO.share(1000, 3, 0, 1) + BO.share(1000, 3, 1, 1) + BO.share(1000, 3, 2, 1) == 1000, "partial fills add up to the whole reward")
bo = BO.Bounties(plugin)
inv_items = {}


class Inv:
    size = 4
    def __init__(self, slots):
        self.slots = slots
    def get_item(self, i):
        return self.slots[i]
    def set_item(self, i, s):
        self.slots[i] = s


def stack(item, n):
    return types.SimpleNamespace(type=item, amount=n, item_meta=types.SimpleNamespace(has_display_name=False, has_enchants=False))


M.item_id = lambda s: s.type
M.snapshot = lambda s: {"id": s.type, "amount": s.amount}
posted = []
plugin.postoffice = types.SimpleNamespace(post=lambda *a: posted.append(a))
plugin.shop = types.SimpleNamespace(count=lambda p, item: sum(s.amount for s in p.inventory.slots if s is not None and s.type == item))
poster, worker = Player("10", "Pat"), Player("11", "Wes")
online[:] = [poster, worker]
eco.bal["10"] = 10_000
okp, msg = bo.post(poster, "minecraft:diamond", 10, 5_000)
ok(okp and eco.get("10") == 5_000, "posting holds the reward")
okp2, _ = bo.post(poster, "minecraft:diamond", 10, 9_000)
ok(not okp2, "can't post without the money")
bid = next(iter(bo.rows))
worker.inventory = Inv([stack("minecraft:diamond", 4), stack("minecraft:dirt", 64), None, None])
okf, msg = bo.fill(worker, bid)
ok(okf and eco.get("11") == 2_000 and bo.rows[bid]["got"] == 4, "filling part of it pays that part")
ok(posted and posted[-1][0] == "parcel" and posted[-1][3] == "10", "the items go to the poster by post")
ok(worker.inventory.slots[0] is None and worker.inventory.slots[1].amount == 64, "only the asked-for items are taken")
okc, msg = bo.fill(poster, bid)
ok(not okc, "you can't fill your own bounty")
okx, msg = bo.cancel(poster, bid)
ok(okx and eco.get("10") == 5_000 + 3_000, "cancelling gives back the unpaid part")
bo.post(poster, "minecraft:oak_log", 1, 100)
bid2 = [k for k in bo.rows if k != bid][0]
bo.rows[bid2]["until"] = time.time() - 1
bo.tick()
ok(bo.rows[bid2]["status"] == "expired" and eco.get("10") == 8_000, "a bounty that runs out gives the reward back")

print("\nall passed" if not fails else f"\n{fails} failed")
sys.exit(1 if fails else 0)
