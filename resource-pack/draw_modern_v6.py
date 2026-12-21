# The modern (app-style) menu look, 2.115: crisp rounded windows, row buttons, the gradient button, the close button and
# the flat menu icons. Every texture is drawn at 4x and marked with "base_size" so Minecraft shows it at its normal size
# with smooth edges instead of pixel corners.
#   textures/ui/gsmp_m_window.png         the menu window (dark, rounded, a faint edge)
#   textures/ui/gsmp_m_fill.png           (empty: the window texture already has its fill)
#   textures/ui/gsmp_m_row[_hover|_pressed].png      a menu row: rounded card with a chevron on the right
#   textures/ui/gsmp_m_primary[_hover|_pressed].png  the gradient button (Submit)
#   textures/ui/close_button_<state>.png  the round close button (replaces Minecraft's)
#   textures/ui/gsmp_mi_<name>.png        menu icons: a white line icon on a coloured rounded square
# Line icons: Lucide (ISC licence, icons_src/LICENSE.txt). Needs Pillow and cairosvg. Safe to run again.
import io
import json
import os

import cairosvg
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "src", "textures", "ui")
SRC = os.path.join(HERE, "icons_src")
X = 3          # texture pixels per UI unit (about what a phone or PC shows, so the edges stay smooth without filtering)
SS = 4         # extra supersampling while drawing


def save(name, img, base, nine=None):
    img.save(os.path.join(OUT, name + ".png"))
    meta = {"base_size": list(base)}
    if nine is not None:
        meta["nineslice_size"] = nine
    with open(os.path.join(OUT, name + ".json"), "w") as f:
        json.dump(meta, f)


def rounded(w, h, r, fill, edge=None, edge_w=0.5, grad=None):
    """A rounded rectangle w x h UI units (radius r), drawn smooth. grad = (left colour, right colour)."""
    k = X * SS
    W, H = w * k, h * k
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius=r * k, fill=255)
    if grad:
        a, b = grad
        band = Image.new("RGBA", (W, 1))
        for x in range(W):
            t = x / max(1, W - 1)
            band.putpixel((x, 0), tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(4)))
        body = band.resize((W, H))
    else:
        body = Image.new("RGBA", (W, H), fill)
    img.paste(body, (0, 0), mask)
    if edge:
        e = round(edge_w * k)
        ring = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(ring)
        d.rounded_rectangle((0, 0, W - 1, H - 1), radius=r * k, fill=255)
        d.rounded_rectangle((e, e, W - 1 - e, H - 1 - e), radius=max(0, r * k - e), fill=0)
        img.paste(Image.new("RGBA", (W, H), edge), (0, 0), ring)
    return img.resize((w * X, h * X), Image.LANCZOS)


def glyph(name, px, colour=(255, 255, 255, 255), stroke=2.0):
    svg = open(os.path.join(SRC, name + ".svg")).read().replace('stroke-width="2"', f'stroke-width="{stroke}"')
    svg = svg.replace("currentColor", "#%02x%02x%02x" % colour[:3])
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=px, output_height=px)
    g = Image.open(io.BytesIO(png)).convert("RGBA")
    if colour[3] != 255:
        g.putalpha(g.getchannel("A").point(lambda v: v * colour[3] // 255))
    return g


def row(state):
    w, h = 48, 24
    fill = {"": (255, 255, 255, 14), "hover": (99, 102, 241, 46), "pressed": (99, 102, 241, 72)}[state]
    edge = {"": (255, 255, 255, 14), "hover": (129, 140, 248, 140), "pressed": (129, 140, 248, 170)}[state]
    img = rounded(w, h, 8, fill, edge)
    chev = glyph("chevron-right", 9 * X, (165, 172, 196, 255) if state else (110, 118, 142, 255), 2.2)
    img.alpha_composite(chev, ((w - 15) * X, (h * X - chev.height) // 2))
    # left, top, right, bottom: the chevron stays in the right part, which never stretches
    save("gsmp_m_row" + (f"_{state}" if state else ""), img, (w, h), [10, 10, 20, 10])


def main():
    os.makedirs(OUT, exist_ok=True)
    save("gsmp_m_window", rounded(32, 32, 10, (14, 16, 26, 244), (255, 255, 255, 22)), (32, 32), 11)
    save("gsmp_m_fill", Image.new("RGBA", (4, 4), (0, 0, 0, 0)), (1, 1))
    for s in ("", "hover", "pressed"):
        row(s)
    grads = {"": ((99, 102, 241, 255), (168, 85, 247, 255)), "hover": ((118, 121, 250, 255), (184, 108, 250, 255)),
             "pressed": ((79, 82, 214, 255), (142, 63, 222, 255))}
    for s, g in grads.items():
        save("gsmp_m_primary" + (f"_{s}" if s else ""), rounded(32, 24, 9, None, grad=g), (32, 24), 10)
    # the close button, everywhere (these replace Minecraft's own close button textures): a round slate button with an X
    for state, fill in (("default", (51, 65, 85, 235)), ("hover", (99, 102, 241, 255)), ("pressed", (79, 70, 229, 255))):
        close = rounded(15, 15, 7.5, fill)
        x = glyph("x", 8 * X, (255, 255, 255, 255), 2.6)
        close.alpha_composite(x, ((15 * X - x.width) // 2, (15 * X - x.height) // 2))
        save("close_button_" + state, close, (15, 15))
    # the join screens' own buttons, cards and tiles: same sizes and slices as before, now smooth and flat
    glass = {"": ((255, 255, 255, 20), (255, 255, 255, 34)), "_hover": ((99, 102, 241, 80), (129, 140, 248, 210)),
             "_pressed": ((79, 70, 229, 120), (129, 140, 248, 170)), "_on": ((99, 102, 241, 130), (165, 180, 252, 230))}
    for suf, (fill, edge) in glass.items():
        save("gsmp_button" + suf, rounded(32, 16, 4, fill, edge), (32, 16), 4)
    for name, g in (("gsmp_button_green", ((16, 185, 129, 255), (5, 150, 105, 255))),
                    ("gsmp_button_green_hover", ((52, 211, 153, 255), (16, 185, 129, 255))),
                    ("gsmp_button_green_pressed", ((5, 150, 105, 255), (4, 120, 87, 255))),
                    ("gsmp_button_primary", grads[""]), ("gsmp_button_primary_hover", grads["hover"]),
                    ("gsmp_button_primary_pressed", grads["pressed"])):
        save(name, rounded(32, 16, 4, None, grad=g), (32, 16), 4)
    cards = {"": ((18, 21, 34, 225), (255, 255, 255, 26)), "_hover": ((40, 42, 90, 235), (129, 140, 248, 210)),
             "_pressed": ((30, 30, 70, 245), (129, 140, 248, 170))}
    for suf, (fill, edge) in cards.items():
        save("gsmp_card" + suf, rounded(24, 24, 6, fill, edge), (24, 24), 6)
        save("gsmp_tile" + suf, rounded(24, 24, 5, fill, edge), (24, 24), 5)
    save("gsmp_m_tile", rounded(32, 32, 9, (51, 65, 85, 255)), (32, 32))   # behind a Minecraft item picture in a row
    save("gsmp_dialog", rounded(32, 32, 7, (14, 16, 26, 244), (255, 255, 255, 22)), (32, 32), 7)
    wordmark()
    for name, (icon, colour) in ICONS.items():
        tile = rounded(32, 32, 9, colour + (255,))
        g = glyph(icon, 18 * X, (255, 255, 255, 255), 2.1)
        tile.alpha_composite(g, ((32 * X - g.width) // 2, (32 * X - g.height) // 2))
        save("gsmp_mi_" + name, tile, (32, 32))
    print(f"modern textures written ({len(ICONS)} icons)")


def wordmark():
    """textures/ui/galaxysmp_logo.png: "GalaxySMP" in a clean bold sans with the indigo-violet-pink gradient (was pixel art)."""
    from PIL import ImageFont
    font = ImageFont.truetype(os.path.join(HERE, "fonts", "Inter-Bold.otf"), 200)
    text = "GalaxySMP"
    l, t, r, b = font.getbbox(text)
    pad = 24
    w, h = r - l + pad * 2, b - t + pad * 2
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).text((pad - l, pad - t), text, font=font, fill=255)
    band = Image.new("RGBA", (w, 1))
    stops = [(0, (129, 140, 248)), (0.55, (168, 85, 247)), (1, (236, 72, 153))]
    for x in range(w):
        u = x / (w - 1)
        for (a, ca), (b2, cb) in zip(stops, stops[1:]):
            if a <= u <= b2:
                k = (u - a) / (b2 - a)
                band.putpixel((x, 0), tuple(round(ca[i] + (cb[i] - ca[i]) * k) for i in range(3)) + (255,))
                break
    body = band.resize((w, h))
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.paste(Image.new("RGBA", (w, h), (8, 6, 24, 150)), (0, 6), mask)
    from PIL import ImageFilter
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(8)))
    out.paste(body, (0, 0), mask)
    out = out.resize((w // 2, h // 2), Image.LANCZOS)
    out.save(os.path.join(OUT, "galaxysmp_logo.png"))


VIOLET, AMBER, INDIGO, SKY, EMERALD, RED, PINK, SLATE, TEAL, ORANGE = (
    (139, 92, 246), (245, 158, 11), (99, 102, 241), (14, 165, 233), (16, 185, 129), (239, 68, 68), (236, 72, 153), (71, 85, 105),
    (20, 184, 166), (249, 115, 22))
# the menu icons (gsmp_mi_<name>): Lucide icon, colour
ICONS = {
    "users": ("users", VIOLET), "coins": ("coins", AMBER), "warning": ("shield", RED), "trophy": ("trophy", AMBER),
    "back": ("chevron-left", SLATE), "next": ("arrow-right", INDIGO), "edit": ("file-pen-line", SKY), "watch": ("eye", SKY),
    "close": ("x", SLATE), "send": ("send", INDIGO), "check": ("check", EMERALD), "add": ("plus", INDIGO), "skins": ("palette", PINK),
    "gift": ("gift", AMBER), "home": ("house", SKY), "move": ("move", SLATE), "star": ("star", AMBER), "trash": ("trash", RED),
    "warp": ("map-pin", VIOLET), "build": ("hammer", ORANGE), "guide": ("book-open", INDIGO), "party": ("sparkles", PINK),
    "write": ("file-pen-line", INDIGO), "crown": ("crown", AMBER), "try": ("play", EMERALD), "tip": ("lightbulb", SKY),
    "items": ("package", SLATE), "invite": ("user-plus", VIOLET), "lock": ("lock", SLATE), "unlock": ("lock-open", EMERALD),
    "search": ("search", SKY), "shield": ("shield-check", TEAL), "mail": ("mail", PINK), "unmute": ("volume-2", EMERALD),
    "mute": ("volume-x", ORANGE), "games": ("gamepad-2", EMERALD), "refresh": ("rotate-ccw", SKY), "settings": ("settings", SLATE),
    "store": ("store", EMERALD), "sword": ("sword", RED), "timer": ("timer", AMBER), "up": ("arrow-up", INDIGO), "map": ("map", TEAL),
    "business": ("briefcase", EMERALD), "dot": ("circle-dot", SLATE),
    # things that used to show a Minecraft item
    "pickaxe": ("pickaxe", SKY), "axe": ("axe", ORANGE), "wheat": ("wheat", AMBER), "shovel": ("shovel", ORANGE),
    "bricks": ("brick-wall", RED), "bed": ("bed", RED), "menu": ("layout-grid", INDIGO), "zoomout": ("zoom-out", TEAL),
    "bird": ("bird", SKY), "cookie": ("cookie", AMBER), "fish": ("fish", VIOLET), "rabbit": ("rabbit", ORANGE),
    "leaf": ("leaf", EMERALD), "tag": ("tag", SKY), "sprout": ("sprout", EMERALD), "baby": ("baby", PINK),
    "follow": ("footprints", VIOLET), "heart": ("heart", RED), "flame": ("flame", ORANGE), "soul": ("flame", TEAL),
    "music": ("disc-3", VIOLET), "flower": ("flower", PINK), "orbit": ("orbit", INDIGO), "fireworks": ("party-popper", PINK),
    "swords": ("swords", RED), "potion": ("flask-conical", PINK), "target": ("target", ORANGE), "fist": ("hand-fist", AMBER),
    "blocks": ("blocks", SKY), "gem": ("gem", SKY), "castle": ("castle", SLATE), "apple": ("apple", RED),
    "library": ("library", INDIGO), "door": ("door-open", ORANGE), "trees": ("trees", EMERALD),
}

if __name__ == "__main__":
    main()
