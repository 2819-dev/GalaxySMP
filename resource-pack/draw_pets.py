"""Draws the three GalaxySMP pets: Penguin, Dumpling (8 colours) and Blub - textures AND models, from one place.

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
PEN_DARK = [hx("#3a4d94"), hx("#1d2757"), hx("#141b45"), hx("#0c1030")]     # rim, base, shade, deep: space navy with a blue rim light
PEN_WHITE = [hx("#ffffff"), hx("#f1f5ff"), hx("#d2dcf6"), hx("#a9b8e4")]
ORANGE = [hx("#ffe28e"), hx("#ffb43f"), hx("#f08a1e"), hx("#bd5c12")]

PENGUIN_BONES = {"root": (None, (0, 0, 0)), "body": ("root", (0, 1, 0)), "head": ("body", (0, 12, 0)), "beak": ("head", (0, 14, -3)),
                 "left_wing": ("body", (4.5, 11, 0)), "right_wing": ("body", (-4.5, 11, 0)),
                 "left_foot": ("root", (2, 1, -1)), "right_foot": ("root", (-2, 1, -1))}

# the head front, 9 x 7:  D navy   W white mask   h eye highlight   E eye   g blue glint   B blush
PENGUIN_FACE = ["DDDDDDDDD",
                "DDDDDDDDD",
                "DWWWDWWWD",
                "WhEWWWhEW",
                "WEEWWWEEW",
                "WEgWWWEgW",
                "DBBWWWBBD"]


def scarf_colours(n):
    """n colours that run once around a ring: cyan -> blue -> violet -> indigo -> back to cyan."""
    stops = [(0.0, hx(CYAN)), (0.3, hx(BLUE)), (0.55, hx(VIOLET)), (0.8, hx(INDIGO)), (1.0, hx(CYAN))]
    out = []
    for i in range(n):
        t = (i + 0.5) / n
        for (ta, ca), (tb, cb) in zip(stops, stops[1:]):
            if ta <= t <= tb:
                out.append(mix(ca, cb, (t - ta) / (tb - ta)))
                break
    return out


def penguin():
    cv = Canvas(64, 32)
    # --- layout: the body and the head keep the old spots; the little parts are packed into whatever is free
    body = cv.box(0, 0, 8, 11, 7, "body")
    head = cv.box(0, 18, 9, 7, 7, "head")
    belly = cv.box(None, None, 6, 8, 1, "belly")
    wing = cv.box(None, None, 1, 6, 4, "wing")
    wtip = cv.box(None, None, 1, 2, 3, "wingtip")
    tail = cv.box(None, None, 3, 2, 2, "tail")
    foot = cv.box(None, None, 3, 1, 3, "foot")
    toe_s = cv.box(None, None, 1, 1, 1, "toe_s")
    toe_c = cv.box(None, None, 1, 1, 2, "toe_c")
    beak_u = cv.box(None, None, 3, 1, 2, "beak_u")
    beak_l = cv.box(None, None, 3, 1, 1, "beak_l")
    crest_c = cv.box(None, None, 1, 3, 1, "crest_c")
    crest_s = cv.box(None, None, 1, 2, 1, "crest_s")
    scarf_f, scarf_b = cv.alloc(10, 2, "scarf_f"), cv.alloc(10, 2, "scarf_b")
    scarf_e, scarf_w = cv.alloc(8, 2, "scarf_e"), cv.alloc(8, 2, "scarf_w")
    scarf_t = cv.alloc(2, 2, "scarf_top")
    stail_f, stail_s = cv.alloc(2, 6, "scarf_tail_f"), cv.alloc(1, 6, "scarf_tail_s")

    # --- body: navy back, white belly bulge on the front
    lit_box(body, PEN_DARK)
    body["up"].fill(PEN_DARK[1])
    # a little Big Dipper on the back, so a walking-away penguin still has something to look at
    constellation(body["south"], [(6, 1), (5, 2), (4, 4), (4, 7), (1, 7), (1, 5), (4, 4)], STAR, "#34478f")
    twinkle(body["south"], 2, 2, STAR, CYAN)
    # --- belly bulge
    lit_box(belly, PEN_WHITE)
    b = belly["north"]
    b.fill(PEN_WHITE[1]); b.vline(0, 0, 7, PEN_WHITE[0]); b.hline(0, 0, 5, PEN_WHITE[0])
    for x in range(1, 5):                                  # the belly fades to a blue-white shade at the bottom
        b.px(x, 6, PEN_WHITE[2]); b.px(x, 7, PEN_WHITE[2])
    b.px(0, 7, PEN_WHITE[2]); b.px(5, 7, PEN_WHITE[3]); b.px(5, 6, PEN_WHITE[2])
    for x, y in ((1, 4), (3, 5), (4, 3)):
        b.px(x, y, PEN_WHITE[2])                           # feather flecks
    twinkle(b, 1, 1, "#9fe9ff", CYAN)                      # a cyan sparkle on the belly
    for f in ("east", "west"):
        belly[f].fill(PEN_WHITE[2])
    belly["up"].fill(PEN_WHITE[1]); belly["down"].fill(PEN_WHITE[3]); belly["south"].fill(PEN_WHITE[2])

    # --- head: navy cap, white face mask, big glossy eyes, blush
    lit_box(head, PEN_DARK)
    h = head["north"]
    pal = {"D": PEN_DARK[1], "W": PEN_WHITE[1], "h": WHITE, "E": EYE, "g": hx("#6f8cff"), "B": BLUSH}
    h.sprite(0, 0, PENGUIN_FACE, pal)
    h.hline(0, 0, 8, PEN_DARK[1])
    for x in range(2, 7):
        h.px(x, 6, PEN_WHITE[2])                           # the white chin sits in a little shade
    h.px(1, 6, BLUSH_D); h.px(7, 6, BLUSH_D)
    head["up"].fill(PEN_DARK[1]); head["up"].hline(0, 0, 8, PEN_DARK[0]); head["up"].vline(0, 0, 6, PEN_DARK[0])
    twinkle(head["up"], 6, 4, STAR, CYAN)
    for side, front_right in (("east", True), ("west", False)):    # the east panel has the front at its right edge, the west panel at its left
        s = head[side]
        s.fill(PEN_DARK[1] if side == "east" else PEN_DARK[2])
        s.hline(0, 0, 6, PEN_DARK[0] if side == "east" else PEN_DARK[1])
        for y in range(1, 7):
            for x in (range(4, 7) if front_right else range(0, 3)):
                s.px(x, y, PEN_WHITE[1] if side == "east" else PEN_WHITE[2])
    head["south"].fill(PEN_DARK[2]); head["south"].hline(0, 0, 8, PEN_DARK[1])
    constellation(head["south"], [(2, 4), (4, 2), (6, 4)], STAR)
    head["down"].fill(PEN_DARK[3])

    # --- beak
    for part in (beak_u, beak_l):
        lit_box(part, ORANGE)
    beak_u["north"].fill(ORANGE[1]); beak_u["north"].hline(0, 0, 2, ORANGE[0])
    beak_u["up"].fill(ORANGE[1]); beak_u["up"].hline(0, 0, 2, ORANGE[0])      # a light edge along the front of the beak
    beak_l["north"].fill(ORANGE[2]); beak_l["up"].fill(ORANGE[2])
    # --- crest: a little cyan -> violet tuft
    for part, top in ((crest_c, hx("#e6fbff")), (crest_s, hx("#c9b8ff"))):
        part["north"].grad(hx(CYAN), hx(VIOLET)); part["south"].grad(hx(BLUE), hx(INDIGO))
        part["east"].grad(hx(CYAN), hx(VIOLET)); part["west"].grad(hx(BLUE), hx(INDIGO))
        part["up"].fill(top); part["down"].fill(hx(INDIGO))

    # --- wings: a lighter blue than the body so they read as wings, bright upper edge, pale feather tips, a three-star constellation
    WING = [hx("#6a86e0"), hx("#3a4fa6"), hx("#2b3b84"), hx("#1d2a63")]
    for part in (wing, wtip):
        lit_box(part, WING)
    for side in ("east", "west"):
        w = wing[side]
        w.fill(WING[1] if side == "east" else WING[2])
        w.hline(0, 0, 3, WING[0])
        w.hline(5, 0, 3, hx("#a9bcff") if side == "east" else hx("#7f94dc"))          # pale feather tips
        w.hline(4, 0, 3, WING[2] if side == "east" else WING[3])
        constellation(w, [(0, 1), (2, 2), (3, 1)] if side == "east" else [(3, 1), (1, 2), (0, 1)], STAR, "#7f94dc")
        t = wtip[side]
        t.fill(hx("#a9bcff") if side == "east" else hx("#7f94dc")); t.hline(1, 0, 2, hx("#6a86e0") if side == "east" else hx("#5a72c4"))
    lit_box(tail, PEN_DARK)
    # --- feet: warm orange with toe lines
    for part in (foot, toe_s, toe_c):
        lit_box(part, ORANGE)
    foot["up"].fill(ORANGE[1]); foot["up"].vline(1, 0, 2, ORANGE[2]); foot["up"].hline(0, 0, 2, ORANGE[0])
    for t in (toe_s, toe_c):
        t["up"].fill(ORANGE[1]); t["north"].fill(ORANGE[1]); t["north"].px(0, 0, ORANGE[0])

    # --- scarf (a ring around the neck): one continuous strip, east -> front -> west -> back
    strip = scarf_colours(36)
    i = 0
    for reg, n in ((scarf_e, 8), (scarf_f, 10), (scarf_w, 8), (scarf_b, 10)):
        for x in range(n):
            c = strip[i]; i += 1
            reg.px(x, 0, mix(c, (255, 255, 255), 0.30)); reg.px(x, 1, mix(c, (30, 30, 110), 0.12))
    scarf_f.px(3, 1, hx(STAR)); scarf_f.px(7, 0, hx(STAR)); scarf_b.px(2, 0, hx(STAR)); scarf_b.px(6, 1, hx(STAR))
    scarf_t.fill(hx(CYAN))
    stail_f.grad(hx(CYAN), hx(VIOLET)); stail_s.grad(hx(BLUE), hx(INDIGO))
    stail_f.px(0, 0, hx("#c9fbff")); stail_f.px(1, 0, hx("#c9fbff"))
    stail_f.hline(4, 0, 1, hx(INDIGO)); stail_f.hline(5, 0, 1, hx(VIOLET))      # a colour band near the end
    stail_f.px(0, 2, hx(STAR)); stail_f.px(1, 5, hx(GOLD))

    # --- model (cubes grouped into the SAME bones as before)
    def wings(x):
        return [cube_box([x, 5, -2], [1, 6, 4], wing), cube_box([x, 3, -1.5], [1, 2, 3], wtip)]
    scarf = cube_faces([-5, 10, -4], [10, 2, 8.5], {"north": scarf_f, "south": scarf_b, "east": scarf_e, "west": scarf_w, "up": scarf_t, "down": scarf_t})
    scarf_tail = cube_faces([1.4, 4, -4.7], [2, 6, 0.7], {"north": stail_f, "south": stail_f, "east": stail_s, "west": stail_s, "up": stail_s, "down": stail_s})
    def feet(x):
        return [cube_box([x, 0, -3], [3, 1, 3], foot), cube_box([x, 0, -4], [1, 1, 1], toe_s),
                cube_box([x + 1, 0, -5], [1, 1, 2], toe_c), cube_box([x + 2, 0, -4], [1, 1, 1], toe_s)]
    bones = [
        bone("root"),
        bone("body", "root", (0, 1, 0), [cube_box([-4, 1, -3], [8, 11, 7], body), cube_box([-3, 2, -4], [6, 8, 1], belly), cube_box([-1.5, 1, 4], [3, 2, 2], tail),
                                         scarf, scarf_tail]),
        bone("head", "body", (0, 12, 0), [cube_box([-4.5, 12, -3.5], [9, 7, 7], head), 
                                          cube_box([-0.5, 19, 0.5], [1, 3, 1], crest_c), cube_box([-2, 19, 0.5], [1, 2, 1], crest_s),
                                          cube_box([1, 19, 0.5], [1, 2, 1], crest_s)]),
        bone("beak", "head", (0, 14, -3), [cube_box([-1.5, 14, -5.3], [3, 1, 2], beak_u), cube_box([-1.5, 13, -4.6], [3, 1, 1], beak_l)]),
        bone("left_wing", "body", (4.5, 11, 0), wings(4)),
        bone("right_wing", "body", (-4.5, 11, 0), wings(-5)),
        bone("left_foot", "root", (2, 1, -1), feet(0.5)),
        bone("right_foot", "root", (-2, 1, -1), feet(-3.5)),
    ]
    check_bones(bones, PENGUIN_BONES)
    cv.save(os.path.join(TEX, "galaxysmp_penguin.png"))
    write_geo(os.path.join(GEO, "penguin.geo.json"), "geometry.galaxysmp_penguin", 64, 32, bones, (2, 2), (0, 0.75, 0))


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
BLUB_BONES = {"root": (None, (0, 0, 0)), "body": ("root", (0, 2, 0)), "ear1": ("body", (-2.5, 12, 0)), "ear2": ("body", (2.5, 12, 0)),
              "leg1": ("root", (-3, 2, -4)), "leg2": ("root", (3, 2, -4)), "leg3": ("root", (-3, 2, 4)), "leg4": ("root", (3, 2, 4))}
BL_BLUE = [hx("#9fdcff"), hx("#4ea6f0"), hx("#3f78dc"), hx("#2a449e")]      # space blue: shadows slide to indigo
BL_TEAL = [hx("#c4fff6"), hx("#5fe3dc"), hx("#35b3cf"), hx("#2a79b4")]      # the teal belly
BL_FLUFF = [hx("#ffffff"), hx("#e9fbff"), hx("#bfe6f7"), hx("#8cb4e0")]     # fluffy cheeks and tail
EAR_IN = [hx("#ffc2f3"), hx("#ff8ee0"), hx("#d46bff")]                      # inner ears: pink fading to violet


def star4(reg, cx, cy, core=WHITE, arm=CYAN):
    """A little 4-point star with a 2 x 2 heart: top left pixel is (cx, cy)."""
    for dx in (0, 1):
        for dy in (0, 1):
            reg.px(cx + dx, cy + dy, core)
    for ax, ay in ((-1, 0), (-1, 1), (2, 0), (2, 1), (0, -1), (1, -1), (0, 2), (1, 2)):
        reg.tint(cx + ax, cy + ay, arm, 0.55)


def blub():
    cv = Canvas(64, 32)
    body = cv.box(0, 0, 10, 8, 12, "body")
    def slim(nm, w, d):
        return {"north": cv.alloc(w, 1, nm + ".n"), "south": cv.alloc(w, 1, nm + ".s"), "east": cv.alloc(d, 1, nm + ".e"), "west": cv.alloc(d, 1, nm + ".w")}
    cap, plate = slim("cap", 8, 10), slim("plate", 8, 10)
    cap["up"] = cv.alloc(8, 10, "cap.up")
    muzzle = cv.box(None, None, 4, 3, 1, "muzzle")
    cheek = cv.box(None, None, 1, 2, 2, "cheek")
    ear_b, ear_t = cv.box(None, None, 3, 3, 2, "ear_base"), cv.box(None, None, 3, 2, 2, "ear_tip")
    tail = cv.box(None, None, 4, 4, 2, "tail")
    leg, toe = cv.box(None, None, 3, 2, 3, "leg"), cv.box(None, None, 3, 1, 1, "toe")
    PINK_ = hx(PINK)

    def belly(reg):
        """The teal belly: the bottom two rows, with a little wave on its upper edge."""
        for x in range(reg.w):
            top = 6 if (x % 4 in (1, 2)) else 7
            for y in range(top, 8):
                reg.px(x, y, BL_TEAL[1] if y < 7 else BL_TEAL[2])
    # --- main body: blue, lit from the top left, a teal belly, a tiny constellation on each side
    lit_box(body, BL_BLUE)
    body["up"].fill(BL_BLUE[0]); body["down"].fill(BL_TEAL[2])
    for f in ("east", "west", "north", "south"):
        body[f].speckle(BL_BLUE[0], 3, f"blub{f}", only_over=BL_BLUE[1])
        belly(body[f])
    body["east"].hline(0, 0, 11, BL_BLUE[0])
    body["west"].hline(0, 0, 11, BL_BLUE[1])
    constellation(body["east"], [(3, 2), (5, 3), (8, 2)], "#cfeaff", "#3f78dc")
    constellation(body["west"], [(8, 2), (6, 3), (3, 2)], "#cfeaff", "#3158c0")
    constellation(body["south"], [(2, 2), (4, 1), (7, 3)], "#cfeaff", "#3158c0")
    # --- the face on the front (10 x 8): tall glossy eyes, blush; the muzzle cube sits in the middle
    f = body["north"]
    f.fill(BL_BLUE[1]); f.hline(0, 0, 9, BL_BLUE[0]); f.vline(0, 1, 5, BL_BLUE[0])
    f.speckle(BL_BLUE[0], 2, "blubfront", only_over=BL_BLUE[1])
    belly(f)
    for ex in (1, 7):
        f.rect(ex, 2, ex + 1, 4, EYE)
        f.px(ex, 2, WHITE); f.px(ex, 3, hx("#d9ecff")); f.px(ex + 1, 4, hx("#3a56d0"))   # a big highlight on the top left, a blue glint bottom right
        f.px(ex + 1, 2, EYE2)
    for bx in (1, 2, 7, 8):
        f.px(bx, 5, mix(BL_BLUE[1], PINK_, 0.6))
    # --- muzzle: a lighter bump with a pink nose and a little smile
    lit_box(muzzle, BL_FLUFF)
    m = muzzle["north"]
    m.fill(BL_FLUFF[1]); m.hline(0, 0, 3, BL_FLUFF[0])
    m.sprite(0, 0, [".PP.", "m..m", ".mm."], {"P": PINK_, "m": hx("#6f8fd8")})
    # --- cheeks: fluffy tufts with a blush on the outside
    CH = [hx("#e4f6ff"), hx("#c3e6fb"), hx("#93bcee"), hx("#6f8fd8")]
    lit_box(cheek, CH)
    cheek["east"].fill(CH[1]); cheek["west"].fill(CH[1]); cheek["north"].fill(CH[1])
    for side in ("east", "west"):
        cheek[side].px(1, 1, mix(CH[1], PINK_, 0.55)); cheek[side].px(0, 1, mix(CH[1], PINK_, 0.35)); cheek[side].px(0, 0, CH[0])
    # --- the soft cap on top and the plate below: the body's own blue and teal
    for part, col in ((cap, BL_BLUE), (plate, BL_TEAL)):
        part["north"].fill(col[1]); part["east"].fill(col[1]); part["south"].fill(col[2]); part["west"].fill(col[2])
    cap["north"].fill(mix(BL_BLUE[1], BL_BLUE[0], 0.4)); cap["east"].fill(mix(BL_BLUE[1], BL_BLUE[0], 0.4))
    cap["up"].fill(BL_BLUE[0]); cap["up"].speckle(BL_BLUE[1], 6, "blubcap", only_over=BL_BLUE[0])
    star4(cap["up"], 3, 6)                                        # a glowing star on the forehead (the front is the bottom of this picture)
    constellation(cap["up"], [(1, 1), (3, 2), (5, 1), (6, 3)], STAR, "#7fc2ff")
    # --- ears: blue outside, pink inside, a glowing cyan tip
    for part in (ear_b, ear_t):
        lit_box(part, BL_BLUE)
        part["south"].fill(BL_BLUE[2]); part["east"].fill(BL_BLUE[1]); part["west"].fill(BL_BLUE[2])
    ear_b["north"].fill(BL_BLUE[0]); ear_b["north"].vline(1, 0, 2, EAR_IN[1]); ear_b["north"].px(1, 0, EAR_IN[0]); ear_b["north"].px(1, 2, EAR_IN[2])
    ear_t["north"].fill(BL_BLUE[0]); ear_t["north"].vline(1, 0, 1, EAR_IN[2]); ear_t["north"].px(1, 0, EAR_IN[1])
    ear_t["up"].fill(hx("#d8fbff")); ear_t["up"].px(1, 0, WHITE)
    ear_t["east"].px(1, 0, hx("#bff6ff")); ear_t["west"].px(1, 0, hx("#9be6ff")); ear_t["south"].hline(0, 0, 2, hx("#9be6ff"))
    # --- tail: a round fluffy pompom with a sparkle
    lit_box(tail, BL_FLUFF)
    tail["south"].fill(BL_FLUFF[0]); tail["south"].hline(3, 0, 3, BL_FLUFF[1]); tail["south"].px(2, 1, hx("#9be6ff")); tail["south"].px(1, 1, hx("#c9f5ff"))
    for side in ("east", "west", "up"):
        tail[side].fill(BL_FLUFF[0] if side == "up" else BL_FLUFF[1])
    # --- paws
    lit_box(leg, BL_BLUE)
    for side in ("north", "south", "east", "west"):
        leg[side].fill(BL_BLUE[1]); leg[side].hline(1, 0, leg[side].w - 1, BL_TEAL[1]); leg[side].px(0, 0, BL_BLUE[0])
    leg["down"].fill(BL_TEAL[2]); leg["down"].sprite(0, 0, ["PPP", ".P.", "..."], {"P": hx("#ff9de6")})
    leg["up"].fill(BL_BLUE[0])
    lit_box(toe, BL_TEAL)
    toe["north"].fill(BL_TEAL[0]); toe["north"].px(1, 0, BL_TEAL[1]); toe["up"].fill(BL_TEAL[0])

    def ear(x):
        return [cube_box([x, 12, -1], [3, 3, 2], ear_b), cube_box([x, 15, -0.5], [3, 2, 2], ear_t)]
    def cap_cube(origin, p, up, down):
        return cube_faces(origin, [8, 1, 10], {"north": p["north"], "south": p["south"], "east": p["east"], "west": p["west"], "up": up, "down": down})
    def paw(x, z):
        return [cube_box([x, 0, z], [3, 2, 3], leg), cube_box([x, 0, z - 1], [3, 1, 1], toe)]
    bones = [
        bone("root"),
        bone("body", "root", (0, 2, 0), [cube_box([-5, 3, -6], [10, 8, 12], body),
                                          cap_cube([-4, 11, -5], cap, cap["up"], cap["up"]),
                                          cap_cube([-4, 2, -5], plate, cap["up"], cap["up"]),
                                          cube_box([-2, 4, -7], [4, 3, 1], muzzle),
                                          cube_box([-6, 4.5, -6.5], [1, 2, 2], cheek), cube_box([5, 4.5, -6.5], [1, 2, 2], cheek),
                                          cube_box([-2, 3, 6], [4, 4, 2], tail)]),
        bone("ear1", "body", (-2.5, 12, 0), ear(-4)),
        bone("ear2", "body", (2.5, 12, 0), ear(1)),
        bone("leg1", "root", (-3, 2, -4), paw(-4.5, -5.5)),
        bone("leg2", "root", (3, 2, -4), paw(1.5, -5.5)),
        bone("leg3", "root", (-3, 2, 4), paw(-4.5, 2.5)),
        bone("leg4", "root", (3, 2, 4), paw(1.5, 2.5)),
    ]
    check_bones(bones, BLUB_BONES)
    cv.save(os.path.join(TEX, "galaxysmp_blub.png"))
    write_geo(os.path.join(GEO, "blub.geo.json"), "geometry.galaxysmp_blub", 64, 32, bones, (1.5, 1.5), (0, 0.75, 0))


if __name__ == "__main__":
    penguin()
    dumplings()
    blub()
    print("pets drawn")
