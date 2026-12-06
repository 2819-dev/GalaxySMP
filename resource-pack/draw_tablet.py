"""Draws the decorative Tablet (galaxysmp:tablet): its 64 x 64 block texture, its model and the 32 x 32 Store icon.

A slim modern tablet standing upright on a simple brushed-silver stand (a dock with a small front lip and a slim support behind):
  * thin black bezel, a tiny camera dot, a flat and friendly home screen (soft landscape, clock and weather widgets, a row of flat app tiles, a dock),
  * a plain brushed-aluminium back with a small camera bump,
  * a slim stylus lying on the dock and a tiny status light in the front of the base.
Nothing on it is space themed and there is no logo: it is just a normal, modern tablet.

Like the Laptop it uses per-face UV with exactly two texels per block unit, so every pixel on the screen has the same size.
The model front is -Z (the screen faces -Z).  The rounded corners are real: the top and bottom strips of the tablet are 0.5 units narrower.

Texture layout: see layout().

Usage: python3 draw_tablet.py                       (writes the texture, the model and the Store icon to their usual places)
       python3 draw_tablet.py <texture.png> <icon.png>
"""
import math
import os
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import brushed, crop, text, vgrad

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_tablet.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_tablet.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_tablet_icon.png")

# a neutral, slightly warm aluminium (hi, base, shade, deep) and a neutral black glass
ALU = [hx("#f3f4f6"), hx("#d5d8dd"), hx("#aab0b9"), hx("#7c828d")]
GLASS, GLASS_HI, GLASS_LO = hx("#0b0c0f"), hx("#363943"), hx("#040506")
RUBBER = hx("#17191e")
CLEAR = (0, 0, 0, 0)


# ---------------------------------------------------------------- layout
def layout():
    """A fresh 64 x 64 canvas with every region reserved (fixed order, so the layout never changes by accident).  Sizes are texels = 2 x block units."""
    cv = Canvas(64, 64)
    r = {}
    for name, (x, y, w, h) in {"screen": (0, 0, 28, 24), "back": (28, 0, 28, 24), "side_e": (56, 0, 2, 22), "side_w": (58, 0, 2, 22),
                               "cap_side": (60, 0, 2, 1), "hid": (62, 0, 2, 2)}.items():
        r[name] = cv.region(x, y, w, h, name)
    for name, (w, h) in [("base_top", (20, 14)), ("edge_top", (26, 2)), ("bump", (6, 6)), ("base_front", (20, 3)), ("base_back", (20, 3)),
                         ("base_e", (14, 3)), ("base_w", (14, 3)), ("leg_back", (6, 13)), ("leg_e", (2, 13)), ("leg_w", (2, 13)),
                         ("leg_top", (6, 2)), ("lip_front", (18, 1)), ("lip_top", (18, 2)), ("lip_side", (2, 1)), ("stylus_up", (12, 1)),
                         ("stylus_n", (12, 1)), ("stylus_s", (12, 1)), ("stylus_a", (1, 1)), ("stylus_b", (1, 1)), ("foot", (2, 2)), ("bump_edge", (2, 2))]:
        r[name] = cv.alloc(w, h, name)
    return cv, r


def cubes(r):
    """The model.  Block units; the front is -Z.  Nine cubes: foot, base, lip, leg, stylus, and the tablet in three pieces + the camera bump."""
    def F(n, s, e, w, u, d):
        return {"north": n, "south": s, "east": e, "west": w, "up": u, "down": d}
    hid, foot = r["hid"], r["foot"]
    stand = [
        cube_faces([-4.5, 0, -3], [9, 0.5, 6], F(foot, foot, foot, foot, foot, foot)),                                   # the rubber foot
        cube_faces([-5, 0.5, -3.5], [10, 1.5, 7], F(r["base_front"], r["base_back"], r["base_e"], r["base_w"], r["base_top"], hid)),  # the dock
        cube_faces([-4.5, 2, -1.5], [9, 0.5, 1], F(r["lip_front"], hid, r["lip_side"], r["lip_side"], r["lip_top"], hid)),   # the little front lip
        cube_faces([-1.5, 2, 0.5], [3, 6.5, 1], F(hid, r["leg_back"], r["leg_e"], r["leg_w"], r["leg_top"], hid)),           # the slim support
        cube_faces([-1.5, 2, -2.75], [6, 0.5, 0.5], F(r["stylus_n"], r["stylus_s"], r["stylus_a"], r["stylus_b"], r["stylus_up"], hid)),  # the stylus
    ]
    sc, bk, cs = r["screen"], r["back"], r["cap_side"]
    tab = [
        cube_faces([-6.5, 2, -0.5], [13, 0.5, 1], F(crop(sc, 26, 1, 1, 23), crop(bk, 26, 1, 1, 23), cs, cs, hid, hid)),             # bottom edge (narrower: round corners)
        cube_faces([-7, 2.5, -0.5], [14, 11, 1], F(crop(sc, 28, 22, 0, 1), crop(bk, 28, 22, 0, 1), r["side_e"], r["side_w"], hid, hid)),  # the main slab
        cube_faces([-6.5, 13.5, -0.5], [13, 0.5, 1], F(crop(sc, 26, 1, 1, 0), crop(bk, 26, 1, 1, 0), cs, cs, r["edge_top"], hid)),   # top edge
        cube_faces([-6, 10.5, 0.5], [3, 3, 0.5], F(hid, r["bump"], r["bump_edge"], r["bump_edge"], r["bump_edge"], r["bump_edge"])),    # camera bump (seen from behind: top left)
    ]
    return [bone("stand", None, (0, 0, 0), None), bone("tablet", None, (0, 0, 0), None)], [stand, tab]


def write_model():
    _, r = layout()
    bones, groups = cubes(r)
    for b, g in zip(bones, groups):
        b["cubes"] = g
    write_geo(MODEL, "geometry.galaxysmp_tablet", 64, 64, bones, (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the home screen
def tile(reg, x, y, col, bg_dark=0.0):
    """A flat, softly shaded app tile (4 x 4) with rounded corners."""
    for dy in range(4):
        for dx in range(4):
            c = col
            if dy == 0:
                c = mix(col, (255, 255, 255), 0.22)
            elif dy == 3:
                c = mix(col, (20, 24, 40), 0.18)
            if (dx in (0, 3)) and (dy in (0, 3)):
                c = mix(reg.get(x + dx, y + dy), col, 0.45)
            reg.px(x + dx, y + dy, c)


def home_screen(reg, x0, y0, w=26, h=21):
    """A plain, friendly tablet home screen: soft sky and hills, a clock and a weather widget, five flat app tiles, a dock."""
    x1, y1 = x0 + w - 1, y0 + h - 1
    vgrad(reg, [(0, hx("#5f9fd8")), (0.42, hx("#a3cdea")), (0.7, hx("#f7e6cc")), (1, hx("#f7e6cc"))], x0, y0, x1, y1)
    # a soft sun low on the right and two flat clouds
    for yy in range(y0 + 8, y0 + 15):
        for xx in range(x0 + 14, x0 + 26):
            d = math.hypot(xx - (x0 + 20.5), (yy - (y0 + 13)) * 1.3)
            if d < 4.2:
                reg.tint(xx, yy, hx("#fff6dc"), 0.9 if d < 2.2 else 0.4)
    for cx, cy in ((x0 + 3, y0 + 10), (x0 + 17, y0 + 11)):
        reg.hline(cy, cx, cx + 3, hx("#ffffff")); reg.hline(cy - 1, cx + 1, cx + 2, hx("#ffffff")); reg.hline(cy + 1, cx, cx + 3, hx("#e8f1fa"))
    # three layers of hills
    for x in range(x0, x1 + 1):
        t = x - x0
        far = y0 + 14 - round(1.7 * math.sin(t / 4.4 + 0.6))
        mid = y0 + 16 - round(1.4 * math.sin(t / 3.2 + 2.0))
        near = y0 + 18 - round(1.1 * math.sin(t / 5.5 + 4.0))
        for y in range(far, y1 + 1):
            reg.px(x, y, hx("#a5cfae"))
        for y in range(mid, y1 + 1):
            reg.px(x, y, hx("#6fae82"))
        for y in range(near, y1 + 1):
            reg.px(x, y, hx("#41905f"))
        reg.px(x, far, hx("#c3e2c6"))
        reg.px(x, mid, hx("#8cc79a"))
    # status bar (a soft dark strip): time on the left, signal and battery on the right
    for x in range(x0, x1 + 1):
        reg.tint(x, y0, hx("#14233c"), 0.45)
    reg.hline(y0, x0 + 1, x0 + 3, hx("#ffffff"))
    reg.px(x1 - 6, y0, hx("#ffffff")); reg.px(x1 - 5, y0, hx("#dfe8f4"))
    reg.hline(y0, x1 - 3, x1 - 1, hx("#7ae29a")); reg.px(x1, y0, hx("#dfe8f4"))
    # clock widget: frosted white glass with dark digits
    wx, wy = x0 + 1, y0 + 2
    for yy in range(wy, wy + 7):
        for xx in range(wx, wx + 15):
            reg.tint(xx, yy, hx("#ffffff"), 0.62)
    reg.hline(wy, wx, wx + 14, hx("#ffffff")); reg.vline(wx, wy, wy + 6, hx("#f4f8fc"))
    text(reg, wx + 1, wy + 1, "9:41", hx("#243350"))
    # weather widget: frosted glass with a little sun
    vx = x0 + 17
    for yy in range(wy, wy + 7):
        for xx in range(vx, vx + 8):
            reg.tint(xx, yy, hx("#ffffff"), 0.62)
    reg.hline(wy, vx, vx + 7, hx("#ffffff")); reg.vline(vx, wy, wy + 6, hx("#f4f8fc"))
    sx, sy = vx + 2, wy + 1
    for dy, row in enumerate([".SS.", "SSSS", "SSSS", ".SS."]):
        for dx, ch in enumerate(row):
            if ch == "S":
                reg.px(sx + dx, sy + dy, hx("#ffc531") if (dx + dy) > 1 else hx("#ffe07a"))
    reg.sprite(vx + 3, wy + 3, [".cc.", "cccc"], {"c": hx("#ffffff")}); reg.hline(wy + 5, vx + 3, vx + 6, hx("#d7e2f0"))
    # a row of five flat app tiles
    for i, c in enumerate(("#ff6a5e", "#ffa63c", "#ffd84a", "#52c77a", "#4aa3ff")):
        tile(reg, x0 + 1 + i * 5, y0 + 9, hx(c))
    # the dock: frosted glass with four icons
    for yy in range(y0 + 15, y0 + 19):
        for xx in range(x0 + 4, x0 + 22):
            reg.tint(xx, yy, hx("#ffffff"), 0.55)
    reg.hline(y0 + 15, x0 + 4, x0 + 21, hx("#ffffff"))
    for i, c in enumerate(("#3ec9b5", "#f6f6f6", "#ff8a65", "#4a90e2")):
        reg.rect(x0 + 5 + i * 4, y0 + 16, x0 + 7 + i * 4, y0 + 17, hx(c)); reg.hline(y0 + 16, x0 + 5 + i * 4, x0 + 7 + i * 4, mix(hx(c), (255, 255, 255), 0.35))
    # page dots
    for i, a in enumerate((0.95, 0.5, 0.5)):
        reg.tint(x0 + 11 + i * 2, y0 + 14, hx("#ffffff"), a)


# ---------------------------------------------------------------- the texture
def paint_tablet(r):
    s = r["screen"]
    s.fill(GLASS)
    s.hline(0, 0, 27, GLASS_HI); s.vline(0, 0, 23, GLASS_HI)                                      # a light rim on the top and the left
    s.vline(27, 1, 23, GLASS_LO); s.hline(23, 0, 27, GLASS_LO); s.hline(22, 1, 26, hx("#050608"))  # a dark one on the bottom and the right
    home_screen(s, 1, 1)
    s.px(13, 0, hx("#3c4659")); s.px(14, 0, hx("#262b36"))                                          # the camera
    # the back: plain brushed aluminium with a thin antenna line
    b = r["back"]
    brushed(b, ALU, "tablet_back", tone=1)
    vgrad(b, [(0, ALU[0]), (0.55, ALU[1]), (1, ALU[2])])
    b.hline(0, 0, 27, ALU[0]); b.vline(0, 0, 23, ALU[0]); b.hline(23, 0, 27, ALU[3]); b.vline(27, 0, 23, ALU[2])
    b.hline(20, 1, 26, mix(ALU[1], ALU[2], 0.55)); b.hline(21, 1, 26, ALU[0])                      # the antenna line near the bottom
    # the camera bump: a dark glass plate with one lens in a silver ring
    c = r["bump"]
    c.fill(hx("#22252c")); c.hline(0, 0, 5, hx("#4b505c")); c.vline(0, 0, 5, hx("#4b505c")); c.hline(5, 0, 5, hx("#121418")); c.vline(5, 0, 5, hx("#121418"))
    c.sprite(1, 1, [".RR.", "RddR", "RddR", ".RR."], {"R": hx("#a4abb7"), "d": hx("#05060a")})
    c.px(1, 1, CLEAR); c.px(2, 1, hx("#d9dde4")); c.px(1, 2, hx("#d9dde4")); c.px(2, 2, hx("#4d6a96"))
    c.px(1, 1, hx("#22252c")); c.px(4, 1, hx("#22252c")); c.px(1, 4, hx("#22252c")); c.px(4, 4, hx("#22252c"))
    c.px(0, 0, CLEAR); c.px(5, 0, CLEAR); c.px(0, 5, CLEAR); c.px(5, 5, CLEAR)
    r["bump_edge"].fill(hx("#3a3e48"))
    # the edges of the tablet: aluminium, a bright line along the front edge
    r["side_e"].fill(ALU[1]); r["side_e"].vline(1, 0, 21, ALU[0]); r["side_e"].vline(0, 0, 21, ALU[2])
    r["side_w"].fill(ALU[2]); r["side_w"].vline(0, 0, 21, ALU[1]); r["side_w"].vline(1, 0, 21, ALU[3])
    r["cap_side"].fill(ALU[1]); r["cap_side"].hline(0, 0, 1, ALU[2])
    r["edge_top"].fill(ALU[0]); r["edge_top"].hline(0, 0, 25, ALU[1]); r["edge_top"].hline(1, 0, 25, ALU[0])
    r["hid"].fill(ALU[3])


def paint_stand(r):
    # the dock: slim aluminium; a thin light line on every top edge and a darker one at the bottom
    def face(reg, tone, light_top=True):
        brushed(reg, ALU, "stand_" + reg.name, tone=tone)
        if light_top:
            reg.hline(0, 0, reg.w - 1, ALU[0])
        reg.hline(reg.h - 1, 0, reg.w - 1, ALU[min(3, tone + 1)])
    face(r["base_front"], 1); face(r["base_back"], 2); face(r["base_e"], 1); face(r["base_w"], 2)
    f = r["base_front"]
    f.px(9, 1, hx("#c9ffd8")); f.px(10, 1, hx("#c9ffd8"))                                         # the tiny status light
    for dx in (-1, 2):
        f.tint(9 + dx, 1, hx("#7ae29a"), 0.45)
    f.tint(9, 0, hx("#7ae29a"), 0.2); f.tint(10, 0, hx("#7ae29a"), 0.2)
    # the top of the dock (up face: the picture top is the back, the picture left is +x)
    t = r["base_top"]
    brushed(t, ALU, "dock_top", tone=0)
    t.hline(13, 0, 19, ALU[0]); t.vline(0, 0, 13, ALU[0])                                          # light front and left edge
    t.hline(0, 0, 19, ALU[2]); t.vline(19, 0, 13, ALU[2])                                          # a darker back and right edge
    t.hline(10, 1, 18, ALU[2])                                                                     # the slot shadow in front of the lip
    for x in range(1, 19):
        t.tint(x, 11, hx("#7c828d"), 0.12)
    # the lip, the support
    lf = r["lip_front"]; lf.fill(ALU[1]); lf.px(0, 0, ALU[0]); lf.hline(0, 1, 16, ALU[0])
    lt = r["lip_top"]; lt.fill(ALU[0]); lt.hline(1, 0, 17, ALU[1])
    r["lip_side"].fill(ALU[2])
    lb = r["leg_back"]; brushed(lb, ALU, "leg", tone=1)
    lb.hline(0, 0, 5, ALU[0]); lb.vline(0, 0, 12, ALU[0]); lb.vline(5, 0, 12, ALU[2]); lb.hline(12, 0, 5, ALU[2])
    r["leg_e"].fill(ALU[1]); r["leg_e"].vline(1, 0, 12, ALU[0])
    r["leg_w"].fill(ALU[2]); r["leg_w"].vline(0, 0, 12, ALU[1])
    r["leg_top"].fill(ALU[0])
    r["foot"].fill(RUBBER)
    # the stylus: a thin white pen with a grey grip band and a dark tip (the tip is on the -x end: the right end of the north face)
    for name, tip_right in (("stylus_n", True), ("stylus_s", False)):
        sreg = r[name]; sreg.fill(hx("#d6dae0"))
        a, b = (10, 11) if tip_right else (0, 1)
        sreg.rect(a, 0, b, 0, hx("#3a3d46"))
        g0 = 6 if tip_right else 4
        sreg.rect(g0, 0, g0 + 1, 0, hx("#9aa1ac"))
    u = r["stylus_up"]; u.fill(hx("#ffffff")); u.rect(10, 0, 11, 0, hx("#3a3d46")); u.rect(6, 0, 7, 0, hx("#c3c7ce"))
    r["stylus_a"].fill(hx("#3a3d46")); r["stylus_b"].fill(hx("#d6dae0"))


def block_texture(path=TEXTURE):
    cv, r = layout()
    paint_tablet(r)
    paint_stand(r)
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path=ICON):
    """32 x 32: the tablet seen from the front with a hint of its right edge, the dock and a soft shadow.  It reuses the block's screen, pixel for pixel."""
    cv_tex, r = layout()
    paint_tablet(r)
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    sc = r["screen"]
    for y in range(23):                                                   # the front (rows 0-22 of the texture; row 23 is hidden behind the lip)
        for x in range(28):
            f.px(1 + x, 1 + y, sc.get(x, y))
    for x, y in ((1, 1), (28, 1), (1, 23), (28, 23)):                     # round the corners
        f.px(x, y, CLEAR)
    f.px(2, 1, GLASS_HI); f.px(1, 2, GLASS_HI)
    for y in range(2, 23):                                                # the edge on the right (light from the top left, so it is the shaded side)
        f.px(29, y, ALU[2]); f.px(30, y, ALU[3])
    f.hline(0, 3, 28, ALU[1]); f.px(29, 1, ALU[2]); f.px(30, 1, ALU[3]); f.px(29, 0, CLEAR)
    f.px(28, 0, ALU[2]); f.px(29, 23, ALU[3])
    # the dock: the lip, a light top, a front with the status light, the rubber foot and a soft shadow
    f.hline(24, 5, 26, ALU[1]); f.hline(24, 5, 26, ALU[0])
    f.rect(2, 25, 29, 25, ALU[0]); f.hline(25, 2, 29, mix(ALU[0], ALU[1], 0.4))
    f.rect(1, 26, 30, 28, ALU[1]); f.hline(26, 1, 30, ALU[0]); f.hline(28, 1, 30, ALU[2])
    f.px(15, 27, hx("#c9ffd8")); f.px(16, 27, hx("#c9ffd8")); f.tint(14, 27, hx("#7ae29a"), 0.45); f.tint(17, 27, hx("#7ae29a"), 0.45)
    f.hline(29, 3, 28, RUBBER)
    f.hline(30, 5, 26, (10, 13, 36, 90)); f.hline(31, 9, 22, (10, 13, 36, 40))
    # a stylus on the dock top
    f.hline(25, 18, 24, hx("#ffffff")); f.px(25, 25, hx("#3a3d46"))
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
