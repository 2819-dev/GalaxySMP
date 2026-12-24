"""House art style: no two faces of a block or car model lie in the same plane and overlap (they flicker in game).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_art_style.py"""
import glob
import json
import os

models = os.path.join(os.path.dirname(__file__), "..", "..", "resource-pack", "src", "models")
AXIS = {"east": 0, "west": 0, "up": 1, "north": 2, "south": 2}     # undersides are never seen
HIDDEN = {("galaxysmp_car_golf_cart", "up", 8)}                    # sits inside another cube, out of sight
SAME_PICTURE = {"galaxysmp_speaker"}                               # its round top is cut from one picture, so an overlap shows the same pixels
fails = 0
for path in sorted(glob.glob(os.path.join(models, "blocks", "*.geo.json")) + glob.glob(os.path.join(models, "entity", "galaxysmp_car_*.geo.json"))):
    name = os.path.basename(path)[:-len(".geo.json")]
    if name in SAME_PICTURE:
        continue
    faces = []
    for bone in json.load(open(path))["minecraft:geometry"][0]["bones"]:
        for c in bone.get("cubes", []):
            if c.get("rotation"):      # turned planes (the crossed flames) aren't in the planes checked here
                continue
            lo, hi = c["origin"], [o + s for o, s in zip(c["origin"], c["size"])]
            for fn in c["uv"] if isinstance(c["uv"], dict) else ():
                if fn in AXIS:
                    ax = AXIS[fn]
                    faces.append((fn, round(hi[ax] if fn in ("east", "up", "south") else lo[ax], 4), [(lo[i], hi[i]) for i in range(3) if i != ax]))
    bad = {(name, a[0], a[1]) for i, a in enumerate(faces) for b in faces[i + 1:] if a[:2] == b[:2]
           and all(min(p[1], q[1]) - max(p[0], q[0]) > 0.01 for p, q in zip(a[2], b[2]))} - HIDDEN
    fails += bool(bad)
    if bad:
        print("FAIL", name, "has overlapping faces:", sorted(bad))
print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
