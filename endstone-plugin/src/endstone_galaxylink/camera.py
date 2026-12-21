"""The phone's Camera: a real photo of what the player is looking at, drawn from the blocks of the world.

A Shot sends one ray per pixel from the player's eyes (the way they face, a 70 degree view) and walks it block by block until
it hits something. The block's true colour (blockrgb.json, the same colours as the website map) is shaded by which side was
hit, given a little texture, seen through water and glass, and fades into the sky with distance. Small plants (grass,
flowers) cover part of a block, so some rays pass through them.

It runs on the server thread a little at a time (a few milliseconds a tick, see Shot.step), so the server never stalls. It only
reads blocks in chunks that are loaded: a ray that reaches an unloaded chunk stops there and shows sky (reading an unloaded
chunk can crash the server).

The picture is 128 x 128 (the size of a Minecraft map, so it can be printed as a map item and framed). photo_png() turns it
into a PNG (twice the size, for sharing in Community) with only the standard library.
"""

import math
import struct
import time
import zlib

SIZE = 128
FOV = 70.0           # degrees, left to right
REACH = 64           # blocks: how far a ray goes
SHADE = {"top": 1.0, "bottom": 0.55, "x": 0.78, "z": 0.88}
PLANTS = ("short_grass", "tall_grass", "fern", "large_fern", "flower", "tulip", "dandelion", "poppy", "orchid", "allium", "azure_bluet",
          "oxeye_daisy", "cornflower", "lily_of_the_valley", "sapling", "dead_bush", "sweet_berry_bush", "wheat", "carrots", "potatoes",
          "beetroot", "sugar_cane", "bamboo", "vine", "seagrass", "kelp", "torchflower", "pitcher", "bush", "leaf_litter", "wildflowers",
          "rose_bush", "peony", "lilac", "sunflower", "mushroom", "nether_sprouts", "roots", "hanging_moss", "pale_moss_carpet")
PLANT_COVER = 0.2   # share of rays a small plant stops


def _rgb_table():
    """A block's true colour: blockrgb.json (next to this file), then the website map's own lookup (add-on blocks, newer blocks)."""
    try:
        import json
        from pathlib import Path
        rgb = json.loads((Path(__file__).parent / "blockrgb.json").read_text("utf-8"))
    except Exception:
        rgb = {}
    try:
        from endstone_galaxylink.livemap import true_color_of
    except Exception:
        true_color_of = None
    cache = {}

    def color_of(block_id):
        if block_id in cache:
            return cache[block_id]
        v = rgb.get(block_id.split(":", 1)[-1], False)
        if v is False:
            v = true_color_of(block_id) if true_color_of else (128, 128, 128)
            if v is not None and v != "below":
                v = tuple(v)
        elif isinstance(v, list):
            v = tuple(v)
        if not (":" in block_id and not block_id.startswith("minecraft:")):   # add-on colours may still be on their way
            cache[block_id] = v
        return v
    return color_of


def sky_colors(dimension, time_of_day):
    """(top colour, horizon colour) of the sky for a dimension and the time of day (0-24000 ticks)."""
    d = str(dimension or "").lower()
    if "nether" in d:
        return (52, 14, 12), (96, 32, 22)
    if "end" in d:
        return (14, 10, 26), (36, 28, 52)
    t = int(time_of_day or 6000) % 24000
    # day 0-12000, sunset 12000-13800, night 13800-22200, sunrise 22200-24000
    day = ((120, 166, 255), (196, 218, 255))
    night = ((6, 10, 28), (20, 28, 60))
    dusk = ((64, 78, 160), (238, 150, 96))

    def mix(a, b, k):
        return tuple(round(a[i] + (b[i] - a[i]) * k) for i in range(3))

    def mix2(a, b, k):
        return mix(a[0], b[0], k), mix(a[1], b[1], k)
    if t < 12000:
        return day
    if t < 12900:
        return mix2(day, dusk, (t - 12000) / 900)
    if t < 13800:
        return mix2(dusk, night, (t - 12900) / 900)
    if t < 22200:
        return night
    if t < 23100:
        return mix2(night, dusk, (t - 22200) / 900)
    return mix2(dusk, day, (t - 23100) / 900)


def _hash(*n):
    h = 2166136261
    for v in n:
        h = ((h ^ (v & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    return h


def direction(yaw, pitch):
    """Where a player with this yaw and pitch (degrees, Minecraft's) looks: a unit vector."""
    y, p = math.radians(yaw), math.radians(pitch)
    return (-math.sin(y) * math.cos(p), -math.sin(p), math.cos(y) * math.cos(p))


class Shot:
    """One photo being taken. read(x, y, z) gives the block id there ("minecraft:stone"), or None when its chunk isn't loaded."""

    def __init__(self, read, eye, yaw, pitch, sky=((120, 166, 255), (196, 218, 255)), size=SIZE, reach=REACH, color_of=None,
                 night=False):
        self.read = read
        self.cache = {}
        self.size = size
        self.reach = reach
        self.eye = eye
        self.sky_top, self.sky_low = sky
        self.color_of = color_of or _rgb_table()
        self.night = night
        self.pixels = bytearray(size * size * 3)
        self.next = 0          # the next pixel to draw
        self.reads = 0
        f = direction(yaw, pitch)
        yr = math.radians(yaw)
        r = (-math.cos(yr), 0.0, -math.sin(yr))                     # to the player's right
        u = (r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0])   # up = right x forward
        self.f, self.r, self.u = f, r, u
        self.span = math.tan(math.radians(FOV) / 2)

    @property
    def done(self):
        return self.next >= self.size * self.size

    def progress(self):
        return self.next / float(self.size * self.size)

    def block(self, x, y, z):
        k = (x, y, z)
        b = self.cache.get(k, False)
        if b is False:
            if y < -64 or y > 319:
                b = "minecraft:air"
            else:
                b = self.read(x, y, z)
                self.reads += 1
            self.cache[k] = b
        return b

    def step(self, budget=0.006):
        """Draws pixels for up to `budget` seconds. True when the photo is finished."""
        end = time.perf_counter() + budget
        n = self.size * self.size
        while self.next < n:
            i = self.next
            self.pixel(i % self.size, i // self.size)
            self.next += 1
            if (i & 7) == 7 and time.perf_counter() > end:
                break
        return self.done

    def sky(self, dy):
        k = max(0.0, min(1.0, dy * 1.6))
        return tuple(self.sky_low[c] + (self.sky_top[c] - self.sky_low[c]) * k for c in range(3))

    def pixel(self, px, py):
        s = self.size
        a = (2 * (px + 0.5) / s - 1) * self.span
        b = (1 - 2 * (py + 0.5) / s) * self.span
        f, r, u = self.f, self.r, self.u
        d = [f[c] + a * r[c] + b * u[c] for c in range(3)]
        ln = math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2])
        d = [d[0] / ln, d[1] / ln, d[2] / ln]
        col = self.trace(d, px, py)
        o = (py * s + px) * 3
        self.pixels[o] = max(0, min(255, int(col[0])))
        self.pixels[o + 1] = max(0, min(255, int(col[1])))
        self.pixels[o + 2] = max(0, min(255, int(col[2])))

    def trace(self, d, px, py):
        """The colour a ray sees (Amanatides & Woo's walk through the block grid)."""
        ox, oy, oz = self.eye
        x, y, z = math.floor(ox), math.floor(oy), math.floor(oz)
        step = [1 if d[c] > 0 else -1 for c in range(3)]
        inv = [abs(1.0 / d[c]) if d[c] != 0 else float("inf") for c in range(3)]
        o = (ox, oy, oz)
        cell = (x, y, z)
        tmax = [((cell[c] + 1 - o[c]) if d[c] > 0 else (o[c] - cell[c])) * inv[c] if d[c] != 0 else float("inf") for c in range(3)]
        t, face = 0.0, None
        trans = 1.0                    # how much light still comes through (water, glass)
        tint = [0.0, 0.0, 0.0]         # colour added by water and glass on the way
        start = True
        while t <= self.reach:
            bid = self.block(x, y, z)
            if bid is None:           # an unloaded chunk: stop and show the sky
                break
            if not start:
                name = bid.split(":", 1)[-1]
                if not name.endswith("air"):
                    hit = self.hit(name, bid, face, x, y, z, o, d, t, px, py)
                    if hit is not None:
                        kind, c = hit
                        if kind == "solid":
                            return self.finish(c, t, trans, tint, d)
                        k = 0.4 if kind == "water" else 0.12   # see-through: take a little of its colour, go on
                        for i in range(3):
                            tint[i] += c[i] * k * trans
                        trans *= (1 - k)
                        if trans < 0.06:
                            return self.finish((0, 0, 0), t, trans, tint, d)
            start = False
            if tmax[0] < tmax[1] and tmax[0] < tmax[2]:
                t = tmax[0]; tmax[0] += inv[0]; x += step[0]; face = "x"
            elif tmax[1] < tmax[2]:
                t = tmax[1]; tmax[1] += inv[1]; y += step[1]; face = "top" if step[1] < 0 else "bottom"
            else:
                t = tmax[2]; tmax[2] += inv[2]; z += step[2]; face = "z"
        sky = self.sky(d[1])
        if self.night and _hash(px, py, 7) % 997 == 0 and d[1] > 0.05:
            sky = (230, 230, 255)     # a star
        return tuple(sky[i] * trans + tint[i] for i in range(3))

    def hit(self, name, bid, face, x, y, z, o, d, t, px, py):
        """What a ray does at a block: None (passes), ("water"|"glass", colour) or ("solid", shaded colour)."""
        if "water" in name and "bucket" not in name:
            return "water", (40, 82, 190)
        if "glass" in name:
            c = self.color_of(bid)
            return "glass", ((200, 225, 235) if c in (None, "below") else c)
        if "light_block" in name or name in ("barrier", "structure_void", "border_block") or name.startswith("element_"):
            return None
        if any(p in name for p in PLANTS) and "leaves" not in name and "block" not in name:
            if _hash(x, y, z, px, py) % 100 >= PLANT_COVER * 100 or (face == "top" and "tall" not in name and "cane" not in name and "bamboo" not in name):
                return None   # a plant only covers part of its block (and short ones are hardly seen from above)
            c = self.color_of(bid)
            if c is None or c == "below":
                return None
            k = 0.9 + (_hash(x, z, px, py) % 12) / 100.0
            return "solid", (c[0] * k, c[1] * k, c[2] * k)
        c = self.color_of(bid)
        if c is None:
            return None
        if c == "below":   # torches, rails, buttons, ladders: mostly see-through; a torch is a bright dot
            if "torch" in name and _hash(x, y, z, px, py) % 5 == 0:
                return "solid", (255, 214, 120)
            return None
        shade = SHADE.get(face or "top", 1.0)
        # a little texture: each block a touch lighter or darker, and a 4 x 4 pattern on each face
        hx, hy, hz = o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t
        if face == "x":
            ua, ub = hz, hy
        elif face == "z":
            ua, ub = hx, hy
        else:
            ua, ub = hx, hz
        tex = _hash(x, y, z, int(math.floor(ua * 4)), int(math.floor(ub * 4)))
        near = max(0.0, 1.0 - t / 20.0)   # far away the pattern would only flicker, so it fades out
        shade *= 0.93 + (_hash(x, y, z) % 9) / 100.0 + ((tex % 13) - 6) / 140.0 * near
        if "lava" in name or "glowstone" in name or "lantern" in name or "sea_lantern" in name or "shroomlight" in name:
            shade = max(shade, 1.05)
        return "solid", (c[0] * shade, c[1] * shade, c[2] * shade)

    def finish(self, c, t, trans, tint, d):
        fog = min(1.0, (t / self.reach) ** 2) * 0.75
        sky = self.sky(max(0.0, d[1]))
        out = [c[i] * (1 - fog) + sky[i] * fog for i in range(3)]
        if self.night:
            out = [v * 0.45 for v in out]
        return tuple(out[i] * trans + tint[i] for i in range(3))


# ---------- saving and sharing ----------
def pack(pixels):
    """The raw picture, compressed for storage."""
    return zlib.compress(bytes(pixels), 6)


def unpack(blob):
    return zlib.decompress(blob)


def photo_png(raw, size=SIZE, scale=2):
    """A PNG (bytes) of a raw RGB picture, `scale` times bigger with sharp pixels."""
    rows = []
    w = size * scale
    for y in range(size):
        line = bytearray()
        o = y * size * 3
        for x in range(size):
            line += raw[o + x * 3:o + x * 3 + 3] * scale
        row = b"\x00" + bytes(line)
        rows.extend([row] * scale)
    body = zlib.compress(b"".join(rows), 9)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, w, 8, 2, 0, 0, 0)) + chunk(b"IDAT", body)
            + chunk(b"IEND", b""))
