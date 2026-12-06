"""Draws the decorative Smart Speaker (galaxysmp:speaker): its block texture, its model and the 32 x 32 Store icon.

A modern fabric speaker in charcoal grey with a white top plate and a soft warm-white light ring around the top:
  * the body is a stepped round cylinder (four overlapping boxes make a rounded 9 x 9 block-unit shape, so it reads as a cylinder from every side),
  * the fabric is a fine charcoal mesh, shaded like a real cylinder (light from the top left) with a faint glow under the ring,
  * the light ring wraps all the way around, a little brighter at the front, and is also visible as a ledge when seen from above,
  * the white top plate has three tiny touch buttons (volume down, action, volume up), two microphone holes and a small status light,
  * a black rubber foot.
Nothing on it is space themed and there is no logo: it is just a normal, modern smart speaker.

Everything is painted from the position on the cylinder, so the light and the ring continue correctly across the four sides and all the steps.
Two texels per block unit.  The model front is -Z (the status light faces -Z).

Usage: python3 draw_speaker.py                       (writes the texture, the model and the Store icon to their usual places)
       python3 draw_speaker.py <texture.png> <icon.png>
"""
import math
import os
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import crop

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_speaker.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_speaker.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_speaker_icon.png")

# (half width in x, half depth in z) of the overlapping boxes that make the rounded shape, and the same for the smaller top plate
SHAPE9 = [(4.5, 1.5), (4, 2.5), (2.5, 4), (1.5, 4.5)]
SHAPE7 = [(3.5, 1.5), (2.5, 2.5), (1.5, 3.5)]
FOOT_Y, BODY_Y, RING_Y, CAP_Y, TOP_Y = (0, 0.5), (0.5, 9.5), (9.5, 10.5), (10.5, 11.0), 11.0

FABRIC = [hx("#7d838e"), hx("#5c616b"), hx("#454a53"), hx("#33363e")]      # hi, base, shade, deep  (charcoal grey)
CAP = [hx("#ffffff"), hx("#eceef1"), hx("#c8ccd3"), hx("#9ca2ac")]         # a matte white plate
RUBBER = [hx("#33363e"), hx("#22252c"), hx("#17191e"), hx("#0e0f12")]
BUTTON, BUTTON_DIM = hx("#5a606b"), hx("#8d939e")
LIGHT = (0.8, -0.6)                                                       # horizontal direction TO the light (x, z): the top left of the front view
CLEAR = (0, 0, 0, 0)
RING_STOPS = [hx("#e3bd78"), hx("#efce8c"), hx("#f9e0a6"), hx("#ffefc4"), hx("#fffbea")]       # back (amber) to front (white), five tones


# ---------------------------------------------------------------- the shape
def inside(shape, x, z):
    return any(abs(x) < hx_ and abs(z) < hz for hx_, hz in shape)


def ring_colour(front, row=0):
    """front: -1 (the back) .. 1 (the front).  Quantised to five tones so it stays pixel art; the top row of the ring is a little brighter."""
    c = RING_STOPS[max(0, min(4, int(round((front + 1) / 2 * 4))))]
    return mix(c, (255, 255, 255), 0.30 if row == 0 else 0.0)


def lighting(nx, nz):
    t = 0.62 + 0.30 * (nx * LIGHT[0] + nz * LIGHT[1])
    return 0 if t > 0.84 else 1 if t > 0.60 else 2 if t > 0.40 else 3


def mesh(tone, i, j):
    """Charcoal cloth: a fine checker of two close tones with a slightly lighter thread every fourth row."""
    c = FABRIC[tone]
    c = mix(c, (255, 255, 255), 0.07) if (i + j) % 2 == 0 else mix(c, (0, 0, 0), 0.10)
    if j % 4 == 0:
        c = mix(c, (255, 255, 255), 0.04)
    return c


def side_normal(side, a, H):
    """Outward normal (x, z) of the cylinder at the position a along a face (x for north / south, z for east / west)."""
    k = max(-1.0, min(1.0, a / H))
    q = math.sqrt(1 - k * k)
    return {"north": (k, -q), "south": (k, q), "east": (q, k), "west": (-q, k)}[side]


def along(side, i, H):
    d = (i + 0.5) / 2
    return H - d if side in ("north", "east") else -H + d


# ---------------------------------------------------------------- layout
def layout():
    cv = Canvas(64, 64)
    r = {"hid": cv.region(62, 62, 2, 2, "hid")}
    for side in ("north", "east", "south", "west"):
        r["body_" + side] = cv.alloc(18, 18, "body_" + side)
    r["ring_top"] = cv.alloc(18, 18, "ring_top")
    r["cap_top"] = cv.alloc(14, 14, "cap_top")
    for side in ("north", "east", "south", "west"):
        r["ring_" + side] = cv.alloc(18, 2, "ring_" + side)
    for side in ("north", "east", "south", "west"):
        r["cap_" + side] = cv.alloc(14, 1, "cap_" + side)
        r["foot_" + side] = cv.alloc(14, 1, "foot_" + side)
    return cv, r


def band(r, kind, shape, y0, y1, H, top=None):
    """The cubes of one horizontal band.  kind picks the side tiles (body_, ring_, cap_, foot_), H is the half width of those tiles."""
    out = []
    rows = int(round((y1 - y0) * 2))
    for hx_, hz in shape:
        f = {}
        for side in ("north", "south"):
            f[side] = crop(r[f"{kind}_{side}"], int(4 * hx_), rows, int(round((H - hx_) * 2)), 0)
        for side in ("east", "west"):
            f[side] = crop(r[f"{kind}_{side}"], int(4 * hz), rows, int(round((H - hz) * 2)), 0)
        f["up"] = crop(r[top], int(4 * hx_), int(4 * hz), int(round((H - hx_) * 2)), int(round((H - hz) * 2))) if top else r["hid"]
        f["down"] = r["hid"]
        out.append(cube_faces([-hx_, y0, -hz], [2 * hx_, y1 - y0, 2 * hz], f))
    return out


def cubes(r):
    return [bone("foot", None, (0, 0, 0), band(r, "foot", SHAPE7, *FOOT_Y, 3.5)),
            bone("body", None, (0, 0, 0), band(r, "body", SHAPE9, *BODY_Y, 4.5)),
            bone("light_ring", None, (0, 0, 0), band(r, "ring", SHAPE9, *RING_Y, 4.5, top="ring_top")),
            bone("top_plate", None, (0, 0, 0), band(r, "cap", SHAPE7, *CAP_Y, 3.5, top="cap_top"))]


def write_model():
    _, r = layout()
    write_geo(MODEL, "geometry.galaxysmp_speaker", 64, 64, cubes(r), (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- painting
def paint_sides(r):
    for side in ("north", "east", "south", "west"):
        # the fabric: 18 x 18 texels (9 x 9 units), a fine mesh with a darker hole in every other row and column
        b = r["body_" + side]
        for i in range(18):
            nx, nz = side_normal(side, along(side, i, 4.5), 4.5)
            tone = lighting(nx, nz)
            front = -nz
            for j in range(18):
                c = mesh(tone, i, j)
                if j < 3:                                                 # the faint glow under the light ring
                    c = mix(c, ring_colour(front, 1), (0.30, 0.15, 0.07)[j])
                if j == 17:
                    c = mix(c, FABRIC[3], 0.4)
                b.px(i, j, c)
        # the light ring: two rows, brighter at the front and on the top row
        g = r["ring_" + side]
        for i in range(18):
            front = -side_normal(side, along(side, i, 4.5), 4.5)[1]
            for j in range(2):
                g.px(i, j, ring_colour(front, j))
        # the top plate's edge and the rubber foot (one row each)
        for name, ramp, H in (("cap_", CAP, 3.5), ("foot_", RUBBER, 3.5)):
            t = r[name + side]
            for i in range(14):
                nx, nz = side_normal(side, along(side, i, H), H)
                t.px(i, 0, ramp[lighting(nx, nz)])


def paint_tops(r):
    # the ledge of the light ring seen from above (the top plate sits on its middle, so only the outer ring shows)
    t = r["ring_top"]
    for j in range(18):
        for i in range(18):
            x, z = 4.5 - (i + 0.5) / 2, 4.5 - (j + 0.5) / 2
            if not inside(SHAPE9, x, z):
                continue
            if inside(SHAPE7, x, z):
                t.px(i, j, FABRIC[3])
                continue
            d = math.hypot(x, z) or 1
            c = ring_colour(-z / d, 0)
            edge = any(not inside(SHAPE9, x + dx / 2, z + dz / 2) for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            t.px(i, j, mix(c, RING_STOPS[0], 0.35) if edge else c)
    # the top plate: matte white with a light rim on the lit side, three touch buttons, two microphone holes and a status light
    c = r["cap_top"]
    for j in range(14):
        for i in range(14):
            x, z = 3.5 - (i + 0.5) / 2, 3.5 - (j + 0.5) / 2
            if not inside(SHAPE7, x, z):
                continue
            col = CAP[1]
            if not inside(SHAPE7, x + 0.5, z) or not inside(SHAPE7, x, z - 0.5):      # the outside is to the left or the front: lit edge
                col = CAP[0]
            elif not inside(SHAPE7, x - 0.5, z) or not inside(SHAPE7, x, z + 0.5):    # the outside is to the right or the back: shaded edge
                col = CAP[2]
            c.px(i, j, col)
    for dx, dy in ((1, 1), (11, 1)):                                                      # the volume buttons (tiny dots)
        c.rect(dx + 1, 6, dx + 2, 7, BUTTON_DIM)
    c.sprite(5, 5, [".BB.", "BWWB", "BWWB", ".BB."], {"B": BUTTON, "W": CAP[0]})              # the action button: a little ring
    c.px(5, 2, BUTTON_DIM); c.px(8, 2, BUTTON_DIM)                                          # microphones
    c.px(6, 12, hx("#ffe9a8")); c.px(7, 12, hx("#fff6d6"))                                  # status light
    c.tint(5, 12, hx("#ffe9a8"), 0.35); c.tint(8, 12, hx("#ffe9a8"), 0.35)
    r["hid"].fill(hx("#15171c"))


def block_texture(path=TEXTURE):
    cv, r = layout()
    paint_sides(r)
    paint_tops(r)
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path=ICON):
    """32 x 32: the speaker seen from slightly above, the glowing ring, the white top plate with its buttons and a soft shadow."""
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    CX, RX = 16.0, 10.6
    TY, BY, RY = 9.4, 23.4, 4.6                       # centre of the top ellipse, of the bottom ellipse, and their vertical radius

    def ell(x, y, cy, scale=1.0, dy=0.0):
        return ((x + 0.5 - CX) / (RX * scale)) ** 2 + ((y + 0.5 - cy - dy) / (RY * scale)) ** 2 <= 1.0

    # a soft shadow first
    for y in range(24, 32):
        for x in range(32):
            d = ((x + 0.5 - CX) / 12.5) ** 2 + ((y + 0.5 - 26.2) / 3.4) ** 2
            if d <= 1.0:
                f.px(x, y, (8, 10, 24, int(95 * (1 - d) ** 0.7) + 12))
    for y in range(32):
        for x in range(32):
            k = (x + 0.5 - CX) / RX
            if abs(k) > 1:
                continue
            q = math.sqrt(1 - k * k)
            edge_top = TY + RY * q                      # the front arc of the top ellipse
            edge_bot = BY + RY * q                      # the front arc of the bottom ellipse
            yc = y + 0.5
            if ell(x, y, TY):                           # the top: the white plate on a ledge of light
                if ell(x, y, TY, 0.66):
                    f.px(x, y, CAP[0] if (not ell(x - 1, y, TY, 0.66) or not ell(x, y - 1, TY, 0.66)) else CAP[1])
                elif ell(x, y, TY, 0.66, 1.0):          # the plate's thin front edge
                    f.px(x, y, CAP[2])
                else:
                    c = ring_colour((yc - TY) / RY, 0 if yc < TY else 1)
                    f.px(x, y, mix(c, RING_STOPS[0], 0.35) if not ell(x, y, TY, 0.93) else c)
                continue
            in_body = (TY <= yc <= BY) or ell(x, y, BY)
            if not in_body or yc < TY:
                continue
            d = yc - edge_top
            if d < 0:
                continue
            if d < 2.2:                                 # the glowing ring around the side
                f.px(x, y, ring_colour(q, 0 if d < 1.1 else 1))
                continue
            tone = lighting(k, -q)
            c = mesh(tone, x, y)
            if d < 5.2:
                c = mix(c, ring_colour(q, 1), (0.30, 0.15, 0.07)[int((d - 2.2) // 1.0)])
            if yc > edge_bot - 1.7:                     # the rubber foot
                c = RUBBER[1] if tone < 3 else RUBBER[2]
            f.px(x, y, c)
    # the buttons on the plate: two dots and a ring, a mic hole and a status light
    for x, y in ((11, 8), (11, 9), (20, 8), (20, 9)):
        f.px(x, y, BUTTON_DIM)
    f.px(15, 8, BUTTON); f.px(16, 8, BUTTON); f.px(15, 9, CAP[0]); f.px(16, 9, CAP[0]); f.px(15, 10, BUTTON); f.px(16, 10, BUTTON)
    f.px(14, 9, BUTTON); f.px(17, 9, BUTTON)
    f.px(15, 6, BUTTON_DIM); f.px(17, 6, BUTTON_DIM)
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
