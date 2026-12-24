"""Apartments (3D plots): which plot a block belongs to, what may overlap, stacking floors, renting from the server
(paying, renewing, freeing unpaid ones) and the allowance, with stand-ins for Endstone and the database.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_apartments.py"""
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
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))
class Control:
    def __init__(self, *a, **k):
        self.a = a
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, Control)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import plots as P
from endstone_galaxylink.plotplus import PlotPlus


class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal = {}
    def take(self, xuid, c):
        if self.bal.get(str(xuid), 0) < c:
            return False
        self.bal[str(xuid)] -= c
        return True
    def charge(self, player, c):
        return self.take(player.xuid, c)
    def add(self, xuid, name, c):
        self.bal[str(xuid)] = self.bal.get(str(xuid), 0) + c
    def get_config(self, k):
        return None


class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.is_op, self.unique_id = name, xuid, False, name
        self.msgs, self.forms, self.tools = [], [], {"shovel"}
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)


class Server:
    def __init__(self):
        self.online_players = []
    def get_player(self, uid):
        return None


plugin = types.SimpleNamespace(economy=Eco(), server=Server(), logger=types.SimpleNamespace(info=print, warning=print))
plots = P.Plots(plugin)
plugin.plots = plots
plots.run = lambda gen: None                       # no world here: saving/resetting jobs don't run
plots.has_tool = lambda p, k: k in p.tools
plots.take_tool = lambda p, k, every=False: p.tools.discard(k) or True
plots.give_tool = lambda p, k: p.tools.add(k)
plots.restore_edge = lambda plot: None

def make(**kw):
    plot = dict({"kind": "plot", "dim": "Overworld", "x1": 0, "z1": 0, "x2": 15, "z2": 15, "y0": 64, "top": 128, "bottom": -64,
                 "owner": None, "members": {}, "status": "ready"}, **kw)
    cur = plots.db.execute("INSERT INTO plots (data) VALUES (?)", (json.dumps(plot),))
    plot["id"] = cur.lastrowid
    plots.plots[plot["id"]] = plot
    return plot

# ---------- where things are ----------
city = make(kind="area", name="City", x1=-50, z1=-50, x2=50, z2=50, top=200)
box, why = plots.apartment_box("Overworld", 0, 0, 9, 9, 70, 5)
ok(box and box["bottom"] == 70 and box["top"] == 74, "an apartment covers its floor up to just under the next floor")
a1 = plots.new_apartment(box, "Tower 1A", "all", 0, 0, "staff")
a1["status"] = "ready"
ok(plots.at("Overworld", 5, 72, 5) is a1, "inside the apartment: the apartment (it wins over the city around it)")
ok(plots.at("Overworld", 5, 75, 5) is city, "one floor up: the city (no apartment there yet)")
ok(plots.at("Overworld", 5, 69, 5) is city, "below the floor: the city")
b2, why = plots.apartment_box("Overworld", 0, 0, 9, 9, 72, 5)
ok(b2 is None and "Tower 1A" in why, "an apartment can't overlap another one's floors")
b2, _ = plots.apartment_box("Overworld", 0, 0, 9, 9, 75, 5)
a2 = plots.new_apartment(b2, "Tower 2A", "all", 0, 50000, "staff")
a2["status"] = "ready"
ok(plots.at("Overworld", 5, 75, 5) is a2 and plots.at("Overworld", 5, 74, 5) is a1, "stacked apartments: each floor has its own owner")
ok(plots.clash({"kind": "plot", "dim": "Overworld", "x1": 0, "z1": 0, "x2": 5, "z2": 5, "top": 100, "bottom": -64}) is not None,
   "an ordinary plot can't be drawn through a city")
far = make(x1=200, z1=200, x2=215, z2=215, top=100)
ok(plots.apartment_box("Overworld", 200, 200, 210, 210, 120, 5)[0] is not None, "an apartment may float above a plot's top")
ok(plots.apartment_box("Overworld", 200, 200, 210, 210, 90, 5)[0] is None, "...but not inside its height")
ok(plots.at("Overworld", 205, 0, 205) is far, "ordinary plots still go all the way down")

# ---------- allowance ----------
ann = Player("Ann", "100")
ok(plots.slot(a1) == "apt" and plots.slot(far) is False and plots.slot({"shop": True}) is True, "apartments are their own kind")
ok(plots.allowance(ann, "apt") == 1 and plots.kind_word(a1) == "apartment", "one apartment each by default")

# ---------- claiming ----------
plugin.economy.bal["100"] = 20000
plots.claim(ann, a2["id"], days=3)
ok(a2["owner"] is None and any("You need" in m for m in ann.msgs), "rent she can't afford: not moved in")
plugin.economy.bal["100"] = 200000
plots.claim(ann, a2["id"], days=3, auto=True)
ok(a2["owner"] == "100" and plugin.economy.bal["100"] == 50000, "3 days of $500 rent paid to move in")
ok(abs(a2["lease"]["until"] - time.time() - 3 * 86400) < 5, "paid for 3 days")
ok(not plots.room(ann, "apt") and plots.room(ann, False), "her apartment doesn't use up her plot")
bob = Player("Bob", "200")
plots.claim(bob, a2["id"])
ok(a2["owner"] == "100", "someone else can't claim a taken apartment")
plots.claim(bob, a1["id"])
ok(a1["owner"] == "200" and not a1.get("lease"), "a free apartment is simply his")

# ---------- rent ----------
plugin.economy.bal["100"] = 100000
plots.pay_rent(ann, a2["id"], 2, True)
ok(abs(a2["lease"]["until"] - time.time() - 5 * 86400) < 5 and plugin.economy.bal["100"] == 0, "paying 2 more days adds to the end")
a2["lease"]["until"] = time.time() - 10
plugin.economy.bal["100"] = 50000
plots.lease_tick()
ok(a2["owner"] == "100" and a2["lease"]["until"] > time.time() and plugin.economy.bal["100"] == 0, "ran out: a day is paid from her balance by itself")
a2["lease"]["until"] = time.time() - 10
plots.lease_tick()
ok(a2["owner"] == "100", "no money: she keeps it during the grace days")
a2["lease"]["until"] = time.time() - P.LEASE_GRACE - 10
plots.lease_tick()
ok(a2["owner"] is None and a2["status"] == "resetting" and a2["lease"] is None, "unpaid past the grace days: freed and reset")

# ---------- selling and upgrades ----------
plugin.plotplus = pp = PlotPlus(plugin)
ok(pp.grown(a1, "taller")[0] is None, "apartments can't be upgraded")
a1["lease"] = {"rent": 1, "until": time.time() + 999, "auto": False}
pp.listing_menu(bob, a1["id"])
ok(any("rent this apartment" in m for m in bob.msgs), "a rented apartment can't be listed for sale")
a1["lease"] = None
ok(P.amount("0") == 0 and P.amount("25k") == 2500000 and P.amount("abc") is None and P.plain(50000) == "500", "prices in forms")

# ---------- real estate agents ----------
sent = []
plugin._voice = types.SimpleNamespace(ws=None, send_json=lambda m: sent.append(m))
house = make(x1=300, z1=300, x2=315, z2=315, top=100, owner="200", owner_name="Bob")
cara, dan = Player("Cara", "300"), Player("Dan", "400")
plugin.server.online_players = [cara, bob]
agent = {"xuid": "400", "name": "Dan", "bp": 500, "owner": "200"}
pp.from_website({"op": "list", "id": house["id"], "owner": "999", "kind": "sell", "price": 100000, "by": "Dan", "req": "a"})
ok(sent[-1]["ok"] is False and sent[-1].get("gone") and not house.get("listing"), "an agent can't list a plot the owner no longer has")
pp.from_website({"op": "list", "id": house["id"], "owner": "200", "kind": "sell", "price": 100000, "by": "Dan", "req": "b"})
ok(sent[-1]["ok"] and house["listing"]["price"] == 100000 and house["listing"]["agent"] == "Dan", "the agent lists it for the owner")
plugin.economy.bal.update({"200": 0, "300": 150000, "400": 0})
pp.from_website({"op": "buy", "id": house["id"], "xuid": "300", "price": 100000, "agent": agent, "req": "c"})
ok(sent[-1]["ok"] and sent[-1]["commission"] == 5000 and sent[-1]["paid"] == 100000, "a sale tells the website the commission")
ok(plugin.economy.bal["200"] == 95000 and plugin.economy.bal["400"] == 5000 and plugin.economy.bal["300"] == 50000 and house["owner"] == "300",
   "5% to the agent, the rest to the owner, the plot to the buyer")
house["listing"] = {"type": "rent", "price": 1000, "maxDays": 7, "at": 0}
plugin.economy.bal["200"] = 10000
pp.from_website({"op": "rent", "id": house["id"], "xuid": "200", "days": 2, "price": 1000, "agent": agent, "req": "d"})
ok(sent[-1]["ok"] and sent[-1]["commission"] == 0 and plugin.economy.bal["300"] == 52000, "an agent hired by the old owner gets nothing")
# ---------- roommates ----------
plots.give_tool = lambda p, k: None
apt = plots.new_apartment(plots.apartment_box("Overworld", 0, 0, 9, 9, 80, 5)[0], "Tower 3A", "all", 0, 900, "staff")
apt["status"] = "ready"
cat, dan, eve = Player("Cat", "300"), Player("Dan", "400"), Player("Eve", "500")
plugin.server.online_players = [cat, dan, eve]
plugin.economy.bal.update({"300": 10 ** 6, "400": 1000, "500": 0})
plots.claim(cat, apt["id"], days=1)
plots.accept(dan, apt["id"], "300")
ok("400" in apt["roommates"] and plots.role(dan, apt) == "builder", "a roommate who moves in can build and use the chests")
ok(plots.roommate_of("400") == [apt], "the apartment shows as their home")
plots.accept(bob, apt["id"], "999")
ok("200" not in apt["roommates"], "an invite from someone who isn't the owner does nothing")
ok(plots.rent_shares(900, {"a": 1}) == (450, 450) and plots.rent_shares(1000, {"a": 1, "b": 1}) == (333, 334), "rent is split evenly")
apt["lease"]["until"] = time.time() - 5
before = plugin.economy.bal["300"]
plots.lease_tick()
ok(plugin.economy.bal["400"] == 550 and before - plugin.economy.bal["300"] == 450, "each pays their half of a day's rent")
plugin.economy.bal["400"] = 0
apt["lease"]["until"] = time.time() - 5
before = plugin.economy.bal["300"]
plots.lease_tick()
ok(before - plugin.economy.bal["300"] == 900 and apt["lease"]["until"] > time.time(), "a roommate who can't pay: the owner covers it")
plots.accept(eve, apt["id"], "300")
plugin.economy.bal.update({"300": 100, "400": 1000, "500": 1000})
apt["lease"]["until"] = time.time() - 5
plots.lease_tick()
ok(plugin.economy.bal["400"] == 1000 and plugin.economy.bal["500"] == 1000 and apt["lease"]["until"] < time.time(),
   "the owner can't pay their part: nobody is charged and the rent is overdue")
plots.remove_roommate(eve, apt["id"], "500")
ok("500" not in apt["roommates"] and "400" in apt["roommates"], "a roommate can move out")
plots.unclaim(cat, apt["id"], by_admin=True, quiet=True)
ok(apt["roommates"] == {} and plots.roommate_of("400") == [], "when the apartment is freed, roommates go too")

# ---------- furniture ----------
from endstone_galaxylink import furniture as F
ok(F.other_half(F.FRIDGE, {}, 1, 64, 1) == (1, 65, 1) and F.other_half(F.FRIDGE, {F.PART: True}, 1, 65, 1) == (1, 64, 1), "a fridge's top half is above it")
ok(F.other_half(F.BED, {F.FACING: "north"}, 0, 64, 0) == (0, 64, 1), "a bed facing north (toward the player) has its head to the south")
ok(F.other_half(F.BED, {F.FACING: "east", F.PART: True}, 4, 64, 0) == (5, 64, 0), "...and the head finds its foot again")
ok(F.COOK["minecraft:beef"] == "minecraft:cooked_beef" and "minecraft:cooked_beef" in F.FOOD and "minecraft:diamond" not in F.FOOD,
   "the oven cooks raw food; only food goes in the fridge")
ok(F.cook_time(1) < F.cook_time(64) <= 30 + 64 * 3, "bigger stacks take a little longer")

# ---------- light switches, doorbells and door locks ----------
class Blk:
    def __init__(self, d, x, y, z, t="minecraft:air", st=None):
        self.dimension, self.x, self.y, self.z, self.type, self.st = d, x, y, z, t, dict(st or {})
    @property
    def data(self):
        return types.SimpleNamespace(block_states=self.st)
    def set_data(self, data):
        self.type, self.st = data[0], dict(data[1])
class Dim:
    name = "Overworld"
    def __init__(self):
        self.blocks = {}
    def put(self, x, y, z, t, st=None):
        self.blocks[(x, y, z)] = Blk(self, x, y, z, t, st)
        return self.blocks[(x, y, z)]
    def get_block_at(self, x, y, z):
        return self.blocks.get((x, y, z)) or Blk(self, x, y, z)
class Ev:
    def __init__(self, player, block):
        self.player, self.block, self.action, self.has_block, self.is_cancelled = player, block, 1, True, False
ev_mod = types.ModuleType("endstone.event")
ev_mod.PlayerInteractEvent = types.SimpleNamespace(Action=types.SimpleNamespace(RIGHT_CLICK_BLOCK=1))
sys.modules["endstone.event"] = ev_mod
plugin.server.create_block_data = lambda t, st: (t, st)
for q in (cat, dan, eve, bob, ann):
    q.is_sneaking = False
    q.send_popup = q.send_message
    q.play_sound = lambda *a: None
fur = F.Furniture(plugin)
fur._cmd = lambda line: None
home = plots.new_apartment(plots.apartment_box("Overworld", 0, 0, 9, 9, 90, 5)[0], "Tower 4A", "all", 0, 0, "staff")
home["status"] = "ready"
cat.tools.add("shovel")
plots.claim(cat, home["id"])
ok(home["owner"] == "300", "Cat owns the test apartment")
home["roommates"] = {"400": {"name": "Dan"}}
home["members"] = {"eve": {"name": "Eve", "role": "visitor"}}
d = Dim()
door = d.put(5, 91, 0, "minecraft:wooden_door")
lock = d.put(6, 92, 0, F.LOCK, {F.LOCKED: True})
e = Ev(eve, door)
ok(fur.check_lock(e) and e.is_cancelled, "a locked door stays shut for a Visitor")
e = Ev(dan, door)
ok(not fur.check_lock(e) and not e.is_cancelled, "...but opens for a roommate")
e = Ev(bob, door)
ok(fur.check_lock(e), "...and stays shut for a stranger")
fur.let_in(cat, "Bob", "200", home["id"])
e = Ev(bob, door)
ok(not fur.check_lock(e), "after the doorbell, a resident can let them in")
fur.passes[(home["id"], "200")] = time.time() - 1
ok(fur.check_lock(Ev(bob, door)), "...for a minute only")
fur.toggle_lock(eve, lock)
ok(lock.st[F.LOCKED] is True, "a Visitor can't unlock it")
fur.toggle_lock(cat, lock)
ok(lock.st[F.LOCKED] is False and not fur.check_lock(Ev(bob, door)), "the owner unlocks it: anyone can open the door")
far_door = d.put(20, 91, 20, "minecraft:wooden_door")
ok(not fur.check_lock(Ev(bob, far_door)), "a door without a lock next to it isn't affected")
# the light switch only reaches lights in its own apartment
lamp_in = d.put(3, 91, 3, F.LAMP, {F.LIT: True})
lamp_up = d.put(3, 95, 3, F.CEILING, {F.LIT: True})    # the apartment above (y 95+)
switch = d.put(1, 92, 1, F.SWITCH, {F.ON: False})
up = plots.new_apartment(plots.apartment_box("Overworld", 0, 0, 9, 9, 95, 5)[0], "Tower 5A", "all", 0, 0, "staff")
fur.flip_switch(cat, switch)
ok(switch.st[F.ON] is True and lamp_in.st[F.LIT] is True and lamp_up.st[F.LIT] is True, "switch on: lights on (the upstairs one isn't touched)")
fur.flip_switch(cat, switch)
ok(lamp_in.st[F.LIT] is False and lamp_up.st[F.LIT] is True, "switch off: only this apartment's lights go off")
ok(fur.light_area(switch, home)[4] == home["top"], "the switch's reach stops at the apartment's ceiling")

# ---------- moving day ----------
inv_mod = types.ModuleType("endstone.inventory")
class ItemStack:
    def __init__(self, t, amount=1, data=0):
        self.type, self.amount, self.data, self.max_stack_size = types.SimpleNamespace(id=t), amount, data, 64
inv_mod.ItemStack = ItemStack
sys.modules["endstone.inventory"] = inv_mod
class Inv:
    def __init__(self, slots=36):
        self.got, self.slots = [], slots
    def get_item(self, i):
        return None if i < self.slots - len(self.got) else object()
    def add_item(self, stack):
        self.got.append((stack.type.id, stack.amount))
        return {}
Blk.set_type = lambda self, t, update=True: setattr(self, "type", t)
plugin.economy.set_config = lambda k, v: None
from endstone_galaxylink.moving import Moving, fill_boxes, BOX_PIECES
from endstone_galaxylink.freight import Freight
ok(len(fill_boxes([("galaxysmp:sofa", [])] * (BOX_PIECES + 1))) == 2, "a box holds a set number of pieces")
plugin.furniture = fur
cat.dimension, cat.location, cat.inventory = d, types.SimpleNamespace(x=4.5, y=91, z=4.5), Inv()
sofa = d.put(2, 91, 2, F.SOFA, {F.FACING: "north"})
fr = d.put(6, 91, 6, F.FRIDGE, {F.FACING: "north"})
fr_top = d.put(6, 92, 6, F.FRIDGE, {F.FACING: "north", F.PART: True})
fur.save_fridge("Overworld:6:91:6", [{"id": "minecraft:bread", "amount": 5}])
upstairs = d.put(3, 96, 3, F.SOFA)
mv = Moving(plugin)
plugin.moving = mv
mv.pack(cat)
boxes = mv.mine("300")
packed = sum(sum(b["items"].values()) for b in boxes)
ok(packed == 5, f"packing takes the sofa, the fridge (once), the lamp, the switch and the lock ({packed} pieces)")
ok(str(sofa.type) == "minecraft:air" and str(fr.type) == "minecraft:air" and str(fr_top.type) == "minecraft:air", "...and they're gone from the room")
ok(str(upstairs.type) == F.SOFA, "the apartment upstairs isn't touched")
ok(fur.fridge_items("Overworld:6:91:6") == [] and any(b["food"] for b in boxes), "the fridge's food moved into its box")
plugin.cars = types.SimpleNamespace(cars={"c1": {"model": 4, "xuid": "300", "color": 0}, "c2": {"model": 2, "xuid": "300", "color": 0}},
                                    out={"c1": {"x": 8, "z": 8}, "c2": {"x": 7, "z": 7}},
                                    may_use=lambda p, car: car["xuid"] == str(p.xuid))
plugin.freight = Freight(plugin)
ok(mv.trucks_near(cat, 4.5, 4.5) == ["c1"], "only your vehicles with cargo space can carry boxes")
mv.load(cat, "c1")
ok(all(b["car"] == "c1" for b in mv.mine("300")) and plugin.freight.used(plugin.cars.cars["c1"]) == len(boxes),
   "loaded: each box takes a stack of cargo space")
mv.unpack(cat)
ok(not cat.inventory.got, "nothing can be unpacked while the boxes are in the truck")
newhome = make(owner="300", x1=900, z1=900, x2=915, z2=915)
cat.location = types.SimpleNamespace(x=905, y=70, z=905)
plugin.cars.out["c1"] = {"x": 903, "z": 903}
mv.unload(cat, "c1")
ok(all(not b["car"] and b["at"]["pid"] == newhome["id"] for b in mv.mine("300")), "unloaded at the new home")
cat.inventory = Inv(slots=3)
mv.unpack(cat)
first = cat.inventory.got
left = mv.mine("300")
ok(left and sum(n for _, n in cat.inventory.got) >= 1, "a full inventory: some unpacked, the rest stays in the box")
cat.inventory = Inv()
mv.unpack(cat)
got = {}
for t, n in first + cat.inventory.got:
    got[t] = got.get(t, 0) + n
ok(not mv.mine("300"), "everything unpacked: no boxes left")
ok(got.get(F.FRIDGE) == 1 and got.get(F.SOFA) == 1 and got.get("minecraft:bread") == 5 and sum(got.values()) == 10,
   "the furniture and the fridge food are back: nothing lost or doubled")

print("\n" + ("All passed." if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
