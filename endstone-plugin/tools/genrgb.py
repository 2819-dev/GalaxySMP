"""Builds blockrgb.json: the TRUE colour of every Bedrock block's top, for galaxymc.us/map.
(mapcolors.json squeezes every block into Minecraft's 59 map colours; that's right for a paper map but makes the website's
map look flat. This one keeps each block's own colour: the average of its top texture from Mojang's sample resource pack.)
  python3 genrgb.py <folder with resource_pack> <allblocks.json> <mapcolors.json> <out blockrgb.json>
Grass, leaves, vines and water are grey in the pack (the game tints them by biome), so they get a fixed plains tint here.
A block with no usable texture keeps its map colour (so it's never worse than before)."""
import json, re, sys, os
from PIL import Image

RP, ALLBLOCKS, MAPCOLORS, OUT = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
RP = RP.rstrip("/")
strip = lambda t: re.sub(r"^\s*//.*$", "", t, flags=re.M)
blocks_json = json.loads(strip(open(f"{RP}/blocks.json").read()))
terrain = json.loads(strip(open(f"{RP}/textures/terrain_texture.json").read()))["texture_data"]
palette = json.load(open(MAPCOLORS))
names = sorted(set(json.load(open(ALLBLOCKS))) | set(palette))

def texture_path(tex):
    ent = terrain.get(tex)
    if ent is None: return None
    t = ent.get("textures")
    if isinstance(t, list): t = t[0]
    if isinstance(t, dict): t = t.get("path")
    for ext in (".png", ".tga"):
        if t and os.path.exists(f"{RP}/{t}{ext}"): return f"{RP}/{t}{ext}"
    return None

def top_texture(name):
    b = blocks_json.get(name)
    if not b: return None
    t = b.get("textures") or b.get("carried_textures")
    if isinstance(t, dict): t = t.get("up") or t.get("side") or next(iter(t.values()))
    return texture_path(t) if t else None

SUFFIXES = ("_stairs", "_double_slab", "_slab", "_fence_gate", "_fence", "_wall", "_button", "_pressure_plate", "_trapdoor", "_door", "_wall_sign",
            "_standing_sign", "_hanging_sign", "_sign", "_pane", "_carpet")
def candidates(n):
    out = [n]
    base = n
    for p in ("waxed_", "double_"):
        if base.startswith(p): base = base[len(p):]
    out.append(base)
    for s in SUFFIXES:
        if base.endswith(s):
            core = base[: -len(s)]
            out += [core, core + "s", core + "_block", core + "_planks", core + "_bricks", "stone_" + core, core.replace("_brick", "_bricks")]
            if core in ("oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "bamboo", "crimson", "warped", "pale_oak"):
                out.append(core + "_planks")
            if s == "_carpet" and core.endswith("moss"): out.append("moss_block")
            break
    return list(dict.fromkeys(out))

def avg(path):
    im = Image.open(path).convert("RGBA")
    im = im.crop((0, 0, im.width, min(im.height, im.width)))   # animated strips: the first frame
    px = [p for p in im.getdata() if p[3] >= 128]
    if not px: return None
    return tuple(sum(p[i] for p in px) / len(px) for i in range(3))

# the game tints these by biome: a fixed plains look
GRASS = (112, 176, 70)
TINT = [("spruce_leaves", (62, 104, 60)), ("birch_leaves", (112, 150, 70)), ("azalea_leaves", None), ("cherry_leaves", None), ("pale_oak_leaves", None),
        ("leaves", (72, 146, 40)), ("grass_block", GRASS), ("short_grass", GRASS), ("tall_grass", GRASS), ("large_fern", GRASS), ("fern", GRASS),
        ("vine", GRASS), ("lily_pad", (40, 122, 38)), ("waterlily", (40, 122, 38)), ("sugar_cane", (140, 190, 90)), ("short_dry_grass", None)]
FIXED = {"water": (58, 102, 214), "flowing_water": (58, 102, 214), "bubble_column": (58, 102, 214), "lava": (207, 92, 15), "flowing_lava": (207, 92, 15),
         "fire": (232, 130, 40), "soul_fire": (80, 190, 210), "magma": (150, 50, 15), "end_portal": (12, 14, 30), "portal": (110, 40, 180), "snow_layer": (245, 250, 252),
         "powder_snow": (245, 250, 252), "snow": (245, 250, 252), "ice": (150, 190, 245), "packed_ice": (140, 175, 235), "blue_ice": (110, 160, 235), "frosted_ice": (150, 190, 245)}
def tint_for(n):
    for w, t in TINT:
        if w in n and not n.startswith(("azalea", "flowering_azalea")):
            return t if t else False      # False: this one is NOT tinted, use its picture
    return None

out, how = {}, {"texture": 0, "tinted": 0, "fixed": 0, "kept_map_colour": 0, "invisible": 0}
for n in names:
    pal = palette.get(n)
    if pal is None or pal == "below":
        out[n] = pal; how["invisible"] += 1; continue
    if n in FIXED:
        out[n] = list(FIXED[n]); how["fixed"] += 1; continue
    t = tint_for(n)
    if t:
        out[n] = list(t); how["tinted"] += 1; continue
    c = None
    for cand in candidates(n):
        p = top_texture(cand)
        c = avg(p) if p else None
        if c: break
    if c:
        out[n] = [int(round(v)) for v in c]; how["texture"] += 1
    else:
        out[n] = pal if isinstance(pal, list) else list(pal); how["kept_map_colour"] += 1
print(len(out), "blocks", how)
json.dump(dict(sorted(out.items())), open(OUT, "w"), separators=(",", ":"))
