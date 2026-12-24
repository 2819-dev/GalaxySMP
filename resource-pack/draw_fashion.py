"""Draws the Seasonal Fashion clothes and writes every file they need in both packs.

Each piece of each outfit (endstone-plugin/.../fashion_catalog.py) becomes a wearable item with no armor protection:
  behavior-pack/src/items/fashion_<outfit>_<slot>.json        the item (minecraft:wearable, protection 0, stack of 1)
  resource-pack/src/attachables/fashion_<outfit>_<slot>.json  how it looks when worn (Minecraft's own armor models)
  resource-pack/src/textures/models/fashion/<outfit>_<slot>.png  the worn texture (64 x 32, Minecraft's armor layout)
  resource-pack/src/textures/items/galaxysmp_fashion_<outfit>_<slot>.png  the 16 x 16 inventory icon
and item_texture.json gets the icons. Textures follow vanilla style: one texel per model unit, small palettes, a little
noise, light from the top left.

Armor layout (64 x 32): head box at (0, 0) 8x8x8, body at (16, 16) 8x12x4, arm at (40, 16) 4x12x4, leg at (0, 16) 4x12x4.
Hats paint only the top of the head box (never the face), shoes only the bottom of the leg box, trousers the legs and
the bottom rows of the body (the waistband).

Usage: python3 draw_fashion.py [--preview out.png]
"""
import json
import math
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RP = os.path.join(HERE, "src")
BP = os.path.join(HERE, "..", "behavior-pack", "src")
sys.path.insert(0, os.path.join(HERE, "..", "endstone-plugin", "src", "endstone_galaxylink"))
import fashion_catalog as C  # noqa: E402  (pure data, no Endstone imports)

CLEAR = (0, 0, 0, 0)


# ---------------------------------------------------------------- colour helpers
def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def shade(c, f):
    return tuple(max(0, min(255, int(round(v * f)))) for v in c[:3])


def noise(u, v, seed):
    """A small fixed wobble (-1..1) so flat cloth doesn't look like plastic."""
    n = (u * 374761393 + v * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n >> 8) % 1000) / 500.0 - 1.0


# ---------------------------------------------------------------- patterns
def pattern_colour(pat, u, v, h, main, second, trim, seed):
    """The cloth colour at (u, v): u runs around the part, v down it (h rows)."""
    c = main
    if pat == "stripes":
        c = second if (v // 2) % 2 else main
    elif pat == "pinstripe":
        c = shade(main, 1.35) if u % 3 == 0 else main
    elif pat == "plaid":
        a, b = u % 4 == 0, v % 4 == 0
        c = shade(second, 0.9) if a and b else lerp(main, second, 0.55) if a or b else main
    elif pat == "knit":
        band = 2 <= v % 8 <= 4
        if band:
            c = second if (u + (v % 8 == 3)) % 2 == 0 and (u % 4 != 3) else main
        elif v % 8 == 6:
            c = trim
        c = shade(c, 0.92 if v % 2 else 1.0)
    elif pat == "cable":
        k = u % 4
        c = shade(main, 1.12 if k in (1, 2) and (v + k) % 3 else 0.86 if k == 0 else 1.0)
    elif pat == "fade":
        c = lerp(main, second, min(1.0, v / max(1, h - 1)) ** 1.4 * 0.75)
        if (u * 3 + v * 5) % 11 == 0:
            c = lerp(c, second, 0.6)
    elif pat == "flowers":
        row, off = v // 4, ((v // 4) % 2) * 2
        cv, du = row * 4 + 1, (u - off) % 5 - 2
        dv = v - cv
        if du == 0 and dv == 0:
            c = trim
        elif abs(du) + abs(dv) == 1:
            c = second
    elif pat == "dots":
        c = second if (u % 4 == 1 and v % 4 == 1) or (u % 4 == 3 and v % 4 == 3) else main
    elif pat == "tiedye":
        d = math.hypot(u - 6, (v - 5) * 1.2)
        a = math.atan2(v - 5, u - 6) / math.pi * 1.5
        c = (main, second, trim)[int(d / 1.8 + a) % 3]
    elif pat == "denim":
        c = shade(main, 0.9 if (u + v) % 2 else 1.04)
    elif pat == "cord":
        c = shade(main, 0.84 if u % 2 == 0 else 1.06)
    elif pat == "straw":
        c = shade(main, 1.1 if (u + v) % 2 else 0.88)
    elif pat == "shine":
        c = shade(main, 1.5) if v == 0 or (u % 5 == 1 and v == 1) else main
    f = 1.0 + noise(u, v, seed) * 0.045
    return shade(c, f)


# ---------------------------------------------------------------- the armor texture
def faces(x, y, w, h, d):
    """Minecraft's box UV: each face's (x, y, width, height)."""
    return {"top": (x + d, y, w, d), "bottom": (x + d + w, y, w, d),
            "right": (x, y + d, d, h), "front": (x + d, y + d, w, h),
            "left": (x + d + w, y + d, d, h), "back": (x + 2 * d + w, y + d, w, h)}


HEAD, BODY, ARM, LEG = (0, 0, 8, 8, 8), (16, 16, 8, 12, 4), (40, 16, 4, 12, 4), (0, 16, 4, 12, 4)
SIDES = ("right", "front", "left", "back")


def record(key):
    """A seasonal outfit ("aurora") or a work uniform ("uniform:police")."""
    return C.UNIFORMS[key.split(":", 1)[1]] if key.startswith("uniform:") else C.OUTFITS[key]


class Cloth:
    def __init__(self, outfit, slot):
        o = record(outfit)
        p = o["pieces"][slot]
        main, second, trim = o["colours"]
        self.main = tuple(p.get("main", main))
        self.second, self.trim = tuple(second), tuple(trim)
        self.pat, self.style, self.extra = p["pattern"], p["style"], p.get("trim")
        self.seed = sum(map(ord, outfit + slot))
        self.im = Image.new("RGBA", (64, 32), CLEAR)

    def colour(self, u, v, h, pat=None, main=None):
        return pattern_colour(pat or self.pat, u, v, h, main or self.main, self.second, self.trim, self.seed)

    def band(self, box, rows, which=SIDES, fn=None):
        """Paints rows (range, counted from the top of the box) on the side faces, the pattern wrapping around."""
        f = faces(*box)
        u0 = 0
        for name in SIDES:
            fx, fy, fw, fh = f[name]
            if name in which:
                for v in rows:
                    if 0 <= v < fh:
                        for i in range(fw):
                            c = fn(name, u0 + i, v, fh) if fn else self.colour(u0 + i, v, fh)
                            if c is not None:
                                self.im.putpixel((fx + i, fy + v), c + (255,))
            u0 += fw

    def cap(self, box, face="top", fn=None):
        fx, fy, fw, fh = faces(*box)[face]
        for j in range(fh):
            for i in range(fw):
                c = fn(i, j) if fn else self.colour(i, j, fh)
                self.im.putpixel((fx + i, fy + j), c + (255,))

    def column(self, box, face, cols, rows, c):
        fx, fy, fw, fh = faces(*box)[face]
        for v in rows:
            for i in cols:
                if 0 <= i < fw and 0 <= v < fh:
                    self.im.putpixel((fx + i, fy + v), c + (255,))


def draw_head(cl):
    s, dark, light = cl.style, shade(cl.main, 0.72), shade(cl.main, 1.18)
    rows = {"chefhat": 4, "beanie": 4, "cap": 3, "tophat": 4, "sunhat": 4, "bucket": 4, "beret": 2, "sailor": 3, "visor": 0, "crown": 0}[s]
    if s not in ("crown", "visor"):
        cl.cap(HEAD, "top")
        cl.band(HEAD, range(rows))
    if s == "chefhat":   # a plain white chef's hat with one soft fold line
        cl.band(HEAD, (3,), fn=lambda n, u, v, h: shade(cl.main, 0.9))
    elif s == "beanie":
        cl.band(HEAD, (2, 3), fn=lambda n, u, v, h: shade(cl.main, 0.82 if u % 2 else 0.94))   # the folded rib cuff
        cl.band(HEAD, (4,), ("back",))
        cl.column(HEAD, "top", (3, 4), (3, 4), cl.trim)   # a pom-pom
    elif s == "cap":
        cl.band(HEAD, (3,), ("front",), fn=lambda n, u, v, h: dark)   # the peak
        cl.column(HEAD, "top", (3, 4), (3, 4), dark)                   # the button
    elif s == "tophat" or s == "sunhat" or s == "sailor":
        cl.band(HEAD, (rows - 2,), fn=lambda n, u, v, h: cl.second)    # the band
        if s != "sailor":
            cl.band(HEAD, (rows - 1,), fn=lambda n, u, v, h: light if s == "sunhat" else dark)   # the brim
        else:
            cl.band(HEAD, (rows - 1,), fn=lambda n, u, v, h: cl.second)
    elif s == "bucket":
        cl.band(HEAD, (rows - 1,), fn=lambda n, u, v, h: dark)
    elif s == "beret":
        cl.band(HEAD, (0,), fn=lambda n, u, v, h: dark if n != "right" else cl.main)
        cl.column(HEAD, "top", (6,), (1,), dark)
    elif s == "crown":   # a ring of flowers and leaves round the top of the head
        leaf = (86, 150, 70)
        cl.band(HEAD, (1, 2), fn=lambda n, u, v, h: (cl.trim if (u % 4 == 1 and v == 1) else cl.main if u % 4 in (0, 1, 2) else leaf))
    elif s == "visor":
        cl.band(HEAD, (2, 3), fn=lambda n, u, v, h: cl.main if v == 2 else dark)


def draw_chest(cl):
    s = cl.style
    sleeve = {"tee": 4, "shirt": 12 if cl.pat == "plaid" else 6}.get(s, 12)
    cl.cap(BODY, "top")
    cl.band(BODY, range(12))
    cl.cap(ARM, "top")
    arm_main = cl.second if cl.pat == "letter" else None
    cl.band(ARM, range(sleeve), fn=(lambda n, u, v, h: cl.colour(u, v, h, "solid" if arm_main else None, arm_main)))
    dark = shade(cl.main, 0.7)
    if cl.pat == "letter":   # a letterman jacket: plain body, white sleeves, a big G on the chest, striped cuffs
        cl.band(BODY, range(12), fn=lambda n, u, v, h: cl.colour(u, v, h, "solid"))
        g = ["###", "#..", "#.#", "###"]
        for j, row in enumerate(g):
            for i, ch in enumerate(row):
                if ch == "#":
                    cl.column(BODY, "front", (1 + i,), (2 + j,), cl.second)
        cl.band(ARM, (10,), fn=lambda n, u, v, h: cl.main)
        cl.band(BODY, (11,), fn=lambda n, u, v, h: shade(cl.main, 0.8) if u % 2 else cl.second)
    if cl.pat == "badge":     # a small gold badge on the left of the chest
        cl.column(BODY, "front", (5, 6), (3, 4), cl.second)
    if cl.pat == "nametag":   # a white name tag
        cl.column(BODY, "front", (5, 6), (3,), cl.second)
    if cl.pat == "reflect":   # reflective stripes round the coat and the sleeves
        stripe = lambda n, u, v, h: cl.second
        cl.band(BODY, (8,), fn=stripe)
        cl.band(ARM, (8,), fn=stripe)
    if s in ("parka", "coat", "raincoat", "cardigan", "jacket"):
        cl.column(BODY, "front", (4,), range(1, 12), dark)              # the zip / opening
    if cl.pat == "buttons":
        cl.column(BODY, "front", (3,), range(1, 12, 3), cl.second if s != "coat" else cl.second)
    if s in ("shirt", "tee", "sweater"):
        cl.column(BODY, "front", (3, 4), (0,), shade(cl.main, 0.62))    # the neckline
    if s in ("coat", "jacket", "parka"):
        cl.column(BODY, "front", (2, 5), (0, 1), shade(cl.main, 1.25))   # the collar
    if cl.extra == "fur":
        fur = lambda n, u, v, h: shade(cl.trim, 0.9 if (u + v) % 2 else 1.0)
        cl.band(BODY, (11,), fn=fur)
        cl.band(ARM, (10, 11), fn=fur)
        cl.column(BODY, "front", range(8), (0,), cl.trim)
    if s in ("sweater",) or cl.pat in ("knit", "cable"):
        rib = lambda n, u, v, h: shade(cl.main, 0.8 if u % 2 else 0.95)
        cl.band(BODY, (11,), fn=rib)
        cl.band(ARM, (11,), fn=rib)


def draw_legs(cl):
    s = cl.style
    rows = {"pants": 12, "shorts": 6, "skirt": 7}[s]
    belt = shade(cl.trim, 0.9) if s != "skirt" else shade(cl.main, 0.75)
    cl.band(BODY, (10,), fn=lambda n, u, v, h: cl.colour(u, v, h) if s == "skirt" else belt)
    cl.band(BODY, (11,), fn=lambda n, u, v, h: cl.colour(u, v, h))
    cl.column(BODY, "front", (3, 4), (10,), (214, 184, 90))   # the buckle
    cl.cap(LEG, "top")
    if s == "skirt":
        cl.band(LEG, range(rows), fn=lambda n, u, v, h: shade(cl.main, 0.86 if u % 3 == 0 else 1.0 + v * 0.01))
    else:
        cl.band(LEG, range(rows))
    if cl.pat == "sidestripe":
        cl.band(LEG, range(rows), ("right", "left"), fn=lambda n, u, v, h: cl.second if u % 4 in (1, 2) else None)
    if cl.pat == "reflect":
        cl.band(LEG, (8,), fn=lambda n, u, v, h: cl.second)
    if cl.pat == "denim":
        cl.band(LEG, (rows - 1,), fn=lambda n, u, v, h: shade(cl.main, 1.25))   # the hem
    if s == "pants":
        cl.band(LEG, (11,), fn=lambda n, u, v, h: shade(cl.colour(u, v, h), 0.85))


def draw_feet(cl):
    s = cl.style
    sole = (40, 36, 34) if s not in ("sneakers",) else (240, 240, 236)
    top = {"boots": 6, "shoes": 9, "sneakers": 8, "sandals": 10}[s]
    rows = range(top, 12)
    if s == "sandals":
        cl.band(LEG, rows, fn=lambda n, u, v, h: sole if v == 11 else (cl.main if (u + v) % 3 == 0 or v == 10 else None))
    else:
        cl.band(LEG, rows)
        cl.band(LEG, (11,), fn=lambda n, u, v, h: sole)
    if s == "sneakers":
        cl.column(LEG, "front", (1, 2), (top + 1,), cl.trim if cl.trim != cl.main else (250, 250, 250))   # laces
        accent = cl.second if cl.main != cl.second else cl.trim
        cl.band(LEG, (10,), ("right", "left"), fn=lambda n, u, v, h: accent if u % 4 in (1, 2) else None)
    if s == "boots" and cl.extra == "fur":
        cl.band(LEG, (top, top + 1), fn=lambda n, u, v, h: shade(cl.trim, 0.9 if (u + v) % 2 else 1.0))
    if s == "boots" and cl.extra != "fur":
        cl.band(LEG, (top,), fn=lambda n, u, v, h: shade(cl.main, 1.2))
    cl.cap(LEG, "bottom", fn=lambda i, j: sole)


DRAW = {"head": draw_head, "chest": draw_chest, "legs": draw_legs, "feet": draw_feet}


def worn_texture(outfit, slot):
    cl = Cloth(outfit, slot)
    DRAW[slot](cl)
    return cl.im


# ---------------------------------------------------------------- the 16 x 16 icons
ICONS = {
    "chefhat": ["", "..mmmmmmmmmmm", ".mmmmmmmmmmmmm", ".mmmmmmmmmmmmm", "..mmmmmmmmmmm", "...mmmmmmmmm", "...mmmmmmmmm",
                "...mmmmmmmmm", "...lllllllll", "...ddddddddd"],
    "beanie": ["", "", "", "......tt", ".....mmmm", "...mmmmmmmm", "..mmmmmmmmmm", "..mmmmmmmmmm", ".mmmmmmmmmmmm",
               ".mmmmmmmmmmmm", ".dddddddddddd", ".dddddddddddd", ".dddddddddddd"],
    "cap": ["", "", "", "", ".....mmmmm", "...mmmmmmmmm", "..mmmmmmmmmmm", "..mmmmmmmmmmm", "..mmmmmmmmmmm",
            "..mmmmmmmmmmmdddd", "..ddddddddddddddd"],
    "tophat": ["", "", "...mmmmmmmmmm", "...mmmmmmmmmm", "...mmmmmmmmmm", "...mmmmmmmmmm", "...mmmmmmmmmm", "...mmmmmmmmmm",
               "...ssssssssss", "...ssssssssss", ".ddddddddddddddd", ".ddddddddddddddd"],
    "sunhat": ["", "", "", "", ".....mmmmmm", "....mmmmmmmm", "....mmmmmmmm", "....ssssssss", ".llllllllllllll",
               "llllllllllllllll", ".llllllllllllll"],
    "bucket": ["", "", "", "", ".....mmmmmm", "....mmmmmmmm", "....mmmmmmmm", "....mmmmmmmm", "...mmmmmmmmmm",
               "..dddddddddddd", ".dddddddddddddd"],
    "beret": ["", "", "", "", "", "........d", "....mmmmmmmm", "..mmmmmmmmmmmm", ".mmmmmmmmmmmmmm", "..ddddddddddddd",
              "....dddddddd"],
    "sailor": ["", "", "", "", "....mmmmmmmm", "...mmmmmmmmmm", "...mmmmmmmmmm", "...ssssssssss", "...ssssssssss",
               "....dddddddd"],
    "crown": ["", "", "", "", "", "..t..g..t..g..t", ".sts.gg.sts.gg.sts", "..s.g..g.s.g..g.s", "..gggggggggggggg",
              "...gggggggggggg"],
    "visor": ["", "", "", "", "", "", "..mmmmmmmmmmmm", "..m..........m", "..mmmmmmmmmmmmdddd"],
    "long": ["", "", "....mmm..mmm", "..mmmmmmmmmmmm", ".mmmmmmmmmmmmmm", ".mmmmmmmmmmmmmm", ".mmm.mmmmmm.mmm",
             ".mmm.mmmmmm.mmm", ".mmm.mmmmmm.mmm", ".mmm.mmmmmm.mmm", ".ddd.mmmmmm.ddd", ".....mmmmmm", ".....mmmmmm",
             ".....dddddd"],
    "short": ["", "", "....mmm..mmm", "..mmmmmmmmmmmm", ".mmmmmmmmmmmmmm", ".mmmmmmmmmmmmmm", ".ddd.mmmmmm.ddd",
              ".....mmmmmm", ".....mmmmmm", ".....mmmmmm", ".....mmmmmm", ".....mmmmmm", ".....dddddd"],
    "pants": ["", "", "....tttttttt", "....mmmmmmmm", "....mmmmmmmm", "....mmmmmmmm", "....mmm..mmm", "....mmm..mmm",
              "....mmm..mmm", "....mmm..mmm", "....mmm..mmm", "....mmm..mmm", "....mmm..mmm", "....ddd..ddd"],
    "shorts": ["", "", "", "", "....tttttttt", "....mmmmmmmm", "....mmmmmmmm", "....mmmmmmmm", "....mmm..mmm",
               "....mmm..mmm", "....ddd..ddd"],
    "skirt": ["", "", "", "", ".....dddddd", ".....mmmmmm", "....mmmmmmmm", "....mmmmmmmm", "...mmmmmmmmmm",
              "...mmmmmmmmmm", "..mmmmmmmmmmmm", "..dddddddddddd"],
    "boots": ["", "", "", ".....tmmmm", ".....mmmmm", ".....mmmmm", ".....mmmmm", ".....mmmmm", ".....mmmmm",
              ".....mmmmmmmm", ".....mmmmmmmmm", ".....ooooooooo"],
    "shoes": ["", "", "", "", "", "", "", "", "...mmmm...mmmm", "..mmmmmm.mmmmmm", "..mmmmmm.mmmmmm",
              "..oooooo.oooooo"],
    "sneakers": ["", "", "", "", "", "", "", "...mmm....mmm", "..mmtmm..mmtmm", "..mmmmmm.mmmmmm", "..mmmmmm.mmmmmm",
                 "..oooooo.oooooo"],
    "sandals": ["", "", "", "", "", "", "", "", "", "...m.m....m.m", "..mmmmm..mmmmm", "..oooooo.oooooo"],
}


def icon_rows(slot, style, pat):
    if slot == "head":
        return ICONS[style]
    if slot == "chest":
        return ICONS["short" if style == "tee" or (style == "shirt" and pat != "plaid") else "long"]
    return ICONS[style]


def icon(outfit, slot):
    cl = Cloth(outfit, slot)
    rows = icon_rows(slot, cl.style, cl.pat)
    sole = (240, 240, 236) if cl.style == "sneakers" else (46, 40, 38)
    im = Image.new("RGBA", (16, 16), CLEAR)
    top = (16 - len(rows)) // 2 + 1
    for y, row in enumerate(rows):
        for x, ch in enumerate(row[:16]):
            if ch == ".":
                continue
            v = y
            if ch == "m":
                c = cl.colour(x, v, len(rows))
                if cl.pat == "letter":
                    c = cl.second if row in ICONS["long"] and (x <= 3 or x >= 12) and slot == "chest" else cl.main
            elif ch == "d":
                c = shade(cl.main, 0.72)
            elif ch == "s":
                c = cl.second
            elif ch == "t":
                c = cl.trim if slot != "legs" else shade(cl.trim, 0.9)
            elif ch == "l":
                c = shade(cl.main, 1.12)
            elif ch == "g":
                c = (86, 150, 70)
            elif ch == "o":
                c = sole
            else:
                continue
            f = 1.08 - 0.16 * (x + y) / 28.0    # light from the top left
            im.putpixel((x, top + y), shade(c, f) + (255,))
    if cl.pat in ("badge", "nametag") and slot == "chest":
        for (x, y) in ((9, 5), (10, 5)) + (((9, 6), (10, 6)) if cl.pat == "badge" else ()):
            im.putpixel((x, top + y), cl.second + (255,))
    if cl.pat == "reflect":
        for x in range(16):
            for y in range(len(rows)):
                if im.getpixel((x, top + y))[3] and y == (7 if slot == "chest" else 8):
                    im.putpixel((x, top + y), cl.second + (255,))
    if cl.pat == "letter":   # the G on the chest
        for (x, y) in ((6, 5), (7, 5), (6, 6), (6, 7), (7, 7)):
            im.putpixel((x, top + y), cl.second + (255,))
    if cl.extra == "fur" and slot == "chest":
        for x in range(5, 11):
            im.putpixel((x, top + len(rows) - 1), cl.trim + (255,))
    return outline(im, shade(cl.main, 0.38))


def outline(im, ink):
    out = im.copy()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if im.getpixel((x, y))[3]:
                continue
            if any(0 <= x + dx < w and 0 <= y + dy < h and im.getpixel((x + dx, y + dy))[3]
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out.putpixel((x, y), ink + (255,))
    return out


# ---------------------------------------------------------------- the pack files
GEOMETRY = {"head": "geometry.humanoid.armor.helmet", "chest": "geometry.humanoid.armor.chestplate",
            "legs": "geometry.humanoid.armor.leggings", "feet": "geometry.humanoid.armor.boots"}
HIDE = {"head": "variable.helmet_layer_visible = 0.0;", "chest": "variable.chest_layer_visible = 0.0;",
        "legs": "variable.leg_layer_visible = 0.0;", "feet": "variable.boot_layer_visible = 0.0;"}
GROUP = {"head": "minecraft:itemGroup.name.helmet", "chest": "minecraft:itemGroup.name.chestplate",
         "legs": "minecraft:itemGroup.name.leggings", "feet": "minecraft:itemGroup.name.boots"}


def item_json(outfit, slot, key=None):
    key = key or f"fashion_{outfit}_{slot}"
    o = record(outfit)
    colour = C.SEASONS[o["season"]]["colour"] if "season" in o else "§f"
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}",
                        "menu_category": {"category": "equipment", "group": GROUP[slot], "is_hidden_in_commands": False}},
        "components": {
            "minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
            "minecraft:display_name": {"value": f"{colour}{o['pieces'][slot]['name']}"},
            "minecraft:max_stack_size": 1,
            "minecraft:wearable": {"slot": C.WEAR_SLOT[slot], "protection": 0},
        }}}


def attachable_json(outfit, slot, key=None, tex=None):
    key = key or f"fashion_{outfit}_{slot}"
    return {"format_version": "1.10.0", "minecraft:attachable": {"description": {
        "identifier": f"galaxysmp:{key}",
        "materials": {"default": "armor", "enchanted": "armor_enchanted"},
        "textures": {"default": tex or f"textures/models/fashion/{outfit}_{slot}", "enchanted": "textures/misc/enchanted_item_glint"},
        "geometry": {"default": GEOMETRY[slot]},
        "scripts": {"parent_setup": HIDE[slot]},
        "render_controllers": ["controller.render.armor"]}}}


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=1)
        f.write("\n")


def main():
    tex = os.path.join(RP, "textures", "models", "fashion")
    os.makedirs(tex, exist_ok=True)
    item_tex_path = os.path.join(RP, "textures", "item_texture.json")
    with open(item_tex_path) as f:
        item_tex = json.load(f)
    for item, outfit, slot in C.pieces():
        key = f"fashion_{outfit}_{slot}"
        worn_texture(outfit, slot).save(os.path.join(tex, f"{outfit}_{slot}.png"))
        icon(outfit, slot).save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        item_tex["texture_data"][f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        write_json(os.path.join(BP, "items", f"{key}.json"), item_json(outfit, slot))
        write_json(os.path.join(RP, "attachables", f"{key}.json"), attachable_json(outfit, slot))
    for item, job, slot in C.uniform_pieces():     # work uniforms (uniforms.py)
        key, rec = item.split(":")[1], f"uniform:{job}"
        worn_texture(rec, slot).save(os.path.join(tex, f"uniform_{job}_{slot}.png"))
        icon(rec, slot).save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        item_tex["texture_data"][f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        write_json(os.path.join(BP, "items", f"{key}.json"), item_json(rec, slot, key))
        write_json(os.path.join(RP, "attachables", f"{key}.json"),
                   attachable_json(rec, slot, key, f"textures/models/fashion/uniform_{job}_{slot}"))
    write_json(item_tex_path, item_tex)
    print(f"{len(C.pieces())} pieces and {len(C.uniform_pieces())} uniform pieces written")


# ---------------------------------------------------------------- a lookbook picture (not part of the pack)
SKIN, SKIN_D, HAIR, EYE = (214, 160, 124), (190, 136, 104), (78, 52, 34), (60, 80, 150)
BASE_SHIRT, BASE_PANTS = (120, 128, 140), (70, 74, 90)


def front(im, box, face="front"):
    fx, fy, fw, fh = faces(*box)[face]
    return im.crop((fx, fy, fx + fw, fy + fh))


def figure(outfit):
    """A front view of a plain player wearing the whole outfit, 16 x 32 texels."""
    fig = Image.new("RGBA", (16, 32), CLEAR)
    d = ImageDraw.Draw(fig)
    d.rectangle((4, 0, 11, 7), fill=SKIN)                 # head
    d.rectangle((4, 0, 11, 1), fill=HAIR)
    fig.putpixel((5, 4), EYE + (255,)); fig.putpixel((6, 4), (255, 255, 255, 255))
    fig.putpixel((9, 4), (255, 255, 255, 255)); fig.putpixel((10, 4), EYE + (255,))
    d.rectangle((7, 6, 8, 6), fill=SKIN_D)
    d.rectangle((4, 8, 11, 19), fill=BASE_SHIRT)          # body
    d.rectangle((0, 8, 3, 19), fill=SKIN); d.rectangle((12, 8, 15, 19), fill=SKIN)   # arms
    d.rectangle((4, 20, 11, 31), fill=BASE_PANTS)          # legs
    layers = {s: worn_texture(outfit, s) for s in C.SLOTS}
    paste = lambda part, at: fig.alpha_composite(part, at)
    paste(front(layers["head"], HEAD), (4, 0))
    paste(front(layers["chest"], BODY), (4, 8))
    arm = front(layers["chest"], ARM)
    paste(arm, (0, 8)); paste(arm.transpose(Image.FLIP_LEFT_RIGHT), (12, 8))
    paste(front(layers["legs"], BODY), (4, 8))
    for x in (4, 8):
        paste(front(layers["legs"], LEG), (x, 20))
        paste(front(layers["feet"], LEG), (x, 20))
    return fig


def preview(path, names=None):
    scale, cols = 8, 6
    names = names or list(C.OUTFITS)
    cols = min(cols, len(names))
    rows = (len(names) + cols - 1) // cols
    cw, ch = 16 * scale + 60, 32 * scale + 110
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (12, 18, 44, 255))
    d = ImageDraw.Draw(sheet)
    for i, oid in enumerate(names):
        o = record(oid)
        x, y = (i % cols) * cw, (i // cols) * ch
        fig = figure(oid).resize((16 * scale, 32 * scale), Image.NEAREST)
        sheet.alpha_composite(fig, (x + 30, y + 20))
        for j, s in enumerate(C.SLOTS):
            ic = icon(oid, s).resize((32, 32), Image.NEAREST)
            sheet.alpha_composite(ic, (x + 8 + j * 36, y + 32 * scale + 28))
        d.text((x + 10, y + 32 * scale + 66), o["name"], fill=(240, 244, 255))
        d.text((x + 10, y + 32 * scale + 82), C.SEASONS[o["season"]]["name"] + " collection" if "season" in o else "Work uniform",
               fill=(150, 170, 220))
    sheet.save(path)
    print("preview:", path)


if __name__ == "__main__":
    if "--uniforms" in sys.argv:
        preview(sys.argv[sys.argv.index("--uniforms") + 1], [f"uniform:{j}" for j in C.UNIFORMS])
    elif "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])
    else:
        main()
