"""Tiny pixel-art helpers shared by the GalaxySMP art scripts (draw_pets.py, draw_pet_items.py, draw_computer.py, draw_desktop.py, draw_laptop.py; see blockart.py for the screens).

Nothing here touches the game: it only paints PNGs and writes Bedrock geometry JSON.

  Canvas   one texture.  It remembers which pixels are taken, so two parts can never paint over each other by accident.
  Region   a rectangle of a Canvas (one face of a cube).  Coordinates are relative to the rectangle and clipped to it.
  box()    the six faces of a box-UV cube (the layout every Minecraft mob texture uses).
  Cubes    cube_box() / cube_faces() build the matching geometry JSON, so texture and model can never disagree.

Colours are (r, g, b) or (r, g, b, a) tuples; hx("#55eeff") makes one.
"""
import json
import os
import random

from PIL import Image

# ---------------------------------------------------------------- colours
CYAN, BLUE, INDIGO, VIOLET, PINK = "#55eeff", "#3daaf4", "#3b6bff", "#9a6bff", "#ff7ad9"   # GalaxySMP brand
STAR, GOLD = "#f4f7ff", "#ffd36b"


def hx(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in range(0, len(s), 2)) + ((255,) if len(s) == 6 else ())


def rgb(c):
    return hx(c)[:3] if isinstance(c, str) else tuple(c[:3])


def mix(a, b, t):
    """Blend colour a toward colour b by t (0..1); the result is opaque."""
    a, b = rgb(a), rgb(b)
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3)) + (255,)


def ramp(base, n=4):
    """[highlight, base, shade, deep] of one material.  Light goes warm-white at the top left, shadows slide to violet-navy."""
    base = rgb(base)
    hi = mix(mix(base, (255, 246, 232), 0.38), (150, 235, 255), 0.10)
    sh = mix(base, (70, 50, 150), 0.30)
    deep = mix(base, (22, 20, 70), 0.58)
    return [hi, mix(base, base, 0), sh, deep][:n]


# ---------------------------------------------------------------- canvas and regions
class Region:
    def __init__(self, canvas, x, y, w, h, name=""):
        self.c, self.x, self.y, self.w, self.h, self.name = canvas, x, y, w, h, name

    # --- single pixels
    def px(self, x, y, col):
        if isinstance(col, str):
            col = hx(col)
        if 0 <= x < self.w and 0 <= y < self.h and col is not None:
            self.c.im.putpixel((self.x + x, self.y + y), tuple(col) if len(col) == 4 else tuple(col) + (255,))

    def get(self, x, y):
        return self.c.im.getpixel((self.x + min(max(x, 0), self.w - 1), self.y + min(max(y, 0), self.h - 1)))

    def tint(self, x, y, col, a):
        """Blend a colour over what is already there (blush, glow)."""
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px(x, y, mix(self.get(x, y), col, a))

    # --- shapes (coordinates inclusive)
    def rect(self, x0, y0, x1, y1, col):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px(x, y, col)

    def fill(self, col):
        self.rect(0, 0, self.w - 1, self.h - 1, col)

    def hline(self, y, x0, x1, col):
        self.rect(x0, y, x1, y, col)

    def vline(self, x, y0, y1, col):
        self.rect(x, y0, x, y1, col)

    def grad(self, top, bottom, vertical=True):
        n = (self.h if vertical else self.w) - 1 or 1
        for i in range(n + 1):
            c = mix(top, bottom, i / n)
            if vertical:
                self.hline(i, 0, self.w - 1, c)
            else:
                self.vline(i, 0, self.h - 1, c)

    def sprite(self, x0, y0, rows, pal):
        """Paint ASCII art: each character is looked up in pal ('.' and unknown characters are left alone)."""
        for dy, row in enumerate(rows):
            for dx, ch in enumerate(row):
                if ch in pal and pal[ch] is not None:
                    self.px(x0 + dx, y0 + dy, pal[ch])

    def speckle(self, col, n, seed, only_over=None):
        """n scattered pixels of col (fur / dough texture); only_over limits it to pixels of one colour."""
        r = random.Random(seed)
        for _ in range(n):
            x, y = r.randrange(self.w), r.randrange(self.h)
            if only_over is None or tuple(self.get(x, y))[:3] == tuple(rgb(only_over)):
                self.px(x, y, col)

    def copy_from(self, other, flip=False, dx=0, dy=0):
        """Copy another region's pixels into this one (cropping to the smaller size)."""
        for y in range(min(self.h, other.h)):
            for x in range(min(self.w, other.w)):
                sx = other.w - 1 - x if flip else x
                self.px(x + dx, y + dy, other.get(sx, y))

    def lit(self, r, top=True, left=False, bottom=True, right=False):
        """Fill with a 4-tone ramp r=[hi, base, shade, deep]: a light rim on top/left, a dark rim on bottom/right."""
        self.fill(r[1])
        if top and self.h > 2:
            self.hline(0, 0, self.w - 1, r[0])
        if bottom and self.h > 2:
            self.hline(self.h - 1, 0, self.w - 1, r[2])
        if left and self.w > 2:
            self.vline(0, 1 if top else 0, self.h - 1, r[0])
        if right and self.w > 2:
            self.vline(self.w - 1, 0, self.h - (2 if bottom else 1), r[2])

    def uv(self):
        return {"uv": [self.x, self.y], "uv_size": [self.w, self.h]}


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        self.taken = [[None] * w for _ in range(h)]

    def region(self, x, y, w, h, name="", share=False):
        assert x >= 0 and y >= 0 and x + w <= self.w and y + h <= self.h, f"{name}: ({x},{y},{w},{h}) leaves the {self.w}x{self.h} texture"
        if not share:
            for yy in range(y, y + h):
                for xx in range(x, x + w):
                    assert self.taken[yy][xx] is None, f"{name}: pixel ({xx},{yy}) is already used by {self.taken[yy][xx]}"
                    self.taken[yy][xx] = name or "?"
        return Region(self, x, y, w, h, name)

    def free_spot(self, w, h):
        """First free w x h rectangle, scanning left to right, top to bottom."""
        for y in range(self.h - h + 1):
            for x in range(self.w - w + 1):
                if all(self.taken[yy][xx] is None for yy in range(y, y + h) for xx in range(x, x + w)):
                    return x, y
        raise ValueError(f"no room for {w}x{h}")

    def alloc(self, w, h, name=""):
        return self.region(*self.free_spot(w, h), w, h, name)

    def box(self, u, v, w, h, d, name="", at=None):
        """The six faces of a box-UV cube.  at=None puts it at the first free spot (u, v are then ignored)."""
        if at is None and u is None:
            u, v = self.free_spot_box(w, h, d)
        return {"up": self.region(u + d, v, w, d, name + ".up"), "down": self.region(u + d + w, v, w, d, name + ".down"),
                "east": self.region(u, v + d, d, h, name + ".east"), "north": self.region(u + d, v + d, w, h, name + ".north"),
                "west": self.region(u + d + w, v + d, d, h, name + ".west"), "south": self.region(u + 2 * d + w, v + d, w, h, name + ".south"),
                "_uv": [u, v]}

    def free_spot_box(self, w, h, d):
        W, H = 2 * d + 2 * w, d + h
        for y in range(self.h - H + 1):
            for x in range(self.w - W + 1):
                ok = all(self.taken[yy][xx] is None for yy in range(y + d, y + H) for xx in range(x, x + W)) and \
                    all(self.taken[yy][xx] is None for yy in range(y, y + d) for xx in range(x + d, x + d + 2 * w))
                if ok:
                    return x, y
        raise ValueError(f"no room for box {w}x{h}x{d}")

    def save(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.im.save(path)


# ---------------------------------------------------------------- shading helpers
def lit_box(faces, r, dark_sides=True):
    """Light every face of a box() with ramp r: top brightest, front base, left side base, right side/back shaded, bottom deepest."""
    faces["up"].fill(r[0])
    faces["north"].lit(r, top=True, left=True)
    faces["east"].lit(r, top=True, left=False)
    faces["west"].lit([r[0], r[2], r[3], r[3]], top=False)
    faces["south"].lit([r[1], r[2], r[3], r[3]], top=False)
    faces["down"].fill(r[3])


# ---------------------------------------------------------------- geometry JSON
def cube_box(origin, size, faces, inflate=0):
    """A box-UV cube (sizes must be whole numbers, inflate may be fractional)."""
    assert all(float(s).is_integer() for s in size), f"box-UV cube sizes must be whole numbers: {size}"
    c = {"origin": list(origin), "size": list(size), "uv": faces["_uv"]}
    if inflate:
        c["inflate"] = inflate
    return c


def cube_faces(origin, size, regions, inflate=0):
    """A cube with per-face UV.  regions: face name -> Region (all six faces must be given; reuse one Region for hidden faces)."""
    c = {"origin": list(origin), "size": list(size), "uv": {f: regions[f].uv() for f in ("north", "south", "east", "west", "up", "down")}}
    if inflate:
        c["inflate"] = inflate
    return c


def bone(name, parent=None, pivot=(0, 0, 0), cubes=None):
    b = {"name": name, "pivot": list(pivot)}
    if parent:
        b["parent"] = parent
    if cubes:
        b["cubes"] = cubes
    return b


def write_geo(path, ident, tw, th, bones, bounds, offset):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump({"format_version": "1.12.0", "minecraft:geometry": [{"description": {
            "identifier": ident, "texture_width": tw, "texture_height": th, "visible_bounds_width": bounds[0],
            "visible_bounds_height": bounds[1], "visible_bounds_offset": list(offset)}, "bones": bones}]}, f, indent=1)


def check_bones(bones, keep):
    """The animations and the client entity refer to bones by name: every original bone must still exist with the same parent and pivot.
    keep: {name: (parent or None, (px, py, pz))}"""
    have = {b["name"]: b for b in bones}
    for name, (parent, pivot) in keep.items():
        assert name in have, f"bone {name} is missing"
        assert have[name].get("parent") == parent, f"bone {name} changed parent"
        assert list(have[name]["pivot"]) == list(pivot), f"bone {name} changed pivot {have[name]['pivot']} != {pivot}"
