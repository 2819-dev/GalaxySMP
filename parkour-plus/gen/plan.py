"""The course planner: walks a path across a level region one piece at a time.

It only decides WHERE the platforms go (a list of model.Surface). Every piece is checked with rules.check_move before it
is accepted, and kept away from the rest of the path (SEP_NEAR / SEP_FAR blocks), the region edge and the height window.
If it paints itself into a corner it backs up a few pieces and tries something else. Everything is random-but-seeded.
"""
import math

from . import pieces, rules
from .model import Surface, EAST, turn_left, turn_right

REGION = 128           # every level lives in a 128 x 128 block square (local coordinates 0..127)
MARGIN = 12            # the path stays this far from the square's edge (scenery lives in the outer ring)
MAX_SEGMENT_JUMPS = 9  # + the jump into the checkpoint = 10


BIG = 10 ** 6


class PlanFailed(Exception):
    pass


def lerp_table(table, x):
    """Piecewise-linear value of x in a list of (x, y) points."""
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / float(x1 - x0)
    return table[-1][1]


# average platform edge length by difficulty ("heat" = world + 0.1 per level inside the world)
MEAN_SIZE = [(1, 4.0), (2, 3.4), (3, 3.0), (4, 2.6), (5, 2.3), (6, 2.0), (7, 1.8), (8, 1.5), (9, 1.3), (10, 1.15), (11, 1.05)]
# average gap
MEAN_GAP = [(1, 1.1), (2, 1.5), (3, 1.9), (4, 2.2), (5, 2.4), (6, 2.6), (7, 2.75), (8, 3.0), (9, 3.3), (10, 3.5), (11, 3.6)]


def target_surfaces(world, index):
    """35..70 surfaces in World 1, then 70..120 up to World 10."""
    if world == 1:
        return int(round(35 + (index - 1) * 35 / 9.0))
    k = (world - 2) * 10 + (index - 1)
    return int(round(70 + k * 50 / 89.0))


class Planner:
    def __init__(self, world, index, rng):
        self.world, self.index, self.rng = world, index, rng
        self.heat = world + (index - 1) * 0.1
        self.tier = rules.tier_for_world(world)
        self.n_target = target_surfaces(world, index)
        self.span = min(30, int(18 + 1.5 * self.heat))
        self.S = []
        self.seg_targets = {}
        self.backtracks = 0
        self.grid = [BIG] * (REGION * REGION)   # lowest group number whose (inflated) cells cover each block
        self.flights = []                       # (box, from, to) for every jump taken so far

    # ------------------------------------------------------------------ sampling helpers
    def clamp(self, v, lo, hi):
        return max(lo, min(hi, v))

    def pick_size(self, turning=False, min_area=1, min_dim=None):
        """(along, across) of a platform, in the direction of travel."""
        h, rng = self.heat, self.rng
        if min_dim is None:
            min_dim = 2 if self.tier == "easy" else 1
        m = lerp_table(MEAN_SIZE, h)
        a = b = 1
        for _ in range(12):
            a = self.clamp(int(round(m + rng.uniform(-0.9, 0.9))), 1, 4)
            b = self.clamp(int(round(m + rng.uniform(-0.9, 0.9))), 1, 4)
            if h < 2:
                a, b = max(a, 3), max(b, 3)
            if turning:
                a, b = max(a, 2), max(b, 2)
                if h < 4:
                    a, b = max(a, 3), max(b, 3)
            a, b = max(a, min_dim), max(b, min_dim)
            if a * b >= min_area:
                return a, b
        return max(a, 2), max(b, 2)

    def pick_gap(self, lo=1, hi=None):
        cap = rules.GAP_CAP[self.tier] if hi is None else hi
        mu = lerp_table(MEAN_GAP, self.heat)
        g = int(round(mu + self.rng.gauss(0, 0.6)))
        return self.clamp(g, lo, max(lo, cap))

    def pick_lat(self, width_prev, width_new):
        """Sideways shift of the next platform. Easy worlds stay mostly in line; harder ones wander more."""
        h, rng = self.heat, self.rng
        if rng.random() < max(0.25, 0.85 - 0.08 * h):
            return 0
        reach = 1 if h < 3 else (2 if h < 7 else 3)
        return rng.randint(-reach, reach)

    def pick_dy(self, cur):
        h, rng = self.heat, self.rng
        p = min(0.45, 0.03 + 0.045 * (h - 1))
        if rng.random() >= p:
            return 0
        mid = (self.ylo + self.yhi) / 2.0
        up = rng.random() < 0.5 + (mid - cur.top) / float(self.span)
        if not up and h >= 3 and rng.random() < 0.15:
            return -2
        return 1 if up else -1

    # ------------------------------------------------------------------ geometry
    def inside(self, r):
        lo, hi = MARGIN, REGION - 1 - MARGIN
        return r[0] >= lo and r[1] >= lo and r[2] <= hi and r[3] <= hi

    def make(self, cur, hd, along, across, gap=0, lat=0, dy=0.0, kind="pad", mat="normal", group=0):
        r = rect_after(cur.rect, hd, gap, along, across, lat)
        return Surface(kind, r, cur.top + dy, mat, group=group, out_dir=hd)

    def test_move(self, a, b):
        mom = a.via in ("jump", "hop") and a.in_dir == rules.jump_dir(a.rect, b.rect)
        return rules.check_move(a, b, self.tier, mom)

    def try_pad(self, cur, hd, size=None, gaps=None, lat=None, dy=None, kind="pad", mat="normal", group=0,
                turning=None, min_area=1, tries=16):
        """Sample (gap, size, shift, rise) until the move from `cur` is allowed; None if nothing works."""
        rng = self.rng
        if turning is None:
            turning = hd != cur.out_dir
        for _ in range(tries):
            along, across = size if size else self.pick_size(turning, min_area)
            if gaps is None:
                gap = self.pick_gap()
            else:
                gap = rng.choice(gaps)
            if lat is None:
                sh = self.pick_lat(cur.w, across)
            elif callable(lat):
                sh = lat()
            else:
                sh = lat
            rise = self.pick_dy(cur) if dy is None else dy
            s = self.make(cur, hd, along, across, gap, sh, rise, kind, mat, group)
            if self.test_move(cur, s).ok:
                return s
        return None

    # ------------------------------------------------------------------ choosing where to go
    def mark(self, s):
        """Remember the blocks around surface s (3 blocks of margin) for the look-ahead in free_distance."""
        for r in s.fat:
            x1, z1 = max(0, r[0] - 3), max(0, r[1] - 3)
            x2, z2 = min(REGION - 1, r[2] + 3), min(REGION - 1, r[3] + 3)
            for z in range(z1, z2 + 1):
                row = z * REGION
                for x in range(x1, x2 + 1):
                    if self.grid[row + x] == BIG:
                        self.grid[row + x] = s.group

    def rebuild_grid(self):
        self.grid = [BIG] * (REGION * REGION)
        self.flights = []
        for i, s in enumerate(self.S):
            self.mark(s)
            if i and s.via == "jump":
                self.flights.append((self._flight_box(self.S[i - 1], s), self.S[i - 1], s))

    def blocked(self, x, z, older_than):
        return self.grid[z * REGION + x] <= older_than

    def free_distance(self, cur, d, limit=26):
        cx, cz = cur.centre_cell()
        x, z = cx + d[0] * (cur.w // 2 + 1 if d[0] else 0), cz + d[1] * (cur.d // 2 + 1 if d[1] else 0)
        lo, hi = MARGIN, REGION - 1 - MARGIN
        older_than = cur.group - 3
        n = 0
        while n < limit:
            x += d[0]
            z += d[1]
            if x < lo or z < lo or x > hi or z > hi or self.blocked(x, z, older_than):
                break
            n += 1
        return n

    def pick_heading(self, cur, force_turn=False):
        d = cur.out_dir
        options = [(d, 0.0 if force_turn else 6.0), (turn_left(d), 2.0), (turn_right(d), 2.0)]
        weights = []
        for (hd, w) in options:
            free = self.free_distance(cur, hd)
            weights.append(w * (0.03 + min(1.0, free / 22.0)))
        total = sum(weights)
        if total <= 0:
            return d
        r = self.rng.random() * total
        for (hd, _), w in zip(options, weights):
            r -= w
            if r <= 0:
                return hd
        return d

    # ------------------------------------------------------------------ the checks for a whole candidate piece
    def seg_jumps(self):
        n = 0
        for s in reversed(self.S):
            if s.kind in ("start", "checkpoint"):
                break
            if s.via in ("jump", "hop"):
                n += 1
        return n

    def n_checkpoints(self):
        return sum(1 for s in self.S if s.kind == "checkpoint")

    def seg_target(self):
        k = self.n_checkpoints()
        if k not in self.seg_targets:
            self.seg_targets[k] = self.rng.randint(5, MAX_SEGMENT_JUMPS)
        return self.seg_targets[k]

    def conflicts(self, chain, base):
        """True if the candidate pieces collide with the region edge, the height window, or the rest of the path."""
        for c in chain:
            if not (self.ylo <= c.top <= self.yhi):
                return True
            for r in c.fat:
                if not self.inside(r):
                    return True
        existing = [(e, e.group) for e in self.S]
        cand = [(c, base + c.group) for c in chain]
        for i, (c, gc) in enumerate(cand):
            for (e, ge) in existing + cand[:i]:        # each pair once
                gd = abs(gc - ge)
                if gd == 0:
                    continue
                best = 1e9
                for ra in c.fat:
                    for rb in e.fat:
                        if rules.rects_overlap(ra, rb):
                            return True
                        best = min(best, rules.rect_distance(ra, rb))
                if gd == 1:
                    continue
                need = 2 if gd == 2 else (rules.SEP_NEAR if gd == 3 else rules.SEP_FAR)
                if best < need:
                    return True
        return False

    @staticmethod
    def _flight_box(a, b):
        return (min(a.rect[0], b.rect[0]), min(a.rect[1], b.rect[1]), max(a.rect[2], b.rect[2]), max(a.rect[3], b.rect[3]))

    def flight_blocked(self, flights, chain):
        """A jump flies through the box that spans both platforms. No other platform, and none of their reserved cells,
        may be inside it. Checks new flights against everything, and new platforms against the old flights."""
        everything = self.S + chain
        for (a, b) in flights:
            box = self._flight_box(a, b)
            for e in everything:
                if e is a or e is b:
                    continue
                for r in e.fat:
                    if rules.rects_overlap(box, r):
                        return True
            for r in a.reserve + b.reserve:
                if rules.rects_overlap(box, r):
                    return True
        for (box, a, b) in self.flights:
            for e in chain:
                if e is a or e is b:
                    continue
                for r in e.fat:
                    if rules.rects_overlap(box, r):
                        return True
        return False

    def accept(self, chain, max_jumps=MAX_SEGMENT_JUMPS):
        """Check and (if fine) append a candidate chain of surfaces. Returns True when it was added."""
        if not chain:
            return False
        prev = self.S[-1]
        jumps = 0
        flights = []         # (from, to) pairs that are jumps: the air between them must stay empty
        for c in chain:
            mom = prev.via in ("jump", "hop") and prev.in_dir == rules.jump_dir(prev.rect, c.rect)
            m = rules.check_move(prev, c, self.tier, mom)
            if not m.ok:
                return False
            c.via, c.in_dir, c.gap = m.kind, m.dir, m.gap
            if m.kind in ("jump", "hop"):
                jumps += 1
            if m.kind == "jump":
                flights.append((prev, c))
            prev = c
        if self.seg_jumps() + jumps > max_jumps:
            return False
        base = self.S[-1].group + 1
        if self.conflicts(chain, base) or self.flight_blocked(flights, chain):
            return False
        ck = self.n_checkpoints()
        for c in chain:
            c.group += base
            c.seg = ck
        self.S.extend(chain)
        for c in chain:
            self.mark(c)
        for (a, b) in flights:
            self.flights.append((self._flight_box(a, b), a, b))
        return True

    def backtrack(self, groups):
        """Remove the last few groups (never the start pad)."""
        self.backtracks += 1
        for _ in range(groups):
            if len(self.S) <= 1:
                break
            g = self.S[-1].group
            while len(self.S) > 1 and self.S[-1].group == g:
                self.S.pop()
        self.rebuild_grid()

    # ------------------------------------------------------------------ piece weights
    def weights(self):
        h, w = self.heat, self.world
        W = {"pad": 10.0}
        W["bridge"] = self.clamp((h - 1.05) * 2.2, 0.0, 2.2)
        W["stairs"] = 1.0 + 0.3 * min(h, 4)
        W["slabs"] = 0.0 if h < 1.5 else 1.0
        W["climb"] = 0.0 if h < 1.3 else 1.5
        W["zigzag"] = 0.0 if h < 1.6 else min(3.0, 0.6 + 0.35 * (h - 1.6))
        W["ladder"] = 0.0 if h < 2.0 else (1.3 if w != 9 else 0.8)
        W["ice"] = 0.0 if h < 4.0 else (3.0 if w == 4 else (1.0 if w == 10 else 0.5))
        W["trap"] = 0.0 if h < 5.0 else (1.4 if w >= 5 else 0.0)
        W["chain"] = 0.0 if h < 3.5 else min(5.0, 0.6 + 0.65 * (h - 3.5))
        W["long"] = 0.0 if w < 8 else 1.2
        return {k: v for k, v in W.items() if v > 0}

    def pick_piece(self):
        W = self.weights()
        total = sum(W.values())
        r = self.rng.random() * total
        for k in sorted(W):
            r -= W[k]
            if r <= 0:
                return k
        return "pad"

    def try_piece(self, name, force_turn=False, max_jumps=MAX_SEGMENT_JUMPS, headings=None, tries=6):
        cur = self.S[-1]
        fn = pieces.PIECES[name]
        for _ in range(tries):
            hds = headings if headings else [self.pick_heading(cur, force_turn)]
            for hd in hds:
                chain = fn(self, cur, hd)
                if chain and self.accept(chain, max_jumps):
                    return True
        return False

    # ------------------------------------------------------------------ the whole course
    def place_start(self):
        size = 5 if self.heat < 4 else 3
        x1 = MARGIN + 2
        zc = REGION // 2 + self.rng.randint(-8, 8)
        z1 = zc - size // 2
        rect = (x1, z1, x1 + size - 1, z1 + size - 1)
        y0 = 40
        self.ylo, self.yhi = y0 - int(0.4 * self.span), y0 + int(0.6 * self.span)
        wall = (x1 - 1, z1, x1 - 1, z1 + size - 1)
        s = Surface("start", rect, float(y0), group=0, via="start", out_dir=EAST, reserve=(wall,))
        self.S = [s]
        self.rebuild_grid()

    def run(self):
        self.place_start()
        iterations = 0
        fails = 0
        while True:
            iterations += 1
            if iterations > 2500 or self.backtracks > 120:
                raise PlanFailed("could not fit the course (%d surfaces so far)" % len(self.S))
            seg = self.seg_jumps()
            if len(self.S) >= self.n_target and seg >= 1:
                done = self.try_piece("finish", max_jumps=12, headings=[self.S[-1].out_dir,
                                                         turn_left(self.S[-1].out_dir), turn_right(self.S[-1].out_dir)])
                if done:
                    return self.S
                fails += 1
            elif seg >= self.seg_target() and self.try_piece("checkpoint", max_jumps=MAX_SEGMENT_JUMPS + 1):
                fails = 0
                continue
            else:
                name = self.pick_piece()
                if self.try_piece(name):
                    fails = 0
                    continue
                fails += 1
            if fails >= 10:
                self.backtrack(1 + min(6, fails // 10 + self.rng.randint(0, 2)))
                fails = 0


def rect_after(prev, hd, gap, along, across, lat=0):
    """Rectangle placed after `prev` in direction hd: `gap` clear blocks, `along` long, `across` wide, shifted `lat`."""
    px1, pz1, px2, pz2 = prev
    if hd[0]:
        if hd[0] > 0:
            x1 = px2 + 1 + gap
            x2 = x1 + along - 1
        else:
            x2 = px1 - 1 - gap
            x1 = x2 - along + 1
        c2 = pz1 + pz2 + 2 * lat
        z1 = (c2 - (across - 1)) // 2
        return (x1, z1, x2, z1 + across - 1)
    if hd[1] > 0:
        z1 = pz2 + 1 + gap
        z2 = z1 + along - 1
    else:
        z2 = pz1 - 1 - gap
        z1 = z2 - along + 1
    c2 = px1 + px2 + 2 * lat
    x1 = (c2 - (across - 1)) // 2
    return (x1, z1, x1 + across - 1, z2)
