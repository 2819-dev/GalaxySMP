"""Pet habitats (2.103): where each kind of pet feels at home, and how it gets used to a place.

- Every kind has a natural habitat: Penguins love an icy shore (water, ice, snow, fish), Dumplings a sunny meadow (grass,
  flowers, trees, friends) and Blubs a glowing grove (trees, moss, grass, friends). A spot's COMFORT (0-100) says how well
  it suits the pet, from what is around it (a quick look at the blocks, the fish and the other pets nearby).
- A pet gets used to a place: while it spends time near its HOME in a comfortable spot it becomes "settled in"
  (New here > Getting used to it > At home > Totally settled). Settled pets enjoy themselves more, play more often, heal a
  little and get bored more slowly. Away from home the feeling fades very slowly.
- Everything here is plain functions on plain numbers (the block reader is passed in), so it is cheap and easy to test.
"""
import math

from endstone_galaxylink.penguins import PENGUIN, DUMPLING, BLUB

# kind -> its habitat. wants: feature -> (weight, how many look-spots count as "plenty")
HABITATS = {
    PENGUIN: {"name": "Icy shore", "wants": {"water": (24, 5), "ice": (22, 3), "snow": (10, 4), "fish": (24, 1), "friend": (10, 1)}},
    DUMPLING: {"name": "Sunny meadow", "wants": {"grass": (24, 8), "flowers": (16, 2), "trees": (22, 3), "friend": (18, 1)}},
    BLUB: {"name": "Glowing grove", "wants": {"trees": (36, 4), "moss": (14, 2), "grass": (12, 6), "friend": (18, 1)}},
}
ROOM = (10, 30)          # every pet likes room to roam: weight, open look-spots that count as plenty
LABELS = {"water": "Water", "ice": "Ice", "snow": "Snow", "fish": "Fish", "friend": "Friends", "grass": "Grass",
          "flowers": "Flowers", "trees": "Trees", "moss": "Moss", "room": "Room to roam"}
ADVICE = {
    "water": "a little pond (a few water blocks)", "ice": "some ice blocks to slide on", "snow": "snow or snow layers",
    "fish": "a few fish swimming in the water", "friend": "a friend of its kind for company", "grass": "a patch of grass",
    "flowers": "some flowers", "trees": "a couple of trees or leaves", "moss": "moss blocks or ferns", "room": "more open space to roam",
}
RADIUS = 8               # how far around itself a pet looks (blocks)
STEP = 2                 # look at every second block
LEVELS = [(75, "Perfect", "§d"), (55, "Cozy", "§a"), (35, "Okay", "§e"), (15, "Bare", "§6"), (0, "Rough", "§c")]
TIERS = [(80, "Totally settled", "§d"), (50, "At home", "§a"), (20, "Settling in", "§e"), (0, "New here", "§7")]
OPEN = ("air", "cave_air", "void_air", "water", "flowing_water")
SOFT = ("short_grass", "tall_grass", "grass", "fern", "large_fern", "snow_layer", "torch", "deadbush", "sapling")
HAZARDS = ("lava", "fire", "cactus", "magma", "campfire", "berry_bush", "wither_rose")
FLOWERS = ("flower", "dandelion", "poppy", "tulip", "orchid", "allium", "bluet", "cornflower", "lily_of_the_valley",
           "sunflower", "lilac", "rose_bush", "peony", "torchflower", "pink_petals", "azalea")
MOSS = ("moss_block", "moss_carpet", "fern", "azalea", "glow_lichen", "spore_blossom", "big_dripleaf", "small_dripleaf", "hanging_roots")
GRASS = ("grass_block", "short_grass", "tall_grass", "grass", "podzol", "moss_block")


def bare(block_type):
    return str(block_type).split(":")[-1]


def habitat_of(kind):
    return HABITATS.get(kind)


def level_of(comfort):
    for need, label, colour in LEVELS:
        if comfort >= need:
            return label, colour
    return LEVELS[-1][1], LEVELS[-1][2]


def tier_of(settled):
    for need, label, colour in TIERS:
        if settled >= need:
            return label, colour
    return TIERS[-1][1], TIERS[-1][2]


def tier_index(settled):
    for i, (need, _, _) in enumerate(reversed(TIERS)):
        if settled < need:
            return i - 1 if i else 0
    return len(TIERS) - 1


def sense(block, x, y, z):
    """What is around a spot: {feature: how many of the look-spots show it, "hazard": n}. block(x, y, z) -> block type name."""
    bx, by, bz = int(math.floor(x)), int(math.floor(y)), int(math.floor(z))
    c = {"water": 0, "ice": 0, "snow": 0, "grass": 0, "flowers": 0, "trees": 0, "moss": 0, "room": 0, "hazard": 0}
    for dx in range(-RADIUS, RADIUS + 1, STEP):
        for dz in range(-RADIUS, RADIUS + 1, STEP):
            feet, head = bare(block(bx + dx, by, bz + dz)), bare(block(bx + dx, by + 1, bz + dz))
            if (feet in OPEN or feet in SOFT or any(f in feet for f in FLOWERS)) and head in OPEN:
                c["room"] += 1                    # a spot a pet can stand in or walk through
            for dy in (-1, 0, 1, 3, 5):
                t = feet if dy == 0 else head if dy == 1 else bare(block(bx + dx, by + dy, bz + dz))
                if not t or t in ("air", "cave_air", "void_air"):
                    continue
                if "water" in t and "lily" not in t:
                    if dy <= 0:
                        c["water"] += 1
                elif t in ("ice", "packed_ice", "blue_ice", "frosted_ice"):
                    c["ice"] += 1
                elif t in ("snow", "snow_layer", "snow_block"):
                    c["snow"] += 1
                elif t.endswith(("_log", "_wood", "_stem", "_leaves")) or t in ("log", "log2", "leaves", "leaves2"):
                    c["trees"] += 1
                elif any(h in t for h in HAZARDS):
                    c["hazard"] += 1
                elif dy <= 0 and t in GRASS:
                    c["grass"] += 1
                if dy <= 1 and any(f in t for f in FLOWERS):
                    c["flowers"] += 1
                if dy <= 1 and any(m in t for m in MOSS):
                    c["moss"] += 1
    return c


def score(kind, counts, fish=0, friends=0, hostile=False):
    """How well a spot suits this kind: (comfort 0-100, rows, tip).
    rows is [(feature, label, state, weight)] with state "plenty", "some" or "none", most important first; tip is plain advice."""
    hab = HABITATS.get(kind)
    if hab is None:
        return 50, [], ""
    have = dict(counts, fish=fish, friend=friends)
    wants = dict(hab["wants"])
    wants["room"] = ROOM
    total = sum(w for w, _ in wants.values())
    got = 0.0
    rows = []
    for key, (weight, need) in wants.items():
        n = have.get(key, 0)
        got += weight * min(1.0, n / need)
        rows.append((key, LABELS[key], "plenty" if n >= need else "some" if n > 0 else "none", weight))
    comfort = got / total * 100
    comfort -= min(35, 12 * counts.get("hazard", 0))       # lava, fire, cactus...
    if hostile:
        comfort -= 20
    comfort = int(max(0, min(100, round(comfort))))
    rows.sort(key=lambda r: -r[3])
    missing = [r for r in rows if r[2] != "plenty"]
    tip = f"Add {ADVICE[missing[0][0]]}" + (f" and {ADVICE[missing[1][0]]}" if len(missing) > 1 and comfort < 55 else "") + "." if missing else ""
    if counts.get("hazard", 0):
        tip = "Something here could hurt it (lava, fire or a cactus). " + tip
    return comfort, rows, tip


def describe(rows):
    """The rows as coloured lines for a form."""
    mark = {"plenty": "§a■", "some": "§e■", "none": "§8■"}
    word = {"plenty": "plenty", "some": "a little", "none": "none"}
    return [f"{mark[state]} §f{label} §8{word[state]}" for _, label, state, _ in rows]


def bar(pct, width=12, colour="§a"):
    filled = max(0, min(width, round(float(pct) / 100 * width)))
    return colour + "|" * filled + "§8" + "|" * (width - filled)


def noticed(counts, fish=0, friends=0):
    """Everything a pet can recognise around it (not only what its own kind wants), as words: ['a pond', 'ice', 'trees', 'room to roam']."""
    c = counts or {}
    out = []
    for key, need, word in (("water", 2, "a pond"), ("ice", 1, "ice"), ("snow", 1, "snow"), ("trees", 1, "trees"), ("grass", 2, "grass"),
                            ("flowers", 1, "flowers"), ("moss", 1, "moss")):
        if c.get(key, 0) >= need:
            out.append(word)
    if fish:
        out.append("fish")
    if friends:
        out.append("a friend" if friends == 1 else "friends")
    if c.get("room", 0) >= ROOM[1]:
        out.append("room to roam")
    return out


def words(items):
    """['ice', 'water', 'trees'] -> 'ice, water and trees'."""
    items = list(items)
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


BUILD = {
    PENGUIN: "Dig a small pond, edge it with ice and snow, and let a few fish swim in it. Penguins love company, too.",
    DUMPLING: "A grassy yard with flowers and a couple of trees. Add a friend or two: Dumplings are social.",
    BLUB: "A little grove: trees, moss and ferns. Blubs feel safest under leaves, with a friend close by.",
}


def guide():
    """The habitat guide text: what each pet loves."""
    out = []
    for kind, hab in HABITATS.items():
        likes = [LABELS[k].lower() for k in sorted(hab["wants"], key=lambda k: -hab["wants"][k][0])]
        out.append((kind, hab["name"], likes))
    return out
