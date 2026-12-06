"""Scenery: floating islands, trees, clouds, spires and other decoration placed AWAY from the path.

Everything here is `deco`: the validator checks it never enters the headroom of a platform or a jump. Scenery is only placed
where nothing of the path is within CLEAR blocks (looking from above), so a player can never bump into it.
"""
from . import palettes as pal
from .palettes import P

REGION = 128
CLEAR = 7          # blocks of free space between scenery and any platform (seen from above)


def _plate(cv, x, y, z, r, block):
    """A flat rounded square (a square with the corners cut) of radius r centred on x, z."""
    if r <= 1:
        cv.box(x - r, y, z - r, x + r, y, z + r, block)
        return
    cv.box(x - r, y, z - r + 1, x + r, y, z + r - 1, block)
    cv.box(x - r + 1, y, z - r, x + r - 1, y, z + r, block)


def _tree(cv, rng, d, x, y, z, h=None):
    h = h or rng.randint(3, 5)
    cv.box(x, y + 1, z, x, y + h, z, d["trunk"])
    leaf = d["leaf"]
    cv.box(x - 2, y + h - 1, z - 1, x + 2, y + h, z + 1, leaf)
    cv.box(x - 1, y + h - 1, z - 2, x + 1, y + h, z + 2, leaf)
    cv.box(x - 1, y + h + 1, z - 1, x + 1, y + h + 1, z + 1, leaf)
    cv.set(x, y + h + 2, z, leaf)


# ---------------------------------------------------------------------------------------------- motifs
def island(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(3, 5)
    _plate(cv, x, y, z, r, d["top"])
    _plate(cv, x, y - 1, z, r, d["under"])
    _plate(cv, x, y - 2, z, r - 1, d["under"])
    _plate(cv, x, y - 3, z, max(1, r - 2), d["rock"])
    cv.box(x, y - 6, z, x, y - 4, z, d["rock"])
    if "tint" in d and rng.random() < 0.8:
        for _ in range(rng.randint(2, 4)):
            cv.set(x + rng.randint(-r + 1, r - 1), y + 1, z + rng.randint(-r + 1, r - 1), rng.choice(d["tint"]))
    return 6


def tree_island(cv, rng, th, x, y, z):
    d = th.deco
    island(cv, rng, th, x, y, z)
    _tree(cv, rng, d, x + rng.randint(-1, 1), y, z + rng.randint(-1, 1))
    return 6


def giant_tree(cv, rng, th, x, y, z):
    d = th.deco
    h = rng.randint(10, 15)
    cv.box(x, y - 8, z, x + 1, y + h, z + 1, d["trunk"])
    leaf = d["leaf"]
    cv.box(x - 3, y + h - 2, z - 3, x + 4, y + h, z + 4, leaf)
    cv.box(x - 4, y + h - 1, z - 2, x + 5, y + h - 1, z + 3, leaf)
    cv.box(x - 2, y + h + 1, z - 2, x + 3, y + h + 2, z + 3, leaf)
    cv.box(x - 1, y + h + 3, z - 1, x + 2, y + h + 3, z + 2, d.get("leaf2", leaf))
    return 6


def cloud(cv, rng, th, x, y, z):
    d = th.deco
    block = d["cloud"] if rng.random() < 0.7 else d["cloud2"]
    cv.box(x - 4, y, z - 2, x + 4, y + 1, z + 2, block)
    cv.box(x - 2, y + 2, z - 2, x + 2, y + 2, z + 1, block)
    cv.box(x + 3, y, z - 3, x + 6, y, z + 1, block)
    return 7


def hill(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(5, 7)
    for k in range(4):
        _plate(cv, x, y + k, z, max(1, r - 2 * k), d["top"] if k == 3 else d["rock"])
    return r


def mesa(cv, rng, th, x, y, z):
    bands = th.deco["bands"]
    w, dpt = rng.randint(3, 5), rng.randint(3, 5)
    h = rng.randint(8, 13)
    for k in range(h):
        cv.box(x - w, y + k, z - dpt, x + w, y + k, z + dpt, bands[(k // 2) % len(bands)])
    cv.box(x - w + 1, y + h, z - dpt + 1, x + w - 1, y + h, z + dpt - 1, bands[0])
    return max(w, dpt) + 1


def dune(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(4, 6)
    _plate(cv, x, y, z, r, d["under"])
    _plate(cv, x, y + 1, z, r - 1, d["under"])
    _plate(cv, x, y + 2, z, max(1, r - 3), d["top"])
    cv.box(x - 1, y - 3, z - 1, x + 1, y - 1, z + 1, d["under"])
    return r


def rock(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(3, 5)
    for k in range(r):
        _plate(cv, x, y - k, z, max(1, r - k), d["rock"] if k % 2 == 0 else d["under"])
    return r


def ice_spire(cv, rng, th, x, y, z):
    a, b = th.deco["spire"]
    h = rng.randint(7, 13)
    cv.box(x - 1, y, z - 1, x + 1, y + h // 2, z + 1, a)
    cv.box(x, y + h // 2, z, x, y + h, z, b)
    cv.box(x + 2, y, z, x + 2, y + h // 3, z, b)
    cv.box(x - 2, y, z + 1, x - 2, y + h // 4, z + 1, b)
    return 3


def lolli(cv, rng, th, x, y, z):
    d = th.deco
    h = rng.randint(6, 9)
    cv.box(x, y, z, x, y + h, z, d["cream"])
    tint = rng.choice(d["tint"])
    cv.box(x - 1, y + h - 1, z, x + 1, y + h - 1, z, tint)
    cv.box(x - 2, y + h, z, x + 2, y + h + 2, z, tint)
    cv.box(x - 1, y + h + 3, z, x + 1, y + h + 3, z, tint)
    cv.box(x - 1, y + h + 1, z, x + 1, y + h + 1, z, d["cream"])
    return 3


def cake(cv, rng, th, x, y, z):
    base, cream, choc = th.deco["cake"]
    cv.box(x - 4, y, z - 4, x + 4, y + 2, z + 4, base)
    cv.box(x - 4, y + 3, z - 4, x + 4, y + 3, z + 4, cream)
    cv.box(x - 3, y + 4, z - 3, x + 3, y + 6, z + 3, choc)
    cv.box(x - 3, y + 7, z - 3, x + 3, y + 7, z + 3, cream)
    cv.box(x - 1, y + 8, z - 1, x + 1, y + 8, z + 1, base)
    cv.set(x, y + 9, z, P + "red_concrete")
    return 5


def gumdrop(cv, rng, th, x, y, z):
    tint = rng.choice(th.deco["tint"])
    cv.box(x - 3, y, z - 3, x + 3, y + 1, z + 3, tint)
    cv.box(x - 2, y + 2, z - 2, x + 2, y + 3, z + 2, tint)
    cv.box(x - 1, y + 4, z - 1, x + 1, y + 4, z + 1, tint)
    cv.set(x, y + 5, z, P + "white_concrete")
    return 4


def tower_quartz(cv, rng, th, x, y, z):
    a, b = th.deco["spire"]
    h = rng.randint(12, 20)
    cv.box(x - 2, y, z - 2, x + 2, y + h, z + 2, a)
    cv.box(x - 1, y + h + 1, z - 1, x + 1, y + h + 3, z + 1, b)
    cv.box(x - 2, y + 3, z - 2, x + 2, y + 3, z + 2, th.glow)
    cv.set(x, y + h + 4, z, th.glow)
    return 3


def basalt_spire(cv, rng, th, x, y, z):
    a, b = th.deco["spire"]
    h = rng.randint(10, 18)
    cv.box(x - 2, y, z - 2, x + 2, y + h // 3, z + 2, a)
    cv.box(x - 1, y + h // 3, z - 1, x + 1, y + 2 * h // 3, z + 1, b)
    cv.box(x, y + 2 * h // 3, z, x, y + h, z, a)
    cv.set(x, y + h + 1, z, th.deco["glow2"])
    return 3


def ember_island(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(3, 5)
    _plate(cv, x, y, z, r, d["top"])
    _plate(cv, x, y - 1, z, r - 1, d["under"])
    _plate(cv, x, y - 2, z, max(1, r - 2), d["rock"])
    cv.box(x, y - 5, z, x, y - 3, z, d["rock"])
    for _ in range(3):
        cv.set(x + rng.randint(-r + 1, r - 1), y, z + rng.randint(-r + 1, r - 1), rng.choice([th.glow, d["glow2"]]))
    return 5


def tower_neon(cv, rng, th, x, y, z):
    d = th.deco
    w, dp = rng.randint(2, 3), rng.randint(2, 3)
    h = rng.randint(14, 30)
    cv.box(x - w, y, z - dp, x + w, y + h, z + dp, d["dark"])
    colour = rng.choice(d["neon"])
    for k in range(-w, w + 1, 2):
        cv.box(x + k, y + 2, z + dp, x + k, y + h - 1, z + dp, colour)
        cv.box(x + k, y + 2, z - dp, x + k, y + h - 1, z - dp, colour)
    cv.box(x - w, y + h + 1, z - dp, x + w, y + h + 1, z + dp, colour)
    return max(w, dp) + 1


def neon_ring(cv, rng, th, x, y, z):
    colour = rng.choice(th.deco["neon"])
    r = rng.randint(3, 5)
    if rng.random() < 0.5:   # ring facing north-south
        cv.box(x - r, y, z, x + r, y, z, colour)
        cv.box(x - r, y + 2 * r, z, x + r, y + 2 * r, z, colour)
        cv.box(x - r, y, z, x - r, y + 2 * r, z, colour)
        cv.box(x + r, y, z, x + r, y + 2 * r, z, colour)
    else:
        cv.box(x, y, z - r, x, y, z + r, colour)
        cv.box(x, y + 2 * r, z - r, x, y + 2 * r, z + r, colour)
        cv.box(x, y, z - r, x, y + 2 * r, z - r, colour)
        cv.box(x, y, z + r, x, y + 2 * r, z + r, colour)
    return r + 1


def cube(cv, rng, th, x, y, z):
    d = th.deco
    s = rng.randint(2, 3)
    cv.box(x - s, y, z - s, x + s, y + 2 * s, z + s, P + rng.choice(["blue", "cyan", "magenta", "purple"]) + "_stained_glass")
    cv.box(x - s, y + 2 * s, z - s, x + s, y + 2 * s, z + s, rng.choice(d["neon"]))
    cv.box(x - s, y, z - s, x + s, y, z + s, rng.choice(d["neon"]))
    return s + 1


def void_rock(cv, rng, th, x, y, z):
    d = th.deco
    r = rng.randint(3, 6)
    for k in range(r):
        _plate(cv, x, y - k, z, max(1, r - k), d["under"] if k < r - 1 else d["rock"])
    _plate(cv, x, y + 1, z, max(1, r - 2), d["top"])
    if rng.random() < 0.6:
        h = rng.randint(2, 5)
        cv.box(x, y + 2, z, x, y + 1 + h, z, d["crystal"])
    return r


def crystal(cv, rng, th, x, y, z):
    d = th.deco
    cv.box(x - 1, y, z - 1, x + 1, y, z + 1, d["under"])
    for (dx, dz) in ((0, 0), (1, 0), (-1, 1), (0, -1)):
        h = rng.randint(3, 8) if (dx, dz) == (0, 0) else rng.randint(2, 5)
        cv.box(x + dx, y + 1, z + dz, x + dx, y + h, z + dz, d["crystal"])
    return 3


def stars(cv, rng, th, x, y, z):
    for _ in range(rng.randint(5, 9)):
        cv.set(x + rng.randint(-8, 8), y + rng.randint(-10, 12), z + rng.randint(-8, 8), rng.choice(th.deco["star"]))
    return 9


def obsidian_spire(cv, rng, th, x, y, z):
    a, b = th.deco["spire"]
    h = rng.randint(10, 20)
    cv.box(x - 1, y, z - 1, x + 1, y + h // 2, z + 1, a)
    cv.box(x, y + h // 2, z, x, y + h, z, b)
    cv.set(x, y + h + 1, z, th.glow)
    return 3


MOTIFS = {
    "island": island, "tree_island": tree_island, "giant_tree": giant_tree, "cloud": cloud, "hill": hill, "mesa": mesa,
    "dune": dune, "rock": rock, "ice_spire": ice_spire, "lolli": lolli, "cake": cake, "gumdrop": gumdrop,
    "tower_quartz": tower_quartz, "basalt_spire": basalt_spire, "ember_island": ember_island, "tower_neon": tower_neon,
    "neon_ring": neon_ring, "cube": cube, "void_rock": void_rock, "crystal": crystal, "stars": stars,
    "obsidian_spire": obsidian_spire,
}
# half-size of the square each motif may use (so it can be kept clear of the path); a little generous
RADIUS = {"island": 6, "tree_island": 7, "giant_tree": 6, "cloud": 8, "hill": 8, "mesa": 6, "dune": 7, "rock": 6,
          "ice_spire": 4, "lolli": 4, "cake": 6, "gumdrop": 5, "tower_quartz": 4, "basalt_spire": 4, "ember_island": 6,
          "tower_neon": 5, "neon_ring": 6, "cube": 4, "void_rock": 7, "crystal": 4, "stars": 10, "obsidian_spire": 4}
# where the motif's base sits relative to the level: "low" = far below the path (towers, mesas rise up to it),
# "mid" = anywhere around the path heights
LEVEL_BAND = {"tower_quartz": "low", "basalt_spire": "low", "tower_neon": "low", "mesa": "low", "ice_spire": "low",
              "cake": "low", "gumdrop": "low", "lolli": "low", "hill": "low", "dune": "low", "obsidian_spire": "low",
              "crystal": "mid", "giant_tree": "low"}


# ---------------------------------------------------------------------------------------------- placement
def _near_path_grid(surfaces):
    grid = bytearray(REGION * REGION)
    for s in surfaces:
        for r in s.fat:
            x1, z1 = max(0, r[0] - CLEAR), max(0, r[1] - CLEAR)
            x2, z2 = min(REGION - 1, r[2] + CLEAR), min(REGION - 1, r[3] + CLEAR)
            for z in range(z1, z2 + 1):
                row = z * REGION
                for x in range(x1, x2 + 1):
                    grid[row + x] = 1
    return grid


def _free(grid, x, z, r):
    if x - r < 0 or z - r < 0 or x + r >= REGION or z + r >= REGION:
        return False
    for zz in range(z - r, z + r + 1):
        row = zz * REGION
        if any(grid[row + x - r:row + x + r + 1]):
            return False
    return True


def _claim(grid, x, z, r):
    for zz in range(max(0, z - r), min(REGION, z + r + 1)):
        row = zz * REGION
        for xx in range(max(0, x - r), min(REGION, x + r + 1)):
            grid[row + xx] = 1


def decorate(cv, rng, surfaces, world, lowest, highest, count=26):
    """Scatter scenery over the free parts of the 128 x 128 square."""
    grid = _near_path_grid(surfaces)
    placed = 0
    themes = [pal.THEMES[world]] if world != 10 else [pal.THEMES[w] for w in range(1, 10)]
    for _ in range(count * 14):
        if placed >= count:
            break
        th = rng.choice(themes)
        names = [m for m, w in th.motifs for _ in range(w)]
        name = rng.choice(names)
        r = RADIUS[name]
        x, z = rng.randint(r, REGION - 1 - r), rng.randint(r, REGION - 1 - r)
        if not _free(grid, x, z, r):
            continue
        band = LEVEL_BAND.get(name, "mid")
        if band == "low":
            y = lowest - rng.randint(14, 26)
        else:
            y = rng.randint(lowest - 6, highest + 12)
        MOTIFS[name](cv, rng, th, x, y, z)
        _claim(grid, x, z, r + 1)
        placed += 1
    return placed


def floor_layer(cv, rng, th, lowest):
    """World 7: a glowing magma sea far below. World 8: a black grid floor with neon lines. Always far under every platform."""
    if not th.floor_layer:
        return
    block, depth = th.floor_layer
    y = lowest - depth
    cv.box(0, y, 0, REGION - 1, y, REGION - 1, block)
    if th.world == 7:
        for _ in range(60):
            cv.set(rng.randint(0, REGION - 1), y, rng.randint(0, REGION - 1), rng.choice([th.glow, th.deco["glow2"]]))
    if th.world == 8:
        colour = [P + "cyan_concrete", P + "magenta_concrete"]
        for k, v in enumerate(range(0, REGION, 8)):
            cv.box(v, y, 0, v, y, REGION - 1, colour[k % 2])
            cv.box(0, y, v, REGION - 1, y, v, colour[(k + 1) % 2])
