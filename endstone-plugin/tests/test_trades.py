"""Trades: item for money (as before), money offers, asking for an item back, gifts, give-backs and offline delivery.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_trades.py"""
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
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", **k):
        self.title, self.content, self.buttons = title, content, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))
form_mod.ActionForm = Form
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import money
from endstone_galaxylink import trades as T

# ---------- fakes ----------
class Meta:
    has_display_name = has_enchants = has_lore = has_damage = False
    enchants = {}
class Stack:
    def __init__(self, id, amount):
        self.type, self.amount, self.data = types.SimpleNamespace(id=id), amount, 0
        self.item_meta = Meta()
class Inv:
    size = 36
    def __init__(self):
        self.slots = [None] * 36
    def get_item(self, i):
        return self.slots[i]
    def set_item(self, i, s):
        self.slots[i] = s
    def add_item(self, s):
        for i, x in enumerate(self.slots):
            if x is None:
                self.slots[i] = s
                return {}
        return {0: s}
    def count(self, id):
        return sum(s.amount for s in self.slots if s is not None and s.type.id == id)
class Player:
    def __init__(self, xuid, name):
        self.xuid, self.name, self.inventory, self.is_op, self.msgs = xuid, name, Inv(), False, []
    def send_message(self, m):
        self.msgs.append(m)
class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal = {}
    def get(self, x):
        return self.bal.get(str(x), 0)
    def add(self, x, n, c):
        self.bal[str(x)] = self.get(x) + c
    def take(self, x, c):
        if self.get(x) < c:
            return False
        self.bal[str(x)] = self.get(x) - c
        return True
    def balance_text(self, p):
        return "$0"
money.snapshot = lambda st: {"id": st.type.id, "amount": st.amount}
money.rebuild = lambda snap: Stack(snap["id"], int(snap["amount"]))
online = {}
plugin = types.SimpleNamespace(economy=Eco(), server=types.SimpleNamespace(online_players=[]), logger=types.SimpleNamespace(warning=print))
def set_online(*ps):
    plugin.server.online_players = list(ps)
tr = T.Trades(plugin)
eco = plugin.economy
A, B = Player("1", "Ann"), Player("2", "Bob")

# 1. the classic: item for money
A.inventory.set_item(0, Stack("minecraft:diamond", 16))
eco.bal = {"1": 0, "2": 50000}
set_online(A, B)
okc, _ = tr.create(1, "1", 0, "minecraft:diamond", 16, "2", "Bob", 10000)
ok(okc and A.inventory.count("minecraft:diamond") == 0, "item offer: held out of the seller's inventory")
okc, text = tr.accept(1, "2")
ok(okc and B.inventory.count("minecraft:diamond") == 16 and eco.get("1") == 10000 and eco.get("2") == 40000, "item for money: swapped")

# 2. item for an item ("16 diamonds for 8 emeralds")
A.inventory.set_item(0, Stack("minecraft:diamond", 16))
B.inventory = Inv(); B.inventory.set_item(3, Stack("minecraft:emerald", 5)); B.inventory.set_item(4, Stack("minecraft:emerald", 5))
okc, _ = tr.create(2, "1", 0, "minecraft:diamond", 16, "2", "Bob", 0, 0, "minecraft:emerald", 8)
ok(okc, "swap offer made with no price")
okc, text = tr.accept(2, "2")
ok(okc and B.inventory.count("minecraft:emerald") == 2 and A.inventory.count("minecraft:emerald") == 8 and B.inventory.count("minecraft:diamond") == 16, "swap: items moved both ways")
B.inventory.set_item(5, Stack("minecraft:emerald", 1))
A.inventory = Inv(); A.inventory.set_item(0, Stack("minecraft:gold_ingot", 4))
tr.create(3, "1", 0, "minecraft:gold_ingot", 4, "2", "Bob", 0, 0, "minecraft:emerald", 64)
okc, text = tr.accept(3, "2")
ok(not okc and "64x Emerald" in text and B.inventory.count("minecraft:emerald") == 3, "swap: not enough asked-for items, nothing taken")
set_online(A)
okc, text = tr.accept(3, "2")
ok(not okc and "online" in text, "swap: receiver must be online")
set_online(A, B)
tr.give_back(3, "declined")
ok(A.inventory.count("minecraft:gold_ingot") == 4, "declined: item back")

# 3. money for an item, the offerer offline
eco.bal = {"1": 20000, "2": 0}
set_online(B)
okc, _ = tr.create(4, "1", None, None, None, "2", "Bob", 0, 15000, "minecraft:emerald", 3, "Ann")
ok(okc and eco.get("1") == 5000, "money offer: taken from the offerer at once (offline is fine)")
okc, _ = tr.accept(4, "2")
ok(okc and eco.get("2") == 15000 and B.inventory.count("minecraft:emerald") == 0, "money offer accepted: receiver paid, items taken")
r = tr.row(4)
ok(eco.db.execute("SELECT seller_due FROM trades WHERE id = 4").fetchone()[0] == 1, "offline offerer: items wait for them")
A.inventory = Inv(); set_online(A, B)
tr.on_join(A)
ok(A.inventory.count("minecraft:emerald") == 3 and eco.db.execute("SELECT seller_due FROM trades WHERE id = 4").fetchone()[0] == 0, "items delivered on join")

# 4. a money offer that's declined comes back; rules
eco.bal = {"1": 10000}
tr.create(5, "1", None, None, None, "2", "Bob", 0, 5000, "minecraft:dirt", 1)
tr.give_back(5, "declined")
ok(eco.get("1") == 10000, "declined money offer refunded")
okc, text = tr.create(6, "1", None, None, None, "2", "Bob", 0, 0)
ok(not okc, "must offer something")
okc, text = tr.create(7, "1", None, None, None, "2", "Bob", 0, 5000)
ok(not okc, "money only with nothing back is refused (bank transfer instead)")
okc, text = tr.create(8, "1", None, None, None, "2", "Bob", 0, 999999, "minecraft:dirt", 1)
ok(not okc and "need" in text, "can't offer money you don't have")
A.inventory.set_item(1, Stack("minecraft:cake", 1))
okc, _ = tr.create(9, "1", 1, "minecraft:cake", 1, "2", "Bob", 0)
okc2, text = tr.accept(9, "2")
ok(okc and okc2 and "gift" in text, "an item with nothing asked back is a gift")
ok(T.Trades.wants({"price": 500, "want_id": "minecraft:emerald", "want_amount": 2}) == "$5.00 + 2x Emerald" or "2x Emerald" in T.Trades.wants({"price": 500, "want_id": "minecraft:emerald", "want_amount": 2}), "describes what's asked")

print("ALL PASSED" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
