"""Draws the GalaxySMP Dumplings (8 colours) - textures AND models, from one place.

    python3 draw_pets.py            (run from resource-pack/; writes src/textures/entity/*.png and src/models/entity/*.geo.json)

What it does NOT touch: animations, client entity files, render controllers and the behavior-pack entities.
Those refer to the geometry names, the bone names (and their pivots) and the texture names, so this script keeps all of them
(check_bones() stops the script if a bone name, parent or pivot would change).  Every texture keeps its 64x32 size.

Look ("new look, same brand"):  deep-space navy shadows, cyan -> blue -> violet accents, pink blush, tiny stars and constellations.
Light comes from the top left: every face has a bright rim on its top/left edge and a darker rim on the bottom/right (see pixelkit.lit).
Each material has 3-4 tones; shadows slide toward violet instead of grey.
Faces: dark eyes with a white highlight, pink blush, a little mouth.
"""
import os

from pixelkit import (Canvas, bone, check_bones, cube_box, cube_faces, hx, lit_box, mix, ramp, write_geo,
                      CYAN, BLUE, INDIGO, VIOLET, PINK, STAR, GOLD)

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "src", "textures", "entity")
GEO = os.path.join(HERE, "src", "models", "entity")

EYE, EYE2 = hx("#0b1030"), hx("#232c5a")          # eye dark, eye lower half
WHITE = hx("#ffffff")
BLUSH, BLUSH_D = hx("#ff8fe0"), hx("#ff6fd0")


def line(reg, x0, y0, x1, y1, col):
    """Bresenham line on a Region (for constellation lines)."""
    dx, dy = abs(x1 - x0), -abs(y1 - y0)
    sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err = dx + dy
    while True:
        reg.px(x0, y0, col)
        if (x0, y0) == (x1, y1):
            return
        e2 = 2 * err
        if e2 >= dy:
            err += dy; x0 += sx
        if e2 <= dx:
            err += dx; y0 += sy


def constellation(reg, stars, star_col=STAR, line_col=None):
    """Dim lines between the stars, bright star pixels on top."""
    line_col = line_col or mix(star_col, (20, 30, 90), 0.62)
    for a, b in zip(stars, stars[1:]):
        line(reg, a[0], a[1], b[0], b[1], line_col)
    for x, y in stars:
        reg.px(x, y, star_col)


def twinkle(reg, x, y, col=STAR, glow=CYAN):
    """A 4-point sparkle (plus shape)."""
    reg.px(x, y, hx(col))
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        reg.tint(x + dx, y + dy, glow, 0.55)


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
PLEAT_X = [-5, -3.5, -2, -0.5, 1, 2.5, 4]           # seven pleats along the seam, centred on the middle of the dumpling
PLEAT_H = [2, 3, 3, 3, 3, 3, 2]                      # a curved ridge: taller in the middle


def dough_ramp(col):
    base = mix(col, (255, 255, 255), 0.28)          # soft pastel dough in that colour
    return [mix(base, (255, 255, 255), 0.55), base, mix(base, (96, 70, 190), 0.30), mix(base, (36, 28, 100), 0.52)]


def dumpling(name, col):
    cv = Canvas(64, 32)
    r = dough_ramp(col)
    # the body is a rounded rectangle seen from above: a 12 x 7 middle block plus a 10 wide slab on the front and one on the back
    core = cv.box(0, 0, 12, 6, 7, "core")
    front, back = cv.alloc(10, 6, "front"), cv.alloc(10, 6, "back")
    slab_side, slab_top = cv.alloc(1, 6, "slab_side"), cv.alloc(10, 1, "slab_top")
    sh = {"north": cv.alloc(11, 1, "sh.n"), "south": cv.alloc(11, 1, "sh.s"), "east": cv.alloc(8, 1, "sh.e"), "west": cv.alloc(8, 1, "sh.w"), "up": cv.alloc(11, 8, "sh.up")}
    hand = cv.box(None, None, 1, 2, 2, "hand")
    pleat_t, pleat_s = cv.box(None, None, 1, 3, 1, "pleat_t"), cv.box(None, None, 1, 2, 1, "pleat_s")

    # --- the dough: lit from the top, a little lighter toward the top; faint flour speckles
    lit_box(core, r)
    core["up"].fill(r[0]); core["down"].fill(r[3])
    for f in ("east", "west"):
        core[f].fill(r[1] if f == "east" else r[2]); core[f].hline(0, 0, 6, r[0] if f == "east" else r[1])
    core["south"].fill(r[2])
    front.fill(r[1]); front.hline(0, 0, 9, r[0]); front.vline(0, 1, 5, r[0]); front.hline(5, 1, 9, r[2])      # rim light on top and left, shade at the bottom
    back.lit([r[1], r[2], r[3], r[3]], top=True)
    slab_side.fill(r[1]); slab_top.fill(r[0])
    sh["north"].fill(mix(r[1], r[0], 0.55)); sh["north"].hline(0, 0, 10, r[0]); sh["east"].fill(mix(r[1], r[0], 0.5))
    sh["south"].fill(r[2]); sh["west"].fill(r[2]); sh["up"].fill(r[0])
    for part in (front, core["east"], core["west"], core["up"], back, sh["up"]):
        part.speckle(r[2], 2, name + str(part.w) + str(part.h), only_over=r[1] if part is not sh["up"] else r[0])
    # --- the face on the front slab (10 x 6): two glossy eyes, blush, a tiny smile
    eye, pink = EYE, hx("#ff4f9a")
    for ex in (1, 7):
        front.rect(ex, 2, ex + 1, 3, eye)
        front.px(ex, 2, WHITE); front.px(ex + 1, 3, hx("#3a46a0"))
    for bx in (1, 2, 7, 8):
        front.px(bx, 4, mix(col, pink, 0.65))
    front.px(4, 4, eye); front.px(5, 4, eye); front.px(4, 5, mix(eye, (255, 110, 150), 0.35)); front.px(5, 5, mix(eye, (255, 110, 150), 0.35))   # a little open smile
    # --- constellation "sesame seeds" on the shoulder, a twinkle in a corner
    constellation(sh["up"], [(1, 2), (3, 5), (6, 3), (9, 5)], hx("#fff6d8"), mix(r[2], r[3], 0.4))
    twinkle(sh["up"], 9, 1, STAR, CYAN)
    # --- pleats: lighter on the crest, darker folds
    for p, hh in ((pleat_t, 3), (pleat_s, 2)):
        p["up"].fill(r[0]); p["down"].fill(r[3])
        p["north"].grad(r[0], r[1]); p["south"].grad(r[1], r[2]); p["east"].grad(r[1], r[2]); p["west"].fill(r[2])
        p["north"].px(0, hh - 1, r[2])
    # --- hands (little mittens on the sides)
    lit_box(hand, r)
    hand["east"].fill(r[1]); hand["west"].fill(r[2])

    cubes_body = [cube_box([-6, 0, -3.5], [12, 6, 7], core),
                  cube_faces([-5, 0, -4.5], [10, 6, 1], {"north": front, "south": back, "east": slab_side, "west": slab_side, "up": slab_top, "down": slab_top}),
                  cube_faces([-5, 0, 3.5], [10, 6, 1], {"north": back, "south": back, "east": slab_side, "west": slab_side, "up": slab_top, "down": slab_top}),
                  cube_box([6, 1, -1], [1, 2, 2], hand), cube_box([-7, 1, -1], [1, 2, 2], hand)]
    cubes_top = [cube_faces([-5.5, 6, -4], [11, 1, 8], {"north": sh["north"], "south": sh["south"], "east": sh["east"], "west": sh["west"], "up": sh["up"], "down": sh["up"]})]
    # the pleats zig-zag a little front and back, like a crimped seam
    cubes_pleats = [cube_box([x, 7, -0.5 + (0.4 if i % 2 else -0.4)], [1, h, 1], pleat_t if h == 3 else pleat_s) for i, (x, h) in enumerate(zip(PLEAT_X, PLEAT_H))]
    bones = [bone("root"), bone("body", "root", (0, 0, 0), cubes_body), bone("top", "body", (0, 5, 0), cubes_top), bone("pleats", "top", (0, 7, 0), cubes_pleats)]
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
