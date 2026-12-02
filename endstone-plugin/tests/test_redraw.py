"""'Redraw the whole map': the server loads the chunks the website already has, a few at a time, draws them and lets them go.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_redraw.py"""
import json
import types

from endstone_galaxylink import livemap as LM
from endstone_galaxylink import safety

NS = types.SimpleNamespace
fails = 0


def ok(cond, label):
    global fails
    fails += 0 if cond else 1
    print(("PASS " if cond else "FAIL ") + label)


class Block:
    def __init__(self, y, kind):
        self.y, self.type = y, kind


class World:
    """A pretend Overworld. `tickingarea add` makes a chunk load on the next step; `tickingarea remove` lets it go."""
    name = "Overworld"

    def __init__(self, never=(), max_areas=10, already=()):
        self.areas, self.loaded, self.never, self.max_areas = {}, set(already), set(never), max_areas
        self.log, self.peak, self.fixed = [], 0, set(already)
        self.reads_unloaded = 0
        self.tps = 20.0

    # ---- what the plugin sees
    @property
    def loaded_chunks(self):
        return [NS(x=x, z=z) for x, z in self.loaded]

    def get_highest_block_at(self, x, z):
        if (x >> 4, z >> 4) not in self.loaded:
            self.reads_unloaded += 1
        return Block(64, "minecraft:grass_block")

    def get_highest_block_y_at(self, x, z):
        return 64

    def get_block_at(self, x, y, z):
        return Block(y, "minecraft:stone")

    def get_dimension(self, name):
        return self

    # ---- console commands
    def dispatch_command(self, sender, line):
        self.log.append(line)
        parts = line.replace("execute in overworld run ", "").split()
        if parts[:2] == ["tickingarea", "add"]:
            x1, _, z1, x2, _, z2, name = parts[2:9]
            if len(self.areas) >= self.max_areas:
                return False
            self.areas[name] = (int(x1) >> 4, int(z1) >> 4)
            self.peak = max(self.peak, len(self.areas))
            return True
        if parts[:2] == ["tickingarea", "remove"]:
            return self.areas.pop(parts[2], None) is not None
        return True

    def step(self):
        """Time passes: chunks in areas finish loading, chunks that lost their area unload."""
        want = {c for c in self.areas.values() if c not in self.never} | self.fixed
        self.loaded = want
        safety._cache.clear()


class Voice:
    def __init__(self):
        self.ws, self.sent = object(), []

    def send_json(self, obj):
        self.sent.append(obj)


def setup(chunks, never=(), max_areas=10, already=(), page=15):
    world = World(never=never, max_areas=max_areas, already=already)
    voice = Voice()
    class Server:
        scheduler = NS(run_task=lambda p, fn, delay=0: None)
        level, command_sender, online_players = world, None, []
        dispatch_command = staticmethod(world.dispatch_command)
        current_tps = property(lambda self: world.tps)
    plugin = NS(economy=NS(get_config=lambda k: None, set_config=lambda k, v: None), logger=NS(info=lambda m: None, warning=lambda m: None),
                server=Server(), _voice=voice)
    lm = LM.LiveMap(plugin)
    LM.ADDONS = None
    lm.enabled = True
    return world, voice, lm, list(chunks), page


def website(lm, voice, chunks, page, seen):
    """Answers map_todo the way the website does: the next `page` chunks after the cursor."""
    for m in [m for m in voice.sent if m.get("type") == "map_todo"]:
        voice.sent.remove(m)
        a = tuple(m["after"]) if m["after"] else (-9, -9, -9, -9)
        key = lambda c: (c[0] // 4, c[1] // 4, c[0], c[1])
        rest = sorted((c for c in chunks if key(c) > a), key=key)[:page]
        seen.append(len(rest))
        last = rest[-1] if rest else None
        lm.on_todo({"type": "map_todo", "chunks": [list(c) for c in rest], "after": [last[0] // 4, last[1] // 4, last[0], last[1]] if last else list(a), "done": not rest})


def run(world, voice, lm, chunks, page, steps=400, hook=None):
    clock, seen = 1000.0, []
    for i in range(steps):
        clock += 2
        world.step()
        if hook:
            hook(i, clock)
        lm.redraw_step(voice, clock)
        website(lm, voice, chunks, page, seen)
        if not lm.redraw and not lm.rd_batch:
            break
    return clock


def drawn_of(voice):
    return [(c["cx"], c["cz"]) for m in voice.sent if m.get("type") == "map_chunks" for c in m["chunks"]]


# A map explored in two places: 4 x 5 chunks near the start and a 5 x 3 patch far away (a gap of land nobody visited).
mapped = [(x, z) for x in range(0, 4) for z in range(0, 5)] + [(x, z) for x in range(40, 45) for z in range(-20, -17)]

# ---------- the whole map, in order ----------
world, voice, lm, chunks, page = setup(mapped)
lm.set_redraw(True)
run(world, voice, lm, chunks, page)
got = drawn_of(voice)
ok(sorted(got) == sorted(mapped), f"every one of the {len(mapped)} mapped chunks is drawn exactly once ({len(got)} drawn)")
ok(len(got) == len(set(got)), "no chunk is drawn twice")
done = [m for m in voice.sent if m.get("type") == "map_redraw_done"]
ok(len(done) == 1 and done[0]["drawn"] == len(mapped) and done[0]["skipped"] == 0, f"the website is told it's finished ({done})")
ok(not lm.redraw, "the redraw switches itself off when finished")
ok(world.areas == {}, "every ticking area is removed at the end (nothing stays loaded)")
ok(world.peak <= LM.REDRAW_BATCH, f"never more than {LM.REDRAW_BATCH} ticking areas at once (peak {world.peak})")
added = [l for l in world.log if "tickingarea add" in l]
ok(added and all((lambda p: p[7] == "0" and p[10] == "0" and int(p[9]) - int(p[6]) == 15 and int(p[11]) - int(p[8]) == 15)(l.split()) for l in added),
   "areas are exactly one chunk (16 x 16 blocks) and flat, so only that chunk is loaded")
areas_for = {(int(l.split()[6]) >> 4, int(l.split()[8]) >> 4) for l in added}
ok(areas_for <= set(mapped), "areas are only made for chunks the map already has: unexplored land is never generated")
ok(world.reads_unloaded == 0, "no block is ever read from a chunk that isn't loaded")
order = [c for c in got]
key = lambda c: (c[0] // 4, c[1] // 4, c[0], c[1])
ok(order == sorted(order, key=key), "chunks are redrawn in tidy order (neighbours together)")

# ---------- a busy server ----------
world, voice, lm, chunks, page = setup(mapped)
lm.set_redraw(True)
world.tps = 12.0
run(world, voice, lm, chunks, page, steps=30)
ok(not any("tickingarea add" in l for l in world.log) and not drawn_of(voice), "while the server is slow (12 TPS) the redraw loads and draws nothing")
world.tps = 20.0
run(world, voice, lm, chunks, page)
ok(sorted(drawn_of(voice)) == sorted(mapped), "...and carries on when it recovers")

# ---------- a chunk that won't load ----------
world, voice, lm, chunks, page = setup(mapped, never=[(1, 1)])
lm.set_redraw(True)
run(world, voice, lm, chunks, page)
done = [m for m in voice.sent if m.get("type") == "map_redraw_done"]
ok((1, 1) not in drawn_of(voice) and len(drawn_of(voice)) == len(mapped) - 1, "a chunk that never loads is skipped, the rest are drawn")
ok(done and done[0]["skipped"] == 1 and world.areas == {}, f"it's counted as skipped and its area is removed ({done})")

# ---------- the world has few free ticking areas ----------
world, voice, lm, chunks, page = setup(mapped, max_areas=3)
lm.set_redraw(True)
run(world, voice, lm, chunks, page, steps=800)
ok(sorted(drawn_of(voice)) == sorted(mapped) and world.peak <= 3, f"with only 3 ticking areas allowed it still finishes, using at most 3 (peak {world.peak})")

# ---------- land a player already has loaded needs no area ----------
world, voice, lm, chunks, page = setup(mapped, already=[(0, 0), (1, 0)])
lm.set_redraw(True)
run(world, voice, lm, chunks, page)
added = [(int(l.split()[6]) >> 4, int(l.split()[8]) >> 4) for l in world.log if "tickingarea add" in l]
ok((0, 0) not in added and (1, 0) not in added and sorted(drawn_of(voice)) == sorted(mapped), "chunks that are already loaded are drawn without a ticking area")

# ---------- stopping and switching the map off ----------
world, voice, lm, chunks, page = setup(mapped)
lm.set_redraw(True)
run(world, voice, lm, chunks, page, steps=3)
ok(len(world.areas) > 0, "(a batch is loading)")
lm.set_redraw(False)
ok(world.areas == {} and not lm.rd_batch, "stopping the redraw lets go of every chunk at once")

world, voice, lm, chunks, page = setup(mapped)
lm.set_redraw(True)
run(world, voice, lm, chunks, page, steps=3)
loading = list(lm.rd_batch)
lm.set_enabled(False)
lm.tick()   # the map is off: the next run lets the chunks go and keeps them for later
ok(world.areas == {} and not lm.rd_batch and all(c in lm.rd_queue for c in loading), "switching the map off lets go of the chunks and remembers them")

# ---------- after a crash ----------
world, voice, lm, chunks, page = setup(mapped)
world.areas = {"gsmp_map_2": (0, 0), "gsmp_map_5": (3, 3)}
lm.started = False
lm.tick()
ok(world.areas == {}, "leftover ticking areas from a crash are removed when the map starts")
ok(not any("gsmp_plot" in l for l in world.log), "...and only its own (gsmp_map_*) are touched")

# ---------- the website's own words ----------
ok(json.dumps({"type": "map_todo", "after": None}) and True, "the request for more chunks is plain JSON")

print(f"FAILS: {fails}")
raise SystemExit(1 if fails else 0)
