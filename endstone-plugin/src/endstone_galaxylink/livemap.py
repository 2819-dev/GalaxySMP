"""Live server map for galaxymc.us/map.

Little by little, the land around online players is drawn from above exactly like a Minecraft paper map:
Minecraft's own map colour for the top block of every column, shaded by height the way a map item does,
and water darker where it's deep (16 x 16 colours per chunk), plus the height of every column for the
website's 3D view. Chunks are sent to
the website, which keeps them, so the map fills in as people explore. Only the Overworld is mapped.

Every few seconds the website also gets who is online and where (the map shows their heads), and once
a minute the markers: spawn, plots and shops.

To keep the server smooth, only a few chunks are drawn each time, nearest first, and a chunk is
redrawn at most every 10 minutes. Only chunks the server already has loaded are read: reading blocks in
a chunk that isn't loaded can crash the server.

What it does to the world (for the people who worry about restarts):
- The live drawer (every 2 seconds, only while a player is in the Overworld) only READS chunks that are already loaded
  around players (at most 2 per run, and it stops early when a run has used its time budget or the server is slow or short
  of memory). It never loads a chunk, never adds a ticking area and so can't make the world folder grow.
- "Redraw the whole map" (Control Panel) is the only part that loads chunks: a few chunks at a time, each in its own
  one-chunk ticking area that is removed again (also on errors, a stop of the map, and when the plugin starts after a crash).
  It only asks for chunks the website already has, which exist on disk, so nothing new is generated. If the website's list
  ever holds land that is no longer in the world (e.g. the world was replaced), loading it WOULD generate it, so the redraw
  watches the size of the world folder and the free disk space and stops by itself (see REDRAW_MAX_GROWTH_MB).
"""

import base64
import json
import os
import shutil
import time
from importlib import resources
from pathlib import Path

RADIUS = 5              # chunks around each player
PER_RUN = 2             # chunks drawn per run (every 2 seconds)
REDRAW_SECONDS = 600
REDRAW_BATCH = 4        # "Redraw the whole map": chunks loaded at a time (each gets its own tiny ticking area: unexplored land is never generated).
                        # (The world only has about 10 ticking areas in all, shared with plots, dungeons, raids and pets, so this stays small.)
REDRAW_PER_TICK = 3     # ... and drawn per run (every 2 seconds)
REDRAW_WAIT = 30        # seconds a batch may take to load before the chunks that didn't load are skipped
REDRAW_MIN_TPS = 17.5   # the redraw pauses while the server runs slower than this
REDRAW_MAX_MSPT = 40    # ... or when a tick takes longer than this many milliseconds on average
REDRAW_REST = 3         # seconds of rest between two batches: the map runs every 2 s, so 3 skips a whole run and the chunks let go of are unloaded and saved before the next ones load
LIVE_MIN_TPS = 15       # the live drawer skips its run while the server runs slower than this
MEM_PAUSE = 0.75        # the redraw pauses above this share of the memory limit (the live drawer at crashwatch.MEM_WARN)
DRAW_BUDGET = 0.03      # seconds: after this much drawing in one run the remaining chunks wait for the next run (one chunk is always drawn)
DISK_MIN_FREE_MB = 1024  # the redraw doesn't load new chunks while the disk has less than this free
REDRAW_MAX_GROWTH_MB = 300   # the redraw stops itself if the world's db folder grows by more than this since it started (= it is generating land)
GROWTH_CHECK_EVERY = 60  # seconds between two measurements of the world folder
STRIKES = 2             # a chunk that was being loaded when the server stopped this many times is skipped from then on (a crash loop breaker)
AFTER_CRASH_WAIT = 600  # seconds a redraw that was interrupted by a stop waits after the start before it loads chunks again
STATE_FILE = "livemap_redraw.json"
MIN_Y = -64             # lowest block of the Overworld: never look further down than this
AREA = "gsmp_map_"      # ticking areas gsmp_map_0 ... gsmp_map_9
STYLE = 5               # map look version (3 = with heights for the 3D view, 4 = every block has its own map colour, 5 = true colours + air)
LIVE_EVERY = 5          # seconds between live player updates
MARKERS_EVERY = 60

# Minecraft's map colours (the ones a paper map item uses), and which block gets which.
MC = {
    "grass": (127, 178, 56), "sand": (247, 233, 163), "wool": (199, 199, 199), "fire": (255, 0, 0), "ice": (160, 160, 255),
    "metal": (167, 167, 167), "plant": (0, 124, 0), "snow": (255, 255, 255), "clay": (164, 168, 184), "dirt": (151, 109, 77),
    "stone": (112, 112, 112), "water": (64, 64, 255), "wood": (143, 119, 72), "quartz": (255, 252, 245),
    "orange": (216, 127, 51), "magenta": (178, 76, 216), "light_blue": (102, 153, 216), "yellow": (229, 229, 51),
    "lime": (127, 204, 25), "pink": (242, 127, 165), "gray": (76, 76, 76), "light_gray": (153, 153, 153), "cyan": (76, 127, 153),
    "purple": (127, 63, 178), "blue": (51, 76, 178), "brown": (102, 76, 51), "green": (102, 127, 51), "red": (153, 51, 51),
    "black": (25, 25, 25), "gold": (250, 238, 77), "diamond": (92, 219, 213), "lapis": (74, 128, 255), "emerald": (0, 217, 58),
    "podzol": (129, 86, 49), "nether": (112, 2, 0), "deepslate": (100, 100, 100), "raw_iron": (216, 175, 147),
    "t_white": (209, 177, 161), "t_orange": (159, 82, 36), "t_magenta": (149, 87, 108), "t_light_blue": (112, 108, 138),
    "t_yellow": (186, 133, 36), "t_lime": (103, 117, 53), "t_pink": (160, 77, 78), "t_gray": (57, 41, 35),
    "t_light_gray": (135, 107, 98), "t_cyan": (87, 92, 92), "t_purple": (122, 73, 88), "t_blue": (76, 62, 92),
    "t_brown": (76, 50, 35), "t_green": (76, 82, 42), "t_red": (142, 60, 46), "t_black": (37, 22, 16),
    "crimson": (189, 48, 49), "warped": (22, 126, 134), "warped_wart": (20, 180, 133),
}
BLOCKS = {
    "grass_block": "grass", "dirt": "dirt", "coarse_dirt": "dirt", "rooted_dirt": "dirt", "farmland": "dirt", "dirt_path": "dirt",
    "podzol": "podzol", "mycelium": "purple", "mud": "t_cyan", "clay": "clay", "gravel": "stone", "sand": "sand",
    "red_sand": "orange", "sandstone": "sand", "red_sandstone": "orange", "stone": "stone", "cobblestone": "stone",
    "mossy_cobblestone": "stone", "andesite": "stone", "diorite": "quartz", "granite": "dirt", "tuff": "t_gray",
    "calcite": "t_white", "deepslate": "deepslate", "bedrock": "stone", "obsidian": "black", "crying_obsidian": "black",
    "water": "water", "flowing_water": "water", "ice": "ice", "packed_ice": "ice", "blue_ice": "ice", "frosted_ice": "ice",
    "snow": "snow", "snow_layer": "snow", "powder_snow": "snow", "lava": "fire", "flowing_lava": "fire", "magma": "nether",
    "cherry_leaves": "pink", "pumpkin": "orange", "carved_pumpkin": "orange", "melon_block": "lime", "hay_block": "yellow",
    "netherrack": "nether", "bricks": "red", "brick_block": "red", "quartz_block": "quartz", "glowstone": "sand",
    "sea_lantern": "quartz", "gold_block": "gold", "diamond_block": "diamond", "emerald_block": "emerald",
    "lapis_block": "lapis", "iron_block": "metal", "raw_iron_block": "raw_iron", "white_wool": "snow", "terracotta": "orange",
    "hardened_clay": "orange", "end_stone": "sand", "slime": "grass", "honey_block": "orange", "bookshelf": "wood",
    "crafting_table": "wood", "chest": "wood", "barrel": "wood", "tnt": "fire", "moss_block": "green", "moss_carpet": "green",
    "amethyst_block": "purple", "copper_block": "orange", "prismarine": "cyan", "dark_prismarine": "diamond",
    "basalt": "black", "blackstone": "black", "soul_sand": "brown", "soul_soil": "brown", "crimson_nylium": "crimson",
    "warped_nylium": "warped", "nether_wart_block": "red", "warped_wart_block": "warped_wart",
}
# Wood colours by type (logs from above, planks, slabs, stairs, fences...)
WOODS = {"oak": "wood", "spruce": "podzol", "birch": "sand", "jungle": "dirt", "acacia": "orange", "dark_oak": "brown",
         "mangrove": "red", "cherry": "t_white", "bamboo": "yellow", "crimson": "crimson", "warped": "warped", "pale_oak": "quartz"}
DYES = ["light_blue", "light_gray", "white", "orange", "magenta", "yellow", "lime", "pink", "gray", "cyan", "purple",
        "blue", "brown", "green", "red", "black", "silver"]
# Keywords for everything else (first match wins).
KEYWORDS = [
    ("leaves", "plant"), ("grass", "plant"), ("fern", "plant"), ("flower", "plant"), ("tulip", "plant"), ("rose", "plant"),
    ("dandelion", "plant"), ("poppy", "plant"), ("orchid", "plant"), ("allium", "plant"), ("daisy", "plant"), ("bluet", "plant"),
    ("sapling", "plant"), ("vine", "plant"), ("lily", "plant"), ("cactus", "plant"), ("bush", "plant"), ("crop", "plant"),
    ("wheat", "plant"), ("carrots", "plant"), ("potatoes", "plant"), ("beetroot", "plant"), ("bamboo", "plant"),
    ("kelp", "water"), ("seagrass", "water"), ("coral", "pink"), ("mushroom", "brown"),
    ("water", "water"), ("ice", "ice"), ("snow", "snow"), ("sand", "sand"), ("glass", "quartz"), ("quartz", "quartz"),
    ("brick", "red"), ("deepslate", "deepslate"), ("cobble", "stone"), ("stone", "stone"), ("andesite", "stone"),
    ("ore", "stone"), ("copper", "orange"), ("prismarine", "cyan"), ("nether", "nether"), ("blackstone", "black"),
    ("purpur", "magenta"), ("amethyst", "purple"), ("moss", "green"), ("rail", "metal"), ("iron", "metal"),
    ("dirt", "dirt"), ("mud", "t_cyan"), ("rail", "metal"), ("torch", "wood"), ("door", "wood"), ("sign", "wood"),
]
UNKNOWN = MC["stone"]
MC["white"] = MC["snow"]   # white concrete, carpet, glass... (before this they fell back to stone grey)
_cache = {}
unknown_seen = set()       # block ids not in the table (a newer Minecraft version): logged once each

# Every Bedrock block's map colour (made by tools/genmap.py from Minecraft's own block list and textures).
# "below" = Minecraft maps don't draw it (glass, rails, torches...): show the block under it. null = invisible (air, barrier).
try:
    TABLE = {k: (tuple(v) if isinstance(v, list) else v) for k, v in
             json.loads(resources.files("endstone_galaxylink").joinpath("mapcolors.json").read_text("utf-8")).items()}
except Exception:
    TABLE = {}
BELOW = "below"
# The TRUE colour of every block (the average of its top picture, made by tools/genrgb.py). The website draws with these, so oak
# and birch planks, deepslate and stone, concrete and wool each look like themselves; mapcolors.json (Minecraft's 59 paper-map
# colours) is only the fallback for a block newer than the table.
try:
    RGB = {k: (tuple(v) if isinstance(v, list) else v) for k, v in
           json.loads(resources.files("endstone_galaxylink").joinpath("blockrgb.json").read_text("utf-8")).items()}
except Exception:
    RGB = {}
WATER_RGB = RGB.get("water") or (58, 102, 214)
VOID = (7, 9, 22)           # air: a column with no block at all (the void). Not pure black, which means "not drawn yet".


ADDONS = None   # blockcolors.AddonColors (set by LiveMap): the colours of blocks from add-ons, read from their own pictures


def color_of(block_id):
    """The Minecraft map colour of a block: (r, g, b), "below" (look at the block underneath) or None (invisible)."""
    if block_id in _cache:
        return _cache[block_id]
    name = block_id.split(":", 1)[-1]
    addon = ADDONS is not None and ":" in block_id and not block_id.startswith("minecraft:")
    if addon:   # a block from an add-on: its own picture decides (found once, in the background)
        c = ADDONS.get(block_id)
        if c is not None:
            _cache[block_id] = c
            return c
        ADDONS.want(block_id)
    if name in TABLE and not addon:
        _cache[block_id] = TABLE[name]
        return TABLE[name]
    if not addon:
        unknown_seen.add(name)
    key = BLOCKS.get(name)
    if key is None and any(w in name for w in ("_log", "_wood", "_planks", "_slab", "_stairs", "_fence", "_stem", "_hyphae", "_trapdoor")):
        for wood in sorted(WOODS, key=len, reverse=True):
            if name.startswith(wood + "_") or name.startswith("stripped_" + wood + "_"):
                key = WOODS[wood]
                break
    if key is None and any(name.endswith(s) for s in ("_wool", "_concrete", "_carpet", "_stained_glass", "_concrete_powder", "_terracotta",
                                                       "_glazed_terracotta", "_shulker_box", "_candle", "_bed", "_banner")):
        for dye in DYES:
            if name.startswith(dye + "_"):
                d = "light_gray" if dye == "silver" else dye
                key = ("t_" + d) if name.endswith("_terracotta") and "glazed" not in name else ("snow" if d == "white" and name.endswith("_wool") else d)
                break
    if key is None and "leaves" in name and name.startswith("cherry"):
        key = "pink"
    if key is None:
        key = next((k for word, k in KEYWORDS if word in name), None)
    c = TABLE[name] if addon and name in TABLE and key is None else (MC.get(key, UNKNOWN) if key else UNKNOWN)
    if not (addon and ADDONS.waiting(block_id)):   # an add-on block still being looked up gets its real colour in a few seconds
        _cache[block_id] = c
    return c


_rgb_cache = {}


def true_color_of(block_id):
    """What a block really looks like from above: (r, g, b), "below" (glass, rails, torches: look at the block under it) or None (invisible)."""
    if block_id in _rgb_cache:
        return _rgb_cache[block_id]
    name = block_id.split(":", 1)[-1]
    addon = ADDONS is not None and ":" in block_id and not block_id.startswith("minecraft:")
    if addon:
        c = ADDONS.get(block_id)          # a block from an add-on: its own picture (found once, in the background)
        if c is not None:
            _rgb_cache[block_id] = c
            return c
        ADDONS.want(block_id)
        return color_of(block_id)         # until then a close match (not remembered, so it's drawn properly in a few seconds)
    if name in RGB:
        _rgb_cache[block_id] = RGB[name]
        return RGB[name]
    c = color_of(block_id)                # a block newer than the table: the closest map colour
    _rgb_cache[block_id] = c
    return c


# Minecraft's map shading: a block higher than the one north of it is brightest, the same height is a bit
# darker, lower is darker still (255, 220, 180 out of 255).
BRIGHT, NORMAL, DARK = 1.0, 220 / 255, 180 / 255


def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c)


class LiveMap:
    def __init__(self, plugin):
        self.plugin = plugin
        self.drawn = {}          # (cx, cz) -> time drawn
        self.next_live = 0
        self.next_markers = 0
        self.sent = 0            # chunks sent since the server started
        self.last_error = None   # the last problem, shown in the Control Panel
        self.method = None       # how the top block is read (some server versions lack the fast way)
        self.started = False
        self.enabled = False     # switched on from the Control Panel (the website tells us when we connect)
        self.redraw = False      # "Redraw the whole map" (Control Panel > Overview): every chunk the website has is drawn again
        self.rd_queue = []       # (cx, cz) the website gave us, not started yet
        self.rd_batch = []       # (cx, cz) being loaded / drawn right now
        self.rd_areas = []       # names of the ticking areas holding that batch
        self.rd_after = None     # where we are in the website's list
        self.rd_waiting = 0      # when we asked for more (0 = not asking)
        self.rd_finished = False # the website has nothing more
        self.rd_started = 0      # when the current batch started loading
        self.rd_hold = 0         # no new batch before this time (busy server, or no free ticking area)
        self.rd_drawn = 0
        self.rd_skipped = 0
        self.rd_size = REDRAW_BATCH
        self.rd_regrow_at = 0    # when a batch that was shrunk (no free ticking area) may grow again
        self.rd_seen = set()     # chunks of the batch that were already loaded on the previous run (they have settled: safe to read)
        self.rd_base_mb = None   # the world folder's size when the redraw started (the smallest seen since)
        self.rd_grow_at = 0      # when the world folder was last measured
        self.stuck = set()       # ticking areas whose removal raised an error: tried again on the next run
        self.strikes = {}        # "cx,cz" -> how many times the server stopped while that chunk was being loaded
        self.unclean = False     # the server stopped in the middle of a redraw batch last time
        self.rd_saved = None     # what the state file says right now (so it's only written when it changes)
        self.load_state()
        global ADDONS
        from endstone_galaxylink.blockcolors import AddonColors
        ADDONS = AddonColors(plugin, MC)
        ADDONS.on_change = self.redraw_all

    def voice(self):
        v = getattr(self.plugin, "_voice", None)
        return v if v is not None and getattr(v, "ws", None) else None

    def tick(self):
        """Every 2 seconds."""
        if not self.started:
            self.started = True
            self.clean_areas()   # areas left behind by a crash in the middle of a redraw (even if the map is switched off now)
        if self.stuck:
            self.retry_stuck()
        voice = self.voice()
        if voice is None or not self.enabled:
            if self.rd_batch:   # the map was switched off or the website went away: let go of the chunks
                self.drop_batch(requeue=True)
            return
        now = time.time()
        try:
            self.draw_some(voice, now)
        except Exception as e:
            self.fail(f"Map drawing failed: {e}")
        if self.redraw:
            try:
                self.redraw_step(voice, now)
            except Exception as e:
                self.fail(f"Map redraw failed: {e}")
                self.drop_batch(requeue=False)
        if now >= self.next_live:
            self.next_live = now + LIVE_EVERY
            try:
                self.send_live(voice)
            except Exception as e:
                self.fail(f"Map players failed: {e}")
        if now >= self.next_markers:
            self.next_markers = now + MARKERS_EVERY
            try:
                self.send_markers(voice)
            except Exception as e:
                self.fail(f"Map markers failed: {e}")

    def redraw_all(self):
        """New add-on block colours were learned: the land near players is drawn again (a few chunks at a time) so it shows them."""
        for k in [k for k, c in _cache.items() if c is UNKNOWN or c == UNKNOWN]:
            if ":" in k and not k.startswith("minecraft:"):
                _cache.pop(k, None)
                _rgb_cache.pop(k, None)
        self.drawn.clear()

    def set_enabled(self, on):
        if bool(on) != self.enabled:
            self.enabled = bool(on)
            if not on and self.rd_batch:
                self.drop_batch(requeue=True)
            self.plugin.logger.info("Live map: on (drawing for galaxymc.us/map)" if on else "Live map: off (switched off in the Control Panel)")
            self.next_live = self.next_markers = 0

    def stopping(self):
        """The server is shutting down normally (the plugin calls this from on_disable): let go of any chunks held for a redraw,
        so no ticking area is left behind in the world."""
        self.enabled = False
        try:
            self.drop_batch(requeue=True)
        except Exception:
            pass

    def fail(self, text):
        if text != self.last_error:  # log each new problem once, not every 2 seconds
            self.plugin.logger.warning(text)
        self.last_error = text

    # ---------- guards: never make a struggling server worse ----------
    def busy(self, min_tps=REDRAW_MIN_TPS, max_mspt=REDRAW_MAX_MSPT):
        """True while the server runs slowly (few ticks per second, or long ticks)."""
        server = self.plugin.server
        try:
            if float(getattr(server, "current_tps", 20.0)) < min_tps:
                return True
        except Exception:
            pass
        try:
            return float(getattr(server, "current_mspt", 0.0)) > max_mspt
        except Exception:
            return False

    @staticmethod
    def memory_high(share=MEM_PAUSE):
        """True when the server's container uses more than this share of its memory limit (the same reading crashwatch's guard uses)."""
        try:
            from endstone_galaxylink.diagnostics import cgroup_now
            used, limit = cgroup_now()
            return bool(used and limit and used >= limit * share)
        except Exception:
            return False

    @staticmethod
    def disk_low():
        try:
            return shutil.disk_usage(Path.cwd()).free < DISK_MIN_FREE_MB * 1048576
        except Exception:
            return False

    @staticmethod
    def world_mb():
        """The size of the world's db folder in MB (None if it can't be read). A few hundred files: a couple of milliseconds."""
        try:
            from endstone_galaxylink.ranktags import level_folder
            total = 0
            with os.scandir(Path(level_folder()) / "db") as it:
                for e in it:
                    try:
                        if e.is_file():
                            total += e.stat().st_size
                    except OSError:
                        continue
            return total / 1048576
        except Exception:
            return None

    def others_busy(self):
        """True while plots (saving/resetting) or the Sift builder hold ticking areas: the world only has about 10 of them."""
        p = self.plugin
        try:
            return bool(getattr(getattr(p, "plots", None), "jobs", None)) or getattr(getattr(p, "sift", None), "tile", None) is not None
        except Exception:
            return False

    # ---------- the land ----------
    @staticmethod
    def loaded(dim, fresh=True):
        """{(cx, cz)} of the chunks this dimension has loaded. fresh=True asks Minecraft again (a chunk that was loaded a second ago
        may be gone: reading blocks in an unloaded chunk can crash the server); everything here runs on the server thread, so the
        answer stays true until the run ends."""
        from endstone_galaxylink.safety import loaded_chunks
        return loaded_chunks(dim, max_age=0.0 if fresh else 2.0)

    def wanted(self, now):
        """Chunks near Overworld players that need (re)drawing (and are loaded), nearest first."""
        seen = {}
        dim0 = None
        for p in self.plugin.server.online_players:
            try:
                if p.dimension.type.name.lower() != "overworld":
                    continue
                l = p.location
                dim0 = dim0 or p.dimension
            except Exception:
                continue
            pcx, pcz = int(l.x) >> 4, int(l.z) >> 4
            for dx in range(-RADIUS, RADIUS + 1):
                for dz in range(-RADIUS, RADIUS + 1):
                    if dx * dx + dz * dz > RADIUS * RADIUS:
                        continue
                    key = (pcx + dx, pcz + dz)
                    if now - self.drawn.get(key, 0) < REDRAW_SECONDS:
                        continue
                    d = dx * dx + dz * dz
                    if key not in seen or d < seen[key][0]:
                        seen[key] = (d, p.dimension)
        if not seen:   # nothing new to draw: don't ask Minecraft for the loaded chunks at all (that list is big)
            self.loaded_now = set()
            return []
        loaded = self.loaded(dim0) if dim0 is not None else set()
        self.loaded_now = loaded
        return sorted(((d, key, dim) for key, (d, dim) in seen.items() if key in loaded), key=lambda t: t[0])

    def draw_some(self, voice, now):
        # Drawing is never urgent: when the server is slow or short of memory, skip this run (the chunks are still wanted next time).
        if self.busy(LIVE_MIN_TPS, 48):
            return
        try:
            from endstone_galaxylink.crashwatch import MEM_WARN
        except Exception:
            MEM_WARN = 0.85
        if self.memory_high(MEM_WARN):
            return
        todo = self.wanted(now)[:PER_RUN]
        if not todo:
            return
        chunks = []
        t0 = time.perf_counter()
        for _, (cx, cz), dim in todo:
            c = self.pack(dim, cx, cz)
            self.drawn[(cx, cz)] = now
            if c:
                chunks.append(c)
            if time.perf_counter() - t0 > DRAW_BUDGET:   # a big or slow chunk: the other one waits for the next run (2 seconds)
                break
        if len(self.drawn) > 20000:  # forget the oldest so memory stays small
            for k in sorted(self.drawn, key=self.drawn.get)[:5000]:
                self.drawn.pop(k, None)
        self.flush(voice, chunks)

    def pack(self, dim, cx, cz):
        """One chunk as the website wants it, or None when it couldn't be read."""
        drawn = self.draw_chunk(dim, cx, cz)
        if drawn is None:
            return None
        rgb, heights = drawn
        return {"cx": cx, "cz": cz, "rgb": base64.b64encode(rgb).decode("ascii"), "h": base64.b64encode(heights).decode("ascii")}

    def flush(self, voice, chunks):
        if not chunks:
            return
        voice.send_json({"type": "map_chunks", "dim": "overworld", "style": STYLE, "chunks": chunks})
        self.sent += len(chunks)
        if self.last_error and self.last_error.startswith("Map drawing failed"):
            self.last_error = None

    # ---------- redraw the whole map ----------
    # The website lists the chunks it already has (a few hundred at a time, in tidy order). We load a handful, draw them
    # and let them go, so the whole map gets the current look without anyone walking there. Only chunks the website
    # already has are touched, so land nobody explored is never generated.
    # Strictly bounded: at most REDRAW_BATCH one-chunk ticking areas at a time (removed again, also on errors); it waits while the
    # server is slow, short of memory or low on disk, while plots or the Sift hold ticking areas, and gives up by itself if the
    # world folder grows (which would mean it is generating land).
    def set_redraw(self, on):
        on = bool(on)
        if on == self.redraw:
            return
        self.redraw = on
        self.drop_batch(requeue=False)
        self.rd_queue, self.rd_after, self.rd_waiting, self.rd_finished = [], None, 0, False
        self.rd_drawn = self.rd_skipped = 0
        self.rd_size = REDRAW_BATCH
        self.rd_regrow_at = 0
        self.rd_hold = 0
        self.rd_base_mb, self.rd_grow_at = None, 0
        if on and self.unclean:   # the server stopped in the middle of a batch last time: give it a quiet while before loading chunks again
            self.rd_hold = time.time() + AFTER_CRASH_WAIT
            self.unclean = False
            self.plugin.logger.warning(f"Live map: the server stopped while the redraw was loading chunks, so the redraw waits {AFTER_CRASH_WAIT // 60} minutes "
                                       "before it carries on (a chunk that was loading at two stops is skipped).")
        if not on:
            self.strikes = {}
            self.save_state([])
        self.plugin.logger.info("Live map: redrawing every mapped chunk (switched on in the Control Panel)" if on else "Live map: redraw stopped")

    def on_todo(self, msg):
        """The website's answer: the next chunks to redraw."""
        self.rd_waiting = 0
        if not self.redraw:
            return
        for c in (msg.get("chunks") or [])[:1000]:
            try:
                self.rd_queue.append((int(c[0]), int(c[1])))
            except Exception:
                continue
        a = msg.get("after")
        if isinstance(a, list) and len(a) == 4:
            self.rd_after = [int(n) for n in a]
        if msg.get("done") or not msg.get("chunks"):
            self.rd_finished = True

    def cmd(self, line):
        from endstone_galaxylink.safety import run_cmd
        return run_cmd(self.plugin, f"execute in overworld run {line}", quiet=True)

    def clean_areas(self):
        self.remove_areas([f"{AREA}{i}" for i in range(10)])

    def remove_areas(self, names):
        """Removes ticking areas by name. One whose removal raised an error is tried again on every run until it works."""
        for name in names:
            try:
                self.cmd(f"tickingarea remove {name}")
                self.stuck.discard(name)
            except Exception:
                self.stuck.add(name)

    def retry_stuck(self):
        self.remove_areas(sorted(self.stuck))

    def drop_batch(self, requeue):
        """Lets go of the chunks being loaded (their ticking areas are removed). requeue=True: they're tried again later."""
        if requeue and self.rd_batch:
            self.rd_queue[:0] = self.rd_batch
        elif self.rd_batch:
            self.rd_skipped += len(self.rd_batch)
        self.rd_batch = []
        self.rd_seen = set()
        areas, self.rd_areas = self.rd_areas, []
        self.remove_areas(areas)
        self.save_state([])

    # What was being loaded is written down while a batch is in flight. If the server stops in the middle of one, the next start
    # knows which chunks it was (a chunk that crashes the server would otherwise be loaded again after every restart, because the
    # website asks for the redraw to carry on). Two stops with the same chunk in flight and it is skipped from then on.
    def state_path(self):
        folder = getattr(self.plugin, "data_folder", None)
        return Path(folder) / STATE_FILE if folder else None

    def load_state(self):
        path = self.state_path()
        if path is None:
            return
        try:
            data = json.loads(path.read_text("utf-8"))
        except FileNotFoundError:
            return
        except Exception:
            data = {}
        try:
            self.strikes = {str(k): int(v) for k, v in (data.get("strikes") or {}).items()}
            inflight = data.get("inflight") or []
            if inflight:
                self.unclean = True
                for c in inflight:
                    key = f"{int(c[0])},{int(c[1])}"
                    self.strikes[key] = self.strikes.get(key, 0) + 1
        except Exception:
            self.strikes = {}
        self.save_state([])

    def save_state(self, inflight):
        path = self.state_path()
        if path is None:
            return
        text = json.dumps({"inflight": [list(c) for c in inflight], "strikes": self.strikes}, sort_keys=True)
        if text == self.rd_saved:
            return
        self.rd_saved = text
        try:
            tmp = path.with_suffix(".tmp")
            tmp.write_text(text, "utf-8")
            tmp.replace(path)
        except Exception:
            pass

    def pause(self, now, seconds, why=None):
        """No new batch for a while. why: shown in the Control Panel (and logged once) until the redraw carries on."""
        self.rd_hold = now + seconds
        if why:
            self.fail(f"Map redraw paused: {why}")

    def abort_redraw(self, voice, why):
        """The redraw ends here (the website is told it's finished, so it isn't started again after a restart)."""
        self.plugin.logger.warning(f"Live map: the redraw stopped by itself: {why}. ({self.rd_drawn} chunks drawn so far)")
        self.last_error = f"Map redraw stopped: {why}"
        self.drop_batch(requeue=False)
        self.redraw = False
        voice.send_json({"type": "map_redraw_done", "drawn": self.rd_drawn, "skipped": self.rd_skipped})

    def redraw_step(self, voice, now):
        dim = self.plugin.server.level.get_dimension("Overworld")
        if dim is None:
            return
        if self.rd_batch:    # a batch is loading or being drawn
            loaded = self.loaded(dim)
            here = {c for c in self.rd_batch if c in loaded}
            ready = [c for c in self.rd_batch if c in here and c in self.rd_seen]   # loaded on the previous run too: settled, safe to read
            self.rd_seen = here
            if len(ready) < len(self.rd_batch) and now - self.rd_started < REDRAW_WAIT:
                if self.busy() or self.memory_high():   # still loading and the server is struggling: let the chunks go, try later
                    self.drop_batch(requeue=True)
                    self.pause(now, 10)
                return       # still loading
            self.loaded_now = loaded
            tried, chunks = [], []
            t0 = time.perf_counter()
            for cx, cz in ready[:REDRAW_PER_TICK]:
                try:
                    c = self.pack(dim, cx, cz)
                except Exception:
                    c = None
                self.drawn[(cx, cz)] = now
                tried.append((cx, cz))
                if c:
                    chunks.append(c)
                else:
                    self.rd_skipped += 1
                if time.perf_counter() - t0 > DRAW_BUDGET:   # slow chunks: the rest of the batch is drawn on the next runs
                    break
            self.flush(voice, chunks)
            self.rd_drawn += len(chunks)
            self.rd_batch = [c for c in self.rd_batch if c not in tried]
            if not any(c in loaded for c in self.rd_batch):   # what's left never loaded: skip it
                self.drop_batch(requeue=False)
                self.rd_hold = max(self.rd_hold, now + REDRAW_REST)   # a short rest: the chunks unload and are saved before the next ones load
                if self.rd_size < REDRAW_BATCH and now >= self.rd_regrow_at:   # (after a shrink, try a bigger batch again every 10 minutes)
                    self.rd_size += 1
                    self.rd_regrow_at = now + 600
            return
        if now < self.rd_hold:
            return
        if self.busy():      # the server is struggling: wait, never make it worse
            self.pause(now, 10)
            return
        if self.memory_high():
            self.pause(now, 30, "the server is using a lot of memory")
            return
        if not self.rd_queue:
            if self.rd_finished:
                self.finish_redraw(voice)
            elif not self.rd_waiting or now - self.rd_waiting > 30:
                self.rd_waiting = now
                voice.send_json({"type": "map_todo", "after": self.rd_after})
            return
        if self.disk_low():
            self.pause(now, 60, f"less than {DISK_MIN_FREE_MB // 1024} GB of disk space is left")
            return
        if self.others_busy():   # a plot is being saved/reset or the Sift is being built: they need the world's few ticking areas
            self.pause(now, 15)
            return
        if now - self.rd_grow_at >= GROWTH_CHECK_EVERY:
            self.rd_grow_at = now
            mb = self.world_mb()
            if mb is not None:
                if self.rd_base_mb is None or mb < self.rd_base_mb:
                    self.rd_base_mb = mb
                elif mb - self.rd_base_mb > REDRAW_MAX_GROWTH_MB:   # loading mapped chunks shouldn't add land: something is being generated
                    return self.abort_redraw(voice, f"the world folder grew by {mb - self.rd_base_mb:.0f} MB while it ran, "
                                                    "so it may be generating new land")
        if self.last_error and self.last_error.startswith("Map redraw paused"):
            self.last_error = None
        loaded = self.loaded(dim)
        take = self.rd_queue[:self.rd_size]
        del self.rd_queue[:self.rd_size]
        batch = []
        for c in take:
            if self.strikes.get(f"{c[0]},{c[1]}", 0) >= STRIKES:   # the server stopped while this chunk was loading (twice): leave it alone
                self.rd_skipped += 1
            else:
                batch.append(c)
        if not batch:
            return
        self.rd_batch, self.rd_started, self.rd_seen = list(batch), now, set()
        self.save_state(self.rd_batch)   # written BEFORE the chunks load, so a stop in the middle is known next time
        for cx, cz in batch:
            if (cx, cz) in loaded:
                continue     # already in memory (a player is near): no area needed
            name = f"{AREA}{len(self.rd_areas)}"
            x, z = cx * 16, cz * 16
            ok = False
            try:
                ok = self.cmd(f"tickingarea add {x} 0 {z} {x + 15} 0 {z + 15} {name} true")
            except Exception:
                ok = False
            if not ok:       # no free ticking area (the world only has a few): shrink the batches and try again soon
                self.rd_size = max(1, len(self.rd_areas))
                self.rd_regrow_at = now + 600
                self.rd_hold = now + 20
                i = self.rd_batch.index((cx, cz))
                self.rd_queue[:0] = self.rd_batch[i:]
                self.rd_batch = self.rd_batch[:i]
                break
            self.rd_areas.append(name)
        if not self.rd_batch:
            self.save_state([])
        else:
            self.save_state(self.rd_batch)

    def finish_redraw(self, voice):
        self.redraw = False
        self.strikes = {}
        self.save_state([])
        self.plugin.logger.info(f"Live map: redraw finished ({self.rd_drawn} chunks drawn, {self.rd_skipped} skipped)")
        voice.send_json({"type": "map_redraw_done", "drawn": self.rd_drawn, "skipped": self.rd_skipped})

    def draw_chunk(self, dim, cx, cz):
        x0, z0 = cx * 16, cz * 16
        heights = {}

        def top(x, z):
            # Fast way first; if this server version doesn't have it, read the height and then the block.
            if self.method != "slow":
                try:
                    b = dim.get_highest_block_at(x, z)
                    self.method = "fast"
                    return b.y, b.type
                except (AttributeError, TypeError):
                    if self.method == "fast":
                        raise
                    self.method = "slow"
            y = dim.get_highest_block_y_at(x, z)
            return y, dim.get_block_at(x, y, z).type

        # The row just north of the chunk, for shading the first row.
        north = []
        north_loaded = (cx, cz - 1) in getattr(self, "loaded_now", ())
        for i in range(16):
            try:
                north.append(dim.get_highest_block_y_at(x0 + i, z0 - 1) if north_loaded else None)
            except Exception:
                north.append(None)
        out = bytearray(768)
        blank = 0
        errors = []
        for j in range(16):
            for i in range(16):
                try:
                    y, kind = top(x0 + i, z0 + j)
                except Exception as e:
                    y, kind = None, None
                    errors.append(e)
                heights[(i, j)] = y
                c = None
                used = None
                if y is not None and kind not in (None, "minecraft:air"):
                    used = str(kind)
                    c = true_color_of(used)
                    # glass, rails, torches, barriers...: look at the block underneath
                    down = 0
                    while (c is None or c == BELOW) and down < 24:
                        down += 1
                        if y - down < MIN_Y:   # below the bottom of the world: nothing there (never ask for a block outside the world)
                            c = None
                            break
                        try:
                            used = str(dim.get_block_at(x0 + i, y - down, z0 + j).type)
                            c = true_color_of(used)
                        except Exception:
                            c = None
                            break
                    if c == BELOW:
                        c = None
                if c is None and y is not None:
                    # nothing there but air (the void): drawn as air, so it isn't mistaken for land nobody has seen yet
                    heights[(i, j)] = None
                    c = VOID
                    k = (j * 16 + i) * 3
                    out[k], out[k + 1], out[k + 2] = c
                    continue
                if c is None:
                    c = (0, 0, 0)
                    blank += 1
                else:
                    if used is not None and color_of(used) == MC["water"]:
                        c = WATER_RGB
                        # deep water is darker, with Minecraft's checkered look in between
                        depth = 1
                        while depth < 10 and y - depth >= MIN_Y:
                            try:
                                below = str(dim.get_block_at(x0 + i, y - depth, z0 + j).type)
                            except Exception:
                                break
                            if "water" not in below and "kelp" not in below and "seagrass" not in below:
                                break
                            depth += 1
                        d = depth * 0.1 + ((i + j) & 1) * 0.2
                        c = shade(c, BRIGHT if d < 0.5 else DARK if d > 0.9 else NORMAL)
                    else:
                        above = heights.get((i, j - 1)) if j else north[i]
                        f = NORMAL if above is None else BRIGHT if y > above else DARK if y < above else NORMAL
                        c = shade(c, f)
                k = (j * 16 + i) * 3
                out[k], out[k + 1], out[k + 2] = c
        if len(errors) == 256:
            raise RuntimeError(f"couldn't read the ground ({type(errors[0]).__name__}: {errors[0]})")
        if blank == 256:
            return None
        # heights for the 3D view: y + 65 as 16-bit numbers (0 = nothing there)
        hb = bytearray(512)
        for j in range(16):
            for i in range(16):
                y = heights.get((i, j))
                v = 0 if y is None else max(1, min(65535, int(y) + 65))
                k = (j * 16 + i) * 2
                hb[k], hb[k + 1] = v & 255, v >> 8
        return bytes(out), bytes(hb)

    # ---------- players and markers ----------
    def send_live(self, voice):
        players = []
        for p in self.plugin.server.online_players:
            try:
                if p.dimension.type.name.lower() != "overworld":
                    continue
                l = p.location
                players.append({"name": p.name, "xuid": str(p.xuid), "x": round(l.x, 1), "z": round(l.z, 1), "yaw": round(l.yaw)})
            except Exception:
                continue
        voice.send_json({"type": "map_live", "players": players})

    def send_markers(self, voice):
        new = unknown_seen - getattr(self, "logged_unknown", set())
        if new:   # blocks newer than the colour table: tell the owner once (they get a close match meanwhile)
            self.logged_unknown = getattr(self, "logged_unknown", set()) | new
            self.plugin.logger.info("Live map: blocks without a map colour yet (drawn with a close match): " + ", ".join(sorted(new)[:20]))
        markers = []
        spawn = self.plugin.economy.get_config("spawn")
        if spawn and str(spawn.get("dim", "")).lower() == "overworld":
            markers.append({"kind": "spawn", "label": "Spawn", "x": round(spawn["x"]), "z": round(spawn["z"])})
        warps = getattr(self.plugin, "warps", None)
        for w in (warps.all() if warps else [])[:200]:   # public warps (Galaxy Pro+), with a Visit button on the website
            spot = w.get("spot") or {}
            if str(spot.get("dim", "")).lower() == "overworld":
                markers.append({"kind": "warp", "label": w["name"], "owner": w["ownerName"], "x": round(spot["x"]), "z": round(spot["z"])})
        plots = []
        for p in self.plugin.plots.plots.values():
            if str(p.get("dim", "")).lower() != "overworld" or p.get("status") == "saving":
                continue
            kind = "area" if p.get("kind") == "area" else "shop" if p.get("shop") else "plot"
            # (the website only shows a player's plot to others once it's public; it shows free plots to everyone)
            plots.append({"kind": kind, "label": self.plugin.plots.label(p) if kind != "plot" or p.get("name") else "",
                          "owner": p.get("owner_name") or "", "owner_xuid": p.get("owner") or None, "public": bool(p.get("public")),
                          "visibility": p.get("visibility") or ("public" if p.get("public") else "hidden"),
                          "id": p.get("id"), "x1": p["x1"], "z1": p["z1"], "x2": p["x2"], "z2": p["z2"],
                          **({"apt": True, "floor": p["bottom"]} if p.get("apt") else {})})
        voice.send_json({"type": "map_markers", "markers": markers, "plots": plots[:2000],
                         "status": {"sent": self.sent, "error": self.last_error, "method": self.method}})
