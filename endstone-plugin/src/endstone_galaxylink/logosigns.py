"""Logo Signs: a player's logo or picture on a wall, any size, for shops and businesses.

Three items (blocks pack, resource-pack/draw_logo_signs.py; crafted, or bought in /business > Logo signs):
  Logo Sign          on a wall, in a dark metal frame
  Logo Banner        on a wall, like cloth: folds, hanging in loops from a wooden rod, and a stitched hem
  Hanging Logo Sign  stands on its own: a board one block thick with the picture on both sides, on chains when there is a
                     ceiling up to three blocks above
You place the item where the TOP RIGHT corner goes (as you look at it). A form asks how high and how long it is, then which
logo or picture: your companies' logos and your designs from the website (Galaxy Business > Logo maker), or a photo from your
phone. The picture is scaled to fit. Tap the finished sign to change the picture, the size or the look, or to take it down.

How it is shown. Bedrock can't draw a custom picture on a block, but it can draw a map in an item frame, edge to edge. So a
sign is a grid of item frames (one per block), each with its own 128 x 128 map in it. Endstone can't put an item into a frame,
but Minecraft can load a structure whose frames have maps in them (structure_file, LogoSigns.hang). The structure is one file in
our own blocks pack, written again for every sign: the server only knows files that were there when it started (so on_load
makes it), and "structure delete" makes it read the file again. Frames filled that way are the same as when a player hangs a
map, so the world keeps them. (Up to 2.168.0 the frames were empty and only players' screens were told about the maps.
Minecraft then turns such a frame back into a plain empty one as soon as that part of the world loads again.)
If the structure can't be loaded, the old way is still used: empty frames, and packets (frame_packet) sent now and then.
Players can't take, turn or break the frames or the blocks that hold them: the sign comes down through its menu.

Maps are kept: a picture at one size (an "art") has one map per block, shared by every sign that shows the same thing, and the
maps of an art nobody uses any more are used again for the next one.
"""

import base64
import hashlib
import json
import math
import struct
import threading
import time
import zlib
from pathlib import Path

from endstone.form import ActionForm, Dropdown, ModalForm, Slider, Toggle

from endstone_galaxylink import mapdraw, money, settings, ui
from endstone_galaxylink.safety import alive, area_loaded

try:
    import numpy as np
    from endstone.map import MapRenderer
except Exception:   # older Endstone: no maps, no signs
    np = MapRenderer = None

PX = 128                       # a map is 128 x 128
MAX_HIGH, MAX_LONG = 6, 10
MAX_SIGNS = 40                 # per player (staff: no limit)
MAX_PNG_EDGE = 1024
LOOK = 2                       # goes up when compose() changes, so signs that are up are drawn again
REACH = 72                     # blocks: a sign is sent to players this close
FORGET = 110                   # and sent afresh to a player who went this far away and came back
RESEND = (2, 6, 20)            # seconds after the first time (the game may still be loading the area), then every SLOW
SLOW = 60
MAPS_A_TURN, FRAMES_A_TURN = 3, 20   # per player, each half second
SIGN, BANNER, HANGING = "galaxysmp:logo_sign", "galaxysmp:logo_banner", "galaxysmp:hanging_logo_sign"
KINDS = {SIGN: ("Logo Sign", 75_00), BANNER: ("Logo Banner", 60_00), HANGING: ("Hanging Logo Sign", 120_00)}
FRAME, GLOW = "minecraft:frame", "minecraft:glow_frame"
CHAIN = "minecraft:iron_chain"
BOARDS = [("Dark", "minecraft:gray_concrete"), ("White", "minecraft:white_concrete"), ("Wood", "minecraft:dark_oak_planks")]
FITS = [("whole", "Show the whole picture"), ("fill", "Fill the sign (edges may be cut)"), ("stretch", "Stretch to the sign")]
BACKS = [("auto", "Match the picture", None), ("white", "White", (255, 255, 255)), ("navy", "Navy", (15, 27, 61)), ("black", "Black", (17, 17, 17)),
         ("cream", "Cream", (253, 246, 227)), ("red", "Red", (179, 38, 30)), ("green", "Green", (14, 59, 46)), ("blue", "Blue", (36, 87, 235))]
OUT = {"north": (0, -1), "south": (0, 1), "west": (-1, 0), "east": (1, 0)}      # the way the front of a sign looks
FACE = {"north": 2, "south": 3, "west": 4, "east": 5}                         # the same as an item frame's facing_direction
BACK_OF = {"north": "south", "south": "north", "east": "west", "west": "east"}
FACING = "minecraft:cardinal_direction"
EMPTY = {"minecraft:air", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:snow_layer", "minecraft:deadbush", "minecraft:vine"}
NOT_SOFT = ("bedrock", "sea_lantern", "chiseled")
SOFT = ("slab", "stairs", "fence", "wall_sign", "standing_sign", "hanging_sign", "door", "pane", "bars", "torch", "carpet", "button", "lever", "ladder", "rail", "flower",
        "sapling", "water", "lava", "frame", "chain", "lantern", "candle", "banner", "skull", "head", "pressure_plate", "chest", "_bed", "leaf_litter", "_wall", "cake", "lightning_rod")
WEB = "biz.galaxymc.us"
BLOCKS_PACK = "27c58f05-2465-44d9-98cc-ff4e5bb2a019"     # the uuid in behavior-pack/src/manifest.json
STRUCTURE = "gsmp_logo_sign"
ICON = {"image": "textures/ui/gsmp_mi_image", "photo": "textures/ui/gsmp_mi_camera", "size": "textures/ui/gsmp_mi_move", "look": "textures/ui/gsmp_mi_edit",
        "down": "textures/ui/gsmp_mi_trash", "tip": "textures/ui/gsmp_mi_tip", "sign": "textures/ui/gsmp_mi_store"}


# ---------------------------------------------------------------- where the blocks go
def grid(x, y, z, facing, high, long):
    """[(column, row, x, y, z)] of a picture whose top right corner is at x, y, z and which looks towards `facing`.
    Column 0 is the left edge as you look at it, row 0 the top."""
    ox, oz = OUT[facing]
    lx, lz = -oz, ox              # towards the viewer's left: they look the opposite way to `facing`
    return [(c, r, x + lx * (long - 1 - c), y - r, z + lz * (long - 1 - c)) for r in range(high) for c in range(long)]


def layout(kind, x, y, z, facing, high, long):
    """What a sign is made of: {"tiles": [(col, row, x, y, z, facing)], "board": [(x, y, z)], "holds": [(x, y, z)]}.
    `holds` are blocks of the wall that must be there already."""
    ox, oz = OUT[facing]
    cells = grid(x, y, z, facing, high, long)
    if kind != HANGING:
        return {"tiles": [(c, r, a, b, d, facing) for c, r, a, b, d in cells], "board": [], "holds": [(a - ox, b, d - oz) for _, _, a, b, d in cells]}
    front = [(c, r, a + ox, b, d + oz, facing) for c, r, a, b, d in cells]
    # the back is read from the other side, so its columns run the other way
    back = [(long - 1 - c, r, a - ox, b, d - oz, BACK_OF[facing]) for c, r, a, b, d in cells]
    return {"tiles": front + back, "board": [(a, b, d) for _, _, a, b, d in cells], "holds": []}


def is_soft(t):
    """A block a frame can't hang on (not a full block)."""
    name = t.split(":", 1)[-1]
    return t in EMPTY or (not any(w in name for w in NOT_SOFT) and any(w in name for w in SOFT))


# ---------------------------------------------------------------- the structure
LOCKED_MAP = 6                 # the map item's data value for a locked map, what the game itself gives for one of ours


def structure_file(tiles, glow=False):
    """A .mcstructure with item frames that hold maps. tiles: [(x, y, z, facing, map id)] in the world. Returns the corner to
    load it at and the file. Cells that aren't frames are left out, so what is there stays."""
    def tag(kind, name, body):
        b = name.encode("utf-8")
        return bytes([kind]) + struct.pack("<H", len(b)) + b + body
    byte = lambda name, v: tag(1, name, struct.pack("b", v))
    short = lambda name, v: tag(2, name, struct.pack("<h", v))
    integer = lambda name, v: tag(3, name, struct.pack("<i", v))
    real = lambda name, v: tag(5, name, struct.pack("<f", v))
    string = lambda name, v: tag(8, name, struct.pack("<H", len(v.encode("utf-8"))) + v.encode("utf-8"))
    group = lambda name, *parts: tag(10, name, b"".join(parts) + b"\x00")
    ints = lambda values: b"\x03" + struct.pack(f"<i{len(values)}i", len(values), *values)
    low = tuple(min(t[i] for t in tiles) for i in range(3))
    sx, sy, sz = (max(t[i] for t in tiles) - low[i] + 1 for i in range(3))
    facings = sorted({t[3] for t in tiles})
    cells, inside = [-1] * (sx * sy * sz), []
    for x, y, z, facing, map_id in tiles:
        at = (x - low[0]) * sy * sz + (y - low[1]) * sz + (z - low[2])
        cells[at] = facings.index(facing)
        item = group("Item", byte("Count", 1), short("Damage", LOCKED_MAP), string("Name", "minecraft:filled_map"), byte("WasPickedUp", 0),
                     group("tag", tag(4, "map_uuid", struct.pack("<q", int(map_id)))))
        inside.append(group(str(at), group("block_entity_data", item, real("ItemDropChance", 1.0), real("ItemRotation", 0.0),
                                           string("id", "GlowItemFrame" if glow else "ItemFrame"), byte("isMovable", 1),
                                           integer("x", x - low[0]), integer("y", y - low[1]), integer("z", z - low[2]))))
    blocks = b"".join(string("name", GLOW if glow else FRAME) + group("states", integer("facing_direction", FACE[f]), byte("item_frame_map_bit", 1),
                                                                         byte("item_frame_photo_bit", 0)) + integer("version", 18168865) + b"\x00" for f in facings)
    palette = group("palette", group("default", tag(9, "block_palette", b"\x0a" + struct.pack("<i", len(facings)) + blocks), group("block_position_data", *inside)))
    layers = tag(9, "block_indices", b"\x09" + struct.pack("<i", 2) + ints(cells) + ints([-1] * len(cells)))
    return low, group("", integer("format_version", 1), tag(9, "size", ints([sx, sy, sz])),
                      group("structure", layers, tag(9, "entities", b"\x0a" + struct.pack("<i", 0)), palette), tag(9, "structure_world_origin", ints([0, 0, 0])))


def structure_paths():
    """Where the structure file goes: our blocks pack, in every place a server may load it from."""
    from endstone_galaxylink.ranktags import level_folder
    out = []
    for root in (level_folder() / "behavior_packs", Path.cwd() / "behavior_packs", Path.cwd() / "development_behavior_packs"):
        for manifest in root.glob("*/manifest.json") if root.is_dir() else ():
            try:
                if json.loads(manifest.read_text("utf-8-sig")).get("header", {}).get("uuid") == BLOCKS_PACK:
                    out.append(manifest.parent / "structures" / f"{STRUCTURE}.mcstructure")
            except Exception:
                continue
    return out


def prepare(logger):
    """Before the world opens (on_load): the structure file has to exist by then, or the server never sees it."""
    try:
        for path in structure_paths():
            path.parent.mkdir(exist_ok=True)
            if not path.is_file():
                path.write_bytes(structure_file([(0, 0, 0, "south", 0)])[1])
    except Exception as e:
        logger.warning(f"Logo signs: the blocks pack can't be written to ({e}), so signs are shown the old way.")


# ---------------------------------------------------------------- the packet
def _uvar(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _zig(n, bits=32):
    return _uvar(((n << 1) ^ (n >> (bits - 1))) & ((1 << bits) - 1))


def _text(s):
    b = s.encode("utf-8")
    return _uvar(len(b)) + b


def frame_packet(x, y, z, map_id, glow=False):
    """BlockActorData (packet 56): the item frame at x, y, z holds this map. Position: three signed varints (protocol 1.26);
    then the frame's data as network NBT (little endian, whole numbers as varints)."""
    def tag(kind, name, body):
        return bytes([kind]) + _text(name) + body
    byte = lambda name, v: tag(1, name, struct.pack("b", v))
    short = lambda name, v: tag(2, name, struct.pack("<h", v))
    integer = lambda name, v: tag(3, name, _zig(v))
    real = lambda name, v: tag(5, name, struct.pack("<f", v))
    string = lambda name, v: tag(8, name, _text(v))
    inner = tag(4, "map_uuid", _zig(int(map_id), 64)) + b"\x00"
    item = byte("Count", 1) + short("Damage", LOCKED_MAP) + string("Name", "minecraft:filled_map") + byte("WasPickedUp", 0) + tag(10, "tag", inner) + b"\x00"
    body = (integer("BlockEntityVersion", 0) + tag(10, "Item", item) + real("ItemDropChance", 1.0) + real("ItemRotation", 0.0) + string("id", "GlowItemFrame" if glow else "ItemFrame")
            + integer("x", x) + integer("y", y) + integer("z", z) + b"\x00")
    return _zig(x) + _zig(y) + _zig(z) + b"\x0a" + _text("") + body


# ---------------------------------------------------------------- the picture
def read_png(data):
    """A PNG as an RGBA array. Reads what the website writes (8-bit RGB or RGBA, rows with filter none, sub or up), so it is
    quick even for a big picture; anything else is refused."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    at, body, head = 8, [], None
    while at + 8 <= len(data):
        n, kind = struct.unpack(">I4s", data[at:at + 8])
        part = data[at + 8:at + 8 + n]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", part)
        elif kind == b"IDAT":
            body.append(part)
        elif kind == b"IEND":
            break
        at += 12 + n
    if head is None:
        raise ValueError("no header")
    w, h, depth, colour, _, _, lace = head
    if depth != 8 or colour not in (2, 6) or lace or not (0 < w <= MAX_PNG_EDGE and 0 < h <= MAX_PNG_EDGE):
        raise ValueError("a kind of PNG that isn't used here")
    n = 3 if colour == 2 else 4
    row = w * n
    want = (row + 1) * h
    raw = zlib.decompressobj().decompress(b"".join(body), want)
    if len(raw) != want:
        raise ValueError("cut off")
    lines = np.frombuffer(raw, np.uint8).reshape(h, row + 1)
    filters, px = lines[:, 0], lines[:, 1:].reshape(h, w, n)
    if (filters > 2).any():
        raise ValueError("a row filter that isn't used here")
    if (filters == 0).all():
        out = px
    elif (filters == 1).all():
        out = np.cumsum(px, axis=1, dtype=np.uint8)
    elif (filters == 2).all():
        out = np.cumsum(px, axis=0, dtype=np.uint8)
    else:
        out = np.empty_like(px)
        for y in range(h):
            line = np.cumsum(px[y], axis=0, dtype=np.uint8) if filters[y] == 1 else px[y]
            out[y] = line + out[y - 1] if filters[y] == 2 and y else line
    if n == 3:
        out = np.dstack([out, np.full((h, w), 255, np.uint8)])
    return np.ascontiguousarray(out)


def _weights(src, dst):
    """How much each source pixel counts in each new pixel (a triangle filter: smooth both when shrinking and growing)."""
    k = src / dst
    wide = max(1.0, k)
    at = (np.arange(dst, dtype=np.float32)[:, None] + 0.5) * k - 0.5
    w = np.maximum(0.0, 1.0 - np.abs(at - np.arange(src, dtype=np.float32)[None, :]) / wide)
    return (w / np.maximum(w.sum(axis=1, keepdims=True), 1e-6)).astype(np.float32)


def resize(img, w, h):
    """An RGBA picture at a new size, as floats with the colour already multiplied by its alpha."""
    a = img.astype(np.float32)
    a[..., :3] *= a[..., 3:4] / 255.0
    wy, wx = _weights(img.shape[0], h), _weights(img.shape[1], w)
    return np.stack([wy @ a[..., c] @ wx.T for c in range(4)], axis=-1)


def back_colour(img):
    """The colour behind a picture: its own edge colour when it has a solid edge, else white (navy behind a white logo)."""
    edge = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])
    if (edge[:, 3] > 200).mean() > 0.9:
        return tuple(int(v) for v in np.median(edge[:, :3], axis=0))
    seen = img[img[..., 3] > 128]
    if len(seen) and seen[:, :3].mean() > 200:
        return (15, 27, 61)
    return (255, 255, 255)


def trim(img):
    """Cuts off the empty edges around a logo (see-through, or one plain colour), so it is as big as it can be on the sign.
    A photo, or anything else without an empty edge, stays as it is."""
    if (img[..., 3] < 16).any():
        full = img[..., 3] >= 16
    else:
        corners = img[[0, 0, -1, -1], [0, -1, 0, -1], :3].astype(np.int16)
        if np.abs(corners - corners[0]).max() > 12:
            return img
        full = np.abs(img[..., :3].astype(np.int16) - corners[0]).max(axis=2) > 24
    ys, xs = np.flatnonzero(full.any(axis=1)), np.flatnonzero(full.any(axis=0))
    if not len(ys) or not len(xs):
        return img
    return img[ys[0]:ys[-1] + 1, xs[0]:xs[-1] + 1]


def _frame_look(out):
    """A Logo Sign's metal frame: dark outside, a bright edge where light falls on it, and a soft shadow on the picture."""
    H, W = out.shape[:2]
    for i in range(8, 13):                       # the shadow under the top and left of the frame
        dark = 1.0 - 0.16 * (13 - i) / 5
        out[i, i:W - 8] *= dark
        out[i + 1:H - 8, i] *= dark
    top = ((22, 25, 31), (92, 100, 114), (72, 79, 92), (58, 64, 76), (52, 58, 69), (46, 51, 61), (34, 38, 46), (20, 23, 28))
    low = ((16, 18, 23), (38, 42, 51), (44, 49, 59), (48, 53, 64), (52, 58, 69), (58, 64, 76), (84, 92, 106), (24, 27, 33))
    for i, (a, b) in enumerate(zip(top, low)):   # from the outside in
        out[i, i:W - i] = out[i:H - i, i] = a
        out[H - 1 - i, i:W - i] = out[i:H - i, W - 1 - i] = b


def _cloth_look(out):
    """A Logo Banner's cloth: a wooden rod it hangs from in loops, folds that get deeper lower down, and a stitched hem."""
    H, W = out.shape[:2]
    x, y = np.arange(W, dtype=np.float32), np.linspace(0.35, 1.0, H, dtype=np.float32)
    wave = 0.6 * np.cos(x * 2 * math.pi / 64) + 0.4 * np.cos(x * 2 * math.pi / 149 + 1.3)
    out *= (1.0 + 0.085 * wave[None, :] * y[:, None])[..., None]
    out[:, :3] *= 0.8
    out[:, -3:] *= 0.8
    out[H - 12:H - 11] *= 0.7                    # the hem and its stitches
    out[H - 8:H - 6, (np.arange(W) % 12) < 7] *= 0.72
    out[H - 2:] *= 0.62
    cloth = out[14:15].copy()
    loops = (np.arange(W) % 64 >= 20) & (np.arange(W) % 64 < 44)
    wood = np.array([(60, 38, 20), (150, 104, 62), (176, 126, 78), (158, 112, 68), (136, 94, 55), (116, 78, 44), (94, 62, 34), (70, 45, 24), (44, 28, 15)], np.float32)
    out[:2] = (30, 30, 34)
    out[2:11] = wood[:, None]
    out[11:15] *= np.array([0.55, 0.68, 0.8, 0.9], np.float32)[:, None, None]
    shade = np.array([0.72, 0.9, 1.0, 1.0, 0.97, 0.94, 0.9, 0.87, 0.84, 0.82, 0.8, 0.82, 0.86, 0.9, 0.95], np.float32)
    out[:15, loops] = (cloth * shade[:, None, None])[:, loops]


def compose(img, long, high, kind=SIGN, fit="whole", back="auto"):
    """The finished picture of a sign: (high * 128, long * 128, 3)."""
    W, H = long * PX, high * PX
    bg = next((c for k, _, c in BACKS if k == back), None) or back_colour(img)
    # what the frame or the rod and hem cover: the picture goes inside it
    left, top, below = (6, 18, 14) if kind == BANNER else (8, 8, 8)
    if fit == "whole":
        cut = trim(img)
        # a logo gets some air around it; a picture that fills its own edges may touch the frame
        room = 0 if cut.shape == img.shape and (img[..., 3] > 250).all() else round(min(W, H) * 0.06)
        # with its own background gone (cut off, on another colour) a picture would look pasted on: then it stays whole
        img = cut if back == "auto" or (img[..., 3] < 16).any() else img
    else:
        room = 0
    iw, ih = W - 2 * left, H - top - below
    h0, w0 = img.shape[:2]
    if fit == "stretch":
        w, h = iw, ih
    else:
        k = (max if fit == "fill" else min)((iw - 2 * room) / w0, (ih - 2 * room) / h0)
        w, h = max(1, round(w0 * k)), max(1, round(h0 * k))
    if fit == "fill":      # cut the source first, so a very long picture isn't blown up whole
        cw, ch = min(w0, max(1, round(iw / k))), min(h0, max(1, round(ih / k)))
        x0, y0 = (w0 - cw) // 2, (h0 - ch) // 2
        img, w, h = img[y0:y0 + ch, x0:x0 + cw], iw, ih
    out = np.empty((H, W, 3), np.float32)
    out[:] = bg
    px = resize(img, w, h)
    x, y = left + (iw - w) // 2, top + (ih - h) // 2
    part = out[y:y + h, x:x + w]
    part *= 1.0 - px[..., 3:4] / 255.0
    part += px[..., :3]
    np.clip(out, 0, 255, out=out)
    (_cloth_look if kind == BANNER else _frame_look)(out)
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def read_source(kind, data):
    """A saved picture (a website PNG, or a phone photo) as an RGBA array."""
    if kind != "photo":
        return read_png(data)
    rgb = np.frombuffer(zlib.decompress(data), np.uint8).reshape(PX, PX, 3)
    return np.dstack([rgb, np.full((PX, PX), 255, np.uint8)])


if MapRenderer is not None:
    class _TileRenderer(MapRenderer):
        """Draws one block of an art on its map (the same for everyone)."""

        def __init__(self, owner, art, col, row):
            super().__init__(False)
            self.owner, self.art, self.col, self.row = owner, art, col, row

        def render(self, view, canvas, player):
            try:
                px = self.owner.pixels(self.art)
                if px is not None:
                    y, x = self.row * PX, self.col * PX
                    mapdraw.draw(canvas, px[y:y + PX, x:x + PX])
            except Exception as e:
                self.owner.warn(f"drawing: {e}")


# ---------------------------------------------------------------- the signs
class LogoSigns:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS logo_src (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, data BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS logo_art (id TEXT PRIMARY KEY, high INTEGER NOT NULL, long INTEGER NOT NULL, data BLOB NOT NULL, maps TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS logo_signs (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
        """)
        self.db.commit()
        self.signs = {i: json.loads(b) for i, b in self.db.execute("SELECT id, body FROM logo_signs")}
        self.maps = {i: json.loads(m) for i, m in self.db.execute("SELECT id, maps FROM logo_art")}   # art id -> map ids, row by row
        self.cache = {}        # art id -> its pixels (the last few used)
        self.renderers = {}    # map id -> renderer (kept so it isn't garbage collected)
        self.views = {}        # map id -> MapView
        self.tiles, self.held = {}, {}   # (dim, x, y, z) -> sign id: the sign's own blocks, and the wall behind it
        self.seen = {}         # player -> {sign id: [step, next time]}
        self.queue = {}        # player -> [("map", map id) | ("frame", sign id, tile index)]
        self.busy = set()      # players whose picture is being fetched
        self.last = {}
        self.warned = set()
        self.turn = 0
        self.stuck = False     # True when structures can't be loaded here: signs are shown with packets instead
        for sid, s in self.signs.items():
            self._index(sid, s)

    def warn(self, text):
        if text not in self.warned and len(self.warned) < 50:
            self.warned.add(text)
            self.plugin.logger.warning(f"Logo signs: {text}")

    # ---------- records ----------
    @staticmethod
    def plan_of(s):
        return layout(s["kind"], s["x"], s["y"], s["z"], s["facing"], s["high"], s["long"])

    def _index(self, sid, s, on=True):
        plan = self.plan_of(s)
        s["_tiles"] = plan["tiles"] if on else []
        own = [t[2:5] for t in plan["tiles"]] + plan["board"] + [tuple(c) for c in s.get("chains") or []]
        for table, cells in ((self.tiles, own), (self.held, plan["holds"])):
            for c in cells:
                k = (s["dim"], *c)
                if on:
                    table[k] = sid
                elif table.get(k) == sid:
                    del table[k]
        if not on:   # another sign may hang on the same wall block from the other side
            for oid, o in self.signs.items():
                if oid != sid and o["dim"] == s["dim"] and o["kind"] != HANGING and abs(o["x"] - s["x"]) < 32 and abs(o["z"] - s["z"]) < 32:
                    for c in self.plan_of(o)["holds"]:
                        self.held[(o["dim"], *c)] = oid

    def _save(self, sid, s):
        body = json.dumps({k: v for k, v in s.items() if not k.startswith("_")})
        self.db.execute("INSERT INTO logo_signs (id, body) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body", (sid, body))
        self.db.commit()

    def forget(self, sid):
        """The sign's record goes (its blocks are already gone, or are being taken away)."""
        s = self.signs.get(sid)
        if s is None:
            return
        self._index(sid, s, False)
        del self.signs[sid]
        self.db.execute("DELETE FROM logo_signs WHERE id = ?", (sid,))
        self.db.commit()
        for seen in self.seen.values():
            seen.pop(sid, None)
        self.tidy()

    def tidy(self):
        """Arts and pictures no sign uses any more: their maps are kept for the next art."""
        arts, srcs = {s["art"] for s in self.signs.values()}, {s["src"] for s in self.signs.values()}
        free = self.eco.get_config("logo_free_maps") or []
        gone = [a for a in self.maps if a not in arts]
        for a in gone:
            free += self.maps.pop(a)
            self.cache.pop(a, None)
            self.db.execute("DELETE FROM logo_art WHERE id = ?", (a,))
        if gone:
            self.eco.set_config("logo_free_maps", free)
        for (h,) in self.db.execute("SELECT hash FROM logo_src").fetchall():
            if h not in srcs:
                self.db.execute("DELETE FROM logo_src WHERE hash = ?", (h,))
        self.db.commit()

    # ---------- maps ----------
    def pixels(self, art):
        px = self.cache.pop(art, None)
        if px is None:
            row = self.db.execute("SELECT high, long, data FROM logo_art WHERE id = ?", (art,)).fetchone()
            if not row:
                return None
            px = np.frombuffer(zlib.decompress(row[2]), np.uint8).reshape(row[0] * PX, row[1] * PX, 3)
        self.cache[art] = px                      # most recently used last
        while len(self.cache) > 12:
            self.cache.pop(next(iter(self.cache)))
        return px

    def _attach(self, view, art, col, row):
        for r in list(view.renderers):
            view.remove_renderer(r)
        rend = _TileRenderer(self, art, col, row)
        view.add_renderer(rend)
        try:
            view.locked = True
            view.is_unlimited_tracking = False
        except Exception:
            pass
        self.renderers[int(view.id)], self.views[int(view.id)] = rend, view

    def setup(self):
        """A few seconds after start: every art draws on its maps again."""
        if MapRenderer is None:
            return
        self.tidy()
        for art, high, long in self.db.execute("SELECT id, high, long FROM logo_art").fetchall():
            for i, mid in enumerate(self.maps.get(art) or []):
                try:
                    v = self.plugin.server.get_map(int(mid))
                    if v is None:                 # the world lost this map: make a new one in its place
                        v = self._new_map()
                        self.maps[art][i] = int(v.id)
                        self.db.execute("UPDATE logo_art SET maps = ? WHERE id = ?", (json.dumps(self.maps[art]), art))
                    self._attach(v, art, i % long, i // long)
                except Exception as e:
                    self.warn(f"map {mid}: {e}")
        self.db.commit()
        self.freshen()

    def freshen(self):
        """Signs from before the look changed (LOOK) get the new look: their pictures are made again from the saved source, in
        the background, on the same maps."""
        if self.eco.get_config("logo_look") == LOOK:
            return
        jobs = {}
        for s in self.signs.values():
            src = self.source(s)
            if src and s["art"] in self.maps:
                jobs[s["art"]] = (src, s["long"], s["high"], s["kind"], s["look"].get("fit", "whole"), s["look"].get("back", "auto"))

        def work():
            for art, (src, *how) in jobs.items():
                try:
                    px = compose(read_source(*src), *how)
                except Exception as e:
                    self.plugin.logger.warning(f"Logo signs: a sign couldn't get the new look ({e})")
                    continue
                self.plugin.server.scheduler.run_task(self.plugin, lambda a=art, p=px: self._redrawn(a, p))
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.eco.set_config("logo_look", LOOK))
        threading.Thread(target=work, daemon=True).start()

    def _redrawn(self, art, px):
        if art not in self.maps:
            return
        self.db.execute("UPDATE logo_art SET data = ? WHERE id = ?", (zlib.compress(px.tobytes(), 6), art))
        self.db.commit()
        self.cache[art] = px
        for sid, s in self.signs.items():        # players who already have the old picture get this one
            if s["art"] == art:
                for seen in self.seen.values():
                    seen.pop(sid, None)

    def _new_map(self):
        server = self.plugin.server
        return server.create_map(server.level.get_dimension("Overworld"))

    def add_art(self, art, high, long, px):
        """The maps for a finished picture (nothing to do when a sign already shows exactly this)."""
        if art in self.maps:
            return
        free, ids = self.eco.get_config("logo_free_maps") or [], []
        self.db.execute("INSERT OR REPLACE INTO logo_art (id, high, long, data, maps) VALUES (?, ?, ?, ?, '[]')", (art, high, long, zlib.compress(px.tobytes(), 6)))
        self.cache[art] = px
        for i in range(high * long):
            v = None
            while free and v is None:
                mid = int(free.pop())
                v = self.views.get(mid) or self.plugin.server.get_map(mid)
            v = v or self._new_map()
            self._attach(v, art, i % long, i // long)
            ids.append(int(v.id))
        self.eco.set_config("logo_free_maps", free)
        self.maps[art] = ids
        self.db.execute("UPDATE logo_art SET maps = ? WHERE id = ?", (json.dumps(ids), art))
        self.db.commit()

    # ---------- blocks ----------
    def _dim(self, name):
        return next((d for d in self.plugin.server.level.dimensions if d.name == name), None)

    def _loaded(self, dim, cells):
        cells = list(cells)
        xs, zs = [c[0] for c in cells], [c[2] for c in cells]
        return area_loaded(dim, min(xs), min(zs), max(xs), max(zs))

    def _set(self, dim, cell, block, states=None):
        dim.get_block_at(*cell).set_data(self.plugin.server.create_block_data(block, states) if states else self.plugin.server.create_block_data(block), False)

    def _frame(self, dim, tile, lit):
        self._set(dim, tile[2:5], GLOW if lit else FRAME, {"facing_direction": FACE[tile[5]], "item_frame_map_bit": True, "item_frame_photo_bit": False})

    @staticmethod
    def _holds_map(dim, cell):
        """Does this frame have a map in it? (The game turns this off by itself on an empty frame.)"""
        return bool(dict(dim.get_block_at(*cell).data.block_states).get("item_frame_map_bit"))

    def _run(self, command):
        """Runs a server command quietly. Returns what went wrong, or None."""
        from endstone.command import CommandSenderWrapper
        errors, server = [], self.plugin.server
        server.dispatch_command(CommandSenderWrapper(server.command_sender, on_message=lambda m: None, on_error=lambda m: errors.append(m)), command)
        return errors or None

    def hang(self, dim, s, which=None):
        """Puts the frames of a sign up with their maps in them (which: tile numbers, None = all)."""
        maps, lit = self.maps.get(s["art"]) or [], bool(s["look"].get("lit"))
        tiles = [(i, t) for i, t in enumerate(s["_tiles"]) if which is None or i in which]
        if not self.stuck and maps:
            try:
                corner, data = structure_file([(*t[2:5], t[5], maps[t[1] * s["long"] + t[0]]) for _, t in tiles], lit)
                paths = structure_paths()
                for path in paths:
                    path.parent.mkdir(exist_ok=True)
                    path.write_bytes(data)
                name = s["dim"].lower()
                where = "nether" if "nether" in name else "the_end" if "end" in name else "overworld"
                self._run(f"structure delete {STRUCTURE}")       # so the file is read again
                wrong = self._run(f"execute in {where} run structure load {STRUCTURE} {corner[0]} {corner[1]} {corner[2]}") if paths else "the blocks pack wasn't found"
                if not wrong and all(self._holds_map(dim, t[2:5]) for _, t in tiles):
                    s["real"] = True
                    return
                self.warn(f"frames with maps couldn't be loaded ({wrong or 'the frames are not there'}), so signs are shown the old way until the next restart")
            except Exception as e:
                self.warn(f"frames with maps couldn't be made ({e}), so signs are shown the old way until the next restart")
            self.stuck = True
        s["real"] = False
        for _, t in tiles:
            self._frame(dim, t, lit)

    def problem(self, player, s, own=()):
        """Why a sign can't go here, or None. `own` are cells that already belong to it (or hold the item that was placed)."""
        dim, plan = self._dim(s["dim"]), self.plan_of(s)
        cells = [t[2:5] for t in plan["tiles"]] + plan["board"]
        if dim is None or not self._loaded(dim, cells + plan["holds"]):
            return "Part of that is too far away. Stand closer and try again."
        if min(c[1] for c in cells) < -64 or max(c[1] for c in cells) > 319:
            return "That doesn't fit in the world."
        plots = self.plugin.plots
        home = plots.at(s["dim"], s["x"], s["y"], s["z"])
        if not plots.may_build(player, home):
            return "You can't build here."
        home_id = home["id"] if home else None
        size = f"{s['high']} high by {s['long']} long"
        for c in cells:
            p = plots.at(s["dim"], *c)
            if (p["id"] if p else None) != home_id and not player.is_op:
                return f"A sign {size} would go past the edge of the plot. Make it smaller, or place it further in."
            if c not in own and str(dim.get_block_at(*c).type) not in EMPTY:
                return (f"There's something in the way for a sign {size}. It goes left and down from the corner you placed"
                        + (", and needs one free block in front and behind." if s["kind"] == HANGING else "."))
        for c in plan["holds"]:
            if is_soft(str(dim.get_block_at(*c).type)):
                return f"A sign {size} needs a wall of full blocks behind all of it. It goes left and down from the corner you placed."
        return None

    def _chains(self, dim, s):
        """The chain blocks from the board's two top ends to a ceiling up to three blocks above it ([] when there is none)."""
        top = [c for c in self.plan_of(s)["board"] if c[1] == s["y"]]
        home = self.plugin.plots.at(s["dim"], s["x"], s["y"], s["z"])
        out = []
        for x, y, z in {top[0], top[-1]}:
            up = []
            for dy in range(1, 5):
                c = (x, y + dy, z)
                p = self.plugin.plots.at(s["dim"], *c)
                if c[1] > 319 or (p["id"] if p else None) != (home["id"] if home else None):
                    up = []
                    break
                t = str(dim.get_block_at(*c).type)
                if t not in EMPTY:
                    if is_soft(t):
                        up = []
                    break
                up.append(c)
            else:
                up = []
            out += up
        return out

    def build(self, s):
        """Puts a sign's blocks in the world."""
        dim, plan = self._dim(s["dim"]), self.plan_of(s)
        for c in plan["board"]:
            self._set(dim, c, s["look"].get("board") or BOARDS[0][1])
        for c in s.get("chains") or []:
            self._set(dim, tuple(c), CHAIN, {"pillar_axis": "y"})
        self.hang(dim, s)

    def clear(self, s):
        """Takes a sign's blocks away. Only what is really still the sign: frames first, so nothing falls off."""
        dim, plan = self._dim(s["dim"]), self.plan_of(s)
        for t in plan["tiles"]:
            if str(dim.get_block_at(*t[2:5]).type) in (FRAME, GLOW):
                self._set(dim, t[2:5], "minecraft:air")
        board = s["look"].get("board") or BOARDS[0][1]
        for c in plan["board"]:
            if str(dim.get_block_at(*c).type) == board:
                self._set(dim, c, "minecraft:air")
        for c in s.get("chains") or []:
            if str(dim.get_block_at(*c).type) == CHAIN:
                self._set(dim, tuple(c), "minecraft:air")

    def _standing(self, dim, s):
        return sum(1 for t in s["_tiles"] if str(dim.get_block_at(*t[2:5]).type) in (FRAME, GLOW))

    def _sweep(self, dim, s):
        """Frames that fell off as items (a wall that can't hold them): never left lying around."""
        near = {t[2:5] for t in s["_tiles"]}
        for a in dim.actors:
            try:
                if str(a.type) == "minecraft:item" and money.item_id(a.item_stack) in (FRAME, GLOW, "minecraft:filled_map"):
                    l = a.location
                    if any(abs(l.x - x - 0.5) < 2 and abs(l.y - y) < 3 and abs(l.z - z - 0.5) < 2 for x, y, z in near):
                        a.remove()
            except Exception:
                continue

    # ---------- placing one ----------
    def _debounce(self, p, wait=0.5):
        now, k = time.time(), str(p.unique_id)
        if now - self.last.get(k, 0) < wait:
            return False
        self.last[k] = now
        return True

    def on_placed(self, event):
        """After a place that the plot rules allowed: one of our items opens its form."""
        try:
            b = event.block_replaced
        except Exception:
            b = getattr(event, "block", None)
        if b is None or MapRenderer is None:
            return
        where, uid = (b.dimension.name, b.x, b.y, b.z), event.player.unique_id

        def look():
            p, dim = alive(self.plugin, uid), self._dim(where[0])
            if p is not None and dim is not None and self._loaded(dim, [where[1:]]) and str(dim.get_block_at(*where[1:]).type) in KINDS:
                self.start(p, where)
        self.plugin.server.scheduler.run_task(self.plugin, look, delay=4)

    def on_interact(self, event):
        """Taps on a sign, or on an item that is placed but not set up yet. True when handled."""
        from endstone.event import PlayerInteractEvent
        if not getattr(event, "has_block", False):
            return False
        b, p = event.block, event.player
        k = (b.dimension.name, b.x, b.y, b.z)
        right = event.action == PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK
        sid = self.tiles.get(k)
        if sid is not None:
            event.is_cancelled = True
            self.refresh(sid, k)
            if right and self._debounce(p):
                self.tap(p, sid)
            return True
        if right and str(b.type) in KINDS and not (event.has_item and p.is_sneaking):
            event.is_cancelled = True
            if self._debounce(p):
                if self.plugin.plots.may_build(p, self.plugin.plots.at(*k)):
                    self.start(p, k)
                else:
                    ui.say(p, "info", "This sign isn't set up yet.")
            return True
        return False

    def on_break(self, event):
        """A sign's blocks, and the wall blocks that hold it, stay until the sign is taken down. True when stopped."""
        b, p = event.block, event.player
        k = (b.dimension.name, b.x, b.y, b.z)
        sid = self.tiles.get(k)
        wall = sid is None
        if wall:
            sid = self.held.get(k)
        s = self.signs.get(sid)
        if s is None:
            return False
        event.is_cancelled = True
        self.refresh(sid, None if wall else k)
        if self.may_manage(p, s):
            ui.say(p, "info", f"{'This wall holds a ' + KINDS[s['kind']][0] + '. ' if wall else ''}Tap the sign to change it or take it down.")
        else:
            ui.say(p, "bad", "This sign isn't yours.")
        return True

    def on_explode(self, event):
        """An explosion that would break a sign or its wall is cancelled as a whole. (Never change event.block_list: that has
        crashed the server, see plots.on_explode.)"""
        if not self.signs or event.is_cancelled:
            return
        for b in event.block_list:
            k = (b.dimension.name, b.x, b.y, b.z)
            if k in self.tiles or k in self.held:
                event.is_cancelled = True
                return

    def may_manage(self, p, s):
        if p.is_op:
            return True
        plot = self.plugin.plots.at(s["dim"], s["x"], s["y"], s["z"])
        if plot is None:
            return s["owner"] == str(p.xuid)
        return self.plugin.plots.may_build(p, plot)

    def start(self, player, where):
        """The first form: what goes here, and how big."""
        dim_name, x, y, z = where
        dim = self._dim(dim_name)
        block = dim.get_block_at(x, y, z)
        kind = str(block.type)
        facing = str(dict(block.data.block_states).get(FACING) or "south")
        if kind not in KINDS or facing not in OUT:
            return
        if not player.is_op and sum(1 for s in self.signs.values() if s["owner"] == str(player.xuid)) >= MAX_SIGNS:
            return ui.say(player, "bad", f"You have {MAX_SIGNS} signs up already. Take one down first.")
        s = {"kind": kind, "dim": dim_name, "x": x, "y": y, "z": z, "facing": facing, "high": 2, "long": 3, "look": {"fit": "whole", "back": "auto"},
             "owner": str(player.xuid), "owner_name": player.name}
        self.size_form(player, s, "What would you like to put here? First pick a size. This is the top right corner: the sign goes left and down from here.",
                       lambda p, s2: self.pick(p, s2, lambda p2, src, name: self.put_up(p2, s2, src, name)), "Next: pick a picture", own=[(x, y, z)], extras=True)

    def size_form(self, player, s, text, then, button, own, extras=False):
        controls = [Slider(f"{text}\n\nBlocks high", 1, MAX_HIGH, 1, s["high"]), Slider("Blocks long", 1, MAX_LONG, 1, s["long"])]
        if extras:
            controls.append(Toggle("Light it up (bright at night)", bool(s["look"].get("lit"))))
            if s["kind"] == HANGING:
                controls.append(Dropdown("Board", [n for n, _ in BOARDS], 0))

        def submit(p, data):
            try:
                v = json.loads(data)
                high, long = int(float(v[0])), int(float(v[1]))
            except (ValueError, IndexError, TypeError):
                return ui.say(p, "bad", "That didn't work. Try again.")
            new = {**s, "high": max(1, min(MAX_HIGH, high)), "long": max(1, min(MAX_LONG, long)), "look": dict(s["look"])}
            if extras:
                new["look"]["lit"] = bool(v[2])
                if s["kind"] == HANGING:
                    new["look"]["board"] = BOARDS[max(0, min(len(BOARDS) - 1, int(v[3])))][1]
            why = self.problem(p, new, own)
            if why and extras:      # placed on the ground, or low on a wall: the sign slides up until it fits
                for up in range(1, new["high"]):
                    higher = {**new, "y": s["y"] + up, "_piece": (s["x"], s["y"], s["z"])}
                    if not self.problem(p, higher, own):
                        new, why = higher, None
                        break
            if why:
                ui.say(p, "bad", why)
                if extras:
                    ui.say(p, "info", "Tap the corner piece to try another size.")
                return
            then(p, new)
        player.send_form(ModalForm(title=ui.title(KINDS[s["kind"]][0], "money"), controls=controls, submit_button=button, on_submit=submit))

    # ---------- choosing the picture ----------
    def pick(self, player, s, then):
        """The list of logos and pictures. then(p, (kind, bytes), name) with the one they picked."""
        def got(p, a):
            form = ActionForm(title=ui.title("Pick a logo or picture", "money"), content=ui.intro(
                f"It is scaled to fit {s['high']} high by {s['long']} long." if a.get("ok") else str(a.get("error") or "Your logos couldn't load. Try again in a moment.")))
            used = set()
            for c in a.get("companies") or []:
                key = c.get("logoKey")
                if key:
                    used.add(key)
                    url = f"{settings.WEBSITE}/img/networks/{key[4:]}.png" if key.startswith("net-") else f"{settings.WEBSITE}/api/biz/logos/{key}"
                    form.add_button(ui.button(c["name"], "Company logo"), icon=url, on_click=lambda p2, k=key, n=c["name"]: self.fetch(p2, k, n, then))
            for d in a.get("designs") or []:
                if d["key"] not in used:
                    form.add_button(ui.button(d.get("name") or "Design", "Logo" if d.get("kind") == "logo" else "Picture"), icon=f"{settings.WEBSITE}/api/biz/logos/{d['key']}",
                                    on_click=lambda p2, k=d["key"], n=d.get("name") or "Design": self.fetch(p2, k, n, then))
            for pid, place, data in self.photos(p):
                form.add_button(ui.button(f"Photo {pid}", place or "From your phone"), icon=ICON["photo"],
                                on_click=lambda p2, i=pid, blob=data: then(p2, ("photo", bytes(blob)), f"Photo {i}"))
            form.add_button(ui.button("Make a logo or upload a picture", "On " + WEB), icon=ICON["tip"], on_click=self.how_to)
            ui.close(form)
            p.send_form(form)
        self.plugin.business.ask(player, "GET", "/api/biz/designs", None, got)

    def photos(self, p):
        try:
            return self.db.execute("SELECT id, place, data FROM phone_photos WHERE xuid = ? AND deleted = 0 ORDER BY taken DESC LIMIT 12", (str(p.xuid),)).fetchall()
        except Exception:
            return []

    def how_to(self, player):
        form = ActionForm(title=ui.title("Make a logo", "money"), content=ui.page([
            ui.intro("Logos are made on the website, and show up here right away.", divider=False),
            f"§f1. §7Open §b{WEB}§7 and sign in.\n§f2. §7For your company: open it, then §fLogo and brand§7.\n§f3. §7Just for you: tap your picture, §fSettings§7, then §fLogo maker§7.\n§f4. §7Make a logo or upload a picture, then tap this sign's corner piece again."]))
        ui.close(form)
        player.send_form(form)

    def fetch(self, player, key, name, then):
        def got(p, a):
            if self.plugin.business.failed(p, a):
                return
            try:
                data = base64.b64decode(a["png"])
            except Exception:
                return ui.say(p, "bad", "That picture couldn't be read. Save it again on the website.")
            then(p, ("png", data), name)
        self.plugin.business.ask(player, "GET", f"/api/biz/designs/{key}/game", None, got)

    # ---------- making it ----------
    def render(self, player, s, src, done):
        """Works out the picture on a background thread, then done(p, art id, pixels) on the main thread."""
        uid, k = player.unique_id, str(player.unique_id)
        if k in self.busy:
            return ui.say(player, "info", "Your last sign is still being made. One moment.")
        self.busy.add(k)
        look = s["look"]
        label = json.dumps([s["src"], s["kind"] == BANNER, s["high"], s["long"], look.get("fit"), look.get("back")])
        art = hashlib.sha1(label.encode()).hexdigest()

        def work():
            px = None
            try:
                px = compose(read_source(*src), s["long"], s["high"], s["kind"], look.get("fit", "whole"), look.get("back", "auto"))
            except Exception as e:
                self.plugin.logger.warning(f"Logo signs: a picture couldn't be read ({e})")

            def back():
                self.busy.discard(k)
                p = alive(self.plugin, uid)
                if p is None:
                    return
                if px is None:
                    return ui.say(p, "bad", "That picture couldn't be read. Save it again on the website.")
                done(p, art, px)
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    @staticmethod
    def with_source(s, src, name):
        return {**s, "src": hashlib.sha1(src[1]).hexdigest(), "name": str(name).replace("§", "")[:40]}

    def put_up(self, player, s, src, name):
        """A new sign, from the item that was placed at its corner."""
        s = self.with_source(s, src, name)
        corner = s.pop("_piece", None) or (s["x"], s["y"], s["z"])     # where the placed item is

        def done(p, art, px):
            dim = self._dim(s["dim"])
            if not self._loaded(dim, [corner]) or str(dim.get_block_at(*corner).type) != s["kind"]:
                return ui.say(p, "bad", "The corner piece isn't there any more.")
            why = self.problem(p, s, [corner])
            if why:
                return ui.say(p, "bad", why)
            self._set(dim, corner, "minecraft:air")
            sid = self._raise(s, art, src, px)
            self._check_later(p, sid, new=True)
        self.render(player, s, src, done)

    def _raise(self, s, art, src, px, sid=None):
        dim = self._dim(s["dim"])
        s = {**s, "art": art, "made": s.get("made") or time.time()}
        s["chains"] = [list(c) for c in self._chains(dim, s)] if s["kind"] == HANGING else []
        self.db.execute("INSERT OR IGNORE INTO logo_src (hash, kind, data) VALUES (?, ?, ?)", (s["src"], src[0], src[1]))
        self.add_art(art, s["high"], s["long"], px)
        if sid is None:
            sid = self.db.execute("INSERT INTO logo_signs (body) VALUES ('{}')").lastrowid
        self.signs[sid] = s
        self._index(sid, s)
        self.build(s)
        self._save(sid, s)
        for seen in self.seen.values():
            seen.pop(sid, None)
        return sid

    def _check_later(self, player, sid, new):
        """Half a second later: do all the frames hold? If the wall can't carry them, the sign comes down again."""
        uid = player.unique_id

        def check():
            s = self.signs.get(sid)
            if s is None:
                return
            p, dim = alive(self.plugin, uid), self._dim(s["dim"])
            if not self._loaded(dim, [t[2:5] for t in s["_tiles"]]):
                return
            if self._standing(dim, s) == len(s["_tiles"]):
                if p is not None:
                    ui.say(p, "good", f"Your {KINDS[s['kind']][0]} is up. Tap it any time to change it." if new else "Your sign is changed.")
                return
            self._sweep(dim, s)
            self.take_down(sid, p)
            if p is not None:
                ui.say(p, "bad", "The wall here can't hold a sign: it needs full blocks behind it. You got the sign back.")
        self.plugin.server.scheduler.run_task(self.plugin, check, delay=10)

    def take_down(self, sid, player):
        """Removes a sign and gives its item back."""
        s = self.signs.get(sid)
        if s is None:
            return
        self.clear(s)
        self.forget(sid)
        if player is not None:
            from endstone.inventory import ItemStack
            money.give(player, ItemStack(s["kind"], 1))

    # ---------- a finished sign ----------
    def tap(self, player, sid):
        s = self.signs.get(sid)
        if s is None or not self.may_manage(player, s):
            return
        lines = [ui.intro(f"{s['high']} high by {s['long']} long."), ui.kv("Picture", s["name"]), ui.kv("Put up by", s["owner_name"])]
        form = ActionForm(title=ui.title(KINDS[s["kind"]][0], "money"), content=ui.page(["\n".join(lines)]))
        form.add_button(ui.button("Change the picture", "A logo, a design or a photo"), icon=ICON["image"],
                        on_click=lambda p: self.pick(p, s, lambda p2, src, name: self.change(p2, sid, self.with_source(s, src, name), src)))
        form.add_button(ui.button("Change the size", "The top right corner stays"), icon=ICON["size"], on_click=lambda p: self.resize_menu(p, sid))
        form.add_button(ui.button("Change the look", "Fit, background and light"), icon=ICON["look"], on_click=lambda p: self.look_form(p, sid))
        form.add_button(ui.button("Take it down", "You get the sign back"), icon=ICON["down"], on_click=lambda p: self.down(p, sid))
        ui.close(form)
        player.send_form(form)

    def down(self, player, sid):
        s = self.signs.get(sid)
        if s is None or not self.may_manage(player, s):
            return
        if not self._loaded(self._dim(s["dim"]), self.own_cells(s)):
            return ui.say(player, "bad", "Stand closer to the sign and try again.")
        self.take_down(sid, player)
        ui.say(player, "good", "The sign is down. It's back in your inventory.")

    def own_cells(self, s):
        plan = self.plan_of(s)
        return {t[2:5] for t in plan["tiles"]} | set(plan["board"]) | {tuple(c) for c in s.get("chains") or []}

    def source(self, s):
        row = self.db.execute("SELECT kind, data FROM logo_src WHERE hash = ?", (s["src"],)).fetchone()
        return (row[0], bytes(row[1])) if row else None

    def resize_menu(self, player, sid):
        s = self.signs.get(sid)
        if s is None:
            return
        self.size_form(player, s, "The top right corner stays where it is.", lambda p, new: self.change(p, sid, new, self.source(s)), "Change", own=self.own_cells(s))

    def look_form(self, player, sid):
        s = self.signs.get(sid)
        if s is None:
            return
        look = s["look"]
        index = lambda rows, v: next((i for i, r in enumerate(rows) if r[0] == v), 0)
        controls = [Dropdown("How the picture fits", [r[1] for r in FITS], index(FITS, look.get("fit"))), Dropdown("Background", [r[1] for r in BACKS], index(BACKS, look.get("back"))),
                    Toggle("Light it up (bright at night)", bool(look.get("lit")))]
        if s["kind"] == HANGING:
            controls.append(Dropdown("Board", [n for n, _ in BOARDS], next((i for i, r in enumerate(BOARDS) if r[1] == look.get("board")), 0)))

        def submit(p, data):
            try:
                v = json.loads(data)
                new = {"fit": FITS[int(v[0])][0], "back": BACKS[int(v[1])][0], "lit": bool(v[2])}
                if s["kind"] == HANGING:
                    new["board"] = BOARDS[int(v[3])][1]
            except (ValueError, IndexError, TypeError):
                return ui.say(p, "bad", "That didn't work. Try again.")
            self.change(p, sid, {**s, "look": new}, self.source(s))
        player.send_form(ModalForm(title=ui.title("Change the look", "money"), controls=controls, submit_button="Change", on_submit=submit))

    def change(self, player, sid, new, src):
        """Puts a changed version of a sign in its place."""
        old = self.signs.get(sid)
        if old is None or src is None:
            return ui.say(player, "bad", "That sign isn't there any more.")
        new = {k: v for k, v in new.items() if not k.startswith("_")}

        def done(p, art, px):
            if self.signs.get(sid) is not old or not self.may_manage(p, old):
                return ui.say(p, "bad", "That sign was changed in the meantime. Tap it again.")
            cells = self.own_cells(old)
            if not self._loaded(self._dim(old["dim"]), cells):
                return ui.say(p, "bad", "Stand closer to the sign and try again.")
            why = self.problem(p, new, cells)
            if why:
                return ui.say(p, "bad", why)
            self.clear(old)
            self._index(sid, old, False)
            self._raise(new, art, src, px, sid)
            self.tidy()
            self._check_later(p, sid, new=False)
        self.render(player, new, src, done)

    # ---------- showing signs to players ----------
    def refresh(self, sid, cell):
        """Someone hit or tapped a frame: their game may have emptied it, so it is sent again."""
        s = self.signs.get(sid)
        if s is None:
            return
        which = [i for i, t in enumerate(s["_tiles"]) if cell is None or (s["dim"], *t[2:5]) == cell]
        for delay in (2, 12):
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self._send_frames(sid, which), delay=delay)

    def _send_frames(self, sid, which):
        s = self.signs.get(sid)
        if s is None:
            return
        for p in self.plugin.server.online_players:
            if self._distance(p, s) <= REACH:
                for i in which:
                    self.send_frame(p, s, i)

    @staticmethod
    def _distance(p, s):
        try:
            if p.dimension.name != s["dim"]:
                return 1e9
            l = p.location
            return math.dist((l.x, l.z), (s["x"], s["z"]))
        except Exception:
            return 1e9

    def send_frame(self, p, s, i):
        maps = self.maps.get(s["art"])
        if not maps or i >= len(s["_tiles"]):
            return
        c, r, x, y, z, _ = s["_tiles"][i]
        try:
            p.send_packet(56, frame_packet(x, y, z, maps[r * s["long"] + c], bool(s["look"].get("lit"))))
        except Exception as e:
            self.warn(f"sending a frame: {e}")

    def tick(self):
        """Twice a second: send signs to players who came near, a little at a time."""
        if not self.signs or MapRenderer is None:
            return
        now, here = time.time(), set()
        self.turn += 1
        for p in self.plugin.server.online_players:
            u = str(p.unique_id)
            here.add(u)
            seen, queue = self.seen.setdefault(u, {}), self.queue.setdefault(u, [])
            for sid, s in self.signs.items():
                d = self._distance(p, s)
                if d > FORGET:
                    seen.pop(sid, None)
                elif d <= REACH:
                    step = seen.get(sid)
                    if step is None:
                        queue += [("map", m) for m in self.maps.get(s["art"]) or []]
                        seen[sid] = [0, now + RESEND[0]]
                    elif now < step[1]:
                        continue
                    else:
                        step[0] += 1
                        step[1] = now + (RESEND[step[0]] - RESEND[step[0] - 1] if step[0] < len(RESEND) else SLOW)
                    if not s.get("real"):    # frames that hold their maps need no help
                        queue += [("frame", sid, i) for i in range(len(s["_tiles"]))]
            maps = frames = 0
            while queue and maps < MAPS_A_TURN and frames < FRAMES_A_TURN:
                job = queue.pop(0)
                if job[0] == "map":
                    maps += 1
                    view = self.views.get(int(job[1]))
                    try:
                        if view is not None:
                            p.send_map(view)
                    except Exception as e:
                        self.warn(f"sending a map: {e}")
                elif job[1] in self.signs:
                    frames += 1
                    self.send_frame(p, self.signs[job[1]], job[2])
        for table in (self.seen, self.queue):
            for u in [u for u in table if u not in here]:
                del table[u]
        if self.turn % 20 == 0:
            self.mend()

    def mend(self):
        """Every ten seconds, near players: a frame that went missing (an explosion, a piston) is put back once its wall is
        there. A sign that is gone altogether (the plot was reset) is forgotten."""
        for sid, s in list(self.signs.items()):
            if not any(self._distance(p, s) <= REACH for p in self.plugin.server.online_players):
                continue
            dim, plan = self._dim(s["dim"]), self.plan_of(s)
            if dim is None or not self._loaded(dim, [t[2:5] for t in plan["tiles"]] + plan["holds"] + plan["board"]):
                continue
            missing = [(i, t) for i, t in enumerate(plan["tiles"]) if str(dim.get_block_at(*t[2:5]).type) not in (FRAME, GLOW)]
            if len(missing) == len(plan["tiles"]):
                self.clear(s)      # a hanging sign's board, if that is all that's left
                self.forget(sid)
                continue
            again = []
            for i, t in missing:
                ox, oz = OUT[t[5]]
                if str(dim.get_block_at(*t[2:5]).type) in EMPTY and not is_soft(str(dim.get_block_at(t[2] - ox, t[3], t[4] - oz).type)):
                    again.append(i)
            # frames that lost their map, and every frame of a sign from before frames held real maps
            gone = {i for i, _ in missing}
            again += [i for i, t in enumerate(plan["tiles"]) if i not in gone and (not self._holds_map(dim, t[2:5]) or not (s.get("real") or self.stuck))]
            if again:
                self.hang(dim, s, set(again))
                self._save(sid, s)
                for i in again:
                    self.refresh(sid, (s["dim"], *plan["tiles"][i][2:5]))

    # ---------- buying one (/business > Logo signs) ----------
    def shop(self, player):
        form = ActionForm(title=ui.title("Logo signs", "money"), content=ui.intro(
            "Put your logo or a picture on a wall, up to 6 blocks high and 10 long. Place it where the top right corner goes, then pick the size and the picture."))
        subs = {SIGN: "On a wall, with a trim", BANNER: "On a wall, like cloth", HANGING: "Seen from both sides"}
        for item, (name, price) in KINDS.items():
            form.add_button(ui.button(name, f"{money.fmt(price)} · {subs[item]}"), icon=ICON["sign"], on_click=lambda p, i=item: self.buy(p, i))
        form.add_button(ui.button("Make a logo", "On " + WEB), icon=ICON["tip"], on_click=self.how_to)
        ui.back(form, self.plugin.business.open)
        player.send_form(form)

    def buy(self, player, item):
        name, price = KINDS[item]
        if not self.eco.charge(player, price, name):
            return ui.say(player, "bad", f"A {name} costs {money.fmt(price)}.")
        from endstone.inventory import ItemStack
        try:
            money.give(player, ItemStack(item, 1))
        except Exception:
            self.eco.credit(player, price)
            return ui.say(player, "bad", "That didn't work, so you got your money back. The blocks pack may need an update.")
        ui.say(player, "good", f"Here's your {name}. Place it where the top right corner goes.")
