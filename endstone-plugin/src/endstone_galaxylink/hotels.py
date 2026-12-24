"""Hotels: rooms by the night, key cards, a front desk and room service.

Blocks and item (resource-pack/draw_hotel.py)
  Front Desk      galaxysmp:hotel_desk. Placed in your own plot and tapped, it opens your hotel. Guests check in here.
  Key Card Lock   galaxysmp:key_card_lock. Goes on the hallway wall next to a room's door. The owner taps it to turn the
                  space behind that door into a room. Its light is green while the room is free and red while it's taken.
  Key Card        galaxysmp:room_key. Guests get one when they check in. Using it opens "Your room". Whoever carries it can
                  open the room (extra cards for friends); it stops working at checkout.

Rooms
  A room is the closed space behind the door next to its Key Card Lock (scan_room): everything reachable without going
  through a wall, plus smaller spaces behind inner doors (a bathroom). Nobody has to mark corners.

Nights and money
  A night is 24 hours from check-in, 1 to MAX_NIGHTS paid ahead. The hotel gets each night's price when that night starts;
  nights that haven't started are held here, and go back to the guest if they check out early or the hotel is gone.
  With a company linked, its bank account gets the money. Taking guests needs that company's Hotel license while staff
  require licenses (Galaxy Business > Licenses). Guests already in their room finish their stay without one.

Who can go where (the plot rules in plots.py ask may_use, then check runs)
  In a hotel's plot anyone can use normal doors, except the doors of rooms. A room opens for its guest, for whoever carries
  its key card, for the owner and the plot's builders, for hotel staff, and for a waiter bringing that room's order.
  Someone inside a room can always get out. Guests can use the furniture and chests in their own room, but not build.

Jobs, by job title in /business > Team
  "Front Desk", "Receptionist", "Concierge", "Manager"   check guests in (and earn the desk's cut of the first night); open rooms
  "Housekeeper", "Housekeeping", "Maid", "Cleaner"       open rooms
  Founders and Co-Founders do both.

Room service is the restaurant in the hotel's own plot (restaurants.py): guests order from their room, and the order
tells the kitchen the room number.
"""

import json
import math
import time
import uuid
from collections import deque

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui

DESK, LOCK, CARD = "galaxysmp:hotel_desk", "galaxysmp:key_card_lock", "galaxysmp:room_key"
TAKEN = "galaxysmp:taken"
CONFIG, SPAWNS = "hotels", "hotel_spawns"
NIGHT = 86400              # seconds in a night
MAX_NIGHTS = 7             # nights paid ahead
MAX_ROOMS = 60             # rooms in one hotel
MAX_STAYS = 3              # rooms one guest can have at a time
MAX_CARDS = 4              # key cards per stay (the guest's own and three for friends)
MAX_PRICE = 1_000_000      # $10,000 a night
MAX_CUT = 25               # % of the first night the front desk can earn
MAX_CELLS = 3000           # blocks of space in one room
HALL_CELLS = 1500          # how much of the hallway is looked at
NEAR = 8                   # blocks: guests the front desk can pick
WARN = 3600                # tell guests this long before checkout
HISTORY = 100
CARD_MARK = "§8key:"
ICON = "textures/ui/gsmp_mi_bed"
KEY_ICON = "textures/ui/gsmp_mi_key"
SIDES = ((1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0), (0, -1, 0))

AIR = ("air", "short_grass", "tall_grass", "fern", "snow_layer", "vine", "water", "flowing_water", "light_block", "structure_void")
# things that stand in a room (not its walls)
THINGS = ("carpet", "torch", "lantern", "candle", "sign", "banner", "chest", "barrel", "shulker_box", "table", "button", "lever",
          "pressure_plate", "flower", "pot", "sapling", "cauldron", "furnace", "smoker", "anvil", "lectern", "jukebox", "hopper",
          "brewing_stand", "ladder", "rail", "redstone_wire", "tripwire", "frame", "bell", "cake", "skull", "head", "chain", "rod",
          "campfire", "grindstone", "stonecutter", "loom", "composter", "bamboo", "azalea", "tulip", "orchid", "rose", "poppy", "dandelion")
# what a guest can use in their room, on top of doors, containers and harmless blocks (plots.py)
GUEST_USE = ("home_bed", "bed", "oven", "kitchen_sink", "light_switch", "floor_lamp", "ceiling_light", "cauldron", "cooking_stove", "pet_bowl",
             "door", "button", "lever")


def short(t):
    return str(getattr(t, "id", t)).split(":")[-1]


def is_door(t):
    s = short(t)
    return "fence_gate" in s or ("door" in s and not any(k in s for k in ("trapdoor", "doorbell", "door_lock")))


def is_bed(t):
    s = short(t)
    return s in ("bed", "home_bed")


def is_open(t):
    """A block that belongs to the space of a room (air, furniture), not to its walls."""
    full, s = str(getattr(t, "id", t)), short(t)
    if is_door(t) or "trapdoor" in s:
        return False
    return s in AIR or s == "bed" or full.startswith("galaxysmp:") or any(k in s for k in THINGS)


def flood(kind, start, limit, inside=None):
    """Everything reachable from start without passing a wall or door: (cells, doors, closed). closed is False when the
    space is bigger than limit or leaves the plot. kind(x, y, z) is the block's type."""
    seen, doors, todo, closed = {start}, set(), deque([start]), True
    while todo:
        x, y, z = todo.popleft()
        for dx, dy, dz in SIDES:
            c = (x + dx, y + dy, z + dz)
            if c in seen or c in doors:
                continue
            t = kind(*c)
            if is_door(t):
                doors.add(c)
            elif is_open(t):
                if inside is not None and not inside(*c):
                    closed = False
                elif len(seen) >= limit:
                    return seen, doors, False
                else:
                    seen.add(c)
                    todo.append(c)
    return seen, doors, closed


def scan_room(kind, lock, inside=None):
    """The room behind the door next to a Key Card Lock in the hallway: (set of cells, None) or (None, why not)."""
    lx, ly, lz = lock
    near = [(lx + dx, ly + dy, lz + dz) for dx in (-1, 0, 1) for dz in (-1, 0, 1) for dy in (0, -1, 1, -2)]
    entry = [c for c in near if is_door(kind(*c))]
    if not entry:
        return None, "Put the Key Card Lock right next to the room's door first."
    hall = flood(kind, lock, HALL_CELLS)[0]

    def beside(door):
        return [(door[0] + dx, door[1], door[2] + dz) for dx, _, dz in SIDES[:4]]
    start = next((c for d in entry for c in beside(d) if c not in hall and is_open(kind(*c))), None)
    if start is None:
        return None, "Couldn't find a room behind that door. Close every gap between the room and the hallway, with the lock on the hallway side."
    cells, doors, closed = flood(kind, start, MAX_CELLS, inside)
    if not closed:
        return None, ("The space behind that door isn't closed, is too big, or leaves your plot. Fill any gaps in its walls and ceiling, "
                      "and check that the lock is on the hallway side.")
    todo, tried = list(doors), set()
    while todo:     # inner doors: a bathroom or closet belongs to the room, the hallway and rooms with their own door to it don't
        d = todo.pop()
        if d in tried:
            continue
        tried.add(d)
        if any(c in hall for c in beside(d)):
            continue
        for c in beside(d):
            if c in cells or not is_open(kind(*c)):
                continue
            more, more_doors, ok = flood(kind, c, MAX_CELLS - len(cells), inside)
            if ok and not any(n in hall for m in more_doors for n in beside(m)):
                cells |= more
                todo += [m for m in more_doors if m not in tried]
    return cells, None


def pack(cells):
    """A set of cells as rows [y, z, first x, last x] (small enough to save)."""
    rows = []
    for y, z, x in sorted((y, z, x) for x, y, z in cells):
        if rows and rows[-1][0] == y and rows[-1][1] == z and rows[-1][3] == x - 1:
            rows[-1][3] = x
        else:
            rows.append([y, z, x, x])
    return rows


def unpack(rows):
    return {(x, y, z) for y, z, a, b in rows for x in range(a, b + 1)}


def size_text(cells):
    xs, zs = [c[0] for c in cells], [c[2] for c in cells]
    return f"{max(xs) - min(xs) + 1} x {max(zs) - min(zs) + 1}"


def jobs_of(entry):
    """{"desk", "keys"} from a player's /api/stocks entry for the hotel's company."""
    if not entry:
        return set()
    role = entry.get("role")
    if role in ("founder", "cofounder"):
        return {"desk", "keys"}
    if role != "employee":
        return set()
    title = str(entry.get("title") or "").lower()
    if any(w in title for w in ("front desk", "reception", "concierge", "manager")):
        return {"desk", "keys"}
    if any(w in title for w in ("housekeep", "maid", "cleaner")):
        return {"keys"}
    return set()


def nights_text(n):
    return f"{n} night{'s' if n != 1 else ''}"


def left_text(until, now=None):
    s = max(0, int(until - (now or time.time())) + 59)      # rounded up to a minute: a new night reads "1d 0h"
    d, h, m = s // 86400, s % 86400 // 3600, s % 3600 // 60
    return f"{d}d {h}h" if d else f"{h}h {m}m" if h else f"{m}m"


def next_number(rooms):
    """The number to suggest for a new room: one more than the last one added (101 for the first)."""
    last = list(rooms)[-1] if rooms else "100"
    return str(int(last) + 1) if last.isdigit() else ""


class Hotels:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.hotels = self.eco.get_config(CONFIG) or {}          # plot id (text) -> hotel
        self.spawns = set(self.eco.get_config(SPAWNS) or [])     # players whose respawn point was a room they have left
        self.cells = {}        # plot id -> {cell: room number}, built when needed
        self.last_tap = {}

    def save(self):
        self.eco.set_config(CONFIG, self.hotels)

    def online(self, xuid):
        return next((q for q in self.plugin.server.online_players if str(q.xuid) == str(xuid)), None)

    def tell(self, xuid, text):
        q = self.online(xuid)
        if q is not None:
            q.send_message(text)

    # ---------- hotels, rooms and stays ----------
    def of_plot(self, plot):
        """The hotel in a plot, or None. A hotel whose plot changed hands closes (guests get unused nights back)."""
        if plot is None:
            return None
        h = self.hotels.get(str(plot["id"]))
        if h is not None and not self.plugin.restaurants.valid(h, plot):
            self.close_down(str(plot["id"]))
            return None
        return h

    def room_cells(self, pid):
        if pid not in self.cells:
            self.cells[pid] = {c: no for no, r in self.hotels[pid]["rooms"].items() for c in unpack(r["cells"])}
        return self.cells[pid]

    def rooms_touching(self, h, cell):
        """Room numbers a block is in, or right beside (a door in the wall)."""
        cells = self.room_cells(h["plot"])
        x, y, z = cell
        return {cells[c] for c in [cell] + [(x + dx, y + dy, z + dz) for dx, dy, dz in SIDES] if c in cells}

    def room_of_player(self, h, p):
        l = p.location
        x, y, z = math.floor(l.x), math.floor(l.y), math.floor(l.z)
        cells = self.room_cells(h["plot"])
        return cells.get((x, y, z)) or cells.get((x, y + 1, z))

    @staticmethod
    def stay(room, now=None):
        """The room's booking while it lasts, or None."""
        b = room.get("booking")
        return b if b and b["until"] > (now or time.time()) else None

    def stays_of(self, xuid):
        return [(h, no, r) for h in self.hotels.values() for no, r in h["rooms"].items() if (self.stay(r) or {}).get("xuid") == str(xuid)]

    def full_access(self, p, plot):
        return bool(p.is_op) or self.plugin.plots.bypasses(p, plot) or (
            plot.get("kind") != "area" and self.plugin.plots.role(p, plot) in ("owner", "builder"))

    def licensed(self, h):
        bank = getattr(self.plugin, "bank", None)
        if bank is None or not getattr(bank, "licenses_required", False):
            return True
        return bool(h.get("company")) and bank.licensed(h["company"], "hotel")

    def taking_guests(self, h):
        return bool(h.get("open")) and self.licensed(h)

    def free_rooms(self, h):
        return [(no, r) for no, r in h["rooms"].items() if not self.stay(r)]

    # ---------- key cards ----------
    def make_card(self, h, no, code):
        from endstone.inventory import ItemStack
        stack = ItemStack(CARD, 1)
        meta = stack.item_meta
        meta.display_name = f"§f§lKey Card§r §7Room {no}"
        meta.lore = [f"§7{h['name']}", "§7Use it to see your room", CARD_MARK + code]
        stack.set_item_meta(meta)
        return stack

    @staticmethod
    def card_code(stack):
        try:
            if stack is None or money.item_id(stack) != CARD:
                return None
            meta = stack.item_meta
            return next((l[len(CARD_MARK):] for l in (meta.lore or []) if l.startswith(CARD_MARK)), "")
        except Exception:
            return None

    def carries(self, p, code):
        inv = p.inventory
        try:
            return any(self.card_code(inv.get_item(i)) == code for i in range(inv.size))
        except Exception:
            return False

    def is_guest(self, p, room):
        b = self.stay(room)
        return b is not None and (b["xuid"] == str(p.xuid) or self.carries(p, b["code"]))

    def by_code(self, code):
        for h in self.hotels.values():
            for no, r in h["rooms"].items():
                b = self.stay(r)
                if b and b["code"] == code:
                    return h, no, r
        return None

    def on_use(self, event):
        """Using a Key Card opens the room's page. Taps on doors, locks and furniture go on as normal. True when handled."""
        from endstone.event import PlayerInteractEvent
        code = self.card_code(event.item)
        if code is None or event.action not in (PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK, PlayerInteractEvent.Action.RIGHT_CLICK_AIR):
            return False
        if event.action == PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK and getattr(event, "has_block", False):
            from endstone_galaxylink.plots import CONTAINERS, DOORS, HARMLESS
            t = short(event.block.type)
            if str(event.block.type).startswith("galaxysmp:") or t in GUEST_USE or any(k in t for k in DOORS + CONTAINERS + HARMLESS):
                return False
        event.is_cancelled = True
        p = event.player
        if not self._debounce(p):
            return True
        hit = self.by_code(code)
        if hit is None:
            ui.say(p, "info", "This key card doesn't work any more: the stay is over.")
            return True
        self.room_page(p, hit[0]["plot"], hit[1])
        return True

    def _debounce(self, p, wait=0.7):
        now, k = time.time(), str(p.unique_id)
        if now - self.last_tap.get(k, 0) < wait:
            return False
        self.last_tap[k] = now
        return True

    # ---------- doors and rooms ----------
    def may_use(self, p, plot, block):
        """Asked by the plot rules when someone who isn't a member taps a block: may they, because this is a hotel?
        Doors are let through here and checked in check()."""
        h = self.of_plot(plot)
        if h is None:
            return False
        if is_door(block.type):
            return True
        return self.room_use(p, h, block)

    def room_use(self, p, h, block):
        from endstone_galaxylink.plots import CONTAINERS, HARMLESS
        t = short(block.type)
        if not (t in GUEST_USE or any(k in t for k in CONTAINERS + HARMLESS + ("door", "button"))):
            return False
        return any(self.is_guest(p, h["rooms"][no]) for no in self.rooms_touching(h, (block.x, block.y, block.z)))

    def check(self, event):
        """After the plot rules. "stop": the tap was refused. "pass": a room door that may open (Door Locks don't matter).
        None: nothing to do with a hotel room."""
        from endstone.event import PlayerInteractEvent
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return None
        block, p = event.block, event.player
        t = block.type
        door, bed = is_door(t), is_bed(t)
        if not self.hotels:
            return None
        from endstone_galaxylink.plots import CONTAINERS
        if not (door or bed or any(k in short(t) for k in CONTAINERS)):
            return None
        plot = self.plugin.plots.at_block(block)
        h = self.of_plot(plot)
        rooms = self.rooms_touching(h, (block.x, block.y, block.z)) if h is not None else set()
        if bed:
            self.slept(p, h, rooms)
            return None
        if not rooms:
            return None
        if door:
            why = self.locked_out(p, plot, h, rooms)
            if why is None:
                return "pass"
            event.is_cancelled = True
            if self._debounce(p, 1.0):
                self.ask_staff(p, h, rooms)
            return "stop"
        # a chest or fridge in a taken room is only for its guests (and the hotel's owner and builders)
        taken = [no for no in rooms if self.stay(h["rooms"][no])]
        if taken and not self.full_access(p, plot) and not any(self.is_guest(p, h["rooms"][no]) for no in taken):
            event.is_cancelled = True
            p.send_popup("§cOnly this room's guest can use that.")
            return "stop"
        return None

    def locked_out(self, p, plot, h, rooms):
        """The first of these rooms that this player may not enter, or None when the door may open."""
        if self.full_access(p, plot):
            return None
        inside = self.room_of_player(h, p)
        for no in sorted(rooms):
            if no == inside or self.is_guest(p, h["rooms"][no]) or self.known_staff(p, h, no):
                continue
            return no
        return None

    def known_staff(self, p, h, no):
        """Hotel staff, or a waiter with an order for this room, going by checks already made (ask_staff makes them)."""
        rest = self.plugin.restaurants
        if h.get("company"):
            hit = rest.checks.get((str(p.xuid), str(h["company"])))
            if hit and "keys" in jobs_of(hit[1]):
                return True
        r = rest.rests.get(h["plot"])
        if r is None or not any(o["plot"] == h["plot"] and o.get("room") == no for o in rest.orders.values()):
            return False
        if r["owner"] == str(p.xuid):
            return True
        from endstone_galaxylink.restaurants import jobs_of as food_jobs
        hit = rest.checks.get((str(p.xuid), str(r.get("company"))))
        return bool(hit and "waiter" in food_jobs(hit[1]))

    def ask_staff(self, p, h, rooms):
        """A locked door: check with the website whether this player works here, then say what they can do."""
        rest = self.plugin.restaurants
        pid = h["plot"]
        companies = {str(c) for c in (h.get("company"), (rest.rests.get(pid) or {}).get("company")) if c}
        now = time.time()
        fresh = [c for c in companies if now - rest.checks.get((str(p.xuid), c), (0, None))[0] >= 300]

        def locked(p2):
            h2 = self.hotels.get(pid)
            names = " and ".join(sorted(rooms))
            if h2 is not None and all(no in h2["rooms"] and self.known_staff(p2, h2, no) for no in rooms):
                return p2.send_popup("§aStaff key: §7tap the door again")
            p2.send_popup(f"§cRoom {names} is locked. §7You need its key card.")
        if not fresh:
            return locked(p)

        def step(p2, entry=None):
            if fresh:
                return rest.entry_for(p2, fresh.pop(), step)
            locked(p2)
        step(p)

    # ---------- beds ----------
    def slept(self, p, h, rooms):
        """Remembers guests who set their respawn point in their room, so it can be taken back when they leave."""
        x, changed = str(p.xuid), False
        for h2 in self.hotels.values():       # the newest bed is the one that counts
            for r in h2["rooms"].values():
                b = r.get("booking")
                if b and x in b.get("beds", []):
                    b["beds"].remove(x)
                    changed = True
        if x in self.spawns:
            self.spawns.discard(x)
            self.eco.set_config(SPAWNS, sorted(self.spawns))
        for no in rooms:
            if self.is_guest(p, h["rooms"][no]):
                h["rooms"][no]["booking"].setdefault("beds", []).append(x)
                changed = True
        if changed:
            self.save()

    # ---------- the blocks ----------
    def on_interact(self, event):
        """Front Desks and Key Card Locks. Runs before the plot rules, so guests can use them. True when handled."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        t = str(event.block.type)
        if t not in (DESK, LOCK):
            return False
        event.is_cancelled = True
        p, b = event.player, event.block
        if self._debounce(p):
            plot = self.plugin.plots.at_block(b)
            (self.tap_desk if t == DESK else self.tap_lock)(p, plot, (b.x, b.y, b.z))
        return True

    def tap_desk(self, p, plot, where=None):
        h = self.of_plot(plot)
        if h is None:
            if self.plugin.restaurants.may_own(p, plot):
                return self.setup(p, plot)
            return ui.say(p, "info", "This Front Desk isn't open yet. The owner of the plot can tap it to open a hotel.")
        self.desk(p, h)

    def desk(self, p, h):
        if h["owner"] == str(p.xuid):
            return self.owner_menu(p, h["plot"])
        if not h.get("company"):
            return self.guest_menu(p, h["plot"])
        self.plugin.restaurants.entry_for(p, h["company"], lambda p2, e: self.staff_menu(p2, h["plot"]) if "desk" in jobs_of(e)
                                          else self.guest_menu(p2, h["plot"]))

    def room_at_lock(self, h, where):
        for no, r in h["rooms"].items():
            if tuple(r["lock"]) == where:
                return no
        return None

    def tap_lock(self, p, plot, where):
        h = self.of_plot(plot)
        mine = plot is not None and self.plugin.restaurants.may_own(p, plot)
        if h is None:
            return ui.say(p, "info", "Place a Front Desk in this plot and tap it first. Then this lock can open a room." if mine
                          else "This Key Card Lock isn't set up yet.")
        no = self.room_at_lock(h, where)
        if no is None:
            return self.add_room(p, plot, h, where) if mine else ui.say(p, "info", "This Key Card Lock isn't set up yet.")
        r = h["rooms"][no]
        self.light(h, r)
        if self.is_guest(p, r):
            return self.room_page(p, h["plot"], no)
        if mine:
            return self.room_admin(p, h["plot"], no)
        if self.stay(r):
            return p.send_popup(f"§fRoom {no} §7is taken")
        if not self.taking_guests(h):
            return p.send_popup(f"§fRoom {no} §7· {h['name']} isn't taking guests right now")
        self.book_form(p, h["plot"], no)

    def light(self, h, r):
        """Puts a lock's light right (red while the room is taken). Skipped while that part of the world isn't loaded."""
        taken = self.stay(r) is not None
        try:
            d = next(d for d in self.plugin.server.level.dimensions if d.name == h["dim"])
            b = d.get_block_at(*r["lock"])
            if str(b.type) != LOCK:
                return
            st = dict(b.data.block_states)
            if bool(st.get(TAKEN)) != taken:
                st[TAKEN] = taken
                b.set_data(self.plugin.server.create_block_data(LOCK, st))
            r["lit"] = taken
        except Exception:
            pass

    # ---------- opening a hotel ----------
    def setup(self, p, plot):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return self.settings_form(p, plot, [])
        from endstone_galaxylink.registers import register_companies
        biz.ask(p, "GET", "/api/stocks", None, lambda p2, data: self.settings_form(p2, plot, register_companies(data, p2.is_op)))

    def settings_form(self, p, plot, companies):
        pid = str(plot["id"])
        h = self.hotels.get(pid) or {}
        names = ["None: just me"] + [f"{c['name']} ({c['ticker']})" for c in companies]
        cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(h.get("company"))), 0)

        def submit(p2, data):
            try:
                v = json.loads(data)
                ci, name, is_open_, cut = int(v[0]), str(v[1]).strip()[:32], bool(v[2]), int(float(str(v[3]).strip() or 0))
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            if not 0 <= cut <= MAX_CUT:
                return ui.say(p2, "bad", f"The front desk's cut is between 0% and {MAX_CUT}%.")
            now_plot = self.plugin.plots.at_player(p2)
            if now_plot is None or str(now_plot["id"]) != pid or not self.plugin.restaurants.may_own(p2, now_plot):
                return ui.say(p2, "bad", "Stand in your hotel's plot to change its settings.")
            c = companies[ci - 1] if ci > 0 else None
            new = pid not in self.hotels
            l = p2.location
            hotel = self.hotels.get(pid) or {"plot": pid, "rooms": {}, "sales": 0, "total": 0, "history": [], "dim": p2.dimension.name,
                                             "lobby": [round(l.x, 1), round(l.y, 1), round(l.z, 1)]}
            hotel.update({"owner": str(p2.xuid), "owner_name": p2.name, "name": name or f"{p2.name}'s Hotel", "open": is_open_, "cut": cut,
                          "company": int(c["id"]) if c else None, "company_name": c["name"] if c else None})
            self.hotels[pid] = hotel
            self.save()
            ui.say(p2, "good", f"{hotel['name']} is " + ("set up. Now add rooms." if new else "saved."))
            self.owner_menu(p2, pid)

        p.send_form(ModalForm(title=ui.app_title("hotels", "Hotel settings", "shop"), controls=[
            Dropdown("Which business runs it? (its bank account gets the money, and it needs a Hotel license)", names, cur),
            TextInput("Name", "Galaxy Hotel", h.get("name") or ""),
            Toggle("Open: new guests can check in", bool(h.get("open", True))),
            TextInput(f"Front desk's cut of a guest's first night, when staff check them in (0-{MAX_CUT}%)", "10", str(h.get("cut", 10))),
        ], submit_button="Save", on_submit=submit))

    def owner_menu(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        total, free = len(h["rooms"]), len(self.free_rooms(h))
        lines = [ui.intro(h["name"] + (f" · {h['company_name']}" if h.get("company_name") else "") + (" · §aOpen" if h.get("open") else " · §cClosed")),
                 "\n".join([ui.kv("Rooms taken", f"{total - free} of {total}"), ui.kv("Nights sold", f"{h.get('sales', 0):,}"),
                            ui.kv("Taken", money.exact(int(h.get("total", 0))))])]
        if not self.licensed(h):
            lines.append("§eGuests can't check in yet: " + (f"{h['company_name']} needs a Hotel license. Apply in /business > your company > Licenses."
                         if h.get("company") else "link the hotel to a company with a Hotel license (Settings)."))
        if not total:
            lines.append("§fAdd a room: §7put a Key Card Lock on the hallway wall next to the room's door, then tap it. "
                         "The space behind the door becomes the room.")
        form = ActionForm(title=ui.app_title("hotels", "Your hotel", "shop"), content=ui.page(lines))
        form.add_button(ui.button("Rooms", f"{total} room{'s' if total != 1 else ''} · prices and guests"), icon=ICON, on_click=lambda p2: self.rooms_menu(p2, pid))
        form.add_button(ui.button("Check in a guest", "Someone standing at the desk"), icon="textures/ui/gsmp_mi_users", on_click=lambda p2: self.pick_guest(p2, pid))
        r = self.plugin.restaurants.rests.get(pid)
        form.add_button(ui.button("Room service", f"{r['name']}: menu and orders" if r else "Open a kitchen that brings food to rooms"),
                        icon="textures/ui/gsmp_mi_apple", on_click=lambda p2: self.kitchen(p2, pid))
        form.add_button(ui.button("Past stays", "The last guests and what they paid"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.history(p2, pid))
        form.add_button(ui.button("Settings", "Name, business, open or closed, desk's cut"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p2: self.setup(p2, self.plugin.plots.plots.get(int(pid)) or self.plugin.plots.at_player(p2)))
        form.add_button(ui.button("Close for good", "Remove the hotel and its rooms"), icon="textures/ui/gsmp_mi_close", on_click=lambda p2: self.confirm_close(p2, pid))
        ui.close(form)
        p.send_form(form)

    def kitchen(self, p, pid):
        rest = self.plugin.restaurants
        r = rest.rests.get(pid)
        if r is not None:
            return rest.owner_menu(p, r)
        form = ActionForm(title=ui.app_title("hotels", "Room service", "shop"), content=ui.page([ui.intro(
            "Room service is a restaurant in your hotel's plot. Guests order from their room; your Chefs cook and your Waiters bring it to the door."),
            "§7Set up the restaurant next, then add dishes to its menu."]))
        form.add_button(ui.button("Set up the kitchen", "Name, business, waiter's cut"), icon="textures/ui/gsmp_mi_add", on_click=lambda p2: rest.setup(p2))
        ui.back(form, lambda p2: self.owner_menu(p2, pid))
        p.send_form(form)

    def history(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        from endstone_galaxylink.registers import when_text
        rows = h.get("history") or []
        lines = [ui.intro(f"The last {len(rows)} stays, newest first." if rows else "No stays yet.")]
        for s in rows[:40]:
            lines.append(f"§fRoom {s['room']}§r §7· {s['guest']} · {nights_text(s['nights'])}  §a{money.exact(s['paid'])}§r\n§8{when_text(s['t'])}"
                         + (f" · checked in by {s['by']}" if s.get("by") else ""))
        form = ActionForm(title=ui.app_title("hotels", "Past stays", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.owner_menu(p2, pid))
        p.send_form(form)

    def confirm_close(self, p, pid):
        h = self.hotels.get(pid)
        if h is None or h["owner"] != str(p.xuid):
            return
        if any(self.stay(r) for r in h["rooms"].values()):
            return ui.say(p, "warn", "You have guests. Turn off \"Open\" in Settings so nobody new checks in, and close when the last guest has left.")
        form = ActionForm(title=ui.app_title("hotels", "Close for good?", "shop"), content=ui.page([ui.intro(
            f"{h['name']} and its room list are removed. Your building stays.")]))

        def yes(p2):
            h2 = self.hotels.get(pid)
            if h2 is None or any(self.stay(r) for r in h2["rooms"].values()):
                return ui.say(p2, "warn", "A guest just checked in, so the hotel stays open.")
            self.close_down(pid)
            ui.say(p2, "info", "Your hotel is closed.")
        form.add_button(ui.button("Yes, close it"), icon="textures/ui/gsmp_mi_close", on_click=yes)
        ui.back(form, lambda p2: self.owner_menu(p2, pid))
        p.send_form(form)

    def close_down(self, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        for no in list(h["rooms"]):
            if h["rooms"][no].get("booking"):
                self.end_stay(h, no, f"{h['name']} closed")
        self.hotels.pop(pid, None)
        self.cells.pop(pid, None)
        self.save()

    # ---------- rooms ----------
    def add_room(self, p, plot, h, where):
        pid = h["plot"]
        if len(h["rooms"]) >= MAX_ROOMS:
            return ui.say(p, "warn", f"A hotel can have {MAX_ROOMS} rooms.")
        d = p.dimension
        plots = self.plugin.plots
        cells, why = scan_room(lambda x, y, z: d.get_block_at(x, y, z).type, where, lambda x, y, z: plots.at(d.name, x, y, z) is plot)
        if cells is None:
            return ui.say(p, "warn", why)
        have = self.room_cells(pid)
        clash = next((have[c] for c in cells if c in have), None)
        if clash is not None:
            return ui.say(p, "warn", f"That space already belongs to room {clash}. Remove that room first (Front Desk > Rooms).")

        def submit(p2, data):
            got = self.read_room(p2, h, data, None)
            if got is None or self.hotels.get(pid) is not h:
                return
            no, price = got
            if any(c in self.room_cells(pid) for c in cells):
                return ui.say(p2, "warn", "That space was just added as a room.")
            h["rooms"][no] = {"price": price, "lock": list(where), "size": size_text(cells), "cells": pack(cells), "booking": None}
            self.cells.pop(pid, None)
            self.save()
            ui.say(p2, "good", f"Room {no} is ready: {money.exact(price)} a night. Its door is locked now, and guests get a key card.")
        p.send_form(ModalForm(title=ui.app_title("hotels", "Add a room", "shop"), controls=[
            TextInput(f"Found a room of {size_text(cells)} blocks behind this door. Room number", "101", next_number(h["rooms"])),
            TextInput("Price a night ($)", "e.g. 50", ""),
        ], submit_button="Add room", on_submit=submit))

    def read_room(self, p, h, data, old):
        """(number, price) from the room form, or None after telling the player what's wrong."""
        try:
            v = json.loads(data)
            no, price = "".join(c for c in str(v[0]) if c.isalnum() or c in " -")[:10].strip(), money.parse(str(v[1]).strip())
        except (ValueError, IndexError, TypeError):
            return None
        if not no:
            ui.say(p, "bad", "Give the room a number, like 101.")
        elif no != old and no in h["rooms"]:
            ui.say(p, "bad", f"There's already a room {no}.")
        elif price is None or not 100 <= price <= MAX_PRICE:
            ui.say(p, "bad", f"The price a night is from $1 to {money.fmt(MAX_PRICE)}.")
        else:
            return no, price
        return None

    def rooms_menu(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        form = ActionForm(title=ui.app_title("hotels", "Rooms", "shop"), content=ui.page([ui.intro(
            "To add a room, put a Key Card Lock on the hallway wall next to its door and tap it.")]))
        for no, r in sorted(h["rooms"].items(), key=lambda kv: (len(kv[0]), kv[0])):
            b = self.stay(r)
            form.add_button(ui.button(f"Room {no} · {money.exact(r['price'])}", f"{b['name']} · {left_text(b['until'])} left" if b else "Free"), icon=ICON,
                            on_click=lambda p2, no=no: self.room_admin(p2, pid, no))
        ui.back(form, lambda p2: self.desk(p2, h))
        p.send_form(form)

    def room_admin(self, p, pid, no):
        h = self.hotels.get(pid)
        r = h and h["rooms"].get(no)
        if not r:
            return
        b = self.stay(r)
        rows = [ui.kv("Price", f"{money.exact(r['price'])} a night"), ui.kv("Size", f"{r['size']} blocks")]
        if b:
            rows += [ui.kv("Guest", b["name"]), ui.kv("Checks out in", left_text(b["until"]))]
        form = ActionForm(title=ui.app_title("hotels", f"Room {no}", "shop"), content=ui.page([ui.intro("Taken" if b else "Free"), "\n".join(rows)]))
        if h["owner"] == str(p.xuid) or p.is_op:
            form.add_button(ui.button("Number and price", "A new price counts for new nights"), icon="textures/ui/gsmp_mi_edit", on_click=lambda p2: self.edit_room(p2, pid, no))
            if not b:
                form.add_button(ui.button("Remove this room", "The door is a normal door again"), icon="textures/ui/gsmp_mi_trash",
                                on_click=lambda p2: self.remove_room(p2, pid, no))
        ui.back(form, lambda p2: self.rooms_menu(p2, pid), "Rooms")
        p.send_form(form)

    def edit_room(self, p, pid, no):
        h = self.hotels.get(pid)
        r = h and h["rooms"].get(no)
        if not r:
            return

        def submit(p2, data):
            if self.hotels.get(pid) is not h or no not in h["rooms"]:
                return
            got = self.read_room(p2, h, data, no)
            if got is None:
                return
            if got[0] != no and self.stay(r):
                return ui.say(p2, "warn", "Change the number when the guest has left: it's on their key card.")
            r["price"] = got[1]
            if got[0] != no:
                h["rooms"] = {(got[0] if k == no else k): v for k, v in h["rooms"].items()}
                self.cells.pop(pid, None)
            self.save()
            self.room_admin(p2, pid, got[0])
        p.send_form(ModalForm(title=ui.app_title("hotels", f"Room {no}", "shop"), controls=[
            TextInput("Room number", "101", no), TextInput("Price a night ($)", "e.g. 50", f"{r['price'] / 100:g}")], submit_button="Save", on_submit=submit))

    def remove_room(self, p, pid, no):
        h = self.hotels.get(pid)
        r = h and h["rooms"].get(no)
        if not r:
            return
        if self.stay(r):
            return ui.say(p, "warn", "Someone is staying in this room. Remove it when they've left.")
        del h["rooms"][no]
        self.cells.pop(pid, None)
        self.save()
        ui.say(p, "good", f"Room {no} is removed.")
        self.rooms_menu(p, pid)

    # ---------- the front desk's staff ----------
    def staff_menu(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        total, free = len(h["rooms"]), len(self.free_rooms(h))
        intro = f"You work at {h['name']}. {free} of {total} rooms are free." + (f" You earn {h['cut']}% of the first night when you check a guest in." if h.get("cut") else "")
        form = ActionForm(title=ui.app_title("hotels", h["name"], "shop"), content=ui.page([ui.intro(intro)]))
        form.add_button(ui.button("Check in a guest", "Someone standing at the desk"), icon="textures/ui/gsmp_mi_users", on_click=lambda p2: self.pick_guest(p2, pid))
        form.add_button(ui.button("Rooms", "Who is staying where"), icon=ICON, on_click=lambda p2: self.rooms_menu(p2, pid))
        form.add_button(ui.button("Get a room yourself", "Check in as a guest"), icon=KEY_ICON, on_click=lambda p2: self.guest_menu(p2, pid))
        ui.close(form)
        p.send_form(form)

    def pick_guest(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        if not self.taking_guests(h):
            return ui.say(p, "warn", "The hotel isn't taking guests: check that it's open and has its Hotel license.")
        a, near = p.location, []
        for q in self.plugin.server.online_players:
            b = q.location
            if q.unique_id != p.unique_id and q.dimension.name == p.dimension.name and math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) <= NEAR:
                near.append(q)
        form = ActionForm(title=ui.app_title("hotels", "Check in a guest", "shop"), content=ui.page([ui.intro(
            "Who is checking in?" if near else f"Nobody is at the desk. Guests have to stand within {NEAR} blocks.")]))
        for q in near[:20]:
            form.add_button(ui.button(q.name), icon="textures/ui/gsmp_mi_users", on_click=lambda p2, x=str(q.xuid): self.offer_form(p2, pid, x))
        ui.back(form, lambda p2: self.desk(p2, h))
        p.send_form(form)

    def offer_form(self, p, pid, xuid):
        h, q = self.hotels.get(pid), self.online(xuid)
        if h is None or q is None:
            return
        rooms = self.free_rooms(h)
        if not rooms:
            return ui.say(p, "warn", "Every room is taken.")

        def submit(p2, data):
            try:
                v = json.loads(data)
                no, r = rooms[int(v[0])]
                n = int(v[1]) + 1
            except (ValueError, IndexError, TypeError):
                return
            q2 = self.online(xuid)
            if q2 is None:
                return ui.say(p2, "warn", "They left.")
            price, by = r["price"], (str(p2.xuid), p2.name)
            form = ActionForm(title=ui.app_title("hotels", h["name"], "shop"), content=ui.page([ui.intro(f"{p2.name} at the front desk has a room for you."),
                "\n".join([ui.kv("Room", f"{no} ({r['size']})"), ui.kv("Stay", nights_text(n)), ui.kv("Total", money.exact(price * n)),
                           ui.kv("Your balance", self.eco.balance_text(q2))])]))
            form.add_button(ui.button("Check in", f"Pay {money.exact(price * n)} and get your key card"), icon=KEY_ICON,
                            on_click=lambda q3: self.check_in(q3, pid, no, n, price, by))
            ui.close(form, "No thanks")
            q2.send_form(form)
            ui.say(p2, "info", f"Offered {q2.name} room {no} for {nights_text(n)}.")
        p.send_form(ModalForm(title=ui.app_title("hotels", f"A room for {q.name}", "shop"), controls=[
            Dropdown("Room", [f"{no} · {money.exact(r['price'])} a night" for no, r in rooms], 0),
            Dropdown("How long?", [nights_text(n) for n in range(1, MAX_NIGHTS + 1)], 0)], submit_button="Offer it", on_submit=submit))

    # ---------- guests ----------
    def command(self, sender, args=None):
        """Search > Hotels: your rooms, and every hotel with a free room."""
        if not hasattr(sender, "send_form"):
            return sender.send_message("Players only.")
        mine = self.stays_of(sender.xuid)
        rows = sorted((h for h in self.hotels.values() if self.taking_guests(h) and h["rooms"]), key=lambda h: (not self.free_rooms(h), -h.get("sales", 0)))
        form = ActionForm(title=ui.app_title("hotels", "Hotels", "shop"), content=ui.page([ui.intro(
            "Rooms by the night. Go to a hotel's Front Desk to check in." if rows else "No hotels are open yet."),
            "" if rows else "§7Want to open one? Craft a Front Desk, place it in your own plot and tap it."]))
        for h, no, r in mine:
            form.add_button(ui.button(f"Your room: {no}", f"{h['name']} · {left_text(r['booking']['until'])} left"), icon=KEY_ICON,
                            on_click=lambda p, pid=h["plot"], no=no: self.room_page(p, pid, no))
        for h in rows[:30]:
            free = self.free_rooms(h)
            form.add_button(ui.button(h["name"], f"{len(free)} free · from {money.exact(min(r['price'] for _, r in free))} a night" if free else "Full"), icon=ICON,
                            on_click=lambda p, pid=h["plot"]: self.hotel_page(p, pid))
        ui.close(form)
        sender.send_form(form)

    def hotel_page(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        here = self.plugin.plots.at_player(p)
        if here is not None and str(here["id"]) == pid:
            return self.guest_menu(p, pid)
        free = self.free_rooms(h)
        form = ActionForm(title=ui.app_title("hotels", h["name"], "shop"), content=ui.page([ui.intro(f"Run by {h.get('company_name') or h['owner_name']}"),
            "\n".join([ui.kv("Free rooms", f"{len(free)} of {len(h['rooms'])}")] + ([ui.kv("From", f"{money.exact(min(r['price'] for _, r in free))} a night")] if free else []))]))
        form.add_button(ui.button("Take me there", "GPS to the Front Desk"), icon="textures/ui/gsmp_mi_map", on_click=lambda p2: self.way(p2, h, h["name"], h["lobby"]))
        ui.back(form, lambda p2: self.command(p2))
        p.send_form(form)

    def way(self, p, h, label, spot):
        gps = getattr(self.plugin, "gps", None)
        if gps is not None:
            gps.go(p, gps.spot_place(label, {"dim": h["dim"], "x": spot[0], "y": spot[1], "z": spot[2]}))

    def guest_menu(self, p, pid):
        h = self.hotels.get(pid)
        if h is None:
            return
        mine = [no for no, r in h["rooms"].items() if (self.stay(r) or {}).get("xuid") == str(p.xuid)]
        free = sorted(self.free_rooms(h), key=lambda kv: (kv[1]["price"], len(kv[0]), kv[0])) if self.taking_guests(h) else []
        lines = [ui.intro(f"Welcome to {h['name']}."), ui.kv("Your balance", self.eco.balance_text(p))]
        if not self.taking_guests(h):
            lines.append("§eWe're not taking new guests right now.")
        elif not free:
            lines.append("§eEvery room is taken. Come back later.")
        else:
            lines.append("§7Pick a room. A night is 24 hours from when you check in.")
        form = ActionForm(title=ui.app_title("hotels", "Front Desk", "shop"), content=ui.page(lines))
        for no in mine:
            form.add_button(ui.button(f"Your room: {no}", "Room service, key cards, check out"), icon=KEY_ICON, on_click=lambda p2, no=no: self.room_page(p2, pid, no))
        for no, r in free[:40]:
            form.add_button(ui.button(f"Room {no} · {money.exact(r['price'])} a night", f"{r['size']} blocks"), icon=ICON, on_click=lambda p2, no=no: self.book_form(p2, pid, no))
        ui.close(form)
        p.send_form(form)

    def book_form(self, p, pid, no, longer=False):
        """Pick how many nights: to check in, or (longer) to stay on."""
        h = self.hotels.get(pid)
        r = h and h["rooms"].get(no)
        if not r:
            return
        price = r["price"]
        most = MAX_NIGHTS - (len(r["booking"]["due"]) if longer and r.get("booking") else 0)
        if most < 1:
            return ui.say(p, "info", f"You can pay up to {nights_text(MAX_NIGHTS)} ahead. Add more after your next night starts.")

        def submit(p2, data):
            try:
                n = int(json.loads(data)[0]) + 1
            except (ValueError, IndexError, TypeError):
                return
            (self.stay_longer if longer else self.check_in)(p2, pid, no, n, price)
        p.send_form(ModalForm(title=ui.app_title("hotels", f"Room {no}", "shop"), controls=[
            Dropdown(("How many more nights? " if longer else f"{r['size']} blocks. How long do you want to stay? ") + f"You have {self.eco.balance_text(p)}.",
                     [f"{nights_text(n)} · {money.exact(price * n)}" for n in range(1, most + 1)], 0)],
            submit_button="Pay" if longer else "Check in", on_submit=submit))

    def check_in(self, p, pid, no, nights, seen, by=None):
        """A guest pays and gets their key card. seen: the price they were shown. by: (xuid, name) of the staff member."""
        h = self.of_plot(self.plugin.plots.plots.get(int(pid)))
        r = h and h["rooms"].get(no)
        if not r:
            return ui.say(p, "bad", "That room isn't there any more.")
        if not self.taking_guests(h):
            return ui.say(p, "bad", f"{h['name']} isn't taking guests right now.")
        if self.stay(r):
            return ui.say(p, "warn", f"Room {no} was just taken. Pick another one.")
        if r.get("booking"):
            self.end_stay(h, no)
        if r["price"] != seen:
            return ui.say(p, "warn", f"The price just changed to {money.exact(r['price'])} a night. Check again.")
        if len(self.stays_of(p.xuid)) >= MAX_STAYS:
            return ui.say(p, "warn", f"You can have {MAX_STAYS} hotel rooms at a time.")
        nights = max(1, min(MAX_NIGHTS, int(nights)))
        if not self.eco.charge(p, seen * nights, f"{h['name']}: room {no}, {nights_text(nights)}"):
            return ui.say(p, "bad", f"You need {money.exact(seen * nights)} for that.")
        now = time.time()
        b = r["booking"] = {"code": uuid.uuid4().hex[:12], "xuid": str(p.xuid), "name": p.name, "start": now, "until": now + nights * NIGHT,
                            "nights": nights, "due": [seen] * nights, "paid": 0, "cards": 1, "by": by[1] if by else ""}
        cut = seen * max(0, min(MAX_CUT, int(h.get("cut") or 0))) // 100 if by and by[0] not in (str(p.xuid), h["owner"]) else 0
        self.start_night(h, no, b, cut)
        if cut:
            self.eco.add(by[0], by[1], cut)
            self.tell(by[0], f"§aYou checked in {p.name} and earned {money.exact(cut)}.")
        self.save()
        self.light(h, r)
        self.empty_room(h, no)
        money.give(p, self.make_card(h, no, b["code"]))
        ui.say(p, "good", f"Welcome to {h['name']}! You have room {no} for {nights_text(nights)}. Use your key card for room service, extra cards and the way to your room.")
        if h["owner"] != str(p.xuid):
            self.tell(h["owner"], f"§a{p.name} checked in to room {no} for {nights_text(nights)}.")
        self.room_page(p, pid, no)

    def start_night(self, h, no, b, cut=0):
        """The next paid-ahead night begins: its price goes to the hotel."""
        cents = b["due"].pop(0)
        b["paid"] += cents
        h["sales"] = h.get("sales", 0) + 1
        h["total"] = h.get("total", 0) + cents
        self.plugin.restaurants.pay_restaurant(h, cents - cut, f"Hotel: room {no}, {b['name']}")

    def stay_longer(self, p, pid, no, nights, seen):
        h = self.of_plot(self.plugin.plots.plots.get(int(pid)))
        r = h and h["rooms"].get(no)
        b = r and self.stay(r)
        if not b or b["xuid"] != str(p.xuid):
            return ui.say(p, "bad", "That stay is over. Check in again at the Front Desk.")
        if not self.taking_guests(h):
            return ui.say(p, "bad", f"{h['name']} isn't taking new bookings right now.")
        if r["price"] != seen:
            return ui.say(p, "warn", f"The price just changed to {money.exact(r['price'])} a night. Check again.")
        nights = min(int(nights), MAX_NIGHTS - len(b["due"]))
        if nights < 1:
            return
        if not self.eco.charge(p, seen * nights, f"{h['name']}: room {no}, {nights_text(nights)} more"):
            return ui.say(p, "bad", f"You need {money.exact(seen * nights)} for that.")
        b["due"] += [seen] * nights
        b["nights"] += nights
        b["until"] += nights * NIGHT
        b.pop("warned", None)
        self.save()
        ui.say(p, "good", f"You have room {no} for {left_text(b['until'])} more.")

    def room_page(self, p, pid, no):
        h = self.hotels.get(pid)
        r = h and h["rooms"].get(no)
        if not r or not self.is_guest(p, r):
            return ui.say(p, "info", "That stay is over.")
        b = r["booking"]
        mine = b["xuid"] == str(p.xuid)
        lines = [ui.intro(h["name"] + ("" if mine else f" · {b['name']}'s room")), ui.kv("Checkout in", left_text(b["until"]))]
        form = ActionForm(title=ui.app_title("hotels", f"Room {no}", "shop"), content=ui.page(lines))
        rest = self.plugin.restaurants
        kitchen = rest.rests.get(pid)
        if kitchen is not None and kitchen.get("open") and kitchen.get("menu"):
            waiting = sum(1 for o in rest.orders.values() if o["customer"] == str(p.xuid) and o["plot"] == pid)
            form.add_button(ui.button("Room service", f"{waiting} on the way" if waiting else f"{kitchen['name']}: food to your door"),
                            icon="textures/ui/gsmp_mi_apple", on_click=lambda p2: self.room_service(p2, pid, no))
        form.add_button(ui.button("Show me the way", "GPS to your door"), icon="textures/ui/gsmp_mi_map", on_click=lambda p2: self.way(p2, h, f"Room {no}", r["lock"]))
        if mine:
            form.add_button(ui.button("Stay longer", f"{money.exact(r['price'])} a night"), icon="textures/ui/gsmp_mi_add", on_click=lambda p2: self.book_form(p2, pid, no, True))
            if b["cards"] < MAX_CARDS:
                form.add_button(ui.button("Extra key card", "For a friend: it opens your room"), icon=KEY_ICON, on_click=lambda p2: self.extra_card(p2, pid, no))
            form.add_button(ui.button("Lost a card?", "Get a new one; all old cards stop working"), icon="textures/ui/gsmp_mi_refresh", on_click=lambda p2: self.new_code(p2, pid, no))
            back = sum(b["due"])
            form.add_button(ui.button("Check out", f"You get {money.exact(back)} back for unused nights" if back else "Leave now"), icon="textures/ui/gsmp_mi_door",
                            on_click=lambda p2: self.confirm_out(p2, pid, no))
        ui.close(form)
        p.send_form(form)

    def room_service(self, p, pid, no):
        h, rest = self.hotels.get(pid), self.plugin.restaurants
        r = rest.rests.get(pid)
        if h is None or r is None:
            return
        if self.room_of_player(h, p) != no:
            return ui.say(p, "info", "Order room service from inside your room, so the waiter finds you.")
        rest.customer_menu(p, r)

    def order_room(self, p, pid):
        """The room a restaurant order is for, when a guest orders from their own room (or None)."""
        h = self.hotels.get(str(pid))
        no = self.room_of_player(h, p) if h is not None else None
        return no if no and self.is_guest(p, h["rooms"][no]) else None

    def my_stay(self, p, pid, no):
        """(hotel, booking) when this player is the one who booked the room, or None after telling them it's over."""
        h = self.hotels.get(pid)
        b = self.stay(h["rooms"][no]) if h and no in h["rooms"] else None
        if b and b["xuid"] == str(p.xuid):
            return h, b
        ui.say(p, "info", "That stay is over.")
        return None

    def extra_card(self, p, pid, no):
        got = self.my_stay(p, pid, no)
        if got is None or got[1]["cards"] >= MAX_CARDS:
            return
        got[1]["cards"] += 1
        self.save()
        money.give(p, self.make_card(got[0], no, got[1]["code"]))
        ui.say(p, "good", "Here's another key card. Whoever carries it can open your room until you check out.")

    def new_code(self, p, pid, no):
        got = self.my_stay(p, pid, no)
        if got is None:
            return
        got[1]["code"], got[1]["cards"] = uuid.uuid4().hex[:12], 1
        self.save()
        money.give(p, self.make_card(got[0], no, got[1]["code"]))
        ui.say(p, "good", "Here's a new key card. The old ones don't work any more.")

    def confirm_out(self, p, pid, no):
        got = self.my_stay(p, pid, no)
        if got is None:
            return
        back = sum(got[1]["due"])
        form = ActionForm(title=ui.app_title("hotels", "Check out?", "shop"), content=ui.page([ui.intro(
            "Take your things with you: anything left in the room stays with the hotel."),
            f"You get {money.exact(back)} back for nights that haven't started." if back else "§7The night you're in isn't refunded."]))

        def yes(p2):
            if self.my_stay(p2, pid, no) is not None:
                self.end_stay(self.hotels[pid], no)
                self.save()
        form.add_button(ui.button("Check out"), icon="textures/ui/gsmp_mi_door", on_click=yes)
        ui.back(form, lambda p2: self.room_page(p2, pid, no))
        p.send_form(form)

    def end_stay(self, h, no, why=None):
        """Checkout: unused nights go back to the guest, the room is free and the cards stop working. The caller saves."""
        r = h["rooms"][no]
        b = r["booking"]
        r["booking"] = None
        back = sum(b["due"])
        if back:
            self.eco.add(b["xuid"], b["name"], back)
        h.setdefault("history", []).insert(0, {"t": int(b["start"]), "room": no, "guest": b["name"], "nights": b["nights"] - len(b["due"]),
                                               "paid": b["paid"], "by": b.get("by", "")})
        del h["history"][HISTORY:]
        self.tell(b["xuid"], f"§e{why or 'You checked out of ' + h['name'] + ', room ' + no}." + (f" §aYou got {money.exact(back)} back." if back else " §7Thanks for staying!"))
        if b.get("beds"):
            self.spawns |= set(b["beds"])
            self.eco.set_config(SPAWNS, sorted(self.spawns))
        self.light(h, r)
        self.empty_room(h, no)

    def empty_room(self, h, no):
        """Moves everyone who doesn't belong in a room to the lobby (at check-in and checkout)."""
        plot = self.plugin.plots.plots.get(int(h["plot"]))
        for q in list(self.plugin.server.online_players):
            try:
                if (q.dimension.name != h["dim"] or self.room_of_player(h, q) != no or self.is_guest(q, h["rooms"][no])
                        or plot is None or self.full_access(q, plot)):
                    continue
                from endstone.level import Location
                x, y, z = h["lobby"]
                q.teleport(Location(q.dimension, x, y, z, q.location.pitch, q.location.yaw))
                q.send_message(f"§7You're back in the lobby of {h['name']}: room {no} isn't yours any more.")
            except Exception as e:
                self.plugin.logger.warning(f"hotels: couldn't move {q.name} out of room {no}: {e}")

    # ---------- time ----------
    def tick(self):
        """Every 5 seconds: new nights are paid out, stays end, lights are put right, old respawn points are cleared."""
        now, changed = time.time(), False
        for pid, h in list(self.hotels.items()):
            plot = self.plugin.plots.plots.get(int(pid))
            if plot is None or not self.plugin.restaurants.valid(h, plot):
                self.close_down(pid)
                continue
            for no, r in list(h["rooms"].items()):
                b = r.get("booking")
                if b:
                    while b["due"] and now >= b["start"] + (b["nights"] - len(b["due"])) * NIGHT:
                        self.start_night(h, no, b)
                        changed = True
                    if now >= b["until"]:
                        self.end_stay(h, no, f"Your stay at {h['name']}, room {no}, is over")
                        changed = True
                    elif now >= b["until"] - WARN and not b.get("warned"):
                        b["warned"] = changed = True
                        self.tell(b["xuid"], f"§eYour room at {h['name']} ends in {left_text(b['until'])}. §7Use your key card to stay longer, or take your things with you.")
                if r.get("lit", False) != (self.stay(r) is not None) and any(
                        q.dimension.name == h["dim"] and math.dist((q.location.x, q.location.z), (r["lock"][0], r["lock"][2])) < 48
                        for q in self.plugin.server.online_players):
                    self.light(h, r)
                    changed = True
        if changed:
            self.save()
        for q in self.plugin.server.online_players if self.spawns else ():
            if str(q.xuid) in self.spawns:
                self.spawns.discard(str(q.xuid))
                self.eco.set_config(SPAWNS, sorted(self.spawns))
                from endstone_galaxylink.safety import run_cmd
                run_cmd(self.plugin, f'clearspawnpoint "{q.name}"', quiet=True)
                q.send_message("§7Your respawn point was in your hotel room, so it's back to normal. Tap your own bed to set a new one.")
