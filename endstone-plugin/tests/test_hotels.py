"""Hotels: finding rooms, who gets in, nights and money, checkout.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_hotels.py"""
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
sys.modules["endstone"] = types.ModuleType("endstone")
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
    def click(self, label, p):
        next(b for b in self.buttons if label in b[0])[2](p)
    def has(self, label):
        return any(label in b[0] for b in self.buttons)
form_mod.ActionForm = form_mod.ModalForm = Form
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: a)
sys.modules["endstone.form"] = form_mod
ev = types.ModuleType("endstone.event")
class PIE:
    class Action:
        RIGHT_CLICK_BLOCK, RIGHT_CLICK_AIR, LEFT_CLICK_BLOCK = 1, 2, 3
ev.PlayerInteractEvent = PIE
sys.modules["endstone.event"] = ev
lev = types.ModuleType("endstone.level")
lev.Location = lambda d, x, y, z, pitch=0, yaw=0: types.SimpleNamespace(x=x, y=y, z=z, pitch=pitch, yaw=yaw)
sys.modules["endstone.level"] = lev
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import hotels as H
from endstone_galaxylink import money
from endstone_galaxylink.plots import Plots
from endstone_galaxylink.restaurants import Restaurants

# ---------- a small building: hallway z 1-2, rooms z 4-8 with a bathroom, walls of stone, y 1-3 ----------
W = {}
def box(t, x1, y1, z1, x2, y2, z2):
    for x in range(x1, x2 + 1):
        for y in range(y1, y2 + 1):
            for z in range(z1, z2 + 1):
                W[(x, y, z)] = t
box("minecraft:stone", 0, 0, 0, 20, 4, 12)
box("minecraft:air", 1, 1, 1, 19, 3, 2)      # hallway
box("minecraft:air", 1, 1, 4, 5, 3, 8)       # room 101
box("minecraft:air", 1, 1, 10, 3, 3, 11)     # its bathroom
box("minecraft:air", 7, 1, 4, 11, 3, 8)      # room 102
box("minecraft:air", 13, 1, 4, 17, 3, 8)     # a room with a hole in the roof
box("minecraft:air", 15, 4, 6, 15, 4, 6)
for x, z in ((3, 3), (2, 9), (9, 3), (15, 3)):
    box("minecraft:oak_door", x, 1, z, x, 2, z)
box("minecraft:birch_door", 6, 1, 6, 6, 2, 6)   # a connecting door between 101 and 102
W[(1, 1, 8)] = "galaxysmp:home_bed"
W[(5, 1, 8)] = "minecraft:chest"
W[(0, 2, 1)] = "minecraft:oak_door"             # the lobby door
for x in (4, 10, 14):
    W[(x, 2, 2)] = H.LOCK
kind = lambda x, y, z: W.get((x, y, z), "minecraft:air")
inside = lambda x, y, z: 0 <= x <= 20 and 0 <= z <= 12 and -64 <= y <= 60
c101, why = H.scan_room(kind, (4, 2, 2), inside)
ok(why is None and (3, 1, 6) in c101 and (2, 1, 10) in c101, "a room and its bathroom are found from the hallway lock")
ok(not any(z < 3 for _, _, z in c101), "the hallway isn't part of the room")
ok((9, 1, 6) not in c101, "the room behind a connecting door stays its own room")
ok((1, 1, 8) in c101 and (5, 1, 8) in c101, "furniture is part of the room")
ok(H.unpack(H.pack(c101)) == c101 and len(H.pack(c101)) < 40, "rooms pack small and come back the same")
bad, why = H.scan_room(kind, (14, 2, 2), inside)
ok(bad is None and "isn't closed" in why, "a room with a hole is refused")
bad, why = H.scan_room(kind, (18, 2, 1), inside)
ok(bad is None and "next to the room's door" in why, "a lock without a door is refused")
ok(H.jobs_of({"role": "employee", "title": "Receptionist"}) == {"desk", "keys"} and H.jobs_of({"role": "employee", "title": "Housekeeper"}) == {"keys"}
   and not H.jobs_of({"role": "employee", "title": "Cook"}) and not H.jobs_of(None), "jobs by title")
ok(H.next_number({}) == "101" and H.next_number({"204": 1}) == "205", "room numbers suggested")
ok(not H.is_door("galaxysmp:doorbell") and not H.is_door("galaxysmp:door_lock") and H.is_door("galaxysmp:glass_door_block"), "what counts as a door")
ok(H.is_open("minecraft:bed") and not H.is_open("minecraft:bedrock"), "bedrock is a wall, a bed isn't")

# ---------- the plugin side ----------
class Block:
    def __init__(self, x, y, z):
        self.x, self.y, self.z, self.dimension = x, y, z, D
        self.st = STATES.setdefault((x, y, z), {})
    @property
    def type(self): return kind(self.x, self.y, self.z)
    @property
    def data(self): return types.SimpleNamespace(block_states=self.st)
    def set_data(self, d): STATES[(self.x, self.y, self.z)] = d[1]
STATES = {}
class Dim:
    name = "Overworld"
    def get_block_at(self, x, y, z): return Block(x, y, z)
D = Dim()
class Inv:
    size = 36
    def __init__(self): self.s = []
    def get_item(self, i): return self.s[i] if i < len(self.s) else None
class P:
    def __init__(self, name, xuid, x=10, z=1):
        self.name, self.xuid, self.unique_id, self.is_op, self.is_sneaking = name, xuid, name, False, False
        self.location, self.dimension, self.msgs, self.forms, self.inventory = lev.Location(D, x + .5, 1, z + .5), D, [], [], Inv()
    def send_message(self, m): self.msgs.append(m)
    send_popup = send_message
    def send_form(self, f): self.forms.append(f)
    def teleport(self, l): self.location = l
class Eco:
    def __init__(self): self.cfg, self.bal = {}, {}
    def get_config(self, k): return json.loads(self.cfg[k]) if k in self.cfg else None
    def set_config(self, k, v): self.cfg[k] = json.dumps(v)
    def add(self, x, n, c): self.bal[str(x)] = self.bal.get(str(x), 0) + c
    def charge(self, p, c, what=""):
        if self.bal.get(str(p.xuid), 0) < c: return False
        self.bal[str(p.xuid)] -= c; return True
    def balance_text(self, p): return "$0"
PLOT = {"id": 7, "owner": "1", "owner_name": "Owner", "kind": "plot", "dim": "Overworld", "x1": 0, "x2": 20, "z1": 0, "z2": 12, "bottom": -64, "top": 60, "members": {}}
owner, guest, friend, thief, desk = P("Owner", "1"), P("Guest", "2"), P("Friend", "3"), P("Thief", "4"), P("Reception", "5")
plugin = types.SimpleNamespace(economy=Eco(), business=None, towns=None, teams=None, logger=types.SimpleNamespace(warning=print))
plugin.server = types.SimpleNamespace(online_players=[owner, guest, friend, thief, desk], level=types.SimpleNamespace(dimensions=[D]),
                                      create_block_data=lambda t, st: (t, st))
commands = []
safety = types.ModuleType("endstone_galaxylink.safety")
safety.run_cmd = lambda plugin, line, quiet=False: commands.append(line)
sys.modules["endstone_galaxylink.safety"] = safety
plots = Plots.__new__(Plots)
plots.plugin, plots.plots, plots._index = plugin, {7: PLOT}, None
plugin.plots = plots
plugin.restaurants = Restaurants(plugin)
plugin.hotels = hs = H.Hotels(plugin)
eco = plugin.economy
class Card:
    type = H.CARD
    def __init__(self, code): self.item_meta = types.SimpleNamespace(lore=["x", H.CARD_MARK + code], has_lore=True)
H.Hotels.make_card = lambda self, h, no, code: Card(code)
money.item_id = lambda s: str(s.type)
money.give = lambda p, s: p.inventory.s.append(s) or 0
def tap(p, x, y, z, item=None):
    """The plugin's own order: hotel blocks, the plot rules, then the hotel's check. True when the tap went through."""
    hs.last_tap.clear()
    e = types.SimpleNamespace(player=p, block=Block(x, y, z), action=1, has_block=True, item=item, has_item=item is not None, is_cancelled=False)
    if hs.on_interact(e):
        return None
    plots.on_interact(e)
    hs.check(e)
    return not e.is_cancelled

ok(not tap(guest, 0, 2, 1), "before the hotel: strangers can't use doors in the plot")
hs.settings_form(owner, PLOT, [])
owner.forms[-1].on_submit(owner, json.dumps([0, "Galaxy Hotel", True, "10"]))
h = hs.hotels["7"]
for lock in ((4, 2, 2), (10, 2, 2)):
    tap(owner, *lock)
    owner.forms[-1].on_submit(owner, json.dumps(["" if lock[0] == 0 else str(101 + (lock[0] > 5)), "50"]))
ok(list(h["rooms"]) == ["101", "102"] and h["rooms"]["101"]["price"] == 5000, "tapping a lock adds the room behind it")
tap(owner, 4, 2, 2)
ok("Room 101" in owner.forms[-1].title, "tapping it again opens the room")
ok(tap(guest, 0, 2, 1) and not tap(guest, 3, 1, 3), "lobby doors open for everyone, room doors don't")

eco.bal["2"] = 20000
hs.check_in(guest, "7", "101", 3, 5000)
ok(eco.bal["2"] == 5000 and eco.bal["1"] == 5000, "three nights paid, the hotel gets the first")
ok(STATES[(4, 2, 2)][H.TAKEN] is True, "the lock's light is red")
ok(tap(guest, 3, 1, 3) and tap(guest, 3, 2, 3) and tap(guest, 5, 1, 8) and tap(guest, 1, 1, 8), "the guest's door, chest and bed work")
ok(not tap(guest, 9, 1, 3) and not tap(guest, 6, 1, 6), "other rooms stay locked, also through a connecting door")
ok(not tap(thief, 3, 1, 3) and not tap(thief, 5, 1, 8), "a stranger can't open the door or the chest")
PLOT["members"]["thief"] = {"name": "Thief", "role": "visitor"}
ok(not tap(thief, 3, 1, 3) and not tap(thief, 5, 1, 8), "nor can a plot Visitor")
PLOT["members"].clear()
thief.location = lev.Location(D, 3.5, 1, 5.5)
ok(tap(thief, 3, 1, 3), "someone inside can always get out")
ok(not tap(guest, 3, 0, 5, types.SimpleNamespace(type="minecraft:lava_bucket", item_meta=None)), "guests can't build")
hs.extra_card(guest, "7", "101")
friend.inventory.s.append(guest.inventory.s[-1])
ok(tap(friend, 3, 1, 3), "a friend with a key card gets in")
hs.new_code(guest, "7", "101")
ok(not tap(friend, 3, 1, 3) and tap(guest, 3, 1, 3), "a new card cancels the old ones")
hs.check_in(friend, "7", "101", 1, 5000)
ok(h["rooms"]["101"]["booking"]["name"] == "Guest", "a taken room can't be booked")

b = h["rooms"]["101"]["booking"]
b["start"] -= H.NIGHT + 5; b["until"] -= H.NIGHT + 5
hs.tick(); hs.tick()
ok(eco.bal["1"] == 10000 and len(b["due"]) == 1, "the second night is paid once, when it starts")
hs.book_form(guest, "7", "101", True)
guest.forms[-1].on_submit(guest, json.dumps([0]))
ok(eco.bal["2"] == 0 and len(b["due"]) == 2 and b["nights"] == 4, "staying longer adds a night")
hs = plugin.hotels = H.Hotels(plugin); h = hs.hotels["7"]; b = h["rooms"]["101"]["booking"]
ok(tap(guest, 3, 1, 3) and not tap(thief, 9, 1, 3), "everything is still there after a restart")
guest.location = lev.Location(D, 3.5, 1, 5.5)

# room service
rest = plugin.restaurants
rest.rests["7"] = {"plot": "7", "owner": "1", "owner_name": "Owner", "name": "Kitchen", "open": True, "cut": 10, "company": 9, "menu": [{"item": "galaxysmp:burger", "price": 100}]}
eco.bal["2"] = 100
rest.place_order(guest, "7", "galaxysmp:burger", 1, 0)
o = next(iter(rest.orders.values()))
ok(o["room"] == "101" and "in room 101" in owner.msgs[-1], "room service tells the kitchen the room")
rest.checks[("5", "9")] = (time.time(), {"role": "employee", "title": "Waiter"})
ok(tap(desk, 3, 1, 3), "the waiter with the order can open the door")
rest.cancel(guest, o["id"])
ok(not tap(desk, 3, 1, 3), "without an order the waiter can't")

hs.end_stay(h, "101")
ok(eco.bal["2"] == 100 + 10000 and h["rooms"]["101"]["booking"] is None, "checking out early refunds nights that haven't started")
ok(guest.location.z < 3, "the guest is moved to the lobby")
ok(hs.spawns == {"2"}, "their respawn point in the room is remembered")
ok(not tap(guest, 3, 1, 3) and h["history"][0]["nights"] == 2 and h["history"][0]["paid"] == 10000, "the card stops working and the stay is in the history")

# staff check-in, license, ending
h["cut"] = 10
hs.check_in(guest, "7", "102", 1, 5000, ("5", "Reception"))
ok(eco.bal["5"] == 500 and eco.bal["1"] == 14500, "the front desk earns its cut of the first night")
h["rooms"]["102"]["booking"]["until"] = time.time() - 1
hs.tick()
ok(h["rooms"]["102"]["booking"] is None, "a stay ends by itself")
ok(commands == ['clearspawnpoint "Guest"'] and not hs.spawns, "a respawn point left in a room is cleared")
plugin.bank = types.SimpleNamespace(licenses_required=True, licensed=lambda c, k: k == "hotel" and c == 9, banked=lambda c: False)
hs.check_in(guest, "7", "102", 1, 5000)
ok(h["rooms"]["102"]["booking"] is None and "isn't taking guests" in guest.msgs[-1], "no Hotel license: no new guests")
h["company"] = 9
hs.check_in(guest, "7", "102", 1, 5000)
ok(h["rooms"]["102"]["booking"] is not None, "with the license guests can check in")
before = eco.bal["2"]
eco.bal["3"] = 10000
hs.check_in(friend, "7", "101", 2, 5000)
PLOT["owner"] = "8"
hs.tick()
ok("7" not in hs.hotels and eco.bal["3"] == 5000, "the plot changed hands: the hotel closes and unused nights go back")

# ---------- the add-on ----------
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
lock = json.load(open(os.path.join(bp, "blocks", "key_card_lock.json")))["minecraft:block"]["description"]
ok(lock["identifier"] == H.LOCK and lock["states"] == {H.TAKEN: [False, True]}, "the lock has the state the plugin sets")
ok(json.load(open(os.path.join(bp, "blocks", "hotel_desk.json")))["minecraft:block"]["description"]["identifier"] == H.DESK, "the desk block")
ok(json.load(open(os.path.join(bp, "items", "room_key.json")))["minecraft:item"]["description"]["identifier"] == H.CARD
   and not os.path.exists(os.path.join(bp, "recipes", "room_key.json")), "the key card can't be crafted")
print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
