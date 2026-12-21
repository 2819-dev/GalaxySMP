"""Shop Furniture: the add-on files agree with each other, the textures follow the one-texel-per-unit rule, the recipes are
valid and unique, and the Glass Door logic (top half, open/close, breaking) works.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_shop_furniture.py"""
import json
import os
import struct
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
png_size = lambda path: struct.unpack(">II", open(path, "rb").read()[16:24])
KEYS = {"glass_door": "Glass Door", "checkout_counter": "Checkout Counter", "display_case": "Display Case", "cash_register": "Cash Register",
        "store_shelf": "Store Shelf", "drinks_fridge": "Drinks Fridge", "clothes_rack": "Clothes Rack", "open_sign": "Open Sign",
        "pendant_light": "Pendant Light", "shopping_basket": "Shopping Basket"}
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
items_tex = json.load(open(os.path.join(rp, "textures", "item_texture.json")))["texture_data"]
blocks_rp = json.load(open(os.path.join(rp, "blocks.json")))


def geo(ident):
    for f in os.listdir(os.path.join(rp, "models", "blocks")):
        g = json.load(open(os.path.join(rp, "models", "blocks", f)))["minecraft:geometry"][0]
        if g["description"]["identifier"] == ident:
            return g
    return None


def check_geo(name, g, w, h):
    ok((g["description"]["texture_width"], g["description"]["texture_height"]) == (w, h), f"{name}: texture is as big as the model says ({w}x{h})")
    bad, count = [], 0
    for bone in g["bones"]:
        for c in bone["cubes"]:
            count += 1
            (ox, oy, oz), (sx, sy, sz) = c["origin"], c["size"]
            if not (-8 <= ox and ox + sx <= 8 and -8 <= oz and oz + sz <= 8 and 0 <= oy and oy + sy <= 16):
                bad.append(("outside the block", c["origin"]))
            dims = {"north": (sx, sy), "south": (sx, sy), "east": (sz, sy), "west": (sz, sy), "up": (sx, sz), "down": (sx, sz)}
            for face, uv in c["uv"].items():
                (u, v), (uw, vh) = uv["uv"], uv["uv_size"]
                if (uw, vh) != dims[face]:   # one texel per model unit: never stretched or squashed
                    bad.append(("stretched", face, c["origin"]))
                if not (0 <= u and 0 <= v and u + uw <= w and v + vh <= h):
                    bad.append(("uv outside", face))
    ok(count and not bad, f"{name}: {count} cubes inside one block, one texel per unit, all UVs inside the texture {bad[:3]}")


patterns = {}
for key, name in KEYS.items():
    door = key == "glass_door"
    ident = f"galaxysmp:{key}_block" if door else f"galaxysmp:{key}"
    block = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    comp = block["components"]
    ok(block["description"]["identifier"] == ident, f"{name}: block id {ident}")
    tex = comp["minecraft:material_instances"]["*"]["texture"]
    ok(tex in terrain and os.path.exists(os.path.join(rp, terrain[tex]["textures"] + ".png")), f"{name}: texture registered and present")
    w, h = png_size(os.path.join(rp, terrain[tex]["textures"] + ".png"))
    geos = {comp["minecraft:geometry"]} | {p["components"].get("minecraft:geometry") for p in block["permutations"]} - {None}
    for gid in sorted(geos):
        g = geo(gid)
        ok(g is not None, f"{name}: model {gid} exists")
        if g:
            check_geo(f"{name} {gid}", g, w, h)
    ok(f"tile.{ident}.name={name}" in lang and ident in blocks_rp, f"{name}: name and sound registered")
    ok({p["condition"].split("'")[3] for p in block["permutations"]} == {"north", "south", "east", "west"}, f"{name}: turns to face the player")
    r = json.load(open(os.path.join(bp, "recipes", f"{key}.json")))["minecraft:recipe_shaped"]
    rows = r["pattern"]
    ok(r["result"]["item"] == f"galaxysmp:{key}" and len({len(x) for x in rows}) == 1 and set("".join(rows)) - {" "} == set(r["key"])
       and all(v["item"].startswith("minecraft:") for v in r["key"].values()), f"{name}: crafting recipe is valid")
    patterns[key] = tuple(rows)
for other in os.listdir(os.path.join(bp, "recipes")):
    k = other[:-5]
    shaped = json.load(open(os.path.join(bp, "recipes", other))).get("minecraft:recipe_shaped")
    if k not in patterns and shaped:
        patterns[k] = tuple(shaped["pattern"])
ok(len(set(patterns.values())) == len(patterns), "no two recipes share a pattern")

door_block = json.load(open(os.path.join(bp, "blocks", "glass_door.json")))["minecraft:block"]
ok(len(door_block["permutations"]) == 32, "Glass Door: 4 directions x top/bottom x open/closed x hinge side")
item = json.load(open(os.path.join(bp, "items", "glass_door.json")))["minecraft:item"]
ok(item["components"]["minecraft:block_placer"]["block"] == "galaxysmp:glass_door_block", "Glass Door item places the door block")
ok(item["components"]["minecraft:icon"]["textures"]["default"] in items_tex and "item.galaxysmp:glass_door.name=Glass Door" in lang, "Glass Door item icon and name")
loot = json.load(open(os.path.join(bp, "loot_tables", "blocks", "glass_door.json")))
ok(loot["pools"][0]["entries"][0]["name"] == "galaxysmp:glass_door" and door_block["components"]["minecraft:loot"] == "loot_tables/blocks/glass_door.json",
   "breaking a door half drops the door item")
bpm, rpm = json.load(open(os.path.join(bp, "manifest.json"))), json.load(open(os.path.join(rp, "manifest.json")))
ok(bpm["dependencies"][0]["version"] == rpm["header"]["version"] == rpm["modules"][0]["version"] and bpm["header"]["version"] == bpm["modules"][0]["version"],
   "pack versions line up")

# ---------- the door logic, with stand-ins for Endstone ----------
class Action:
    RIGHT_CLICK_BLOCK, RIGHT_CLICK_AIR, LEFT_CLICK_BLOCK = 1, 2, 3
ev = types.ModuleType("endstone.event")
ev.PlayerInteractEvent = types.SimpleNamespace(Action=Action)
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
sys.modules["endstone.event"] = ev
import importlib.util  # loaded by path: the package itself needs the real Endstone
_spec = importlib.util.spec_from_file_location("glassdoor", os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink", "glassdoor.py"))
_gd = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_gd)
GlassDoors, DOOR = _gd.GlassDoors, _gd.DOOR


class Data:
    def __init__(self, t, st):
        self.type, self.block_states = t, dict(st)


class World:
    def __init__(self):
        self.blocks, self.name = {}, "Overworld"

    def get_block_at(self, x, y, z):
        return Block(self, x, y, z)


class Block:
    def __init__(self, w, x, y, z):
        self.dimension, self.x, self.y, self.z = w, x, y, z

    @property
    def type(self):
        return self.dimension.blocks.get((self.x, self.y, self.z), Data("minecraft:air", {})).type

    @property
    def data(self):
        return self.dimension.blocks.get((self.x, self.y, self.z), Data("minecraft:air", {}))

    def set_data(self, d, physics=True):
        self.dimension.blocks[(self.x, self.y, self.z)] = d

    def set_type(self, t, physics=True):
        self.dimension.blocks.pop((self.x, self.y, self.z), None)
        if t != "minecraft:air":
            self.dimension.blocks[(self.x, self.y, self.z)] = Data(t, {})

    def get_relative(self, face):
        return Block(self.dimension, self.x, self.y + 1, self.z)   # the tests always tap the top face


world = World()
tasks, sounds, msgs = [], [], []
server = types.SimpleNamespace(level=types.SimpleNamespace(dimensions=[world]), create_block_data=lambda t, st: Data(t, st),
                               scheduler=types.SimpleNamespace(run_task=lambda plugin, fn, delay=0: tasks.append(fn)))
plugin = types.SimpleNamespace(server=server, logger=types.SimpleNamespace(warning=print))
doors = GlassDoors(plugin)


def player():
    return types.SimpleNamespace(unique_id="p1", location=None, play_sound=lambda *a: sounds.append(a[1]), send_message=msgs.append)


def tap(block, item=None):
    doors.last.clear()
    e = types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=block, block_face=1, player=player(),
                              has_item=item is not None, item=types.SimpleNamespace(type=item) if item else None, is_cancelled=False)
    doors.on_interact(e)
    return e


def run():
    while tasks:
        tasks.pop(0)()


world.blocks[(0, 64, 0)] = Data("minecraft:stone", {})
e = tap(world.get_block_at(0, 64, 0), "galaxysmp:glass_door")
ok(not e.is_cancelled and len(tasks) == 1, "placing a door with room above is allowed")
world.blocks[(0, 65, 0)] = Data(DOOR, {"minecraft:cardinal_direction": "east", "galaxysmp:upper": False, "galaxysmp:open": False})  # the game places it
run()
top = world.blocks.get((0, 66, 0))
ok(top and top.type == DOOR and top.block_states["galaxysmp:upper"] and top.block_states["minecraft:cardinal_direction"] == "east",
   "the top half is added, facing the same way")
tap(world.get_block_at(0, 66, 0))
ok(world.blocks[(0, 65, 0)].block_states["galaxysmp:open"] and world.blocks[(0, 66, 0)].block_states["galaxysmp:open"] and sounds[-1] == "random.door_open",
   "using the top half opens both halves")
e = tap(world.get_block_at(0, 65, 0))
ok(not world.blocks[(0, 65, 0)].block_states["galaxysmp:open"] and not world.blocks[(0, 66, 0)].block_states["galaxysmp:open"] and e.is_cancelled,
   "using the bottom half closes both (and doesn't place a held block)")
# a second door to the left of it (facing east, "left" is north: z - 1 is the first door's left... so place at z + 1)
world.blocks[(0, 64, 1)] = Data("minecraft:stone", {})
tap(world.get_block_at(0, 64, 1), "galaxysmp:glass_door")
world.blocks[(0, 65, 1)] = Data(DOOR, {"minecraft:cardinal_direction": "east", "galaxysmp:upper": False, "galaxysmp:open": False, "galaxysmp:hinge_right": False})
run()
ok(world.blocks[(0, 65, 1)].block_states["galaxysmp:hinge_right"] and world.blocks[(0, 66, 1)].block_states["galaxysmp:hinge_right"],
   "a door placed beside another one becomes its mirror image (a double door)")
tap(world.get_block_at(0, 66, 1))
ok(all(world.blocks[(0, y, z)].block_states["galaxysmp:open"] for y in (65, 66) for z in (0, 1)), "opening one half of a double door opens the other")
tap(world.get_block_at(0, 65, 0))
ok(not any(world.blocks[(0, y, z)].block_states["galaxysmp:open"] for y in (65, 66) for z in (0, 1)), "...and closing it closes both")
for z in (1,):
    for y in (64, 65, 66):
        world.blocks.pop((0, y, z), None)
blocked = types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=world.get_block_at(0, 65, 0), block_face=1,
                                player=player(), has_item=False, item=None, is_cancelled=True)
doors.on_interact(blocked)
ok(not world.blocks[(0, 65, 0)].block_states["galaxysmp:open"], "a tap the plot rules cancelled doesn't open it")
doors.on_break(types.SimpleNamespace(block=world.get_block_at(0, 66, 0)))
run()
ok((0, 65, 0) not in world.blocks, "breaking the top half removes the bottom half")
world.blocks[(5, 64, 5)] = Data("minecraft:stone", {})
world.blocks[(5, 66, 5)] = Data("minecraft:stone", {})
e = tap(world.get_block_at(5, 64, 5), "galaxysmp:glass_door")
ok(e.is_cancelled and msgs and "no room" in msgs[-1], "no room above: the door isn't placed and the player is told why")

print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
