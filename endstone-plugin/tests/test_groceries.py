"""Ingredients, drinks and the Pizza Tray: the add-on, the plugin, the Shop and the website's factories agree, nothing but the
tray has a crafting recipe, and the tray takes and gives one slice at a time.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_groceries.py"""
import json
import os
import re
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
class Action:
    RIGHT_CLICK_BLOCK, LEFT_CLICK_BLOCK = 1, 2
sys.modules["endstone"] = types.ModuleType("endstone")
form_mod = types.ModuleType("endstone.form")
for n in ("ActionForm", "ModalForm", "Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: None)
event_mod = types.ModuleType("endstone.event")
event_mod.PlayerInteractEvent = types.SimpleNamespace(Action=Action)
sys.modules.update({"endstone.form": form_mod, "endstone.event": event_mod})
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import furniture, groceries as G, money, plots, restaurants as R
sys.path.insert(0, os.path.join(root, "resource-pack"))
import draw_groceries as D

load = lambda *p: json.load(open(os.path.join(*p)))
# ---------- the add-on ----------
ok({f"galaxysmp:{k}": v for k, v in D.INGREDIENTS.items()} == G.INGREDIENTS, "same ingredients in the plugin and the add-on")
ok({f"galaxysmp:{k}": v[:3] for k, v in D.DRINKS.items()} == G.DRINKS, "same drinks and hunger numbers")
textures = load(rp, "textures", "item_texture.json")["texture_data"]
foods = [i.split(":")[1] for i in {**G.INGREDIENTS, **G.DRINKS, **R.DISHES}]
for k in foods:
    item = load(bp, "items", f"{k}.json")["minecraft:item"]
    ok(item["description"]["identifier"] == f"galaxysmp:{k}" and f"galaxysmp_{k}" in textures
       and os.path.exists(os.path.join(rp, "textures", "items", f"galaxysmp_{k}.png")), f"{k}: item and icon")
made = {}
for f in os.listdir(os.path.join(bp, "recipes")):
    rec = next(v for k, v in load(bp, "recipes", f).items() if k.startswith("minecraft:recipe"))
    made.setdefault(rec["result"]["item"], []).append(rec["tags"])
ok(not any(i in made for i in [*G.INGREDIENTS, *G.DRINKS]), "ingredients and drinks can't be crafted")
ok(all(made[d] == [["galaxysmp_stove"]] for d in R.DISHES), "dishes are only cooked at the stove")
ok(all(i in G.INGREDIENTS for d in R.DISHES.values() for i in d[3] if ":" in i), "dishes use ingredients that exist")
block = load(bp, "blocks", "pizza_tray.json")["minecraft:block"]
ok(block["description"]["states"] == {G.SLICES: list(range(9)), G.TOPPING: list(G.PIZZA)}, "tray states match the plugin")
looks = [p["components"] for p in block["permutations"] if "minecraft:geometry" in p["components"]] + [block["components"]]
ok(len(looks) == 25 and all(os.path.exists(os.path.join(rp, "models", "blocks", c["minecraft:geometry"].replace("geometry.", "") + ".geo.json"))
                            for c in looks), "a model for every number of slices")
terrain = load(rp, "textures", "terrain_texture.json")["texture_data"]
ok(all(c["minecraft:material_instances"]["*"]["texture"] in terrain for c in looks), "a texture for every topping")

# ---------- stores and factories ----------
sold = {i["id"]: i for c in load(src, "shop_default.json")["categories"] for i in c["items"]}
ok(all(i in sold for i in [*G.INGREDIENTS, *G.DRINKS, G.TRAY, *G.PIZZA.values()]), "the Shop sells groceries, drinks and slices")
ok(all(sold[i]["buy"] and not sold[i]["sell"] for i in sold if i.split(":")[1] in foods), "...and never buys them (no money from nothing)")
js = open(os.path.join(root, "public", "js", "industry-math.js"), encoding="utf-8").read()
ok(set(re.findall(r'"(\w+)"', js.split("export const GROCERIES = [")[1].split("]")[0])) == set(foods), "the website's warehouse takes exactly this food")
outs = set(re.findall(r'out: \[g\("(\w+)"\)', js))
ok(all(i.split(":")[1] in outs for i in [*G.INGREDIENTS, *G.DRINKS, *G.PIZZA.values()]), "factories make every ingredient, drink and slice")
ok("galaxysmp:cheese" in furniture.FOOD and "galaxysmp:crafty_cola" in furniture.FOOD, "a Fridge holds them")
ok("pizza_tray" in plots.CONTAINERS, "trays follow the plot's container rules")

# ---------- the tray ----------
class Stack:
    def __init__(self, item, n): self.type, self.amount = types.SimpleNamespace(id=item), n
class Block:
    type, x, y, z = G.TRAY, 0, 64, 0
    def __init__(self): self.data = types.SimpleNamespace(block_states={G.SLICES: 0, G.TOPPING: "cheese", "minecraft:cardinal_direction": "east"})
    def set_data(self, d): self.data = d
class P:
    name = unique_id = "Pat"
    location, is_sneaking = None, False
    def __init__(self):
        self.inventory, self.msgs = types.SimpleNamespace(item_in_main_hand=None), []
    def send_popup(self, m): self.msgs.append(m)
    def play_sound(self, *a): pass
given = []
money.give = lambda p, stacks: given.extend(stacks) or 0
money.make_stacks = lambda item, n: [(item, n)]
plugin = types.SimpleNamespace(server=types.SimpleNamespace(create_block_data=lambda t, st: types.SimpleNamespace(block_states=dict(st))))
trays = G.PizzaTrays(plugin)
def tap(p, b, hand=None, sneak=False, cancelled=False):
    trays.last.clear()
    p.inventory.item_in_main_hand, p.is_sneaking = hand, sneak
    e = types.SimpleNamespace(player=p, block=b, has_block=True, is_cancelled=cancelled, action=Action.RIGHT_CLICK_BLOCK)
    trays.on_interact(e)
    return e
p, b = P(), Block()
hand = Stack(G.PIZZA["pepperoni"], 20)
e = tap(p, b, hand)
ok(G.on_tray(b) == (1, "pepperoni") and hand.amount == 19 and e.is_cancelled, "a slice goes on the tray")
ok(b.data.block_states["minecraft:cardinal_direction"] == "east", "the tray keeps facing the same way")
tap(p, b, Stack(G.PIZZA["cheese"], 1))
ok(G.on_tray(b) == (1, "pepperoni") and p.inventory.item_in_main_hand.amount == 1, "one kind of pizza per tray")
tap(p, b, hand, sneak=True)
ok(G.on_tray(b) == (8, "pepperoni") and hand.amount == 12 and "whole pie" in p.msgs[-1], "sneak: fills it to a whole pie")
tap(p, b, hand)
ok(G.on_tray(b)[0] == 8 and hand.amount == 12, "never more than 8")
tap(p, b)
ok(G.on_tray(b)[0] == 7 and p.inventory.item_in_main_hand == (G.PIZZA["pepperoni"], 1), "an empty hand takes exactly one slice, ready to eat")
tap(p, b, Stack("minecraft:stick", 1))
ok(G.on_tray(b)[0] == 6 and given == [(G.PIZZA["pepperoni"], 1)], "with something else in hand it goes to the inventory")
e = tap(p, b, Stack("minecraft:stone", 1), sneak=True)
ok(G.on_tray(b)[0] == 6 and not e.is_cancelled, "sneak with a block: places it like normal")
tap(p, b, cancelled=True)
ok(G.on_tray(b)[0] == 6, "plot rules: a cancelled tap does nothing")
given.clear()
trays.on_break(types.SimpleNamespace(block=b, player=p))
ok(given == [(G.PIZZA["pepperoni"], 6)], "breaking it gives the slices back")
empty = Block()
tap(p, empty)
ok(G.on_tray(empty)[0] == 0 and p.inventory.item_in_main_hand is None, "nothing comes off an empty tray")
last = Stack(G.PIZZA["veggie"], 1)
tap(p, empty, last)
ok(G.on_tray(empty) == (1, "veggie") and p.inventory.item_in_main_hand is None, "the last slice in the hand is used up")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
