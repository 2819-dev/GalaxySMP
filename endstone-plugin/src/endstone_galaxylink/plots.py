"""Plots and protected areas.

Admins:  /plotaxe gives the Plot Axe. Left-click the ground for point 1, right-click for
         point 2, then a Save menu opens: a claimable Plot or a Protected area (like spawn).
         Sneak + right-click inside an existing plot or area with the axe to edit or delete it.
         A claimed plot can be unclaimed and reset, or unclaimed with its builds kept: the builds then become
         the plot's new starting point and it's free for anyone to claim.
Shop plots: the third Save option. Staff make a row of them (the Shop District). Players claim them the
         same way; each plan has its own number of shop plots (Free 1, Galaxy+ 2, Galaxy Pro+ 3). Owners
         put shop chests in them (shopchests.py) and can name their shop.
Players: right-click inside a plot (white concrete edge) with the Plot Claiming Shovel to claim
         it. The shovel breaks; they get a Plot Manager (a clock) to add members, highlight the
         border, teleport there or unclaim (which resets the plot to how it was when it was made).

Plots go from the ground the admin clicked up to a chosen height, and all the way down.
The original blocks are saved with Minecraft's own /structure command (fast and exact), in
64x64 columns, and loaded back when a plot is unclaimed. A temporary ticking area keeps the
plot loaded while that happens, so it works even when nobody is nearby.
"""

import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui

TOOL_MARK = "§8galaxysmp tool:"
TOOLS = {
    "axe": ("minecraft:wooden_axe", "§6§lPlot Axe", ["§7Left-click: point 1", "§7Right-click: point 2",
                                                    "§7Sneak + right-click a plot: edit it"]),
    "shovel": ("minecraft:golden_shovel", "§b§lPlot Claiming Shovel", ["§7Right-click inside a plot", "§7(white concrete edge) to claim it"]),
    "manager": ("minecraft:clock", "§a§lPlot Manager", ["§7Use it to manage your plot"]),
    "elevator": ("minecraft:nether_star", "§b§lElevator Tool", ["§7Use it to build and manage elevators", "§7(Staff, Galaxy+ and Galaxy Pro+)"]),
}
BOTTOM = {"Overworld": -64, "Nether": 0, "TheEnd": 0}
TOP_LIMIT = {"Overworld": 319, "Nether": 127, "TheEnd": 255}
MAX_SIZE = 128          # blocks per side (keeps the ticking area under Minecraft's 100-chunk limit)
TILE = 64               # /structure pieces
CLAIM_LEVELS = [("all", "Everyone"), ("plus", "Galaxy+ and Pro+ only"), ("pro", "Galaxy Pro+ only")]
PLAN_LEVEL = {"free": 0, "plus": 1, "pro": 2}
AREA_FLAGS = [("doors", "Players can use doors, gates, buttons and levers"),
              ("chests", "Players can open chests and other containers"),
              ("pvp", "Players can fight each other (PvP)"),
              ("explosions", "Explosions can break blocks")]
DOORS = ("door", "trapdoor", "fence_gate", "button", "lever")
CONTAINERS = ("chest", "barrel", "shulker_box", "furnace", "smoker", "hopper", "dropper", "dispenser",
              "brewing_stand", "crafter", "decorated_pot", "chiseled_bookshelf", "lectern", "jukebox")
HARMLESS = ("computer", "crafting_table", "enchanting_table", "cartography_table", "smithing_table", "stonecutter",
            "grindstone", "loom", "bell", "ender_chest")


def dim_cmd(name):
    n = str(name).lower()
    return "nether" if "nether" in n else "the_end" if "end" in n else "overworld"


class Plots:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS plots (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT);
            CREATE TABLE IF NOT EXISTS plot_players (xuid TEXT PRIMARY KEY, shovel_given INTEGER DEFAULT 0);
        """)
        self.db.commit()
        self.plots = {pid: json.loads(d) for pid, d in self.db.execute("SELECT id, data FROM plots").fetchall()}
        self.points = {}       # admin uuid -> {"p1": (dim, x, y, z), "p2": ...}
        self.highlight = set() # player uuids with Highlight Plot on
        self.inside = {}       # player uuid -> plot id they're standing in (for "Entering ..." messages)
        self.jobs = []         # running jobs: [generator, ticks to wait]
        self.extra = {}        # xuid -> extra plots (from the website)
        self.extra_shop = {}   # xuid -> extra shop plots (from the website)
        self._ticks = 0

    # ---------- storage ----------
    def save(self, pid):
        self._index = None   # its size may have changed (upgrades)
        self.db.execute("UPDATE plots SET data = ? WHERE id = ?", (json.dumps(self.plots[pid]), pid))
        self.db.commit()

    def label(self, plot):
        if plot.get("shop"):
            return plot.get("shop_name") or f"Shop {plot['id']}"
        return plot.get("name") or f"Plot {plot['id']}"

    # ---------- items ----------
    def make_tool(self, kind):
        from endstone.inventory import ItemStack
        item, name, lore = TOOLS[kind]
        stack = ItemStack(item, 1)
        meta = stack.item_meta
        meta.display_name = name
        meta.lore = lore + [TOOL_MARK + kind]
        stack.set_item_meta(meta)
        return stack

    @staticmethod
    def tool_kind(stack):
        if stack is None:
            return None
        try:
            meta = stack.item_meta
            for line in (meta.lore or []) if meta.has_lore else []:
                if line.startswith(TOOL_MARK):
                    return line[len(TOOL_MARK):]
        except Exception:
            pass
        return None

    def give_tool(self, player, kind):
        from endstone_galaxylink import money
        money.give(player, self.make_tool(kind))

    def has_tool(self, player, kind):
        inv = player.inventory
        return any(self.tool_kind(inv.get_item(i)) == kind for i in range(inv.size))

    def take_tool(self, player, kind, every=False):
        inv = player.inventory
        for i in range(inv.size):
            s = inv.get_item(i)
            if self.tool_kind(s) == kind:
                if s.amount > 1 and not every:
                    s.amount -= 1
                    inv.set_item(i, s)
                else:
                    inv.set_item(i, None)
                if not every:
                    return True
        return every

    # ---------- where things are ----------
    def _build_index(self):
        """Plots by 16x16 column, so finding the plot at a spot is quick (water flow, pistons and explosions ask a lot)."""
        idx, big = {}, []
        for n, p in enumerate(self.plots.values()):
            cx1, cx2, cz1, cz2 = int(p["x1"]) >> 4, int(p["x2"]) >> 4, int(p["z1"]) >> 4, int(p["z2"]) >> 4
            if (cx2 - cx1 + 1) * (cz2 - cz1 + 1) > 4096:
                big.append((n, p))   # huge areas are checked one by one
                continue
            for cx in range(cx1, cx2 + 1):
                for cz in range(cz1, cz2 + 1):
                    idx.setdefault((p["dim"], cx, cz), []).append((n, p))
        self._index, self._big, self._index_n = idx, big, len(self.plots)

    def at(self, dim, x, y, z):
        if getattr(self, "_index", None) is None or self._index_n != len(self.plots):
            self._build_index()
        best = None
        near = self._index.get((dim, int(x) >> 4, int(z) >> 4), [])
        if self._big:
            near = near + [q for q in self._big if q[1]["dim"] == dim]
        for n, p in near:
            if p["x1"] <= x <= p["x2"] and p["z1"] <= z <= p["z2"] and y <= p["top"] and (best is None or n < best[0]):
                best = (n, p)
        return best[1] if best else None

    def at_block(self, block):
        return self.at(block.dimension.name, block.x, block.y, block.z)

    def at_player(self, player):
        l = player.location
        return self.at(player.dimension.name, math.floor(l.x), math.floor(l.y), math.floor(l.z))

    def owned(self, xuid, shop=None):
        """A player's plots: all of them, or only shop plots (shop=True) or only home plots (shop=False)."""
        return [p for p in self.plots.values() if p.get("owner") == str(xuid) and (shop is None or bool(p.get("shop")) == shop)]

    def allowance(self, player, shop=False):
        plans = getattr(self.plugin, "plans", None)
        if shop:
            return (plans.plan_for(player).get("shopPlots", 1) if plans else 1) + int(self.extra_shop.get(str(player.xuid), 0))
        base = plans.plan_for(player).get("plots", 1) if plans else 1
        return base + int(self.extra.get(str(player.xuid), 0))

    def room(self, player, shop):
        return len(self.owned(player.xuid, shop)) < self.allowance(player, shop)

    def kind_word(self, plot):
        return "shop plot" if plot.get("shop") else "plot"

    def role(self, player, plot):
        if player.is_op:
            return "owner"
        if plot.get("owner") == str(player.xuid):
            return "owner"
        m = (plot.get("members") or {}).get(player.name.lower())
        if m:
            return m["role"]
        teams = getattr(self.plugin, "teams", None)  # teammates can build on each other's plots
        if teams is not None and plot.get("owner") and teams.same_team(player.xuid, plot["owner"]):
            return "builder"
        return None

    # ---------- protection ----------
    @staticmethod
    def bypasses(player, plot):
        """Players on a protected area's bypass list can do everything there, like operators."""
        return plot is not None and plot.get("kind") == "area" and player.name.lower() in (plot.get("bypass") or [])

    def may_build(self, player, plot):
        if plot is None or player.is_op or self.bypasses(player, plot):
            return True
        if plot["kind"] == "area" or not plot.get("owner"):
            return False
        return self.role(player, plot) in ("owner", "builder")

    def may_use(self, player, plot, block_type):
        if plot is None or player.is_op or self.bypasses(player, plot):
            return True
        t = block_type.split(":")[-1]
        if any(k in t for k in HARMLESS):
            return True
        is_door = any(k in t for k in DOORS)
        is_box = any(k in t for k in CONTAINERS)
        if plot["kind"] == "area":
            flags = plot.get("flags") or {}
            return (is_door and flags.get("doors")) or (is_box and flags.get("chests")) or False
        if not plot.get("owner"):
            return is_door
        r = self.role(player, plot)
        if r in ("owner", "builder"):
            return True
        return r == "visitor" and (is_door or is_box)

    def deny(self, player, plot):
        who = "a protected area" if plot["kind"] == "area" else (
            f"{plot.get('owner_name', 'someone')}'s plot" if plot.get("owner") else "an unclaimed plot")
        player.send_popup(f"§cYou can't do that in {who}.")

    def on_break(self, event):
        p = event.player
        stack = p.inventory.item_in_main_hand
        kind = self.tool_kind(stack)
        if kind == "axe" and p.is_op:
            event.is_cancelled = True
            b = event.block
            self.set_point(p, "p1", b)
            return
        if kind in ("shovel", "manager"):
            event.is_cancelled = True
            return
        plot = self.at_block(event.block)
        if not self.may_build(p, plot):
            event.is_cancelled = True
            self.deny(p, plot)

    def on_place(self, event):
        p = event.player
        b = event.block_replaced
        plot = self.at_block(b)
        if not self.may_build(p, plot):
            event.is_cancelled = True
            self.deny(p, plot)

    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        p = event.player
        action = event.action
        right = action in (PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK, PlayerInteractEvent.Action.RIGHT_CLICK_AIR)
        kind = self.tool_kind(event.item) if event.has_item else None
        if kind == "axe" and p.is_op:
            event.is_cancelled = True
            if action == PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
                if p.is_sneaking:
                    plot = self.at_block(event.block)
                    if plot:
                        return self.admin_menu(p, plot["id"])
                self.set_point(p, "p2", event.block)
            elif action == PlayerInteractEvent.Action.LEFT_CLICK_BLOCK:
                self.set_point(p, "p1", event.block)
            return
        if kind == "shovel" and right:
            event.is_cancelled = True
            if action == PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
                self.try_claim(p, event.block)
            else:
                p.send_message("§eRight-click the ground inside a plot (white concrete edge) to claim it.")
            return
        if kind == "manager" and right:
            event.is_cancelled = True
            self.open_manager(p)
            return
        if action == PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK and event.has_block:
            plot = self.at_block(event.block)
            if plot is None and not p.is_op and event.has_item and self._places_something(event.item):
                # clicking a block just outside a plot: a bucket would put the water or lava on the plot side
                try:
                    side = self.at_block(event.block.get_relative(event.block_face))
                except Exception:
                    side = None
                if side is not None and not self.may_build(p, side):
                    event.is_cancelled = True
                    self.deny(p, side)
                return
            if plot is None or p.is_op:
                return
            if self.may_use(p, plot, event.block.type):
                # Using an item on a block (buckets, flint and steel...) counts as building.
                if event.has_item and not self.may_build(p, plot) and self._places_something(event.item):
                    event.is_cancelled = True
                    self.deny(p, plot)
                return
            event.is_cancelled = True
            self.deny(p, plot)

    @staticmethod
    def _places_something(stack):
        t = str(getattr(stack.type, "id", stack.type))
        return any(k in t for k in ("bucket", "flint_and_steel", "fire_charge", "bone_meal", "spawn_egg", "boat", "minecart", "armor_stand", "end_crystal"))

    def on_explode(self, event):
        # An explosion that would break blocks inside a protected plot or area is cancelled as a whole (no blocks
        # break, nobody is hurt by it). Changing event.block_list to keep only some blocks crashed the whole
        # server (a native "Segmentation fault" in Endstone), so the plugin never changes that list.
        try:
            if event.is_cancelled:
                return
            for b in event.block_list:
                plot = self.at_block(b)
                if plot is not None and not (plot["kind"] == "area" and (plot.get("flags") or {}).get("explosions")):
                    event.is_cancelled = True
                    return
        except Exception:
            pass

    def _actor_plot(self, actor):
        l = actor.location
        return self.at(actor.dimension.name, math.floor(l.x), math.floor(l.y), math.floor(l.z))

    def on_interact_actor(self, event):
        """Animals, armor stands, chest minecarts and boats in a player's plot are only for its builders."""
        try:
            p, a = event.player, event.actor
            if p.is_op or hasattr(a, "xuid"):
                return False
            plot = self._actor_plot(a)
            if plot is None or plot["kind"] != "plot" or not plot.get("owner") or self.may_build(p, plot):
                return False
            event.is_cancelled = True
            self.deny(p, plot)
            return True
        except Exception:
            return False

    def on_damage(self, event):
        try:
            victim = event.actor
            attacker = event.damage_source.actor
        except Exception:
            return
        if attacker is not None and hasattr(attacker, "xuid") and not hasattr(victim, "xuid"):
            # a player hurting an animal, armor stand... in someone else's plot (monsters are fair game)
            try:
                from endstone_galaxylink.progress import HOSTILE, short as short_id
                if short_id(victim.type) in HOSTILE or attacker.is_op:
                    return
                plot = self._actor_plot(victim)
                if plot is not None and plot["kind"] == "plot" and plot.get("owner") and not self.may_build(attacker, plot):
                    event.is_cancelled = True
            except Exception:
                pass
            return
        if not (hasattr(victim, "xuid") and attacker is not None and hasattr(attacker, "xuid")):
            return
        l = victim.location
        plot = self.at(victim.dimension.name, math.floor(l.x), math.floor(l.y), math.floor(l.z))
        if plot and plot["kind"] == "area" and not (plot.get("flags") or {}).get("pvp"):
            event.is_cancelled = True

    STEP = {"DOWN": (0, -1, 0), "UP": (0, 1, 0), "NORTH": (0, 0, -1), "SOUTH": (0, 0, 1), "WEST": (-1, 0, 0), "EAST": (1, 0, 0)}

    def on_piston(self, event):
        """Pistons can't push or pull blocks (chests with their items, too) across a plot's border."""
        try:
            b = event.block
            d = self.STEP.get(str(getattr(event.direction, "name", event.direction)).split(".")[-1].upper())
            if d is None:
                return
            dim = b.dimension.name
            home = self.at(dim, b.x, b.y, b.z)
            for sign in (1, -1):   # both ways: a pulling piston's direction isn't the same in every version
                for i in range(1, 14):
                    if self.at(dim, b.x + d[0] * i * sign, b.y + d[1] * i * sign, b.z + d[2] * i * sign) is not home:
                        event.is_cancelled = True
                        return
        except Exception:
            pass

    def on_flow(self, event):
        """Water and lava can't flow into a plot from outside it."""
        a, b = event.block, event.to_block
        pa, pb = self.at_block(a), self.at_block(b)
        if pb is not None and pa is not pb:
            event.is_cancelled = True

    def ensure_tool(self, player):
        """Players always keep their plot tool: the Plot Manager if they own a plot, otherwise the Plot
        Claiming Shovel. If it went missing (died, cleared inventory, /clear...), it comes back.
        Not inside Bedwars (minigame inventories have only minigame items)."""
        bedwars = getattr(self.plugin, "bedwars", None)
        if bedwars is not None and bedwars.playing(player):
            return
        bc = getattr(self.plugin, "buildcontest", None)
        if bc is not None and bc.building(player):
            return
        try:
            kind = "manager" if self.owned(player.xuid) else "shovel"
            if self.has_tool(player, kind):
                return
            if player.inventory.first_empty < 0:
                return  # no room: try again later instead of dropping it on the ground
            self.give_tool(player, kind)
            name = "Plot Manager" if kind == "manager" else "Plot Claiming Shovel"
            player.send_message(f"§7Your §f{name}§7 was returned to your inventory.")
        except Exception as e:
            self.plugin.logger.warning(f"Couldn't check plot tools: {e}")

    def check_tools(self):
        for p in self.plugin.server.online_players:
            self.ensure_tool(p)

    def on_join(self, player):
        row = self.db.execute("SELECT shovel_given FROM plot_players WHERE xuid = ?", (str(player.xuid),)).fetchone()
        if not row:
            self.db.execute("INSERT INTO plot_players (xuid, shovel_given) VALUES (?, 1)", (str(player.xuid),))
            self.db.commit()
            if not self.owned(player.xuid):
                self.give_tool(player, "shovel")
                player.send_message("§bYou got a Plot Claiming Shovel! §7Find a plot with a white concrete edge "
                                    "and right-click the ground inside it to claim it.")

    # ---------- admin: making plots ----------
    def set_point(self, player, which, block):
        pts = self.points.setdefault(str(player.unique_id), {})
        pts[which] = (block.dimension.name, block.x, block.y, block.z)
        player.send_message(f"§d{'First' if which == 'p1' else 'Second'} point set §7({block.x}, {block.y}, {block.z})")
        if "p1" in pts and "p2" in pts:
            self.save_form(player)

    def save_form(self, player):
        pts = self.points.get(str(player.unique_id), {})
        (d1, x1, y1, z1), (d2, x2, y2, z2) = pts["p1"], pts["p2"]
        if d1 != d2:
            player.send_message("§cBoth points must be in the same dimension.")
            self.points.pop(str(player.unique_id), None)
            return
        w, l = abs(x2 - x1) + 1, abs(z2 - z1) + 1
        controls = [
            Dropdown("Type", ["Plot (players can claim it)", "Protected area (like spawn)", "Shop plot (Shop District)"], 0),
            TextInput("Name (protected areas only; plots are numbered)", "e.g. Spawn", ""),
            TextInput("Height: blocks above the ground (it always goes all the way down)", "64", "64"),
            Dropdown("Who can claim it (plots only)", [n for _, n in CLAIM_LEVELS], 0),
        ]
        controls += [Toggle(f"Protected area: {label}", False) for _, label in AREA_FLAGS]

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            self.points.pop(str(p.unique_id), None)
            self.create(p, d1, (x1, y1, z1), (x2, y2, z2), v)

        player.send_form(ModalForm(title=ui.title(f"Save {w}x{l} area", "build"), controls=controls, submit_button="Save", on_submit=submit))

    def create(self, player, dim, a, b, v):
        kind = "area" if int(v[0]) == 1 else "plot"
        shop = int(v[0]) == 2
        name = str(v[1]).strip()[:32]
        try:
            height = int(str(v[2]).strip() or "64")
        except ValueError:
            player.send_message("§cHeight must be a number, like 64.")
            return
        x1, x2 = sorted((a[0], b[0]))
        z1, z2 = sorted((a[2], b[2]))
        y0 = min(a[1], b[1])
        if x2 - x1 + 1 > MAX_SIZE or z2 - z1 + 1 > MAX_SIZE:
            player.send_message(f"§cPlots can be at most {MAX_SIZE}x{MAX_SIZE} blocks.")
            return
        if x2 - x1 < 2 or z2 - z1 < 2:
            player.send_message("§cThat's too small. Make it at least 3x3.")
            return
        if kind == "area" and not name:
            player.send_message("§cGive the protected area a name, like Spawn.")
            return
        height = max(4, min(height, TOP_LIMIT.get(dim, 319) - y0))
        for p in self.plots.values():
            if p["dim"] == dim and not (x2 < p["x1"] or x1 > p["x2"] or z2 < p["z1"] or z1 > p["z2"]):
                player.send_message(f"§cThat overlaps {self.label(p)}. Sneak + right-click it with the Plot Axe to edit or delete it.")
                return
        plot = {
            "kind": kind, "name": name if kind == "area" else "", "dim": dim, "shop": shop,
            "x1": x1, "z1": z1, "x2": x2, "z2": z2, "y0": y0, "top": y0 + height, "bottom": BOTTOM.get(dim, -64),
            "claim": CLAIM_LEVELS[int(v[3])][0] if kind == "plot" else "all",
            "flags": {key: bool(on) for (key, _), on in zip(AREA_FLAGS, v[4:4 + len(AREA_FLAGS)])} if kind == "area" else {},
            "owner": None, "owner_name": None, "members": {}, "status": "saving", "created": time.time(),
            "created_by": player.name, "edges": [],
        }
        cur = self.db.execute("INSERT INTO plots (data) VALUES (?)", (json.dumps(plot),))
        self.db.commit()
        pid = cur.lastrowid
        plot["id"] = pid
        self.plots[pid] = plot
        self.save(pid)
        player.send_message(f"§aSaving {self.label(plot)}... §7(about 5 seconds)")
        self.run(self._job_create(pid, player.unique_id))

    def recover(self):
        """Plots left half-done by a restart: resets and deletes run again, a paid upgrade is refunded, and a plot
        that was being saved is saved again. (Otherwise they'd say "being reset" forever.)"""
        from endstone_galaxylink.safety import run_cmd
        for pid, plot in list(self.plots.items()):
            st = plot.get("status")
            if not (st in ("resetting", "deleting") or (st == "saving" and not plot.get("pending_upgrade"))):   # (those jobs run again below and remove it themselves)
                try:   # a stop in the middle of a job (restore edge, keep, upgrade) leaves its ticking area in the world: let it go
                    run_cmd(self.plugin, f"execute in {dim_cmd(plot['dim'])} run tickingarea remove gsmp_plot_{pid}", quiet=True)
                except Exception:
                    pass
            try:
                if st == "resetting":
                    self.run(self._job_reset(pid))
                elif st == "deleting":
                    self.run(self._job_delete(pid))
                elif st == "saving" and plot.get("pending_upgrade"):
                    up = plot.pop("pending_upgrade")
                    plot["status"] = "ready"
                    self.save(pid)
                    if up.get("owner") and up.get("cost"):
                        self.eco.add(up["owner"], up.get("owner_name"), int(up["cost"]))
                        self.plugin.logger.info(f"Plot {pid}: an upgrade was interrupted by a restart; refunded {up['cost']} cents")
                elif st == "saving":
                    self.run(self._job_create(pid, None))
            except Exception as e:
                self.plugin.logger.warning(f"Plot {pid}: couldn't recover ({e})")

    # ---------- jobs (spread over several ticks) ----------
    def run(self, gen):
        self.jobs.append([gen, 0])

    def tick(self):
        self._ticks += 1
        for job in list(self.jobs):
            if job[1] > 0:
                job[1] -= 1
                continue
            try:
                job[1] = next(job[0]) or 0
            except StopIteration:
                self.jobs.remove(job)
            except Exception as e:
                self.plugin.logger.warning(f"Plot job failed: {e}")
                self.jobs.remove(job)
        if self._ticks == 400:   # 20 seconds after the server started: finish what a restart interrupted
            self.recover()
        if self._ticks % 10 == 0:
            self.draw_highlights()
        if self._ticks % 20 == 0:
            self.entering_messages()

    def cmd(self, line, plot):
        server = self.plugin.server
        return server.dispatch_command(server.command_sender, f"execute in {dim_cmd(plot['dim'])} run {line}")

    def tiles(self, plot):
        """The saved pieces of the plot's starting land. Upgraded plots keep their original pieces (named from the
        original corner) plus the strips added by each upgrade (in plot["extra_tiles"])."""
        o = plot.get("orig") or plot
        for x in range(o["x1"], o["x2"] + 1, TILE):
            for z in range(o["z1"], o["z2"] + 1, TILE):
                yield f"gsmp_plot_{plot['id']}_{x - o['x1']}_{z - o['z1']}", x, z, min(x + TILE - 1, o["x2"]), min(z + TILE - 1, o["z2"])

    def edges_loaded(self, plot):
        from endstone_galaxylink.safety import area_loaded
        try:
            return area_loaded(self.plugin.server.level.get_dimension(plot["dim"]), plot["x1"], plot["z1"], plot["x2"], plot["z2"], max_age=0)
        except Exception:
            return False

    def _wait_loaded(self, plot, tries=30):
        """(job helper) Waits up to tries x 1 second for the plot's chunks to load. Yields tick counts."""
        for _ in range(tries):
            if self.edges_loaded(plot):
                return
            yield 20

    def capture_edges(self, plot):
        """Remembers the blocks on the plot's edge (they're painted white while it's free, and put back when claimed)."""
        if plot.get("kind") == "area" or not self.edges_loaded(plot):
            return   # areas have no white edge; never read unloaded chunks
        edges = []
        for b in self.edge_blocks(plot):
            d = b.data
            edges.append((d.type, dict(d.block_states)))
        plot["edges"] = edges

    def _keep_loaded(self, plot, on):
        name = f"gsmp_plot_{plot['id']}"
        try:
            if on:
                ok = self.cmd(f"tickingarea add {plot['x1']} 0 {plot['z1']} {plot['x2']} 0 {plot['z2']} {name} true", plot)
                if not ok:
                    self.plugin.logger.warning(f"Couldn't keep {self.label(plot)} loaded (too big for a ticking area?). Only loaded parts are changed.")
            else:
                self.cmd(f"tickingarea remove {name}", plot)
        except Exception:
            pass

    def edge_blocks(self, plot):
        """The blocks on the plot's edge (only the edge, in the same order as always: saved edges depend on it)."""
        dim = self.plugin.server.level.get_dimension(plot["dim"])
        y = plot["y0"]
        x1, x2, z1, z2 = plot["x1"], plot["x2"], plot["z1"], plot["z2"]
        for x in range(x1, x2 + 1):
            if x in (x1, x2):
                for z in range(z1, z2 + 1):
                    yield dim.get_block_at(x, y, z)
            else:
                yield dim.get_block_at(x, y, z1)
                if z2 != z1:
                    yield dim.get_block_at(x, y, z2)

    def paint_edge(self, plot):
        if not self.edges_loaded(plot):
            return False
        for b in self.edge_blocks(plot):
            b.set_type("minecraft:white_concrete")
        return True

    def restore_edge(self, plot):
        if not self.edges_loaded(plot):
            self.run(self._job_restore_edge(plot["id"]))   # later, once it's loaded
            return
        server = self.plugin.server
        for b, (t, states) in zip(self.edge_blocks(plot), plot.get("edges") or []):
            try:
                b.set_data(server.create_block_data(t, states))
            except Exception:
                b.set_type(t)

    def _job_restore_edge(self, pid):
        plot = self.plots.get(pid)
        if not plot:
            return
        self._keep_loaded(plot, True)
        try:
            yield 40
            yield from self._wait_loaded(plot, 60)
            if self.edges_loaded(plot) and plot.get("owner"):
                self.restore_edge(plot)
        finally:
            self._keep_loaded(plot, False)

    def _job_create(self, pid, admin_uid):
        plot = self.plots[pid]
        self._keep_loaded(plot, True)
        try:
            yield 60
            for name, ax, az, bx, bz in self.tiles(plot):
                self.cmd(f"structure save {name} {ax} {plot['bottom']} {az} {bx} {plot['top']} {bz} false disk true", plot)
                yield 4   # one 64 x 64 piece per few ticks: a tall piece is over a million blocks, and all of them in one tick would freeze the server
            yield 5
            if plot["kind"] == "plot":
                yield from self._wait_loaded(plot)
                self.capture_edges(plot)
                self.paint_edge(plot)
            plot["status"] = "ready"
            self.save(pid)
        finally:
            self._keep_loaded(plot, False)
        admin = self.plugin.server.get_player(admin_uid) if admin_uid else None
        if admin:
            if plot["kind"] == "plot":
                admin.send_message(f"§a{self.label(plot)} is ready to claim! §7The white concrete edge shows it's available.")
            else:
                admin.send_message(f"§aProtected area §f{self.label(plot)}§a saved.")

    def _job_reset(self, pid, then_paint=True):
        plot = self.plots[pid]
        plot["status"] = "resetting"
        self.save(pid)
        self._keep_loaded(plot, True)
        try:
            yield 60
            for name, ax, az, bx, bz in self.tiles(plot):
                self.cmd(f"structure load {name} {ax} {plot['bottom']} {az} 0_degrees none false true", plot)
                yield 4   # one piece per few ticks (see _job_create)
            for t in plot.get("extra_tiles") or []:   # strips added by plot upgrades
                self.cmd(f"structure load {t['name']} {t['x']} {t['y']} {t['z']} 0_degrees none false true", plot)
                yield 4
            yield 10
            if plot["kind"] == "plot":
                yield from self._wait_loaded(plot)
                if plot.get("orig"):
                    self.capture_edges(plot)   # the edge moved when the plot was upgraded
                if then_paint:
                    self.paint_edge(plot)
        finally:
            plot["status"] = "ready"
            self.save(pid)
            self._keep_loaded(plot, False)

    def _job_keep(self, pid, admin_uid):
        """Unclaimed with the builds kept: save what's there now as the plot's starting point, then open it up."""
        plot = self.plots[pid]
        self._keep_loaded(plot, True)
        try:
            yield from self._job_keep_steps(pid, plot, admin_uid)
        finally:
            self._keep_loaded(plot, False)

    def _job_keep_steps(self, pid, plot, admin_uid):
        yield 60
        yield from self._wait_loaded(plot)
        if plot.get("orig"):   # upgraded: the whole plot as it is now becomes the new starting land
            for t in plot.get("extra_tiles") or []:
                self.cmd(f"structure delete {t['name']}", plot)
            for name, *_ in self.tiles(plot):
                self.cmd(f"structure delete {name}", plot)
            plot.pop("orig", None)
            plot["extra_tiles"] = []
            self.capture_edges(plot)
        if plot["kind"] == "plot":
            self.paint_edge(plot)
        yield 2
        for name, ax, az, bx, bz in self.tiles(plot):
            self.cmd(f"structure save {name} {ax} {plot['bottom']} {az} {bx} {plot['top']} {bz} false disk true", plot)
            yield 4   # one piece per few ticks (see _job_create)
        yield 10
        plot["status"] = "ready"
        self.save(pid)
        admin = self.plugin.server.get_player(admin_uid)
        if admin:
            admin.send_message(f"§a{self.label(plot)} is ready to claim, builds included.")

    def _job_delete(self, pid):
        plot = self.plots[pid]
        self._keep_loaded(plot, True)
        try:
            yield 40
            if plot["kind"] == "plot" and not plot.get("owner"):
                yield from self._wait_loaded(plot)
                if self.edges_loaded(plot):
                    self.restore_edge(plot)
            for name, *_ in self.tiles(plot):
                self.cmd(f"structure delete {name}", plot)
            for t in plot.get("extra_tiles") or []:
                self.cmd(f"structure delete {t['name']}", plot)
        finally:
            self._keep_loaded(plot, False)   # also when something above fails: a ticking area left behind stays in the world for good
        self.plots.pop(pid, None)
        self._index = None
        self.db.execute("DELETE FROM plots WHERE id = ?", (pid,))
        self.db.commit()

    # ---------- claiming ----------
    def try_claim(self, player, block):
        plot = self.at_block(block)
        if plot is None or plot["kind"] == "area":
            player.send_message("§cYou can't claim here. §7Find a plot with a white concrete edge and right-click inside it.")
            return
        if plot.get("owner") == str(player.xuid):
            player.send_message("§eThis is already your plot. §7Use your Plot Manager (clock) to manage it.")
            return
        if plot.get("owner"):
            player.send_message("§cThis plot is already claimed.")
            return
        if plot.get("status") != "ready":
            player.send_message("§eThis plot is being reset. Try again in a minute.")
            return
        plans = getattr(self.plugin, "plans", None)
        level = PLAN_LEVEL.get(plans.plan_key(player) if plans else "free", 0)
        need = {"all": 0, "plus": 1, "pro": 2}[plot.get("claim", "all")]
        if level < need and not player.is_op:
            player.send_message(f"§cOnly {'Galaxy+ and Pro+' if need == 1 else 'Galaxy Pro+'} players can claim this plot. §7galaxymc.us/store")
            return
        shop = bool(plot.get("shop"))
        have, limit = len(self.owned(player.xuid, shop)), self.allowance(player, shop)
        word = self.kind_word(plot)
        if have >= limit and not player.is_op:
            player.send_message(f"§cYou already have {have} {word}{'s' if have != 1 else ''}, your limit. "
                                + ("§7Galaxy+ and Pro+ get more shop plots (galaxymc.us/store)." if shop else
                                   "§7Get more with an extra plot or Galaxy+/Pro+ (galaxymc.us/store)."))
            return
        w, l = plot["x2"] - plot["x1"] + 1, plot["z2"] - plot["z1"] + 1
        form = ActionForm(title=ui.title(f"Claim {self.label(plot)}?", "build"),
                          content=ui.page([
                              ui.intro("It becomes yours: only you and the players you add can build here."),
                              ui.kv("Size", f"{w} x {l} blocks", 8) + "\n" + ui.kv("Height", f"{plot['top'] - plot['y0']} up from the ground", 8)
                              + "\n" + ui.kv(f"Your {word}s", f"{have}/{limit}", 8),
                              ("§6This is a shop plot.§r §7Put shop chests here to sell to other players (sneak + tap a chest)." if shop else ""),
                              "§8Your shovel breaks when you claim.",
                          ]))
        form.add_button(ui.button(f"Claim this {word}", "Make it yours", "§2"), icon="textures/ui/gsmp_mi_check", on_click=lambda p: self.claim(p, plot["id"]))
        ui.close(form, "Not now")
        player.send_form(form)

    def claim(self, player, pid):
        plot = self.plots.get(pid)
        if not plot or plot.get("owner") or plot.get("status") != "ready":
            player.send_message("§cThis plot is already claimed.")
            return
        if not self.room(player, bool(plot.get("shop"))) and not player.is_op:
            player.send_message(f"§cYou've reached your {self.kind_word(plot)} limit.")
            return
        if not self.take_tool(player, "shovel"):
            player.send_message("§cYou need a Plot Claiming Shovel to claim a plot.")
            return
        plot.update({"owner": str(player.xuid), "owner_name": player.name, "members": {}, "claimed_at": time.time(), "public": False})
        self.save(pid)
        self.restore_edge(plot)
        player.send_message(f"§a§lYou claimed {self.label(plot)}! §r§7Your shovel broke. Use your §aPlot Manager§7 (clock) to manage it.")
        if plot.get("shop"):
            player.send_message("§6Shop tip: §7sneak + tap a chest in your shop plot to make it a shop chest. "
                                "Name your shop and place its sign with the Plot Manager.")
        if not self.has_tool(player, "manager"):
            self.give_tool(player, "manager")
        if self.room(player, False) or self.room(player, True):
            self.give_tool(player, "shovel")
            player.send_message("§7You can claim another plot or shop plot, so you got a new shovel.")

    # ---------- the Plot Manager ----------
    def open_manager(self, player):
        mine = self.owned(player.xuid)
        if not mine:
            player.send_message("§eYou don't have a plot yet. §7Claim one with a Plot Claiming Shovel (/plot shovel).")
            return
        if len(mine) == 1:
            return self.manage(player, mine[0]["id"])
        form = ActionForm(title=ui.title("Your plots", "build"), content=ui.intro("Choose a plot to manage."))
        for p in mine:
            form.add_button(ui.button(self.label(p), f"{p['x2'] - p['x1'] + 1}x{p['z2'] - p['z1'] + 1} · {len(p.get('members') or {})} members"),
                            icon="textures/ui/gsmp_mi_map", on_click=lambda pl, pid=p["id"]: self.manage(pl, pid))
        ui.close(form)
        player.send_form(form)

    def manage(self, player, pid):
        plot = self.plots.get(pid)
        if not plot or plot.get("owner") != str(player.xuid):
            return
        members = plot.get("members") or {}
        lit = str(player.unique_id) in self.highlight
        center = ((plot["x1"] + plot["x2"]) // 2, plot["y0"] + 1, (plot["z1"] + plot["z2"]) // 2)
        names = ', '.join(m['name'] for m in members.values())
        content = ui.page([
            ui.intro(f"{self.label(plot)} · {plot['dim']} {center[0]}, {center[2]}"),
            ui.kv("Size", f"{plot['x2'] - plot['x1'] + 1} x {plot['z2'] - plot['z1'] + 1}", 8) + "\n"
            + ui.kv("Members", ui.clip(names, 40) if names else "none", 8),
        ])
        form = ActionForm(title=ui.title("Plot Manager", "build"), content=content)
        form.add_button(ui.button("Members", f"{len(members)} added · Builders and Visitors"), icon="textures/ui/gsmp_mi_users",
                        on_click=lambda p: self.members_menu(p, pid))
        form.add_button(ui.button(f"Highlight: {'§aOn' if lit else '§cOff'}", "Show the border around your plot"),
                        icon="textures/ui/gsmp_mi_map", on_click=lambda p: self.toggle_highlight(p, pid))
        form.add_button(ui.button("Teleport to plot", "Go to the middle of your plot"), icon="textures/ui/gsmp_mi_games",
                        on_click=lambda p: self.plugin.teleports.go(p, lambda: {"dim": plot["dim"], "x": center[0] + 0.5, "y": center[1], "z": center[2] + 0.5}, self.label(plot))
                        if getattr(self.plugin, "teleports", None) else None)
        if plot.get("shop"):
            form.add_button(ui.button("Shop name and sign", "Name your shop, sign where you stand", "§6"), icon="textures/ui/gsmp_mi_store",
                            on_click=lambda p: self.shop_sign_form(p, pid))
        pp = getattr(self.plugin, "plotplus", None)
        if pp is not None:
            form.add_button(ui.button("Upgrade plot", "Make it wider, longer or taller"), icon="textures/ui/gsmp_mi_up", on_click=lambda p: pp.upgrade_menu(p, pid))
            form.add_button(ui.button("Sell or rent", "List it in the Marketplace"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: pp.listing_menu(p, pid))
        form.add_button(ui.button("Unclaim plot", "Deletes everything and frees it", "§c"), icon="textures/ui/gsmp_mi_trash",
                        on_click=lambda p: self.confirm_unclaim(p, pid))
        ui.close(form)
        player.send_form(form)

    def _owns(self, player, pid):
        """Still this player's plot? (forms stay open, and the plot may have been sold or unclaimed meanwhile)"""
        plot = self.plots.get(pid)
        return bool(plot) and plot.get("owner") == str(player.xuid)

    def shop_sign_form(self, player, pid):
        plot = self.plots.get(pid)
        if not plot or plot.get("owner") != str(player.xuid):
            return

        def submit(p, data):
            if not self._owns(p, pid):
                return p.send_message("§cThat isn't your plot any more.")
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = " ".join(str(v[0]).split())[:24]
            f = getattr(self.plugin, "chatfilter", None)
            if name and f and f.bad_spans(name):
                return p.send_message("§cPlease pick a different shop name.")
            plot["shop_name"] = name or None
            plot["sign_prices"] = bool(v[2]) if len(v) > 2 else plot.get("sign_prices", True)
            self.save(pid)
            here = self.at_player(p)
            ft = getattr(self.plugin, "floating", None)
            if ft:
                if v[1] and here and here["id"] == pid:
                    l = p.location
                    plot["sign"] = [round(l.x, 2), round(l.y + 1.6, 2), round(l.z, 2)]
                    self.save(pid)
                if plot.get("sign"):
                    x, y, z = plot["sign"]
                    ft.set(f"shopsign:{pid}", plot["dim"], x, y, z, self.shop_sign_text(plot))
                elif v[1]:
                    p.send_message("§cStand inside your shop plot to place the sign.")
            p.send_message(f"§aSaved. §7Your shop is called §f{self.label(plot)}§7.")
        player.send_form(ModalForm(title=ui.title("Shop name and sign", "build"), controls=[
            TextInput("Shop name (shown to shoppers)", "e.g. Steve's Diamonds", plot.get("shop_name") or ""),
            Toggle("Put the floating sign where I'm standing", not plot.get("sign")),
            Toggle("Show live prices on the sign (updates by itself)", plot.get("sign_prices", True)),
        ], submit_button="Save", on_submit=submit))

    SIGN_ROWS = 6     # items listed on a shop sign

    def shop_sign_text(self, plot):
        head = f"§6§l{self.label(plot)}\n§r§7by {plot.get('owner_name') or '?'} · tap a chest to shop"
        if not plot.get("sign_prices", True):
            return head
        sc = getattr(self.plugin, "shopchests", None)
        rows = sorted((s for s in (sc.shops.values() if sc else []) if s.get("plot") == plot["id"] and s.get("mode") == "sell"),
                      key=lambda s: (s["stock"] < s["amount"], sc.item_name(s).lower()))
        if not rows:
            return head
        lines = [f"§f{sc.item_name(s)} §7{s['amount']}x §a{money.exact(s['price'])}" if s["stock"] >= s["amount"]
                 else f"§7{sc.item_name(s)} §c(sold out)" for s in rows[:self.SIGN_ROWS]]
        if len(rows) > self.SIGN_ROWS:
            lines.append(f"§8+{len(rows) - self.SIGN_ROWS} more")
        return head + "\n" + "\n".join(lines)

    def refresh_shop_sign(self, pid):
        """Shop chest prices or stock changed: the plot's floating sign shows the new prices."""
        plot = self.plots.get(pid)
        ft = getattr(self.plugin, "floating", None)
        if not plot or not ft or not plot.get("sign"):
            return
        x, y, z = plot["sign"]
        ft.set(f"shopsign:{pid}", plot["dim"], x, y, z, self.shop_sign_text(plot))

    def toggle_highlight(self, player, pid):
        key = str(player.unique_id)
        if key in self.highlight:
            self.highlight.discard(key)
            player.send_message("§7Plot highlight off.")
        else:
            self.highlight.add(key)
            player.send_message("§aPlot highlight on. §7Your plot's border shows like a world border.")
        self.manage(player, pid)

    def members_menu(self, player, pid):
        plot = self.plots[pid]
        members = plot.get("members") or {}
        form = ActionForm(title=ui.title("Members", "build"),
                          content=ui.page([ui.intro("Tap a member to change or remove them."),
                                           "§fBuilders§7 can build, break and open chests.\n§fVisitors§7 can use doors, buttons and chests."]))
        form.add_button(ui.button("Add a player", "Builder or Visitor", "§2"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.add_member_form(p, pid))
        for key, m in sorted(members.items()):
            form.add_button(ui.button(m['name'], m['role'].title()), on_click=lambda p, key=key: self.member_form(p, pid, key))
        ui.back(form, lambda p: self.manage(p, pid))
        player.send_form(form)

    def add_member_form(self, player, pid):
        def submit(p, data):
            if not self._owns(p, pid):
                return p.send_message("§cThat isn't your plot any more.")
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = " ".join(str(v[0]).split())[:32].lstrip("@")
            if not name:
                return self.members_menu(p, pid)
            if name.lower() == p.name.lower():
                p.send_message("§cThat's you!")
                return self.members_menu(p, pid)
            plot = self.plots[pid]
            plot.setdefault("members", {})[name.lower()] = {"name": name, "role": "builder" if int(v[1]) == 0 else "visitor"}
            self.save(pid)
            p.send_message(f"§aAdded {name} as a {'Builder' if int(v[1]) == 0 else 'Visitor'}. §7Gamertags must match exactly.")
            self.members_menu(p, pid)
        player.send_form(ModalForm(title=ui.title("Add a player", "build"), controls=[
            TextInput("Gamertag", "e.g. Steve", ""),
            Dropdown("Can", ["Builder: build, break and open chests", "Visitor: use doors, buttons and chests"], 0),
        ], submit_button="Add", on_submit=submit))

    def member_form(self, player, pid, key):
        plot = self.plots[pid]
        m = plot["members"][key]
        form = ActionForm(title=ui.title(m["name"], "build"), content=ui.intro(f"{m['name']} is a {m['role'].title()} on this plot."))
        other = "visitor" if m["role"] == "builder" else "builder"

        def set_role(p):
            if not self._owns(p, pid):
                return p.send_message("§cThat isn't your plot any more.")
            m["role"] = other
            self.save(pid)
            self.members_menu(p, pid)

        def remove(p):
            if not self._owns(p, pid):
                return p.send_message("§cThat isn't your plot any more.")
            plot["members"].pop(key, None)
            self.save(pid)
            p.send_message(f"§7Removed {m['name']}.")
            self.members_menu(p, pid)
        form.add_button(ui.button(f"Make {other.title()}", "Change what they can do"), on_click=set_role)
        form.add_button(ui.button("Remove from plot", "They lose access", "§c"), icon="textures/ui/gsmp_mi_trash", on_click=remove)
        ui.back(form, lambda p: self.members_menu(p, pid))
        player.send_form(form)

    def confirm_unclaim(self, player, pid):
        plot = self.plots[pid]
        form = ActionForm(title=ui.title(f"Unclaim {self.label(plot)}?", "play"),
                          content=ui.page([ui.intro("§cEverything in this plot will be deleted§7 and it goes back to how it was."),
                                           "§7This can't be undone. Take your items out first!"]))
        form.add_button(ui.button("Yes, unclaim it", "Deletes everything inside", "§c"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p: self.unclaim(p, pid))
        form.add_button(ui.button("No, keep my plot", "Go back"), icon=ui.BACK_ICON, on_click=lambda p: self.manage(p, pid))
        player.send_form(form)

    def unclaim(self, player, pid, by_admin=False, keep=False):
        plot = self.plots.get(pid)
        if not plot:
            return
        if not by_admin:
            if plot.get("owner") != str(player.xuid):
                return player.send_message("§cThat isn't your plot any more.")
            if plot.get("rental"):
                return player.send_message("§cThis plot is rented out right now. You can unclaim it when the rental ends.")
        owner = plot.get("owner")
        el = getattr(self.plugin, "elevators", None)
        if el:
            el.remove_in_plot(plot)
        if plot.get("shop"):
            sc = getattr(self.plugin, "shopchests", None)
            if sc:
                sc.close_plot(pid, owner)
            ft = getattr(self.plugin, "floating", None)
            if ft:
                ft.remove(f"shopsign:{pid}")
            plot.pop("shop_name", None)
            plot.pop("sign", None)
        # "resetting" right away, so nobody can claim it before the reset (or the new snapshot) has finished.
        plot.update({"owner": None, "owner_name": None, "members": {}, "status": "resetting", "public": False, "listing": None, "rental": None})
        self.save(pid)
        pp = getattr(self.plugin, "plotplus", None)
        if pp is not None:
            pp.push()
        if keep:
            self.run(self._job_keep(pid, player.unique_id))
            player.send_message(f"§a{self.label(plot)} unclaimed. §7The builds stay and it will be available to claim in a moment.")
            return
        self.run(self._job_reset(pid))
        if by_admin:
            player.send_message(f"§a{self.label(plot)} is being reset and will be available again.")
            return
        player.send_message(f"§a{self.label(plot)} unclaimed. §7It's being reset and will be available for someone else.")
        if owner == str(player.xuid):
            if not self.owned(player.xuid):
                self.take_tool(player, "manager", every=True)
                self.highlight.discard(str(player.unique_id))
            if not self.has_tool(player, "shovel"):
                self.give_tool(player, "shovel")
                player.send_message("§7You got your Plot Claiming Shovel back.")

    # ---------- admin: editing ----------
    def admin_menu(self, player, pid):
        plot = self.plots[pid]
        owner = plot.get("owner_name") or "nobody"
        info = (f"§l{self.label(plot)}§r ({'Protected area' if plot['kind'] == 'area' else 'Shop plot' if plot.get('shop') else 'Plot'})\n"
                f"{plot['x2'] - plot['x1'] + 1} x {plot['z2'] - plot['z1'] + 1}, height {plot['top'] - plot['y0']}, status {plot.get('status')}\n")
        if plot["kind"] == "plot":
            info += f"Owner: {owner} · Claim: {dict(CLAIM_LEVELS)[plot.get('claim', 'all')]}"
        else:
            on = [label for key, label in AREA_FLAGS if (plot.get('flags') or {}).get(key)]
            info += "Allowed: " + ("; ".join(on) if on else "nothing (fully protected)")
            if plot.get("bypass_names"):
                info += "\nBypass list: " + ", ".join(plot["bypass_names"])
        form = ActionForm(title=ui.title("Edit plot", "build"), content=info)
        form.add_button("§lSettings", on_click=lambda p: self.admin_settings(p, pid))
        if plot.get("owner"):
            form.add_button("§lUnclaim and reset", on_click=lambda p: self.unclaim(p, pid, by_admin=True))
            form.add_button("§lUnclaim and keep builds", on_click=lambda p: self.confirm_keep(p, pid))
        form.add_button("§c§lDelete this plot", on_click=lambda p: self.admin_delete(p, pid))
        ui.close(form)
        player.send_form(form)

    def confirm_keep(self, player, pid):
        plot = self.plots[pid]
        form = ActionForm(title=ui.title(f"Unclaim {self.label(plot)}?", "build"),
                          content=f"{plot.get('owner_name') or 'The owner'} loses the plot, but §lnothing is deleted§r.\n\n"
                                  "The builds become this plot's new starting point: anyone can claim it with the builds "
                                  "included, and a later reset goes back to the builds as they are now."
                                  + ("\n\n§7Its shop chests close and their stock goes back to the owner." if plot.get("shop") else ""))
        form.add_button("§2§lUnclaim and keep builds", on_click=lambda p: self.unclaim(p, pid, by_admin=True, keep=True))
        ui.back(form, lambda p: self.admin_menu(p, pid))
        player.send_form(form)

    def admin_settings(self, player, pid):
        plot = self.plots[pid]
        controls = [TextInput("Name (protected areas only)", "e.g. Spawn", plot.get("name") or ""),
                    Dropdown("Who can claim it (plots only)", [n for _, n in CLAIM_LEVELS],
                             next((i for i, (k, _) in enumerate(CLAIM_LEVELS) if k == plot.get("claim")), 0))]
        controls += [Toggle(f"Protected area: {label}", bool((plot.get("flags") or {}).get(key))) for key, label in AREA_FLAGS]
        controls.append(TextInput("Bypass list (protected areas only): players who can build and use everything here, "
                                  "separated by commas", "e.g. Steve, Alex Builder",
                                  ", ".join(plot.get("bypass_names") or plot.get("bypass") or [])))

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            if plot["kind"] == "area":
                plot["name"] = str(v[0]).strip()[:32] or plot.get("name")
                plot["flags"] = {key: bool(on) for (key, _), on in zip(AREA_FLAGS, v[2:2 + len(AREA_FLAGS)])}
                names = [" ".join(n.split())[:32] for n in str(v[2 + len(AREA_FLAGS)] or "").split(",")]
                seen = set()
                names = [n for n in names if n and not (n.lower() in seen or seen.add(n.lower()))][:50]  # no duplicates
                plot["bypass_names"] = names               # as typed (shown in the form)
                plot["bypass"] = [n.lower() for n in names]  # what the protection checks
            else:
                plot["claim"] = CLAIM_LEVELS[int(v[1])][0]
            self.save(pid)
            p.send_message("§aSaved.")
        player.send_form(ModalForm(title=ui.title(f"{self.label(plot)} settings", "build"), controls=controls, submit_button="Save", on_submit=submit))

    def admin_delete(self, player, pid):
        plot = self.plots[pid]
        form = ActionForm(title=ui.title(f"Delete {self.label(plot)}?", "build"),
                          content="The plot stops existing. Blocks inside are left as they are" +
                                  (f"; {plot.get('owner_name')} loses it." if plot.get("owner") else "."))
        def delete(p):
            if plot.get("shop"):
                sc = getattr(self.plugin, "shopchests", None)
                if sc:
                    sc.close_plot(pid, plot.get("owner"))
                ft = getattr(self.plugin, "floating", None)
                if ft:
                    ft.remove(f"shopsign:{pid}")
            plot["status"] = "deleting"  # nobody can claim it while it's being deleted
            self.save(pid)
            self.run(self._job_delete(pid))
            p.send_message("§aDeleting the plot...")
        form.add_button("§c§lYes, delete it", on_click=delete)
        form.add_button("Cancel")
        player.send_form(form)

    # ---------- highlight and messages ----------
    def draw_highlights(self):
        for p in self.plugin.server.online_players:
            if str(p.unique_id) not in self.highlight:
                continue
            l = p.location
            for plot in self.owned(p.xuid):
                if plot["dim"] != p.dimension.name:
                    continue
                y0 = math.floor(l.y)
                # every other block, 2 heights, within 16 blocks: still a clear outline, a tenth of the particles
                for i, (x, z) in enumerate(self.border_points(plot, l.x, l.z, 16)):
                    if i % 2:
                        continue
                    for dy in (0, 2):
                        p.spawn_particle("minecraft:blue_flame_particle", x, y0 + dy, z)

    @staticmethod
    def border_points(plot, px, pz, radius):
        """Points every block along the plot's outer edge that are near the player."""
        x1, x2, z1, z2 = plot["x1"], plot["x2"] + 1, plot["z1"], plot["z2"] + 1
        out = []
        for x in range(x1, x2 + 1):
            for z in (z1, z2):
                if abs(x - px) <= radius and abs(z - pz) <= radius:
                    out.append((x, z))
        for z in range(z1 + 1, z2):
            for x in (x1, x2):
                if abs(x - px) <= radius and abs(z - pz) <= radius:
                    out.append((x, z))
        return out

    def entering_messages(self):
        for p in self.plugin.server.online_players:
            key = str(p.unique_id)
            plot = self.at_player(p)
            now = plot["id"] if plot else None
            if self.inside.get(key) != now:
                self.inside[key] = now
                if plot is None:
                    continue
                if plot["kind"] == "area":
                    p.send_message(f"§7Entering §f{self.label(plot)}§7 (protected area)")
                elif plot.get("owner") and plot.get("shop"):
                    if plot["owner"] == str(p.xuid):
                        p.send_message("§7Entering §fyour shop§7.")
                    else:
                        p.send_message(f"§6Entering §f{plot.get('owner_name')}'s§6 shop. §7Tap a shop chest to buy or sell.")
                elif plot.get("owner"):
                    if plot["owner"] == str(p.xuid):
                        p.send_message("§7Entering §fyour plot§7.")
                    else:
                        p.send_message(f"§7Entering §f{plot.get('owner_name')}'s§7 plot.")
                else:
                    p.send_message(f"§7Entering §f{self.label(plot)}§7: §aavailable to claim")

    # ---------- website ----------
    def update_extra(self, extra, extra_shop=None):
        if isinstance(extra, dict):
            self.extra = {str(k): int(v) for k, v in extra.items()}
        if isinstance(extra_shop, dict):
            self.extra_shop = {str(k): int(v) for k, v in extra_shop.items()}

    # ---------- /plot ----------
    def command(self, player, args):
        what = " ".join(args).strip().lower()
        # Operators: /plot shovel <player> or /plot manager <player> gives that player the tool.
        first, _, rest = what.partition(" ")
        if rest and first in ("shovel", "claim", "manager", "clock") and getattr(player, "is_op", True):
            return self.give_to(player, "shovel" if first in ("shovel", "claim") else "manager", rest.strip())
        if what in ("shovel", "claim"):
            if self.has_tool(player, "shovel"):
                player.send_message("§eYou already have a Plot Claiming Shovel.")
            elif not self.room(player, False) and not self.room(player, True):
                player.send_message(f"§cYou have {len(self.owned(player.xuid, False))}/{self.allowance(player)} plots and "
                                    f"{len(self.owned(player.xuid, True))}/{self.allowance(player, True)} shop plots. "
                                    "§7Get more with an extra plot or Galaxy+/Pro+ (galaxymc.us/store).")
            else:
                self.give_tool(player, "shovel")
                player.send_message("§aHere's a Plot Claiming Shovel.")
        elif what in ("manager", "clock"):
            if not self.owned(player.xuid):
                player.send_message("§eYou don't have a plot yet.")
            elif not self.has_tool(player, "manager"):
                self.give_tool(player, "manager")
                player.send_message("§aHere's your Plot Manager.")
        elif what in ("public", "private", "hidden", "nolocation", "hidelocation", "unlisted"):
            self.set_public_cmd(player, "public" if what == "public" else "hidden" if what in ("private", "hidden") else "location")
        elif first in ("upgrade", "sell", "rent", "unlist", "upgradeprice") and getattr(self.plugin, "plotplus", None):
            self.plugin.plotplus.command(player, first, rest)
        elif what == "list" and player.is_op:
            lines = [f"§f#{p['id']} {self.label(p)} §7{p['kind']} ({p['x1']},{p['z1']})-({p['x2']},{p['z2']}) "
                     f"{p.get('owner_name') or 'unclaimed'}" for p in self.plots.values()]
            player.send_message("\n".join(lines) or "§7No plots yet.")
        else:
            self.open_manager(player)

    # ---------- public plots (shown on the website map, with photos and likes) ----------
    def set_public_cmd(self, player, level):
        mine = [p for p in self.owned(player.xuid) if not p.get("shop")]
        here = None
        try:
            loc = player.location
            here = next((p for p in mine if min(p["x1"], p["x2"]) <= loc.x <= max(p["x1"], p["x2"]) + 1
                         and min(p["z1"], p["z2"]) <= loc.z <= max(p["z1"], p["z2"]) + 1), None)
        except Exception:
            pass
        plot = here or (mine[0] if len(mine) == 1 else None)
        if plot is None:
            return player.send_message("§eStand in the plot you want to change." if mine else "§eYou don't have a plot yet.")
        self.set_public(plot, level)
        if level == "public":
            player.send_message(f"§a{self.label(plot)} is now public. §7Players can find it on the map and in the Plot Showcase at "
                                "galaxymc.us/map. Add photos there. §e/plot nolocation§7 hides where it is, §e/plot private§7 hides it all.")
        elif level == "location":
            player.send_message(f"§a{self.label(plot)} shows in the Plot Showcase without its location. §7It's not on the map.")
        else:
            player.send_message(f"§a{self.label(plot)} is now private. §7It shows as \"Plot Hidden\" in the Plot Showcase."),

    def set_public(self, plot, level):
        """level: "public" (on the map and in the showcase), "location" (showcase without where it is), "hidden"."""
        if level is True or level is False:
            level = "public" if level else "hidden"
        level = level if level in ("public", "location", "hidden") else "hidden"
        plot["visibility"] = level
        plot["public"] = level == "public"
        self.save(plot["id"])
        lm = getattr(self.plugin, "livemap", None)
        voice = getattr(self.plugin, "_voice", None)
        if lm is not None and voice is not None:
            try:
                lm.send_markers(voice)  # update the website map right away
            except Exception:
                pass

    def public_from_website(self, msg):
        """The owner flipped the switch on the website map."""
        plot = self.plots.get(msg.get("id")) or self.plots.get(str(msg.get("id"))) or next((p for k, p in self.plots.items() if str(k) == str(msg.get("id"))), None)
        if plot is None or str(plot.get("owner") or "") != str(msg.get("xuid") or "") or plot.get("shop"):
            ans = {"ok": False, "message": "That isn't your plot."}
        else:
            self.set_public(plot, msg.get("visibility") or bool(msg.get("public")))
            ans = {"ok": True}
        voice = getattr(self.plugin, "_voice", None)
        if voice:
            voice.send_json({"type": "answer", "req": msg.get("req"), **ans})

    def give_to(self, sender, kind, name):
        """An operator gives another (online) player a Plot Claiming Shovel or Plot Manager."""
        online = list(self.plugin.server.online_players)
        target = next((p for p in online if p.name.lower() == name), None) or \
            next((p for p in online if p.name.lower().startswith(name)), None)
        tool = "Plot Claiming Shovel" if kind == "shovel" else "Plot Manager"
        if target is None:
            return sender.send_message(f"§c{name} isn't online.")
        if self.has_tool(target, kind):
            return sender.send_message(f"§e{target.name} already has a {tool}.")
        if kind == "manager" and not self.owned(target.xuid):
            return sender.send_message(f"§e{target.name} doesn't have a plot yet.")
        self.give_tool(target, kind)
        target.send_message(f"§aYou got a {tool} from {getattr(sender, 'name', 'staff')}. §7If your inventory was full, it's on the ground at your feet.")
        sender.send_message(f"§aGave {target.name} a {tool}.")

    def give_axe(self, player):
        self.give_tool(player, "axe")
        player.send_message("§6You got the Plot Axe. §7Left-click the ground for point 1, right-click for point 2. "
                            "Sneak + right-click a plot to edit it.")
