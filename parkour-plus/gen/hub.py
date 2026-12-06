"""The hub: a bright 65 x 65 plaza floating in the sky. Spawn in the middle, ten colour-coded world gates, a welcome
stand, and one board wall per world (boards only for levels that exist). A 3-block parapet runs round the whole edge.

Coordinates are relative to the anchor. The anchor is the hub's SOUTH-WEST corner: the plaza runs east (+x) and north (-z)
from it:   x 0..64,  z -64..0,  floor blocks at y = 0 (you stand at y = 1).
"""
import math

from .canvas import Canvas
from .palettes import P

X1, X2 = 0, 64
Z1, Z2 = -64, 0
FLOOR_Y = 0
CX, CZ = 32, -32
KILL_Y = -64

# colour of each world (concrete name, matches the chat colour as closely as concrete allows)
WORLD_CONCRETE = ["lime", "green", "orange", "light_blue", "pink", "white", "red", "yellow", "purple", "black"]
WORLD_TRIM = ["white"] * 9 + ["red"]

DIGITS = {
    "0": ["111", "101", "101", "101", "111"], "1": ["010", "110", "010", "010", "111"],
    "2": ["111", "001", "111", "100", "111"], "3": ["111", "001", "111", "001", "111"],
    "4": ["101", "101", "111", "001", "001"], "5": ["111", "100", "111", "001", "111"],
    "6": ["111", "100", "111", "101", "111"], "7": ["111", "001", "001", "001", "001"],
    "8": ["111", "101", "111", "101", "111"], "9": ["111", "101", "111", "001", "111"],
}


def conc(name):
    return "%s%s_concrete" % (P, name)


class Hub:
    def __init__(self, built_levels):
        """built_levels: set of level ids that exist (only those get a board)."""
        self.canvas = Canvas()
        self.plaza = (X1, Z1, X2, Z2)
        self.floor_y = FLOOR_Y
        self.built = set(built_levels)
        self.boards = []
        self._underside()
        self._floor()
        self._rim()
        self._gates()
        self._board_walls()
        self._welcome_stand()
        self._features()
        b = self.canvas.bbox()
        self.bounds = [b[0] - 1, b[1] - 1, b[2] - 1, b[3] + 1, b[4] + 3, b[5] + 1]
        self.data = {
            "spawn": {"pos": [CX, FLOOR_Y + 1, CZ], "yaw": 0},
            "bounds": self.bounds,
            "boards": self.boards,
            "welcomeBoard": self.welcome_pos,
            "killY": KILL_Y,
        }

    # ---------------------------------------------------------------------------------- the island underneath
    def _underside(self):
        cv = self.canvas
        for k in range(1, 17):
            inset = k - 1 if k <= 3 else 2 + (k - 3) * 2
            if X2 - X1 - 2 * inset < 5:
                break
            block = [P + "stone", P + "andesite"][k % 2] if k < 12 else P + "deepslate"
            cv.box(X1 + inset, FLOOR_Y - k, Z1 + inset, X2 - inset, FLOOR_Y - k, Z2 - inset, block, role="support")
        # a glowing crystal hanging underneath
        cv.box(32, FLOOR_Y - 22, -32, 32, FLOOR_Y - 17, -32, P + "amethyst_block", role="support")
        cv.set(32, FLOOR_Y - 23, -32, P + "sea_lantern", role="support")

    # ---------------------------------------------------------------------------------- floor pattern
    def _floor(self):
        cells = {}
        for x in range(X1, X2 + 1):
            for z in range(Z1, Z2 + 1):
                cells[(x, z)] = (self._floor_block(x, z), None)
        # door mats: a colour rectangle with the world number in white, in front of every gate
        for k in range(10):
            x1, x2 = self._gate_span(k)
            z1, z2 = -44, -38
            col = conc(WORLD_CONCRETE[k])
            for x in range(x1, x2 + 1):
                for z in range(z1, z2 + 1):
                    cells[(x, z)] = (col, None)
            text = str(k + 1)
            width = len(text) * 3 + (len(text) - 1)
            left = x1 + (x2 - x1 + 1 - width) // 2
            for n, ch in enumerate(text):
                for row, bits in enumerate(DIGITS[ch]):
                    for col_i, bit in enumerate(bits):
                        if bit == "1":
                            cells[(left + n * 4 + col_i, z1 + 1 + row)] = (conc("white") if WORLD_CONCRETE[k] != "white" else conc("gray"), None)
        self.canvas.cells(FLOOR_Y, cells, role="surface")

    def _floor_block(self, x, z):
        dx, dz = x - CX, z - CZ
        ri = max(abs(dx), abs(dz))
        r = math.hypot(dx, dz)
        if r < 5.5:                                         # centre emblem: a plus sign (Parkour Plus) on a white disc
            if (abs(dx) <= 1 and abs(dz) <= 3) or (abs(dz) <= 1 and abs(dx) <= 3):
                return conc("lime")
            return P + "gold_block" if r >= 4.5 else conc("white")
        if 8 <= r < 11:                                     # ten wedges, one per world colour
            ang = (math.atan2(dz, dx) + math.pi) / (2 * math.pi)
            return conc(WORLD_CONCRETE[int(ang * 10) % 10])
        if ri >= 31:
            return conc("gray")
        if 27 <= ri <= 30:                                  # running track
            return conc("white") if ri in (27, 30) else conc("orange")
        return P + "white_concrete" if ((x >> 2) + (z >> 2)) % 2 == 0 else P + "smooth_quartz"

    # ---------------------------------------------------------------------------------- the parapet
    def _rim(self):
        cv, y = self.canvas, FLOOR_Y
        cv.box(X1, y + 1, Z1, X2, y + 2, Z1, P + "stone_bricks")
        cv.box(X1, y + 1, Z2, X2, y + 2, Z2, P + "stone_bricks")
        cv.box(X1, y + 1, Z1, X1, y + 2, Z2, P + "stone_bricks")
        cv.box(X2, y + 1, Z1, X2, y + 2, Z2, P + "stone_bricks")
        cv.box(X1, y + 3, Z1, X2, y + 3, Z1, P + "smooth_quartz")
        cv.box(X1, y + 3, Z2, X2, y + 3, Z2, P + "smooth_quartz")
        cv.box(X1, y + 3, Z1, X1, y + 3, Z2, P + "smooth_quartz")
        cv.box(X2, y + 3, Z1, X2, y + 3, Z2, P + "smooth_quartz")
        for k in range(8, 64, 8):                            # lamps along the top
            for (x, z) in ((k, Z1), (k, Z2), (X1, Z1 + k), (X2, Z1 + k)):
                cv.set(x, y + 4, z, P + "sea_lantern")

    # ---------------------------------------------------------------------------------- the ten world gates
    def _gate_span(self, k):
        if k < 9:
            c = 5 + 6 * k
            return c - 2, c + 2
        return 56, 62

    def _gates(self):
        cv, y, z = self.canvas, FLOOR_Y, -46
        for k in range(10):
            x1, x2 = self._gate_span(k)
            col = conc(WORLD_CONCRETE[k])
            cv.box(x1, y + 1, z, x1, y + 5, z, P + "quartz_block")
            cv.box(x2, y + 1, z, x2, y + 5, z, P + "quartz_block")
            cv.box(x1, y + 5, z, x2, y + 5, z, col)
            cv.box(x1, y + 6, z, x2, y + 6, z, conc(WORLD_TRIM[k]))
            cv.set(x1, y + 6, z, P + "sea_lantern")
            cv.set(x2, y + 6, z, P + "sea_lantern")

    # ---------------------------------------------------------------------------------- one board wall per world
    def _board_walls(self):
        """World 1-3 north, 4-6 west, 7-9 south, 10 east. Each wall is 20 wide and holds 5 x 2 boards."""
        cv, y = self.canvas, FLOOR_Y
        layout = []
        for i in range(3):
            layout.append(("N", 2 + 20 * i))
        for i in range(3):
            layout.append(("W", -62 + 20 * i))
        for i in range(3):
            layout.append(("S", 2 + 20 * i))
        layout.append(("E", -62))
        for w, (side, s0) in enumerate(layout):
            colour, trim = conc(WORLD_CONCRETE[w]), conc(WORLD_TRIM[w])
            if side in "NS":
                z = Z1 if side == "N" else Z2
                cv.box(s0, y + 1, z, s0 + 19, y + 9, z, conc("gray"))
                cv.box(s0, y + 8, z, s0 + 19, y + 9, z, colour)
                cv.box(s0, y + 7, z, s0 + 19, y + 7, z, trim)
                cv.box(s0, y + 4, z, s0 + 19, y + 4, z, trim)
                for gx in (s0, s0 + 19):
                    cv.box(gx, y + 1, z, gx, y + 9, z, P + "quartz_block")
            else:
                x = X1 if side == "W" else X2
                cv.box(x, y + 1, s0, x, y + 9, s0 + 19, conc("gray"))
                cv.box(x, y + 8, s0, x, y + 9, s0 + 19, colour)
                cv.box(x, y + 7, s0, x, y + 7, s0 + 19, trim)
                cv.box(x, y + 4, s0, x, y + 4, s0 + 19, trim)
                for gz in (s0, s0 + 19):
                    cv.box(x, y + 1, gz, x, y + 9, gz, P + "quartz_block")
            # board positions: 5 columns, 2 rows (levels 1-5 on the top row, 6-10 below)
            for n in range(10):
                level_id = w * 10 + n + 1
                col, row = n % 5, n // 5
                along = s0 + 2 + 4 * col + 0.5
                height = FLOOR_Y + (6.0 if row == 0 else 3.0)
                if side == "N":
                    pos = [along, height, Z1 + 1.5]
                elif side == "S":
                    pos = [along, height, Z2 - 0.5]
                elif side == "W":
                    pos = [X1 + 1.5, height, along]
                else:
                    pos = [X2 - 0.5, height, along]
                if level_id in self.built:
                    self.boards.append({"levelId": level_id, "pos": pos})

    # ---------------------------------------------------------------------------------- welcome stand
    def _welcome_stand(self):
        cv, y = self.canvas, FLOOR_Y
        z = -23
        for x in (24, 40):
            cv.box(x, y + 1, z, x, y + 8, z, P + "quartz_block")
            cv.set(x, y + 9, z, P + "sea_lantern")
        cv.box(25, y + 4, z, 39, y + 8, z, conc("black"))
        cv.box(25, y + 8, z, 39, y + 8, z, conc("lime"))
        cv.box(25, y + 4, z, 39, y + 4, z, conc("lime"))
        # text hangs on the north face (the side the spawn looks at)
        self.welcome_pos = [32.5, FLOOR_Y + 6.0, z - 0.5]

    # ---------------------------------------------------------------------------------- scenery of the plaza
    def _features(self):
        cv, y = self.canvas, FLOOR_Y
        # four garden beds with a tree
        for (cx, cz) in ((14, -14), (50, -14), (14, -50), (50, -50)):
            cv.box(cx - 3, y + 1, cz - 3, cx + 3, y + 1, cz + 3, P + "stone_bricks")
            cv.box(cx - 2, y + 1, cz - 2, cx + 2, y + 1, cz + 2, P + "grass_block")
            cv.box(cx, y + 2, cz, cx, y + 5, cz, P + "oak_log")
            cv.box(cx - 2, y + 5, cz - 1, cx + 2, y + 6, cz + 1, P + "oak_leaves")
            cv.box(cx - 1, y + 5, cz - 2, cx + 1, y + 6, cz + 2, P + "oak_leaves")
            cv.box(cx - 1, y + 7, cz - 1, cx + 1, y + 7, cz + 1, P + "oak_leaves")
            for (dx, dz, c) in ((-2, -2, "red"), (2, -2, "yellow"), (-2, 2, "pink"), (2, 2, "red"), (0, 2, "yellow"), (0, -2, "pink")):
                cv.set(cx + dx, y + 2, cz + dz, "%s%s_wool" % (P, c))
        # lamp posts round the middle
        for (dx, dz) in ((-9, -9), (9, -9), (-9, 9), (9, 9)):
            x, z = CX + dx, CZ + dz
            cv.box(x, y + 1, z, x, y + 5, z, P + "quartz_block")
            cv.set(x, y + 6, z, P + "sea_lantern")
        # towers in the four corners
        for (x, z) in ((5, -5), (59, -5), (5, -59), (59, -59)):
            cv.box(x - 1, y + 1, z - 1, x + 1, y + 2, z + 1, P + "quartz_block")
            cv.box(x, y + 3, z, x, y + 9, z, P + "quartz_block")
            cv.box(x - 1, y + 10, z - 1, x + 1, y + 10, z + 1, P + "sea_lantern")
        # benches facing the middle
        for (bx, bz, d) in ((22, -32, 1), (42, -32, 0)):
            for k in range(-2, 3):
                cv.set(bx, y + 1, bz + k, P + "oak_stairs", {"weirdo_direction": d, "upside_down_bit": False})
