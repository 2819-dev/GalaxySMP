"""The validator: re-checks a finished level (or the hub) against rules.py and the real blocks that will be placed.

It does not trust the planner. It re-measures every pair of neighbouring surfaces, then looks at the rasterised blocks to be sure
each standing surface really has a floor, 3 blocks of air above it, and nothing in the way of a jump. A level that fails raises
ValidationError, and generation stops loudly (or tries the next seed for that level).
"""
import math

from . import palettes as pal
from . import rules
from .plan import REGION, MARGIN


class ValidationError(Exception):
    pass


def validate_level(lvl):
    errors = check_level(lvl)
    if errors:
        shown = "\n  ".join(errors[:12])
        more = "" if len(errors) <= 12 else "\n  ... and %d more" % (len(errors) - 12)
        raise ValidationError("World %d Level %d (%s) failed validation:\n  %s%s" % (lvl.world, lvl.index, lvl.name, shown, more))


# ------------------------------------------------------------------------------------------------------------ blocks
def check_blocks(ops, errors, what):
    """Only allowed blocks, only the states each kind of block may carry, nothing outside the height range."""
    seen = set()
    lo, hi = rules.REL_Y_RANGE
    for (b, skey, x1, y1, z1, x2, y2, z2, role) in ops:
        if b != "minecraft:air":
            if b in pal.FORBIDDEN:
                errors.append("%s uses forbidden block %s" % (what, b))
            elif b not in pal.ALLOWED_BLOCKS:
                errors.append("%s uses a block that is not on the allowed list: %s" % (what, b))
        if skey is not None:
            keys = {k for k, _ in skey}
            bad = keys - pal.allowed_state_keys(b)
            if bad:
                errors.append("%s: block %s cannot carry state %s" % (what, b, sorted(bad)))
        if y1 < lo or y2 > hi:
            errors.append("%s has blocks at y %d..%d, outside %d..%d" % (what, y1, y2, lo, hi))
        if (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1) > 32768 * 2:
            key = ("big", b)
            if key not in seen:
                seen.add(key)       # the exporter splits boxes; this just flags something absurd
                errors.append("%s has a huge box of %s" % (what, b))


def _state(skey):
    return dict(skey) if skey else {}


def check_gravity(grid, errors, what):
    """Falling blocks (sand) must be held up by something that does not fall."""
    for (x, y, z), (b, skey, role) in grid.items():
        if b in pal.GRAVITY:
            yy = y - 1
            while True:
                below = grid.get((x, yy, z))
                if below is None:
                    errors.append("%s: %s at %s,%s,%s would fall (nothing under it)" % (what, b, x, y, z))
                    break
                if below[0] not in pal.GRAVITY:
                    break
                yy -= 1


# ------------------------------------------------------------------------------------------------------------ level
def check_level(lvl):
    errors = []
    S, world = lvl.surfaces, lvl.world
    tier = rules.tier_for_world(world)
    what = "World %d Level %d" % (world, lvl.index)
    if len(S) < 20:
        errors.append("only %d surfaces" % len(S))

    check_blocks(lvl.canvas.ops, errors, what)
    grid = lvl.canvas.raster()
    check_gravity(grid, errors, what)

    # ---- shape of the course ----
    if S[0].kind != "start":
        errors.append("the first surface is not the start pad")
    if sum(1 for s in S if s.kind == "finish") != 1:
        errors.append("there must be exactly one finish pad")
    if S and S[-1].kind not in ("walk", "finish"):
        errors.append("the course should end on the finish pad or the walkway after it")
    cps = [s for s in S if s.kind == "checkpoint"]
    if not cps:
        errors.append("no checkpoints")

    # ---- every move ----
    jumps_in_segment = 0
    seg_counts = []
    prev_move = None
    for i in range(1, len(S)):
        a, b = S[i - 1], S[i]
        mom = (prev_move is not None and prev_move.kind in ("jump", "hop")
               and prev_move.dir == rules.jump_dir(a.rect, b.rect))
        m = rules.check_move(a, b, tier, mom)
        prev_move = m
        if not m.ok:
            errors.append("move %d->%d (%s -> %s): %s" % (i - 1, i, a.kind, b.kind, m.why))
            continue
        if b.via != m.kind:
            errors.append("surface %d was planned as '%s' but measures as '%s'" % (i, b.via, m.kind))
        if m.kind in ("jump", "hop"):
            jumps_in_segment += 1
        if b.kind in ("checkpoint", "finish"):
            seg_counts.append(jumps_in_segment)
            jumps_in_segment = 0
        if m.kind == "jump":
            _check_corridor(grid, a, b, errors, i)
    lo, hi = rules.CHECKPOINT_JUMPS
    for k, n in enumerate(seg_counts):
        last = k == len(seg_counts) - 1
        rng_ok = (rules.LAST_SEGMENT_JUMPS[0] <= n <= rules.LAST_SEGMENT_JUMPS[1]) if last else (lo <= n <= hi)
        if not rng_ok:
            errors.append("segment %d has %d jumps (allowed %s)" % (k + 1, n, rules.LAST_SEGMENT_JUMPS if last else (lo, hi)))
    if seg_counts and len(seg_counts) != len(cps) + 1:
        errors.append("jump segments (%d) do not match the checkpoints (%d)" % (len(seg_counts), len(cps)))

    # ---- keep the path apart from itself, inside its square, above the kill plane ----
    _check_separation(S, errors)
    kill = int(min(s.top for s in S)) - rules.KILL_DEPTH
    d = lvl.to_dict()
    if d["killY"] != kill:
        errors.append("killY is not 12 below the lowest surface")
    for s in S:
        if s.top - d["killY"] < 10:
            errors.append("a surface is only %.1f above the kill plane" % (s.top - d["killY"]))
            break

    # ---- the real blocks under and over each surface ----
    ladders = {}
    for i, s in enumerate(S):
        _check_standing(grid, s, errors, i)
        if s.via == "ladder":
            _check_ladder_blocks(grid, S[i - 1], s, errors, i)
            ladders[i] = True
    for s in cps:
        if s.w < 3 or s.d < 3:
            errors.append("checkpoint pad smaller than 3x3")
    fin = [s for s in S if s.kind == "finish"]
    if fin:
        _check_finish_arch(grid, fin[0], errors)

    # ---- data fields: boxes, positions ----
    _check_data(lvl, d, errors)
    return errors


def _check_separation(S, errors):
    """Non-neighbours stay apart (SEP_FAR blocks), near-neighbours do not touch; nothing overlaps."""
    n = len(S)
    for i in range(n):
        for j in range(i + 1, n):
            a, b = S[i], S[j]
            gd = abs(a.group - b.group)
            if gd == 0:
                continue
            best = 1e9
            for ra in a.fat:
                for rb in b.fat:
                    if rules.rects_overlap(ra, rb):
                        errors.append("surfaces %d and %d overlap" % (i, j))
                        return
                    best = min(best, rules.rect_distance(ra, rb))
            if gd == 1:
                continue
            need = 2 if gd == 2 else (rules.SEP_NEAR if gd == 3 else rules.SEP_FAR)
            if best < need:
                errors.append("surfaces %d and %d (%d groups apart) are only %.1f blocks apart, need %d" % (i, j, gd, best, need))
                return


def _standing_cell_height(s):
    """(y of the block, block-kind) a surface must have under each of its cells."""
    if s.kind == "slab":
        return int(round(s.top - 0.5))
    return int(round(s.top)) - 1


def _check_standing(grid, s, errors, i):
    y = _standing_cell_height(s)
    for (x, z) in s.cells():
        v = grid.get((x, y, z))
        if v is None:
            errors.append("surface %d (%s): no floor block at %d,%d,%d" % (i, s.kind, x, y, z))
            return
        b, skey, role = v
        st = _state(skey)
        h = pal.block_top(b, st)
        if h is None:
            errors.append("surface %d: cannot stand on %s" % (i, b))
            return
        if role != "surface":
            errors.append("surface %d: the floor block at %d,%d,%d is %s, not part of the course" % (i, x, y, z, role))
            return
        if abs((y + h) - s.top) > 1e-6:
            errors.append("surface %d (%s): floor top is %.1f but the surface says %.1f" % (i, s.kind, y + h, s.top))
            return
        if s.mat == "ice" and b not in pal.SLIPPERY:
            errors.append("surface %d is marked ice but built from %s" % (i, b))
            return
        if s.mat != "ice" and b in pal.SLIPPERY:
            errors.append("surface %d is slippery (%s) but not marked as ice" % (i, b))
            return
        if s.kind == "stair" and b not in pal.STAIRS:
            errors.append("surface %d: stairs expected, found %s" % (i, b))
            return
        # headroom: 3 blocks of air (the ladder column and carpet are fine)
        base = int(math.ceil(s.top - 1e-9))
        for yy in range(base, base + rules.HEADROOM):
            hv = grid.get((x, yy, z))
            if hv is not None and hv[0] not in pal.PASSABLE:
                errors.append("surface %d: %s at %d,%d,%d sits in the %d-block headroom" % (i, hv[0], x, yy, z, rules.HEADROOM))
                return


def _check_ladder_blocks(grid, a, b, errors, i):
    cell, wall = b.ladder["cell"], b.ladder["wall"]
    y0, y1 = int(a.top), int(b.top) - 1
    face = b.ladder["face"]
    want = pal.ladder_state(face)["facing_direction"]
    for y in range(y0, y1 + 1):
        v = grid.get((cell[0], y, cell[1]))
        if v is None or v[0] != pal.LADDER:
            errors.append("ladder %d: no ladder block at height %d" % (i, y))
            return
        if _state(v[1]).get("facing_direction") != want:
            errors.append("ladder %d: ladder block faces the wrong way at height %d" % (i, y))
            return
        w = grid.get((wall[0], y - 0, wall[1]))
        # the wall column holds the ladder: solid up to the top platform's floor
        if w is None or w[0] in pal.PASSABLE:
            errors.append("ladder %d: nothing solid behind the ladder at height %d" % (i, y))
            return
    # the ladder must not be capped: the cells above the top floor are open (checked as headroom of the top platform)


def _check_finish_arch(grid, fin, errors):
    y = int(fin.top)
    for r in fin.reserve:
        for yy in range(y, y + 6):
            if grid.get((r[0], yy, r[1])) is None:
                errors.append("the finish arch has a gap at height %d" % yy)
                return


def _check_corridor(grid, a, b, errors, i):
    """Nothing (decoration, pillar, other platform) may stand in the space a jump flies through."""
    x1, z1 = min(a.rect[0], b.rect[0]), min(a.rect[1], b.rect[1])
    x2, z2 = max(a.rect[2], b.rect[2]), max(a.rect[3], b.rect[3])
    y_lo = int(math.floor(min(a.top, b.top)))
    y_hi = int(math.ceil(max(a.top, b.top))) + rules.HEADROOM - 1
    for x in range(x1, x2 + 1):
        for z in range(z1, z2 + 1):
            if _in(a.rect, x, z) or _in(b.rect, x, z):
                continue
            for y in range(y_lo, y_hi + 1):
                v = grid.get((x, y, z))
                if v is not None and v[0] not in pal.PASSABLE:
                    errors.append("jump %d->%d: %s at %d,%d,%d is in the flight path" % (i - 1, i, v[0], x, y, z))
                    return


def _in(r, x, z):
    return r[0] <= x <= r[2] and r[1] <= z <= r[3]


def _check_data(lvl, d, errors):
    from .level import level_origin, BASE_Y
    S = lvl.surfaces
    ox, oz = level_origin(lvl.world, lvl.index)
    b = d["bounds"]
    # the path stays inside the level's square
    lo, hi = MARGIN, REGION - 1 - MARGIN
    for i, s in enumerate(S):
        for r in s.fat:
            if r[0] < ox + lo or r[1] < oz + lo or r[2] > ox + hi or r[3] > oz + hi:
                errors.append("surface %d leaves the level square" % i)
                return
    # every box and position is inside the bounds
    for key in ("start", "finish"):
        _box_in(d[key]["box"], b, errors, key)
    for c in d["checkpoints"]:
        _box_in(c["box"], b, errors, "checkpoint")
    for op in lvl.canvas.ops:
        if op[2] < b[0] or op[3] < b[1] or op[4] < b[2] or op[5] > b[3] or op[6] > b[4] or op[7] > b[5]:
            errors.append("a block box sticks out of the level bounds")
            return
    for p in [d["start"]["pos"], d["finish"]["pos"], d["board"]] + [c["pos"] for c in d["checkpoints"]]:
        if not (b[0] <= p[0] <= b[3] and b[1] <= p[1] <= b[4] and b[2] <= p[2] <= b[5]):
            errors.append("a position %s is outside the bounds" % (p,))
    if d["par"] <= 0:
        errors.append("par must be positive")
    if d["killY"] >= min(int(s.top) for s in S):
        errors.append("killY is not below the surfaces")
    lowest = min(s.top for s in S)
    if abs(lowest - BASE_Y) > 1.0:
        errors.append("lowest surface is at %.1f, expected %d" % (lowest, BASE_Y))


def _box_in(box, b, errors, what):
    if not (b[0] <= box[0] <= box[3] <= b[3] and b[1] <= box[1] <= box[4] <= b[4] and b[2] <= box[2] <= box[5] <= b[5]):
        errors.append("%s box %s is outside the bounds %s" % (what, box, b))


# ------------------------------------------------------------------------------------------------------------ hub
def validate_hub(hub):
    errors = []
    check_blocks(hub.canvas.ops, errors, "hub")
    grid = hub.canvas.raster()
    check_gravity(grid, errors, "hub")
    d = hub.data
    sx, sy, sz = d["spawn"]["pos"]
    floor = grid.get((sx, sy - 1, sz))
    if floor is None or pal.block_top(floor[0], _state(floor[1])) != 1.0:
        errors.append("hub spawn has no solid floor under it")
    for yy in range(sy, sy + 3):
        if grid.get((sx, yy, sz)) is not None:
            errors.append("hub spawn has a block in the headroom at height %d" % yy)
    b = d["bounds"]
    for op in hub.canvas.ops:
        if op[2] < b[0] or op[3] < b[1] or op[4] < b[2] or op[5] > b[3] or op[6] > b[4] or op[7] > b[5]:
            errors.append("a hub block box sticks out of the hub bounds")
            break
    for board in d["boards"]:
        p = board["pos"]
        if not (b[0] <= p[0] <= b[3] and b[1] <= p[1] <= b[4] and b[2] <= p[2] <= b[5]):
            errors.append("hub board %s is outside the hub bounds" % board["levelId"])
    p = d["welcomeBoard"]
    if not (b[0] <= p[0] <= b[3] and b[1] <= p[1] <= b[4] and b[2] <= p[2] <= b[5]):
        errors.append("the welcome board is outside the hub bounds")
    # the rim: every edge cell of the plaza has a parapet at least 2 high, so nobody falls off
    x1, z1, x2, z2 = hub.plaza
    top = hub.floor_y
    for x in range(x1, x2 + 1):
        for z in (z1, z2):
            if not all(grid.get((x, top + k, z)) for k in (1, 2)):
                errors.append("the hub rim has a gap at %d,%d" % (x, z))
                break
    for z in range(z1, z2 + 1):
        for x in (x1, x2):
            if not all(grid.get((x, top + k, z)) for k in (1, 2)):
                errors.append("the hub rim has a gap at %d,%d" % (x, z))
                break
    if d["killY"] > -60:
        errors.append("the hub kill plane should be very low")
    if errors:
        raise ValidationError("hub failed validation:\n  " + "\n  ".join(errors[:12]))
