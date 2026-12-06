"""The data the generator passes around: a Surface is one standing area on the path."""
from dataclasses import dataclass, field

# Headings on the map. Minecraft: +x = east, +z = south.
EAST, SOUTH, WEST, NORTH = (1, 0), (0, 1), (-1, 0), (0, -1)
DIRS = [EAST, SOUTH, WEST, NORTH]


def turn_left(d):
    """Quarter turn to the left as seen from above (east -> north)."""
    return (d[1], -d[0])


def turn_right(d):
    return (-d[1], d[0])


def lateral(d):
    """Unit vector across the heading (always positive components): x-heading -> (0, 1), z-heading -> (1, 0)."""
    return (abs(d[1]), abs(d[0]))


def yaw_for(d):
    """Bedrock yaw for looking along d: 0 = south (+z), 90 = west, 180 = north, -90 = east."""
    return {(0, 1): 0, (-1, 0): 90, (0, -1): 180, (1, 0): -90}[d]


@dataclass
class Surface:
    kind: str                      # pad, beam, stair, slab, trap, start, checkpoint, finish, walk
    rect: tuple                    # (x1, z1, x2, z2) inclusive cells
    top: float                     # height you stand at
    mat: str = "normal"            # "normal" | "ice"
    group: int = 0                 # surfaces of one piece (a stair run, a beam) share a group
    via: str = "start"             # how you get here: start | jump | walk | step | hop | ladder
    out_dir: tuple = EAST          # heading of the course after this surface
    asc: tuple = None              # stairs: the direction they climb toward
    ladder: dict = None            # via == "ladder": {"cell": (x, z), "wall": (x, z), "face": (dx, dz)}
    reserve: tuple = ()            # extra rectangles that must stay free (arch columns, board wall)
    seg: int = 0                   # number of checkpoints passed before this surface (used for the World 10 remix)
    # filled in by the planner after a move check
    in_dir: tuple = None
    gap: float = 0.0

    def cells(self):
        x1, z1, x2, z2 = self.rect
        return [(x, z) for x in range(x1, x2 + 1) for z in range(z1, z2 + 1)]

    @property
    def w(self):
        return self.rect[2] - self.rect[0] + 1

    @property
    def d(self):
        return self.rect[3] - self.rect[1] + 1

    @property
    def area(self):
        return self.w * self.d

    @property
    def fat(self):
        """The rectangles this surface keeps to itself (its own cells plus reserved decoration cells)."""
        return (self.rect,) + tuple(self.reserve)

    def centre_cell(self):
        x1, z1, x2, z2 = self.rect
        return ((x1 + x2) // 2, (z1 + z2) // 2)

    def shift(self, dx, dy, dz):
        x1, z1, x2, z2 = self.rect
        self.rect = (x1 + dx, z1 + dz, x2 + dx, z2 + dz)
        self.top += dy
        self.reserve = tuple((r[0] + dx, r[1] + dz, r[2] + dx, r[3] + dz) for r in self.reserve)
        if self.ladder:
            c, w = self.ladder["cell"], self.ladder["wall"]
            self.ladder = dict(self.ladder, cell=(c[0] + dx, c[1] + dz), wall=(w[0] + dx, w[1] + dz))
