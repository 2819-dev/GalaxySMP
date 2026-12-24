"""Post Office, friend alerts and profiles: letters and parcels to offline players (picked up once, taken back,
daily limit), the Mailbox block in both packs with no recipe, friend join/leave alerts with their switch, and the
website part of a profile.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_postoffice.py"""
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
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.buttons, self.controls, self.on_submit = title, content, [], controls, on_submit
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
    setattr(form_mod, n, lambda *a, **k: (n, a))
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import postoffice as PO
from endstone_galaxylink import money

# ---------- stand-ins ----------
class Stack:
    def __init__(self, item, n):
        self.type, self.amount = item, n
money.item_id = lambda s: s.type
money.item_label = lambda s: s.type.split(":")[-1].replace("_", " ").title()
money.snapshot = lambda s: {"id": s.type, "amount": s.amount}
money.rebuild = lambda snap: Stack(snap["id"], snap["amount"])
def give(player, stacks):
    for s in (stacks if isinstance(stacks, list) else [stacks]):
        player.inventory.add(s)
money.give = give

class Inv:
    size = 36
    def __init__(self, items=None):
        self.slots = [None] * 36
        for i, s in enumerate(items or []):
            self.slots[i] = s
    def get_item(self, i):
        return self.slots[i]
    def set_item(self, i, s):
        self.slots[i] = s
    def add(self, s):
        self.slots[self.slots.index(None)] = s

class Player:
    is_op = False
    def __init__(self, xuid, name, items=None):
        self.xuid, self.name, self.unique_id = xuid, name, "uid-" + xuid
        self.inventory, self.msgs, self.forms = Inv(items), [], []
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE balances (xuid TEXT PRIMARY KEY, name TEXT, cents INTEGER NOT NULL, updated REAL)")
db.executemany("INSERT INTO balances VALUES (?, ?, 0, 0)", [("1", "Steve"), ("2", "Alex"), ("3", "Off Line")])
online = []
requests = []
plugin = types.SimpleNamespace(server=types.SimpleNamespace(online_players=online), logger=types.SimpleNamespace(warning=print),
                               _request=lambda path, body: requests.append((path, body)) or (200, {"ok": True}))
po = PO.PostOffice(plugin, db)
po.notify_website = lambda xuid, name, kind: requests.append(("/api/plugin/post-notify", {"xuid": xuid, "kind": kind}))
steve = Player("1", "Steve", [Stack("minecraft:diamond", 5), Stack("minecraft:oak_log", 16)])
online.append(steve)

# ---------- finding players (online or not) ----------
ok(po.find_player("alex") == ("2", "Alex"), "finds an offline player by name, any case")
ok(po.find_player(".off line") == ("3", "Off Line"), "names with spaces and a leading dot")
ok(po.find_player("nobody") is None, "nobody by that name")

# ---------- a letter to an offline player ----------
po.deliver(steve, "letter", ("2", "Alex"), "Hi", "See you at spawn")
ok(po.waiting("2") == (1, 0), "Alex has one new letter")
ok(requests[-1][0] == "/api/plugin/post-notify" and requests[-1][1]["kind"] == "letter", "the website is told (notification)")
alex = Player("2", "Alex")
online.append(alex)
po.on_join(alex)
ok(any("1 new letter" in m for m in alex.msgs), "told about it on join: " + alex.msgs[-1])
mid = po.inbox("2")[0]["id"]
po.open(alex, mid)
ok(po.waiting("2") == (0, 0) and po.inbox("2"), "opening it marks it read (it stays in the inbox)")
ok(PO.wrap("one two three " * 10, 20) and all(len(l) <= 20 for l in PO.wrap("one two three " * 10, 20)), "letters wrap for a paper note")

# ---------- a parcel: items leave right away, picked up once ----------
form = None
po.parcel(steve)
form = steve.forms[-1]
form.on_submit(steve, json.dumps(["Alex", 1, 2, 0, "for your house"]))
ok(steve.inventory.get_item(0) is None and steve.inventory.get_item(1) is None, "the items left the sender's inventory")
p = [m for m in po.inbox("2") if m["kind"] == "parcel"][0]
ok(p["label"] == "5x Diamond, 16x Oak Log", "parcel label: " + p["label"])
ok(any("parcel from" in m.lower() for m in alex.msgs), "Alex (online) hears about it right away")
alex.inventory.slots = [Stack("minecraft:dirt", 1)] * 35 + [None]
po.pick_up(alex, p["id"])
ok(po.get(p["id"])["status"] == "waiting", "not picked up without room (needs 2 slots, has 1)")
alex.inventory.slots = [None] * 36
po.pick_up(alex, p["id"])
ok(po.get(p["id"])["status"] == "done" and alex.inventory.get_item(0).type == "minecraft:diamond", "picked up into the inventory")
po.pick_up(alex, p["id"])
ok(sum(1 for s in alex.inventory.slots if s) == 2, "can't pick the same parcel up twice")

# ---------- taking a parcel back ----------
steve.inventory.slots[5] = Stack("minecraft:emerald", 3)
po.parcel(steve)
steve.forms[-1].on_submit(steve, json.dumps(["Off Line", 1, 0, 0, ""]))
pid = po.sent_list("1")[0]["id"]
ok(steve.inventory.get_item(5) is None and po.get(pid)["kind"] == "parcel", "parcel to an offline player")
po.take_back(steve, pid)
ok(po.get(pid)["status"] == "returned" and any(s and s.type == "minecraft:emerald" for s in steve.inventory.slots), "taken back by the sender")
po.take_back(steve, pid)
ok(sum(1 for s in steve.inventory.slots if s and s.type == "minecraft:emerald") == 1, "only once")
ok(po.get(pid)["to_xuid"] == "3" and po.inbox("3") == [], "and it left the recipient's inbox")

# ---------- rules ----------
ok(po.recipient(steve, "steve") is None, "no mail to yourself")
ok(PO.clean_text("§cHi\nthere", 40) == "cHi there", "no colour codes or line breaks")
for _ in range(PO.SEND_PER_DAY):
    po.post("letter", "1", "Steve", "2", "Alex", "x", "y")
ok(not po.can_send(steve), f"at most {PO.SEND_PER_DAY} a day")

# ---------- the Mailbox block: both packs, no recipe ----------
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
b = json.load(open(os.path.join(bp, "blocks", "mailbox.json")))["minecraft:block"]
ok(b["description"]["identifier"] == PO.MAILBOX, "the block is " + PO.MAILBOX)
geo = json.load(open(os.path.join(rp, "models", "blocks", "galaxysmp_mailbox.geo.json")))["minecraft:geometry"][0]
ok(geo["description"]["identifier"] == b["components"]["minecraft:geometry"], "geometry matches")
ok("galaxysmp_mailbox" in terrain and os.path.exists(os.path.join(rp, "textures", "blocks", "galaxysmp_mailbox.png")), "texture")
ok("tile.galaxysmp:mailbox.name=Mailbox" in lang, "named Mailbox")
ok(not os.path.exists(os.path.join(bp, "recipes", "mailbox.json")), "no crafting recipe (staff place them)")

# ---------- friend alerts ----------
from endstone_galaxylink import social as SO
plugin.economy = types.SimpleNamespace(db=db)
so = SO.Social(plugin)
so.state = {"uid-1": {"linked": True, "friends": [{"xuid": "2", "name": "Alex"}]}, "uid-2": {"linked": True, "friends": [{"xuid": "1", "name": "Steve"}]}}
alex.msgs.clear(); steve.msgs.clear()
so.friends_joined(steve)
ok(any("Steve" in m and "joined" in m for m in alex.msgs), "a friend hears you joined")
ok(any("Friends online" in m and "Alex" in m for m in steve.msgs), "you see which friends are on")
so.friends_joined(steve)
ok(sum("joined" in m for m in alex.msgs) == 1, "only once per join")
so.set_alerts(alex, False)
alex.msgs.clear()
so.friends_left(steve)
ok(not alex.msgs, "alerts can be switched off")
so.set_alerts(alex, True)
so.friends_left(steve)
ok(any("left" in m for m in alex.msgs), "and on again: a friend hears you left")

# ---------- profiles: the website part ----------
from endstone_galaxylink import cards as CA
web = {"linked": True, "role": "Moderator", "friends": 4, "bio": "I build castles", "interests": ["Building"],
       "badges": ["Owner", "Early Supporter"], "companies": [{"name": "Galaxy Bakery", "title": "Founder"}, {"name": "Shop Co", "title": "Cashier"}]}
text = "\n".join(CA.web_lines(web))
for want in ("Moderator", "Founder of Galaxy Bakery", "Cashier at Shop Co", "Early Supporter", "I build castles", "Building", "Friends"):
    ok(want in text, f"profile shows {want}")
ok(CA.web_lines(None) == [] and CA.web_lines({}) == [], "no website part when it can't be loaded")

print("\nALL PASS" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
