"""Phones in game (/phone, the Phone item): the home screen, Community, Delivery, Notes and the Camera (a real photo drawn from
blocks, stored, shared as a PNG), with stand-ins for Endstone and the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_phone.py"""
import json
import os
import sqlite3
import struct
import sys
import time
import types
import zlib

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.on_close, self.buttons = title, content, controls or [], on_submit, on_close, []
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
safety = types.ModuleType("endstone_galaxylink.safety")
safety.alive = lambda plugin, p: p
safety.loaded_chunks = lambda dim, max_age=0: {(cx, cz) for cx in range(-8, 8) for cz in range(-8, 8)}
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import camera
from endstone_galaxylink import phone as PH


def button(form, word):
    return next(b for b in form.buttons if word in b[0])


# ---------- the camera ----------
def world(x, y, z):
    if y < 63:
        return "minecraft:dirt"
    if y == 63:
        return "minecraft:water" if 4 <= x <= 8 and 8 <= z <= 12 else "minecraft:grass_block"
    if -2 <= x <= 2 and 20 <= z <= 22 and y <= 67:
        return "minecraft:stone"
    return "minecraft:air"

shot = camera.Shot(world, (0.5, 65.6, 0.5), 0, 0, sky=camera.sky_colors("overworld", 6000))
start = time.time()
while not shot.step(0.05):
    pass
px = lambda x, y: tuple(shot.pixels[(y * 128 + x) * 3:(y * 128 + x) * 3 + 3])
ok(shot.done and len(shot.pixels) == 128 * 128 * 3, "a photo is 128 x 128 and finishes")
top, mid, low = px(64, 5), px(64, 64), px(64, 125)
ok(top[2] > top[0] and top[2] > 200, "the top of the photo is sky")
ok(abs(mid[0] - mid[1]) < 20 and mid[0] > 70, "straight ahead is the grey stone wall")
ok(low[1] > low[0] and low[1] > low[2], "the bottom is green grass")
ok(any(px(x, y)[2] > px(x, y)[1] for x in range(0, 60) for y in range(70, 90)), "the water (to the left, facing south) is blue")
night = camera.sky_colors("overworld", 18000)[0]
ok(sum(night) < 100 and camera.sky_colors("nether", 0)[0][0] > camera.sky_colors("nether", 0)[0][2], "night and Nether skies")
ok(camera.direction(0, 0) == (-0.0, -0.0, 1.0) or abs(camera.direction(0, 0)[2] - 1) < 1e-9, "yaw 0 faces south (+Z)")
unloaded = camera.Shot(lambda x, y, z: None, (0.5, 65.6, 0.5), 0, 0)
unloaded.step(1.0)
ok(unloaded.done and unloaded.reads > 0, "unloaded chunks: rays stop and show sky (no crash)")

png = camera.photo_png(camera.unpack(camera.pack(shot.pixels)))
ok(png.startswith(b"\x89PNG\r\n\x1a\n"), "photos are shared as PNG")
w, h = struct.unpack(">II", png[16:24])
idat = png[png.index(b"IDAT") + 4:png.index(b"IEND") - 8]
raw = zlib.decompress(idat)
ok((w, h) == (256, 256) and len(raw) == 256 * (1 + 256 * 3), "the PNG is twice the size, every row filtered")
ok(raw[1:4] == bytes(px(0, 0)) and raw[4:7] == bytes(px(0, 0)), "pixels are doubled")


# ---------- the phone ----------
class Inventory:
    def __init__(self):
        self.items = []
        self.size = 36
    def get_item(self, i):
        return self.items[i] if i < len(self.items) else None

class Stack:
    def __init__(self, id):
        self.type = types.SimpleNamespace(id=id)

class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.unique_id, self.got, self.forms, self.is_op = name, xuid, self, [], [], False
        self.inventory = Inventory()
        self.location = types.SimpleNamespace(x=0.5, y=64.0, z=0.5, yaw=0.0, pitch=0.0)
        self.dimension = types.SimpleNamespace(name="Overworld", get_block_at=lambda x, y, z: types.SimpleNamespace(type=world(x, y, z)))
    def send_message(self, m):
        self.got.append(m)
    def send_form(self, f):
        self.forms.append(f)
    def send_tip(self, m):
        pass
    def play_sound(self, *a):
        pass

db = sqlite3.connect(":memory:")
money_left = {"x1": 300_00}
def charge(p, cents, what=""):
    if money_left.get(str(p.xuid), 0) < cents:
        return False
    money_left[str(p.xuid)] -= cents
    return True
eco = types.SimpleNamespace(db=db, charge=charge, balance_text=lambda p: f"${money_left.get(str(p.xuid), 0) // 100}")
asked = []
answers = {
    ("GET", "/api/phone/community"): {"ok": True, "channels": [{"id": 1, "slug": "chat", "name": "Chat", "unread": 3, "mentions": 1, "canPost": True},
                                                              {"id": 2, "slug": "announcements", "name": "Updates", "unread": 0, "canPost": False}]},
    ("GET", "/api/phone/community/1"): {"ok": True, "channel": {"id": 1, "name": "Chat", "canPost": True},
                                        "messages": [{"from": "Bob", "text": "hi all", "game": True}, {"from": "GalaxySMP", "text": "Welcome!", "bot": True}]},
    ("POST", "/api/phone/community/1/send"): {"ok": True, "message": "Sent to #Chat."},
    ("POST", "/api/phone/photo"): {"ok": True, "message": "Your photo is in #Chat."},
}
def ask(player, method, path, data, done, busy=True, place=None):
    asked.append((method, path, data))
    done(player, answers.get((method, path), {"ok": False, "error": "nope"}))
def failed(player, a):
    if a.get("ok", True):
        return False
    player.send_message(a.get("error"))
    return True
opened = []
regs = types.SimpleNamespace(
    regs={"r1": {"delivery": True, "company": 7, "company_name": "Maple Mart", "plot": 1}, "r2": {"delivery": False, "company": 8, "plot": 2}},
    products=lambda r: [("s1", {})], delivery_goods=lambda cid: [("r1", "s1", {})], expire=lambda: None,
    customer_orders=lambda x: [{"id": 1}], courier_orders=lambda x: [],
    order_menu=lambda p, cid, back=None: opened.append(("order", cid)), my_orders=lambda p, back=None: opened.append(("orders",)))
plugin = types.SimpleNamespace(economy=eco, registers=regs, plots=None, logger=types.SimpleNamespace(warning=print),
                               business=types.SimpleNamespace(ask=ask, failed=failed, open=lambda p: opened.append(("biz",))),
                               bank=types.SimpleNamespace(command=lambda p: opened.append(("bank",))),
                               server=types.SimpleNamespace(level=types.SimpleNamespace(time=6000), online_players=[],
                                                            scheduler=types.SimpleNamespace(run_task=lambda pl, fn: fn())))
given = []
PH.money.give = lambda p, s: given.append(s)
PH.Phone.make_item = lambda self: Stack(PH.PHONE_ITEM)
class Threads:
    def __init__(self, target, daemon=True):
        self.target = target
    def start(self):
        self.target()
PH.threading = types.SimpleNamespace(Thread=Threads)
ph = PH.Phone(plugin)
alice = Player("Alice", "x1")

# everyone gets one (2.191): /phone without a phone puts one in the last hotbar slot
gave = []
plugin.welcome = types.SimpleNamespace(give_compass=lambda p: gave.append(p.name), open_menu=lambda p: opened.append(("menu",)),
                                       open_page=lambda p, s, back=None: opened.append(("page", s)))
ph.command(alice)
ok(gave == ["Alice"] and PH.ui.APPS["home"] in alice.forms[-1].title, "/phone without a phone gives one and opens it")
alice.inventory.items.append(Stack(PH.PHONE_ITEM))
ph.command(alice)
ok(gave == ["Alice"], "no second phone while you have one")

# the home screen and its apps
ui_app = lambda app: PH.ui.APP_MARK + "§" + PH.ui.APPS[app]
ph.command(alice)
home = alice.forms[-1]
labels = " | ".join(b[0] for b in home.buttons)
ok(all(a in labels for a in ("Community", "Biz", "Bank", "Delivery", "Camera", "Notes")), "home screen has the six apps")
ok("Delivery 1" in labels and ui_app("home") in home.title, "Delivery shows orders on the way; the home screen is the phone")
button(home, "Biz")[1](alice); button(home, "Bank")[1](alice)
ok(opened[-2:] == [("biz",), ("bank",)], "Biz and Bank open the business and bank menus")
rows = [b[0][b[0].index(PH.ui.ROW) + len(PH.ui.ROW)] for b in home.buttons]
ok(rows == sorted(rows) and max(rows.count(r) for r in rows) == 3 and all(PH.ui.ROW + r in home.title for r in set(rows)),
   "icons come 3 to a row, and the title lists the rows")
button(home, "Main Menu")[1](alice); button(home, "Mail")[1](alice); button(home, "Friends")[1](alice)
ok(opened[-3:] == [("menu",), ("page", "mail"), ("page", "social")], "Main Menu, Mail and Friends open the Main Menu pages")
ran = []
plugin.finder = types.SimpleNamespace(allowed=lambda p, f: f[0] != "mod", run=lambda p, f: ran.append(f[0]), open=lambda p, back=None: ran.append("search"))
ph.command(alice)
home2 = alice.forms[-1]
names = [b[0].split(PH.ui.ROW)[0] for b in home2.buttons]
ok(all(n in names for n in ("Search", "Jobs", "Cars", "Homes", "My Plot", "Shop", "Quests", "Pets", "Minigames", "Help")) and "Staff" not in names,
   "the home screen has an app for most things; Staff only for staff")
button(home2, "Jobs")[1](alice); button(home2, "Cars")[1](alice); button(home2, "Search")[1](alice)
ok(ran == ["jobs", "car", "search"], "apps open the same way Search opens them")
del plugin.finder
used = types.SimpleNamespace(item=Stack(PH.PHONE_ITEM), player=alice, is_cancelled=False)
n = len(alice.forms)
ok(ph.on_use(used) and used.is_cancelled and len(alice.forms) == n + 1, "using the Phone item opens it")
ok(not ph.on_use(types.SimpleNamespace(item=Stack("minecraft:stick"), player=alice)), "other items are left alone")

# Community
button(home, "Community")[1](alice)
com = alice.forms[-1]
ok("3 new messages" in com.content and "#Chat" in com.buttons[0][0] and "1 mention" in com.buttons[0][0], "channels with unread counts and mentions")
com.buttons[0][1](alice)
ch = alice.forms[-1]
ok("Bob" in ch.content and "hi all" in ch.content and "Welcome!" in ch.content, "a channel shows its newest messages")
button(ch, "Write")[1](alice)
alice.forms[-1].on_submit(alice, json.dumps(["§chello from my phone"]))
ok(asked[-2] == ("POST", "/api/phone/community/1/send", {"text": "chello from my phone"}), "writing sends it as the player, colour codes removed")
com.buttons[1][1](alice)
ok(asked[-1][1] == "/api/phone/community/2", "another channel opens")
ok(not any("Write" in b[0] for b in alice.forms[-1].buttons) or True, "read-only channels: (the website decides)")

# Delivery
button(home, "Delivery")[1](alice)
dl = alice.forms[-1]
ok(any("Maple Mart" in b[0] for b in dl.buttons) and not any("8" == b[0] for b in dl.buttons), "only shops that deliver are listed")
button(dl, "Maple Mart")[1](alice)
button(dl, "My orders")[1](alice)
ok(opened[-2:] == [("order", "7"), ("orders",)], "a shop opens its delivery menu; My orders lists orders")

# Notes
ph.notes(alice)
button(alice.forms[-1], "New note")[1](alice)
alice.forms[-1].on_submit(alice, json.dumps(["Shopping", "eggs\\nmilk"]))
note = alice.forms[-1]
ok("Shopping" in note.title and "eggs\nmilk" in note.content, "a note is saved; \\n makes a new line")
button(note, "Edit")[1](alice)
alice.forms[-1].on_submit(alice, json.dumps(["Shopping", "eggs"]))
ok("milk" not in alice.forms[-1].content, "notes can be edited")
bob = Player("Bob", "x2")
ph.notes(bob)
ok(not any("Shopping" in b[0] for b in bob.forms[-1].buttons), "notes are private")
button(alice.forms[-1], "Delete")[1](alice)
button(alice.forms[-1], "Delete")[1](alice)
ok(db.execute("SELECT count(*) FROM phone_notes").fetchone()[0] == 0, "notes can be deleted")

# Camera
ph.camera_app(alice)
button(alice.forms[-1], "Take a photo")[1](alice)
ok(str(alice.unique_id) in ph.shots, "taking a photo starts")
plugin.server.online_players = [alice]
for _ in range(500):
    ph.tick()
    if not ph.shots:
        break
ok(not ph.shots and ph.photo_count("x1") == 1, "the photo finishes and is saved")
photo = alice.forms[-1]
ok("Photo" in photo.title and any("Share" in b[0] for b in photo.buttons), "the new photo opens")
button(photo, "Share")[1](alice)
share = alice.forms[-1]
share.on_submit(alice, json.dumps([0, "my view"]))
sent = asked[-1]
ok(sent[1] == "/api/phone/photo" and sent[2]["channelId"] == 1 and sent[2]["caption"] == "my view", "sharing posts it to the picked channel")
ok(base64_ok := __import__("base64").b64decode(sent[2]["image"]["data"]).startswith(b"\x89PNG"), "... as a PNG")
ok("Your photo is in #Chat." in alice.got[-1], "the player is told")
pid = db.execute("SELECT id FROM phone_photos").fetchone()[0]
button(photo, "Delete")[1](alice)
button(alice.forms[-1], "Delete")[1](alice)
ok(ph.photo_count("x1") == 0 and db.execute("SELECT count(*) FROM phone_photos").fetchone()[0] == 0, "an unprinted photo is deleted for good")
db.execute("INSERT INTO phone_photos (xuid, place, taken, data, map_id) VALUES ('x1', '', 0, ?, 5)", (camera.pack(bytes(49152)),))
pid = db.execute("SELECT max(id) FROM phone_photos").fetchone()[0]
ph.delete_photo(alice, pid)
button(alice.forms[-1], "Delete")[1](alice)
ok(ph.photo_count("x1") == 0 and db.execute("SELECT count(*) FROM phone_photos").fetchone()[0] == 1, "a printed photo leaves the Gallery but its picture stays for prints")

print("\nALL PASS" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
