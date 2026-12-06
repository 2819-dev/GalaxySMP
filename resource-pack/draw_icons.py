# The voice-chat status icons (16x16), in the GalaxySMP "Voxel Nebula" style (see pixel_kit.py):
# a speaker (white = talking, green = in a group, gold = global), a muted mic, deafened headphones,
# a mic that staff have muted (grey), and an unplugged cable (disconnected).
# Usage: python3 draw_icons.py OUT_DIR [glyph_F7.png]
#   OUT_DIR gets talking.png ... disconnected.png (+ _preview.png); with the sheet path they are also put in
#   the first seven cells of the font sheet (U+F700 to U+F706), in this order: talking, talking_group,
#   talking_global, muted, deafened, voice_muted, disconnected.
import os, sys
from PIL import Image
from pixel_kit import *

OUT = sys.argv[1]
SLASH = RAMPS["red"]


def speaker(ramp):
    """A speaker cone with two sound waves. ramp = the colour family."""
    R = RAMPS[ramp]
    im = new()
    rect(im, 2, 6, 4, 9, R[2]); rect(im, 2, 6, 4, 6, R[1]); rect(im, 2, 6, 2, 9, R[0]); rect(im, 2, 9, 4, 9, R[3])   # the box
    cone = silhouette(lambda d: d.polygon([(5, 6), (8, 2), (8, 13), (5, 9)], fill=255))
    im.alpha_composite(cel(cone, ramp, 0.5))
    for x, y, t in ((10, 6, 1), (10, 7, 2), (10, 8, 2), (10, 9, 3)):             # the near wave
        put(im, x, y, R[t])
    for x, y, t in ((12, 4, 0), (13, 5, 1), (13, 6, 1), (13, 7, 2), (13, 8, 2), (13, 9, 3), (13, 10, 3), (12, 11, 3)):   # the far wave
        put(im, x, y, R[t])
    return im


def mic(ramp):
    """A microphone on a stand: capsule with a grille, holder and base."""
    R = RAMPS[ramp]
    im = new()
    cap = silhouette(lambda d: (d.rounded_rectangle((6, 1, 9, 8), radius=2, fill=255)))
    im.alpha_composite(cel(cap, ramp, 0.5))
    for y in (3, 5):                                         # grille lines
        rect(im, 6, y, 9, y, R[3])
    for y in (5, 6, 7):                                      # the holder
        put(im, 4, y, R[1]); put(im, 11, y, R[3])
    put(im, 5, 8, R[1]); put(im, 10, 8, R[3]); rect(im, 6, 9, 9, 9, R[2])
    rect(im, 7, 10, 8, 11, R[2]); put(im, 7, 10, R[1]); put(im, 8, 11, R[3])
    rect(im, 4, 12, 11, 12, R[2]); rect(im, 4, 12, 5, 12, R[1]); rect(im, 10, 12, 11, 12, R[3])
    return im


def headphones(ramp):
    R = RAMPS[ramp]
    im = new()
    band = silhouette(lambda d: d.arc((2, 1, 13, 12), 180, 360, fill=255, width=2))
    im.alpha_composite(cel(band, ramp, 0.5))
    for x0 in (2, 11):
        cup = silhouette(lambda d, x=x0: d.rectangle((x, 8, x + 2, 13), fill=255))
        im.alpha_composite(cel(cup, ramp, 0.5))
        put(im, x0 + (2 if x0 == 2 else 0), 10, R[4]); put(im, x0 + (2 if x0 == 2 else 0), 11, R[4])    # the soft pad
    return im


def plug():
    """A cable and plug on the left, a socket on the right, a gap between: unplugged."""
    R = RAMPS["bone"]
    im = new()
    for y in (8, 9):
        rect(im, 0, y, 2, y, RAMPS["steel"][2 if y == 8 else 3])
    rect(im, 3, 6, 6, 11, R[1]); rect(im, 3, 6, 6, 6, R[0]); rect(im, 3, 6, 3, 11, R[0]); rect(im, 6, 7, 6, 11, R[3]); rect(im, 3, 11, 6, 11, R[3])
    for y in (7, 10):
        rect(im, 7, y, 8, y, RAMPS["steel"][1])
    rect(im, 11, 5, 13, 12, R[2]); rect(im, 11, 5, 13, 5, R[0]); rect(im, 11, 5, 11, 12, R[1]); rect(im, 13, 6, 13, 12, R[3]); rect(im, 11, 12, 13, 12, R[3])
    for y in (7, 10):
        put(im, 12, y, NAVY_1)
    for y in (8, 9):
        rect(im, 14, y, 15, y, RAMPS["steel"][2 if y == 8 else 3])
    return im


def slash(im):
    """A red diagonal slash with a dark border, drawn on top of an already outlined icon."""
    for i in range(1, 15):                                   # the dark border first...
        for dx, dy in ((0, -1), (1, -1), (-1, 1), (0, 1), (-1, 0), (1, 0)):
            if 0 <= i + dx < 16 and 0 <= i + dy < 16 and im.getpixel((i + dx, i + dy))[3] == 0:
                put(im, i + dx, i + dy, rgba(NAVY_0))
    for i in range(1, 15):                                   # ...then the red line on top
        put(im, i, i, SLASH[0] if i < 3 else SLASH[1] if i < 9 else SLASH[2])
    return im


ICONS = {
    "talking": outline(speaker("bone")),
    "talking_group": outline(speaker("green")),
    "talking_global": outline(speaker("gold")),
    "muted": slash(outline(mic("bone"))),
    "deafened": slash(outline(headphones("bone"))),
    "voice_muted": slash(outline(mic("coal"))),
    "disconnected": outline(plug()),
}

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    sheet = Image.new("RGBA", (len(ICONS) * 136 + 8, 144), rgba(NAVY_1))
    for i, (name, im) in enumerate(ICONS.items()):
        im.save(os.path.join(OUT, name + ".png"))
        big = im.resize((128, 128), Image.NEAREST)
        sheet.alpha_composite(big, (8 + i * 136, 8))
    sheet.save(os.path.join(OUT, "_preview.png"))
    print("drew", list(ICONS))
    if len(sys.argv) > 2:
        glyphs = Image.open(sys.argv[2]).convert("RGBA")
        for i, im in enumerate(ICONS.values()):
            glyphs.paste(Image.new("RGBA", (16, 16)), (i * 16, 0))
            glyphs.paste(glyph_ready(im), (i * 16, 0))
        glyphs.save(sys.argv[2])
        print("put the voice icons in", sys.argv[2], "(U+F700 to U+F706)")
