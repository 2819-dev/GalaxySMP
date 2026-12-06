"""Software previews (Pillow): a top-down picture of the real blocks with the jump arrows on it, a side profile along the
path, and a contact sheet of a whole world. Previews are for people to look at; nothing in the map data depends on them."""
import math
import os

from . import rules
from .level import level_origin, PITCH  # noqa: F401  (PITCH re-exported for convenience)
from .plan import REGION

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # pragma: no cover
    Image = None

COLOR_RGB = {"white": (236, 238, 240), "orange": (240, 118, 19), "magenta": (189, 68, 179), "light_blue": (58, 175, 217),
             "yellow": (248, 197, 39), "lime": (112, 185, 25), "pink": (237, 141, 172), "gray": (62, 68, 71),
             "cyan": (21, 137, 145), "purple": (121, 42, 172), "blue": (53, 57, 157), "brown": (114, 71, 40),
             "green": (84, 109, 27), "red": (160, 39, 34), "black": (21, 21, 26)}
KEYWORDS = [("grass_block", (96, 160, 58)), ("moss", (89, 109, 45)), ("podzol", (92, 64, 30)), ("dirt", (134, 96, 67)),
            ("leaves", (56, 120, 40)), ("log", (110, 85, 50)), ("planks", (162, 130, 78)), ("slab", (162, 130, 78)),
            ("stairs", (150, 120, 70)), ("snow", (245, 250, 252)), ("packed_ice", (141, 180, 250)), ("blue_ice", (116, 167, 253)),
            ("ice", (160, 200, 255)), ("quartz", (234, 229, 222)), ("purpur", (169, 125, 169)), ("end_stone", (219, 222, 158)),
            ("obsidian", (20, 18, 30)), ("amethyst", (133, 97, 191)), ("blackstone", (42, 36, 41)), ("basalt", (73, 72, 74)),
            ("netherrack", (97, 38, 38)), ("magma", (180, 70, 20)), ("glowstone", (240, 200, 110)), ("shroomlight", (240, 146, 70)),
            ("sea_lantern", (172, 199, 190)), ("iron_block", (220, 220, 220)), ("gold_block", (250, 238, 77)),
            ("emerald_block", (42, 203, 87)), ("diamond_block", (98, 237, 228)), ("sandstone", (216, 203, 155)), ("sand", (219, 207, 163)),
            ("terracotta", (152, 94, 67)), ("glass", (170, 210, 230)), ("stone_bricks", (122, 122, 122)), ("cobblestone", (110, 110, 110)),
            ("stone", (125, 125, 125)), ("deepslate", (60, 60, 66)), ("calcite", (223, 224, 220)), ("copper", (192, 107, 79)),
            ("ladder", (160, 110, 40)), ("trapdoor", (200, 200, 205)), ("prismarine", (99, 171, 158)), ("andesite", (136, 136, 137)),
            ("diorite", (190, 190, 190)), ("granite", (149, 103, 85)), ("wart", (120, 30, 30)), ("lapis", (31, 67, 140))]


def block_rgb(name):
    n = name.replace("minecraft:", "")
    for c, rgb in COLOR_RGB.items():
        if n.startswith(c + "_"):
            return rgb
    for key, rgb in KEYWORDS:
        if key in n:
            return rgb
    h = sum(ord(ch) * (i + 3) for i, ch in enumerate(n))
    return (80 + h % 120, 80 + (h // 7) % 120, 80 + (h // 13) % 120)


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover
        return ImageFont.load_default()


def topview(grid, x0, z0, w, d, scale, y_lo, y_hi):
    """Colour of the highest block in every column, a little brighter when higher."""
    top = {}
    for (x, y, z), (b, _, _) in grid.items():
        if x0 <= x < x0 + w and z0 <= z < z0 + d:
            cur = top.get((x, z))
            if cur is None or y > cur[0]:
                top[(x, z)] = (y, b)
    img = Image.new("RGB", (w * scale, d * scale), (18, 22, 36))
    dr = ImageDraw.Draw(img)
    span = max(1.0, y_hi - y_lo)
    for (x, z), (y, b) in top.items():
        rgb = block_rgb(b)
        k = 0.62 + 0.5 * max(0.0, min(1.0, (y - y_lo) / span))
        col = tuple(max(0, min(255, int(c * k))) for c in rgb)
        px, pz = (x - x0) * scale, (z - z0) * scale
        dr.rectangle([px, pz, px + scale - 1, pz + scale - 1], fill=col)
    return img


def gap_colour(m):
    if m.kind == "ladder":
        return (190, 80, 255)
    if m.kind in ("walk", "step"):
        return (150, 150, 160)
    if m.kind == "hop":
        return (80, 160, 255)
    g = m.gap
    if g <= 1.5:
        return (80, 230, 100)
    if g <= 2.5:
        return (250, 230, 60)
    if g <= 3.5:
        return (255, 150, 40)
    return (255, 60, 60)


def _arrow(dr, a, b, col, width):
    dr.line([a, b], fill=col, width=width)
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    for da in (2.6, -2.6):
        dr.line([b, (b[0] + 7 * math.cos(ang + da), b[1] + 7 * math.sin(ang + da))], fill=col, width=width)


def level_map(lvl, scale=6, labels=True):
    ox, oz = level_origin(lvl.world, lvl.index)
    grid = lvl.canvas.raster()
    tops = [s.top for s in lvl.surfaces]
    img = topview(grid, ox, oz, REGION, REGION, scale, min(tops) - 20, max(tops) + 20)
    dr = ImageDraw.Draw(img, "RGBA")
    font = _font(max(9, scale * 2))
    tier = rules.tier_for_world(lvl.world)
    S = lvl.surfaces
    prev = None
    n_cp = 0
    for i, s in enumerate(S):
        cx = (rules.centre(s.rect)[0] - ox) * scale
        cz = (rules.centre(s.rect)[1] - oz) * scale
        if i:
            a = S[i - 1]
            mom = prev is not None and prev.kind in ("jump", "hop") and prev.dir == rules.jump_dir(a.rect, s.rect)
            m = rules.check_move(a, s, tier, mom)
            prev = m
            ax = (rules.centre(a.rect)[0] - ox) * scale
            az = (rules.centre(a.rect)[1] - oz) * scale
            _arrow(dr, (ax, az), (cx, cz), gap_colour(m) + (230,), max(1, scale // 3))
        if s.via == "ladder":
            lx, lz = s.ladder["cell"]
            dr.ellipse([(lx - ox + 0.5) * scale - 4, (lz - oz + 0.5) * scale - 4, (lx - ox + 0.5) * scale + 4, (lz - oz + 0.5) * scale + 4],
                       outline=(190, 80, 255, 255), width=2)
        if s.kind in ("start", "checkpoint", "finish") and labels:
            tag = "S" if s.kind == "start" else ("F" if s.kind == "finish" else str(n_cp + 1))
            if s.kind == "checkpoint":
                n_cp += 1
            col = {"start": (255, 255, 255), "checkpoint": (255, 220, 60), "finish": (60, 255, 120)}[s.kind]
            x1, z1, x2, z2 = s.rect
            dr.rectangle([(x1 - ox) * scale - 1, (z1 - oz) * scale - 1, (x2 - ox + 1) * scale, (z2 - oz + 1) * scale], outline=col + (255,), width=2)
            dr.text((cx - scale, cz - scale * 1.2), tag, fill=(0, 0, 0, 255), font=font)
    return img


def level_profile(lvl, width=768, height=170):
    """Side view along the path: platform tops against distance walked. Arcs are the jumps."""
    S = lvl.surfaces
    tier = rules.tier_for_world(lvl.world)
    img = Image.new("RGB", (width, height), (18, 22, 36))
    dr = ImageDraw.Draw(img, "RGBA")
    dist = [0.0]
    for a, b in zip(S, S[1:]):
        ca, cb = rules.centre(a.rect), rules.centre(b.rect)
        dist.append(dist[-1] + math.hypot(cb[0] - ca[0], cb[1] - ca[1]))
    total = max(dist[-1], 1.0)
    lo = min(s.top for s in S) - 12
    hi = max(s.top for s in S) + 4
    px = lambda d: 8 + (width - 16) * d / total
    py = lambda y: height - 8 - (height - 16) * (y - lo) / (hi - lo)
    kill = lvl.to_dict()["killY"]
    dr.line([(0, py(kill)), (width, py(kill))], fill=(255, 70, 70, 200), width=1)
    prev = None
    for i, s in enumerate(S):
        half = max(s.w, s.d) / 2.0
        x1, x2 = px(dist[i] - half * 0.9), px(dist[i] + half * 0.9)
        col = {"start": (255, 255, 255), "checkpoint": (255, 220, 60), "finish": (60, 255, 120), "stair": (240, 160, 80),
               "slab": (240, 200, 140), "beam": (180, 140, 90), "trap": (200, 200, 220)}.get(s.kind, (110, 190, 110))
        if s.mat == "ice":
            col = (140, 210, 255)
        dr.rectangle([x1, py(s.top), max(x2, x1 + 2), py(s.top) + 3], fill=col + (255,))
        if i:
            a = S[i - 1]
            mom = prev is not None and prev.kind in ("jump", "hop") and prev.dir == rules.jump_dir(a.rect, s.rect)
            m = rules.check_move(a, s, tier, mom)
            prev = m
            if m.kind in ("jump", "hop", "ladder"):
                xa, xb = px(dist[i - 1]), px(dist[i])
                ya, yb = py(a.top), py(s.top)
                pts = []
                for k in range(13):
                    t = k / 12.0
                    pts.append((xa + (xb - xa) * t, ya + (yb - ya) * t - 10 * math.sin(math.pi * t)))
                dr.line(pts, fill=gap_colour(m) + (200,), width=1)
        if s.kind == "checkpoint":
            dr.line([(px(dist[i]), 0), (px(dist[i]), height)], fill=(255, 220, 60, 80), width=1)
    return img


def level_card(lvl, scale=6):
    d = lvl.to_dict()
    top = level_map(lvl, scale)
    prof = level_profile(lvl, width=top.width)
    head = 30
    img = Image.new("RGB", (top.width, head + top.height + prof.height), (10, 12, 22))
    dr = ImageDraw.Draw(img)
    jumps = sum(1 for s in lvl.surfaces if s.via in ("jump", "hop"))
    dr.text((8, 6), "W%d L%d  %s   difficulty %.1f   par %ds   %d surfaces, %d jumps, %d checkpoints   killY %d"
            % (lvl.world, lvl.index, lvl.name, lvl.difficulty, d["par"], len(lvl.surfaces), jumps, len(d["checkpoints"]), d["killY"]),
            fill=(235, 235, 245), font=_font(15))
    img.paste(top, (0, head))
    img.paste(prof, (0, head + top.height))
    return img


def save_level(lvl, folder):
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "world%d_level%02d.png" % (lvl.world, lvl.index))
    level_card(lvl).save(path)
    return path


def contact_sheet(levels, path, title, scale=3, columns=5):
    maps = [level_map(l, scale, labels=True) for l in levels]
    cell_w, cell_h = maps[0].width, maps[0].height + 22
    rows = (len(maps) + columns - 1) // columns
    sheet = Image.new("RGB", (cell_w * columns + 4 * (columns + 1), 34 + (cell_h + 4) * rows + 4), (10, 12, 22))
    dr = ImageDraw.Draw(sheet)
    dr.text((8, 8), title, fill=(255, 255, 255), font=_font(17))
    for i, (l, m) in enumerate(zip(levels, maps)):
        x = 4 + (i % columns) * (cell_w + 4)
        y = 34 + (i // columns) * (cell_h + 4)
        sheet.paste(m, (x, y + 22))
        dr.text((x + 4, y + 3), "%d. %s  (d %.1f, par %ds, %d surf)" % (l.index, l.name, l.difficulty, l.to_dict()["par"], len(l.surfaces)),
                fill=(230, 230, 240), font=_font(13))
    sheet.save(path)
    return path


def hub_view(hub, path, scale=10):
    grid = hub.canvas.raster()
    x1, z1, x2, z2 = hub.plaza
    img = topview(grid, x1 - 4, z1 - 4, (x2 - x1 + 9), (z2 - z1 + 9), scale, -4, 14)
    dr = ImageDraw.Draw(img, "RGBA")
    ox, oz = x1 - 4, z1 - 4
    for b in hub.data["boards"]:
        p = b["pos"]
        dr.ellipse([(p[0] - ox) * scale - 4, (p[2] - oz) * scale - 4, (p[0] - ox) * scale + 4, (p[2] - oz) * scale + 4], fill=(255, 80, 80, 255))
    p = hub.data["welcomeBoard"]
    dr.ellipse([(p[0] - ox) * scale - 6, (p[2] - oz) * scale - 6, (p[0] - ox) * scale + 6, (p[2] - oz) * scale + 6], fill=(80, 255, 80, 255))
    p = hub.data["spawn"]["pos"]
    dr.ellipse([(p[0] + 0.5 - ox) * scale - 6, (p[2] + 0.5 - oz) * scale - 6, (p[0] + 0.5 - ox) * scale + 6, (p[2] + 0.5 - oz) * scale + 6], outline=(255, 255, 0, 255), width=3)
    img.save(path)
    return path
