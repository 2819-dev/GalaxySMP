"""Blocks and themes.

ALLOWED_BLOCKS is the only list of blocks the map may use. It is deliberately short and only holds blocks that exist
under these exact names in Bedrock 1.21 (validate.py rejects anything else). Block states are kept to a minimum:
slabs, stairs, ladders and iron trapdoors are the only blocks that need them.

Things we avoid on purpose:
  * blocks that fall (sand, gravel, concrete powder) unless a block holds them up (validator checks this)
  * blocks that change how you move: slime, honey, soul sand, cobweb, water, lava
  * blocks that need neighbours (torches, flowers, vines, fences, walls, doors, wooden trapdoors that open when tapped)
"""
from dataclasses import dataclass, field

P = "minecraft:"

# 15 colours (light gray is left out: Bedrock still calls some light gray blocks "silver", so we avoid the question).
COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "cyan", "purple", "blue",
          "brown", "green", "red", "black"]

_PLAIN = """
stone cobblestone mossy_cobblestone stone_bricks mossy_stone_bricks cracked_stone_bricks smooth_stone
andesite polished_andesite diorite polished_diorite granite polished_granite
dirt coarse_dirt grass_block podzol moss_block clay
sandstone smooth_sandstone cut_sandstone chiseled_sandstone red_sandstone smooth_red_sandstone cut_red_sandstone
chiseled_red_sandstone sand red_sand terracotta
snow packed_ice blue_ice ice
quartz_block smooth_quartz quartz_bricks purpur_block end_stone obsidian crying_obsidian amethyst_block calcite
netherrack blackstone polished_blackstone polished_blackstone_bricks gilded_blackstone basalt polished_basalt
smooth_basalt magma glowstone shroomlight sea_lantern crimson_planks warped_planks nether_wart_block warped_wart_block
deepslate polished_deepslate deepslate_bricks deepslate_tiles tuff dripstone_block bone_block coal_block
prismarine prismarine_bricks dark_prismarine
iron_block gold_block emerald_block diamond_block lapis_block redstone_block copper_block cut_copper
glass tinted_glass
oak_planks spruce_planks birch_planks jungle_planks acacia_planks dark_oak_planks
oak_log spruce_log birch_log jungle_log acacia_log dark_oak_log stripped_oak_log stripped_spruce_log
oak_leaves spruce_leaves birch_leaves jungle_leaves acacia_leaves dark_oak_leaves azalea_leaves azalea_leaves_flowered
oak_stairs spruce_stairs birch_stairs jungle_stairs acacia_stairs dark_oak_stairs stone_brick_stairs sandstone_stairs
red_sandstone_stairs quartz_stairs purpur_stairs blackstone_stairs polished_blackstone_stairs
oak_slab spruce_slab birch_slab jungle_slab acacia_slab dark_oak_slab
iron_trapdoor ladder
""".split()

_ALLOWED = {P + n for n in _PLAIN}
for _c in COLORS:
    for _kind in ("concrete", "wool", "terracotta", "glazed_terracotta", "stained_glass", "carpet"):
        _ALLOWED.add("%s%s_%s" % (P, _c, _kind))
_ALLOWED.add(P + "white_stained_glass")
ALLOWED_BLOCKS = frozenset(_ALLOWED)

# ---- block families the validator cares about ----
STAIRS = frozenset(b for b in ALLOWED_BLOCKS if b.endswith("_stairs"))
SLABS = frozenset(b for b in ALLOWED_BLOCKS if b.endswith("_slab"))
CARPETS = frozenset(b for b in ALLOWED_BLOCKS if b.endswith("_carpet"))
TRAPDOORS = frozenset([P + "iron_trapdoor"])
LADDER = P + "ladder"
GRAVITY = frozenset([P + "sand", P + "red_sand"])
SLIPPERY = frozenset([P + "packed_ice", P + "blue_ice", P + "ice"])
# Blocks nobody may stand on or land on because they hurt or fall away.
NOT_STANDABLE = frozenset([P + "magma", P + "ladder"]) | CARPETS
# Never allowed anywhere (documented so a typo in a theme cannot sneak one in).
FORBIDDEN = frozenset(P + n for n in ("slime", "slime_block", "honey_block", "soul_sand", "web", "cobweb", "water",
                                      "lava", "flowing_water", "flowing_lava", "fire", "gravel", "cactus", "tnt",
                                      "powder_snow", "bamboo", "scaffolding", "vine", "barrier"))
# Non-solid blocks that may sit in the air above a platform (the ladder column, carpet laid on the floor).
PASSABLE = frozenset([P + "ladder"]) | CARPETS

# ---- block states ----
# name -> the state keys it may carry. Everything else must have none.
def allowed_state_keys(block):
    if block in SLABS:
        return {"minecraft:vertical_half"}
    if block in STAIRS:
        return {"weirdo_direction", "upside_down_bit"}
    if block == LADDER:
        return {"facing_direction"}
    if block in TRAPDOORS:
        return {"direction", "open_bit", "upside_down_bit"}
    return set()


def stair_state(ascend_toward, upside_down=False):
    """Bedrock stairs: weirdo_direction 0 = east, 1 = west, 2 = south, 3 = north (the way they climb)."""
    d = {(1, 0): 0, (-1, 0): 1, (0, 1): 2, (0, -1): 3}[ascend_toward]
    return {"weirdo_direction": d, "upside_down_bit": bool(upside_down)}


def ladder_state(face):
    """Bedrock ladder: facing_direction 2 = north, 3 = south, 4 = west, 5 = east (away from the wall it is on)."""
    return {"facing_direction": {(0, -1): 2, (0, 1): 3, (-1, 0): 4, (1, 0): 5}[face]}


SLAB_BOTTOM = {"minecraft:vertical_half": "bottom"}
# Closed iron trapdoor in the TOP half of its block: a thin plate whose top face is level with the block top.
TRAPDOOR_TOP = {"direction": 0, "open_bit": False, "upside_down_bit": True}


def block_top(block, state):
    """How high (0..1) the standing surface of this block is inside its own cell. None = cannot stand on it."""
    if block in NOT_STANDABLE:
        return None
    if block in SLABS:
        return 0.5 if (state or {}).get("minecraft:vertical_half", "bottom") == "bottom" else 1.0
    if block in TRAPDOORS:
        return 1.0 if (state or {}).get("upside_down_bit") else None   # a bottom-half plate is too thin to be fair
    return 1.0


# ----------------------------------------------------------------------------------------------
# Themes: one per world. A theme only names blocks; the shapes come from pieces.py and scenery.py.
# ----------------------------------------------------------------------------------------------
def _b(*names):
    return tuple(P + n for n in names)


@dataclass
class Theme:
    world: int
    name: str
    category: str
    color: str                 # chat colour code of the world
    floor: tuple               # standing blocks, cycled platform by platform
    edge: tuple                # ring around platforms of 3x3 or more
    accent: str                # ring around start / checkpoint / finish pads
    bridge: str                # 1-wide beams
    stair: str
    slab: str
    pillar: str                # support under platforms (decoration)
    fade: str                  # the lower part of a pillar
    glow: str                  # lamp blocks
    wall: str                  # the solid column a ladder is attached to
    ice: str = P + "packed_ice"
    deco: dict = field(default_factory=dict)      # scenery blocks, see scenery.py
    motifs: tuple = ()                            # (scenery motif, weight)
    floor_layer: tuple = None                     # optional (block, depth below lowest surface, hazard?) plane under the level
    hazards: tuple = ()
    sky: str = "day"


THEMES = {
    1: Theme(1, "Sunny Meadow", "nature", "§a",
             floor=_b("grass_block"), edge=_b("stone_bricks", "mossy_stone_bricks"), accent=P + "stone_bricks",
             bridge=P + "oak_planks", stair=P + "oak_stairs", slab=P + "oak_slab",
             pillar=P + "stone_bricks", fade=P + "mossy_stone_bricks", glow=P + "glowstone", wall=P + "stone_bricks",
             deco=dict(top=P + "grass_block", under=P + "dirt", rock=P + "stone", trunk=P + "oak_log", leaf=P + "oak_leaves",
                       bloom=P + "azalea_leaves_flowered", cloud=P + "white_wool", cloud2=P + "white_concrete",
                       tint=(P + "red_wool", P + "yellow_wool", P + "pink_wool")),
             motifs=(("island", 5), ("tree_island", 4), ("cloud", 4), ("hill", 3))),
    2: Theme(2, "Whispering Forest", "nature", "§2",
             floor=_b("moss_block"), edge=_b("jungle_planks", "oak_planks"), accent=P + "oak_planks",
             bridge=P + "jungle_planks", stair=P + "jungle_stairs", slab=P + "jungle_slab",
             pillar=P + "jungle_log", fade=P + "moss_block", glow=P + "shroomlight", wall=P + "jungle_planks",
             deco=dict(top=P + "moss_block", under=P + "dirt", rock=P + "mossy_cobblestone", trunk=P + "jungle_log",
                       leaf=P + "jungle_leaves", leaf2=P + "azalea_leaves", bloom=P + "azalea_leaves_flowered",
                       cloud=P + "white_wool", cloud2=P + "white_concrete"),
             motifs=(("tree_island", 5), ("giant_tree", 5), ("island", 3), ("hill", 3))),
    3: Theme(3, "Sandstone Canyon", "desert", "§6",
             floor=_b("cut_sandstone", "smooth_sandstone"), edge=_b("orange_terracotta", "terracotta"),
             accent=P + "red_sandstone",
             bridge=P + "acacia_planks", stair=P + "sandstone_stairs", slab=P + "acacia_slab",
             pillar=P + "terracotta", fade=P + "orange_terracotta", glow=P + "glowstone", wall=P + "cut_sandstone",
             deco=dict(top=P + "sand", under=P + "sandstone", rock=P + "red_sandstone",
                       bands=_b("orange_terracotta", "terracotta", "red_terracotta", "yellow_terracotta",
                                "brown_terracotta", "white_terracotta"),
                       cloud=P + "white_wool", cloud2=P + "white_concrete"),
             motifs=(("mesa", 6), ("dune", 4), ("rock", 3), ("cloud", 2))),
    4: Theme(4, "Frost Peaks", "frost", "§b",
             floor=_b("snow", "white_concrete"), edge=_b("light_blue_concrete", "cyan_concrete"),
             accent=P + "light_blue_concrete",
             bridge=P + "spruce_planks", stair=P + "spruce_stairs", slab=P + "spruce_slab",
             pillar=P + "packed_ice", fade=P + "blue_ice", glow=P + "sea_lantern", wall=P + "spruce_planks",
             deco=dict(top=P + "snow", under=P + "stone", rock=P + "calcite", trunk=P + "spruce_log",
                       leaf=P + "spruce_leaves", spire=_b("packed_ice", "blue_ice"), cloud=P + "white_wool",
                       cloud2=P + "white_concrete"),
             motifs=(("ice_spire", 6), ("tree_island", 4), ("island", 4), ("cloud", 3))),
    5: Theme(5, "Candy Kingdom", "candy", "§d",
             floor=_b("pink_concrete", "yellow_concrete", "light_blue_concrete", "lime_concrete", "magenta_concrete",
                      "orange_concrete"),
             edge=_b("white_concrete"), accent=P + "white_concrete",
             bridge=P + "pink_wool", stair=P + "quartz_stairs", slab=P + "birch_slab",
             pillar=P + "pink_concrete", fade=P + "white_concrete", glow=P + "sea_lantern", wall=P + "white_concrete",
             deco=dict(stripe=_b("red_concrete", "white_concrete"), tint=_b("pink_concrete", "yellow_concrete",
                                                                           "light_blue_concrete", "lime_concrete",
                                                                           "magenta_concrete", "orange_concrete",
                                                                           "purple_concrete"),
                       cream=P + "white_concrete", cake=_b("pink_concrete", "white_concrete", "brown_concrete"),
                       cloud=P + "white_wool", cloud2=P + "pink_wool"),
             motifs=(("lolli", 6), ("cake", 5), ("gumdrop", 5), ("cloud", 3))),
    6: Theme(6, "Cloud Islands", "sky", "§f",
             floor=_b("white_concrete"), edge=_b("light_blue_concrete", "cyan_concrete"), accent=P + "quartz_block",
             bridge=P + "quartz_block", stair=P + "quartz_stairs", slab=P + "birch_slab",
             pillar=P + "white_stained_glass", fade=P + "glass", glow=P + "sea_lantern", wall=P + "quartz_block",
             deco=dict(top=P + "grass_block", under=P + "quartz_block", rock=P + "quartz_block", trunk=P + "birch_log",
                       leaf=P + "birch_leaves", cloud=P + "white_wool", cloud2=P + "white_concrete",
                       spire=_b("quartz_block", "smooth_quartz")),
             motifs=(("cloud", 8), ("island", 4), ("tower_quartz", 3))),
    7: Theme(7, "Ember Depths", "nether", "§c",
             floor=_b("polished_blackstone_bricks", "blackstone"), edge=_b("smooth_basalt"), accent=P + "gilded_blackstone",
             bridge=P + "crimson_planks", stair=P + "blackstone_stairs", slab=P + "dark_oak_slab",
             pillar=P + "blackstone", fade=P + "crying_obsidian", glow=P + "shroomlight", wall=P + "blackstone",
             deco=dict(top=P + "netherrack", under=P + "blackstone", rock=P + "basalt", spire=_b("basalt", "blackstone"),
                       glow2=P + "glowstone", cloud=P + "gray_concrete", cloud2=P + "black_concrete",
                       wart=P + "nether_wart_block"),
             motifs=(("basalt_spire", 6), ("ember_island", 5), ("rock", 3)),
             floor_layer=(P + "magma", 14), hazards=(P + "magma",), sky="ember"),
    8: Theme(8, "Neon Arcade", "neon", "§e",
             floor=_b("black_concrete"), edge=_b("cyan_concrete", "magenta_concrete", "lime_concrete", "yellow_concrete"),
             accent=P + "white_concrete",
             bridge=P + "gray_concrete", stair=P + "polished_blackstone_stairs", slab=P + "dark_oak_slab",
             pillar=P + "black_concrete", fade=P + "blue_stained_glass", glow=P + "sea_lantern", wall=P + "gray_concrete",
             deco=dict(neon=_b("cyan_concrete", "magenta_concrete", "lime_concrete", "yellow_concrete",
                               "orange_concrete", "pink_concrete"),
                       dark=P + "black_concrete", dark2=P + "gray_concrete", window=P + "yellow_concrete",
                       cloud=P + "gray_concrete", cloud2=P + "black_concrete"),
             motifs=(("tower_neon", 6), ("neon_ring", 5), ("cube", 4)),
             floor_layer=(P + "black_concrete", 15), sky="night"),
    9: Theme(9, "Stardust Void", "space", "§5",
             floor=_b("end_stone"), edge=_b("purpur_block"), accent=P + "obsidian",
             bridge=P + "purpur_block", stair=P + "purpur_stairs", slab=P + "dark_oak_slab",
             pillar=P + "obsidian", fade=P + "amethyst_block", glow=P + "sea_lantern", wall=P + "purpur_block",
             deco=dict(top=P + "end_stone", under=P + "end_stone", rock=P + "obsidian", crystal=P + "amethyst_block",
                       star=_b("sea_lantern", "white_concrete", "glowstone"), cloud=P + "purple_concrete",
                       cloud2=P + "black_concrete", spire=_b("obsidian", "crying_obsidian")),
             motifs=(("void_rock", 6), ("crystal", 5), ("stars", 5), ("obsidian_spire", 3)), sky="void"),
    10: Theme(10, "The Gauntlet", "mix", "§4",
              floor=_b("polished_blackstone_bricks"), edge=_b("gold_block"), accent=P + "gold_block",
              bridge=P + "dark_oak_planks", stair=P + "dark_oak_stairs", slab=P + "dark_oak_slab",
              pillar=P + "deepslate_bricks", fade=P + "obsidian", glow=P + "sea_lantern", wall=P + "deepslate_bricks",
              deco=dict(top=P + "deepslate", under=P + "deepslate", rock=P + "deepslate_tiles"),
              motifs=()),
}


def theme_for_surface(world, seg):
    """World 10 is a remix: every stretch between checkpoints borrows the look of another world."""
    if world != 10:
        return THEMES[world]
    return THEMES[(seg % 9) + 1]
