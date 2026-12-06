"""Jump physics for Parkour Plus: every number the map is allowed to ask of a player.

Bedrock, sprinting, with a run-up. These limits are CONSERVATIVE on purpose: nobody can test the map in
Minecraft here, so every jump the generator makes must be easier than what a normal player can do.

Words used below
  gap      the number of clear (air) blocks between the nearest edges of two platforms.
           Diagonal jumps use the true distance between the nearest edges: hypot(gap_x, gap_z).
  top      the height you stand at (a full block at y gives top = y + 1, a bottom slab gives y + 0.5).
  run-up   how many blocks of platform lie behind the take-off edge, in the direction of the jump.
  momentum a jump that lands and jumps again in a straight line keeps its speed (a "chain"), worth 1 block of run-up.

Everything the validator checks is written down here, so the numbers live in one place.
"""
import math

# ----------------------------------------------------------------------------------------------
# Difficulty tiers (by world). Worlds 1-3 easy, 4-7 medium, 8-10 hard.
# ----------------------------------------------------------------------------------------------
def tier_for_world(world):
    if world <= 3:
        return "easy"
    if world <= 7:
        return "medium"
    return "hard"


# Largest clear gap on flat ground. A real sprint jump clears about 4 blocks with a good run-up, so 2/3/4 leave room.
GAP_CAP = {"easy": 2, "medium": 3, "hard": 4}
# Going UP one block: gap <= 3 (easy worlds <= 2). Never more than 1 block up without stairs/slab/ladder.
UP_GAP_CAP = {"easy": 2, "medium": 3, "hard": 3}
MAX_UP = 1.0          # a jump reaches 1.25 blocks; we ask for at most 1
STEP_UP = 0.5         # slabs/stairs: you walk up 0.5 without jumping
# Going DOWN: +1 gap per block lower (max 3 lower), but never above the tier's own ceiling.
MAX_DROP = 3.0
TIER_MAX_WITH_DROP = {"easy": 3, "medium": 3, "hard": 4}
ABS_MAX_GAP = 4       # "never more"

# Run-up needed in front of a jump (blocks of platform behind the take-off edge, along the jump).
def runup_needed(gap):
    if gap <= 2.0:
        return 0       # short hops need no run-up
    if gap <= 3.0:
        return 2       # 3-block gap: 2 blocks of run-up (1 if the player arrives with chain momentum)
    return 3           # 4-block gap: 3+ blocks of run-up, and chain momentum does NOT count
MOMENTUM_BONUS = 1     # a straight chain of jumps carries speed; counts for gaps <= 3 only

# Landing platform: how big it must be so a slightly long jump is forgiving.
def landing_min_area(tier, gap):
    """Smallest landing platform area (cells) for a jump with this gap."""
    if tier == "easy":
        return 4 if gap >= 1 else 1        # 2x2 or bigger after any real jump
    if tier == "medium":
        return 4 if gap > 2 else 1
    return 4 if gap > 3 else 1             # hard worlds: 1x1 chains up to a 3-gap, 4-gaps need 2x2+

def landing_min_along(tier, gap):
    """Smallest landing length along the jump (so you do not overshoot)."""
    return 2 if gap > 3 else 1

# Ice (slippery): you keep sliding, so give room. Ice is never right before a 1x1 platform.
ICE_BLOCKS = ("minecraft:packed_ice", "minecraft:blue_ice", "minecraft:ice")
ICE_LAND_MIN_ALONG = 4     # landing on ice: the ice must be 4+ long ("1+ block longer" than a normal 3)
ICE_MIN_WIDTH = 2
ICE_TAKEOFF_MAX_GAP = 2    # jumping off ice: gap <= 2 ...
ICE_TAKEOFF_MIN_AREA = 4   # ... onto a platform of at least 2x2 (never a 1x1)
# Slime would bounce players. It is not in the block list at all; this just says when it could ever come in.
SLIME_FIRST_WORLD = 4

# Climbing: ladders only (vines/scaffolding are fiddly on touch screens).
LADDER_MIN, LADDER_MAX = 4, 8

# Space
HEADROOM = 3           # air above every standing surface (and above the ladder top pad, etc.)
KILL_DEPTH = 12        # killY = lowest standing surface - 12
SEP_FAR = 5            # clear blocks between parts of the path that are not neighbours
SEP_NEAR = 3           # ... and for parts only 2 or 3 platforms apart
CHECKPOINT_JUMPS = (6, 10)        # jumps between checkpoints (start -> cp, cp -> cp)
LAST_SEGMENT_JUMPS = (3, 12)      # last checkpoint -> finish
REL_Y_RANGE = (-150, 150)

# Heights of things that are not a full block (for the validator).
SLAB_HEIGHT = 0.5

# ----------------------------------------------------------------------------------------------
# Geometry between two rectangular platforms
# ----------------------------------------------------------------------------------------------
def _overlap(a1, a2, b1, b2):
    return min(a2, b2) - max(a1, b1) + 1


def rect_info(ra, rb):
    """(gx, gz, ox, oz): clear blocks along x and z (0 when the ranges overlap), and the overlap lengths."""
    ox = _overlap(ra[0], ra[2], rb[0], rb[2])
    oz = _overlap(ra[1], ra[3], rb[1], rb[3])
    gx = 0 if ox > 0 else -ox
    gz = 0 if oz > 0 else -oz
    return gx, gz, ox, oz


def rect_distance(ra, rb):
    gx, gz, ox, oz = rect_info(ra, rb)
    return math.hypot(gx, gz)


def rects_overlap(ra, rb):
    gx, gz, ox, oz = rect_info(ra, rb)
    return ox > 0 and oz > 0


def inflate(r, n):
    return (r[0] - n, r[1] - n, r[2] + n, r[3] + n)


def centre(r):
    return ((r[0] + r[2] + 1) / 2.0, (r[1] + r[3] + 1) / 2.0)


def extent(r, axis):
    return (r[2] - r[0] + 1) if axis == 0 else (r[3] - r[1] + 1)


def sign(v):
    return (v > 0) - (v < 0)


def jump_dir(a_rect, b_rect):
    """Unit vector (dx, dz) of the jump from a to b: the axis with the bigger gap, else the bigger centre distance."""
    gx, gz, _, _ = rect_info(a_rect, b_rect)
    ca, cb = centre(a_rect), centre(b_rect)
    if gx > gz:
        axis = 0
    elif gz > gx:
        axis = 1
    else:
        axis = 0 if abs(cb[0] - ca[0]) >= abs(cb[1] - ca[1]) else 1
    d = sign(cb[axis] - ca[axis])
    return (d, 0) if axis == 0 else (0, d)


# ----------------------------------------------------------------------------------------------
# One move between two surfaces
# ----------------------------------------------------------------------------------------------
class Move:
    """The verdict on one step of the path."""
    __slots__ = ("ok", "kind", "gap", "dy", "dir", "why")

    def __init__(self, ok, kind, gap, dy, direction, why=""):
        self.ok, self.kind, self.gap, self.dy, self.dir, self.why = ok, kind, gap, dy, direction, why

    def __repr__(self):
        return "Move(%s,%s,gap=%.2f,dy=%+.1f%s)" % ("ok" if self.ok else "BAD", self.kind, self.gap, self.dy,
                                                    "" if self.ok else ", " + self.why)


def effective_cap(tier, dy):
    """Largest allowed gap for a jump that changes height by dy (positive = up)."""
    cap = GAP_CAP[tier]
    if dy > STEP_UP:
        cap = min(cap, UP_GAP_CAP[tier])
    elif dy < 0:
        cap = min(cap + int(min(-dy, MAX_DROP)), TIER_MAX_WITH_DROP[tier])
    return min(cap, ABS_MAX_GAP)


def check_move(a, b, tier, momentum=False):
    """Can a player get from surface a to surface b? (a, b are model.Surface.)

    momentum: True when the player reached `a` by a jump in the same direction as this jump.
    Ladder moves (b.via == 'ladder') are handled by check_ladder.
    """
    dy = b.top - a.top
    gx, gz, ox, oz = rect_info(a.rect, b.rect)
    if ox > 0 and oz > 0:
        return Move(False, "bad", 0, dy, (0, 0), "platforms overlap")
    dist = math.hypot(gx, gz)
    direction = jump_dir(a.rect, b.rect)
    if b.via == "ladder":
        return check_ladder(a, b)
    touching = (gx == 0 and gz == 0) and (ox > 0 or oz > 0)
    # ---- walking (the platforms share an edge) ----
    if touching:
        if dy <= 0:
            if -dy > MAX_DROP:
                return Move(False, "bad", 0, dy, direction, "walk-off drop of %.1f is more than %d" % (-dy, MAX_DROP))
            return _ice_checks(a, b, Move(True, "walk", 0, dy, direction))
        if dy <= STEP_UP + 1e-9:
            return _ice_checks(a, b, Move(True, "step", 0, dy, direction))
        if dy <= MAX_UP + 1e-9:
            kind = "step" if b.kind in ("stair", "slab") else "hop"
            return _ice_checks(a, b, Move(True, kind, 0, dy, direction))
        return Move(False, "bad", 0, dy, direction, "step up of %.1f needs stairs, a slab or a ladder" % dy)
    # ---- jumping ----
    if dy > MAX_UP + 1e-9:
        return Move(False, "bad", dist, dy, direction, "jump up %.1f is more than %d" % (dy, MAX_UP))
    if -dy > MAX_DROP + 1e-9:
        return Move(False, "bad", dist, dy, direction, "drop of %.1f is more than %d" % (-dy, MAX_DROP))
    cap = effective_cap(tier, dy)
    if dist > cap + 1e-9:
        return Move(False, "bad", dist, dy, direction, "gap %.2f is over the %s limit %d (dy %+.1f)" % (dist, tier, cap, dy))
    axis = 0 if direction[0] != 0 else 1
    run = extent(a.rect, axis)
    need = runup_needed(dist)
    if dist <= 3.0 and momentum:
        run += MOMENTUM_BONUS
    if run < need:
        return Move(False, "bad", dist, dy, direction, "gap %.2f needs a run-up of %d, the platform gives %d" % (dist, need, run))
    land_area = (b.rect[2] - b.rect[0] + 1) * (b.rect[3] - b.rect[1] + 1)
    if land_area < landing_min_area(tier, dist):
        return Move(False, "bad", dist, dy, direction, "landing platform is too small for gap %.2f" % dist)
    if extent(b.rect, axis) < landing_min_along(tier, dist):
        return Move(False, "bad", dist, dy, direction, "landing platform is too short for gap %.2f" % dist)
    return _ice_checks(a, b, Move(True, "jump", dist, dy, direction))


def _ice_checks(a, b, move):
    if not move.ok:
        return move
    for s in (a, b):
        if s.mat == "ice" and min(s.rect[2] - s.rect[0] + 1, s.rect[3] - s.rect[1] + 1) < ICE_MIN_WIDTH:
            return Move(False, "bad", move.gap, move.dy, move.dir, "ice must be at least %d wide" % ICE_MIN_WIDTH)
    axis = 0 if move.dir[0] != 0 else 1
    if b.mat == "ice" and move.kind in ("jump", "hop"):
        if extent(b.rect, axis) < ICE_LAND_MIN_ALONG:
            return Move(False, "bad", move.gap, move.dy, move.dir, "landing on ice needs %d+ blocks of ice" % ICE_LAND_MIN_ALONG)
    if a.mat == "ice" and move.kind in ("jump", "hop"):
        area = (b.rect[2] - b.rect[0] + 1) * (b.rect[3] - b.rect[1] + 1)
        if move.gap > ICE_TAKEOFF_MAX_GAP or area < ICE_TAKEOFF_MIN_AREA or extent(b.rect, axis) < 2:
            return Move(False, "bad", move.gap, move.dy, move.dir, "jumping off ice: gap <= %d and a 2x2+ landing" % ICE_TAKEOFF_MAX_GAP)
    return move


def check_ladder(a, b):
    """a = bottom platform, b = top platform (b.ladder says where the ladder is)."""
    dy = b.top - a.top
    info = b.ladder or {}
    if not (LADDER_MIN <= dy <= LADDER_MAX) or dy != int(dy):
        return Move(False, "bad", 0, dy, (0, 0), "ladder rise %.1f is outside %d-%d" % (dy, LADDER_MIN, LADDER_MAX))
    cell, wall = info.get("cell"), info.get("wall")
    if not cell or not wall:
        return Move(False, "bad", 0, dy, (0, 0), "ladder data missing")
    in_a = a.rect[0] <= cell[0] <= a.rect[2] and a.rect[1] <= cell[1] <= a.rect[3]
    in_b = b.rect[0] <= wall[0] <= b.rect[2] and b.rect[1] <= wall[1] <= b.rect[3]
    adjacent = abs(cell[0] - wall[0]) + abs(cell[1] - wall[1]) == 1
    if not (in_a and in_b and adjacent):
        return Move(False, "bad", 0, dy, (0, 0), "ladder is not between the two platforms")
    d = (wall[0] - cell[0], wall[1] - cell[1])
    axis = 0 if d[0] != 0 else 1
    if extent(b.rect, axis) < 2:
        return Move(False, "bad", 0, dy, d, "the platform on top of a ladder must be 2+ long")
    return Move(True, "ladder", 0, dy, d)


def tier_cap_summary():
    """Human text for the report/docs."""
    return {t: {"flat": GAP_CAP[t], "up1": UP_GAP_CAP[t], "with_drop": TIER_MAX_WITH_DROP[t]} for t in GAP_CAP}
