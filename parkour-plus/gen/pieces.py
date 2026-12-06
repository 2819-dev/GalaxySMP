"""The building blocks of a course. Each piece is a function (planner, current surface, heading) -> [Surface, ...] or None.

A piece only lays out platforms; plan.Planner checks every move with rules.check_move and keeps the pieces apart.
Inside a piece, `group` numbers (0, 1, 2 ...) say which surfaces belong together (all the cells of one staircase share one).
Every piece ends on a normal platform, so the next piece always starts from solid ground.
"""
from .model import Surface, lateral

PAD_LIKE = ("pad", "checkpoint", "start", "walk", "finish")


def _ok_start(cur):
    return cur.kind in PAD_LIKE and cur.mat != "ice"


def _across_of(cur, hd):
    """How wide `cur` is, looking along the heading."""
    return cur.d if hd[0] else cur.w


def _rect_after(pl, cur, hd, gap, along, across, lat=0):
    from .plan import rect_after
    return rect_after(cur.rect, hd, gap, along, across, lat)


# ---------------------------------------------------------------------------------------------- plain platforms
def p_pad(pl, cur, hd):
    s = pl.try_pad(cur, hd)
    return [s] if s else None


def p_bridge(pl, cur, hd):
    """A 1-wide beam straight out of a platform, ending on a platform."""
    if not _ok_start(cur):
        return None
    rng, h = pl.rng, pl.heat
    n = rng.randint(3, 5) if h < 2 else rng.randint(4, 6 + int(h / 2))
    beam = pl.make(cur, hd, along=n, across=1, gap=0, lat=0, kind="beam", group=0)
    gaps = [0] if h < 3 else [0, 0, 1]
    end = pl.try_pad(beam, hd, size=pl.pick_size(False, min_area=4, min_dim=2), gaps=gaps, lat=0, dy=0, group=1)
    return [beam, end] if end else None


def p_trap(pl, cur, hd):
    """A thin beam of closed iron trapdoors (they cannot be opened by hand), ending on a platform."""
    if not _ok_start(cur):
        return None
    rng = pl.rng
    n = rng.randint(4, 7)
    beam = pl.make(cur, hd, along=n, across=1, gap=0, lat=0, kind="trap", group=0)
    end = pl.try_pad(beam, hd, size=pl.pick_size(False, min_area=4, min_dim=2), gaps=[0, 1], lat=0, dy=0, group=1)
    return [beam, end] if end else None


# ---------------------------------------------------------------------------------------------- going up and down
def p_stairs(pl, cur, hd):
    if not _ok_start(cur):
        return None
    rng, h = pl.rng, pl.heat
    up = rng.random() < 0.5 + (((pl.ylo + pl.yhi) / 2.0) - cur.top) / float(pl.span)
    n = rng.randint(2, 3) if h < 2 else rng.randint(2, 5)
    sign = 1 if up else -1
    if not (pl.ylo <= cur.top + sign * n <= pl.yhi):
        return None
    width = min(_across_of(cur, hd), rng.choice([2, 3] if h < 4 else [1, 2, 2]))
    chain, prev = [], cur
    for i in range(n):
        s = pl.make(prev, hd, along=1, across=width, gap=0, lat=0, dy=sign, kind="stair", group=0)
        s.asc = hd if up else (-hd[0], -hd[1])
        chain.append(s)
        prev = s
    size = pl.pick_size(False, min_area=4, min_dim=2)
    chain.append(pl.make(prev, hd, along=size[0], across=max(width, 2), gap=0, lat=0, dy=0, kind="pad", group=1))
    return chain


def p_slabs(pl, cur, hd):
    """Half-block steps: slab, block, slab, block ... you can walk them without jumping."""
    if not _ok_start(cur):
        return None
    rng = pl.rng
    k = rng.randint(1, 3)
    sign = 1 if rng.random() < 0.5 + (((pl.ylo + pl.yhi) / 2.0) - cur.top) / float(pl.span) else -1
    if not (pl.ylo <= cur.top + sign * k <= pl.yhi):
        return None
    width = min(_across_of(cur, hd), rng.choice([2, 3]))
    chain, prev = [], cur
    for i in range(k):
        slab = pl.make(prev, hd, along=1, across=width, gap=0, lat=0, dy=0.5 * sign, kind="slab", group=0)
        block = pl.make(slab, hd, along=1, across=width, gap=0, lat=0, dy=0.5 * sign, kind="pad", group=0)
        chain += [slab, block]
        prev = block
    size = pl.pick_size(False, min_area=4, min_dim=2)
    chain.append(pl.make(prev, hd, along=size[0], across=max(width, 2), gap=0, lat=0, dy=0, kind="pad", group=1))
    return chain


def p_climb(pl, cur, hd):
    """A few jumps that each go one block up (or down)."""
    if not _ok_start(cur):
        return None
    rng = pl.rng
    sign = 1 if rng.random() < 0.5 + (((pl.ylo + pl.yhi) / 2.0) - cur.top) / float(pl.span) else -1
    k = rng.randint(2, 4)
    if not (pl.ylo <= cur.top + sign * k <= pl.yhi):
        return None
    chain, prev = [], cur
    for i in range(k):
        s = pl.try_pad(prev, hd, dy=sign, gaps=[1, 1, 2], group=i)
        if not s:
            return None
        chain.append(s)
        prev = s
    return chain


def p_ladder(pl, cur, hd):
    """Climb 4-8 blocks on a ladder fixed to a tower; the platform on top starts at the tower."""
    if cur.kind not in ("pad", "checkpoint", "start", "walk") or cur.mat == "ice":
        return None
    rng, h = pl.rng, pl.heat
    top_rise = 5 if h < 3 else (6 if h < 6 else 8)
    rise = rng.randint(4, top_rise)
    if cur.top + rise > pl.yhi:
        return None
    x1, z1, x2, z2 = cur.rect
    cx, cz = cur.centre_cell()
    if hd == (1, 0):
        cell = (x2, cz)
    elif hd == (-1, 0):
        cell = (x1, cz)
    elif hd == (0, 1):
        cell = (cx, z2)
    else:
        cell = (cx, z1)
    wall = (cell[0] + hd[0], cell[1] + hd[1])
    along = rng.randint(3, 4)
    rect = _rect_after(pl, cur, hd, 0, along, 3, 0)
    top = Surface("pad", rect, cur.top + rise, group=0, via="ladder", out_dir=hd,
                  ladder={"cell": cell, "wall": wall, "face": (-hd[0], -hd[1])})
    return [top]


# ---------------------------------------------------------------------------------------------- wandering
def p_zigzag(pl, cur, hd):
    if not _ok_start(cur):
        return None
    rng, h = pl.rng, pl.heat
    n = rng.randint(3, 4) if h < 4 else rng.randint(3, 5)
    amp = 1 if h < 5 else rng.choice([1, 2])
    side = rng.choice([-1, 1])
    chain, prev = [], cur
    for i in range(n):
        delta = side * amp * (1 if i == 0 else 2)
        size = pl.pick_size(False, min_area=4 if pl.tier == "easy" else 1)
        s = pl.try_pad(prev, hd, size=size, gaps=[1, 1, 2] if h < 6 else [1, 2, 2], lat=delta, dy=0, group=i)
        if not s:
            return None
        chain.append(s)
        prev = s
        side = -side
    return chain


def p_chain(pl, cur, hd):
    """Stepping stones: a straight chain of small platforms (the jump carries momentum from stone to stone)."""
    if not _ok_start(cur):
        return None
    rng, h = pl.rng, pl.heat
    n = rng.randint(3, 5) if h < 7 else rng.randint(4, 6)
    chain, prev = [], cur
    for i in range(n):
        if h >= 8:
            size = rng.choice([(1, 1), (1, 1), (1, 2), (2, 1)])
        elif h >= 5:
            size = rng.choice([(2, 2), (1, 2), (2, 1), (1, 1)])
        else:
            size = rng.choice([(2, 2), (2, 2), (2, 3), (3, 2)])
        top_gap = rules_gap_cap(pl)
        gaps = [max(1, top_gap - 1), top_gap, top_gap] if h >= 5 else [1, 2, 2]
        dy = pl.pick_dy(prev) if rng.random() < 0.3 else 0
        s = pl.try_pad(prev, hd, size=size, gaps=gaps, lat=lambda: rng.choice([0, 0, 0, 1, -1]), dy=dy, group=i)
        if not s:
            return None
        chain.append(s)
        prev = s
    end = pl.try_pad(prev, hd, size=pl.pick_size(False, min_area=4, min_dim=2), gaps=[1, 2], lat=0, dy=0, group=n)
    if not end:
        return None
    chain.append(end)
    return chain


def rules_gap_cap(pl):
    # chains use the tier ceiling minus one most of the time; hard worlds may reach 3 (4 needs a long run-up: see p_long)
    from . import rules
    return min(rules.GAP_CAP[pl.tier], 3)


def p_long(pl, cur, hd):
    """The hardest hop in the game: a 4-gap off a runway of 3+ blocks (only in the last worlds)."""
    if pl.tier != "hard" or not _ok_start(cur):
        return None
    rng = pl.rng
    runway = pl.try_pad(cur, hd, size=(rng.randint(3, 4), rng.choice([2, 3])), gaps=[1, 2], lat=0, dy=0, group=0)
    if not runway:
        return None
    land = pl.try_pad(runway, hd, size=(2, 2), gaps=[4], lat=lambda: rng.choice([0, 0, 1]), dy=0, group=1)
    if not land:
        return None
    return [runway, land]


def p_ice(pl, cur, hd):
    """A long slippery run on packed ice, then a normal platform."""
    if not _ok_start(cur):
        return None
    rng = pl.rng
    length = rng.randint(5, 9)
    ice = pl.try_pad(cur, hd, size=(length, rng.choice([2, 3])), gaps=[1, 1, 2], lat=0, dy=0, mat="ice", group=0)
    if not ice:
        return None
    land = pl.try_pad(ice, hd, size=pl.pick_size(False, min_area=4, min_dim=2), gaps=[1, 2], lat=0, dy=0, group=1)
    if not land:
        return None
    return [ice, land]


# ---------------------------------------------------------------------------------------------- special pads
def p_checkpoint(pl, cur, hd):
    size = 5 if pl.heat < 4 else 3
    s = pl.try_pad(cur, hd, size=(size, size), gaps=[1, 2], lat=lambda: pl.rng.choice([0, 0, 1, -1]), dy=0,
                   kind="checkpoint", turning=False)
    return [s] if s else None


def p_finish(pl, cur, hd):
    """Approach platform, the emerald finish pad (with an arch over it), and a walkway to stroll out on."""
    if not _ok_start(cur):
        return None
    rng = pl.rng
    approach = pl.try_pad(cur, hd, size=(3, 3), gaps=[1, 2], lat=0, dy=0, group=0)
    if not approach:
        return None
    fin = pl.try_pad(approach, hd, size=(3, 3), gaps=[1, 2], lat=0, dy=0, kind="finish", group=1, turning=False)
    if not fin:
        return None
    # the arch columns stand just outside the pad's sides, halfway along it
    cx, cz = fin.centre_cell()
    lv = lateral(hd)
    cols = [(cx + 2 * lv[0], cz + 2 * lv[1], cx + 2 * lv[0], cz + 2 * lv[1]),
            (cx - 2 * lv[0], cz - 2 * lv[1], cx - 2 * lv[0], cz - 2 * lv[1])]
    fin.reserve = tuple(cols)
    walk = pl.make(fin, hd, along=6, across=3, gap=0, lat=0, dy=0, kind="walk", group=2)
    return [approach, fin, walk]


PIECES = {
    "pad": p_pad, "bridge": p_bridge, "trap": p_trap, "stairs": p_stairs, "slabs": p_slabs, "climb": p_climb,
    "ladder": p_ladder, "zigzag": p_zigzag, "chain": p_chain, "long": p_long, "ice": p_ice,
    "checkpoint": p_checkpoint, "finish": p_finish,
}
