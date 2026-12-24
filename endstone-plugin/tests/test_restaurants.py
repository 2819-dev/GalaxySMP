"""Restaurants, dishes and the Farmers Market: the add-on dishes match the plugin's numbers, the stove cooks them, and the
plugin side (menus, orders, serving, waiter's cut, refunds, crop requests).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_restaurants.py"""
import json
import os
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
from endstone_galaxylink import restaurants as R
from endstone_galaxylink import money
sys.path.insert(0, os.path.join(root, "resource-pack"))
import draw_restaurant as D

# ---------- the add-on ----------
ok(set(R.DISHES) == {f"galaxysmp:{k}" for k in D.DISHES}, "plugin and add-on list the same dishes")
for k, d in D.DISHES.items():
    item = json.load(open(os.path.join(bp, "items", f"{k}.json")))["minecraft:item"]
    food = item["components"]["minecraft:food"]
    pd = R.DISHES[f"galaxysmp:{k}"]
    ok(food["nutrition"] == pd[1] == d[1] and food["saturation_modifier"] == pd[2] == d[2], f"{k}: same hunger numbers")
    rec = json.load(open(os.path.join(bp, "recipes", f"cook_{k}.json")))["minecraft:recipe_shapeless"]
    ok(rec["tags"] == ["galaxysmp_stove"] and [i["item"] for i in rec["ingredients"]] == [(i if ":" in i else f"minecraft:{i}") for i in pd[3]]
       and rec["result"]["count"] == pd[4], f"{k}: cooked only at the stove, same recipe")
    ok(os.path.exists(os.path.join(rp, "textures", "items", f"galaxysmp_{k}.png")), f"{k}: has an icon")
ok(len({d[1] for d in R.DISHES.values()}) >= 6, "dishes fill different amounts")
stove = json.load(open(os.path.join(bp, "blocks", "cooking_stove.json")))["minecraft:block"]["components"]
ok(stove["minecraft:crafting_table"]["crafting_tags"] == ["galaxysmp_stove"], "the stove is a cooking-only crafting grid")
ok("galaxysmp_cooking_stove" in json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"], "stove texture registered")
items = json.load(open(os.path.join(rp, "textures", "item_texture.json")))["texture_data"]
ok(all(f"galaxysmp_{k}" in items for k in D.DISHES), "dish icons registered")

# ---------- helpers ----------
ok(R.fills("galaxysmp:burger") == "Fills 10 hunger (5 drumsticks)", "fills text")
ok(R.fills("minecraft:dirt") == "", "not a food")
ok(R.guide_order()[0] == "galaxysmp:steak_dinner", "food guide: most filling first")
ok(R.jobs_of({"role": "employee", "title": "Head Chef"}) == {"chef"}, "Chef by title")
ok(R.jobs_of({"role": "employee", "title": "Waitress"}) == {"waiter"}, "Waitress by title")
ok(R.jobs_of({"role": "founder"}) == {"chef", "waiter"}, "founders do both")
ok(R.jobs_of({"role": "employee", "title": "Cashier"}) == set(), "other titles: none")
ok(R.bill_split(1000, 10, 200) == (300, 900), "waiter gets cut + tip, restaurant the rest")
ok(R.bill_split(1000, 99, 0) == (250, 750), "cut capped")

# ---------- the plugin side ----------
class Loc:
    def __init__(self, x=0, y=64, z=0): self.x, self.y, self.z = x, y, z
class Dim:
    name = "overworld"
class P:
    def __init__(self, name, xuid, x=0):
        self.name, self.xuid, self.unique_id, self.is_op = name, xuid, name, False
        self.location, self.dimension, self.msgs, self.forms, self.inv = Loc(x), Dim(), [], [], {}
    def send_message(self, m): self.msgs.append(m)
    def send_form(self, f): self.forms.append(f)
    def send_tip(self, m): self.msgs.append(m)
    def play_sound(self, *a): pass
class Eco:
    def __init__(self): self.cfg, self.bal = {}, {}
    def get_config(self, k): return self.cfg.get(k)
    def set_config(self, k, v): self.cfg[k] = v
    def add(self, x, n, c): self.bal[str(x)] = self.bal.get(str(x), 0) + c
    def charge(self, p, c, what=""):
        if self.bal.get(str(p.xuid), 0) < c: return False
        self.bal[str(p.xuid)] -= c; return True
    def balance_text(self, p): return "$0"
class Shop:
    def count(self, p, item): return p.inv.get(item, 0)
    def remove(self, p, item, n): p.inv[item] -= n
PLOT = {"id": 7, "owner": "1", "kind": "plot", "dim": "overworld"}
class Plots:
    def at_player(self, p): return PLOT if p.location.x < 100 else None
    def at_block(self, b): return PLOT
    def bypasses(self, p, plot): return False
    def may_build(self, p, plot): return str(p.xuid) == plot["owner"]
owner, cust, waiter, farmer = P("Owner", "1"), P("Cust", "2"), P("Wally", "3"), P("Farmer", "4", x=500)
class Server:
    online_players = [owner, cust, waiter, farmer]
plugin = types.SimpleNamespace(economy=Eco(), plots=Plots(), shop=Shop(), server=Server(), business=None)
given = []
money.give = lambda q, stacks: given.append((q.name, stacks)) or 0
money.make_stacks = lambda item, n: [(item, n)]
money.give_fitting = lambda q, item, n: given.append((q.name, [(item, n)])) or 0
rs = R.Restaurants(plugin)
eco = plugin.economy
rs.rests["7"] = {"plot": "7", "owner": "1", "owner_name": "Owner", "name": "Galaxy Diner", "open": True, "cut": 10, "company": 5,
                 "company_name": "Diner Co", "menu": [{"item": "galaxysmp:burger", "price": 1200}], "sales": 0, "total": 0, "history": []}
rs.checks[("3", "5")] = (time.time(), {"role": "employee", "title": "Waiter"})
eco.bal["2"] = 5000
rs.place_order(cust, "7", "galaxysmp:burger", 2, 300)
ok(len(rs.orders) == 1 and eco.bal["2"] == 5000 - 2700, "order paid up front with the tip")
oid = next(iter(rs.orders))
rs.serve(waiter, oid)
ok(oid in rs.orders and "food on you" in waiter.msgs[-1], "can't serve without the food")
waiter.inv["galaxysmp:burger"] = 2
rs.serve(waiter, oid)
ok(oid not in rs.orders and waiter.inv["galaxysmp:burger"] == 0 and given[-1] == ("Cust", [("galaxysmp:burger", 2)]), "served: food moves to the customer")
ok(eco.bal["3"] == 240 + 300 and eco.bal["1"] == 2160, "waiter: 10% + tip; restaurant: the rest")
ok(rs.rests["7"]["sales"] == 1 and rs.rests["7"]["history"][0]["by"] == "Wally", "sales history")
rs.place_order(cust, "7", "galaxysmp:burger", 1, 0)
oid = next(iter(rs.orders))
before = eco.bal["2"]
rs.cancel(cust, oid)
ok(not rs.orders and eco.bal["2"] == before + 1200, "cancel refunds")
rs.place_order(cust, "7", "galaxysmp:burger", 1, 0)
oid = next(iter(rs.orders))
rs.orders[oid]["t"] -= R.ORDER_TIME + 1
rs.expire()
ok(not rs.orders and eco.bal["2"] == before + 1200, "unserved orders are refunded")
rs.rests["7"]["open"] = False
rs.place_order(cust, "7", "galaxysmp:burger", 1, 0)
ok(not rs.orders, "no orders while closed")
rs.rests["7"]["open"] = True
PLOT["owner"] = "9"
plot, r = rs.here(cust)
ok(r is None and "7" not in rs.rests, "plot changed hands: the restaurant is gone")
PLOT["owner"] = "1"

# Farmers Market
eco.bal["1"] = 10000
rs.requests["q1"] = {"id": "q1", "item": "minecraft:wheat", "each": 50, "want": 100, "got": 0, "pantry": 0, "key": "p:1",
                     "by_xuid": "1", "by_name": "Owner", "t": time.time()}
farmer.inv["minecraft:wheat"] = 64
rs.sell(farmer, "q1")
ok(farmer.inv["minecraft:wheat"] == 0 and eco.bal["4"] == 3200 and rs.requests["q1"]["pantry"] == 64, "farmer sells and is paid at once")
rs.collect(owner, "q1")
ok(rs.requests["q1"]["pantry"] == 0 and given[-1] == ("Owner", [("minecraft:wheat", 64)]), "buyer collects the pantry")
rs.collect(farmer, "q1")
rs.cancel_request(owner, "q1")
ok("q1" not in rs.requests and eco.bal["1"] == 10000 + 36 * 50, "cancel gives back the money not spent")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
