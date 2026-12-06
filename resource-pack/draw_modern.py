# The GalaxySMP menu look ("Voxel Nebula"): chunky bevelled space-glass. Every box has a dark navy outline, a bright
# top-left rim, a darker bottom-right shade and (on the big panels) a little gem in each corner. Hover and selected
# states light up with the brand gradient (cyan -> blue -> violet).
# Writes the shared button / card / panel / tile / dialog textures into src/textures/ui/ (all nine-sliced: the
# corners and edges stay sharp, only the middle stretches, so the geometry of each .json is unchanged).
# This is the one place that draws them (draw_menu.py and draw_title.py no longer touch these files).
# Usage: python3 draw_modern.py [src/textures/ui]
import json, os, sys
from PIL import Image
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui")


# The buttons were always slightly see-through (the menu wallpaper shows faintly through them); keep that. The
# outer outline stays solid so the edge is crisp, everything inside gets the old strength of each button.
GLASS = {"gsmp_button": 215, "gsmp_button_hover": 235, "gsmp_button_pressed": 240, "gsmp_button_on": 240,
         "gsmp_button_primary": 245, "gsmp_button_primary_hover": 250, "gsmp_button_primary_pressed": 250,
         "gsmp_button_green": 245, "gsmp_button_green_hover": 245, "gsmp_button_green_pressed": 245,
         "gsmp_button_exit": 220, "gsmp_button_exit_hover": 235}


def glassy(im, a):
    px, out = im.load(), im.copy()
    po = out.load()
    for y in range(im.height):
        for x in range(im.width):
            edge = any(not (0 <= x + dx < im.width and 0 <= y + dy < im.height) or px[x + dx, y + dy][3] == 0
                       for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if px[x, y][3] and not edge:
                po[x, y] = px[x, y][:3] + (a,)
    return out


def save(name, im, nine):
    if name in GLASS:
        im = glassy(im, GLASS[name])
    im.save(os.path.join(OUT, name + ".png"))
    json.dump({"nineslice_size": nine, "base_size": list(im.size)}, open(os.path.join(OUT, name + ".json"), "w"))


def solid(c, a=255):
    """A ring that is one colour on every side."""
    c = rgba(c, a)
    return (c, c, c)


def vfade(top, bottom, h, a=255):
    """Fill colour that goes from `top` to `bottom` down the box."""
    return lambda x, y: rgba(lerp(top, bottom, y / max(1, h - 1)), a)


OUTLINE = solid(NAVY_0)

# ------------------------------------------------------------------ buttons (32 x 16, border 4, corner cut 4)
W, H = 32, 16


def button(rings, fill, studs=None):
    return bevel_box(W, H, 4, rings, fill, studs)


across = lambda x, y: brand(x / (W - 1))                       # the gradient left to right

# glass button: dark violet-navy block, blue-lilac rim on top/left, deep shade on bottom/right
tinted = lambda top, bottom, k: (lambda x, y: rgba(lerp(lerp(top, bottom, y / (H - 1)), across(x, y), k)))   # k = how much brand colour
save("gsmp_button", button([OUTLINE, ((92, 116, 222, 255), (50, 64, 150, 255), (28, 22, 96, 255)),
                            ((44, 58, 138, 255), (28, 38, 100, 255), (36, 24, 104, 255))],
                           tinted((26, 34, 92), (14, 18, 54), 0.1)), 4)
# hover: the rim lights up in the brand gradient
glow = lambda k: (lambda x, y: rgba(lerp(across(x, y), WHITE, k)))
save("gsmp_button_hover", button([solid(NAVY_0), (glow(0.62), glow(0.2), lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.55))),
                                  (lambda x, y: rgba(lerp(across(x, y), NAVY_2, 0.4)), lambda x, y: rgba(lerp(across(x, y), NAVY_2, 0.62)),
                                   lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.75)))],
                                 vfade((40, 58, 146), (26, 36, 100), H)), 4)
# pressed: the block is pushed in (light and shade swap), darker, with a blue rim
save("gsmp_button_pressed", button([solid(NAVY_0), ((10, 12, 40, 255), (30, 52, 150, 255), (86, 128, 255, 255)),
                                    ((8, 10, 34, 255), (14, 20, 64, 255), (36, 56, 150, 255))],
                                   vfade((8, 10, 32), (12, 16, 46), H)), 4)
# selected (a tab or toggle that is on): the gradient fills the whole block, with a white rim
tint = lambda k: (lambda x, y: rgba(lerp(lerp(across(x, y), NAVY_1, 0.38), WHITE, k) if k >= 0 else lerp(lerp(across(x, y), NAVY_1, 0.38), NAVY_0, -k)))
save("gsmp_button_on", button([solid(NAVY_0), (lambda x, y: rgba(lerp(across(x, y), WHITE, 0.8)), tint(0.35), tint(-0.45)),
                               (tint(0.22), tint(0.08), tint(-0.3))],
                              lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.38 + 0.22 * y / (H - 1)))), 4)

# red "leave" button: ruby block with a pink rim
RUBY = RAMPS["red"]
save("gsmp_button_exit", button([OUTLINE, (rgba(lerp(PINK, RUBY[0], .2)), rgba(lerp(RUBY[2], PINK, .15)), rgba(RUBY[3])),
                                 (rgba(RUBY[2]), rgba(RUBY[3]), rgba(RUBY[4]))],
                                vfade((120, 28, 62), (74, 16, 48), H)), 4)
save("gsmp_button_exit_hover", button([OUTLINE, (rgba(WHITE), rgba(PINK), rgba(RUBY[2])),
                                       (rgba(RUBY[1]), rgba(RUBY[2]), rgba(RUBY[3]))],
                                      vfade((196, 52, 100), (136, 30, 78), H)), 4)

# the main button (Play, Continue...): the GalaxySMP gradient, lit from the top-left
def primary(light, vshade, rimk):
    body = lambda x, y: rgba(lerp(lerp(across(x, y), NAVY_1, vshade * y / (H - 1)), WHITE, light))
    return button([OUTLINE,
                   (lambda x, y: rgba(lerp(across(x, y), WHITE, rimk)), lambda x, y: rgba(lerp(across(x, y), WHITE, rimk * 0.35)),
                    lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.55))),
                   (lambda x, y: rgba(lerp(across(x, y), WHITE, rimk * 0.4)), body,
                    lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.35)))], body)


save("gsmp_button_primary", primary(0.0, 0.45, 0.8), 4)
save("gsmp_button_primary_hover", primary(0.2, 0.3, 1.0), 4)
pp = bevel_box(W, H, 4, [OUTLINE, ((14, 20, 60, 255), lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.55)), lambda x, y: rgba(lerp(across(x, y), WHITE, 0.45))),
                         ((10, 14, 44, 255), lambda x, y: rgba(lerp(across(x, y), NAVY_0, 0.55)), lambda x, y: rgba(lerp(across(x, y), NAVY_1, 0.3)))],
               lambda x, y: rgba(lerp(across(x, y), NAVY_0, 0.55)))
save("gsmp_button_primary_pressed", pp, 4)

# the green "go" button (Join, Teleport...): emerald block with a mint rim
G = RAMPS["green"]
gfill = lambda k: (lambda x, y: rgba(lerp(lerp(G[2], G[3], (x / (W - 1)) * 0.8 + y / (H - 1) * 0.25), (255, 255, 255) if k > 0 else NAVY_0, abs(k))))
save("gsmp_button_green", button([OUTLINE, (rgba(G[0]), rgba(G[1]), rgba(G[3])), (rgba(G[1]), gfill(0), rgba(G[3]))], gfill(0)), 4)
save("gsmp_button_green_hover", button([OUTLINE, (rgba(WHITE), rgba(G[0]), rgba(G[2])), (rgba(G[0]), gfill(0.14), rgba(G[2]))], gfill(0.14)), 4)
save("gsmp_button_green_pressed", button([OUTLINE, (rgba(G[4]), rgba(G[3]), rgba(G[1])), (rgba(G[4]), gfill(-0.4), rgba(G[2]))], gfill(-0.4)), 4)

# ------------------------------------------------------------------ cards (24 x 24, border 6) and the big panel (96 x 128, border 6)
def card_like(w, h, r, nine, top, bot, a, edge_light, edge_mid, edge_shade, inner, rim=None, studs=None):
    rings = [rim or OUTLINE, (edge_light, edge_mid, edge_shade), inner]
    return bevel_box(w, h, r, rings, vfade(top, bot, h, a), studs)


# list cards (server list rows etc.)
save("gsmp_card", card_like(24, 24, 4, 6, (16, 22, 58), (10, 14, 40), 214, (72, 92, 190, 255), (40, 52, 128, 255), (18, 24, 70, 255),
                            ((30, 40, 100, 255), (20, 28, 78, 255), (12, 16, 50, 255))), 6)
hov_edge = lambda k: (lambda x, y: rgba(lerp(brand(x / 23), WHITE, k)))
save("gsmp_card_hover", card_like(24, 24, 4, 6, (34, 50, 124), (22, 32, 90), 230, hov_edge(0.65), hov_edge(0.15),
                                  lambda x, y: rgba(lerp(brand(x / 23), NAVY_1, 0.6)),
                                  ((60, 90, 200, 255), (40, 58, 140, 255), (22, 32, 90, 255)), rim=solid(NAVY_0)), 6)
save("gsmp_card_pressed", card_like(24, 24, 4, 6, (8, 10, 30), (10, 14, 40), 240, (10, 12, 40, 255), (40, 70, 190, 255), (86, 128, 255, 255),
                                    ((6, 8, 26, 255), (12, 16, 50, 255), (30, 48, 130, 255))), 6)
# the big menu panel: outline, bevel, a dark gap, a thin brand-gradient line, and a gem in every corner
accent = lambda k: (lambda x, y: rgba(lerp(brand(x / 95), NAVY_1, k), 150))
save("gsmp_panel", bevel_box(96, 128, 5, [OUTLINE, ((84, 106, 214, 255), (44, 56, 138, 255), (18, 24, 70, 255)),
                                          ((20, 26, 76, 255), (14, 18, 54, 255), (8, 10, 34, 255)), (accent(0.1), accent(0.35), accent(0.55))],
                             vfade((18, 24, 62), (8, 11, 32), 128, 232), studs=(2, lambda x, y: rgba(lerp(brand(x / 95), WHITE, 0.55)), lambda x, y: rgba(brand(x / 95)))), 6)

# ------------------------------------------------------------------ plain pop-up forms
# the window (border 7) and the darker content area inside it (border 4)
save("gsmp_dialog", card_like(32, 32, 5, 7, (24, 32, 80), (12, 16, 42), 244, (100, 122, 230, 255), (52, 66, 156, 255), (20, 26, 78, 255),
                              ((40, 54, 128, 255), (26, 36, 94, 255), (14, 18, 56, 255)), studs=(3, lambda x, y: rgba(lerp(brand(x / 31), WHITE, 0.55)), lambda x, y: rgba(brand(x / 31)))), 7)
save("gsmp_dialog_fill", bevel_box(16, 16, 3, [((4, 6, 26, 90), (4, 6, 26, 90), (80, 100, 220, 70))], lambda x, y: (4, 6, 26, 150)), 4)

# ------------------------------------------------------------------ live info tiles on the Main Menu (24 x 24, border 5)
save("gsmp_tile", card_like(24, 24, 4, 5, (14, 20, 52), (9, 13, 38), 214, (72, 92, 190, 255), (40, 52, 128, 255), (18, 24, 70, 255),
                            ((28, 38, 96, 255), (18, 26, 74, 255), (12, 16, 50, 255))), 5)
save("gsmp_tile_hover", card_like(24, 24, 4, 5, (34, 50, 124), (22, 32, 90), 230, hov_edge(0.65), hov_edge(0.15),
                                  lambda x, y: rgba(lerp(brand(x / 23), NAVY_1, 0.6)),
                                  ((60, 90, 200, 255), (40, 58, 140, 255), (22, 32, 90, 255)), rim=solid(NAVY_0)), 5)
save("gsmp_tile_pressed", card_like(24, 24, 4, 5, (8, 10, 30), (10, 14, 40), 240, (10, 12, 40, 255), (40, 70, 190, 255), (86, 128, 255, 255),
                                    ((6, 8, 26, 255), (12, 16, 50, 255), (30, 48, 130, 255))), 5)

# the small info box (help / goodbye): violet rim (border 4)
save("gsmp_box", bevel_box(48, 32, 4, [OUTLINE, ((190, 160, 255, 255), (130, 90, 235, 255), (70, 44, 160, 255)),
                                       ((70, 50, 150, 255), (44, 32, 110, 255), (24, 18, 70, 255))],
                           vfade((18, 14, 48), (10, 12, 36), 32, 244)), 4)

# the action bar and item-name pill above the hotbar (Minecraft's "hud_tip_text_background")
save("hud_tip_text_background", bevel_box(16, 12, 3, [OUTLINE, ((110, 140, 255, 255), (64, 88, 200, 255), (30, 40, 110, 255))],
                                          vfade((16, 22, 60), (8, 12, 36), 12, 255)), 4)

# ------------------------------------------------------------------ soft shades and lines (smooth on purpose: they stretch)
# a dark shade behind the menu (left to right) and along the bottom, so text reads well on any wallpaper
sh = Image.new("RGBA", (64, 4), (0, 0, 0, 0))
for x in range(64):
    t = x / 63
    for y in range(4):
        sh.putpixel((x, y), (4, 6, 26, round(150 * (1 - t) ** 1.6)))
sh.save(os.path.join(OUT, "gsmp_shade_left.png"))
sb = Image.new("RGBA", (4, 32), (0, 0, 0, 0))
for y in range(32):
    for x in range(4):
        sb.putpixel((x, y), (4, 6, 26, round(170 * (y / 31) ** 1.8)))
sb.save(os.path.join(OUT, "gsmp_shade_bottom.png"))

# the accent line under the splash text: the brand gradient that fades in and out at both ends
ln = Image.new("RGBA", (64, 1), (0, 0, 0, 0))
for x in range(64):
    t = x / 63
    ln.putpixel((x, 0), brand(t) + (round(255 * min(1, 4 * t, 4 * (1 - t))),))
ln.save(os.path.join(OUT, "gsmp_accent_line.png"))
print("menu textures written")
