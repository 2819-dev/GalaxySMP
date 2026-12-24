"""Moving day: pack your furniture into Moving Boxes, load them into a truck and unpack them at your new home.

    Plot Manager > Moving day (owners and roommates; also shown when you have boxes but no home yet):
      Pack up this room   every furniture piece (PACK) within PACK_REACH of you, inside the home you're standing in, goes
                          into boxes of BOX_PIECES pieces. Two-block pieces (bed, fridge) go as one piece, and a fridge's
                          food goes into the same box. The boxes wait where you packed them.
      Load into a truck   park a vehicle with cargo space (cars.CARGO_STACKS: Pickup, Box Truck, Semi Truck) within RANGE
                          of the boxes and stand by them: each box takes one stack of cargo space (freight.used counts them).
      Unload here         stand in your new home (owner or roommate) with the truck parked within RANGE.
      Unpack              stand within RANGE of your boxes: the pieces and the food go to your inventory. Whatever doesn't
                          fit stays in the box, so nothing is ever dropped or lost.
    Boxes are records (config "moving_boxes": xuid -> list of boxes), never items, so they can't be copied. A box in a car
    that's gone goes back to where it was loaded. A car with boxes in it can't be sold.
"""
import math
import time
import uuid

from endstone.form import ActionForm

from endstone_galaxylink import money, ui

CONFIG = "moving_boxes"
ICON = "textures/ui/gsmp_mi_box"
BOX_PIECES = 8          # furniture pieces in one box
MAX_BOXES = 80          # boxes one player can have
RANGE = 12              # blocks between the boxes, the truck and you
PACK_REACH = (10, 3, 5)  # blocks across, down and up from you that "Pack up this room" reaches

# Furniture that's only a block (no saved data elsewhere besides the fridge's food), so packing it is safe.
PACK = {
    # home furniture (furniture.py)
    "galaxysmp:sofa", "galaxysmp:armchair", "galaxysmp:coffee_table", "galaxysmp:home_bed", "galaxysmp:floor_lamp",
    "galaxysmp:kitchen_counter", "galaxysmp:kitchen_sink", "galaxysmp:oven", "galaxysmp:fridge", "galaxysmp:tv",
    "galaxysmp:light_switch", "galaxysmp:ceiling_light", "galaxysmp:doorbell", "galaxysmp:door_lock", "galaxysmp:pendant_light",
    # electronics (shop.py) and the Minigame Computer
    "galaxysmp:console", "galaxysmp:desktop_computer", "galaxysmp:laptop", "galaxysmp:speaker", "galaxysmp:tablet",
    "galaxysmp:computer",
    # holiday and winter decorations
    "galaxysmp:fireplace", "galaxysmp:decorated_tree", "galaxysmp:snow_globe", "galaxysmp:menorah", "galaxysmp:fruit_bowl",
    "galaxysmp:rose_vase",
}


def box_text(box):
    n = sum(box["items"].values())
    food = len(box.get("food") or [])
    return f"{n} piece{'s' if n != 1 else ''}" + (f" + {food} food stack{'s' if food != 1 else ''}" if food else "")


def fill_boxes(pieces):
    """[(item, food_snaps), ...] -> new boxes of BOX_PIECES pieces each."""
    boxes, box = [], None
    for item, food in pieces:
        if box is None or sum(box["items"].values()) >= BOX_PIECES:
            box = {"id": uuid.uuid4().hex[:10], "items": {}, "food": [], "made": int(time.time())}
            boxes.append(box)
        box["items"][item] = box["items"].get(item, 0) + 1
        box["food"].extend(food or [])
    return boxes


class Moving:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.boxes = self.eco.get_config(CONFIG) or {}   # xuid -> [box]

    def save(self):
        self.eco.set_config(CONFIG, self.boxes)

    @property
    def plots(self):
        return self.plugin.plots

    @property
    def cars(self):
        return getattr(self.plugin, "cars", None)

    # ---------- where things are ----------
    def mine(self, xuid):
        """A player's boxes. A box in a car that no longer exists is back where it was loaded."""
        out = self.boxes.get(str(xuid)) or []
        cars = self.cars
        changed = False
        for b in out:
            if b.get("car") and (cars is None or b["car"] not in cars.cars):
                b["car"] = None
                changed = True
        if changed:
            self.save()
        return out

    def in_car(self, cid):
        """Boxes (anyone's) loaded in this car: each takes a stack of cargo space."""
        return sum(1 for boxes in self.boxes.values() for b in boxes if b.get("car") == cid)

    @staticmethod
    def resident(player, plot):
        x = str(player.xuid)
        return plot is not None and (plot.get("owner") == x or x in (plot.get("roommates") or {}) or player.is_op)

    @staticmethod
    def near(player, place):
        if not place or str(player.dimension.name) != place["dim"]:
            return False
        l = player.location
        return math.dist((l.x, l.z), (place["x"], place["z"])) <= RANGE

    def place_here(self, player, plot):
        l = player.location
        return {"pid": plot["id"] if plot else None, "name": self.plots.label(plot) if plot else "outside",
                "dim": str(player.dimension.name), "x": round(l.x, 1), "y": math.floor(l.y), "z": round(l.z, 1)}

    def trucks_near(self, player, x, z):
        """Your vehicles with cargo space parked within RANGE of (x, z)."""
        cars, freight = self.cars, getattr(self.plugin, "freight", None)
        if cars is None or freight is None or "overworld" not in str(player.dimension.name).lower():
            return []
        out = []
        for cid, o in cars.out.items():
            car = cars.cars.get(cid)
            if car is None or o.get("x") is None or not cars.may_use(player, car) or not freight.hold(car):
                continue
            if math.dist((o["x"], o["z"]), (x, z)) <= RANGE:
                out.append(cid)
        return out

    def free(self, cid):
        car = self.cars.cars[cid]
        return self.plugin.freight.hold(car) - self.plugin.freight.used(car)

    # ---------- the menu ----------
    def menu(self, player):
        from endstone_galaxylink.cars import car_name
        boxes = self.mine(player.xuid)
        plot = self.plots.at_player(player)
        home = plot if self.resident(player, plot) else None
        l = player.location
        lines = [ui.intro("Pack your furniture into boxes, load them into a truck and unpack them at your new home. "
                          "Fridge food moves with the fridge.")]
        where = {}
        for b in boxes:
            k = ("car", b["car"]) if b.get("car") else ("at", b["at"]["name"] if b.get("at") else "?")
            where[k] = where.get(k, 0) + 1
        for (kind, name), n in sorted(where.items()):
            label = car_name(self.cars.cars[name]) if kind == "car" else name
            lines.append(ui.kv(("In " if kind == "car" else "At ") + ui.clip(label, 24), f"{n} box{'es' if n != 1 else ''}"))
        if not boxes:
            lines.append("§7You have no moving boxes.")
        elif not home and any(b.get("car") for b in boxes):
            lines.append("§7Park the truck by your new home and open Moving day there to unload.")
        form = ActionForm(title=ui.title("Moving day", "build"), content=ui.page(lines))
        if home:
            form.add_button(ui.button("Pack up this room", f"Furniture within {PACK_REACH[0]} blocks of you"), icon=ICON,
                            on_click=lambda p: self.pack_confirm(p))
        waiting = [b for b in boxes if not b.get("car") and self.near(player, b.get("at"))]
        if waiting:
            for cid in self.trucks_near(player, l.x, l.z):
                room = self.free(cid)
                form.add_button(ui.button(f"Load into {ui.clip(car_name(self.cars.cars[cid]), 20)}",
                                          f"{len(waiting)} box{'es' if len(waiting) != 1 else ''} here · room for {max(0, room)}"),
                                icon="textures/ui/gsmp_mi_truck", on_click=lambda p, cid=cid: self.load(p, cid))
            form.add_button(ui.button(f"Unpack {len(waiting)} box{'es' if len(waiting) != 1 else ''}", "Into your inventory"),
                            icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.unpack(p))
        if home:
            for cid in self.trucks_near(player, l.x, l.z):
                n = sum(1 for b in boxes if b.get("car") == cid)
                if n:
                    form.add_button(ui.button(f"Unload here: {n} box{'es' if n != 1 else ''}", f"From your {ui.clip(car_name(self.cars.cars[cid]), 20)}"),
                                    icon="textures/ui/gsmp_mi_send", on_click=lambda p, cid=cid: self.unload(p, cid))
        ui.close(form)
        player.send_form(form)

    # ---------- packing ----------
    def scan(self, player, plot):
        """Furniture pieces in reach and in this home: [(block_x, y, z, type)] (two-block pieces once, by their base)."""
        from endstone_galaxylink.furniture import PART, TWO, other_half, states
        dim = player.dimension
        l = player.location
        px, py, pz = math.floor(l.x), math.floor(l.y), math.floor(l.z)
        r, down, up = PACK_REACH
        x1, x2 = max(plot["x1"], px - r), min(plot["x2"], px + r)
        z1, z2 = max(plot["z1"], pz - r), min(plot["z2"], pz + r)
        y1 = max(plot.get("bottom", -64), py - down, -64)
        y2 = min(plot.get("top", 320), py + up, 319)
        found, seen = [], set()
        for x in range(x1, x2 + 1):
            for z in range(z1, z2 + 1):
                for y in range(y1, y2 + 1):
                    try:
                        b = dim.get_block_at(x, y, z)
                    except Exception:
                        continue
                    t = str(b.type)
                    if t not in PACK:
                        continue
                    bx, by, bz = x, y, z
                    if t in TWO and states(b).get(PART):
                        bx, by, bz = other_half(t, states(b), x, y, z)
                    if (bx, by, bz) in seen:
                        continue
                    if self.plots.at(dim.name, bx, by, bz) is not plot:
                        continue     # in someone else's apartment (or outside the home)
                    seen.add((bx, by, bz))
                    found.append((bx, by, bz, t))
        return found

    def pack_confirm(self, player):
        plot = self.plots.at_player(player)
        if not self.resident(player, plot):
            return ui.say(player, "bad", "Stand in your home to pack it up.")
        found = self.scan(player, plot)
        if not found:
            return ui.say(player, "warn", f"There's no furniture within {PACK_REACH[0]} blocks of you to pack.")
        have = len(self.mine(player.xuid))
        need = -(-len(found) // BOX_PIECES)
        if have + need > MAX_BOXES:
            return ui.say(player, "bad", f"That needs {need} boxes, and you can have {MAX_BOXES} at once. Unpack some first.")
        counts = {}
        for *_, t in found:
            counts[t] = counts.get(t, 0) + 1
        text = ", ".join(f"{n} {money.pretty_id(t)}" for t, n in sorted(counts.items(), key=lambda kv: -kv[1]))
        form = ActionForm(title=ui.title("Pack up this room", "build"), content=ui.page([
            ui.intro(f"These go into {need} moving box{'es' if need != 1 else ''}:"), "§f" + text,
            "§7Fridge food goes into the box with its fridge."]))
        form.add_button(ui.button("Pack it up", "", "§a"), icon=ICON, on_click=lambda p: self.pack(p))
        ui.back(form, lambda p: self.menu(p))
        ui.close(form)
        player.send_form(form)

    def pack(self, player):
        from endstone_galaxylink.furniture import FRIDGE, TWO, other_half, states
        plot = self.plots.at_player(player)
        if not self.resident(player, plot):
            return ui.say(player, "bad", "Stand in your home to pack it up.")
        found = self.scan(player, plot)
        if len(self.mine(player.xuid)) + -(-len(found) // BOX_PIECES) > MAX_BOXES:
            return ui.say(player, "bad", f"You can have {MAX_BOXES} boxes at once. Unpack some first.")
        furniture = getattr(self.plugin, "furniture", None)
        dim = player.dimension
        pieces = []
        for x, y, z, t in found:
            b = dim.get_block_at(x, y, z)
            if str(b.type) != t:
                continue
            st = states(b)
            food = []
            if t == FRIDGE and furniture is not None:
                key = f"{dim.name}:{x}:{y}:{z}"
                food = furniture.fridge_items(key)
                if food:
                    furniture.save_fridge(key, [])
            if t in TWO:
                ox, oy, oz = other_half(t, st, x, y, z)
                o = dim.get_block_at(ox, oy, oz)
                if str(o.type) == t:
                    o.set_type("minecraft:air", False)
            b.set_type("minecraft:air", False)
            pieces.append((t, food))
        if not pieces:
            return ui.say(player, "warn", "There was nothing to pack.")
        boxes = fill_boxes(pieces)
        here = self.place_here(player, plot)
        for b in boxes:
            b["at"], b["car"] = dict(here), None
        self.boxes.setdefault(str(player.xuid), []).extend(boxes)
        self.save()
        try:
            player.play_sound(player.location, "dig.wood", 1.0, 1.0)
        except Exception:
            pass
        ui.say(player, "good", f"Packed {len(pieces)} piece{'s' if len(pieces) != 1 else ''} into {len(boxes)} box{'es' if len(boxes) != 1 else ''}. "
                               "§7Park a Pickup or truck here and open Moving day to load them.")

    # ---------- the truck ----------
    def load(self, player, cid):
        from endstone_galaxylink.cars import car_name
        l = player.location
        if cid not in self.trucks_near(player, l.x, l.z):
            return ui.say(player, "bad", f"Park the vehicle within {RANGE} blocks of you and the boxes.")
        room = self.free(cid)
        if room < 1:
            return ui.say(player, "bad", "That vehicle has no cargo space left.")
        moved = 0
        for b in self.mine(player.xuid):
            if moved >= room:
                break
            if not b.get("car") and self.near(player, b.get("at")):
                b["car"] = cid
                moved += 1
        self.save()
        left = sum(1 for b in self.mine(player.xuid) if not b.get("car") and self.near(player, b.get("at")))
        ui.say(player, "good", f"Loaded {moved} box{'es' if moved != 1 else ''} into your {car_name(self.cars.cars[cid])}."
                               + (f" §e{left} didn't fit: come back for them." if left else " §7Drive to your new home and unload them there."))

    def unload(self, player, cid):
        plot = self.plots.at_player(player)
        l = player.location
        if not self.resident(player, plot):
            return ui.say(player, "bad", "Stand in your new home to unload.")
        if cid not in self.trucks_near(player, l.x, l.z):
            return ui.say(player, "bad", f"Park the vehicle within {RANGE} blocks of you.")
        here = self.place_here(player, plot)
        n = 0
        for b in self.mine(player.xuid):
            if b.get("car") == cid:
                b["car"], b["at"] = None, dict(here)
                n += 1
        self.save()
        ui.say(player, "good", f"Unloaded {n} box{'es' if n != 1 else ''} at {here['name']}. §7Open Moving day again to unpack.")

    # ---------- unpacking ----------
    @staticmethod
    def free_slots(player):
        try:
            inv = player.inventory
            return sum(1 for i in range(36) if inv.get_item(i) is None)
        except Exception:
            return 0

    def unpack(self, player):
        boxes = self.mine(player.xuid)
        here = [b for b in boxes if not b.get("car") and self.near(player, b.get("at"))]
        if not here:
            return ui.say(player, "warn", f"Stand within {RANGE} blocks of your boxes to unpack them.")
        pieces, food, emptied = 0, 0, 0
        for b in here:
            for item in list(b["items"]):
                n = b["items"][item]
                left = money.give_fitting(player, item, n)
                pieces += n - left
                if left:
                    b["items"][item] = left
                else:
                    del b["items"][item]
            keep = []
            for snap in b.get("food") or []:
                if self.free_slots(player) > 0:
                    money.give(player, money.rebuild(snap))
                    food += 1
                else:
                    keep.append(snap)
            b["food"] = keep
            if not b["items"] and not b["food"]:
                emptied += 1
        self.boxes[str(player.xuid)] = [b for b in boxes if b["items"] or b.get("food")]
        if not self.boxes[str(player.xuid)]:
            self.boxes.pop(str(player.xuid), None)
        self.save()
        full = len(here) - emptied
        ui.say(player, "good" if not full else "warn",
               f"Unpacked {pieces} piece{'s' if pieces != 1 else ''}" + (f" and {food} food stack{'s' if food != 1 else ''}" if food else "")
               + "." + (f" §eYour inventory is full: {full} box{'es' if full != 1 else ''} still have things in them." if full else " Welcome home!"))
