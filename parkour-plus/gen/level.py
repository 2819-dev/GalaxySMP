"""Composes one level: plan the course, draw it, add scenery, move it to its place on the map, and describe it as data."""
import math
import random

from . import palettes as pal
from . import plan, render, rules, scenery, validate
from .canvas import Canvas
from .model import yaw_for
from .names import level_name

# ---- where levels sit on the map (relative to the anchor) ----
HUB_RIGHT_EDGE = 66             # the hub's boxes end at about x = 66
FIRST_COLUMN_X = 100            # level 1 of every world starts here
PITCH = plan.REGION + 28        # distance between level squares: 28 free blocks between neighbours (>= 24 needed)
FIRST_ROW_Z = -63               # world 1's row starts level with the hub's north edge
BASE_Y = 20                     # the lowest standing surface of every level is at this height
KILL_Y = BASE_Y - rules.KILL_DEPTH


def level_origin(world, index):
    """(x, z) of the level square's corner: columns = level index, rows = world."""
    return FIRST_COLUMN_X + (index - 1) * PITCH, FIRST_ROW_Z + (world - 1) * PITCH


def level_id(world, index):
    return (world - 1) * 10 + index


def heat_of(world, index):
    """Internal difficulty (keeps rising in World 10 too)."""
    return world + (index - 1) * 0.1


def public_difficulty(world, index):
    return round(min(10.0, heat_of(world, index)), 1)


def compute_par(surfaces, heat):
    """Seconds. Generous: about 0.9 x the time a relaxed player needs (a careful first run can still beat it, a rushed one easily)."""
    dist = jumps = climb = 0.0
    for a, b in zip(surfaces, surfaces[1:]):
        ca, cb = rules.centre(a.rect), rules.centre(b.rect)
        dist += math.hypot(cb[0] - ca[0], cb[1] - ca[1])
        if b.via in ("jump", "hop"):
            jumps += 1
        if b.via == "ladder":
            climb += b.top - a.top
    speed = 2.6 - 0.13 * (heat - 1)
    relaxed = dist / speed + 0.3 * jumps + climb / 2.0
    return max(30, int(round(0.9 * relaxed / 5.0)) * 5)


class Level:
    def __init__(self, world, index):
        self.world, self.index = world, index
        self.id = level_id(world, index)
        self.name = level_name(world, index)
        self.heat = heat_of(world, index)
        self.difficulty = public_difficulty(world, index)
        self.surfaces = []
        self.canvas = Canvas()
        self.attempt = 0

    # ---- helpers on the finished level (world coordinates) ----
    @property
    def theme(self):
        return pal.THEMES[self.world]

    def specials(self):
        S = self.surfaces
        return S[0], [s for s in S if s.kind == "checkpoint"], next(s for s in S if s.kind == "finish")

    def yaw_after(self, i):
        """Which way to face at surface i: toward the next surface (or up the ladder)."""
        S = self.surfaces
        if i + 1 < len(S):
            nxt = S[i + 1]
            if nxt.via == "ladder":
                c, w = nxt.ladder["cell"], nxt.ladder["wall"]
                return yaw_for((w[0] - c[0], w[1] - c[1]))
            return yaw_for(rules.jump_dir(S[i].rect, nxt.rect))
        return yaw_for(S[i].out_dir)

    def spot(self, i, height=5):
        s = self.surfaces[i]
        cx, cz = s.centre_cell()
        y = int(s.top)
        return {"pos": [cx, y, cz], "yaw": self.yaw_after(i),
                "box": [s.rect[0], y, s.rect[1], s.rect[2], y + height, s.rect[3]]}

    def lowest(self):
        return min(s.top for s in self.surfaces)

    def bounds(self):
        b = self.canvas.bbox()
        for s in self.surfaces:
            y = int(s.top)
            b = [min(b[0], s.rect[0]), min(b[1], y), min(b[2], s.rect[1]),
                 max(b[3], s.rect[2]), max(b[4], y + 5), max(b[5], s.rect[3])]
        return [b[0] - 1, b[1] - 1, b[2] - 1, b[3] + 1, b[4] + 1, b[5] + 1]

    def to_dict(self):
        S = self.surfaces
        idx = {id(s): i for i, s in enumerate(S)}
        start, cps, fin = self.specials()
        start_d = self.spot(0, 4)
        cps_d = [self.spot(idx[id(c)]) for c in cps]
        fi = idx[id(fin)]
        fd = self.spot(fi)
        d = {
            "id": self.id, "world": self.world, "index": self.index,
            "name": self.name, "difficulty": self.difficulty,
            "par": compute_par(S, self.heat),
            "start": start_d,
            "checkpoints": cps_d,
            "finish": {"pos": fd["pos"], "box": fd["box"]},
            "killY": int(self.lowest()) - rules.KILL_DEPTH,
        }
        if self.theme.hazards:
            d["hazards"] = list(self.theme.hazards)
        d["bounds"] = self.bounds()
        d["board"] = render.start_board_pos(S[0])
        return d


def _build(world, index, attempt):
    rng = random.Random("parkour-plus/level/%d/%d/%d" % (world, index, attempt))
    pl = plan.Planner(world, index, rng)
    surfaces = pl.run()
    lowest = min(s.top for s in surfaces)
    highest = max(s.top for s in surfaces)
    lvl = Level(world, index)
    lvl.attempt = attempt
    lvl.surfaces = surfaces
    cv = lvl.canvas
    th = pal.THEMES[world]
    # order matters: the far-below floor first, scenery next, then the course on top (it overwrites on overlap)
    scenery.floor_layer(cv, rng, th, int(lowest))
    scenery.decorate(cv, rng, surfaces, world, int(lowest), int(highest), count=22 + world)
    render.render_course(cv, surfaces, world, rng, int(lowest))
    # move to the level's place on the map
    ox, oz = level_origin(world, index)
    dy = BASE_Y - int(lowest)
    for s in surfaces:
        s.shift(ox, dy, oz)
    cv.translate(ox, dy, oz)
    return lvl


def generate_level(world, index, attempts=40):
    """Plan, draw and validate one level. Tries new seeds (deterministically) if the planner or validator says no."""
    last = None
    for attempt in range(attempts):
        try:
            lvl = _build(world, index, attempt)
            validate.validate_level(lvl)
            return lvl
        except (plan.PlanFailed, validate.ValidationError) as e:
            last = e
    raise RuntimeError("could not make World %d Level %d: %s" % (world, index, last))
