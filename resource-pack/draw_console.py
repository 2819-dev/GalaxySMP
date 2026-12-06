"""Draws the decorative Game Console (galaxysmp:console): its 64 x 64 block texture, its model and the 32 x 32 Store icon.

A plain, modern home console in matte white: a low slab with a charcoal top plate and a vent grid, a disc slot, a power button and a
small power light on the front, a port row on the back and a slim dark base.  A charcoal wireless controller lies on the block in front
of it (two thumbsticks, a d-pad, four coloured buttons, two small centre buttons, two shoulder buttons, a tiny status light).
No logos, no brand names and no brand shapes anywhere.

Everything stands on the same two-texels-per-block-unit grid as the Laptop and the Computers, so no pixel is stretched.
The controller is built from a pixel silhouette (16 x 9 texels = 8 x 4.5 units): every row of the silhouette becomes a cube, and the top
of every cube is a piece of one top-view picture, so the buttons are painted only once.

Texture layout (x, y, width x height), 64 x 64:
  (0,0)   24x6   console front      (24,0)  24x6   console back
  (0,6)   18x6   console side       (18,6)  18x6   console side        (36,6) 24x18 console top (with the plate and its vents)
  (0,26)  24x16  charcoal plastic   (24,26) 16x9   controller top view  (24,35) 16x4 controller side
  (24,39) 8x4    grey plastic       (40,26) 4x1    four button colours

Usage: python3 draw_console.py [block texture.png] [shop icon.png]      (also rewrites src/models/blocks/galaxysmp_console.geo.json)
"""
import os
import random
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import crop

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_console.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_console.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_console_icon.png")

# materials: [highlight, base, shade, deep]
WHITE = [hx("#ffffff"), hx("#eef1f7"), hx("#cfd5e2"), hx("#a4adbf")]         # matte white plastic
CHAR = [hx("#4b525f"), hx("#2b3039"), hx("#1d2129"), hx("#11141a")]          # charcoal plastic
GREY = [hx("#c9cfda"), hx("#8a92a2"), hx("#5b6270"), hx("#3a404b")]          # sticks, d-pad, shoulder buttons
SLOT = hx("#14171c")
LED = hx("#3fa9ff")                                                          # the power light (a plain soft blue)
BUTTONS = [hx("#f2c14e"), hx("#e5534b"), hx("#4f86e0"), hx("#4cc27a")]       # top, right, bottom, left: yellow, red, blue, green

# the controller's top-view silhouette (picture top = the back edge, picture left = +x); 16 x 9 texels
MASK = ["...XXXXXXXXXX...",
        "..XXXXXXXXXXXX..",
        ".XXXXXXXXXXXXXX.",
        "XXXXXXXXXXXXXXXX",
        "XXXXXXXXXXXXXXXX",
        "XXXXXXXXXXXXXXXX",
        "XXXXX......XXXXX",
        "XXXXX......XXXXX",
        ".XXXX......XXXX."]
CW, CH_ = 16, 9
BODY_ROWS = 6                      # rows 0..5 are the body (2 units tall), rows 6..8 the grips (1.5 units tall)
BODY_H, GRIP_H = 2.0, 1.5
CTRL_X = 4.0                       # x of the picture's left edge (the controller spans x -4 .. +4)
CTRL_Z = -3.0                      # z of the picture's top edge (the back edge); it spans z -7.5 .. -3


def inside(x, y):
    return 0 <= y < CH_ and 0 <= x < CW and MASK[y][x] == "X"


# ---------------------------------------------------------------- layout
def layout():
    cv = Canvas(64, 64)
    r = {}
    for name, (x, y, w, h) in {
        "front": (0, 0, 24, 6), "back": (24, 0, 24, 6), "side_e": (0, 6, 18, 6), "side_w": (18, 6, 18, 6), "top": (36, 6, 24, 18),
        "plastic": (0, 26, 24, 16), "ctrl_top": (24, 26, 16, 9), "ctrl_side": (24, 35, 16, 4), "grey": (24, 39, 8, 4), "btn": (40, 26, 4, 1),
    }.items():
        r[name] = cv.region(x, y, w, h, name)
    return cv, r


def row_runs():
    """The silhouette as rectangles (c0, c1, r0, r1): equal runs on neighbouring rows are merged; body rows and grip rows stay apart."""
    runs = []
    for y in range(CH_):
        x = 0
        while x < CW:
            if inside(x, y):
                x0 = x
                while x < CW and inside(x, y):
                    x += 1
                runs.append([x0, x - 1, y, y])
            else:
                x += 1
    merged = []
    for c0, c1, r0, r1 in runs:
        for m in merged:
            if m[0] == c0 and m[1] == c1 and m[3] == r0 - 1 and (r0 < BODY_ROWS or m[2] >= BODY_ROWS):
                m[3] = r1
                break
        else:
            merged.append([c0, c1, r0, r1])
    return merged


def ctrl_cube(c0, c1, r0, r1, y0, h, top, side):
    """A controller cube covering columns c0..c1 and rows r0..r1 of the top-view picture; its top is that piece of the picture."""
    ncol, nrow = c1 - c0 + 1, r1 - r0 + 1
    x_min = CTRL_X - (c1 + 1) / 2
    z_min = CTRL_Z - (r1 + 1) / 2
    sw = crop(side, ncol, int(h * 2)) if side.w >= ncol else crop(side, side.w, int(h * 2))
    sd = crop(side, nrow, int(h * 2))
    return cube_faces([x_min, y0, z_min], [ncol / 2, h, nrow / 2], {
        "north": sw, "south": sw, "east": sd, "west": sd, "up": crop(top, ncol, nrow, c0, r0), "down": crop(top, ncol, nrow, c0, r0)})


def cubes(r):
    """Returns (console cubes, controller cubes).  The front of the console is -z; the controller lies in front of it."""
    CHp, T, S, GR, B = r["plastic"], r["ctrl_top"], r["ctrl_side"], r["grey"], r["btn"]
    # --- the console
    base = [cube_faces([-5.5, 0, -1], [11, 0.5, 8], {
        "north": crop(CHp, 22, 1), "south": crop(CHp, 22, 1), "east": crop(CHp, 16, 1), "west": crop(CHp, 16, 1), "up": crop(CHp, 22, 16), "down": crop(CHp, 22, 16)})]
    body = [cube_faces([-6, 0.5, -1.5], [12, 3, 9], {
        "north": r["front"], "south": r["back"], "east": r["side_e"], "west": r["side_w"], "up": r["top"], "down": crop(r["top"], 24, 18)})]
    # the charcoal top plate, a slim step above the white top; its top is a piece of the top picture
    body.append(cube_faces([-5, 3.5, -0.5], [10, 0.5, 7], {
        "north": crop(CHp, 20, 1), "south": crop(CHp, 20, 1), "east": crop(CHp, 14, 1), "west": crop(CHp, 14, 1),
        "up": crop(r["top"], 20, 14, 2, 2), "down": crop(CHp, 20, 14)}))
    # --- the controller
    pad = []
    for c0, c1, r0, r1 in row_runs():
        grip = r0 >= BODY_ROWS
        pad.append(ctrl_cube(c0, c1, r0, r1, 0, GRIP_H if grip else BODY_H, T, S))
    top_y = BODY_H
    def small(c0, c1, r0, r1, h, top, side, y0=top_y):
        return ctrl_cube(c0, c1, r0, r1, y0, h, top, side)
    pad.append(small(2, 4, 1, 3, 0.5, T, GR))                    # left thumbstick cap
    pad.append(small(9, 11, 3, 5, 0.5, T, GR))                   # right thumbstick cap
    pad.append(small(5, 7, 4, 4, 0.5, T, GR))                    # d-pad: the bar ...
    pad.append(small(6, 6, 3, 3, 0.5, T, GR))                    # ... the up arm
    pad.append(small(6, 6, 5, 5, 0.5, T, GR))                    # ... the down arm
    for i, (c, rr) in enumerate(((13, 1), (14, 2), (13, 3), (12, 2))):   # the four coloured buttons
        pad.append(small(c, c, rr, rr, 0.5, T, crop(B, 1, 1, i, 0)))
    pad.append(small(3, 5, 0, 0, 0.5, T, GR))                    # the two shoulder buttons on the back edge
    pad.append(small(10, 12, 0, 0, 0.5, T, GR))
    return base + body, pad


def write_model():
    _, r = layout()
    console, pad = cubes(r)
    bones = [bone("console", None, (0, 0, 0), None),
             bone("body", "console", (0, 0, 0), console),
             bone("controller", "console", (0, 0, -5.25), pad)]
    write_geo(MODEL, "geometry.galaxysmp_console", 64, 64, bones, (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- painting helpers
def plastic(reg, ramp, seed, flecks=0.05):
    """Matte plastic: a base tone, a few slightly darker flecks, a light edge on the top and left and a darker one on the bottom."""
    reg.fill(ramp[1])
    rnd = random.Random(seed)
    for _ in range(int(reg.w * reg.h * flecks)):
        reg.px(rnd.randrange(reg.w), rnd.randrange(reg.h), mix(ramp[1], ramp[2], 0.3))
    reg.hline(0, 0, reg.w - 1, ramp[0]); reg.vline(0, 0, reg.h - 1, mix(ramp[0], ramp[1], 0.4))
    reg.hline(reg.h - 1, 0, reg.w - 1, ramp[2])


def paint_console(r):
    # front (24 x 6): disc slot, power button with its light, two USB ports
    f = r["front"]
    plastic(f, WHITE, "con_front", 0.03)
    f.hline(5, 0, 23, WHITE[2])
    f.hline(2, 8, 21, SLOT); f.hline(1, 8, 21, WHITE[2]); f.hline(3, 9, 20, WHITE[0])            # the slot with a shadow above and a lit lip below
    f.rect(2, 2, 3, 3, WHITE[2]); f.px(2, 2, WHITE[0]); f.px(3, 2, WHITE[1]); f.px(2, 3, WHITE[1]); f.px(3, 3, WHITE[3])   # the power button
    f.px(5, 3, LED); f.tint(4, 3, LED, 0.25); f.tint(6, 3, LED, 0.25); f.tint(5, 2, LED, 0.2)       # the power light and its glow
    for x in (16, 19):
        f.hline(4, x, x + 1, SLOT)
    # back (24 x 6): HDMI, two USB, a network port, a power socket and a vent line
    b = r["back"]
    plastic(b, WHITE, "con_back", 0.04)
    b.hline(5, 0, 23, WHITE[2])
    b.hline(2, 3, 6, SLOT); b.hline(3, 4, 5, SLOT); b.hline(1, 3, 6, WHITE[2])                      # HDMI
    for x in (9, 12):
        b.rect(x, 2, x + 1, 3, SLOT)                                                                 # USB
    b.rect(15, 2, 17, 3, SLOT); b.hline(2, 15, 17, WHITE[3])                                         # network
    b.rect(20, 2, 22, 3, SLOT); b.px(21, 2, WHITE[3])                                                # power socket
    for x in range(4, 20, 2):
        b.px(x, 4, WHITE[3])
    # sides (18 x 6): white, a slim charcoal vent line, west side lit
    for name, lit in (("side_w", True), ("side_e", False)):
        s = r[name]
        plastic(s, WHITE if lit else [WHITE[1], WHITE[2], WHITE[3], WHITE[3]], "con_" + name, 0.03)
        s.hline(5, 0, 17, WHITE[3] if lit else WHITE[3])
        s.hline(3, 3, 14, CHAR[2]); s.hline(4, 3, 14, WHITE[0] if lit else WHITE[1])
    # top (24 x 18): white rim, a charcoal plate (columns 2..21, rows 2..15) with a vent grid and a slim seam
    t = r["top"]
    plastic(t, WHITE, "con_top", 0.04)
    t.hline(17, 0, 23, WHITE[2]); t.vline(23, 1, 17, WHITE[2])
    t.rect(2, 2, 21, 15, CHAR[1])
    t.hline(2, 2, 21, CHAR[0]); t.vline(2, 2, 15, CHAR[0]); t.hline(15, 2, 21, CHAR[3]); t.vline(21, 2, 15, CHAR[3])
    for y in (4, 6, 8, 10):
        t.hline(y, 5, 18, CHAR[3])
        t.hline(y + 1, 5, 18, mix(CHAR[1], CHAR[0], 0.35))
    t.hline(13, 5, 18, CHAR[2]); t.hline(14, 5, 18, CHAR[0])                                         # the disc tray seam near the front
    # charcoal plastic and the controller's tiles
    plastic(r["plastic"], CHAR, "con_plastic", 0.05)
    s = r["ctrl_side"]
    s.fill(CHAR[1]); s.hline(0, 0, 15, GREY[3]); s.hline(3, 0, 15, CHAR[3]); s.hline(2, 0, 15, CHAR[2])
    g = r["grey"]
    g.fill(GREY[1]); g.hline(0, 0, 7, GREY[0]); g.hline(3, 0, 7, GREY[2])
    for i, c in enumerate(BUTTONS):
        r["btn"].px(i, 0, c)


def paint_controller_top(reg, ox=0, oy=0):
    """The controller seen from above, drawn into any region at (ox, oy): charcoal body, grey sticks and d-pad, four coloured buttons."""
    def px(x, y, c):
        reg.px(ox + x, oy + y, c)
    for y in range(CH_):
        for x in range(CW):
            if not inside(x, y):
                continue
            c = CHAR[1]
            if not inside(x, y - 1) or not inside(x - 1, y):
                c = CHAR[0]                                                 # light edge: the back edge and the left edge of the picture
            elif not inside(x, y + 1) or not inside(x + 1, y):
                c = CHAR[2]
            if (x + y * 3) % 7 == 0 and c == CHAR[1]:
                c = mix(CHAR[1], CHAR[2], 0.45)                             # a few flecks
            px(x, y, c)

    def stick(cx, cy):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                px(cx + dx, cy + dy, GREY[1])
        px(cx - 1, cy - 1, GREY[0]); px(cx, cy - 1, GREY[0]); px(cx - 1, cy, GREY[0])
        px(cx + 1, cy + 1, GREY[2]); px(cx, cy + 1, GREY[2]); px(cx + 1, cy, GREY[2])
        px(cx, cy, GREY[3])
    stick(3, 2)                                                             # left stick (upper left)
    stick(10, 4)                                                            # right stick (lower middle)
    for x, y in ((6, 3), (5, 4), (7, 4), (6, 5)):                           # the d-pad
        px(x, y, GREY[0])
    px(6, 4, GREY[1])
    for (x, y), c in zip(((13, 1), (14, 2), (13, 3), (12, 2)), BUTTONS):    # the four buttons
        px(x, y, c)
    px(7, 2, GREY[1]); px(9, 2, GREY[1])                                    # the two small centre buttons
    px(7, 0, hx("#bfe6ff")); px(8, 0, hx("#8fd4ff"))                        # a tiny status light at the back edge
    for x in (3, 4, 5, 10, 11, 12):                                         # the shoulder buttons along the back edge
        px(x, 0, GREY[0] if x in (3, 10) else GREY[1])


def paint_controller(r):
    paint_controller_top(r["ctrl_top"])


def block_texture(path):
    cv, r = layout()
    paint_console(r)
    paint_controller(r)
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path):
    """32 x 32 three-quarter view: the white console (charcoal top plate, disc slot, power light) with the controller in front of it."""
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    fx0, fx1, fy0, fy1, depth = 2, 23, 11, 17, 6              # the front face of the console: x 2..23, y 11..17; the top reaches 6 px up and right
    # the top face: a parallelogram (rows fy0-depth .. fy0-1), the back rows shifted to the right
    for i in range(depth):
        y = fy0 - 1 - i
        dx = i + 1
        f.hline(y, fx0 + dx, fx1 + dx, WHITE[0] if i in (0, depth - 1) else WHITE[1])
    for i in range(1, depth - 1):                              # the charcoal plate, inset by 2 px (two darker vent lines)
        y = fy0 - 1 - i
        dx = i + 1
        f.hline(y, fx0 + dx + 2, fx1 + dx - 2, CHAR[1])
        if i in (1, 3):
            f.hline(y, fx0 + dx + 4, fx1 + dx - 4, CHAR[3])
    # the right side (shaded): columns going up and to the right
    for k in range(depth):
        x = fx1 + 1 + k
        f.vline(x, fy0 - 1 - k - 0, fy1 - 1 - k, WHITE[2])
    f.vline(fx1 + depth, fy0 - depth, fy1 - depth, WHITE[3])
    # the front face
    f.rect(fx0, fy0, fx1, fy1, WHITE[1]); f.hline(fy0, fx0, fx1, WHITE[0]); f.hline(fy1, fx0, fx1, WHITE[2])
    f.hline(fy0 + 2, 9, 20, SLOT); f.hline(fy0 + 3, 10, 19, WHITE[0])                       # the disc slot
    f.rect(4, fy0 + 2, 5, fy0 + 3, WHITE[2]); f.px(4, fy0 + 2, WHITE[0]); f.px(5, fy0 + 3, WHITE[3])   # the power button
    f.px(7, fy0 + 3, LED); f.tint(6, fy0 + 3, LED, 0.25); f.tint(8, fy0 + 3, LED, 0.25)
    f.hline(fy1 + 1, fx0 + 1, fx1 - 1, CHAR[3])                                              # the dark base
    # the controller lying in front of it (the same top-view picture, with a two-pixel thick front edge)
    ox, oy = 8, 20
    paint_controller_top(f, ox, oy)
    for y in range(CH_):
        for x in range(CW):
            if inside(x, y) and not inside(x, y + 1):
                f.px(ox + x, oy + y + 1, CHAR[2]); f.px(ox + x, oy + y + 2, CHAR[3])
    f.hline(fy1 + 2, 4, 23, (10, 13, 36, 70))                                                # a soft shadow behind the controller
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
