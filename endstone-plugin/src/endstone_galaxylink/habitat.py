"""Pet habitats (2.103): where each kind of pet feels at home, and how it gets used to a place.

- Every kind has a natural habitat: Penguins love an icy shore (water, ice, snow, fish), Dumplings a sunny meadow (grass,
  flowers, trees, friends), Blubs a glowing grove (trees, moss, grass, friends) and Bunnies a clover burrow (short grass and
  clover, flowers (dandelions most), a veggie patch, a cozy hideaway, a friend). A spot's COMFORT (0-100) says how well
  it suits the pet, from what is around it (a quick look at the blocks, the fish and the other pets nearby).
- A kind can also DISLIKE something (Bunnies hate lots of water: up to 15 points off) and can be SCARED by mobs that are not
  monsters (a wolf or a fox close by counts like a hostile for Bunnies only; see petlife.py).
- A pet gets used to a place: while it spends time near its HOME in a comfortable spot it becomes "settled in"
  (New here > Getting used to it > At home > Totally settled). Settled pets enjoy themselves more, play more often, heal a
  little and get bored more slowly. Away from home the feeling fades very slowly.
- Everything here is plain functions on plain numbers (the block reader is passed in), so it is cheap and easy to test.
"""
import math

from endstone_galaxylink.penguins import PENGUIN, DUMPLING, BLUB, BUNNY

# kind -> its habitat. wants: feature -> (weight, how many look-spots count as "plenty").
# Optional: dislikes: feature -> (most points it can take off, how many look-spots take off all of them),
#           bonus: feature -> a second feature that counts extra towards it (a dandelion counts double for a bunny),
#           scared_by: mobs that frighten it when they are close (they count like a hostile for this kind only).
HABITATS = {
    PENGUIN: {"name": "Icy shore", "wants": {"water": (24, 5), "ice": (22, 3), "snow": (10, 4), "fish": (24, 1), "friend": (10, 1)}},
    DUMPLING: {"name": "Sunny meadow", "wants": {"grass": (24, 8), "flowers": (16, 2), "trees": (22, 3), "friend": (18, 1)}},
    BLUB: {"name": "Glowing grove", "wants": {"trees": (36, 4), "moss": (14, 2), "grass": (12, 6), "friend": (18, 1)}},
    BUNNY: {"name": "Clover burrow", "wants": {"grass": (30, 8), "flowers": (16, 3), "crops": (14, 2), "cover": (14, 2), "friend": (18, 1)},
            "bonus": {"flowers": "dandelions"}, "dislikes": {"water": (15, 10)}, "scared_by": ("minecraft:wolf", "minecraft:fox")},
}
ROOM = (10, 30)          # every pet likes room to roam: weight, open look-spots that count as plenty
LABELS = {"water": "Water", "ice": "Ice", "snow": "Snow", "fish": "Fish", "friend": "Friends", "grass": "Grass",
          "flowers": "Flowers", "trees": "Trees", "moss": "Moss", "room": "Room to roam", "crops": "Veggie patch", "cover": "Cozy hideaway"}
ADVICE = {
    "water": "a little pond (a few water blocks)", "ice": "some ice blocks to slide on", "snow": "snow or snow layers",
    "fish": "a few fish swimming in the water", "friend": "a friend of its kind for company", "grass": "a patch of grass",
    "flowers": "some flowers", "trees": "a couple of trees or leaves", "moss": "moss blocks or ferns", "room": "more open space to roam",
    "crops": "a little veggie patch (carrots, potatoes, beetroot or wheat) or a hay bale",
    "cover": "a cozy nook with a roof over it, under leaves or with hay or dirt around it",
}
DISLIKES = {"water": ("lots of water", "There is a lot of water here, and bunnies don't like getting wet.")}   # feature -> (label, tip)
RADIUS = 8               # how far around itself a pet looks (blocks)
STEP = 2                 # look at every second block
LEVELS = [(75, "Perfect", "§d"), (55, "Cozy", "§a"), (35, "Okay", "§e"), (15, "Bare", "§6"), (0, "Rough", "§c")]
TIERS = [(80, "Totally settled", "§d"), (50, "At home", "§a"), (20, "Settling in", "§e"), (0, "New here", "§7")]
OPEN = ("air", "cave_air", "void_air", "water", "flowing_water")
SOFT = ("short_grass", "tall_grass", "grass", "fern", "large_fern", "snow_layer", "torch", "deadbush", "sapling", "moss_carpet")
HAZARDS = ("lava", "fire", "cactus", "magma", "campfire", "berry_bush", "wither_rose")
FLOWERS = ("flower", "dandelion", "poppy", "tulip", "orchid", "allium", "bluet", "cornflower", "lily_of_the_valley",
           "sunflower", "lilac", "rose_bush", "peony", "torchflower", "pink_petals", "azalea")
MOSS = ("moss_block", "moss_carpet", "fern", "azalea", "glow_lichen", "spore_blossom", "big_dripleaf", "small_dripleaf", "hanging_roots")
GRASS = ("grass_block", "short_grass", "tall_grass", "grass", "podzol", "moss_block", "moss_carpet")
CROPS = ("wheat", "carrots", "potatoes", "beetroot", "hay_block")        # a veggie patch: crops on farmland, or a hay bale
# what makes a roof, a hedge or a wall for a cozy hideaway: leaves, planks, logs, hay, dirt, stone...
WALLS = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), (2, 0), (-2, 0), (0, 2), (0, -2))   # where a wall may be
SHELTER_ENDS = ("_leaves", "_planks", "_slab", "_log", "_wood", "_wool", "_bricks", "_stairs", "_terracotta", "_block")
SHELTER = ("leaves", "leaves2", "log", "log2", "planks", "dirt", "coarse_dirt", "rooted_dirt", "podzol", "mud", "stone",
           "cobblestone", "gravel", "clay", "sandstone", "mycelium", "bamboo_mosaic")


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


def sheltering(block_type):
    """True for a block that makes a roof, a hedge or a wall (leaves, planks, logs, hay, dirt, stone...)."""
    t = bare(block_type)
    return t in SHELTER or t.endswith(SHELTER_ENDS)


def sense(block, x, y, z):
    """What is around a spot: {feature: how many of the look-spots show it, "hazard": n}. block(x, y, z) -> block type name.
    (crops: crops and hay bales. cover: a dry spot a pet can stand in with a low roof over it (2 or 3 blocks up) and a wall or
    hedge within 2 blocks: a nook under leaves, hay or dirt. dandelions: only counts extra for kinds that ask for it, see HABITATS.)"""
    bx, by, bz = int(math.floor(x)), int(math.floor(y)), int(math.floor(z))
    c = {"water": 0, "ice": 0, "snow": 0, "grass": 0, "flowers": 0, "trees": 0, "moss": 0, "room": 0, "hazard": 0,
         "crops": 0, "cover": 0, "dandelions": 0}
    for dx in range(-RADIUS, RADIUS + 1, STEP):
        for dz in range(-RADIUS, RADIUS + 1, STEP):
            feet, head = bare(block(bx + dx, by, bz + dz)), bare(block(bx + dx, by + 1, bz + dz))
            standable = (feet in OPEN or feet in SOFT or any(f in feet for f in FLOWERS)) and head in OPEN
            if standable:
                c["room"] += 1                    # a spot a pet can stand in or walk through
            seen = {}
            for dy in (-1, 0, 1, 3, 5):
                t = feet if dy == 0 else head if dy == 1 else bare(block(bx + dx, by + dy, bz + dz))
                seen[dy] = t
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
                if dy <= 1 and t in CROPS:
                    c["crops"] += 1
                if dy <= 1 and "dandelion" in t:
                    c["dandelions"] += 1
            if standable and feet not in ("water", "flowing_water") and seen[-1] not in OPEN and not any(h in seen[-1] for h in HAZARDS):
                # a dry spot with ground under it: is there a low roof over it (a nook under leaves, hay or dirt) and a wall close by?
                roof = sheltering(block(bx + dx, by + 2, bz + dz)) or sheltering(seen[3])
                if roof and any(sheltering(block(bx + dx + ox, by, bz + dz + oz)) for ox, oz in WALLS):
                    c["cover"] += 1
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
    bonus = hab.get("bonus", {})        # e.g. a dandelion counts double for a bunny's "flowers"
    total = sum(w for w, _ in wants.values())
    got = 0.0
    rows = []
    for key, (weight, need) in wants.items():
        n = have.get(key, 0) + have.get(bonus.get(key), 0)
        got += weight * min(1.0, n / need)
        rows.append((key, LABELS[key], "plenty" if n >= need else "some" if n > 0 else "none", weight))
    comfort = got / total * 100
    comfort -= min(35, 12 * counts.get("hazard", 0))       # lava, fire, cactus...
    if hostile:
        comfort -= 20
    disliked = []
    for key, (most, need) in hab.get("dislikes", {}).items():   # a kind that hates something (lots of water) loses up to `most` points
        off = most * min(1.0, have.get(key, 0) / need)
        comfort -= off
        if off >= most / 3 and key in DISLIKES:
            disliked.append(DISLIKES[key][1])
    comfort = int(max(0, min(100, round(comfort))))
    rows.sort(key=lambda r: -r[3])
    missing = [r for r in rows if r[2] != "plenty"]
    tip = f"Add {ADVICE[missing[0][0]]}" + (f" and {ADVICE[missing[1][0]]}" if len(missing) > 1 and comfort < 55 else "") + "." if missing else ""
    if disliked:
        tip = " ".join(disliked) + " " + tip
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


def noticed(counts, fish=0, friends=0, kind=None):
    """Everything a pet can recognise around it (not only what its own kind wants), as words: ['a pond', 'ice', 'trees', 'room to roam'].
    A veggie patch and a cozy nook are only noticed by a kind that wants them (a bunny)."""
    c = counts or {}
    out = []
    for key, need, word in (("water", 2, "a pond"), ("ice", 1, "ice"), ("snow", 1, "snow"), ("trees", 1, "trees"), ("grass", 2, "grass"),
                            ("flowers", 1, "flowers"), ("moss", 1, "moss")):
        if c.get(key, 0) >= need:
            out.append(word)
    wanted = (HABITATS.get(kind) or {}).get("wants", {})
    for key, word in (("crops", "a veggie patch"), ("cover", "a cozy nook")):
        if key in wanted and c.get(key, 0) >= 1:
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
    BUNNY: "Short grass and clover with dandelions and other flowers, a little veggie patch (carrots, potatoes or wheat, or a hay bale) "
           "and a cozy nook with a roof over it, under leaves or hay. Bunnies are social, need room to hop and don't like lots of "
           "water, lava or fire, or a wolf or a fox close by.",
}


def guide():
    """The habitat guide text: what each pet loves."""
    out = []
    for kind, hab in HABITATS.items():
        likes = [LABELS[k].lower() for k in sorted(hab["wants"], key=lambda k: -hab["wants"][k][0])]
        out.append((kind, hab["name"], likes))
    return out
