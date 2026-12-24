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


# the GalaxySMP website's colours (public/css/style.css): navy surfaces, one brand blue
BG = (16, 19, 42)            # --bg-raised #10132a
SURFACE = (21, 25, 51)       # --surface #151933
SURFACE2 = (27, 32, 64)      # --surface-2 #1b2040
BORDER = (37, 43, 77)        # --border #252b4d
BORDER2 = (51, 58, 102)      # --border-strong #333a66
ACCENT = (36, 87, 235)       # --accent #2457eb
ACCENT_HOVER = (53, 103, 242)
ACCENT_PRESS = (29, 70, 204)
TEXT3 = (129, 134, 173)      # --text-3
ICON_INK = (196, 208, 255)   # the icon lines: a soft blue-white
DANGER_INK = (240, 86, 111)  # --bad


def row(state):
    w, h = 48, 37   # as tall as a menu row, so the chevron is never stretched
    fill = {"": SURFACE + (240,), "hover": (30, 40, 92, 245), "pressed": (26, 34, 80, 250)}[state]
    edge = {"": BORDER + (255,), "hover": ACCENT_HOVER + (255,), "pressed": ACCENT + (255,)}[state]
    img = rounded(w, h, 6, fill, edge)
    chev = glyph("chevron-right", 9 * X, TEXT3 + (255,) if not state else (170, 185, 240, 255), 2.2)
    img.alpha_composite(chev, ((w - 15) * X, (h * X - chev.height) // 2))
    # left, top, right, bottom: the chevron stays in the right part, which never stretches
    save("gsmp_m_row" + (f"_{state}" if state else ""), img, (w, h), [8, 8, 20, 8])


def main():
    os.makedirs(OUT, exist_ok=True)
    save("gsmp_m_window", rounded(32, 32, 8, BG + (246,), BORDER2 + (255,)), (32, 32), 9)
    save("gsmp_m_fill", Image.new("RGBA", (4, 4), (0, 0, 0, 0)), (1, 1))
    for s in ("", "hover", "pressed"):
        row(s)
    solid = {"": ACCENT, "hover": ACCENT_HOVER, "pressed": ACCENT_PRESS}
    for s, c in solid.items():
        save("gsmp_m_primary" + (f"_{s}" if s else ""), rounded(32, 24, 6, c + (255,)), (32, 24), 8)
    # the close button, everywhere (these replace Minecraft's own close button textures): a quiet round button with an X
    for state, fill in (("default", SURFACE2 + (240,)), ("hover", ACCENT_HOVER + (255,)), ("pressed", ACCENT_PRESS + (255,))):
        close = rounded(15, 15, 7.5, fill, None if state != "default" else BORDER2 + (255,))
        x = glyph("x", 8 * X, (233, 235, 248, 255), 2.4)
        close.alpha_composite(x, ((15 * X - x.width) // 2, (15 * X - x.height) // 2))
        save("close_button_" + state, close, (15, 15))
    # the join screens' own buttons, cards and tiles: same sizes and slices as before, in the website's colours
    glass = {"": (SURFACE + (225,), BORDER2 + (255,)), "_hover": ((30, 40, 92, 240), ACCENT_HOVER + (255,)),
             "_pressed": ((26, 34, 80, 245), ACCENT + (255,)), "_on": (ACCENT + (235,), ACCENT_HOVER + (255,))}
    for suf, (fill, edge) in glass.items():
        save("gsmp_button" + suf, rounded(32, 16, 4, fill, edge), (32, 16), 4)
    for name, c in (("gsmp_button_green", ACCENT), ("gsmp_button_green_hover", ACCENT_HOVER), ("gsmp_button_green_pressed", ACCENT_PRESS),
                    ("gsmp_button_primary", ACCENT), ("gsmp_button_primary_hover", ACCENT_HOVER), ("gsmp_button_primary_pressed", ACCENT_PRESS)):
        save(name, rounded(32, 16, 4, c + (255,)), (32, 16), 4)
    cards = {"": (SURFACE + (230,), BORDER + (255,)), "_hover": ((30, 40, 92, 240), ACCENT_HOVER + (255,)),
             "_pressed": ((26, 34, 80, 245), ACCENT + (255,))}
    for suf, (fill, edge) in cards.items():
        save("gsmp_card" + suf, rounded(24, 24, 5, fill, edge), (24, 24), 6)
        save("gsmp_tile" + suf, rounded(24, 24, 4, fill, edge), (24, 24), 5)
    save("gsmp_m_tile", rounded(32, 32, 7, SURFACE2 + (255,), BORDER + (255,)), (32, 32))   # behind a Minecraft item picture in a row
    save("gsmp_dialog", rounded(32, 32, 7, BG + (246,), BORDER2 + (255,)), (32, 32), 7)
    # icons: one calm style (a navy tile with a soft blue-white line icon); only destructive ones are red
    for name, (icon, _colour) in ICONS.items():
        tile = rounded(32, 32, 7, SURFACE2 + (255,), BORDER + (255,))
        ink = DANGER_INK if name in ("trash", "warning") else ICON_INK
        g = glyph(icon, 17 * X, ink + (255,), 2.0)
        tile.alpha_composite(g, ((32 * X - g.width) // 2, (32 * X - g.height) // 2))
        save("gsmp_mi_" + name, tile, (32, 32))
    # plain white glyphs for the Main Menu's own buttons (gsmp_mg_<name>)
    for name, icon in GLYPHS.items():
        g = glyph(icon, 16 * X, (233, 235, 248, 255), 2.0)
        save("gsmp_mg_" + name, g, (16, 16))
    draw_apps()
    print(f"modern textures written ({len(ICONS)} icons)")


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
    "snowflake": ("snowflake", SKY), "calendar": ("calendar-days", AMBER),
    "car": ("car", SKY), "license": ("id-card", SKY), "key": ("key", AMBER), "fuel": ("fuel", AMBER),
    "gavel": ("hammer", AMBER),
    "plane": ("plane", SKY), "wrench": ("wrench", SLATE), "truck": ("truck", AMBER), "box": ("package", AMBER),
    "shirt": ("shirt", PINK),
    # the phone and its apps
    "phone": ("smartphone", INDIGO), "chat": ("message-circle", VIOLET), "wallet": ("wallet", TEAL), "camera": ("camera", PINK),
    "notes": ("notebook-pen", AMBER), "image": ("image", SKY),
}

# 2.188 / 2.189: the phone and its apps, drawn like the real apps (bank.galaxymc.us, biz.galaxymc.us, galaxymc.us).
# ui_forms_phone.py lays them out; ui.py APPS picks the app. Three looks ("themes"):
#   bank  the Galaxy Bank app: deep navy with a soft blue glow at the top, navy cards, a blue balance card,
#         round quick actions, a blue sign-in style button
#   biz   the Galaxy Business app: near-black charcoal, charcoal cards, pink accents, a white pill button
#   site  everything else (Community, Government, GPS, Delivery, Camera, Notes): the website's navy and #2457eb
# Textures: gsmp_app_<theme>_win (the whole phone: bezel + background), gsmp_ap_<theme>_<part> (cards in three
# pieces so a card can hold any number of lines, buttons, tabs), gsmp_ag_<glyph> (white line glyphs, tinted in the
# UI) and gsmp_app_<app>_tile (home screen icons: the real app icons where an app has one).
APP_THEMES = {
    "bank": dict(top=(26, 40, 92), bg=(11, 14, 26), card=(22, 27, 54), edge=(40, 48, 92), hero=((40, 56, 132), (24, 30, 70)),
                 hero_edge=(62, 76, 150), accent=(79, 107, 255), quick=(30, 44, 118), tab_on=(30, 40, 96),
                 primary=((61, 170, 244), (33, 73, 221)), hover=(34, 40, 78)),
    "biz": dict(top=(14, 13, 22), bg=(14, 13, 22), card=(23, 22, 33), edge=(43, 42, 58), hero=((23, 22, 33), (23, 22, 33)),
                hero_edge=(43, 42, 58), accent=(255, 92, 146), quick=(58, 28, 46), tab_on=(62, 26, 44),
                primary=((245, 245, 250), (245, 245, 250)), hover=(36, 35, 50)),
    "site": dict(top=(16, 20, 46), bg=(10, 12, 27), card=(21, 25, 51), edge=(37, 43, 77), hero=((33, 44, 104), (24, 29, 62)),
                 hero_edge=(51, 58, 102), accent=(36, 87, 235), quick=(26, 40, 104), tab_on=(27, 36, 86),
                 primary=((36, 87, 235), (36, 87, 235)), hover=(30, 36, 70)),
}
APP_GLYPHS = ["arrow-down-to-line", "arrow-up-from-line", "arrow-left-right", "send", "credit-card", "trending-up", "house",
              "building", "file-text", "users", "plus", "settings", "briefcase", "search", "landmark", "wallet", "chart-line",
              "message-circle", "map-pin", "package", "camera", "notebook-pen", "star", "gavel",
              "target", "library", "coins", "gift", "key", "car", "map", "id-card", "shield", "list-checks", "heart", "trophy"]
REAL_ICONS = {"bank": "bank/icon-192.png", "biz": "biz/icon-192.png", "gov": "gov/icon-192.png", "community": "img/icon-192.png"}
HOME_ICONS = {"gps": "map-pin", "delivery": "package", "camera": "camera", "notes": "notebook-pen", "search": "search", "start": "star",
              # 2.191: an app for most things on the server
              "menu": "layout-grid", "jobs": "briefcase", "cars": "car", "homes": "house", "plot": "building", "shop": "store",
              "mail": "mail", "friends": "users", "quests": "list-checks", "pets": "paw-print", "events": "party-popper",
              "games": "gamepad-2", "news": "newspaper", "profile": "user", "help": "circle-question-mark", "staff": "shield",
              "police": "shield-check", "dmv": "id-card", "phone": "smartphone",
              "hotels": "bed", "parking": "car", "fire": "flame", "food": "cookie", "register": "coins", "towns": "castle", "editor": "blocks"}


def phone_window(name, top, bg):
    w, h = 48, 96
    k = X * SS
    W, H = w * k, h * k
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    outer = Image.new("L", (W, H), 0)
    ImageDraw.Draw(outer).rounded_rectangle((0, 0, W - 1, H - 1), radius=15 * k, fill=255)
    img.paste(Image.new("RGBA", (W, H), (4, 5, 9, 255)), (0, 0), outer)
    rim = Image.new("L", (W, H), 0)     # a faint metal edge around the bezel
    dr = ImageDraw.Draw(rim)
    dr.rounded_rectangle((0, 0, W - 1, H - 1), radius=15 * k, fill=255)
    e = max(1, k // 2)
    dr.rounded_rectangle((e, e, W - 1 - e, H - 1 - e), radius=15 * k - e, fill=0)
    img.paste(Image.new("RGBA", (W, H), (70, 76, 104, 255)), (0, 0), rim)
    b = round(2.5 * k)
    screen = Image.new("L", (W, H), 0)
    ImageDraw.Draw(screen).rounded_rectangle((b, b, W - 1 - b, H - 1 - b), radius=12.5 * k, fill=255)
    fill = Image.new("RGBA", (1, H))
    for y in range(H):      # the colour at the top fades into the background, like the real apps' glow
        t = min(1.0, y / (H * 0.55))
        fill.putpixel((0, y), tuple(round(top[i] + (bg[i] - top[i]) * t) for i in range(3)) + (255,))
    img.paste(fill.resize((W, H)), (0, 0), screen)
    img = img.resize((w * X, h * X), Image.LANCZOS)
    # the middle stretches: the glow stays at the top, the bottom keeps its rounded corners
    save(f"gsmp_app_{name}_win", img, (w, h), [17, 60, 17, 17])


def card_pieces(name, fill, edge, grad=None, r=9):
    full = rounded(48, 48, r, fill + (255,) if fill else None, edge + (255,), 0.6, grad=grad)
    cut = lambda y0, y1: full.crop((0, y0 * X, 48 * X, y1 * X))
    save(f"{name}_top", cut(0, 12), (48, 12), [12, 10, 12, 1])
    save(f"{name}_mid", cut(18, 30), (48, 12), [12, 1, 12, 1])
    save(f"{name}_bot", cut(36, 48), (48, 12), [12, 1, 12, 10])
    save(name, full, (48, 48), [12, 12, 12, 12])


def draw_apps():
    for t, c in APP_THEMES.items():
        phone_window(t, c["top"], c["bg"])
        card_pieces(f"gsmp_ap_{t}_card", c["card"], c["edge"])
        card_pieces(f"gsmp_ap_{t}_hero", None, c["hero_edge"], grad=(c["hero"][0] + (255,), c["hero"][1] + (255,)), r=9)
        save(f"gsmp_ap_{t}_row", rounded(48, 37, 9, c["card"] + (255,), c["edge"] + (255,), 0.6), (48, 37), [12, 12, 12, 12])
        save(f"gsmp_ap_{t}_row_hover", rounded(48, 37, 9, c["hover"] + (255,), c["accent"] + (200,), 0.6), (48, 37), [12, 12, 12, 12])
        save(f"gsmp_ap_{t}_inrow_hover", rounded(48, 30, 7, (255, 255, 255, 16)), (48, 30), [10, 10, 10, 10])
        save(f"gsmp_ap_{t}_quick", rounded(24, 24, 12, c["quick"] + (255,)), (24, 24))
        save(f"gsmp_ap_{t}_quick_tile", rounded(30, 36, 8, c["card"] + (255,), c["edge"] + (255,), 0.6), (30, 36), [9, 9, 9, 9])
        save(f"gsmp_ap_{t}_quick_tile_hover", rounded(30, 36, 8, c["hover"] + (255,), c["accent"] + (200,), 0.6), (30, 36), [9, 9, 9, 9])
        save(f"gsmp_ap_{t}_tab_on", rounded(30, 26, 8, c["tab_on"] + (255,)), (30, 26), [9, 9, 9, 9])
        bar = Image.new("RGBA", (16 * X, 20 * X), tuple(max(0, v - 2) for v in c["bg"]) + (255,))
        ImageDraw.Draw(bar).rectangle((0, 0, 16 * X, max(1, X // 2)), fill=c["edge"] + (255,))     # a thin line on top
        save(f"gsmp_ap_{t}_tabbar", bar, (16, 20), [0, 2, 0, 0])
        p1, p2 = c["primary"]
        save(f"gsmp_ap_{t}_primary", rounded(48, 24, 12, None, grad=(p1 + (255,), p2 + (255,))), (48, 24), [12, 12, 12, 12])
        save(f"gsmp_ap_{t}_primary_hover", rounded(48, 24, 12, None, grad=(tuple(min(255, v + 18) for v in p1) + (255,),
                                                                            tuple(min(255, v + 18) for v in p2) + (255,))), (48, 24), [12, 12, 12, 12])
    phone_window("home", (24, 30, 72), (30, 24, 84))
    for g in APP_GLYPHS:
        save(f"gsmp_ag_{g}", glyph(g, 16 * X, (255, 255, 255, 255), 2.0), (16, 16))
    pub = os.path.join(os.path.dirname(HERE), "public")
    for app, path in REAL_ICONS.items():
        ic = Image.open(os.path.join(pub, path)).convert("RGBA").resize((34 * X, 34 * X), Image.LANCZOS)
        mask = Image.new("L", ic.size, 0)      # the same rounded corners as the other icons
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, ic.width - 1, ic.height - 1), radius=9 * X, fill=255)
        ic.putalpha(Image.composite(ic.getchannel("A"), Image.new("L", ic.size, 0), mask))
        save(f"gsmp_app_{app}_tile", ic, (34, 34))
    for app, g in HOME_ICONS.items():       # apps without a real icon: the same look as the Galaxy Bank icon
        tile = rounded(34, 34, 9, (11, 15, 44, 255), (40, 48, 92, 255), 0.6)
        gl = glyph(g, 19 * X, (240, 243, 255, 255), 2.1)
        tile.alpha_composite(gl, ((34 * X - gl.width) // 2, (34 * X - gl.height) // 2))
        save(f"gsmp_app_{app}_tile", tile, (34, 34))
    save("gsmp_app_hover", rounded(46, 50, 10, (255, 255, 255, 24)), (46, 50))      # behind a home screen icon
    save("gsmp_app_press", rounded(46, 50, 10, (255, 255, 255, 40)), (46, 50))
    save("gsmp_app_island", rounded(36, 10, 5, (0, 0, 0, 255)), (36, 10))           # the camera cut-out at the top
    save("gsmp_app_homebar", rounded(48, 4, 2, (255, 255, 255, 200)), (48, 4))       # the bar at the bottom (closes)
    st = Image.new("RGBA", (30 * X, 9 * X), (0, 0, 0, 0))                           # signal, wifi and battery
    for name, x in (("signal", 0), ("wifi", 10), ("battery-full", 20)):
        st.alpha_composite(glyph(name, 9 * X, (255, 255, 255, 235), 2.4), (x * X, 0))
    save("gsmp_app_status", st, (30, 9))
    save("gsmp_app_x", rounded(16, 16, 8, (255, 255, 255, 30)), (16, 16))           # the round close button
    save("gsmp_app_x_hover", rounded(16, 16, 8, (255, 255, 255, 60)), (16, 16))
    save("gsmp_app_x_glyph", glyph("x", 10 * X, (255, 255, 255, 255), 2.6), (10, 10))

GLYPHS = {"play": "play", "search": "search", "servers": "map", "settings": "settings", "guide": "book-open", "help": "circle-question-mark"}

if __name__ == "__main__":
    main()
