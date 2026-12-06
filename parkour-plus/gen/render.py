"""Turns the planned surfaces into blocks on a Canvas (decoration under platforms, ladders, the finish arch, the start board)."""
from . import palettes as pal
from .palettes import P
from .model import lateral

IRON, GOLD, EMERALD = P + "iron_block", P + "gold_block", P + "emerald_block"


def _cells_box(cv, r, y, block, state=None, role="surface"):
    cv.box(r[0], y, r[1], r[2], y, r[3], block, state, role)


def render_course(cv, surfaces, world, rng, lowest):
    """Draw every surface. `lowest` is the lowest standing height of the level (limits how deep pillars go)."""
    for i, s in enumerate(surfaces):
        th = pal.theme_for_surface(world, s.seg)
        y = int(s.top) - 1
        if s.kind in ("pad", "start", "checkpoint", "finish", "walk"):
            _floor(cv, s, th, y)
            _support(cv, s, th, y, rng, lowest, glow=s.kind in ("start", "checkpoint", "finish"))
        elif s.kind == "beam":
            _cells_box(cv, s.rect, y, th.bridge)
            _beam_supports(cv, s, th, y, rng, lowest)
        elif s.kind == "stair":
            _cells_box(cv, s.rect, y, th.stair, pal.stair_state(s.asc))
        elif s.kind == "slab":
            _cells_box(cv, s.rect, int(s.top - 0.5), th.slab, pal.SLAB_BOTTOM)
        elif s.kind == "trap":
            _cells_box(cv, s.rect, y, P + "iron_trapdoor", pal.TRAPDOOR_TOP)
            _beam_supports(cv, s, th, y, rng, lowest, thin=True)
        else:
            raise ValueError("unknown surface kind " + s.kind)
        if s.via == "ladder":
            _ladder(cv, surfaces[i - 1], s, th)
        if s.kind == "start":
            _start_board(cv, s, th)
        elif s.kind == "finish":
            _finish_arch(cv, s, th)


# -------------------------------------------------------------------------------------------------- floors
def _floor(cv, s, th, y):
    x1, z1, x2, z2 = s.rect
    if s.mat == "ice":
        cv.box(x1, y, z1, x2, y, z2, th.ice, role="surface")
        return
    special = {"start": IRON, "checkpoint": GOLD, "finish": EMERALD}.get(s.kind)
    edge = th.edge[s.group % len(th.edge)]
    floor = th.floor[s.group % len(th.floor)]
    if special:
        if s.w >= 5 and s.d >= 5:
            cv.box(x1, y, z1, x2, y, z2, th.accent, role="surface")
            cv.box(x1 + 1, y, z1 + 1, x2 - 1, y, z2 - 1, special, role="surface")
        else:
            cv.box(x1, y, z1, x2, y, z2, special, role="surface")
    elif s.w >= 3 and s.d >= 3:
        cv.box(x1, y, z1, x2, y, z2, edge, role="surface")
        cv.box(x1 + 1, y, z1 + 1, x2 - 1, y, z2 - 1, floor, role="surface")
    else:
        cv.box(x1, y, z1, x2, y, z2, floor, role="surface")


def _pillar_depth(rng, y_floor, lowest, lo=4, hi=9):
    # the pillar's bottom stays above the kill plane (lowest - 12)
    return max(2, min(rng.randint(lo, hi), int(y_floor + 1 - lowest) + 9))


def _support(cv, s, th, y, rng, lowest, glow=False):
    x1, z1, x2, z2 = s.rect
    if s.w >= 3 and s.d >= 3:
        cv.box(x1 + 1, y - 1, z1 + 1, x2 - 1, y - 1, z2 - 1, th.pillar, role="support")
        y0 = y - 2
    else:
        y0 = y - 1
    cx, cz = s.centre_cell()
    depth = _pillar_depth(rng, y, lowest)
    n1 = max(1, depth * 2 // 3)
    cv.box(cx, y0 - n1 + 1, cz, cx, y0, cz, th.pillar, role="support")
    if depth > n1:
        cv.box(cx, y0 - depth + 1, cz, cx, y0 - n1, cz, th.fade, role="support")
    if glow:
        cv.set(cx, y0, cz, th.glow, role="support")


def _beam_supports(cv, s, th, y, rng, lowest, thin=False):
    x1, z1, x2, z2 = s.rect
    length = max(s.w, s.d)
    if length < 5:
        return
    for k in range(2, length - 1, 4):
        cx, cz = (x1 + k, z1) if s.w >= s.d else (x1, z1 + k)
        depth = _pillar_depth(rng, y, lowest, 3, 6)
        cv.box(cx, y - depth, cz, cx, y - 1, cz, th.pillar if not thin else th.fade, role="support")


# -------------------------------------------------------------------------------------------------- ladder
def _ladder(cv, a, b, th):
    """a = bottom platform, b = top platform; the ladder is on the face of the tower column that points back at a."""
    wx, wz = b.ladder["wall"]
    lx, lz = b.ladder["cell"]
    y_bottom = int(a.top)            # first ladder block: just above a's floor
    y_top = int(b.top) - 1           # last ladder block: level with the floor blocks of b
    cv.box(wx, y_bottom - 1, wz, wx, y_top - 1, wz, th.wall, role="surface")
    cv.box(lx, y_bottom, lz, lx, y_top, lz, pal.LADDER, pal.ladder_state(b.ladder["face"]), role="surface")


# -------------------------------------------------------------------------------------------------- start board and finish arch
def _start_board(cv, s, th):
    wall = s.reserve[0]
    y = int(s.top) - 1
    cv.box(wall[0], y, wall[1], wall[2], y + 4, wall[3], P + "black_concrete", role="deco")
    cv.box(wall[0], y + 4, wall[1], wall[2], y + 4, wall[3], th.accent, role="deco")
    cv.box(wall[0], y, wall[1], wall[2], y, wall[3], th.accent, role="deco")
    # little lamps at both ends of the board
    cv.set(wall[0], y + 3, wall[1], th.glow, role="deco")
    cv.set(wall[2], y + 3, wall[3], th.glow, role="deco")


def start_board_pos(s):
    """Where the name-tag board hangs: in front of the board wall, in the middle, at head height."""
    wall = s.reserve[0]
    return [wall[0] + 1.5, s.top + 2.0, (wall[1] + wall[3]) / 2.0 + 0.5]


def _finish_arch(cv, s, th):
    y = int(s.top) - 1
    (a, b) = s.reserve
    for (cx, cz, _, _) in (a, b):
        cv.set(cx, y, cz, th.accent, role="support")                        # a small base so it does not float
        cv.box(cx, y + 1, cz, cx, y + 6, cz, P + "quartz_block", role="deco")   # the column
        cv.set(cx, y + 7, cz, P + "sea_lantern", role="deco")
    # lintel across the top, over the middle of the pad (columns are on the same row)
    cv.box(a[0], y + 5, a[1], b[0], y + 6, b[1], EMERALD, role="deco")
