"""The decorative Laptop: shop entry, one-time shop update, and the add-on files agree with each other.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_laptop.py"""
import json
import os
import struct

from endstone_galaxylink import shop as S

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
png_size = lambda path: struct.unpack(">II", open(path, "rb").read()[16:24])

# ---------- the shop ----------
default = S.default_shop()
decor = next(c for c in default["categories"] if c["id"] == "decor")
lap = next((it for it in decor["items"] if it["id"] == "galaxysmp:laptop"), None)
ok(lap is not None and lap["name"] == "Laptop" and lap["buy"] and lap["sell"] is None, "the default shop sells the Laptop in Decoration")
ok(lap["icon"] == "textures/ui/gsmp_laptop_icon" and os.path.exists(os.path.join(rp, lap["icon"] + ".png")), "its shop icon exists in the resource pack")
ok(any(it["id"] == "galaxysmp:desktop_computer" for it in decor["items"]), "the Computer is still sold")

old = {"categories": [{"id": "decor", "name": "Decoration", "icon": "x", "items": [{"id": "galaxysmp:desktop_computer", "name": "Computer", "buy": 700, "sell": None, "icon": ""}]}]}
new = S.add_laptop(json.loads(json.dumps(old)))
items = new["categories"][0]["items"]
ok([i["id"] for i in items] == ["galaxysmp:desktop_computer", "galaxysmp:laptop"] and items[0]["buy"] == 700, "a saved shop gets the Laptop added and keeps its own prices")
ok(S.add_laptop(new) == new and len(new["categories"][0]["items"]) == 2, "adding it again changes nothing")
bare = S.add_laptop({"categories": [{"id": "tools", "name": "Tools", "items": []}]})
ok([c["id"] for c in bare["categories"]] == ["tools", "decor"] and [i["id"] for i in bare["categories"][1]["items"]] == ["galaxysmp:laptop"],
   "a saved shop without Decoration gets the category with the Laptop")

# ---------- the add-on files ----------
block = json.load(open(os.path.join(bp, "blocks", "laptop.json")))["minecraft:block"]
ok(block["description"]["identifier"] == "galaxysmp:laptop", "the block is galaxysmp:laptop")
comp = block["components"]
geo_file = json.load(open(os.path.join(rp, "models", "blocks", "galaxysmp_laptop.geo.json")))["minecraft:geometry"][0]
ok(comp["minecraft:geometry"] == geo_file["description"]["identifier"], "the block uses the laptop model")
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
tex_key = comp["minecraft:material_instances"]["*"]["texture"]
tex_path = os.path.join(rp, terrain[tex_key]["textures"] + ".png")
ok(os.path.exists(tex_path), "the block texture is registered and exists")
w, h = png_size(tex_path)
ok((w, h) == (geo_file["description"]["texture_width"], geo_file["description"]["texture_height"]), "the texture is as big as the model says")
bad = []
for cube in geo_file["bones"][0]["cubes"]:
    for face, uv in cube["uv"].items():
        (u, v), (uw, vh) = uv["uv"], uv["uv_size"]
        if not (0 <= u and 0 <= v and u + uw <= w and v + vh <= h):
            bad.append((face, uv))
ok(not bad, f"every face of the model points inside the texture {bad}")
for cube in geo_file["bones"][0]["cubes"]:
    ox, oy, oz = cube["origin"]; sx, sy, sz = cube["size"]
    ok(-8 <= ox and ox + sx <= 8 and -8 <= oz and oz + sz <= 8 and 0 <= oy and oy + sy <= 16, f"cube {cube['origin']} fits inside one block")
box = comp["minecraft:selection_box"]
ok(box == comp["minecraft:collision_box"] and -8 <= box["origin"][0] and box["origin"][0] + box["size"][0] <= 8, "the click box matches the collision box and fits the block")
ok(comp["minecraft:display_name"] == "Laptop", "its name is Laptop")
lang = open(os.path.join(rp, "texts", "en_US.lang")).read()
ok("tile.galaxysmp:laptop.name=Laptop" in lang, "the name is in the language file")
ok(json.load(open(os.path.join(rp, "..", "src", "blocks.json")))["galaxysmp:laptop"]["sound"] == "metal", "it sounds like metal")

recipe = json.load(open(os.path.join(bp, "recipes", "laptop.json")))["minecraft:recipe_shaped"]
rows = recipe["pattern"]
ok(recipe["result"]["item"] == "galaxysmp:laptop" and all(len(r) == 3 for r in rows) and len(rows) == 3
   and set("".join(rows)) - {" "} <= set(recipe["key"]), "the recipe makes a Laptop and its pattern uses only listed items")
desktop = json.load(open(os.path.join(bp, "recipes", "desktop_computer.json")))["minecraft:recipe_shaped"]
ok(desktop["pattern"] != rows, "it is not the same recipe as the Computer")

bpm = json.load(open(os.path.join(bp, "manifest.json")))
rpm = json.load(open(os.path.join(rp, "manifest.json")))
ok(bpm["dependencies"][0]["version"] == rpm["header"]["version"], "the behavior pack asks for exactly this resource pack version")
ok(bpm["header"]["version"] == bpm["modules"][0]["version"] and rpm["header"]["version"] == rpm["modules"][0]["version"], "pack header and module versions match")

print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
