"""The Minigame Computer, the Computer and the Laptop: the add-on files agree with each other (model, texture, boxes, icons).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_computers.py"""
import json
import os
import struct

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
png_size = lambda path: struct.unpack(">II", open(path, "rb").read()[16:24])
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
BLOCKS = {"computer": "Minigame Computer", "desktop_computer": "Computer", "laptop": "Laptop"}
geos = {}
for key, name in BLOCKS.items():
    ident = f"galaxysmp:{key}"
    block = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    ok(block["description"]["identifier"] == ident, f"{name}: the block is {ident}")
    comp = block["components"]
    geo_id = comp["minecraft:geometry"]
    geo_file = os.path.join(rp, "models", "blocks", geo_id.replace("geometry.", "") + ".geo.json")
    ok(os.path.exists(geo_file), f"{name}: its model file exists ({geo_id})")
    geo = json.load(open(geo_file))["minecraft:geometry"][0]
    ok(geo["description"]["identifier"] == geo_id, f"{name}: the model has the right name")
    geos[key] = geo_id
    tex_key = comp["minecraft:material_instances"]["*"]["texture"]
    ok(tex_key in terrain, f"{name}: the texture is registered")
    tex_path = os.path.join(rp, terrain[tex_key]["textures"] + ".png")
    ok(os.path.exists(tex_path), f"{name}: the texture file exists")
    w, h = png_size(tex_path)
    ok((w, h) == (geo["description"]["texture_width"], geo["description"]["texture_height"]), f"{name}: the texture is as big as the model says ({w}x{h})")
    bad, count, lo, hi = [], 0, [99, 99, 99], [-99, -99, -99]
    for bone in geo["bones"]:
        ok("rotation" not in bone, f"{name}: bone {bone['name']} is not rotated")
        for cube in bone.get("cubes", []):
            count += 1
            ox, oy, oz = cube["origin"]; sx, sy, sz = cube["size"]
            lo = [min(lo[0], ox), min(lo[1], oy), min(lo[2], oz)]; hi = [max(hi[0], ox + sx), max(hi[1], oy + sy), max(hi[2], oz + sz)]
            if not (-8 <= ox and ox + sx <= 8 and -8 <= oz and oz + sz <= 8 and 0 <= oy and oy + sy <= 16):
                bad.append(("outside the block", cube["origin"], cube["size"]))
            if "rotation" in cube:
                bad.append(("rotated cube", cube["origin"]))
            for face, uv in cube["uv"].items():
                (u, v), (uw, vh) = uv["uv"], uv["uv_size"]
                if not (0 <= u and 0 <= v and u + uw <= w and v + vh <= h):
                    bad.append(("uv outside the texture", face, uv))
    ok(count > 0 and not bad, f"{name}: {count} cubes, all inside one block and the texture {bad[:3]}")
    box = comp["minecraft:selection_box"]
    ok(box == comp["minecraft:collision_box"] and -8 <= box["origin"][0] and box["origin"][0] + box["size"][0] <= 8
       and -8 <= box["origin"][2] and box["origin"][2] + box["size"][2] <= 8 and 0 <= box["origin"][1] and box["origin"][1] + box["size"][1] <= 16,
       f"{name}: the click box matches the collision box and fits the block")
    # the box covers the model (give or take a pixel)
    ok(box["origin"][0] <= lo[0] + 1 and box["origin"][0] + box["size"][0] >= hi[0] - 1 and box["origin"][2] <= lo[2] + 1 and box["origin"][2] + box["size"][2] >= hi[2] - 1
       and box["size"][1] >= hi[1] - 1.5, f"{name}: the click box covers the model")
    sides = [pm["components"].get("minecraft:collision_box") for pm in block["permutations"] if "'west'" in pm["condition"] or "'east'" in pm["condition"]]
    ok(len(sides) == 2 and all(b and b["size"][0] >= box["size"][2] - 1e-6 and b["size"][2] >= box["size"][0] - 1e-6 and -8 <= b["origin"][0] and b["origin"][0] + b["size"][0] <= 8
                              and -8 <= b["origin"][2] and b["origin"][2] + b["size"][2] <= 8 for b in sides),
       f"{name}: facing east or west, the click box turns with the model")
    ok(block["description"]["traits"]["minecraft:placement_direction"]["enabled_states"] == ["minecraft:cardinal_direction"], f"{name}: it faces the player when placed")
ok(geos["computer"] != geos["desktop_computer"], "the Computer has its own model (no customer screen)")
for icon in ("gsmp_computer_icon", "gsmp_laptop_icon"):
    p = os.path.join(rp, "textures", "ui", icon + ".png")
    ok(os.path.exists(p) and png_size(p) == (32, 32), f"{icon} is a 32x32 picture")
print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
