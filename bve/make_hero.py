#!/usr/bin/env python3
"""Draws the home page's floating-island illustration (own isometric voxel art, no game files): python3 make_hero.py -> public/img/bve/hero.svg"""
import math, random
from pathlib import Path
OUT = Path(__file__).resolve().parent.parent / "public" / "img" / "bve" / "hero.svg"
W, H, HB = 64, 32, 32
rnd = random.Random(21)
def shade(hexc, k):
    c = [int(hexc[i:i + 2], 16) for i in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(max(0, min(255, int(v * k))) for v in c)
PAL = {"grass": "#5fd22f", "dirt": "#b06a30", "stone": "#9aa7b8", "water": "#2f9bff", "log": "#a8743a", "leaf": "#2fbf4f", "sand": "#f3dc8a", "flower": "#ff4f74", "flower2": "#ffd23f"}
N = 9
cells = {}
for x in range(N):
    for y in range(N):
        r = math.hypot(x - 4, y - 4)
        if r > 4.3 + rnd.uniform(-.3, .3): continue
        top = 2 + (1 if rnd.random() < .22 and r < 3.5 else 0)
        cells[(x, y)] = top
blocks = {}
for (x, y), top in cells.items():
    r = math.hypot(x - 4, y - 4)
    depth = max(1, int(round(3.2 - r * .55)))        # the island narrows underneath
    for z in range(top - depth - 2, top):
        blocks[(x, y, z)] = "stone" if z < top - 2 else "dirt"
    blocks[(x, y, top)] = "grass"
    blocks.pop((x, y, top), None); blocks[(x, y, top - 1)] = "grass" if (x, y, top - 1) not in blocks or True else None
# a pond, a small beach, a tree and flowers
for (x, y) in ((5, 2), (6, 2), (5, 3)):
    if (x, y) in cells:
        t = cells[(x, y)]; blocks[(x, y, t - 1)] = "water"
for (x, y) in ((6, 3), (4, 2)):
    if (x, y) in cells and blocks.get((x, y, cells[(x, y)] - 1)) == "grass": blocks[(x, y, cells[(x, y)] - 1)] = "sand"
tx, ty = 2, 5
tz = cells[(tx, ty)]
for k in range(4): blocks[(tx, ty, tz + k)] = "log"
for dx in (-1, 0, 1):
    for dy in (-1, 0, 1):
        for dz in (3, 4):
            if (dx, dy, dz) != (0, 0, 3) and not (abs(dx) + abs(dy) == 2 and dz == 4): blocks[(tx + dx, ty + dy, tz + dz)] = "leaf"
blocks[(tx, ty, tz + 5)] = "leaf"
for (x, y, kind) in ((6, 5, "flower"), (7, 4, "flower2"), (5, 6, "flower")):
    if (x, y) in cells: blocks[(x, y, cells[(x, y)])] = kind
polys = []
def P(pts): return " ".join(f"{px:.1f},{py:.1f}" for px, py in pts)
for (x, y, z) in sorted(blocks, key=lambda b: (b[0] + b[1], b[2])):
    kind = blocks[(x, y, z)]; c = PAL[kind]
    px, py = (x - y) * W / 2, (x + y) * H / 2 - z * HB
    small = kind in ("flower", "flower2")
    hb = HB * (0.55 if small else 1)
    top = [(px, py - hb), (px + W / 2, py - hb + H / 2), (px, py - hb + H), (px - W / 2, py - hb + H / 2)]
    left = [(px - W / 2, py - hb + H / 2), (px, py - hb + H), (px, py + H), (px - W / 2, py + H / 2)]
    right = [(px, py - hb + H), (px + W / 2, py - hb + H / 2), (px + W / 2, py + H / 2), (px, py + H)]
    side = PAL["dirt"] if kind == "grass" else c
    if small: top = [(a, b + (HB - hb)) for a, b in top]; left = [(a, b + (HB - hb)) for a, b in left]; right = [(a, b + (HB - hb)) for a, b in right]
    polys.append(f'<polygon points="{P(left)}" fill="{shade(side, .8)}"/><polygon points="{P(right)}" fill="{shade(side, .62)}"/>')
    if kind == "grass":   # grass overhang on the side faces
        gl = [(px - W / 2, py - hb + H / 2), (px, py - hb + H), (px, py - hb + H + 9), (px - W / 2, py - hb + H / 2 + 9)]
        gr = [(px, py - hb + H), (px + W / 2, py - hb + H / 2), (px + W / 2, py - hb + H / 2 + 9), (px, py - hb + H + 9)]
        polys.append(f'<polygon points="{P(gl)}" fill="{shade(c, .82)}"/><polygon points="{P(gr)}" fill="{shade(c, .64)}"/>')
    op = ' fill-opacity=".92"' if kind == "water" else ""
    polys.append(f'<polygon points="{P(top)}" fill="{c}"{op}/>')
xs = [float(p.split(",")[0]) for s in polys for p in s.split('points="')[1].split('"')[0].split()]
ys = [float(p.split(",")[1]) for s in polys for p in s.split('points="')[1].split('"')[0].split()]
x0, y0, x1, y1 = min(xs) - 20, min(ys) - 20, max(xs) + 20, max(ys) + 40
svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.0f} {y0:.0f} {x1 - x0:.0f} {y1 - y0:.0f}" role="img" aria-label="A floating island of grass, stone and trees">'
       f'<defs><filter id="s" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="30" stdDeviation="22" flood-color="#06214a" flood-opacity=".35"/></filter></defs>'
       f'<g filter="url(#s)" stroke="rgba(0,0,0,.08)" stroke-width="1" stroke-linejoin="round">{"".join(polys)}</g></svg>')
OUT.write_text(svg); print("wrote", OUT, len(svg) // 1024, "KB")
