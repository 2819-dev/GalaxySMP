"""Draws the Minigame Computer (galaxysmp:computer): its 64 x 64 block texture and its model (geometry.galaxysmp_computer).

A shop till built like a modern all-in-one desktop computer, in a plain soft-blue aluminium finish:
  * a thin black bezel, a wide plain chin and a very thin slab body that is flat on the back (no brand marks anywhere),
  * a slim aluminium stand: a flat foot and a neck that leans like a tilted strut (stepped cubes, no rotation),
  * a small keyboard and a mouse on the desk in front,
  * a thin flat customer panel on a short arm on the back of the slab.  It faces the players (+z) and shows two flat
    buttons: gold "Join" and green "Watch".
The big screen is a dark-mode desktop: a soft colour-wave wallpaper, a thin translucent menu bar, a small window
and a floating dock with four flat game tiles.  Just an ordinary computer.

The decorative Computer (draw_desktop.py) reuses the building blocks in this file (layout, cubes, metal, keyboard,
wallpaper, dock) with its own silver finish, a light-mode screen and NO customer panel.

Every face uses exactly two texels per block unit, so no pixel on any screen is stretched.
The model front is -z (the screen faces -z); the game rotates the block.

Usage: python3 draw_computer.py [texture.png]        (also rewrites src/models/blocks/galaxysmp_computer.geo.json)
"""
import colorsys
import math
import os
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import brushed, crop, lerp_stops, vgrad

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_computer.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_computer.png")
CLEAR = (0, 0, 0, 0)

# ---------------------------------------------------------------- finishes (plain, ordinary aluminium)
# alu = [highlight, base, shade, deep]
FINISHES = {
    "silver": dict(alu=[hx("#fafbfc"), hx("#e3e6eb"), hx("#bcc1ca"), hx("#8e94a0")], chin=(hx("#f1f2f5"), hx("#c8ccd4")),
                   bezel=hx("#0b0c10"), key_base=hx("#c3c8d1"), key=hx("#fbfbfc"), mouse=hx("#f1f2f5"), rubber=hx("#2b2e34"), led=hx("#e9f7ff")),
    "blue": dict(alu=[hx("#d3e3f8"), hx("#9dbde9"), hx("#7799cf"), hx("#557aa8")], chin=(hx("#d0e1f8"), hx("#9abbe6")),
                 bezel=hx("#0c0e13"), key_base=hx("#8fb0da"), key=hx("#f7fafd"), mouse=hx("#dbe8f7"), rubber=hx("#262b34"), led=hx("#f2fbff")),
}


# ---------------------------------------------------------------- layout
def layout(customer):
    """A fresh 64 x 64 canvas with every region reserved (fixed order, so the layout never changes by accident).
    Sizes are in texels = 2 x block units."""
    cv = Canvas(64, 64)
    r = {}
    order = [("front", 30, 22), ("back", 30, 22), ("alu_l", 20, 12), ("alu_d", 20, 12), ("foot_top", 16, 10),
             ("r_top", 28, 2), ("r_bot", 28, 2), ("p_top", 30, 1), ("p_bot", 30, 1),
             ("r_e", 2, 20), ("r_w", 2, 20), ("p_e", 1, 20), ("p_w", 1, 20),
             ("kb_top", 16, 5), ("kb_base", 16, 5), ("rubber", 22, 12), ("mouse_top", 3, 5)]
    if customer:
        order.append(("customer", 22, 12))
    for name, w, h in order:
        r[name] = cv.alloc(w, h, name)
    return cv, r


def F(n, s, e, w, u, d):
    return {"north": n, "south": s, "east": e, "west": w, "up": u, "down": d}


def cubes(r, customer):
    """The model, in block units; the front is -z.  Returns {bone name: [cubes]}.
    Slab: a 0.5 deep front panel (three pieces, so its corners are rounded) and a 1 deep, slightly smaller flat back.
    Stand: four stepped cubes that lean from the back of the foot up to the underside of the slab, on a flat foot."""
    fr, bk, al, ad = r["front"], r["back"], r["alu_l"], r["alu_d"]
    screen = [
        cube_faces([-7.5, 5, -2], [15, 10, 0.5], F(crop(fr, 30, 20, 0, 1), crop(bk, 30, 20, 0, 1), r["p_e"], r["p_w"],
                                                  crop(r["p_top"], 30, 1), crop(r["p_bot"], 30, 1))),
        cube_faces([-7, 15, -2], [14, 0.5, 0.5], F(crop(fr, 28, 1, 1, 0), crop(bk, 28, 1, 1, 0), crop(r["p_e"], 1, 1), crop(r["p_w"], 1, 1),
                                                  crop(r["p_top"], 28, 1, 1, 0), crop(r["p_bot"], 28, 1, 1, 0))),
        cube_faces([-7, 4.5, -2], [14, 0.5, 0.5], F(crop(fr, 28, 1, 1, 21), crop(bk, 28, 1, 1, 21), crop(r["p_e"], 1, 1, 0, 19), crop(r["p_w"], 1, 1, 0, 19),
                                                   crop(r["p_top"], 28, 1, 1, 0), crop(r["p_bot"], 28, 1, 1, 0))),
        cube_faces([-7, 5, -1.5], [14, 10, 1], F(crop(bk, 28, 20, 1, 1), crop(bk, 28, 20, 1, 1), r["r_e"], r["r_w"], r["r_top"], r["r_bot"])),
    ]
    stand = []
    for i, z in enumerate((-1.5, -1.0, -0.5, 0.0)):                      # top step first; each lower step leans 0.5 further back
        dx = 3 * i
        stand.append(cube_faces([-2, 4 - i, z], [4, 1, 1], F(crop(al, 8, 2, dx, 0), crop(ad, 8, 2, dx, 0), crop(ad, 2, 2, dx, 0), crop(al, 2, 2, dx, 0),
                                                              crop(al, 8, 2, dx, 0), crop(ad, 8, 2, dx, 0))))
    ft = r["foot_top"]                                                   # the foot is three pieces so its corners are rounded
    stand.append(cube_faces([-4, 0.5, -2.5], [8, 0.5, 4], F(crop(al, 16, 1), crop(ad, 16, 1), crop(ad, 8, 1), crop(al, 8, 1), crop(ft, 16, 8, 0, 1), crop(ad, 16, 8))))
    stand.append(cube_faces([-3.5, 0.5, -3], [7, 0.5, 0.5], F(crop(al, 14, 1), crop(ad, 14, 1), crop(ad, 1, 1), crop(al, 1, 1), crop(ft, 14, 1, 1, 9), crop(ad, 14, 1))))
    stand.append(cube_faces([-3.5, 0.5, 1.5], [7, 0.5, 0.5], F(crop(al, 14, 1), crop(ad, 14, 1), crop(ad, 1, 1), crop(al, 1, 1), crop(ft, 14, 1, 1, 0), crop(ad, 14, 1))))
    rb = r["rubber"]
    stand.append(cube_faces([-3.5, 0, -2.5], [7, 0.5, 4], F(crop(rb, 14, 1), crop(rb, 14, 1), crop(rb, 8, 1), crop(rb, 8, 1), crop(rb, 14, 8), crop(rb, 14, 8))))
    kb, kt = r["kb_base"], r["kb_top"]
    desk = [
        cube_faces([-4, 0, -6.5], [8, 0.5, 2.5], F(crop(kb, 16, 1), crop(kb, 16, 1), crop(kb, 5, 1), crop(kb, 5, 1), kt, crop(kb, 16, 5))),
        cube_faces([-6.5, 0, -6], [1.5, 0.5, 2.5], F(crop(kb, 3, 1), crop(kb, 3, 1), crop(kb, 5, 1), crop(kb, 5, 1), r["mouse_top"], crop(kb, 3, 5))),
    ]
    out = {"screen": screen, "stand": stand, "desk": desk}
    if customer:
        cs = r["customer"]
        out["customer"] = [
            cube_faces([-1, 9.5, -0.5], [2, 2, 1.5], F(crop(ad, 4, 4), crop(ad, 4, 4), crop(ad, 3, 4), crop(ad, 3, 4), crop(ad, 4, 3), crop(ad, 4, 3))),
            cube_faces([-5.5, 7.5, 1], [11, 6, 0.5], F(crop(rb, 22, 12), cs, crop(cs, 1, 12), crop(cs, 1, 12), crop(cs, 22, 1), crop(cs, 22, 1))),
        ]
    return out


def write_model(path, ident, r, customer):
    groups = cubes(r, customer)
    bones = [bone("computer", None, (0, 0, 0), None)]
    for name, cs in groups.items():
        bones.append(bone(name, "computer", (0, 0, 0), cs))
    write_geo(path, ident, 64, 64, bones, (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the metal, the keyboard and the mouse
def paint_metal(r, fin):
    alu = fin["alu"]
    al = r["alu_l"]; brushed(al, alu, "alu_l", tone=1); al.hline(0, 0, 19, alu[0]); al.vline(0, 0, 11, alu[0])
    ad = r["alu_d"]; brushed(ad, alu, "alu_d", tone=2); ad.hline(0, 0, 19, alu[1])
    # the foot (16 x 10; the picture top is the back): soft aluminium, lighter at the front, a darker rim at the back, a faint shadow around the neck
    t = r["foot_top"]
    brushed(t, alu, "foot", tone=1)
    vgrad(t, [(0, alu[2]), (0.35, alu[1]), (1, alu[0])])
    t.hline(0, 0, 15, alu[2]); t.hline(9, 0, 15, alu[0]); t.vline(0, 0, 9, alu[0]); t.vline(15, 0, 9, alu[2])
    for x in range(3, 13):
        t.tint(x, 1, alu[3], 0.22); t.tint(x, 4, alu[3], 0.20)
    for y in (2, 3):
        t.tint(3, y, alu[3], 0.2); t.tint(12, y, alu[3], 0.2)
    # the edges of the slab: bright front panel rim, slightly darker back body
    for name, a, b in (("p_e", alu[1], alu[0]), ("p_w", alu[2], alu[1])):
        reg = r[name]; reg.fill(a); reg.vline(0, 0, 19, b)
    r["p_top"].fill(alu[1]); r["p_bot"].fill(alu[3])
    for name, a, b in (("r_e", alu[1], alu[0]), ("r_w", alu[2], alu[1])):
        reg = r[name]; reg.fill(a); reg.vline(0, 0, 19, b); reg.vline(1, 0, 19, a)
    r["r_top"].fill(alu[1]); r["r_top"].hline(0, 0, 27, alu[0]); r["r_top"].hline(1, 0, 27, alu[2])
    r["r_bot"].fill(alu[3]); r["r_bot"].hline(1, 0, 27, alu[3])
    r["rubber"].fill(fin["rubber"]); r["rubber"].hline(0, 0, 15, mix(fin["rubber"], (255, 255, 255), 0.12))


def paint_keyboard(r, fin):
    """The keyboard top (16 x 5; the picture top is the back): three rows of flat white keys and a long space bar on a plain base.
    The mouse top (3 x 5): a white pill with a thin seam."""
    base, key = fin["key_base"], fin["key"]
    kb = r["kb_base"]; kb.fill(base); kb.hline(0, 0, 15, mix(base, (255, 255, 255), 0.35))
    k = r["kb_top"]
    k.fill(base)
    for x in range(1, 15, 2):
        k.px(x, 0, key)                                                  # back row: small keys
    for x in range(2, 15, 2):
        k.px(x, 2, key)                                                  # middle row, offset
    for x in range(1, 4):
        k.px(x, 4, key)                                                  # bottom row: a few modifier keys and the long space bar
    k.rect(5, 4, 10, 4, key)
    for x in range(12, 15):
        k.px(x, 4, key)
    k.hline(1, 0, 15, mix(base, (0, 0, 0), 0.06)); k.hline(3, 0, 15, mix(base, (0, 0, 0), 0.06))
    k.vline(0, 0, 4, mix(base, (255, 255, 255), 0.35)); k.vline(15, 0, 4, mix(base, (0, 0, 0), 0.12))
    m, mc = r["mouse_top"], fin["mouse"]
    m.fill(mc)
    m.vline(0, 0, 4, mix(mc, (255, 255, 255), 0.5)); m.vline(1, 2, 4, mix(mc, (0, 0, 0), 0.2)); m.vline(2, 0, 4, mix(mc, (0, 0, 0), 0.14))
    for x, y in ((0, 0), (2, 0), (0, 4), (2, 4)):                         # softly rounded corners
        m.px(x, y, mix(base, mc, 0.5))


# ---------------------------------------------------------------- front and back of the slab
def paint_front(f, fin, screen):
    """The front of the computer (30 x 22): a thin black bezel, the screen (28 x 16) and a plain chin of four rows.
    `screen(reg, x0, y0, w, h)` paints the desktop.  The four corner texels are never used by the model (the corners are cut)."""
    alu = fin["alu"]
    f.fill(fin["bezel"])
    screen(f, 1, 1, 28, 16)
    # a soft glare across the glass (top left)
    for i in range(7):
        f.tint(10 - i, 1 + i, hx("#ffffff"), 0.10)
    for i in range(4):
        f.tint(15 - i, 1 + i, hx("#ffffff"), 0.06)
    f.px(14, 0, mix(fin["bezel"], (255, 255, 255), 0.16)); f.px(15, 0, mix(fin["bezel"], (255, 255, 255), 0.09))     # the little camera
    # the chin: bright edge, then a soft gradient down to a darker lower edge (plain, nothing printed on it)
    top, bottom = fin["chin"]
    for i in range(4):
        f.hline(18 + i, 0, 29, mix(top, bottom, i / 3))
    f.hline(18, 0, 29, alu[0]); f.hline(21, 0, 29, alu[2])
    f.px(26, 20, fin["led"]); f.tint(25, 20, fin["led"], 0.35); f.tint(27, 20, fin["led"], 0.35)       # a tiny status light
    for x, y in ((0, 0), (29, 0), (0, 21), (29, 21)):
        f.px(x, y, CLEAR)


def paint_back(b, fin):
    """The back of the slab (30 x 22): its outer ring is the rim of the front panel, the middle 28 x 20 is the flat back of the body.
    Plain brushed aluminium with a few tiny ports in the lower left corner (seen from behind)."""
    alu = fin["alu"]
    brushed(b, alu, "back", tone=1)
    vgrad(b, [(0, alu[0]), (0.55, alu[1]), (1, mix(alu[1], alu[2], 0.55))])
    for y in (3, 8, 13, 17):
        b.hline(y, 1, 28, mix(b.get(1, y), alu[0], 0.3))
    b.hline(1, 1, 28, alu[0]); b.vline(1, 1, 20, alu[0]); b.hline(20, 1, 28, alu[3]); b.vline(28, 1, 20, alu[3])
    b.hline(0, 0, 29, alu[1]); b.hline(21, 0, 29, alu[3]); b.vline(0, 0, 21, alu[0]); b.vline(29, 0, 21, alu[2])
    dark = hx("#2a2d35")
    for x in (3, 7):                                                     # two tiny slim ports (USB-C style) and a round headphone socket
        b.hline(17, x, x + 2, dark); b.hline(18, x, x + 2, mix(dark, alu[0], 0.55))
    b.px(11, 17, dark); b.px(12, 17, dark); b.px(11, 18, dark); b.px(12, 18, dark)
    b.hline(18, 11, 12, mix(dark, alu[0], 0.4))
    for x, y in ((0, 0), (29, 0), (0, 21), (29, 21)):
        b.px(x, y, CLEAR)


# ---------------------------------------------------------------- screen pieces shared by both computers
def _stay_blue_or_green(c):
    """Where the blue and the green ribbons blend the result can turn cyan; nudge such a colour to the nearer side (a bluer blue or a greener green)."""
    hh, ss, vv = colorsys.rgb_to_hsv(c[0] / 255, c[1] / 255, c[2] / 255)
    if 0.465 < hh < 0.535 and ss > 0.25:
        hh = 0.46 if hh < 0.5 else 0.54
        return tuple(int(round(v * 255)) for v in colorsys.hsv_to_rgb(hh, ss, vv)) + (255,)
    return c


def wallpaper(reg, x0, y0, w, h, bg, ribbons):
    """A soft abstract colour-wave wallpaper: a diagonal gradient and a few smooth silky ribbons painted back to front.
    bg = [(t, colour)...] (t runs from the top left to the bottom right).
    ribbon = dict(y=middle height, slope, amp, wl (wave length in px), ph (phase), th (half thickness), tw (thickness wobble),
                  cols=[(t, colour)...] (t 0 = upper edge, 1 = lower edge))."""
    for y in range(h):
        for x in range(w):
            t = (x / (w - 1) * 0.55 + y / (h - 1) * 0.45)
            reg.px(x0 + x, y0 + y, lerp_stops(bg, t))
    for rb in ribbons:
        for x in range(w):
            for y in range(h):
                px, py = x + 0.5, y + 0.5
                yc = rb["y"] + rb["slope"] * px + rb["amp"] * math.sin(2 * math.pi * px / rb["wl"] + rb["ph"])
                half = rb["th"] * (1 + rb.get("tw", 0.3) * math.sin(2 * math.pi * px / (rb["wl"] * 1.7) + rb["ph"] * 0.5 + 1.0))
                d = (py - yc) / half
                if abs(d) >= 1.0:
                    continue
                a = min(1.0, (1 - abs(d)) * 2.4)
                col = lerp_stops(rb["cols"], (d + 1) / 2)
                reg.px(x0 + x, y0 + y, _stay_blue_or_green(mix(reg.get(x0 + x, y0 + y), col, a)))


def _stops(cols):
    return [(t, hx(c)) for t, c in cols]


def wave_scene(reg, x0, y0, w, h, dark):
    """The wallpaper both computers use: soft blue, teal and orange ribbons flowing down to the right.
    Light mode is airy (pale sky, silky blues); dark mode is the same picture in deep navy tones."""
    if dark:
        bg = _stops([(0, "#0e1a2f"), (0.6, "#14233c"), (1, "#1f2233")])
        blue_l = _stops([(0, "#2e5ea8"), (0.5, "#21457f"), (1, "#183362")])
        blue = _stops([(0, "#5b9be8"), (0.4, "#2f69c2"), (0.8, "#1f4a92"), (1, "#173a78")])
        teal = _stops([(0, "#6fdcb4"), (0.45, "#27a67e"), (1, "#145e49")])
        org = _stops([(0, "#ffbd7e"), (0.45, "#ee8238"), (1, "#a24f1e")])
    else:
        bg = _stops([(0, "#e2f0fb"), (0.6, "#f1f5f6"), (1, "#fdeedd")])
        blue_l = _stops([(0, "#d4ecfc"), (0.5, "#8cc4f4"), (1, "#5a9ae6")])
        blue = _stops([(0, "#a9d8fa"), (0.4, "#4f98e8"), (0.8, "#2f66c0"), (1, "#234f9c")])
        teal = _stops([(0, "#b4ecd0"), (0.45, "#46c49a"), (1, "#238a68")])
        org = _stops([(0, "#ffe0b2"), (0.45, "#f79c50"), (1, "#e0722e")])
    wallpaper(reg, x0, y0, w, h, bg, [
        dict(y=-1, slope=0.30, amp=1.5, wl=18, ph=0.2, th=2.5, tw=0.3, cols=blue_l),
        dict(y=4, slope=0.30, amp=2.0, wl=24, ph=0.5, th=3.5, tw=0.3, cols=blue),
        dict(y=8, slope=0.28, amp=2.4, wl=20, ph=1.6, th=2.8, tw=0.3, cols=teal),
        dict(y=12.5, slope=0.24, amp=2.0, wl=22, ph=2.8, th=3.0, tw=0.3, cols=org)])


def menu_bar(reg, x0, y0, w, dark):
    """The thin translucent bar at the top of the screen (one row) with menu names on the left and three status marks on the right."""
    for x in range(x0, x0 + w):
        reg.tint(x, y0, hx("#05070b") if dark else hx("#ffffff"), 0.55)
    ink = hx("#e9edf5") if dark else hx("#2c3442")
    dim = hx("#9aa4b8") if dark else hx("#5a6474")
    reg.hline(y0, x0 + 2, x0 + 3, ink)                                    # the bold app name
    for a, b in ((6, 7), (9, 11), (13, 14)):
        reg.hline(y0, x0 + a, x0 + b, dim)
    reg.hline(y0, x0 + w - 11, x0 + w - 10, dim)                          # status: a signal mark, a battery and the time
    reg.hline(y0, x0 + w - 8, x0 + w - 6, dim)
    reg.hline(y0, x0 + w - 4, x0 + w - 2, ink)


def window(reg, x, y, w, h, dark, accent):
    """A small window: a title bar with three traffic-light dots, a sidebar and a few lines of content; a 1 px soft shadow."""
    body = hx("#1f2531") if dark else hx("#fbfcfd")
    bar = hx("#2d3545") if dark else hx("#e9edf2")
    side = hx("#252c3a") if dark else hx("#e8edf4")
    line = hx("#586178") if dark else hx("#b9c1cf")
    for i in range(h):                                                    # shadow below and to the right
        reg.tint(x + w, y + 1 + i, hx("#000000"), 0.22)
    for i in range(w):
        reg.tint(x + 1 + i, y + h, hx("#000000"), 0.28)
    reg.rect(x, y, x + w - 1, y + h - 1, body)
    reg.hline(y, x, x + w - 1, bar)
    for i, c in enumerate(("#ff5f57", "#febc2e", "#28c840")):
        reg.px(x + 1 + i * 2, y, hx(c))
    reg.rect(x, y + 1, x + 2, y + h - 1, side)
    reg.vline(x + 3, y + 1, y + h - 1, mix(body, hx("#000000"), 0.1))
    for i in range(3):                                                    # sidebar items
        reg.hline(y + 2 + i * 2, x + 1, x + 1 + (1 if i == 1 else 0), accent if i == 0 else line)
    return body, line


def dock(reg, cx, y, tiles, gap, pad, dark):
    """A small floating dock: a translucent rounded pill (5 rows) with a row of flat 3 x 3 tiles whose corners are rounded."""
    n = len(tiles)
    w = n * 3 + (n - 1) * gap + 2 * pad
    x0, h = cx - w // 2, 5
    for yy in range(y, y + h):
        for xx in range(x0, x0 + w):
            if (xx in (x0, x0 + w - 1)) and (yy in (y, y + h - 1)):      # the pill's corners stay clear
                continue
            reg.tint(xx, yy, hx("#0a0d13") if dark else hx("#ffffff"), 0.92 if dark else 0.90)
    reg.hline(y, x0 + 1, x0 + w - 2, mix(reg.get(x0 + 1, y), hx("#ffffff"), 0.16 if dark else 0.0))
    tx = x0 + pad
    for c in tiles:
        c = hx(c) if isinstance(c, str) else c
        corners = [(tx, y + 1), (tx + 2, y + 1), (tx, y + 3), (tx + 2, y + 3)]
        under = [reg.get(ex, ey) for ex, ey in corners]
        reg.rect(tx, y + 1, tx + 2, y + 3, c)
        reg.hline(y + 1, tx, tx + 2, mix(c, (255, 255, 255), 0.25))
        reg.hline(y + 3, tx, tx + 2, mix(c, (0, 0, 0), 0.14))
        for (ex, ey), u in zip(corners, under):
            reg.px(ex, ey, mix(u, c, 0.72))
        tx += 3 + gap


# ---------------------------------------------------------------- the dark-mode desktop of the Minigame Computer
GAME_TILES = ["#f2b73a", "#4cc470", "#ea5a52", "#4a8be6"]               # gold, green, red, blue


def dark_screen(reg, x0, y0, w, h):
    """The Minigame Computer's 28 x 16 screen: dark-mode wallpaper, menu bar, a small launcher window and a dock of four game tiles."""
    wave_scene(reg, x0, y0, w, h, True)
    menu_bar(reg, x0, y0, w, dark=True)
    wx, wy = x0 + 2, y0 + 2
    window(reg, wx, wy, 14, 7, True, hx("#f2b73a"))
    # a game banner (gold, sloping to orange), a title and a play button
    for i in range(8):
        reg.vline(wx + 5 + i, wy + 2, wy + 4, mix(hx("#f6c54a"), hx("#e8892a"), i / 7))
    reg.hline(wy + 2, wx + 5, wx + 12, mix(hx("#f6c54a"), hx("#ffffff"), 0.3))
    reg.hline(wy + 3, wx + 6, wx + 9, hx("#fff3cf"))
    reg.rect(wx + 5, wy + 5, wx + 8, wy + 5, hx("#586178")); reg.rect(wx + 10, wy + 5, wx + 12, wy + 5, hx("#4cc470"))
    reg.hline(wy + 6, wx + 5, wx + 10, hx("#3a4358"))
    dock(reg, x0 + w // 2, y0 + h - 6, GAME_TILES, 2, 1, True)
    for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):         # round the corners of the glass
        reg.px(x0 + x, y0 + y, mix(reg.get(x0 + x, y0 + y), hx("#0b0c10"), 0.6))


def customer_panel(c):
    """The customer panel (22 x 12): a graphite rim, a clean dark face and two flat rounded buttons: gold Join and green Watch."""
    c.fill(hx("#14161c"))
    c.hline(0, 0, 21, hx("#3a404e")); c.vline(0, 0, 11, hx("#2a2f3b"))
    vgrad(c, [(0, hx("#1f2430")), (1, hx("#12151c"))], 1, 1, 20, 10)
    c.hline(2, 8, 13, hx("#697187"))                                      # a short title line
    for x, base, hi, lo, label in ((2, "#f0b429", "#ffd96b", "#c98a14", (2, 5)), (12, "#38c172", "#7ae3a6", "#1f8a50", (1, 6))):
        b, h_, l_ = hx(base), hx(hi), hx(lo)
        c.rect(x, 4, x + 7, 8, b)
        c.hline(4, x, x + 7, h_); c.hline(8, x, x + 7, l_)
        for cx, cy in ((x, 4), (x + 7, 4), (x, 8), (x + 7, 8)):          # round the corners
            c.px(cx, cy, mix(hx("#171a22"), b, 0.4))
        c.hline(6, x + label[0], x + label[1], hx("#fffdf2"))             # a white label bar: a short word (Join) and a longer one (Watch)


# ---------------------------------------------------------------- the texture
def paint(path):
    cv, r = layout(True)
    fin = FINISHES["blue"]
    paint_metal(r, fin)
    paint_keyboard(r, fin)
    paint_front(r["front"], fin, dark_screen)
    paint_back(r["back"], fin)
    customer_panel(r["customer"])
    cv.save(path)
    write_model(MODEL, "geometry.galaxysmp_computer", r, True)
    print("drew", path)


if __name__ == "__main__":
    paint(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
