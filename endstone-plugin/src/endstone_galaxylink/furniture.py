"""Home Furniture (blocks pack, resource-pack/draw_home_furniture.py): what the pieces do in game.

  Sofa, Armchair  tap to sit down (sneak to stand up). A seat (galaxysmp:seat, an invisible entity) is put there for you
                  and goes away by itself once nobody is on it.
  Bed             two blocks: you place the foot, the head is added behind it (it needs the space, inside the same plot).
                  Tap it to make it your respawn point.
  Fridge          two blocks tall: the top half is added above. Tap it to put food in or take it out (27 stacks). It's
                  shared: everyone who may use it (the owner, roommates and plot members) sees the same food. Breaking the
                  fridge gives its food to whoever broke it.
  Oven            hold raw food and tap the oven: it cooks the whole stack (a second or two, then a few seconds more for
                  big stacks) and gives it back cooked.
  Kitchen Sink    tap with an empty bucket or glass bottle to fill it with water; with an empty hand to wash your hands.
  Flat-screen TV  (galaxysmp:tv, the Store's Modern Blocks) tap it for channels: The Galaxy Gazette, top players,
                  weather and time, and music for everyone in the room.
  Light Switch    tap to turn every Floor Lamp and Ceiling Light nearby on or off (only lights in the same plot, so a
                  switch never reaches the neighbours' apartment). A lamp or ceiling light can also be tapped by itself.
  Doorbell        anyone can ring it: the bell sounds by the door, and everyone who lives there (owner, roommates) hears
                  about it wherever they are. Those at home can tap "Let them in" to open the locks for that visitor.
  Door Lock       put it next to a door (beside it, above or below). While it's locked, only the people who live there
                  (the owner, roommates and Builders) can open doors within a block of it; Visitors and everyone else
                  can't, unless a resident let them in from the doorbell (for a minute). Residents tap it to lock/unlock.
Plot rules run first (plots.py): a tap someone isn't allowed to make never gets here.
"""

import json
import random
import time

from endstone.form import ActionForm

from endstone_galaxylink import money, ui
from endstone_galaxylink.groceries import INGREDIENTS
from endstone_galaxylink.restaurants import FOODS

SOFA, ARMCHAIR, BED, LAMP = "galaxysmp:sofa", "galaxysmp:armchair", "galaxysmp:home_bed", "galaxysmp:floor_lamp"
FRIDGE, OVEN, SINK, TV = "galaxysmp:fridge", "galaxysmp:oven", "galaxysmp:kitchen_sink", "galaxysmp:tv"
SWITCH, CEILING, BELL, LOCK = "galaxysmp:light_switch", "galaxysmp:ceiling_light", "galaxysmp:doorbell", "galaxysmp:door_lock"
LIGHTS = (LAMP, CEILING)
LIT, ON, LOCKED = "galaxysmp:lit", "galaxysmp:on", "galaxysmp:locked"
SWITCH_REACH = (8, 4)       # blocks across and up/down that a light switch reaches (inside its plot)
PASS_SECONDS = 60           # "Let them in" from the doorbell
BELL_WAIT = 5               # seconds between rings of one doorbell
SEATS = {SOFA: 0.25, ARMCHAIR: 0.3}         # how high the seat entity goes in the block
TWO = {BED: "behind", FRIDGE: "above"}      # two-block pieces: where the added half goes
PART, FACING = "galaxysmp:part", "minecraft:cardinal_direction"
STEP = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}
EMPTY = ("minecraft:air", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:snow_layer",
         "minecraft:deadbush", "minecraft:dead_bush", "minecraft:vine")
FRIDGE_SLOTS = 27
COOK = {
    "minecraft:beef": "minecraft:cooked_beef", "minecraft:porkchop": "minecraft:cooked_porkchop",
    "minecraft:chicken": "minecraft:cooked_chicken", "minecraft:mutton": "minecraft:cooked_mutton",
    "minecraft:rabbit": "minecraft:cooked_rabbit", "minecraft:cod": "minecraft:cooked_cod",
    "minecraft:salmon": "minecraft:cooked_salmon", "minecraft:potato": "minecraft:baked_potato",
    "minecraft:kelp": "minecraft:dried_kelp",
}
FOOD = set(COOK) | set(COOK.values()) | {
    "minecraft:apple", "minecraft:golden_apple", "minecraft:enchanted_golden_apple", "minecraft:bread", "minecraft:carrot",
    "minecraft:golden_carrot", "minecraft:beetroot", "minecraft:beetroot_soup", "minecraft:mushroom_stew", "minecraft:rabbit_stew",
    "minecraft:suspicious_stew", "minecraft:melon_slice", "minecraft:sweet_berries", "minecraft:glow_berries", "minecraft:cookie",
    "minecraft:pumpkin_pie", "minecraft:cake", "minecraft:honey_bottle", "minecraft:milk_bucket", "minecraft:potion",
    "minecraft:tropical_fish", "minecraft:pufferfish", "minecraft:chorus_fruit", "minecraft:egg", "minecraft:sugar",
    "minecraft:wheat", "minecraft:pumpkin", "minecraft:melon_block", "minecraft:cocoa_beans", "minecraft:poisonous_potato",
    "minecraft:rotten_flesh", "minecraft:spider_eye", "minecraft:honeycomb", "minecraft:sea_pickle",
} | set(FOODS) | set(INGREDIENTS)
DISCS = ["record.cat", "record.blocks", "record.chirp", "record.far", "record.mall", "record.mellohi", "record.stal",
         "record.strad", "record.ward", "record.wait", "record.otherside", "record.relic", "record.creator", "record.precipice"]
ICON = "textures/ui/gsmp_mi_home"


def states(block):
    try:
        return dict(block.data.block_states)
    except Exception:
        return {}


def other_half(t, st, x, y, z):
    """(x, y, z) of the other half of a two-block piece (from either half)."""
    sign = -1 if st.get(PART) else 1
    if TWO[t] == "above":
        return x, y + sign, z
    dx, dz = STEP.get(st.get(FACING), (0, -1))
    return x - dx * sign, y, z - dz * sign     # the head is behind the bed: away from its front


def key_of(t, st, block):
    """The fridge's storage key: always its bottom half."""
    x, y, z = block.x, block.y, block.z
    if st.get(PART):
        x, y, z = other_half(t, st, x, y, z)
    return f"{block.dimension.name}:{x}:{y}:{z}"


def item_name(item_id):
    return item_id.split(":")[-1].replace("_", " ").title()


def cook_time(n):
    """Ticks to cook a stack of n."""
    return 30 + min(n, 64) * 3


class Furniture:
    def __init__(self, plugin):
        self.plugin = plugin
        self.db = plugin.economy.db
        self.db.execute("CREATE TABLE IF NOT EXISTS fridge_items (key TEXT PRIMARY KEY, items TEXT)")
        self.db.commit()
        self.last = {}
        self.music = {}   # tv key -> sound playing
        self.passes = {}  # (plot id, xuid) -> until when a resident let them in (doorbell)

    def _debounce(self, p, wait=0.4):
        now, k = time.time(), str(p.unique_id)
        if now - self.last.get(k, 0) < wait:
            return False
        self.last[k] = now
        return True

    def _dim(self, name):
        return next((d for d in self.plugin.server.level.dimensions if d.name == name), None)

    def _cmd(self, line):
        from endstone_galaxylink.safety import run_cmd
        return run_cmd(self.plugin, line, quiet=True)

    # ---------- placing and breaking the two-block pieces ----------
    def on_placed(self, event):
        """After a place that the plot rules allowed: add the other half of a Bed or Fridge (or take it back if there's no room)."""
        try:
            b = event.block_replaced
        except Exception:
            b = getattr(event, "block", None)
        if b is None:
            return
        p = event.player
        dim_name, x, y, z, uid = b.dimension.name, b.x, b.y, b.z, p.unique_id
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self._finish(dim_name, x, y, z, uid), delay=2)

    def _finish(self, dim_name, x, y, z, uid):
        try:
            d = self._dim(dim_name)
            if d is None:
                return
            b = d.get_block_at(x, y, z)
            t = str(b.type)
            if t not in TWO:
                return
            st = states(b)
            if st.get(PART):
                return
            ox, oy, oz = other_half(t, st, x, y, z)
            o = d.get_block_at(ox, oy, oz)
            player = self.plugin.server.get_player(uid)
            plots = self.plugin.plots
            room = str(o.type) in EMPTY
            allowed = player is None or plots.may_build(player, plots.at(dim_name, ox, oy, oz))
            if not (room and allowed):
                b.set_type("minecraft:air")
                name = "Bed" if t == BED else "Fridge"
                if player is not None:
                    money.give(player, money.make_stacks(t, 1))
                    where = "behind it" if t == BED else "above it"
                    player.send_message(f"§cThe {name} is two blocks {'long' if t == BED else 'tall'}: it needs free space {where}"
                                        + ("." if room else " inside the same plot."))
                return
            st[PART] = True
            o.set_data(self.plugin.server.create_block_data(t, st))
        except Exception as e:
            self.plugin.logger.warning(f"furniture: couldn't add the other half: {e}")

    def on_break(self, event):
        """After the break is allowed: the other half goes too, and a fridge's food goes to whoever broke it."""
        b = event.block
        t = str(b.type)
        if t not in TWO:
            return
        st = states(b)
        if t == FRIDGE:
            items = self.fridge_items(key_of(t, st, b))
            if items:
                self.save_fridge(key_of(t, st, b), [])
                money.give(event.player, [money.rebuild(s) for s in items])
                event.player.send_message(f"§7The fridge's food ({len(items)} stack{'s' if len(items) != 1 else ''}) went to your inventory.")
        x, y, z = other_half(t, st, b.x, b.y, b.z)
        dim_name = b.dimension.name

        def clear():
            d = self._dim(dim_name)
            if d is None:
                return
            o = d.get_block_at(x, y, z)
            if str(o.type) == t:
                o.set_type("minecraft:air", False)
        self.plugin.server.scheduler.run_task(self.plugin, clear, delay=1)

    # ---------- tapping ----------
    def on_interact(self, event):
        """Runs after the plot rules: a cancelled tap (no permission) does nothing."""
        from endstone.event import PlayerInteractEvent
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        if not getattr(event, "has_block", False):
            return False
        b = event.block
        t = str(b.type)
        if t not in (SOFA, ARMCHAIR, BED, FRIDGE, OVEN, SINK, TV, SWITCH, BELL, LOCK) + LIGHTS:
            return False
        p = event.player
        if p.is_sneaking and t not in (FRIDGE, TV, SWITCH, BELL, LOCK) + LIGHTS:
            return False   # sneak + tap: place a block against it like normal
        event.is_cancelled = True
        if not self._debounce(p):
            return True
        try:
            if t in SEATS:
                self.sit(p, b, SEATS[t])
            elif t == BED:
                self.bed(p, b)
            elif t == FRIDGE:
                self.fridge_menu(p, key_of(t, states(b), b))
            elif t == OVEN:
                self.cook(p, b)
            elif t == SINK:
                self.sink(p, b)
            elif t == TV:
                self.tv_menu(p, b)
            elif t == SWITCH:
                self.flip_switch(p, b)
            elif t in LIGHTS:
                self.set_state(b, LIT, not states(b).get(LIT, True))
                self._click(p)
            elif t == BELL:
                self.ring(p, b)
            elif t == LOCK:
                self.toggle_lock(p, b)
        except Exception as e:
            self.plugin.logger.warning(f"furniture: {t}: {e}")
        return True

    # ---------- lights ----------
    def set_state(self, b, name, value):
        st = states(b)
        st[name] = bool(value)
        b.set_data(self.plugin.server.create_block_data(str(b.type), st))

    @staticmethod
    def _click(p, pitch=1.6):
        try:
            p.play_sound(p.location, "random.click", 0.5, pitch)
        except Exception:
            pass

    def light_area(self, b, plot):
        """The box a switch reaches: around it, cut to its plot (an apartment's own floors)."""
        r, h = SWITCH_REACH
        box = [b.x - r, b.y - h, b.z - r, b.x + r, b.y + h, b.z + r]
        if plot is not None:
            box = [max(box[0], plot["x1"]), max(box[1], plot.get("bottom", box[1])), max(box[2], plot["z1"]),
                   min(box[3], plot["x2"]), min(box[4], plot["top"]), min(box[5], plot["z2"])]
        return box

    def flip_switch(self, p, b):
        on = not states(b).get(ON, False)
        self.set_state(b, ON, on)
        self._click(p, 1.8 if on else 1.4)
        plots = self.plugin.plots
        plot = plots.at_block(b)
        x1, y1, z1, x2, y2, z2 = self.light_area(b, plot)
        d = b.dimension
        n = 0
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    o = d.get_block_at(x, y, z)
                    if str(o.type) in LIGHTS and plots.at(d.name, x, y, z) is plot:
                        self.set_state(o, LIT, on)
                        n += 1
        if not n:
            p.send_popup("§7No lights nearby. §fPlace Floor Lamps or Ceiling Lights in this room.")

    # ---------- doorbell ----------
    def ring(self, p, b):
        k = f"{b.dimension.name}:{b.x}:{b.y}:{b.z}"
        now = time.time()
        if now - self.last.get("bell:" + k, 0) < BELL_WAIT:
            return
        self.last["bell:" + k] = now
        self._cmd(f"execute in {self._dim_cmd(b)} run playsound block.bell.hit @a[x={b.x},y={b.y},z={b.z},r=16] {b.x} {b.y} {b.z} 0.8 1.6")
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self._cmd(
            f"execute in {self._dim_cmd(b)} run playsound block.bell.hit @a[x={b.x},y={b.y},z={b.z},r=16] {b.x} {b.y} {b.z} 0.8 1.2"), delay=8)
        plots = self.plugin.plots
        plot = self.lock_plot(b)
        if plot is None or not plot.get("owner"):
            return p.send_popup("§7Ding dong! §8(Nobody lives here.)")
        home = [q for q in plots.residents_online(plot) if str(q.xuid) != str(p.xuid)]
        if not home:
            return p.send_popup("§7Ding dong! §8Nobody seems to be home.")
        p.send_popup("§7Ding dong!")
        for q in home:
            inside = plots.at_player(q) is plot
            q.send_message(f"§e🔔 {p.name} rang the doorbell at {plots.label(plot)}.")
            if inside:
                self.let_in_form(q, p.name, str(p.xuid), plot["id"])

    def let_in_form(self, resident, name, xuid, pid):
        form = ActionForm(title=ui.title("Doorbell", "home"), content=ui.intro(f"{name} is at the door."))
        form.add_button(ui.button("Let them in", f"Opens the door locks for {PASS_SECONDS} seconds", "§2"), icon="textures/ui/gsmp_mi_unlock",
                        on_click=lambda q: self.let_in(q, name, xuid, pid))
        ui.close(form, "Ignore")
        resident.send_form(form)

    def let_in(self, resident, name, xuid, pid):
        self.passes[(pid, xuid)] = time.time() + PASS_SECONDS
        resident.send_message(f"§aLet {name} in. §7They can open your locked doors for {PASS_SECONDS} seconds.")
        guest = next((q for q in self.plugin.server.online_players if str(q.xuid) == xuid), None)
        if guest is not None:
            guest.send_message(f"§a{resident.name} let you in. §7The door is open for you.")

    # ---------- door locks ----------
    def lock_plot(self, b):
        """The plot a Door Lock guards: the one it's in, or (on an outside wall) the one right next to it."""
        plots = self.plugin.plots
        plot = plots.at_block(b)
        if plot is None:
            for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0), (0, -1, 0)):
                plot = plots.at(b.dimension.name, b.x + dx, b.y + dy, b.z + dz)
                if plot is not None:
                    break
        return plot if plot is not None and plot.get("kind") != "area" else None

    def toggle_lock(self, p, b):
        plot = self.lock_plot(b)
        if plot is None or not plot.get("owner"):
            return p.send_message("§7Door locks only work on a plot or apartment that someone owns.")
        if not (p.is_op or self.plugin.plots.role(p, plot) in ("owner", "builder")):
            return p.send_popup("§cOnly the people who live here can lock or unlock this door.")
        locked = not states(b).get(LOCKED, True)
        self.set_state(b, LOCKED, locked)
        self._click(p, 0.8 if locked else 1.6)
        p.send_popup("§cLocked: §7only the people who live here can open the door" if locked else "§aUnlocked")

    def lock_near(self, door):
        """A locked Door Lock within a block of this door (beside it, or by its top or bottom half), or None."""
        d = door.dimension
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for dy in (-2, -1, 0, 1, 2):
                    o = d.get_block_at(door.x + dx, door.y + dy, door.z + dz)
                    if str(o.type) == LOCK and states(o).get(LOCKED, True):
                        return o
        return None

    def may_pass(self, p, plot):
        if p.is_op or plot is None or not plot.get("owner"):
            return True
        if self.plugin.plots.role(p, plot) in ("owner", "builder"):
            return True
        return self.has_pass(p, plot)

    def has_pass(self, p, plot):
        """Let in from the Doorbell, less than a minute ago."""
        return self.passes.get((plot["id"], str(p.xuid)), 0) > time.time()

    def check_lock(self, event):
        """Before doors open (after the plot rules): a locked door stays shut for people who don't live there."""
        from endstone.event import PlayerInteractEvent
        from endstone_galaxylink.plots import DOORS
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        if not getattr(event, "has_block", False):
            return False
        door = event.block
        t = str(door.type).split(":")[-1]
        if not any(k in t for k in DOORS) or "button" in t or "lever" in t:
            return False
        lock = self.lock_near(door)
        if lock is None:
            return False
        p = event.player
        plot = self.plugin.plots.at_block(door) or self.lock_plot(lock)
        if self.may_pass(p, plot):
            return False
        event.is_cancelled = True
        if self._debounce(p, 1.0):
            p.send_popup("§cThis door is locked. §7Ring the doorbell.")
            self._click(p, 0.6)
        return True

    # ---------- sitting ----------
    def sit(self, p, b, height):
        x, y, z = b.x + 0.5, b.y + height, b.z + 0.5
        self._cmd(f"execute in {self._dim_cmd(b)} run summon galaxysmp:seat {x} {y} {z}")
        self._cmd(f'execute in {self._dim_cmd(b)} run ride "{p.name}" start_riding @e[type=galaxysmp:seat,x={x},y={y},z={z},r=0.6,c=1] teleport_rider')
        p.send_popup("§7Sneak to stand up")

    @staticmethod
    def _dim_cmd(b):
        from endstone_galaxylink.plots import dim_cmd
        return dim_cmd(b.dimension.name)

    # ---------- bed ----------
    def bed(self, p, b):
        st = states(b)
        x, y, z = (b.x, b.y, b.z) if not st.get(PART) else other_half(BED, st, b.x, b.y, b.z)
        self._cmd(f'execute in {self._dim_cmd(b)} run spawnpoint "{p.name}" {x} {y} {z}')
        p.send_message("§aRespawn point set. §7You'll come back to this bed when you respawn.")
        try:
            p.play_sound(p.location, "random.pop", 0.6, 0.8)
        except Exception:
            pass

    # ---------- oven ----------
    def cook(self, p, b):
        inv = p.inventory
        stack = inv.item_in_main_hand
        raw = money.item_id(stack) if stack is not None else None
        out = COOK.get(raw)
        if out is None:
            return p.send_message("§7Hold raw food (meat, fish, potatoes or kelp) and tap the oven to cook it.")
        n = stack.amount
        inv.item_in_main_hand = None
        loc = (b.dimension.name, b.x + 0.5, b.y + 1.05, b.z + 0.5)
        p.send_message(f"§6Cooking {n}x {item_name(raw)}... §7({cook_time(n) // 20} seconds)")
        uid = p.unique_id
        try:
            p.play_sound(p.location, "block.furnace.lit", 0.8, 1.0)
        except Exception:
            pass

        def smoke():
            q = self.plugin.server.get_player(uid)
            if q is not None:
                try:
                    q.spawn_particle("minecraft:basic_smoke_particle", loc[1], loc[2], loc[3])
                except Exception:
                    pass

        for k in range(10, cook_time(n), 10):
            self.plugin.server.scheduler.run_task(self.plugin, smoke, delay=k)

        def done():
            q = self.plugin.server.get_player(uid)
            cooked = money.make_stacks(out, n)
            if q is not None:
                money.give(q, cooked)
                q.send_message(f"§aDone: {n}x {item_name(out)}.")
                try:
                    q.play_sound(q.location, "random.orb", 0.6, 1.4)
                except Exception:
                    pass
                return
            d = self._dim(loc[0])   # they left: it waits on top of the oven
            if d is not None:
                from endstone.level import Location
                for s in cooked:
                    try:
                        d.drop_item(Location(d, loc[1], loc[2], loc[3]), s)
                    except Exception:
                        pass
        self.plugin.server.scheduler.run_task(self.plugin, done, delay=cook_time(n))

    # ---------- sink ----------
    def sink(self, p, b):
        inv = p.inventory
        stack = inv.item_in_main_hand
        held = money.item_id(stack) if stack is not None else None
        fill = {"minecraft:bucket": "minecraft:water_bucket", "minecraft:glass_bottle": "minecraft:potion"}.get(held)
        if fill:
            if stack.amount > 1:
                stack.amount -= 1
                inv.item_in_main_hand = stack
            else:
                inv.item_in_main_hand = None
            from endstone.inventory import ItemStack
            money.give(p, ItemStack(fill, 1))
            sound = "bucket.fill_water" if held == "minecraft:bucket" else "bottle.fill"
        else:
            p.send_popup("§bYou washed your hands.")
            sound = "random.splash"
        try:
            p.play_sound(p.location, sound, 0.7, 1.0)
            for k in range(4):
                p.spawn_particle("minecraft:water_splash_particle_manual", b.x + 0.5, b.y + 0.9, b.z + 0.4 + k * 0.05)
        except Exception:
            pass

    # ---------- fridge ----------
    def fridge_items(self, key):
        row = self.db.execute("SELECT items FROM fridge_items WHERE key = ?", (key,)).fetchone()
        try:
            return json.loads(row[0]) if row else []
        except ValueError:
            return []

    def save_fridge(self, key, items):
        if items:
            self.db.execute("INSERT INTO fridge_items (key, items) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET items = excluded.items",
                            (key, json.dumps(items)))
        else:
            self.db.execute("DELETE FROM fridge_items WHERE key = ?", (key,))
        self.db.commit()

    def fridge_menu(self, p, key):
        items = self.fridge_items(key)
        form = ActionForm(title=ui.title("Fridge", "home"), content=ui.page([
            ui.intro(f"{len(items)}/{FRIDGE_SLOTS} shelves used. Everyone who lives here shares this fridge."),
            "§7Hold food and tap §fPut in§7 to store it. Tap something to take it out.",
        ]))
        form.add_button(ui.button("Put in what I'm holding", "Food and drinks", "§2"), icon="textures/ui/gsmp_mi_add",
                        on_click=lambda q: self.put_in(q, key))
        for i, s in enumerate(items):
            form.add_button(ui.button(f"{s.get('amount', 1)}x {item_name(s['id'])}", "Take it out"), icon="textures/ui/gsmp_mi_apple",
                            on_click=lambda q, i=i, s=s: self.take_out(q, key, i, s))
        ui.close(form)
        p.send_form(form)

    def put_in(self, p, key):
        inv = p.inventory
        stack = inv.item_in_main_hand
        if stack is None:
            return p.send_message("§7Hold the food you want to put in the fridge.")
        if money.item_id(stack) not in FOOD:
            return p.send_message("§cOnly food and drinks go in the fridge.")
        items = self.fridge_items(key)
        if len(items) >= FRIDGE_SLOTS:
            return p.send_message("§cThe fridge is full.")
        items.append(money.snapshot(stack))
        inv.item_in_main_hand = None
        self.save_fridge(key, items)
        p.send_message(f"§aPut {stack.amount}x {item_name(money.item_id(stack))} in the fridge.")
        self.fridge_menu(p, key)

    def take_out(self, p, key, i, s):
        items = self.fridge_items(key)
        if i >= len(items) or items[i] != s:   # someone else took it meanwhile
            p.send_message("§7Someone took that already.")
            return self.fridge_menu(p, key)
        items.pop(i)
        self.save_fridge(key, items)
        money.give(p, money.rebuild(s))
        self.fridge_menu(p, key)

    # ---------- TV ----------
    def tv_menu(self, p, b):
        k = f"{b.dimension.name}:{b.x}:{b.y}:{b.z}"
        playing = self.music.get(k)
        form = ActionForm(title=ui.title("TV", "home"), content=ui.intro("Pick a channel."))
        news = getattr(self.plugin, "newspaper", None)
        if news is not None:
            form.add_button(ui.button("News", "Today's Galaxy Gazette"), icon="textures/ui/gsmp_mi_guide", on_click=lambda q: news.open(q))
        form.add_button(ui.button("Top players", "The richest players right now"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda q: self.plugin.economy.open_top(q))
        form.add_button(ui.button("Weather and time", "What it's like outside"), icon="textures/ui/gsmp_mi_calendar",
                        on_click=lambda q: self.weather(q, b))
        form.add_button(ui.button("Music", "Play a song for everyone in the room"), icon="textures/ui/gsmp_mi_music",
                        on_click=lambda q: self.play(q, b, k))
        if playing:
            form.add_button(ui.button("Stop the music", ""), icon="textures/ui/gsmp_mi_mute", on_click=lambda q: self.stop(q, b, k))
        ui.close(form, "Turn off")
        p.send_form(form)

    def weather(self, p, b):
        lines = []
        try:
            t = int(self.plugin.server.level.time) % 24000
            hour = (t // 1000 + 6) % 24
            lines.append(ui.kv("Time", f"{hour:02d}:{int(t % 1000 * 0.06):02d} ({'day' if 0 <= t < 12500 else 'night'})", 8))
        except Exception:
            pass
        try:
            players = len(list(self.plugin.server.online_players))
            lines.append(ui.kv("Online", f"{players} player{'s' if players != 1 else ''}", 8))
        except Exception:
            pass
        lines.append("§7For the forecast, look outside!")
        form = ActionForm(title=ui.title("Weather and time", "home"), content=ui.page(lines))
        ui.back(form, lambda q: self.tv_menu(q, b))
        p.send_form(form)

    def play(self, p, b, k):
        disc = random.choice(DISCS)
        if self.music.get(k):
            self._cmd(f"execute in {self._dim_cmd(b)} run stopsound @a[x={b.x},y={b.y},z={b.z},r=24] {self.music[k]}")
        self.music[k] = disc
        self._cmd(f"execute in {self._dim_cmd(b)} run playsound {disc} @a[x={b.x},y={b.y},z={b.z},r=24] {b.x} {b.y} {b.z} 1 1")
        p.send_message(f"§d♪ Now playing: {disc.split('.')[-1].title()}")

    def stop(self, p, b, k):
        disc = self.music.pop(k, None)
        if disc:
            self._cmd(f"execute in {self._dim_cmd(b)} run stopsound @a[x={b.x},y={b.y},z={b.z},r=24] {disc}")
        p.send_message("§7Music off.")
