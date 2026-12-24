"""Logo Signs: where the blocks go, the picture (PNG, scaling), the frame packet, and a sign from placing to taking down, with
stand-ins for Endstone and the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_logosigns.py [--png out.png] [--packet out.bin]"""
import base64
import json
import os
import sqlite3
import struct
import sys
import time
import types
import zlib

import numpy as np

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
mod = lambda n: sys.modules.setdefault(n, types.ModuleType(n))
mod("endstone")
form_mod, map_mod, ev_mod, inv_mod = mod("endstone.form"), mod("endstone.map"), mod("endstone.event"), mod("endstone.inventory")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click, icon))
class Control:
    def __init__(self, *a, **k):
        self.a = a
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.Slider = form_mod.Toggle = Control
class MapRenderer:
    def __init__(self, contextual=False):
        pass
map_mod.MapRenderer = MapRenderer
class PlayerInteractEvent:
    Action = types.SimpleNamespace(RIGHT_CLICK_BLOCK=1, LEFT_CLICK_BLOCK=2)
ev_mod.PlayerInteractEvent = PlayerInteractEvent
class ItemStack:
    def __init__(self, id, n=1):
        self.type, self.amount = types.SimpleNamespace(id=id), n
inv_mod.ItemStack = ItemStack
pkg = types.ModuleType("endstone_galaxylink"); pkg.__path__ = [src]; sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import mapdraw, logosigns as L, money
L.threading.Thread = type("Now", (), {"__init__": lambda self, target, daemon=True: setattr(self, "t", target), "start": lambda self: self.t()})

# ---------- where the blocks go ----------
g = L.grid(10, 70, 5, "south", 2, 3)     # looks south: seen from the south, right is east
ok((2, 0, 10, 70, 5) in g and (0, 0, 8, 70, 5) in g and (0, 1, 8, 69, 5) in g and len(g) == 6, "a 2 x 3 sign goes left (west) and down from the top right corner")
ok((0, 0, 12, 70, 5) in L.grid(10, 70, 5, "north", 1, 3), "looking north, left is east")
ok((0, 0, 10, 70, 7) in L.grid(10, 70, 5, "east", 1, 3) and (0, 0, 10, 70, 3) in L.grid(10, 70, 5, "west", 1, 3), "looking east, left is south; looking west, it is north")
p = L.layout(L.SIGN, 10, 70, 5, "south", 2, 3)
ok((10, 70, 4) in p["holds"] and not p["board"], "a wall sign hangs on the wall behind it")
p = L.layout(L.HANGING, 10, 70, 5, "south", 1, 3)
ok(len(p["board"]) == 3 and (0, 0, 8, 70, 6, "south") in p["tiles"] and (0, 0, 10, 70, 4, "north") in p["tiles"], "a hanging sign reads the right way round on both sides")
ok(L.is_soft("minecraft:oak_stairs") and L.is_soft("minecraft:air") and not L.is_soft("minecraft:bedrock") and not L.is_soft("minecraft:stone_bricks"), "which blocks can hold a sign")

# ---------- PNGs ----------
def png(img, filters):
    h, w, n = img.shape
    rows = b""
    for y in range(h):
        f = filters if isinstance(filters, int) else filters[y % len(filters)]
        line = img[y].copy()
        if f == 1:
            line[1:] = img[y, 1:] - img[y, :-1]
        elif f == 2 and y:
            line = img[y] - img[y - 1]
        rows += bytes([f]) + line.tobytes()
    ch = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2 if n == 3 else 6, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")
rng = np.random.default_rng(1)
pic = rng.integers(0, 256, (40, 60, 4), dtype=np.uint8)
ok(all((L.read_png(png(pic, f)) == pic).all() for f in (0, 1, 2, [0, 1, 2, 2, 1])), "PNGs are read exactly, whatever row filter the website used")
def refused(data):
    try:
        L.read_png(data)
    except Exception:
        return True
    return False
ok(refused(png(pic, 0)[:200]) and refused(b"nope") and refused(png(pic, 0).replace(b"\x08\x06\x00\x00\x00", b"\x08\x06\x00\x00\x01", 1)), "broken pictures are refused")
if os.path.exists("/tmp/ui/saved-desk.png"):
    logo = L.read_png(open("/tmp/ui/saved-desk.png", "rb").read())
    ok(logo.shape == (768, 768, 4), "a logo saved by the logo maker reads")
else:
    logo = np.full((300, 300, 4), 255, np.uint8); logo[60:240, 60:240, :3] = (36, 87, 235)

# ---------- scaling ----------
red = np.zeros((100, 200, 4), np.uint8); red[..., 0] = 200; red[..., 3] = 255; red[:, :100, 1] = 150
out = L.compose(red, 3, 2, L.SIGN)
ok(out.shape == (256, 384, 3), "2 high by 3 long is 384 x 256 pixels")
ok(tuple(out[128, 60]) == (200, 150, 0) and tuple(out[128, 320]) == (200, 0, 0), "the picture is scaled, not cut")
clear = np.zeros((100, 100, 4), np.uint8); clear[30:70, 30:70] = (10, 120, 10, 255)
out = L.compose(clear, 3, 1, L.SIGN)
ok(tuple(out[64, 30]) == (255, 255, 255) and tuple(out[64, 192]) == (10, 120, 10), "a see-through logo sits in the middle on white")
white = np.zeros((100, 100, 4), np.uint8); white[30:70, 30:70] = 255
ok(tuple(L.compose(white, 1, 1, L.SIGN)[14, 20]) == (15, 27, 61), "a white logo gets a navy background")
fill = L.compose(red, 1, 2, L.SIGN, fit="fill")
ok(fill.shape == (256, 128, 3) and tuple(fill[30, 100]) == (200, 0, 0), "Fill covers the whole sign")
small = np.zeros((400, 400, 4), np.uint8); small[180:220, 100:300] = (10, 120, 10, 255)
ok((L.compose(small, 3, 1, L.SIGN)[64, :, 0] == 10).sum() > 330, "empty edges are cut off, so the logo is as wide as the sign")
photo = np.random.default_rng(2).integers(0, 255, (50, 50, 4), dtype=np.uint8); photo[..., 3] = 255
ok(L.trim(photo).shape == photo.shape and L.trim(np.full((9, 9, 4), 255, np.uint8)).shape == (9, 9, 4), "a photo or a plain picture isn't cut")
four = mapdraw.rgba(np.full((128, 128, 3), 7, np.uint8))
ok(four.shape == (128, 128, 4) and four[5, 5].tolist() == [7, 7, 7, 255], "pictures go to the map as four bytes a pixel")
start = time.time(); L.compose(np.full((1024, 1024, 4), 200, np.uint8), 10, 6, L.BANNER)
ok(time.time() - start < 5, f"the biggest banner takes {time.time() - start:.2f}s to work out")

# ---------- a world ----------
class Block:
    def __init__(self, w, d, x, y, z):
        self.w, self.dimension, self.x, self.y, self.z = w, d, x, y, z
    k = property(lambda self: (self.x, self.y, self.z))
    type = property(lambda self: self.w.get(self.k, ("minecraft:air", {}))[0])
    data = property(lambda self: types.SimpleNamespace(block_states=self.w.get(self.k, ("", {}))[1]))
    def set_data(self, d, physics=True):
        self.w[self.k] = d
class Dim:
    name = "Overworld"
    loaded_chunks = [types.SimpleNamespace(x=x, z=z) for x in range(-4, 5) for z in range(-4, 5)]
    actors = []
    def __init__(self):
        self.w = {}
    def get_block_at(self, x, y, z):
        return Block(self.w, self, x, y, z)
class View:
    def __init__(self, id):
        self.id, self.renderers = id, []
    def add_renderer(self, r):
        self.renderers.append(r)
    def remove_renderer(self, r):
        self.renderers.remove(r)
class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.unique_id, self.is_op, self.is_sneaking, self.is_valid = name, xuid, name, op, False, True
        self.msgs, self.forms, self.packets, self.sent, self.dimension = [], [], [], [], dim
        self.location = types.SimpleNamespace(x=0.0, y=70.0, z=8.0)
        self.inventory = types.SimpleNamespace(add_item=lambda s: self.items.append(s.type.id) or {})
        self.items = []
    def send_message(self, m): self.msgs.append(m)
    def send_form(self, f): self.forms.append(f)
    def send_packet(self, i, b): self.packets.append((i, b))
    def send_map(self, v): self.sent.append(v.id)
dim = Dim()
hillel, bob = Player("Hillel", "1"), Player("Bob", "2")
players, views, tasks = [hillel, bob], {}, []
def create_map(d):
    v = View(-4294967295 - len(views)); views[v.id] = v
    return v
server = types.SimpleNamespace(online_players=players, level=types.SimpleNamespace(dimensions=[dim], get_dimension=lambda n: dim), get_player=lambda u: next((q for q in players if q.name == u), None),
    create_map=create_map, get_map=lambda i: views.get(i), create_block_data=lambda b, s=None: (b, dict(s or {})), scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0, period=0: tasks.append(fn)))
def run():
    while tasks:
        tasks.pop(0)()
plot = {"id": 1, "owner": "1"}
plots = types.SimpleNamespace(at=lambda d, x, y, z: plot if -20 <= x <= 20 else None, may_build=lambda p, pl: pl is None or p.xuid == "1")
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE phone_photos (id INTEGER PRIMARY KEY, xuid TEXT, place TEXT, taken REAL, data BLOB, map_id INTEGER, deleted INTEGER DEFAULT 0)")
db.execute("INSERT INTO phone_photos (xuid, place, taken, data) VALUES ('1', 'Spawn', 1, ?)", (zlib.compress(bytes([9, 99, 199]) * 128 * 128),))
conf = {}
eco = types.SimpleNamespace(db=db, get_config=lambda k: json.loads(conf[k]) if k in conf else None, set_config=lambda k, v: conf.__setitem__(k, json.dumps(v)), charge=lambda p, c, w="": True, credit=lambda p, c: None)
def ask(p, method, path, data, done, busy=True, place=None):
    if path == "/api/biz/designs":
        return done(p, {"ok": True, "companies": [{"id": 5, "name": "Moonrise Bakery", "logoKey": "a" * 24}], "designs": [{"key": "a" * 24, "name": "dup", "kind": "logo"}, {"key": "b" * 24, "name": "Menu", "kind": "image"}]})
    img = logo if "aaaa" in path else red
    done(p, {"ok": True, "png": base64.b64encode(png(img, 1)).decode(), "name": "x"})
plugin = types.SimpleNamespace(server=server, economy=eco, plots=plots, logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)),
    business=types.SimpleNamespace(ask=ask, failed=lambda p, a: not a.get("ok"), open=None))
signs = L.LogoSigns(plugin)
signs.setup()
def event(p, x, y, z, right=True):
    return types.SimpleNamespace(player=p, block=dim.get_block_at(x, y, z), block_replaced=dim.get_block_at(x, y, z), has_block=True, has_item=False, action=1 if right else 2, is_cancelled=False)
def click(form, word, p):
    next(b for b in form.buttons if word in b[0])[1](p)
def place(kind, x, y, z, facing, size, pick, p=hillel, extra=()):
    dim.w[(x, y, z)] = (kind, {L.FACING: facing})
    signs.on_placed(event(p, x, y, z)); run()
    p.forms[-1].on_submit(p, json.dumps([size[0], size[1], False, *extra]))
    if pick:
        click(p.forms[-1], pick, p); run()

for x in range(-20, 21):
    for y in range(60, 80):
        dim.w[(x, y, 0)] = ("minecraft:stone_bricks", {})
hillel.msgs.clear()
place(L.SIGN, 4, 72, 1, "south", (2, 3), "Moonrise Bakery")
ok("top right corner" in hillel.forms[0].controls[0].a[0], "placing one asks what goes here and the size")
picker = hillel.forms[1]
ok([b[0].split("§r")[0] for b in picker.buttons][:3] == ["§lMoonrise Bakery", "§lMenu", "§lPhoto 1"], "the list has company logos, designs and phone photos, each once")
s = next(iter(signs.signs.values()))
frames = [k for k, v in dim.w.items() if v[0] == L.FRAME]
ok(sorted(frames) == sorted((x, y, 1) for x in (2, 3, 4) for y in (71, 72)), "2 high by 3 long is six frames, left and down from the corner")
ok(dim.w[(4, 72, 1)][1] == {"facing_direction": 3, "item_frame_map_bit": True, "item_frame_photo_bit": False}, "the frames face away from the wall")
ok(len(views) == 6 and "is up" in hillel.msgs[-1], "one map per block, and the player is told")

# what the maps show, put back together as a player sees them
def seen_from_front(s):
    out = np.zeros((s["high"] * 128, s["long"] * 128, 3), np.uint8)
    for i, mid in enumerate(signs.maps[s["art"]]):
        got = {}
        views[mid].renderers[-1].render(None, types.SimpleNamespace(draw_image=lambda x, y, im: got.update(im=im)), None)
        r, c = divmod(i, s["long"])
        # what the game makes of it: Endstone reads four bytes a pixel, whatever the shape of the array
        out[r * 128:r * 128 + 128, c * 128:c * 128 + 128] = np.frombuffer(got["im"].tobytes(), np.uint8)[:128 * 128 * 4].reshape(128, 128, 4)[..., :3]
    return out
whole = seen_from_front(s)
ok((whole == L.compose(logo, 3, 2, L.SIGN)).all(), "the maps together are the whole picture")
if "--png" in sys.argv:
    from PIL import Image
    Image.fromarray(whole).save(sys.argv[sys.argv.index("--png") + 1])

for _ in range(6):
    signs.tick()
ok(sorted(bob.sent) == sorted(views) and len([p for p in bob.packets if p[0] == 56]) == 6, "everyone near is sent the maps, then the frames")
if "--packet" in sys.argv:
    open(sys.argv[sys.argv.index("--packet") + 1], "wb").write(L.frame_packet(-12, -5, 300, -4294967295, True))

bob.packets.clear()
e = event(bob, 3, 71, 1); e2 = event(bob, 3, 71, 1)
ok(signs.on_interact(e) and e.is_cancelled and not bob.forms, "someone else can't touch the frames")
ok(signs.on_break(e2) and e2.is_cancelled and "isn't yours" in bob.msgs[-1], "or break them")
run()
ok(len(bob.packets) >= 2, "a frame that was hit is sent again")
wall = event(hillel, 3, 71, 0)
ok(signs.on_break(wall) and wall.is_cancelled and "wall holds" in hillel.msgs[-1], "the wall behind it stays too")
ok(not signs.on_break(event(hillel, 10, 71, 0)), "other blocks break as usual")
boom = types.SimpleNamespace(is_cancelled=False, block_list=[dim.get_block_at(9, 71, 0), dim.get_block_at(3, 71, 0)])
far = types.SimpleNamespace(is_cancelled=False, block_list=[dim.get_block_at(9, 71, 0)])
signs.on_explode(boom); signs.on_explode(far)
ok(boom.is_cancelled and len(boom.block_list) == 2 and not far.is_cancelled, "an explosion that would break a sign or its wall is stopped")

signs.last.clear(); signs.on_interact(event(hillel, 3, 71, 1))
click(hillel.forms[-1], "Change the size", hillel)
hillel.forms[-1].on_submit(hillel, json.dumps([3, 2])); run()
s = next(iter(signs.signs.values()))
ok((s["high"], s["long"]) == (3, 2) and sorted(k for k, v in dim.w.items() if v[0] == L.FRAME) == sorted((x, y, 1) for x in (3, 4) for y in (70, 71, 72)), "changing the size keeps the top right corner")
ok(len(views) == 12 and len(json.loads(conf["logo_free_maps"])) == 6, "the old maps are kept for the next picture")
signs.tap(hillel, 1); click(hillel.forms[-1], "Change the look", hillel)
hillel.forms[-1].on_submit(hillel, json.dumps([1, 2, True])); run()
s = signs.signs[1]
ok(s["look"] == {"fit": "fill", "back": "navy", "lit": True} and dim.w[(3, 70, 1)][0] == L.GLOW and len(views) == 12, "the look changes, lit signs use glow frames, and spare maps are used first")
signs.tap(hillel, 1); click(hillel.forms[-1], "Change the picture", hillel); click(hillel.forms[-1], "Photo 1", hillel); run()
ok(tuple(seen_from_front(signs.signs[1])[190, 128]) == (9, 99, 199), "a phone photo can go on a sign")

again = L.LogoSigns(plugin); again.setup()
ok(again.signs.keys() == signs.signs.keys() and again.tiles == signs.tiles and again.held == signs.held, "signs are still there after a restart")

dim.w[(4, 70, 1)] = ("minecraft:air", {}); signs.mend(); run()
ok(dim.w[(4, 70, 1)][0] == L.GLOW, "a frame that went missing is put back")

# hanging, with a ceiling two blocks up
dim.w[(4, 76, 10)] = dim.w[(2, 76, 10)] = ("minecraft:stone", {})
place(L.HANGING, 4, 73, 10, "south", (2, 3), "Menu", extra=[2])
h = signs.signs[2]
ok(all(dim.w[(x, y, 10)][0] == "minecraft:dark_oak_planks" for x in (2, 3, 4) for y in (72, 73)), "a hanging sign gets its board")
ok(dim.w[(4, 72, 11)][1]["facing_direction"] == 3 and dim.w[(4, 72, 9)][1]["facing_direction"] == 2, "and frames on both sides")
ok(dim.w[(4, 74, 10)] == (L.CHAIN, {"pillar_axis": "y"}) and dim.w[(2, 75, 10)][0] == L.CHAIN, "and chains up to the ceiling")
hillel.items.clear(); signs.down(hillel, 2)
ok(hillel.items == [L.HANGING] and 2 not in signs.signs and not any(v[0] in (L.CHAIN, L.FRAME, "minecraft:dark_oak_planks") for v in dim.w.values()), "taking it down removes all of it and gives it back")

# placed on the ground: it slides up until it fits
dim.w[(4, 72, 20)] = dim.w[(3, 72, 20)] = ("minecraft:stone", {})
place(L.HANGING, 4, 73, 20, "south", (3, 2), "Menu", extra=[0])
low = next(v for v in signs.signs.values() if v["z"] == 20)
ok(low["y"] == 75 and all(dim.w[(x, y, 20)][0] == "minecraft:gray_concrete" for x in (3, 4) for y in (73, 74, 75)), "a sign placed on the ground slides up to fit")
ok("_piece" not in db.execute("SELECT body FROM logo_signs ORDER BY id DESC").fetchone()[0], "and nothing extra is saved")
signs.down(hillel, max(signs.signs))

# the structure that puts real maps in the frames
corner, data = L.structure_file([(5, 70, 1, "south", -77), (4, 69, 1, "south", -78), (4, 69, 3, "north", 12)], True)
ok(corner == (4, 69, 1) and b"\x04\x00size\x03\x03\x00\x00\x00" + struct.pack("<iii", 2, 2, 3) in data, "the structure covers the sign and starts at its corner")
ok(all(b"map_uuid" + struct.pack("<q", m) in data for m in (-77, -78, 12)) and data.count(b"minecraft:glow_frame") == 2, "every frame holds its own map")

# what isn't allowed
def why(kind, x, y, z, facing, size, extra=()):
    hillel.msgs.clear(); place(kind, x, y, z, facing, size, None, extra=extra); dim.w.pop((x, y, z), None)
    return " ".join(hillel.msgs)
ok("edge of the plot" in why(L.SIGN, -18, 72, 1, "south", (1, 5)), "a sign can't go past the plot")
ok("in the way" in why(L.SIGN, 6, 72, 1, "south", (2, 4)), "or over another sign")
ok("wall of full blocks" in why(L.SIGN, 10, 72, 1, "north", (4, 1)), "or where there's no wall")
real = signs._frame
signs._frame = lambda d, t, lit: None if t[0] == 0 else real(d, t, lit)       # one frame falls off
hillel.msgs.clear(); hillel.items.clear()
place(L.BANNER, 14, 72, 1, "south", (1, 3), "Menu")
signs._frame = real
ok("can't hold" in hillel.msgs[-1] and hillel.items == [L.BANNER] and not any(v[0] == L.FRAME for v in dim.w.values()), "a wall that can't hold it: everything is undone and the item comes back")

for k in [k for k, v in dim.w.items() if v[0] == L.GLOW]:
    dim.w[k] = ("minecraft:air", {})
signs.mend()
ok(not signs.signs and not signs.tiles and not signs.held, "a sign whose plot was reset is forgotten")
print("\n" + ("ALL PASSED" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
