"""A canvas is an ordered list of filled boxes. Later boxes overwrite earlier ones, exactly like the in-game builder
(which clears the area to air, then fills the boxes in order). `raster()` replays the list into single blocks so the
validator can look at what the world will really contain.

Every box has a role:
  surface  blocks you stand on or climb (floors, stairs, ladders, the wall behind a ladder)
  support  what holds platforms up (decoration under the floor)
  deco     everything else (scenery, arches, boards, the hub)
"""
from collections import defaultdict

AIR = "minecraft:air"


def state_key(state):
    """Hashable form of a block-state dict (None / {} -> None)."""
    if not state:
        return None
    return tuple(sorted(state.items()))


class Canvas:
    def __init__(self):
        self.ops = []   # (block, state_key, x1, y1, z1, x2, y2, z2, role)

    # ---- drawing ----
    def box(self, x1, y1, z1, x2, y2, z2, block, state=None, role="deco"):
        if x1 > x2:
            x1, x2 = x2, x1
        if y1 > y2:
            y1, y2 = y2, y1
        if z1 > z2:
            z1, z2 = z2, z1
        self.ops.append((block, state_key(state), x1, y1, z1, x2, y2, z2, role))

    def set(self, x, y, z, block, state=None, role="deco"):
        self.box(x, y, z, x, y, z, block, state, role)

    def rects(self, y, rects, block, state=None, role="deco"):
        for (x1, z1, x2, z2) in rects:
            self.box(x1, y, z1, x2, y, z2, block, state, role)

    def cells(self, y, cellmap, role="deco"):
        """Fill single-layer patterns: cellmap = {(x, z): (block, state_dict_or_None)}; merged into few boxes."""
        groups = defaultdict(list)
        for (x, z), (block, state) in cellmap.items():
            groups[(block, state_key(state))].append((x, z))
        for (block, skey) in sorted(groups, key=lambda k: (k[0], str(k[1]))):
            for (x1, z1, x2, z2) in mesh_2d(groups[(block, skey)]):
                self.ops.append((block, skey, x1, y, z1, x2, y, z2, role))

    def extend(self, other):
        self.ops.extend(other.ops)

    # ---- moving / measuring ----
    def translate(self, dx, dy, dz):
        self.ops = [(b, s, x1 + dx, y1 + dy, z1 + dz, x2 + dx, y2 + dy, z2 + dz, r)
                    for (b, s, x1, y1, z1, x2, y2, z2, r) in self.ops]

    def bbox(self):
        if not self.ops:
            return None
        xs1 = min(o[2] for o in self.ops)
        ys1 = min(o[3] for o in self.ops)
        zs1 = min(o[4] for o in self.ops)
        xs2 = max(o[5] for o in self.ops)
        ys2 = max(o[6] for o in self.ops)
        zs2 = max(o[7] for o in self.ops)
        return [xs1, ys1, zs1, xs2, ys2, zs2]

    def raster(self):
        """{(x, y, z): (block, state_key, role)} after all boxes are placed in order (air removes blocks)."""
        grid = {}
        for (b, s, x1, y1, z1, x2, y2, z2, r) in self.ops:
            if b == AIR:
                for x in range(x1, x2 + 1):
                    for y in range(y1, y2 + 1):
                        for z in range(z1, z2 + 1):
                            grid.pop((x, y, z), None)
                continue
            val = (b, s, r)
            for x in range(x1, x2 + 1):
                for y in range(y1, y2 + 1):
                    for z in range(z1, z2 + 1):
                        grid[(x, y, z)] = val
        return grid


def mesh_2d(cells):
    """Merge a set of (x, z) cells into few rectangles (x1, z1, x2, z2): runs along x, then stacked along z."""
    rows = defaultdict(list)
    for (x, z) in cells:
        rows[z].append(x)
    out = []
    active = {}   # (x1, x2) -> z where this run started
    prev_z = None
    for z in sorted(rows):
        xs = sorted(rows[z])
        runs = []
        start = prev = xs[0]
        for x in xs[1:]:
            if x == prev + 1:
                prev = x
                continue
            runs.append((start, prev))
            start = prev = x
        runs.append((start, prev))
        if prev_z is not None and z != prev_z + 1:
            for (r, z0) in active.items():
                out.append((r[0], z0, r[1], prev_z))
            active = {}
        new_active = {}
        for r in runs:
            new_active[r] = active.pop(r, z)
        for (r, z0) in active.items():
            out.append((r[0], z0, r[1], prev_z))
        active = new_active
        prev_z = z
    for (r, z0) in active.items():
        out.append((r[0], z0, r[1], prev_z))
    return out
