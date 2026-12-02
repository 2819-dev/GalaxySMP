"""The website map: every block has its own true colour, and air is drawn as air. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_truecolors.py"""
import json
import types
from importlib import resources

from endstone_galaxylink import livemap as LM

NS = types.SimpleNamespace
fails = 0


def ok(cond, label):
    global fails
    fails += 0 if cond else 1
    print(("PASS " if cond else "FAIL ") + label)


pal = json.loads(resources.files("endstone_galaxylink").joinpath("mapcolors.json").read_text("utf-8"))
rgb = json.loads(resources.files("endstone_galaxylink").joinpath("blockrgb.json").read_text("utf-8"))

# ---------- the table ----------
ok(set(rgb) == set(pal), f"every one of the {len(pal)} blocks is in the true colour table")
ok(all((rgb[k] is None) == (pal[k] is None) and (rgb[k] == "below") == (pal[k] == "below") for k in pal), "invisible and see-through blocks are the same as before (air, barriers, glass, rails)")
solid = {k: tuple(v) for k, v in rgb.items() if isinstance(v, list)}
ok(len(set(solid.values())) > 500, f"{len(set(solid.values()))} different colours (the paper map only has 59)")
ok(all(len(v) == 3 and all(0 <= x <= 255 for x in v) for v in solid.values()), "every colour is a valid red, green, blue")
tc = LM.true_color_of
ok(tc("minecraft:oak_planks") != tc("minecraft:birch_planks") != tc("minecraft:spruce_planks") and tc("minecraft:oak_planks") != tc("minecraft:spruce_planks"), "oak, birch and spruce planks each look like themselves")
ok(tc("minecraft:stone") != tc("minecraft:deepslate") and tc("minecraft:granite") != tc("minecraft:diorite"), "stone, deepslate, granite and diorite are different")
ok(tc("minecraft:red_concrete") != tc("minecraft:red_wool") and tc("minecraft:lime_concrete")[1] > tc("minecraft:lime_concrete")[0], "concrete and wool aren't the same, and lime is green")
g = tc("minecraft:grass_block")
ok(g[1] > g[0] and g[1] > g[2], f"grass is green ({g})")
ok(tc("minecraft:air") is None and tc("minecraft:barrier") is None and tc("minecraft:glass") == "below" and tc("minecraft:rail") == "below", "air and barriers are invisible; glass and rails show the block under them")
ok(tc("minecraft:some_block_from_the_future") == LM.color_of("minecraft:some_block_from_the_future"), "a vanilla block newer than the table still gets a colour (the nearest map colour)")
ok(tc("minecraft:oak_stairs") == tc("minecraft:oak_planks") or tc("minecraft:oak_stairs") is not None, "stairs and slabs get a colour too")

# ---------- drawing a chunk ----------
class Block:
    def __init__(self, y, kind):
        self.y, self.type = y, kind


class Dim:
    """A pretend world: columns[(x, z)] = (top y, top block); blocks[(x, y, z)] = block under it."""
    def __init__(self, columns, blocks=None, broken=()):
        self.columns, self.blocks, self.broken = columns, blocks or {}, set(broken)

    def get_highest_block_at(self, x, z):
        if (x, z) in self.broken:
            raise RuntimeError("chunk not ready")
        y, kind = self.columns.get((x, z), (64, "minecraft:grass_block"))
        return Block(y, kind)

    def get_highest_block_y_at(self, x, z):
        return self.columns.get((x, z), (64, ""))[0]

    def get_block_at(self, x, y, z):
        return Block(y, self.blocks.get((x, y, z), "minecraft:stone"))


cfg = {}
plugin = NS(economy=NS(get_config=lambda k: cfg.get(k), set_config=lambda k, v: cfg.__setitem__(k, v)),
            logger=NS(info=lambda m: None, warning=lambda m: None), server=NS(scheduler=NS(run_task=lambda p, fn, delay=0: None)))
lm = LM.LiveMap(plugin)
LM.ADDONS = None
lm.loaded_now = set()
px = lambda out, i, j: tuple(out[(j * 16 + i) * 3:(j * 16 + i) * 3 + 3])

cols = {(0, 0): (64, "minecraft:oak_planks"), (1, 0): (64, "minecraft:birch_planks"), (2, 0): (70, "minecraft:air"),
        (3, 0): (64, "minecraft:glass"), (4, 0): (62, "minecraft:water"), (5, 0): (64, "minecraft:red_concrete")}
blocks = {(3, 63, 0): "minecraft:deepslate", (4, 61, 0): "minecraft:sand"}
dim = Dim(cols, blocks, broken=[(6, 0)])
out, heights = lm.draw_chunk(dim, 0, 0)
oak, birch = px(out, 0, 0), px(out, 1, 0)
ok(oak != birch and oak != LM.shade(LM.MC["wood"], LM.NORMAL), f"oak and birch planks are drawn in their own colours ({oak} vs {birch})")
ok(px(out, 2, 0) == LM.VOID, f"air is drawn as air, a dark colour that isn't 'not drawn yet' ({px(out, 2, 0)})")
ok(LM.VOID != (0, 0, 0), "...and air is not pure black (that means 'not drawn')")
ds = px(out, 3, 0)
ok(ds != LM.VOID and max(ds) > 30, f"glass shows the deepslate under it ({ds})")
w = px(out, 4, 0)
ok(w[2] > w[0] and w[2] > w[1], f"water is blue ({w})")
ok(px(out, 5, 0)[0] > px(out, 5, 0)[2], "red concrete is red")
ok(px(out, 6, 0) == (0, 0, 0), "a column that couldn't be read is left blank (not drawn)")
h = lambda i, j: heights[(j * 16 + i) * 2] | (heights[(j * 16 + i) * 2 + 1] << 8)
ok(h(2, 0) == 0 and h(0, 0) == 64 + 65, "the 3D view gets no height for air, and the real height for land")

# a chunk that is all air is real information too: drawn as air
void_dim = Dim({(x, z): (-64, "minecraft:air") for x in range(16) for z in range(16)})
res = lm.draw_chunk(void_dim, 0, 0)
ok(res is not None and set(tuple(res[0][k:k + 3]) for k in range(0, 768, 3)) == {LM.VOID}, "a chunk that is all air is drawn as air")
# a chunk that can't be read at all is skipped, as before
try:
    lm.draw_chunk(Dim({}, broken=[(x, z) for x in range(16) for z in range(16)]), 0, 0)
    ok(False, "a chunk that can't be read raises")
except RuntimeError:
    ok(True, "a chunk that can't be read still raises (and is logged)")

print(f"FAILS: {fails}")
raise SystemExit(1 if fails else 0)
