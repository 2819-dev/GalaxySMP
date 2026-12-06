"""The TV, Game Console, Tablet and Smart Speaker: shop entries, the one-time shop update, and the add-on files agree with each other.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_modern_blocks.py"""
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
NAMES = {"tv": "TV", "console": "Game Console", "tablet": "Tablet", "speaker": "Smart Speaker"}
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
blocks_rp = json.load(open(os.path.join(rp, "blocks.json")))

# ---------- the shop ----------
default = S.default_shop()
decor = next(c for c in default["categories"] if c["id"] == "decor")
ok(S.MODERN_BLOCKS == [f"galaxysmp:{k}" for k in NAMES], "the shop knows the four new blocks")
old = {"categories": [{"id": "decor", "name": "Decoration", "icon": "x", "items": [{"id": "galaxysmp:laptop", "name": "Laptop", "buy": 777, "sell": None, "icon": ""}]}]}
new = S.add_modern_blocks(json.loads(json.dumps(old)))
ids = [i["id"] for i in new["categories"][0]["items"]]
ok(ids == ["galaxysmp:laptop"] + S.MODERN_BLOCKS and new["categories"][0]["items"][0]["buy"] == 777, "a saved shop gets the four blocks added and keeps its own prices")
again = S.add_modern_blocks(json.loads(json.dumps(new)))
ok(again == new, "adding them again changes nothing")
bare = S.add_modern_blocks({"categories": [{"id": "tools", "name": "Tools", "items": []}]})
ok([c["id"] for c in bare["categories"]] == ["tools", "decor"] and [i["id"] for i in bare["categories"][1]["items"]] == S.MODERN_BLOCKS, "a saved shop without Decoration gets the category with the four blocks")
partly = S.add_modern_blocks({"categories": [{"id": "decor", "name": "Decoration", "icon": "x", "items": [{"id": "galaxysmp:tv", "name": "TV", "buy": 5, "sell": None, "icon": ""}]}]})
ok([i["id"] for i in partly["categories"][0]["items"]] == ["galaxysmp:tv", "galaxysmp:console", "galaxysmp:tablet", "galaxysmp:speaker"] and partly["categories"][0]["items"][0]["buy"] == 5,
   "a block the Admin already has is not added twice")
ok(S.add_laptop(json.loads(json.dumps(old))) == old, "(the Laptop update still works)")

recipes = {}
for key, name in NAMES.items():
    ident = f"galaxysmp:{key}"
    item = next((it for it in decor["items"] if it["id"] == ident), None)
    ok(item is not None and item["name"] == name and item["buy"] and item["sell"] is None, f"{name}: the default shop sells it in Decoration")
    ok(item["icon"] == f"textures/ui/gsmp_{key}_icon" and os.path.exists(os.path.join(rp, item["icon"] + ".png")), f"{name}: its shop icon exists in the resource pack")
    # ---------- the add-on files ----------
    block = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    ok(block["description"]["identifier"] == ident, f"{name}: the block is {ident}")
    comp = block["components"]
    geo = json.load(open(os.path.join(rp, "models", "blocks", f"galaxysmp_{key}.geo.json")))["minecraft:geometry"][0]
    ok(comp["minecraft:geometry"] == geo["description"]["identifier"], f"{name}: the block uses its own model")
    tex_key = comp["minecraft:material_instances"]["*"]["texture"]
    ok(tex_key in terrain, f"{name}: the texture is registered")
    tex_path = os.path.join(rp, terrain[tex_key]["textures"] + ".png")
    ok(os.path.exists(tex_path), f"{name}: the texture file exists")
    w, h = png_size(tex_path)
    ok((w, h) == (geo["description"]["texture_width"], geo["description"]["texture_height"]), f"{name}: the texture is as big as the model says ({w}x{h})")
    bad, count = [], 0
    for bone in geo["bones"]:
        for cube in bone.get("cubes", []):
            count += 1
            ox, oy, oz = cube["origin"]; sx, sy, sz = cube["size"]
            if not (-8 <= ox and ox + sx <= 8 and -8 <= oz and oz + sz <= 8 and 0 <= oy and oy + sy <= 16):
                bad.append(("outside the block", cube["origin"], cube["size"]))
            if "rotation" in cube:
                bad.append(("rotated cube", cube["origin"]))
            uvs = [(f["uv"], f["uv_size"]) for f in cube["uv"].values()] if isinstance(cube["uv"], dict) else None
            if uvs is None:
                u, v = cube["uv"]; d = (int(sx), int(sy), int(sz))
                uvs = [((u, v + d[2]), (d[2], d[1])), ((u + d[2], v + d[2]), (d[0], d[1])), ((u + d[2] + d[0], v + d[2]), (d[2], d[1])),
                       ((u + 2 * d[2] + d[0], v + d[2]), (d[0], d[1])), ((u + d[2], v), (d[0], d[2])), ((u + d[2] + d[0], v), (d[0], d[2]))]
            for (u, v), (uw, vh) in uvs:
                if not (0 <= u and 0 <= v and u + uw <= w and v + vh <= h):
                    bad.append(("uv outside the texture", (u, v), (uw, vh)))
    ok(count > 0 and not bad, f"{name}: {count} cubes, all inside one block and the texture {bad[:3]}")
    box = comp["minecraft:selection_box"]
    ok(box == comp["minecraft:collision_box"] and -8 <= box["origin"][0] and box["origin"][0] + box["size"][0] <= 8
       and -8 <= box["origin"][2] and box["origin"][2] + box["size"][2] <= 8 and box["size"][1] <= 16, f"{name}: the click box matches the collision box and fits the block")
    sides = [pm["components"].get("minecraft:collision_box") for pm in block["permutations"] if "'west'" in pm["condition"] or "'east'" in pm["condition"]]
    ok(len(sides) == 2 and all(b and abs(b["size"][0] - box["size"][2]) < 1e-6 and abs(b["size"][2] - box["size"][0]) < 1e-6 and -8 <= b["origin"][0] and b["origin"][0] + b["size"][0] <= 8 and -8 <= b["origin"][2] and b["origin"][2] + b["size"][2] <= 8 for b in sides),
       f"{name}: facing east or west, the click box turns with the model")
    ok(comp["minecraft:display_name"] == name, f"{name}: its name is {name}")
    ok(f"tile.{ident}.name={name}" in lang, f"{name}: the name is in the language file")
    ok(blocks_rp[ident]["sound"] == "metal", f"{name}: it sounds like metal")
    ok(block["description"]["traits"]["minecraft:placement_direction"]["enabled_states"] == ["minecraft:cardinal_direction"], f"{name}: it faces the player when placed")
    recipe = json.load(open(os.path.join(bp, "recipes", f"{key}.json")))["minecraft:recipe_shaped"]
    rows = recipe["pattern"]
    ok(recipe["result"]["item"] == ident and len({len(r) for r in rows}) == 1 and set("".join(rows)) - {" "} <= set(recipe["key"]) and set(recipe["key"]) <= set("".join(rows)),
       f"{name}: the recipe makes it and its pattern uses exactly the listed items")
    recipes[key] = rows
for other in ("desktop_computer", "laptop"):
    recipes[other] = json.load(open(os.path.join(bp, "recipes", f"{other}.json")))["minecraft:recipe_shaped"]["pattern"]
ok(len({tuple(r) for r in recipes.values()}) == len(recipes), "no two recipes are the same")

bpm = json.load(open(os.path.join(bp, "manifest.json")))
rpm = json.load(open(os.path.join(rp, "manifest.json")))
ok(bpm["dependencies"][0]["version"] == rpm["header"]["version"], "the behavior pack asks for exactly this resource pack version")
ok(bpm["header"]["version"] == bpm["modules"][0]["version"] and rpm["header"]["version"] == rpm["modules"][0]["version"], "pack header and module versions match")

print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
