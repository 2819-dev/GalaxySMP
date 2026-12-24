"""Seasonal Fashion: the add-on files match the catalog (wearable, no protection, worn texture and icon), seasons by date,
the outlet, stocking a clothing store, and the collection lore on every piece.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_fashion.py"""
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
inv_mod = types.ModuleType("endstone.inventory")
class Meta:
    def __init__(self):
        self.lore = []
class ItemStack:
    def __init__(self, item, amount):
        self.type, self.amount, self.max_stack_size, self.meta = item, amount, 1 if "fashion" in item else 64, Meta()
    @property
    def item_meta(self):
        return self.meta
    def set_item_meta(self, m):
        self.meta = m
inv_mod.ItemStack = ItemStack
sys.modules["endstone.inventory"] = inv_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import fashion_catalog as C
from endstone_galaxylink import fashion as F
from endstone_galaxylink import money

# ---------- the catalog ----------
ok(len(C.OUTFITS) == 12 and all(len(C.outfits_of(s)) == 3 for s in C.SEASONS), "three outfits for each of the four seasons")
ok(all(set(o["pieces"]) == set(C.SLOTS) for o in C.OUTFITS.values()), "every outfit has a hat, a top, bottoms and shoes")
ok(C.find("galaxysmp:fashion_aurora_head") == ("aurora", "head") and C.find("minecraft:stone") is None
   and C.find("galaxysmp:fashion_nope_head") is None, "find() reads item ids")

# ---------- the add-on files ----------
tex = json.load(open(os.path.join(rp, "textures", "item_texture.json")))["texture_data"]
for item, oid, slot in C.pieces():
    key = item.split(":")[1]
    it = json.load(open(os.path.join(bp, "items", key + ".json")))["minecraft:item"]
    comp = it["components"]
    good = (it["description"]["identifier"] == item and comp["minecraft:wearable"] == {"slot": C.WEAR_SLOT[slot], "protection": 0}
            and comp["minecraft:max_stack_size"] == 1 and comp["minecraft:icon"]["textures"]["default"] == "galaxysmp_" + key)
    att = json.load(open(os.path.join(rp, "attachables", key + ".json")))["minecraft:attachable"]["description"]
    worn = os.path.join(rp, att["textures"]["default"] + ".png")
    good = good and att["identifier"] == item and os.path.exists(worn) and ("galaxysmp_" + key) in tex
    good = good and os.path.exists(os.path.join(rp, "textures", "items", f"galaxysmp_{key}.png"))
    if not good:
        ok(False, f"files for {item}")
        break
else:
    ok(True, f"item, attachable, worn texture and icon for all {len(C.pieces())} pieces")
ok(not any("fashion" in f for f in os.listdir(os.path.join(bp, "recipes"))), "no crafting recipe for clothes")

try:
    from PIL import Image
    im = Image.open(os.path.join(rp, "textures", "models", "fashion", "aurora_head.png"))
    face = [im.getpixel((x, y))[3] for x in range(8, 16) for y in range(12, 16)]
    ok(im.size == (64, 32) and not any(face), "hats leave the face clear")
except ImportError:
    pass

# ---------- seasons ----------
D = datetime.date
ok(C.season_of(D(2026, 12, 21)) == ("winter", 2026) and C.season_of(D(2027, 2, 10)) == ("winter", 2026), "winter is Dec to Feb, named after December")
ok(C.season_of(D(2027, 4, 1)) == ("spring", 2027) and C.season_of(D(2027, 7, 4)) == ("summer", 2027)
   and C.season_of(D(2027, 10, 31)) == ("fall", 2027), "spring, summer, fall")
ok(C.season_end(D(2026, 12, 21)) == D(2027, 3, 1) and C.season_end(D(2027, 6, 1)) == D(2027, 9, 1), "season ends")

# ---------- the plugin ----------
class Eco:
    def __init__(self):
        self.cfg, self.bal = {}, {"1": 1_000_000}
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = v
    def get(self, x):
        return self.bal.get(str(x), 0)
    def charge(self, p, c, what=""):
        if self.bal.get(str(p.xuid), 0) < c:
            return False
        self.bal[str(p.xuid)] -= c
        return True
    def credit(self, p, c):
        self.bal[str(p.xuid)] = self.bal.get(str(p.xuid), 0) + c
class Prog:
    day = D(2026, 12, 21)
    def today(self):
        return self.day
class Log:
    def warning(self, m):
        print("warn", m)
class Plugin:
    economy, progress, logger = Eco(), Prog(), Log()
class Player:
    xuid, name, is_op = "1", "Steve", False
    def __init__(self):
        self.forms, self.msgs = [], []
    def send_form(self, f):
        self.forms.append(f)
    def send_message(self, m):
        self.msgs.append(m)

given = []
money.give = lambda p, stacks: given.extend(stacks) or 0
plug = Plugin()
fa = F.Fashion(plug)
p = Player()
ok(fa.season()[0] == "winter" and fa.name() == "Winter 2026-27" and fa.outfits() == ["aurora", "cabin", "gala"], "the winter collection is on")
fa.menu(p)
ok(len([b for b in p.forms[-1].buttons if b[1] == F.ICON]) == 3, "the menu shows the season's three outfits")

fa.outlet_buy(p, "aurora", list(C.SLOTS))
cost = sum(F.outlet_price(s) for s in C.SLOTS)
ok(plug.economy.bal["1"] == 1_000_000 - cost and len(given) == 4, "the outlet sells a whole outfit at twice wholesale")
ok(given[0].meta.lore and "Winter Collection" in given[0].meta.lore[0], "pieces carry their collection lore")
given.clear()
fa.outlet_buy(p, "beach", ["head"])
ok(not given, "out-of-season outfits can't be bought")

before = plug.economy.bal["1"]
fa.place_order(p, {"id": 7, "name": "Threads", "ticker": "THR"}, "cabin", ["chest"], 10)
ok(plug.economy.bal["1"] == before - 10 * C.WHOLESALE["chest"] and len(given) == 10, "stocking a store charges wholesale")
st = fa.stores()
ok(st.get("7", {}).get("pieces") == 10 and st["7"]["owner"] == "Steve", "the store is listed for the season")
fa.place_order(p, {"id": 7, "name": "Threads", "ticker": "THR"}, "cabin", list(C.SLOTS), 2)
ok(fa.stores()["7"]["pieces"] == 18, "more stock adds up")
given.clear()
plug.economy.bal["1"] = 10
fa.place_order(p, {"id": 7, "name": "Threads", "ticker": "THR"}, "cabin", ["head"], 1)
ok(not given and plug.economy.bal["1"] == 10, "no money, no stock")

plug.economy.cfg[F.CONFIG] = "summer"
ok(fa.outfits() == ["beach", "festival", "sailor"] and fa.stores() == {}, "staff can switch the season; stores are per season")
plug.economy.cfg[F.CONFIG] = None
Prog.day = D(2027, 3, 2)
ok(fa.season()[0] == "spring" and fa.stores() == {}, "a new season starts with no stores")
stacks = money.make_stacks("minecraft:stone", 3)
ok(stacks[0].meta.lore == [], "other items get no lore")

print("FAILED" if fails else "ALL PASSED", fails)
sys.exit(1 if fails else 0)
