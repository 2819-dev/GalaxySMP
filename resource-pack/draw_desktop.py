"""Draws the decorative Computer (galaxysmp:desktop_computer).

Same model and hardware as the Minigame Computer (see draw_computer.py); only the screens differ so players can tell them apart:
the Minigame Computer is deep space at night, this one is a bright "cosmic dawn" desktop (a pink and violet sky, a ringed planet rising
over navy hills, a window, a dock) and a lock screen with the time on the small back screen.
Also draws the flat front-view icon used by the Store (32 x 32).

Usage: python3 draw_desktop.py <block texture.png> <shop icon.png>
"""
import sys

from pixelkit import Canvas, hx, mix, CYAN, BLUE, INDIGO, VIOLET, PINK, STAR, GOLD
from blockart import SILVER, BEZEL, BEZEL_HI, glow, monitor_face, planet, stars, text, vgrad
from draw_computer import hardware, layout, write_model


def dawn_screen(reg, rect):
    """24 x 14 desktop: dawn sky, a ringed planet over hills, a window with a title bar, a menu bar and a dock."""
    x0, y0, x1, y1 = rect
    vgrad(reg, [(0, hx("#2b2a86")), (0.35, hx("#6d49d0")), (0.62, hx("#ff7ad9")), (0.85, hx("#ffc59a")), (1, hx("#ffe0b8"))], x0, y0, x1, y1)
    glow(reg, x0 + 17, y0 + 9, 8, hx("#fff0c8"), 0.55, x0, y0, x1, y1)
    stars(reg, 8, "dawn", x0, y0 + 1, x1, y0 + 5, cols=("#ffffff", "#e6dcff"))
    planet(reg, x0 + 17, y0 + 8, 3.6, [hx("#fff6dc"), hx("#ffc98a"), hx("#e8808a"), hx("#9a4f9a")], ring=(6.6, 1.5, -16, hx("#fff2d0")), clip=rect, back_tint=(150, 70, 150))
    # hills (two navy layers, a few lit windows)
    for x in range(x0, x1 + 1):
        far = y1 - 4 - int(1.6 * abs(((x - x0) % 12) - 6) / 6 * 2) // 2
        for y in range(far, y1 + 1):
            reg.px(x, y, hx("#3a2a82"))
    for x in range(x0, x1 + 1):
        near = y1 - 2 - (1 if 4 <= (x - x0) % 10 <= 7 else 0)
        for y in range(near, y1 + 1):
            reg.px(x, y, hx("#181c5a"))
    for lx, ly in ((x0 + 4, y1 - 1), (x0 + 9, y1 - 1), (x0 + 14, y1 - 1)):
        reg.px(lx, ly, hx(GOLD))
    # menu bar
    reg.hline(y0, x0, x1, hx("#1a1a5a"))
    for i, c in enumerate((hx("#ff6f91"), hx("#ffd36b"), hx("#55ff9a"))):
        reg.px(x0 + 1 + i * 2, y0, c)
    reg.hline(y0, x1 - 4, x1 - 1, hx("#cfd6ff"))
    # a window: a blue title bar, three lines of text, a button
    wx, wy = x0 + 2, y0 + 3
    reg.rect(wx, wy, wx + 9, wy + 6, hx("#f3f5ff")); reg.hline(wy, wx, wx + 9, hx("#4d7dff")); reg.hline(wy + 1, wx, wx + 9, hx("#3a62e0"))
    reg.px(wx + 1, wy, hx("#ff6f91")); reg.px(wx + 3, wy, hx("#ffd36b")); reg.px(wx + 5, wy, hx("#55ff9a"))
    for i, ln in enumerate((7, 5, 6)):
        reg.hline(wy + 2 + i, wx + 1, wx + ln, hx("#9aa4d8"))
    reg.rect(wx + 6, wy + 4, wx + 8, wy + 5, hx("#ff9a4a"))
    reg.hline(wy + 7, wx + 1, wx + 8, hx("#8a6ab8"))                                       # the window's soft shadow
    # the dock
    reg.rect(x0 + 5, y1 - 1, x1 - 5, y1, hx("#20206a"))
    for i, c in enumerate((hx("#ffc94a"), hx("#ff7a7a"), hx("#55eeff"), hx("#55e090"), hx("#c27bff"))):
        reg.px(x0 + 6 + i * 2, y1 - 1, c); reg.px(x0 + 6 + i * 2, y1, mix(c, (0, 0, 40), 0.35))


def lock_customer(reg):
    """The small back screen: a lock screen with the time, the date and a tiny planet."""
    reg.fill(BEZEL); reg.hline(0, 0, 15, BEZEL_HI); reg.vline(0, 0, 11, BEZEL_HI)
    rect = (1, 1, 14, 10)
    vgrad(reg, [(0, hx("#1a1a6a")), (0.6, hx("#5a3ab8")), (1, hx("#c46ad8"))], *rect)
    stars(reg, 5, "lock", 1, 1, 14, 3, cols=("#ffffff", "#d9c8ff"))
    text(reg, 2, 3, "9:41", hx("#ffffff"))
    reg.hline(9, 4, 11, hx("#d6c9ff"))                                           # the date
    reg.hline(1, 1, 14, hx("#14124a")); reg.px(13, 1, hx("#55ff9a")); reg.px(12, 1, hx("#cfd6ff"))     # status bar: battery and signal


def shop_icon(path):
    """32x32 front view: a monitor with the dawn desktop on it, a silver chin, a stand and a foot."""
    cv = Canvas(32, 32)
    full = cv.region(0, 0, 32, 32, "icon")
    full.rect(3, 3, 28, 23, BEZEL); full.rect(2, 4, 29, 22, BEZEL); full.hline(3, 4, 27, BEZEL_HI)
    dawn_screen(full, (4, 5, 27, 18))
    for i in range(5):                                                   # the chin
        full.hline(19 + i, 3, 28, mix(SILVER[0], SILVER[2], i / 5 * 0.7))
    full.hline(23, 2, 29, SILVER[3])
    full.sprite(12, 20, [".bbbb..", "rcccbbr", "..bbb.."], {"b": hx("#6f6bff"), "c": hx("#55eeff"), "r": hx("#ffffff")})      # the planet logo on the chin
    full.px(13, 20, hx("#bff6ff"))
    full.px(25, 21, hx("#55ff9a"))
    full.rect(13, 24, 18, 26, SILVER[2]); full.hline(24, 13, 18, SILVER[1])                              # the stand
    full.rect(8, 27, 23, 28, SILVER[1]); full.hline(27, 8, 23, SILVER[0]); full.hline(28, 8, 23, SILVER[3])  # the foot
    full.hline(29, 10, 21, (10, 13, 36, 90))                                  # a soft shadow under the foot
    for x, y in ((2, 4), (29, 4), (2, 22), (29, 22), (3, 3), (28, 3)):      # round the corners of the bezel
        full.px(x, y, (0, 0, 0, 0))
    cv.save(path)
    print("drew", path)


def block_texture(path):
    cv, r = layout()
    hardware(r)
    rect = monitor_face(r["staff"], 4)
    dawn_screen(r["staff"], rect)
    lock_customer(r["customer"])
    cv.save(path)
    write_model()
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1])
    shop_icon(sys.argv[2])
