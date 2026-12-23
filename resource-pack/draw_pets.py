"""Draws the GalaxySMP Dumplings (8 colours) - textures AND models, from one place.

    python3 draw_pets.py            (run from resource-pack/; writes src/textures/entity/*.png and src/models/entity/*.geo.json)

What it does NOT touch: animations, client entity files, render controllers and the behavior-pack entities.
Those refer to the geometry names, the bone names (and their pivots) and the texture names, so this script keeps all of them
(check_bones() stops the script if a bone name, parent or pivot would change).  Every texture keeps its 64x32 size.

Look (the owner's wish): like the viral dumpling squishies, and simple.  A round, plump bun in one soft pastel colour, pleats gathered into
a twist on top, small dark eyes, a smile, rosy cheeks and one glossy highlight.  No stars, patterns or extra details.
"""
import os

from pixelkit import Canvas, bone, check_bones, cube_box, cube_faces, hx, mix, write_geo

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "src", "textures", "entity")
GEO = os.path.join(HERE, "src", "models", "entity")

WHITE = hx("#ffffff")


# ======================================================================================================== PENGUIN
# The penguin is the ORIGINAL art (the owner prefers it): src/textures/entity/galaxysmp_penguin.png and src/models/entity/penguin.geo.json
# are not drawn by any script any more. Do not redraw them.
def penguin():
    print("penguin: original art kept, nothing drawn")


# ======================================================================================================== DUMPLING
# the 8 colours (file names must stay: the render controller picks one by variant)
COLORS = [("red", (232, 92, 92)), ("blue", (96, 150, 235)), ("green", (110, 200, 110)), ("yellow", (245, 214, 92)),
          ("purple", (170, 120, 225)), ("pink", (245, 150, 190)), ("white", (240, 236, 228)), ("orange", (245, 160, 80))]
DUMPLING_BONES = {"root": (None, (0, 0, 0)), "body": ("root", (0, 0, 0)), "top": ("body", (0, 5, 0)), "pleats": ("top", (0, 7, 0))}


def dough_ramp(col):
    base = mix(col, WHITE, 0.34)                     # soft pastel dough
    return [mix(base, WHITE, 0.45), base, mix(base, mix(col, (90, 50, 90), 0.35), 0.38), mix(base, mix(col, (90, 50, 90), 0.45), 0.62)]


def dumpling(name, col):
    """A round steamed bun like the dumpling squishies: plain dough, folds twisted together on top, small eyes, a smile and rosy cheeks."""
    cv = Canvas(64, 32)
    r = dough_ramp(col)

    def layer(nm, w, h, d, y, tones, pleats=False):
        """One slab, centred.  tones: the colour of each row of its sides, top to bottom.  pleats: gathered folds around it."""
        x0, z0 = -w / 2, -d / 2
        reg = {"north": cv.alloc(w, h, nm + ".n"), "south": cv.alloc(w, h, nm + ".s"), "east": cv.alloc(d, h, nm + ".e"),
               "west": cv.alloc(d, h, nm + ".w"), "up": plain}
        for f in ("north", "south", "east", "west"):
            for row, tone in enumerate(tones):
                reg[f].hline(row, 0, reg[f].w - 1, tone)
            if pleats:
                n = reg[f].w
                for x in range(n):                   # every third pixel is a crease, the same from both ends
                    if min(x, n - 1 - x) % 3 == 1:
                        reg[f].vline(x, 0, h - 1, crease)
        reg["up"].fill(r[0])
        reg["down"] = bottom
        return reg, cube_faces([x0, y, z0], [w, h, d], reg)

    crease = mix(r[1], r[2], 0.8)
    bottom, plain = cv.alloc(1, 1, "bottom"), cv.alloc(1, 1, "plain")
    bottom.fill(r[3])
    side = [mix(r[1], r[0], 0.55), r[1], r[1], r[1], mix(r[1], r[2], 0.55)]
    # --- the body: three overlapping slabs make the round outline; a narrower slab tucks it in underneath
    _, c_wide = layer("wide", 12, 5, 8, 1, side)
    _, c_mid = layer("mid", 11, 5, 10, 1, side)
    deep, c_deep = layer("deep", 10, 5, 12, 1, side)
    _, c_foot = layer("foot", 10, 1, 10, 0, [r[2]])
    # --- the face on the front slab (10 x 5): small dark eyes, rosy cheeks, a smile
    eye, cheek = hx("#2b1d2e"), mix(mix(col, WHITE, 0.2), hx("#ff5f86"), 0.72)
    f = deep["north"]
    for ex, cx in ((1, 0), (8, 8)):
        f.vline(ex, 1, 2, eye)
        f.hline(3, cx, cx + 1, cheek)
    f.sprite(3, 2, ["m..m", ".mm."], {"m": eye})
    # --- the shoulder, and the folds gathering into a twist
    _, c_sh1 = layer("shoulder1", 10, 1, 7, 6, [r[0]], pleats=True)
    _, c_sh2 = layer("shoulder2", 8, 1, 10, 6, [r[0]], pleats=True)
    _, c_cr1 = layer("crown1", 7, 1, 5, 7, [r[0]], pleats=True)
    _, c_cr2 = layer("crown2", 5, 1, 7, 7, [r[0]], pleats=True)
    knot, tip = cv.box(None, None, 4, 1, 4, "knot"), cv.box(None, None, 2, 1, 2, "tip")
    for part in (knot, tip):
        for side_name in ("north", "south", "east", "west"):
            part[side_name].fill(r[1])
        part["up"].fill(r[0]); part["down"].fill(r[2])
    # one small glossy highlight, like shiny squishy skin
    f.px(1, 0, mix(r[0], WHITE, 0.6)); f.px(2, 0, mix(r[0], WHITE, 0.6))

    def twisted(cube, deg):
        return dict(cube, pivot=[0, 8, 0], rotation=[0, deg, 0])
    bones = [bone("root"), bone("body", "root", (0, 0, 0), [c_foot, c_wide, c_mid, c_deep]),
             bone("top", "body", (0, 5, 0), [c_sh1, c_sh2, c_cr1, c_cr2]),
             bone("pleats", "top", (0, 7, 0), [twisted(cube_box([-2, 8, -2], [4, 1, 4], knot), 22.5), twisted(cube_box([-1, 9, -1], [2, 1, 2], tip), 45)])]
    check_bones(bones, DUMPLING_BONES)
    cv.save(os.path.join(TEX, f"galaxysmp_dumpling_{name}.png"))
    return bones


def dumplings():
    for name, col in COLORS:
        bones = dumpling(name, col)
    write_geo(os.path.join(GEO, "dumpling.geo.json"), "geometry.galaxysmp_dumpling", 64, 32, bones, (1.5, 1), (0, 0.5, 0))


# ======================================================================================================== BLUB
# The Blub is the ORIGINAL art too (the owner prefers it): src/textures/entity/galaxysmp_blub.png and src/models/entity/blub.geo.json
# are not drawn by any script any more. Do not redraw them.
def blub():
    print("blub: original art kept, nothing drawn")


if __name__ == "__main__":
    penguin()
    dumplings()
    blub()
    print("pets drawn")
