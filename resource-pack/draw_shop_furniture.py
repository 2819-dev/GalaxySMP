"""Draws the craftable Shop Furniture set and writes every file it needs in both packs.

Blocks (front of every model is -z, the north face, which turns to face the player when placed):
  Glass Door        two blocks tall, opens and closes (GalaxyLink adds the top half and swings it)
  Checkout Counter  slatted light-wood counter with a quartz top and cubbies on the staff side
  Display Case      white cabinet with a glass case on top, gold bars, gems and a watch inside
  Cash Register     till with a keypad, a drawer and a lit screen; sits on top of a counter
  Store Shelf       steel shelving with stocked products and price strips
  Drinks Fridge     glass-door cooler with bottles and cans, softly lit
  Clothes Rack      chrome rail with five shirts on hangers
  Open Sign         neon OPEN sign for a window or wall, glows
  Pendant Light     black shade on a cord, hangs from the ceiling, full light
  Shopping Basket   red mesh basket with a handle and a little shopping inside
  Anti-Theft Alarm  slim white box with a speaker grille and a red light; put it on the wall above a store's door

Texture rules (Minecraft's own style for block textures):
  - one texel per model unit (a full block face is exactly 16 x 16), so no pixel is ever stretched or squashed (no "mixels")
  - every face is cut from a 16 x 16 material tile at its real position in the block, so neighbouring faces line up like vanilla
  - small hand-picked palettes per material (3-4 close shades), light comes from the top left, no gradients or photo noise
  - glass works like vanilla glass: a clear pane with a few light streaks (alpha test, no half-transparent pixels)
  - no logos, no brand names

Usage: python3 draw_shop_furniture.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_<key>.png, src/models/blocks/galaxysmp_<key>[_part].geo.json,
         src/textures/items/galaxysmp_glass_door.png, and in behavior-pack/src: blocks/<key>.json, recipes/<key>.json,
         items/glass_door.json, loot_tables/blocks/glass_door.json.  terrain_texture.json, item_texture.json, blocks.json and
         en_US.lang get their entries (other entries are kept).
"""
import json
import os
import random
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RP = os.path.join(HERE, "src")
BP = os.path.join(HERE, "..", "behavior-pack", "src")


def hx(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in range(0, 6, 2)) + (255,)


CLEAR = (0, 0, 0, 0)

# ---------------------------------------------------------------- material tiles (16 x 16, like a vanilla block texture)
def speckle_tile(pal, seed, weights=(70, 12, 12, 6)):
    """pal[0] is the base; the other shades are scattered in short horizontal runs (1-2 px), like vanilla iron or concrete."""
    r = random.Random(seed)
    t = [[hx(pal[0])] * 16 for _ in range(16)]
    shades = [hx(c) for c in pal[1:]]
    w = list(weights[1:len(pal)])
    for y in range(16):
        x = 0
        while x < 16:
            roll = r.randrange(100)
            acc, pick = weights[0], None
            if roll >= acc:
                for i, wt in enumerate(w):
                    acc += wt
                    if roll < acc:
                        pick = shades[i]
                        break
            run = 1 + (r.random() < 0.45)
            for k in range(run):
                if pick is not None and x + k < 16:
                    t[y][x + k] = pick
            x += run
    return t


def plank_tile(pal, seed, vertical=False):
    """Light wood boards, 4 px wide, with darker seams and a few grain streaks (like vanilla planks, smaller).
    vertical=True stands the boards up (slatted panels)."""
    r = random.Random(seed)
    base, light, grain, seam = [hx(c) for c in pal]
    t = [[base] * 16 for _ in range(16)]
    for y in range(16):
        if y % 4 == 3:
            t[y] = [seam] * 16
            continue
        for x in range(16):
            if r.random() < 0.10:
                t[y][x] = light
        if r.random() < 0.55:
            x0, n = r.randrange(16), r.randrange(3, 7)
            for k in range(n):
                t[y][(x0 + k) % 16] = grain
    if not vertical:
        for row in range(4):  # board ends
            x = r.randrange(16)
            for y in range(row * 4, row * 4 + 3):
                t[y][x] = seam
    if vertical:
        t = [[t[x][y] for x in range(16)] for y in range(16)]
    return t


def glass_tile():
    """Vanilla-style clear glass: see-through, with two short diagonal light streaks."""
    t = [[CLEAR] * 16 for _ in range(16)]
    hi, lo = hx("#e9f6f8"), hx("#c4e2e8")
    for k in range(4):
        t[3 + k][11 - k] = hi
    t[2][12] = lo
    for k in range(3):
        t[10 + k][6 - k] = hi
    t[9][7] = lo
    t[13][3] = lo
    return t


def solid(c):
    return [[hx(c)] * 16 for _ in range(16)]


MAT = {
    "frame": speckle_tile(["#3e4349", "#393d43", "#454a51", "#34383d"], "frame"),     # dark aluminium (doors, fridge)
    "alu": speckle_tile(["#b8bdc4", "#b2b7be", "#bec3ca"], "alu", (84, 9, 7)),   # slim door frame
    "chrome": speckle_tile(["#c9cdd3", "#bec2c8", "#d6dade", "#b2b6bc"], "chrome"),
    "steel": speckle_tile(["#9fa4ab", "#979ca3", "#a9aeb5", "#8f949b"], "steel"),
    "quartz": speckle_tile(["#ebe5dc", "#e5dfd5", "#f1ece5", "#ded7cb"], "quartz", (78, 10, 8, 4)),
    "white": speckle_tile(["#e2e4e5", "#dcdedf", "#e8eaeb", "#d5d7d8"], "white", (78, 10, 8, 4)),
    "wood": plank_tile(["#c9a774", "#d3b382", "#b8945f", "#a07f4f"], "wood", vertical=True),
    "black": speckle_tile(["#2a2c30", "#26282c", "#303236", "#222427"], "black"),
    "glass": glass_tile(),
    "inside": speckle_tile(["#e6eef0", "#e0e9eb", "#edf3f4"], "inside", (80, 12, 8)),
    "red": speckle_tile(["#c4352f", "#bb302a", "#cd3e37", "#b02b26"], "red"),
    "gold": speckle_tile(["#f2c94c", "#e6b93a", "#f8dc76", "#d4a62c"], "gold"),
    "gem": speckle_tile(["#5fd8e0", "#4cc6cf", "#8eeaf0", "#3aaeb8"], "gem"),
    "velvet": speckle_tile(["#7a2335", "#6f1f30", "#85293c"], "velvet"),
    "bulb": speckle_tile(["#fff3cf", "#ffeab0", "#fff9e8"], "bulb", (70, 18, 12)),
    "bread": speckle_tile(["#c98a3d", "#b97a33", "#d89b4b", "#a86c2b"], "bread"),
    "apple": speckle_tile(["#d23a30", "#c1322a", "#e0473c"], "apple"),
    "sign": solid("#1b1d21"),
}


def shade(c, f):
    return tuple(max(0, min(255, int(round(v * f)))) for v in c[:3]) + (c[3],)


def product_tile(c):
    """A plain packaging colour with a faint speckle."""
    tone = lambda f: "#%02x%02x%02x" % shade(hx(c), f)[:3]
    return speckle_tile([c, tone(0.94), tone(1.06)], c, (82, 10, 8))


# ---------------------------------------------------------------- model building
FACES = ("north", "south", "east", "west", "up", "down")


class Cube:
    def __init__(self, o, s, mat, decal=None, hide=(), mats=None, bevel=True):
        self.o, self.s, self.mat, self.bevel = list(o), list(s), mat, bevel
        self.decal = decal or {}          # face -> fn(face_canvas)
        self.hide = set(hide)             # faces left out of the model (never seen)
        self.mats = mats or {}            # face -> material for that face only


class Face:
    """One face's pixels, as seen from outside the block (x to the right, y down)."""
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.p = [[CLEAR] * w for _ in range(h)]

    def px(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.p[y][x] = hx(c) if isinstance(c, str) else c

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px(x, y, c)

    def get(self, x, y):
        return self.p[y][x]


def face_frame(c, face):
    """World axes of a face: (origin corner, u axis, v axis, width, height).  u runs to the right and v down, seen from outside."""
    (x0, y0, z0), (sx, sy, sz) = c.o, c.s
    x1, y1, z1 = x0 + sx, y0 + sy, z0 + sz
    return {
        "north": ((x1, y1, z0), (-1, 0, 0), (0, -1, 0), sx, sy),
        "south": ((x0, y1, z1), (1, 0, 0), (0, -1, 0), sx, sy),
        "east": ((x1, y1, z1), (0, 0, -1), (0, -1, 0), sz, sy),
        "west": ((x0, y1, z0), (0, 0, 1), (0, -1, 0), sz, sy),
        "up": ((x0, y1, z0), (1, 0, 0), (0, 0, 1), sx, sz),
        "down": ((x0, y0, z1), (1, 0, 0), (0, 0, -1), sx, sz),
    }[face]


def paint_face(c, face):
    org, ua, va, w, h = face_frame(c, face)
    w, h = int(round(w)), int(round(h))
    f = Face(w, h)
    tile = MAT[c.mats.get(face, c.mat)]
    for v in range(h):
        for u in range(w):
            # world position of this texel's centre, folded into the 16 x 16 tile (vanilla UV lock)
            p = [org[i] + ua[i] * (u + 0.5) + va[i] * (v + 0.5) for i in range(3)]
            if face in ("north", "south"):
                tu, tv = (p[0] if face == "south" else -p[0]), 16 - p[1]
            elif face in ("east", "west"):
                tu, tv = (p[2] if face == "west" else -p[2]), 16 - p[1]
            else:
                tu, tv = p[0], p[2]
            f.p[v][u] = tile[int(tv // 1) % 16][int(tu // 1) % 16]
    mat = c.mats.get(face, c.mat)
    if c.bevel and (mat in BEVEL or mat.startswith("p")) and w >= 3 and h >= 3:
        # vanilla-style edge definition: a lighter rim on the top and left, a darker rim on the bottom and right
        for x in range(w):
            f.p[0][x] = shade(f.p[0][x], 1.05)
            f.p[h - 1][x] = shade(f.p[h - 1][x], 0.90)
        for y in range(1, h - 1):
            f.p[y][0] = shade(f.p[y][0], 1.03)
            f.p[y][w - 1] = shade(f.p[y][w - 1], 0.93)
    if face in c.decal:
        c.decal[face](f)
    return f


BEVEL = {"frame", "chrome", "steel", "quartz", "white", "wood", "black", "red", "gold", "velvet", "bread", "apple", "gem"}


def turn_open(c):
    """The same cube, swung open: the door hinge is the north-west corner, the panel ends up along the west edge."""
    (x0, y0, z0), (sx, sy, sz) = c.o, c.s
    # rotate about (-6.5, -6.5) (the middle of the 3 px thick panel at the hinge): (dx, dz) -> (-dz, dx)
    nx0, nz0 = -13 - (z0 + sz), x0
    face_map = {"north": "east", "east": "south", "south": "west", "west": "north", "up": "up", "down": "down"}
    return Cube([nx0, y0, nz0], [sz, sy, sx], c.mat, {face_map[k]: v for k, v in c.decal.items()},
                {face_map[k] for k in c.hide}, {face_map[k]: v for k, v in c.mats.items()}, c.bevel)


# ---------------------------------------------------------------- decals
def rim(col):
    def f(face):
        for x in range(face.w):
            face.px(x, 0, col); face.px(x, face.h - 1, col)
        for y in range(face.h):
            face.px(0, y, col); face.px(face.w - 1, y, col)
    return f


def counter_front(face):          # the slats meet a shadow line under the top
    for x in range(face.w):
        face.px(x, face.h - 1, "#a88552")


def counter_back(face):           # two cubbies with a shelf between, on the staff side
    for (y0, y1) in ((1, 5), (7, 11)):
        face.rect(1, y0, 14, y1, "#5a4630")
        face.rect(1, y0, 14, y0, "#3f3122")
        face.rect(2, y1, 13, y1, "#6c5639")
    face.rect(4, 9, 7, 11, "#e2e4e5")    # a stack of paper bags
    face.rect(4, 9, 7, 9, "#c9cbcc")
    face.rect(10, 3, 12, 5, "#7aa0c8")   # a box of receipts
    face.rect(10, 3, 12, 3, "#6189b3")


def cabinet_front(face):
    for x in range(1, face.w - 1):
        face.px(x, 1, "#d5d7d8")
    face.rect(6, 3, 9, 3, "#9fa4ab")     # a slim handle


def register_screen(face):        # facing the player: a lit till screen, two item lines and the total
    face.rect(0, 0, face.w - 1, face.h - 1, "#2a2c30")
    face.rect(1, 1, face.w - 2, face.h - 2, "#173e44")
    face.rect(1, 1, 3, 1, "#8fe3d6"); face.px(face.w - 2, 1, "#5bb8ab")
    face.rect(1, 2, 2, 2, "#5bb8ab"); face.px(face.w - 2, 2, "#5bb8ab")
    face.rect(face.w - 3, face.h - 2, face.w - 2, face.h - 2, "#ffd36b")   # total


def keypad(face):                 # top of the keypad: rows of keys
    for y in range(1, face.h - 1, 2):
        for x in range(2, face.w - 2, 2):
            face.px(x, y, "#e2e4e5")
    face.px(face.w - 3, face.h - 2, "#6fcf72")   # the green "pay" key
    face.px(face.w - 3, face.h - 4, "#e0574f")   # the red "cancel" key


def drawer(face):
    face.rect(1, 1, face.w - 2, 1, "#3a3c41")
    face.rect(face.w // 2 - 1, 2, face.w // 2, 2, "#9fa4ab")


def printer_slot(face):
    face.rect(2, 2, face.w - 3, 2, "#151619")
    face.rect(3, 1, face.w - 4, 1, "#f1ece5")      # the end of a receipt


def pegboard(face):
    for y in range(1, face.h, 2):
        for x in range(1 + (y // 2) % 2, face.w, 2):
            face.px(x, y, "#cdd0d2")


def price_strip(face):
    face.rect(0, 0, face.w - 1, face.h - 1, "#3a3d42")
    for x in range(1, face.w - 1, 4):
        face.rect(x, 0, x + 1, 0, "#f3f0e4")
        face.px(x + 1, 0, "#f2c94c")


def label(col):
    def f(face):
        if face.h >= 3:
            y = face.h // 2
            for x in range(face.w):
                face.px(x, y, col)
        face.px(0, 0, shade(face.get(0, 0), 1.08) if face.get(0, 0)[3] else face.get(0, 0))
    return f


def cap(col):
    def f(face):
        for x in range(face.w):
            face.px(x, 0, col)
    return f


def bottle(body, cap_col, band):
    def f(face):
        f_cap = cap(cap_col); f_cap(face)
        if face.h >= 4:
            for x in range(face.w):
                face.px(x, face.h - 2, band)
    return f


def fridge_header(face):          # the lit panel above the glass door
    face.rect(0, 0, face.w - 1, face.h - 1, "#3e4349")
    face.rect(2, 0, face.w - 3, 0, "#f4fbff")
    face.rect(1, 0, 1, 0, "#d9eef6"); face.rect(face.w - 2, 0, face.w - 2, 0, "#d9eef6")


def vents(face):
    for x in range(2, face.w - 2, 2):
        face.px(x, 0, "#24272b")


def fridge_handle(face):          # chrome bar on the door's right stile
    for y in range(1, face.h - 1):
        face.px(0, y, "#c9cdd3")
    face.px(0, 1, "#d6dade")


SHIRT = [".XX..XX.", "XXXXXXXX", "XXXXXXXX", "XX.XX.XX", ".XXXXXX.", ".XXXXXX.", ".XXXXXX.", ".XXXXXX."]


def shirt(col):
    base = hx(col)
    dark, light = shade(base, 0.82), shade(base, 1.12)

    def f(face):
        for y, row in enumerate(SHIRT):
            for x, ch in enumerate(row):
                face.px(x, y, base if ch == "X" else CLEAR)
        face.px(3, 0, dark); face.px(4, 0, dark)        # collar
        face.px(2, 1, light); face.px(5, 1, light)
        for y in range(4, 8):                           # fold
            face.px(4, y, dark if y % 2 else base)
        face.px(0, 3, dark); face.px(7, 3, dark)         # cuffs
    return f


def neon_open(face):
    face.rect(0, 0, 15, 9, "#1b1d21")
    for x in range(16):
        face.px(x, 1, "#5fe6ff"); face.px(x, 8, "#5fe6ff")
    letters = {
        "O": ["XXX", "X.X", "X.X", "X.X", "XXX"],
        "P": ["XXX", "X.X", "XXX", "X..", "X.."],
        "E": ["XXX", "X..", "XX.", "X..", "XXX"],
        "N": ["X..X", "XX.X", "X.XX", "X..X", "X..X"],
    }
    x = 0
    for ch in "OPEN":                 # 3 + 1 + 3 + 1 + 3 + 1 + 4 = 16: edge to edge, like a sign full of tube
        rows = letters[ch]
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                if c == "X":
                    face.px(x + dx, 3 + dy - 0, "#ff5148")
        x += len(rows[0]) + 1
    # a little brighter core on the O and the N, like a lit tube
    face.px(1, 3, "#ffa59c"); face.px(12, 4, "#ffa59c")


def shade_bottom(face):           # underside of the lamp shade: gold inside, bulb in the middle
    face.rect(0, 0, face.w - 1, face.h - 1, "#2a2c30")
    face.rect(1, 1, face.w - 2, face.h - 2, "#d4a62c")
    face.rect(2, 2, face.w - 3, face.h - 3, "#f2c94c")


def mesh(face):                   # basket walls: a grid of square holes with a solid rim
    for y in range(1, face.h - 1):
        for x in range(1, face.w - 1):
            if y % 2 == 1 and x % 2 == 1 and y < face.h - 1:
                face.px(x, y, CLEAR)


def kick_plate(face):            # brushed steel plate along the bottom of the door
    for x in range(face.w):
        face.px(x, 0, "#c9cdd3" if x % 3 else "#d6dade")
        face.px(x, 1, "#a9aeb5" if x % 4 else "#b2b6bc")
        face.px(x, 2, "#8f949b")


# ---------------------------------------------------------------- the blocks
def door_cubes(upper):
    """A plain glass door: a slim 1 px aluminium frame on the sides (and across the top), glass right down to the floor,
    and a slim pull handle on the latch side.  The hinge is on the west side (-x); mirror() makes the other hand."""
    c = [Cube([-8, 0, -8], [1, 16, 3], "alu", hide=("up",) if not upper else ()),
         Cube([7, 0, -8], [1, 16, 3], "alu", hide=("up",) if not upper else ())]
    if not upper:
        c += [Cube([-7, 0, -7], [14, 16, 1], "glass", hide=("east", "west", "up", "down")),
              Cube([5, 5, -8], [1, 11, 1], "chrome", hide=("up",)),       # pull handle, front
              Cube([5, 5, -6], [1, 11, 1], "chrome", hide=("up",))]     # and back
    else:
        c += [Cube([-7, 15, -8], [14, 1, 3], "alu"),
              Cube([-7, 0, -7], [14, 15, 1], "glass", hide=("east", "west", "up", "down")),
              Cube([5, 0, -8], [1, 3, 1], "chrome", hide=("down",)),
              Cube([5, 0, -6], [1, 3, 1], "chrome", hide=("down",))]
    for cube in c:
        cube.bevel = False
    return c


def mirror(c):
    """The same cube for a door hinged on the other side (x flipped)."""
    (x0, y0, z0), (sx, sy, sz) = c.o, c.s
    fm = {"east": "west", "west": "east"}
    return Cube([-x0 - sx, y0, z0], [sx, sy, sz], c.mat, {fm.get(k, k): v for k, v in c.decal.items()},
                {fm.get(k, k) for k in c.hide}, {fm.get(k, k): v for k, v in c.mats.items()}, c.bevel)


def door_parts():
    """Every door model: bottom/top, closed/open, hinge on the left (default) or right (_r, the mirror image)."""
    parts = {}
    for upper in (False, True):
        base = door_cubes(upper)
        name = "upper" if upper else "lower"
        parts[name] = base
        parts[name + "_open"] = [turn_open(c) for c in base]
        parts[name + "_r"] = [mirror(c) for c in base]
        parts[name + "_open_r"] = [mirror(turn_open(c)) for c in base]
    return parts


def counter():
    return [Cube([-8, 0, -7], [16, 1, 14], "black", hide=("down",)),
            Cube([-8, 1, -8], [16, 13, 16], "wood", decal={"north": counter_front, "south": counter_back}, hide=("down",)),
            Cube([-8, 14, -8], [16, 2, 16], "quartz", decal={f: rim("#ded7cb") for f in ("north", "south", "east", "west")})]


def display_case():
    c = [Cube([-8, 0, -7], [16, 1, 14], "black", hide=("down",)),
         Cube([-8, 1, -8], [16, 6, 16], "white", decal={"north": cabinet_front}, hide=("down",))]
    for x in (-8, 7):
        for z in (-8, 7):
            c.append(Cube([x, 7, z], [1, 8, 1], "chrome", hide=("down",)))
    c += [Cube([-8, 15, -8], [16, 1, 1], "chrome"), Cube([-8, 15, 7], [16, 1, 1], "chrome"),
          Cube([-8, 15, -7], [1, 1, 14], "chrome"), Cube([7, 15, -7], [1, 1, 14], "chrome")]
    pane = ("east", "west", "up", "down")
    c += [Cube([-7, 7, -8], [14, 8, 1], "glass", hide=pane), Cube([-7, 7, 7], [14, 8, 1], "glass", hide=pane),
          Cube([-8, 7, -7], [1, 8, 14], "glass", hide=("north", "south", "up", "down")),
          Cube([7, 7, -7], [1, 8, 14], "glass", hide=("north", "south", "up", "down")),
          Cube([-7, 15, -7], [14, 1, 14], "glass", hide=("north", "south", "east", "west"))]
    # what's on show
    c += [Cube([-6, 7, -4], [3, 1, 2], "gold", hide=("down",)), Cube([-5, 8, -4], [2, 1, 2], "gold", hide=("down",)),   # gold bars
          Cube([-1, 7, -5], [3, 2, 3], "velvet", hide=("down",)), Cube([0, 9, -4], [1, 1, 1], "gem", hide=("down",)),  # ring box
          Cube([3, 7, -3], [2, 2, 2], "gem", hide=("down",)), Cube([5, 7, 1], [1, 1, 1], "gem", hide=("down",)),       # gems
          Cube([-4, 7, 2], [4, 1, 2], "black", hide=("down",), decal={"up": lambda f: [f.px(1, 0, "#f2c94c"), f.px(2, 0, "#f2c94c"), f.px(1, 1, "#e9f6f8")]})]  # a watch
    return c


def card_reader(face):            # top of the card reader: a small screen and keys
    face.rect(0, 0, face.w - 1, 0, "#173e44")
    face.px(0, 0, "#5bb8ab")
    for y in range(2, face.h, 1):
        for x in range(0, face.w, 2):
            face.px(x, y, "#9fa4ab")


def register():
    """A slim, modern till: a low cash drawer, a thin touch screen on a small stand, and a card reader."""
    return [Cube([-5, 0, -3], [10, 2, 7], "black", decal={"north": drawer}, hide=("down",)),
            Cube([-2, 2, 1], [4, 1, 2], "steel"),                                 # stand foot
            Cube([-1, 3, 2], [2, 3, 1], "steel"),                                 # stand neck
            Cube([-4, 6, 1], [8, 5, 1], "black", decal={"north": register_screen}),
            Cube([3, 2, -2], [2, 1, 3], "black", decal={"up": card_reader})]


PRODUCTS = [  # (y, [(kind, width, height, colour, label colour)]): boxes, cans and bottles on each shelf
    (2, [("can", 2, 3, "#c4352f", "#f1ece5"), ("can", 2, 3, "#c4352f", "#f1ece5"), ("box", 3, 3, "#e8b04a", "#8a5a1e"),
         ("can", 2, 3, "#3e7fc4", "#e2e4e5"), ("can", 2, 3, "#3e7fc4", "#e2e4e5"), ("box", 2, 2, "#6aa84f", "#f1ece5")]),
    (6, [("box", 3, 4, "#e8d25a", "#c4352f"), ("box", 3, 4, "#e8d25a", "#c4352f"), ("bottle", 2, 4, "#9b59b6", "#f1ece5"),
         ("bottle", 2, 4, "#9b59b6", "#f1ece5"), ("box", 3, 3, "#f08a3c", "#2a2c30")]),
    (11, [("bottle", 2, 4, "#e2e4e5", "#3e7fc4"), ("bottle", 2, 4, "#e2e4e5", "#3e7fc4"), ("bottle", 2, 4, "#e2e4e5", "#3e7fc4"),
          ("box", 3, 3, "#c95f8b", "#f1ece5"), ("box", 3, 3, "#4bb3a8", "#f1ece5")]),
]


def product(kind, x, y, z, w, h, col, lab):
    """One product on a shelf, w wide, h tall and 4 deep, front facing north."""
    key = "p" + col
    if key not in MAT:
        MAT[key] = product_tile(col)
    if kind == "can":     # silver lid and rim
        return [Cube([x, y, z], [w, h, 4], key, decal={"north": lambda f: ([f.px(i, 0, "#d6dade") for i in range(f.w)], label(lab)(f)),
                                                       "up": lambda f: f.rect(0, 0, f.w - 1, f.h - 1, "#c9cdd3")}, hide=("down", "south"), bevel=False)]
    if kind == "bottle":  # body, then a neck with a cap
        return [Cube([x, y, z], [w, h - 1, 4], key, decal={"north": label(lab)}, hide=("down", "south"), bevel=False),
                Cube([x, y + h - 1, z + 1], [w, 1, 2], key, decal={f: cap(lab) for f in ("north", "east", "west")} | {"up": lambda f: f.rect(0, 0, f.w - 1, f.h - 1, lab)},
                     hide=("down", "south"), bevel=False)]
    return [Cube([x, y, z], [w, h, 4], key, decal={"north": label(lab)}, hide=("down", "south"))]


def shelf():
    c = [Cube([-7, 0, 7], [14, 16, 1], "white", decal={"north": pegboard}),
         Cube([-8, 0, -1], [1, 16, 9], "steel", hide=("down",)), Cube([7, 0, -1], [1, 16, 9], "steel", hide=("down",)),
         Cube([-7, 0, -1], [14, 2, 8], "steel", decal={"north": price_strip}, hide=("down",))]
    for y in (5, 10, 15):
        c.append(Cube([-7, y, -1], [14, 1, 8], "steel", decal={"north": price_strip}))
    for y, items in PRODUCTS:
        x = -6
        for kind, w, h, col, lab in items:
            c += product(kind, x, y, 0, w, h, col, lab)
            x += w
    return c


def fridge():
    c = [Cube([-8, 0, 7], [16, 16, 1], "frame", mats={"north": "inside"}),
         Cube([-8, 2, -7], [1, 12, 14], "frame", mats={"east": "inside"}),
         Cube([7, 2, -7], [1, 12, 14], "frame", mats={"west": "inside"}),
         Cube([-8, 14, -8], [16, 2, 15], "frame", decal={"north": fridge_header}, mats={"down": "inside"}),
         Cube([-8, 0, -8], [16, 2, 15], "frame", decal={"north": vents}, mats={"up": "inside"}, hide=("down",)),
         Cube([-8, 2, -8], [1, 12, 1], "frame"),
         Cube([6, 2, -8], [2, 12, 1], "frame", decal={"north": fridge_handle}),
         Cube([-7, 2, -8], [13, 12, 1], "glass", hide=("east", "west", "up", "down")),
         Cube([-7, 6, -6], [14, 1, 13], "chrome"), Cube([-7, 10, -6], [14, 1, 13], "chrome")]
    rows = [(2, [("#3c8d45", "#e2e4e5", "#f1ece5", 4), ("#3c8d45", "#e2e4e5", "#f1ece5", 4), ("#f08a3c", "#c4352f", "#f1ece5", 4),
                 ("#f08a3c", "#c4352f", "#f1ece5", 4), ("#9fd3ef", "#3e7fc4", "#3e7fc4", 4)]),
            (7, [("#c4352f", "#c9cdd3", "#f1ece5", 3), ("#c4352f", "#c9cdd3", "#f1ece5", 3), ("#e8d25a", "#c9cdd3", "#2a2c30", 3),
                 ("#3e7fc4", "#c9cdd3", "#e2e4e5", 3), ("#3e7fc4", "#c9cdd3", "#e2e4e5", 3)]),
            (11, [("#9b59b6", "#e2e4e5", "#f1ece5", 3), ("#6aa84f", "#e2e4e5", "#f1ece5", 3), ("#6aa84f", "#e2e4e5", "#f1ece5", 3),
                  ("#e8b04a", "#e2e4e5", "#2a2c30", 3), ("#c95f8b", "#e2e4e5", "#f1ece5", 3)])]
    for y, items in rows:
        for i, (body, cap_col, band, h) in enumerate(items):
            key = "p" + body
            if key not in MAT:
                MAT[key] = product_tile(body)
            c.append(Cube([-6 + i * 3 - (i > 3), y, -4], [2, h, 2], key,
                          decal={f: bottle(body, cap_col, band) for f in ("north", "east", "west")} | {"up": lambda f, cc=cap_col: f.rect(0, 0, f.w - 1, f.h - 1, cc)},
                          hide=("down", "south")))
    return c


def clothes_rack():
    c = [Cube([-7, 0, -3], [1, 1, 7], "chrome", hide=("down",)), Cube([6, 0, -3], [1, 1, 7], "chrome", hide=("down",)),
         Cube([-7, 1, 0], [1, 14, 1], "chrome"), Cube([6, 1, 0], [1, 14, 1], "chrome"),
         Cube([-7, 15, 0], [14, 1, 1], "chrome")]
    for i, col in enumerate(("#c4352f", "#3e7fc4", "#e8d25a", "#3c8d45", "#e2e4e5")):
        x = -5 + i * 2 + (i > 2)
        key = "p" + col
        if key not in MAT:
            MAT[key] = product_tile(col)
        c.append(Cube([x, 14, 0], [1, 1, 1], "chrome", hide=("down",)))
        c.append(Cube([x, 6, -4], [1, 8, 8], key, decal={"east": shirt(col), "west": shirt(col)},
                      hide=("north", "south", "up", "down")))
    return c


def open_sign():
    return [Cube([-8, 3, 7], [16, 10, 1], "sign", decal={"north": neon_open, "south": rim("#26282c")})]


def brass_band(face):
    for x in range(face.w):
        face.px(x, face.h - 1, "#d4a62c" if x % 3 else "#f2c94c")


def pendant():
    return [Cube([-2, 15, -2], [4, 1, 4], "black"),
            Cube([-0.5, 8, -0.5], [1, 7, 1], "black", hide=("up", "down")),
            Cube([-2, 7, -2], [4, 1, 4], "black", hide=("down",)),
            Cube([-4, 6, -4], [8, 1, 8], "black", hide=("down",)),
            Cube([-5, 4, -5], [10, 2, 10], "black", decal={"down": shade_bottom, "north": brass_band, "south": brass_band,
                                                           "east": brass_band, "west": brass_band}),
            Cube([-1, 3, -1], [2, 1, 2], "bulb")]


def basket():
    wall = {"north": mesh, "south": mesh}
    side = {"east": mesh, "west": mesh}
    return [Cube([-5, 0, -4], [10, 1, 8], "red"),
            Cube([-5, 1, -4], [10, 5, 1], "red", decal=dict(wall)), Cube([-5, 1, 3], [10, 5, 1], "red", decal=dict(wall)),
            Cube([-5, 1, -3], [1, 5, 6], "red", decal=dict(side)), Cube([4, 1, -3], [1, 5, 6], "red", decal=dict(side)),
            Cube([-4, 6, 0], [1, 3, 1], "black", hide=("down",)), Cube([3, 6, 0], [1, 3, 1], "black", hide=("down",)),
            Cube([-4, 9, 0], [8, 1, 1], "black"),
            Cube([-3, 1, -2], [4, 2, 3], "bread", hide=("down",)),
            Cube([2, 1, -2], [2, 2, 2], "apple", hide=("down",), decal={"up": lambda f: f.px(0, 0, "#4f8a2f")})]


def alarm_front(face):            # speaker grille on the left, the red status light on the right
    for x in range(2, 7, 2):
        face.px(x, 1, "#5a5e64")
    face.px(face.w - 3, 1, "#e0362c")


def alarm_bottom(face):           # the sensor window underneath
    face.rect(4, 1, face.w - 5, 1, "#2a2c30")


def alarm():
    return [Cube([-6, 0, 5], [12, 3, 3], "white", decal={"north": alarm_front, "down": alarm_bottom})]


# key: (display name, model parts {part: cubes}, collision box per part {part: (origin, size) or None}, extra components, recipe, sound)
BLOCKS = {
    "glass_door": dict(name="Glass Door", parts=door_parts(),
                       light=0, sound="glass", hardness=1.5, map="#9ac7d0",
                       recipe=(["IG", "IG", "IG"], {"I": "minecraft:iron_ingot", "G": "minecraft:glass"}, 2)),
    "checkout_counter": dict(name="Checkout Counter", parts={"": counter()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="wood",
                             hardness=1.5, map="#c9a774",
                             recipe=(["QQQ", "P P", "PPP"], {"Q": "minecraft:quartz_slab", "P": "minecraft:birch_planks"}, 1)),
    "display_case": dict(name="Display Case", parts={"": display_case()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="glass",
                         hardness=1.0, map="#e2e4e5",
                         recipe=(["GGG", "GDG", "QQQ"], {"G": "minecraft:glass_pane", "D": "minecraft:gold_nugget", "Q": "minecraft:quartz_slab"}, 1)),
    "cash_register": dict(name="Cash Register", parts={"": register()}, box=([-5, 0, -3], [10, 11, 7]), light=3, sound="metal",
                          hardness=1.0, map="#2a2c30",
                          recipe=(["BBB", "IRI", "III"], {"B": "minecraft:stone_button", "I": "minecraft:iron_ingot", "R": "minecraft:redstone"}, 1)),
    "store_shelf": dict(name="Store Shelf", parts={"": shelf()}, box=([-8, 0, -1], [16, 16, 9]), light=0, sound="metal", hardness=1.5,
                        map="#9fa4ab", recipe=(["I I", "SSS", "I I"], {"I": "minecraft:iron_ingot", "S": "minecraft:birch_slab"}, 1)),
    "drinks_fridge": dict(name="Drinks Fridge", parts={"": fridge()}, box=([-8, 0, -8], [16, 16, 16]), light=7, sound="metal",
                          hardness=2.0, map="#3e4349",
                          recipe=(["III", "GBG", "IRI"], {"I": "minecraft:iron_ingot", "G": "minecraft:glass", "B": "minecraft:glass_bottle",
                                                          "R": "minecraft:redstone"}, 1)),
    "clothes_rack": dict(name="Clothes Rack", parts={"": clothes_rack()}, box=([-7, 0, -4], [14, 16, 8]), light=0, sound="metal",
                         hardness=1.0, map="#c9cdd3",
                         recipe=(["III", "WWW", "I I"], {"I": "minecraft:iron_ingot", "W": "minecraft:white_wool"}, 1)),
    "open_sign": dict(name="Open Sign", parts={"": open_sign()}, box=None, select=([-8, 3, 7], [16, 10, 1]), light=10, sound="glass",
                      hardness=0.5, map="#ff5148",
                      recipe=(["GGG", "DLD"], {"G": "minecraft:glass_pane", "D": "minecraft:red_dye", "L": "minecraft:glowstone_dust"}, 1)),
    "pendant_light": dict(name="Pendant Light", parts={"": pendant()}, box=([-5, 3, -5], [10, 13, 10]), light=15, sound="metal",
                          hardness=0.5, map="#2a2c30",
                          recipe=([" N ", "NLN"], {"N": "minecraft:iron_nugget", "L": "minecraft:glowstone"}, 1)),
    "shopping_basket": dict(name="Shopping Basket", parts={"": basket()}, box=([-5, 0, -4], [10, 6, 8]), light=0, sound="wood",
                            hardness=0.5, map="#c4352f",
                            recipe=(["N N", "NDN"], {"N": "minecraft:iron_nugget", "D": "minecraft:red_dye"}, 1)),
    "anti_theft_alarm": dict(name="Anti-Theft Alarm", parts={"": alarm()}, box=None, select=([-6, 0, 5], [12, 3, 3]), light=0, sound="metal",
                             hardness=0.5, map="#e2e4e5",
                             recipe=(["III", "RNR"], {"I": "minecraft:iron_ingot", "R": "minecraft:redstone", "N": "minecraft:noteblock"}, 1)),
}
DOOR_BOX = {(False, False): ([-8, 0, -8], [16, 16, 3]), (True, False): ([-8, 0, -8], [3, 16, 16]),   # (open, hinge on the right)
            (False, True): ([-8, 0, -8], [16, 16, 3]), (True, True): ([5, 0, -8], [3, 16, 16])}


# ---------------------------------------------------------------- atlas packing and geometry
def build(key, spec):
    """Paints every visible face of every part into one atlas.  Returns (atlas image, {part: geometry json})."""
    faces = []  # (part, cube index, face, Face)
    for part, cubes in spec["parts"].items():
        for i, c in enumerate(cubes):
            for fn in FACES:
                if fn in c.hide:
                    continue
                faces.append((part, i, fn, paint_face(c, fn)))
    # shelf packing, tallest first
    for W in (32, 64, 128, 256):
        order = sorted(range(len(faces)), key=lambda k: (-faces[k][3].h, -faces[k][3].w))
        x = y = row_h = 0
        spots, ok = {}, True
        for k in order:
            f = faces[k][3]
            if x + f.w > W:
                x, y, row_h = 0, y + row_h, 0
            if f.w > W:
                ok = False
                break
            spots[k] = (x, y)
            x += f.w
            row_h = max(row_h, f.h)
        H = y + row_h
        if ok and H <= W:
            break
    H = 1 << (max(H, 1) - 1).bit_length()
    H = max(H, 16)
    img = Image.new("RGBA", (W, H), CLEAR)
    for k, (part, i, fn, f) in enumerate(faces):
        sx, sy = spots[k]
        for yy in range(f.h):
            for xx in range(f.w):
                img.putpixel((sx + xx, sy + yy), f.p[yy][xx])
    geos = {}
    for part, cubes in spec["parts"].items():
        jc = []
        for i, c in enumerate(cubes):
            uv = {}
            for k, (pp, ii, fn, f) in enumerate(faces):
                if pp == part and ii == i:
                    uv[fn] = {"uv": list(spots[k]), "uv_size": [f.w, f.h]}
            jc.append({"origin": c.o, "size": c.s, "uv": uv})
        ident = f"geometry.galaxysmp_{key}" + (f"_{part}" if part else "")
        geos[part] = {"format_version": "1.12.0", "minecraft:geometry": [{
            "description": {"identifier": ident, "texture_width": W, "texture_height": H,
                            "visible_bounds_width": 2, "visible_bounds_height": 2, "visible_bounds_offset": [0, 0.5, 0]},
            "bones": [{"name": "root", "pivot": [0, 0, 0], "cubes": jc}]}]}
    return img, geos


def faces_for_preview(spec, part, img, geo):
    """(cube, face, pixels) of one model, read back from the atlas, for the preview."""
    out = []
    for c, jc in zip(spec["parts"][part], geo["minecraft:geometry"][0]["bones"][0]["cubes"]):
        for fn, uv in jc["uv"].items():
            (u, v), (w, h) = uv["uv"], uv["uv_size"]
            out.append((c, fn, [[img.getpixel((u + x, v + y)) for x in range(w)] for y in range(h)]))
    return out


# ---------------------------------------------------------------- behaviour pack files
DIRS = [("north", 0), ("west", 90), ("south", 180), ("east", -90)]


def box_comp(box):
    o, s = box
    return {"origin": o, "size": s}


def block_json(key, spec):
    ident = f"galaxysmp:{key}_block" if key == "glass_door" else f"galaxysmp:{key}"
    comps = {
        "minecraft:geometry": f"geometry.galaxysmp_{key}" + ("_lower" if key == "glass_door" else ""),
        "minecraft:material_instances": {"*": {"texture": f"galaxysmp_{key}", "render_method": "alpha_test"}},
        "minecraft:destructible_by_mining": {"seconds_to_destroy": spec["hardness"]},
        "minecraft:destructible_by_explosion": {"explosion_resistance": 6},
        "minecraft:light_dampening": 0,
        "minecraft:map_color": spec["map"],
    }
    if spec["light"]:
        comps["minecraft:light_emission"] = spec["light"]
    if key == "glass_door":
        comps["minecraft:collision_box"] = box_comp(DOOR_BOX[(False, False)])
        comps["minecraft:selection_box"] = box_comp(DOOR_BOX[(False, False)])
        comps["minecraft:loot"] = "loot_tables/blocks/glass_door.json"
        comps["minecraft:display_name"] = "Glass Door"
    else:
        if spec["box"] is None:
            comps["minecraft:collision_box"] = False
            comps["minecraft:selection_box"] = box_comp(spec["select"])
        else:
            comps["minecraft:collision_box"] = box_comp(spec["box"])
            comps["minecraft:selection_box"] = box_comp(spec["box"])
        comps["minecraft:display_name"] = spec["name"]
    desc = {"identifier": ident, "menu_category": {"category": "none" if key == "glass_door" else "construction"},
            "traits": {"minecraft:placement_direction": {"enabled_states": ["minecraft:cardinal_direction"], "y_rotation_offset": 180}}}
    perms = []
    if key == "glass_door":
        desc["states"] = {"galaxysmp:upper": [False, True], "galaxysmp:open": [False, True], "galaxysmp:hinge_right": [False, True]}
        for d, rot in DIRS:
            for upper in (False, True):
                for open_ in (False, True):
                    for right in (False, True):
                        part = ("upper" if upper else "lower") + ("_open" if open_ else "") + ("_r" if right else "")
                        perms.append({"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}' && "
                                                   f"q.block_state('galaxysmp:upper') == {str(upper).lower()} && "
                                                   f"q.block_state('galaxysmp:open') == {str(open_).lower()} && "
                                                   f"q.block_state('galaxysmp:hinge_right') == {str(right).lower()}",
                                      "components": {"minecraft:transformation": {"rotation": [0, rot, 0]},
                                                     "minecraft:geometry": f"geometry.galaxysmp_glass_door_{part}",
                                                     "minecraft:material_instances": {"*": {"texture": "galaxysmp_glass_door", "render_method": "alpha_test"}},
                                                     "minecraft:collision_box": box_comp(DOOR_BOX[(open_, right)]),
                                                     "minecraft:selection_box": box_comp(DOOR_BOX[(open_, right)])}})
    else:
        for d, rot in DIRS:
            perms.append({"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}'",
                          "components": {"minecraft:transformation": {"rotation": [0, rot, 0]}}})
    return {"format_version": "1.21.40", "minecraft:block": {"description": desc, "components": comps, "permutations": perms}}


def recipe_json(key, spec):
    pattern, keys, count = spec["recipe"]
    return {"format_version": "1.20.10", "minecraft:recipe_shaped": {
        "description": {"identifier": f"galaxysmp:{key}"}, "tags": ["crafting_table"], "pattern": pattern,
        "key": {k: {"item": v} for k, v in keys.items()}, "unlock": {"context": "AlwaysUnlocked"},
        "result": {"item": f"galaxysmp:{key}", "count": count}}}


DOOR_ITEM = {"format_version": "1.21.40", "minecraft:item": {
    "description": {"identifier": "galaxysmp:glass_door", "menu_category": {"category": "construction"}},
    "components": {"minecraft:icon": {"textures": {"default": "galaxysmp_glass_door"}},
                   "minecraft:display_name": {"value": "Glass Door"},
                   "minecraft:max_stack_size": 64,
                   "minecraft:block_placer": {"block": "galaxysmp:glass_door_block"}}}}
DOOR_LOOT = {"pools": [{"rolls": 1, "entries": [{"type": "item", "name": "galaxysmp:glass_door", "weight": 1}]}]}


def door_icon():
    """The inventory icon, drawn like vanilla door items: the whole two-block door in 16 x 16, a slim light frame,
    clear glass with a streak, and the pull handle."""
    im = Image.new("RGBA", (16, 16), CLEAR)
    F, Fd, G, Gh, C = hx("#bec3ca"), hx("#9da2a9"), hx("#cfe8ee"), hx("#f2fafc"), hx("#8f949b")
    for y in range(16):
        im.putpixel((4, y), F); im.putpixel((11, y), Fd)
    for x in range(4, 12):
        im.putpixel((x, 0), F)
    for y in range(1, 16):
        for x in range(5, 11):
            im.putpixel((x, y), G)
    for k in range(3):
        im.putpixel((8 - k, 3 + k), Gh)
    im.putpixel((7, 10), Gh); im.putpixel((6, 11), Gh)
    for y in range(6, 11):
        im.putpixel((9, y), C)
    return im


# ---------------------------------------------------------------- preview (isometric, for checking by eye)
def preview(models, path, scale=14):
    import math
    cell = int(16 * scale * 1.9)
    cols = 5
    rows = (len(models) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell, rows * (cell + 30)), (198, 214, 226, 255))
    d = ImageDraw.Draw(sheet)
    # camera in front (-z), to the left (-x) and above: sees the north, west and up faces
    def norm(v):
        l = math.sqrt(sum(a * a for a in v))
        return [a / l for a in v]
    def cross(a, b):
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    fwd = norm([0.55, -0.6, 0.85])                 # from the camera into the scene
    right = norm(cross(fwd, [0, 1, 0]))
    upv = cross(right, fwd)
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))
    def proj(p):
        return dot(p, right), -dot(p, upv), dot(p, fwd)
    light = {"up": 1.0, "north": 0.86, "south": 0.86, "west": 0.72, "east": 0.72, "down": 0.55}
    for n, (title, faces) in enumerate(models):
        sc = scale * (0.62 if "Door" in title else 1)
        ox, oy = (n % cols) * cell + cell // 2, (n // cols) * (cell + 30) + int(cell * (0.78 if "Door" in title else 0.62))
        polys = []
        for c, fn, pix in faces:
            org, ua, va, w, h = face_frame(c, fn)
            for v in range(len(pix)):
                for u in range(len(pix[0])):
                    col = pix[v][u]
                    if col[3] < 128:
                        continue
                    pts = []
                    for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [org[i] + ua[i] * (u + du) + va[i] * (v + dv) for i in range(3)]
                        pts.append(proj(p))
                    normal = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (1, 0, 0), "west": (-1, 0, 0), "up": (0, 1, 0), "down": (0, -1, 0)}[fn]
                    if dot(normal, fwd) > 0:   # facing away from the camera: back faces are not drawn (single-sided, like the game)
                        continue
                    depth = sum(p[2] for p in pts) / 4
                    polys.append((depth, [(ox + p[0] * sc, oy + p[1] * sc) for p in pts], shade(col, light[fn])))
        for depth, pts, col in sorted(polys, key=lambda t: -t[0]):
            d.polygon(pts, fill=col[:3])
        d.text((ox - len(title) * 3, (n // cols) * (cell + 30) + cell + 6), title, fill=(20, 24, 32))
    sheet.save(path)


def scene(built, path, scale=11):
    """A little shop made of the new blocks (for showing the set), same camera as the preview."""
    import math
    def moved(faces, dx, dy, dz):
        return [(Cube([c.o[0] + dx * 16, c.o[1] + dy * 16, c.o[2] + dz * 16], c.s, c.mat), fn, pix) for c, fn, pix in faces]
    def part(key, name, dx, dy, dz):
        spec, img, geos = built[key]
        return moved(faces_for_preview(spec, name, img, geos[name]), dx, dy, dz)
    floor = Cube([-8, -1, -8], [16 * 7, 1, 16 * 5], "quartz")
    wall = Cube([-8, 0, 16 * 4 - 8], [16 * 7, 16 * 3, 1], "white")
    side = Cube([16 * 7 - 9, 0, -8], [1, 16 * 3, 16 * 4], "white")
    items = []
    for c in (floor, wall, side):
        for fn in FACES:
            items.append((c, fn, paint_face(c, fn).p))
    layout = [("store_shelf", "", 0, 0, 3), ("store_shelf", "", 1, 0, 3), ("shopping_basket", "", 2, 0, 3), ("open_sign", "", 2, 1, 3),
              ("drinks_fridge", "", 3, 0, 3), ("drinks_fridge", "", 4, 0, 3), ("clothes_rack", "", 5, 0, 3),
              ("checkout_counter", "", 1, 0, 1), ("checkout_counter", "", 2, 0, 1), ("cash_register", "", 2, 1, 1),
              ("display_case", "", 4, 0, 1), ("shopping_basket", "", 0, 0, 0),
              ("glass_door", "lower", 5, 0, 0), ("glass_door", "upper", 5, 1, 0),
              ("glass_door", "lower_r", 6, 0, 0), ("glass_door", "upper_r", 6, 1, 0)]
    for key, name, dx, dy, dz in layout:
        items += part(key, name, dx, dy, dz)
    def norm(v):
        l = math.sqrt(sum(a * a for a in v))
        return [a / l for a in v]
    def cross(a, b):
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    fwd = norm([0.45, -0.55, 0.9]); right = norm(cross(fwd, [0, 1, 0])); upv = cross(right, fwd)
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))
    light = {"up": 1.0, "north": 0.86, "south": 0.86, "west": 0.72, "east": 0.72, "down": 0.55}
    normals = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (1, 0, 0), "west": (-1, 0, 0), "up": (0, 1, 0), "down": (0, -1, 0)}
    polys = []
    for c, fn, pix in items:
        if dot(normals[fn], fwd) > 0:
            continue
        org, ua, va, w, h = face_frame(c, fn)
        for v in range(len(pix)):
            for u in range(len(pix[0])):
                col = pix[v][u]
                if col[3] < 128:
                    continue
                pts = [[org[i] + ua[i] * (u + du) + va[i] * (v + dv) for i in range(3)] for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1))]
                polys.append((sum(dot(q, fwd) for q in pts) / 4, [(dot(q, right) * scale, -dot(q, upv) * scale) for q in pts], shade(col, light[fn])[:3]))
    xs = [x for _, pts, _ in polys for x, _ in pts]; ys = [y for _, pts, _ in polys for _, y in pts]
    W, H = int(max(xs) - min(xs)) + 40, int(max(ys) - min(ys)) + 40
    im = Image.new("RGB", (W, H), (198, 214, 226)); d = ImageDraw.Draw(im)
    x0, y0 = min(xs) - 20, min(ys) - 20
    for _, pts, col in sorted(polys, key=lambda t: -t[0]):
        d.polygon([(x - x0, y - y0) for x, y in pts], fill=col)
    im.save(path)


# ---------------------------------------------------------------- main
def merge_json(path, key, entries):
    data = json.load(open(path))
    target = data[key] if key else data
    target.update(entries)
    with open(path, "w") as f:
        json.dump(data, f, indent=2 if path.endswith("blocks.json") or path.endswith("terrain_texture.json") else 1)
        f.write("\n") if path.endswith("terrain_texture.json") else None


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    terrain, blocks_rp, lang_lines, shown, built = {}, {}, [], [], {}
    for key, spec in BLOCKS.items():
        img, geos = build(key, spec)
        built[key] = (spec, img, geos)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        for part, geo in geos.items():
            name = f"galaxysmp_{key}" + (f"_{part}" if part else "")
            with open(os.path.join(RP, "models", "blocks", name + ".geo.json"), "w") as f:
                json.dump(geo, f, indent=1)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        ident = f"galaxysmp:{key}_block" if key == "glass_door" else f"galaxysmp:{key}"
        blocks_rp[ident] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.{ident}.name={spec['name']}")
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(block_json(key, spec), f, indent=2)
        with open(os.path.join(BP, "recipes", f"{key}.json"), "w") as f:
            json.dump(recipe_json(key, spec), f, indent=2)
        if key == "glass_door":
            def pair(open_):
                out = []
                for part, dx, dy in (("lower", -8, 0), ("upper", -8, 16), ("lower_r", 8, 0), ("upper_r", 8, 16)):
                    name = part.replace("_r", "_open_r") if open_ and part.endswith("_r") else (part + "_open" if open_ else part)
                    out += [(Cube([c.o[0] + dx, c.o[1] + dy, c.o[2]], c.s, c.mat), fn, pix)
                            for c, fn, pix in faces_for_preview(spec, name, img, geos[name])]
                return out
            shown.append(("Glass Doors, side by side", pair(False)))
            shown.append(("Glass Doors, open", pair(True)))
        else:
            shown.append((spec["name"], faces_for_preview(spec, "", img, geos[""])))
    # the door's item, icon and loot
    os.makedirs(os.path.join(BP, "loot_tables", "blocks"), exist_ok=True)
    with open(os.path.join(BP, "items", "glass_door.json"), "w") as f:
        json.dump(DOOR_ITEM, f, indent=2)
    with open(os.path.join(BP, "loot_tables", "blocks", "glass_door.json"), "w") as f:
        json.dump(DOOR_LOOT, f, indent=2)
    door_icon().save(os.path.join(RP, "textures", "items", "galaxysmp_glass_door.png"))
    merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data",
               {"galaxysmp_glass_door": {"textures": "textures/items/galaxysmp_glass_door"}})
    merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines + ["item.galaxysmp:glass_door.name="])]
    lang += lang_lines + ["item.galaxysmp:glass_door.name=Glass Door"]
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        preview(shown, prev_path)
    if "--scene" in sys.argv:
        scene(built, sys.argv[sys.argv.index("--scene") + 1])
    print("wrote", len(BLOCKS), "blocks")


if __name__ == "__main__":
    main()
