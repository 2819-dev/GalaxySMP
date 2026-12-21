"""Cars and the DMV.

    Cars        galaxysmp:car from the GalaxySMP add-on (resource-pack/draw_cars.py): Golf Cart, Sedan, Sports Car and
                Pickup, in eight colours. They can't be crafted and have no spawn egg: the DMV is the only way to get one.
                Any car that turns up without being brought out here (a /summon, an old copy left in a far-away area
                after a restart) is taken away by itself.
    Driving     tap a car to get in. The first one in sits in the driver's seat: they must be the owner or have a key,
                and hold a driver's license. The engine is off until then (the add-on's movement is 0), GalaxyLink turns
                it on for the driver, and the add-on turns it off by itself when everyone has got out. Crouch to get out.
    /car        your cars: bring one to you (one out at a time), put it away, lock it, give and take back keys.
                Crouch and tap your own car for the same page. Your car is put away when you log off.
    The DMV     a Shop NPC with "DMV" switched on (staff: /shopnpc, then tap it and tick "Opens: DMV"), in the DMV the
                owner builds. Driver's licenses, buying a car, repainting, custom plates and selling a car back.
                /dmv opens it when you're near a DMV desk. Staff: /dmv anywhere, and /dmv license <player> suspend|restore|revoke.

Crash-safe like the NPCs: a car's mob is only read inside the event or scan that hands it to us; changes happen by
command (cars are found by their tag gsmp_car_<id>) or on a mob found again by its id.
"""
import json
import math
import random
import re
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

CAR = "galaxysmp:car"
TAG = "gsmp_car"
TAKEN = "gsmp_car_taken"       # synced from the add-on's galaxysmp:occupied property
ICON = "textures/ui/gsmp_mi_car"
LICENSE_ICON = "textures/ui/gsmp_mi_license"
KEY_ICON = "textures/ui/gsmp_mi_key"

# model index (the add-on's galaxysmp:model) -> (name, price in cents, seats, speed 1-4, one line)
MODELS = [
    ("Golf Cart", 500000, 2, 1, "Small and easy. Great for spawn and the Shop District."),
    ("Sedan", 1500000, 4, 3, "The everyday car. Room for four."),
    ("Sports Car", 4000000, 2, 4, "The fastest car on the server. Convertible."),
    ("Pickup", 2000000, 4, 2, "Two in the cab, two in the back."),
]
COLORS = ["Galaxy Blue", "Red", "Black", "White", "Silver", "Green", "Yellow", "Purple"]
COLOR_CODES = ["§9", "§c", "§8", "§f", "§7", "§2", "§e", "§5"]
LICENSE_FEE = 100000           # $1,000
REPAINT_FEE = 75000            # $750
PLATE_FEE = 200000             # $2,000 for a custom plate
SELL_BACK = 0.5                # the DMV buys a car back for half of what was paid
MAX_CARS = 3
DMV_RANGE = 16                 # blocks from a DMV desk (NPC) where /dmv works
DRIVER_RANGE = 4.0             # the driver walked further than this from the car: engine off
LETTERS = "ABCDEFGHJKLMNPRSTUVWXYZ"   # no I, O or Q on plates (they look like 1 and 0)


def speed_dots(n):
    return "§b" + "●" * n + "§8" + "●" * (4 - n)


def car_name(car):
    return f"{COLORS[car['color']]} {MODELS[car['model']][0]}"


def random_plate(rng=random):
    return "".join(rng.choice(LETTERS) for _ in range(3)) + " " + "".join(rng.choice("0123456789") for _ in range(3))


def clean_plate(text):
    """A custom plate: 2 to 7 letters, numbers and single spaces, in capitals. None if it isn't allowed."""
    t = re.sub(r"\s+", " ", str(text or "").strip().upper())
    if not re.fullmatch(r"[A-Z0-9 ]{2,7}", t) or not t.replace(" ", ""):
        return None
    return t


def forward(yaw, dist):
    """(dx, dz) for a step of `dist` blocks the way a player is facing (Minecraft yaw: 0 = south, +z)."""
    r = math.radians(yaw)
    return -math.sin(r) * dist, math.cos(r) * dist


def car_id_of(actor):
    try:
        for t in actor.scoreboard_tags:
            if t.startswith(TAG + "_") and t[len(TAG) + 1:].isdigit():
                return int(t[len(TAG) + 1:])
    except Exception:
        pass
    return None


def type_of(actor):
    try:
        return str(actor.type)
    except Exception:
        return ""


class Cars:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = plugin.economy.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS cars (id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT, data TEXT);
            CREATE TABLE IF NOT EXISTS licenses (xuid TEXT PRIMARY KEY, name TEXT, data TEXT);
        """)
        self.db.commit()
        self.cars = {cid: json.loads(d) for cid, d in self.db.execute("SELECT id, data FROM cars").fetchall()}
        self.licenses = {x: json.loads(d) for x, d in self.db.execute("SELECT xuid, data FROM licenses").fetchall()}
        self.out = {}          # car id -> {"aid", "x", "y", "z", "at"}: cars in the world right now (runtime ids: never kept over a restart)
        self.fresh = {}        # actor id -> when it was summoned (not tagged yet: the scan leaves it alone for a moment)
        self.driving = {}      # car id -> xuid of the driver we started the engine for
        self.recent = {}       # car id -> when a driver last got in (the taken tag can be half a second behind)
        self.expecting = None  # car id being summoned right now
        self.last_out = {}     # xuid -> when they last brought a car out
        self.ticks = 0

    # ---------- storage ----------
    def save_car(self, cid):
        car = self.cars[cid]
        self.db.execute("UPDATE cars SET xuid = ?, data = ? WHERE id = ?", (car["xuid"], json.dumps(car), cid))
        self.db.commit()

    def save_license(self, xuid):
        lic = self.licenses[xuid]
        self.db.execute("INSERT OR REPLACE INTO licenses (xuid, name, data) VALUES (?, ?, ?)", (xuid, lic.get("name", ""), json.dumps(lic)))
        self.db.commit()

    def mine(self, xuid):
        return sorted((cid for cid, c in self.cars.items() if c["xuid"] == str(xuid)))

    def keyed(self, xuid):
        """Cars someone else owns that this player has a key for."""
        return sorted(cid for cid, c in self.cars.items() if str(xuid) in c.get("keys", {}) and c["xuid"] != str(xuid))

    def plate_taken(self, plate, but=None):
        return any(c["plate"].replace(" ", "") == plate.replace(" ", "") for cid, c in self.cars.items() if cid != but)

    def new_plate(self):
        for _ in range(500):
            p = random_plate()
            if not self.plate_taken(p):
                return p
        return random_plate() + str(len(self.cars))

    # ---------- licenses ----------
    def license(self, xuid):
        return self.licenses.get(str(xuid))

    def can_drive(self, player):
        lic = self.license(player.xuid)
        return player.is_op or (lic is not None and lic.get("status") == "valid")

    def license_line(self, xuid):
        lic = self.license(xuid)
        if lic is None:
            return "§7None"
        if lic.get("status") == "valid":
            return f"§aValid §7No. §f{lic['number']}"
        return "§cSuspended"

    def issue_license(self, player):
        x = str(player.xuid)
        lic = self.license(x)
        if lic is not None:
            return ui.say(player, "info", "You already have a driver's license.") if lic.get("status") == "valid" else \
                ui.say(player, "bad", "Your license is suspended. Talk to staff to get it back.")
        if not self.eco.charge(player, LICENSE_FEE):
            return ui.say(player, "bad", f"A driver's license costs {money.fmt(LICENSE_FEE)}.")
        taken = {l.get("number") for l in self.licenses.values()}
        number = next(n for n in (f"GS-{random.randrange(100000, 1000000)}" for _ in range(1000)) if n not in taken)
        self.licenses[x] = {"name": player.name, "number": number, "issued": time.time(), "status": "valid"}
        self.save_license(x)
        player.send_message(f"§a§lYou passed!§r §fHere's your driver's license, §b{number}§f. §7Drive safe.")
        self.celebrate(player, "§bDriver's license", f"§fNo. {number}")
        return True

    def set_license(self, sender, name, action):
        """Staff: suspend, restore or revoke a license by gamertag."""
        target = next((x for x, l in self.licenses.items() if l.get("name", "").lower() == name.lower()), None)
        if target is None:
            return sender.send_message(f"§c{name} has no driver's license.")
        lic = self.licenses[target]
        if action == "revoke":
            self.licenses.pop(target, None)
            self.db.execute("DELETE FROM licenses WHERE xuid = ?", (target,))
            self.db.commit()
            msg = f"§c{lic['name']}'s license was revoked. §7They can get a new one at the DMV."
        else:
            lic["status"] = "suspended" if action == "suspend" else "valid"
            lic["by"] = getattr(sender, "name", "Staff")
            self.save_license(target)
            msg = f"§e{lic['name']}'s license is now {'suspended' if action == 'suspend' else 'valid again'}."
        for cid, drv in list(self.driving.items()):
            if drv == target and action != "restore":
                self.engine(cid, False)
        p = self.online(target)
        if p is not None:
            p.send_message({"suspend": "§cYour driver's license was suspended by staff.",
                            "revoke": "§cYour driver's license was revoked by staff.",
                            "restore": "§aYour driver's license is valid again."}[action])
        sender.send_message(msg)

    # ---------- helpers ----------
    def online(self, xuid):
        for p in self.plugin.server.online_players:
            if str(p.xuid) == str(xuid):
                return p
        return None

    def cmd(self, line, quiet=True):
        from endstone_galaxylink.safety import run_cmd
        try:
            return run_cmd(self.plugin, line, quiet=quiet)
        except Exception:
            return False

    def celebrate(self, player, top, sub):
        try:
            from endstone_galaxylink.announcements import show_title
            show_title(self.plugin, player, top, sub, 5, 50, 15)
        except Exception:
            pass
        try:
            from endstone_galaxylink import fx
            fx.reward(self.plugin, player)
        except Exception:
            pass

    def engine(self, cid, on):
        self.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:engine_{'on' if on else 'off'}")
        if not on:
            self.driving.pop(cid, None)

    def at_dmv(self, player):
        npcs = getattr(self.plugin, "npcs", None)
        if npcs is None:
            return False
        try:
            l, dim = player.location, player.dimension.name
            return any("dmv" in rec.get("actions", []) and rec.get("dim") == dim and math.dist((l.x, l.z), (rec["x"], rec["z"])) <= DMV_RANGE
                       for rec in npcs.npcs.values())
        except Exception:
            return False

    def busy(self, player):
        welcome = getattr(self.plugin, "welcome", None)
        try:
            if welcome is not None and welcome.in_minigame(player):
                return True
            pvp = getattr(self.plugin, "pvp", None)
            return bool(pvp is not None and pvp.playing(player))
        except Exception:
            return False

    # ---------- bringing cars out and putting them away ----------
    def bring(self, player, cid):
        car = self.cars.get(cid)
        if car is None or (car["xuid"] != str(player.xuid) and not player.is_op):
            return
        dim = player.dimension.name.lower()
        if "nether" in dim or "end" in dim:
            return ui.say(player, "bad", "Cars only run in the overworld.")
        if self.busy(player):
            return ui.say(player, "bad", "You can't bring a car into a minigame.")
        now = time.time()
        if now - self.last_out.get(str(player.xuid), 0) < 5 and not player.is_op:
            return ui.say(player, "warn", "One moment: your car is on its way.")
        self.last_out[str(player.xuid)] = now
        for other in self.mine(car["xuid"]):   # one car out at a time
            if other in self.out:
                self.put_away(other, quiet=True)
        l = player.location
        x, y, z = l.x, l.y, l.z
        dx, dz = forward(l.yaw, 3.0)
        if self.clear(player, x + dx, y, z + dz):
            x, z = x + dx, z + dz
        self.expecting = cid
        try:
            self.cmd(f"execute in overworld run summon {CAR} {x:.2f} {y:.2f} {z:.2f} {l.yaw:.1f} 0 galaxysmp:spawn_{car['model']}_{car['color']}",
                     quiet=False)
        finally:
            self.expecting = None
        if cid not in self.out:
            return ui.say(player, "bad", "Your car couldn't be brought here. Try a more open spot.")
        self.out[cid].update({"x": x, "y": y, "z": z})
        ui.say(player, "good", f"Your {car_name(car)} ({car['plate']}) is here. Tap it to get in.")

    def clear(self, player, x, y, z):
        """Is there room for a car here (air at the spot and the block above it)?"""
        try:
            d = player.dimension
            return all(str(d.get_block_at(math.floor(x), math.floor(y) + k, math.floor(z)).type).endswith("air") for k in (0, 1))
        except Exception:
            return False

    def on_spawn(self, event):
        """ActorSpawnEvent: the car we're summoning right now. Only its id is noted here; it's tagged a tick later."""
        cid = self.expecting
        if cid is None or type_of(event.actor) != CAR:
            return
        try:
            aid = event.actor.id
        except Exception:
            return
        self.out[cid] = {"aid": aid, "x": 0, "y": 0, "z": 0, "at": time.time()}
        self.fresh[aid] = time.time()
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self.setup(cid, aid), delay=1)

    def setup(self, cid, aid):
        from endstone_galaxylink.safety import find_actor
        car = self.cars.get(cid)
        actor = find_actor(self.plugin, aid) if car is not None else None
        if actor is None:
            return
        try:
            actor.add_scoreboard_tag(TAG)
            actor.add_scoreboard_tag(f"{TAG}_{cid}")
            actor.name_tag = f"§f{car['plate']}"
        except Exception:
            pass

    def put_away(self, cid, quiet=False, player=None):
        out = self.out.pop(cid, None)
        self.driving.pop(cid, None)
        self.recent.pop(cid, None)
        self.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:despawn")
        if out is not None:
            self.remove_later(out["aid"])
        if player is not None and not quiet:
            ui.say(player, "good", f"Your {car_name(self.cars[cid])} is back in your garage.")

    def remove_later(self, aid):
        def go():
            from endstone_galaxylink.safety import find_actor
            a = find_actor(self.plugin, aid)
            if a is not None and type_of(a) == CAR:
                try:
                    a.remove()
                except Exception:
                    pass
        self.plugin.server.scheduler.run_task(self.plugin, go, delay=2)

    # ---------- getting in ----------
    def on_interact_actor(self, event):
        """Getting into a car. Returns True for every car (so nothing else handles the tap)."""
        actor = event.actor
        if type_of(actor) != CAR:
            return False
        player = event.player
        cid = car_id_of(actor)
        car = self.cars.get(cid)
        try:
            aid, tags = actor.id, set(actor.scoreboard_tags)
        except Exception:
            event.is_cancelled = True
            return True
        if car is None or self.out.get(cid, {}).get("aid") != aid:
            if aid not in self.fresh:
                event.is_cancelled = True
                ui.say(player, "bad", "This car isn't registered at the DMV.")
            return True
        x = str(player.xuid)
        owner = car["xuid"] == x
        if player.is_sneaking and (owner or player.is_op):
            event.is_cancelled = True
            from endstone_galaxylink.safety import later
            later(self.plugin, player, lambda p: self.car_page(p, cid), 1)
            return True
        has_key = owner or x in car.get("keys", {}) or player.is_op
        if car.get("locked", True) and not has_key:
            event.is_cancelled = True
            ui.say(player, "bad", f"This car is locked. It belongs to {car.get('name') or 'someone else'}.")
            return True
        taken = TAKEN in tags or time.time() - self.recent.get(cid, 0) < 2
        if taken:
            return True   # a passenger seat
        if not has_key:
            event.is_cancelled = True
            ui.say(player, "warn", "Only the owner or someone with a key can drive. Get in after the driver.")
            return True
        if not self.can_drive(player):
            event.is_cancelled = True
            lic = self.license(x)
            ui.say(player, "bad", "Your driver's license is suspended." if lic else
                   "You need a driver's license to drive. Get one at the DMV.")
            return True
        self.recent[cid] = time.time()
        self.driving[cid] = x
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self.engine(cid, True) if self.driving.get(cid) == x else None, delay=2)
        try:
            player.send_tip("§bEngine on. §7Steer with the camera, crouch to get out.")
        except Exception:
            pass
        return True

    # ---------- every second ----------
    def tick(self):
        """Runs every 10 ticks: syncs which cars have someone in them, checks drivers, and every 10 seconds removes
        cars that shouldn't be in the world."""
        self.ticks += 1
        if self.out:
            self.cmd(f"execute in overworld run tag @e[type={CAR},has_property={{galaxysmp:occupied=1}}] add {TAKEN}")
            self.cmd(f"execute in overworld run tag @e[type={CAR},has_property={{galaxysmp:occupied=0}}] remove {TAKEN}")
        if self.ticks % 2 and not self.driving:
            return
        strays = self.ticks % 20 == 0
        if not self.out and not strays:
            return
        now = time.time()
        for aid, t in list(self.fresh.items()):
            if now - t > 10:
                self.fresh.pop(aid, None)
        by_aid = {o["aid"]: cid for cid, o in self.out.items()}
        bad = []
        try:
            for d in self.plugin.server.level.dimensions:
                if "overworld" not in d.name.lower() and not strays:
                    continue
                for a in d.actors:
                    if type_of(a) != CAR:
                        continue
                    aid = a.id
                    cid = by_aid.get(aid)
                    if cid is not None and car_id_of(a) in (cid, None):
                        l = a.location
                        self.out[cid].update({"x": l.x, "y": l.y, "z": l.z})
                    elif aid not in self.fresh:
                        bad.append(aid)
        except Exception:
            return
        if strays:
            for aid in bad:
                self.remove_later(aid)
        for cid, xuid in list(self.driving.items()):
            p, o = self.online(xuid), self.out.get(cid)
            if o is None:
                self.driving.pop(cid, None)
                continue
            try:
                far = p is None or "overworld" not in p.dimension.name.lower() or \
                    math.dist((p.location.x, p.location.y, p.location.z), (o["x"], o["y"], o["z"])) > DRIVER_RANGE
            except Exception:
                far = True
            if far and now - self.recent.get(cid, 0) > 3:
                self.engine(cid, False)

    def on_quit(self, player):
        x = str(player.xuid)
        for cid in self.mine(x):
            if cid in self.out:
                self.put_away(cid, quiet=True)
        for cid, drv in list(self.driving.items()):
            if drv == x:
                self.engine(cid, False)
        self.last_out.pop(x, None)

    # ---------- /car ----------
    def command(self, sender, args):
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"§bCars: §f{len(self.cars)} registered, {len(self.out)} out, {len(self.licenses)} licenses.")
        sub = args[0].lower() if args else ""
        mine = self.mine(sender.xuid)
        if sub in ("park", "away", "putaway"):
            outs = [c for c in mine if c in self.out]
            if not outs:
                return ui.say(sender, "info", "None of your cars are out.")
            for c in outs:
                self.put_away(c, player=sender)
            return
        if sub in ("lock", "unlock"):
            for c in mine:
                self.cars[c]["locked"] = sub == "lock"
                self.save_car(c)
            return ui.say(sender, "good", f"All your cars are {sub}ed." if mine else "You don't have a car yet.")
        self.menu(sender)

    def menu(self, player):
        mine, keyed = self.mine(player.xuid), self.keyed(player.xuid)
        lines = [ui.intro("Your cars. Bring one to you, lock it, or share a key."),
                 ui.kv("Driver's license", self.license_line(player.xuid)) + "\n" + ui.kv("Cars", f"{len(mine)}/{MAX_CARS}")]
        if not mine:
            lines.append("§7You don't have a car yet. Cars are sold at the §fDMV§7, along with driver's licenses.")
        if keyed:
            lines.append(ui.section("Keys you have") + "\n" + "\n".join(
                f"§f{car_name(self.cars[c])} §7{self.cars[c]['plate']}, {self.cars[c].get('name', '')}'s" for c in keyed))
        form = ActionForm(title=ui.title("My Cars", "home"), content=ui.page(lines))
        for cid in mine:
            car = self.cars[cid]
            state = "Out" if cid in self.out else "In the garage"
            form.add_button(ui.button(f"{car_name(car)}", f"{car['plate']} · {state}"), icon=ICON, on_click=lambda p, c=cid: self.car_page(p, c))
        if self.at_dmv(player) or player.is_op:
            form.add_button(ui.button("DMV", "Licenses, buying and selling cars"), icon=LICENSE_ICON, on_click=self.dmv)
        ui.close(form)
        player.send_form(form)

    def car_page(self, player, cid):
        car = self.cars.get(cid)
        if car is None or (car["xuid"] != str(player.xuid) and not player.is_op):
            return
        out = self.out.get(cid)
        where = f"Out near {round(out['x'])}, {round(out['z'])}" if out and out.get("x") is not None else "In the garage"
        keys = car.get("keys", {})
        lines = [ui.intro(f"{MODELS[car['model']][2]} seats · speed {speed_dots(MODELS[car['model']][3])}"),
                 "\n".join([ui.kv("Plate", car["plate"]), ui.kv("Colour", COLOR_CODES[car["color"]] + COLORS[car["color"]]),
                            ui.kv("Where", where), ui.kv("Doors", "Locked" if car.get("locked", True) else "§aUnlocked"),
                            ui.kv("Keys given", ", ".join(keys.values()) or "nobody")])]
        if car["xuid"] != str(player.xuid):
            lines.append(f"§7Staff view: this is {car.get('name', '?')}'s car.")
        lines.append("§8Locked: only you and people with a key can get in. Unlocked: anyone can ride, only key holders can drive.")
        form = ActionForm(title=ui.title(car_name(car), "home"), content=ui.page(lines))
        if car["xuid"] == str(player.xuid):
            form.add_button(ui.button("Bring it here", "It appears in front of you"), icon=ICON, on_click=lambda p: self.bring(p, cid))
        if out:
            form.add_button(ui.button("Put it away", "Back to your garage"), icon="textures/ui/gsmp_mi_home",
                            on_click=lambda p: (self.put_away(cid, player=p), None)[1])
        locked = car.get("locked", True)
        form.add_button(ui.button("Unlock the doors" if locked else "Lock the doors", "Anyone can ride, key holders drive" if locked
                                  else "Only you and key holders get in"),
                        icon="textures/ui/gsmp_mi_unlock" if locked else "textures/ui/gsmp_mi_lock", on_click=lambda p: self.toggle_lock(p, cid))
        form.add_button(ui.button("Keys", "Let a friend drive your car"), icon=KEY_ICON, on_click=lambda p: self.keys_page(p, cid))
        ui.back(form, self.menu)
        player.send_form(form)

    def toggle_lock(self, player, cid):
        car = self.cars[cid]
        car["locked"] = not car.get("locked", True)
        self.save_car(cid)
        ui.say(player, "good", f"Doors {'locked' if car['locked'] else 'unlocked'}.")
        self.car_page(player, cid)

    def keys_page(self, player, cid):
        car = self.cars[cid]
        keys = car.get("keys", {})
        form = ActionForm(title=ui.title("Keys", "home"), content=ui.intro(
            "A key lets a friend drive this car (they need their own license). Tap a name to take the key back."))
        for x, name in keys.items():
            form.add_button(ui.button(name, "Take the key back"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p, x=x: self.take_key(p, cid, x))
        form.add_button(ui.button("Give a key", "To a player who is online"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.give_key_form(p, cid))
        ui.back(form, lambda p: self.car_page(p, cid))
        player.send_form(form)

    def give_key_form(self, player, cid):
        car = self.cars[cid]
        others = [p for p in self.plugin.server.online_players if str(p.xuid) != car["xuid"] and str(p.xuid) not in car.get("keys", {})]
        if not others:
            ui.say(player, "info", "Nobody else online to give a key to.")
            return self.keys_page(player, cid)
        names = [(str(p.xuid), p.name) for p in others]

        def submit(p, data):
            try:
                i = int(json.loads(data)[0])
            except (ValueError, TypeError, IndexError):
                return
            x, name = names[i]
            car.setdefault("keys", {})[x] = name
            self.save_car(cid)
            ui.say(p, "good", f"{name} has a key to your {car_name(car)} now.")
            friend = self.online(x)
            if friend is not None:
                friend.send_message(f"§b{p.name} gave you a key to their {car_name(car)} §7({car['plate']}). You can drive it when it's out.")
            self.keys_page(p, cid)
        player.send_form(ModalForm(title=ui.title("Give a key", "home"), controls=[Dropdown("Player", [n for _, n in names], 0)],
                                   submit_button="Give key", on_submit=submit))

    def take_key(self, player, cid, x):
        car = self.cars[cid]
        name = car.get("keys", {}).pop(x, None)
        self.save_car(cid)
        for c, drv in list(self.driving.items()):
            if c == cid and drv == x:
                self.engine(cid, False)
        if name:
            ui.say(player, "good", f"Took the key back from {name}.")
        self.keys_page(player, cid)

    # ---------- the DMV ----------
    def dmv_command(self, sender, args):
        if args and args[0].lower() == "license":
            if not getattr(sender, "is_op", False):
                return sender.send_message("§cOnly staff can change licenses.")
            if len(args) < 3 or args[-1].lower() not in ("suspend", "restore", "revoke"):
                return sender.send_message("§7/dmv license <player> suspend|restore|revoke")
            return self.set_license(sender, " ".join(args[1:-1]), args[-1].lower())
        if not hasattr(sender, "xuid"):
            return sender.send_message("§7/dmv license <player> suspend|restore|revoke")
        if not (sender.is_op or self.at_dmv(sender)):
            return ui.say(sender, "info", "Visit the DMV to get a license or a car. Talk to the clerk at the desk.")
        self.dmv(sender)

    def dmv(self, player):
        mine = self.mine(player.xuid)
        lines = [ui.intro("Department of Motor Vehicles: driver's licenses, car sales and registration."),
                 ui.kv("Driver's license", self.license_line(player.xuid)) + "\n" + ui.kv("Your cars", f"{len(mine)}/{MAX_CARS}")]
        form = ActionForm(title=ui.title("DMV", "money"), content=ui.page(lines))
        form.add_button(ui.button("Driver's license", "Needed to drive any car" if not self.license(player.xuid) else "See your license"),
                        icon=LICENSE_ICON, on_click=self.license_page)
        form.add_button(ui.button("Buy a car", "Golf Cart, Sedan, Sports Car, Pickup"), icon=ICON, on_click=self.showroom)
        if mine:
            form.add_button(ui.button("Registration", "Repaint, custom plate, sell back"), icon=KEY_ICON, on_click=self.registration)
        if player.is_op:
            form.add_button(ui.button("Licenses (staff)", f"{len(self.licenses)} issued"), icon="textures/ui/gsmp_mi_shield", on_click=self.staff_list)
        ui.close(form)
        player.send_form(form)

    def license_page(self, player):
        lic = self.license(player.xuid)
        if lic is None:
            form = ActionForm(title=ui.title("Driver's license", "money"), content=ui.page([
                ui.intro("You need a license to drive any car, even your own. Passengers don't."),
                ui.kv("Fee", money.fmt(LICENSE_FEE)),
                "§7Drive safely: staff can suspend a license for reckless driving or running people over.",
            ]))
            form.add_button(ui.button(f"Get my license · {money.fmt(LICENSE_FEE)}", "It's yours for good"), icon=LICENSE_ICON,
                            on_click=lambda p: (self.issue_license(p), self.license_page(p)))
        else:
            issued = time.strftime("%d %b %Y", time.gmtime(lic.get("issued", 0)))
            status = "§aVALID" if lic.get("status") == "valid" else "§cSUSPENDED"
            card = "\n".join(["§l§fGALAXYSMP DRIVER LICENSE§r", "", ui.kv("Name", lic.get("name", player.name)), ui.kv("No.", lic["number"]),
                              ui.kv("Issued", issued), ui.kv("Status", status)])
            extra = "§7Talk to staff to get it back." if lic.get("status") != "valid" else "§7Show it with pride. Drive safe."
            form = ActionForm(title=ui.title("Driver's license", "money"), content=ui.page([card, extra]))
        ui.back(form, self.dmv)
        player.send_form(form)

    def showroom(self, player):
        form = ActionForm(title=ui.title("Buy a car", "money"), content=ui.page([
            ui.intro(f"Every car comes registered with its own number plate. You can own {MAX_CARS}."),
            ui.kv("Your money", money.fmt(self.eco.get(player.xuid)))]))
        for m, (name, price, seats, speed, about) in enumerate(MODELS):
            form.add_button(ui.button(f"{name} · {money.fmt(price)}", f"{seats} seats · {about}"), icon=ICON,
                            on_click=lambda p, m=m: self.pick_color(p, m))
        ui.back(form, self.dmv)
        player.send_form(form)

    def pick_color(self, player, m, then=None):
        name, price, seats, speed, about = MODELS[m]
        then = then or (lambda p, c: self.confirm_buy(p, m, c))
        form = ActionForm(title=ui.title(name, "money"), content=ui.page([
            ui.intro(about), ui.kv("Seats", seats) + "\n" + ui.kv("Speed", speed_dots(speed)) + "\n" + ui.kv("Price", money.fmt(price)),
            "§7Pick a colour."]))
        for c, cname in enumerate(COLORS):
            form.add_button(f"§l{COLOR_CODES[c]}■ §r§l{cname}", on_click=lambda p, c=c: then(p, c))
        ui.back(form, self.showroom)
        player.send_form(form)

    def confirm_buy(self, player, m, c):
        name, price = MODELS[m][0], MODELS[m][1]
        form = ActionForm(title=ui.title("Confirm", "money"), content=ui.page([
            ui.intro(f"A new {COLORS[c]} {name}, registered to you."),
            ui.kv("Price", money.fmt(price)) + "\n" + ui.kv("You have", money.fmt(self.eco.get(player.xuid))),
            "" if self.can_drive(player) else "§eYou'll also need a driver's license to drive it."]))
        form.add_button(ui.button(f"Buy it · {money.fmt(price)}", "Keys and plate included", "§a"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.buy(p, m, c))
        ui.back(form, lambda p: self.pick_color(p, m))
        player.send_form(form)

    def buy(self, player, m, c):
        if len(self.mine(player.xuid)) >= MAX_CARS and not player.is_op:
            return ui.say(player, "bad", f"You can own {MAX_CARS} cars. Sell one back at the DMV first.")
        name, price = MODELS[m][0], MODELS[m][1]
        if not self.eco.charge(player, price):
            return ui.say(player, "bad", f"You need {money.fmt(price)} for a {name}.")
        car = {"xuid": str(player.xuid), "name": player.name, "model": m, "color": c, "plate": self.new_plate(),
               "bought": time.time(), "paid": 0 if player.is_op else price, "locked": True, "keys": {}}
        cur = self.db.execute("INSERT INTO cars (xuid, data) VALUES (?, ?)", (car["xuid"], json.dumps(car)))
        self.db.commit()
        cid = cur.lastrowid
        self.cars[cid] = car
        player.send_message(f"§a§lCongratulations!§r §fYour new {car_name(car)} is registered with plate §b{car['plate']}§f.")
        self.celebrate(player, "§bNew car!", f"§f{car_name(car)} · {car['plate']}")
        form = ActionForm(title=ui.title("It's yours!", "money"), content=ui.page([
            ui.intro(f"Your {car_name(car)} is ready. Plate {car['plate']}."),
            "§7Bring it out any time with §f/car§7." + ("" if self.can_drive(player) else " §eGet a driver's license before you drive.")]))
        form.add_button(ui.button("Drive it home", "Bring it out here"), icon=ICON, on_click=lambda p: self.bring(p, cid))
        if not self.license(player.xuid):
            form.add_button(ui.button("Get a driver's license", money.fmt(LICENSE_FEE)), icon=LICENSE_ICON, on_click=self.license_page)
        ui.close(form, "Later")
        player.send_form(form)

    def registration(self, player):
        mine = self.mine(player.xuid)
        form = ActionForm(title=ui.title("Registration", "money"), content=ui.intro("Pick a car to repaint it, give it a custom plate or sell it back."))
        for cid in mine:
            car = self.cars[cid]
            form.add_button(ui.button(car_name(car), car["plate"]), icon=ICON, on_click=lambda p, c=cid: self.reg_page(p, c))
        ui.back(form, self.dmv)
        player.send_form(form)

    def reg_page(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        back_for = int(car.get("paid", 0) * SELL_BACK)
        form = ActionForm(title=ui.title(car_name(car), "money"), content=ui.page([
            ui.intro(f"Plate {car['plate']}"),
            ui.kv("Repaint", money.fmt(REPAINT_FEE)) + "\n" + ui.kv("Custom plate", money.fmt(PLATE_FEE)) + "\n" + ui.kv("Sell back", money.fmt(back_for))]))
        form.add_button(ui.button(f"Repaint · {money.fmt(REPAINT_FEE)}", "Any of the 8 colours"), icon="textures/ui/gsmp_mi_skins",
                        on_click=lambda p: self.pick_color(p, car["model"], then=lambda p2, c: self.repaint(p2, cid, c)))
        form.add_button(ui.button(f"Custom plate · {money.fmt(PLATE_FEE)}", "Up to 7 letters and numbers"), icon="textures/ui/gsmp_mi_tag",
                        on_click=lambda p: self.plate_form(p, cid))
        form.add_button(ui.button(f"Sell it back · {money.fmt(back_for)}", "Half of what you paid"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda p: self.confirm_sell(p, cid))
        ui.back(form, self.registration)
        player.send_form(form)

    def repaint(self, player, cid, c):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        if c == car["color"]:
            ui.say(player, "info", "It's already that colour.")
            return self.reg_page(player, cid)
        if not self.eco.charge(player, REPAINT_FEE):
            return ui.say(player, "bad", f"A repaint costs {money.fmt(REPAINT_FEE)}.")
        car["color"] = c
        self.save_car(cid)
        if cid in self.out:
            self.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:paint_{c}")
        ui.say(player, "good", f"Your car is {COLORS[c]} now.")
        self.reg_page(player, cid)

    def plate_form(self, player, cid):
        car = self.cars[cid]

        def submit(p, data):
            try:
                raw = json.loads(data)[0]
            except (ValueError, TypeError, IndexError):
                return
            self.set_plate(p, cid, raw)
        player.send_form(ModalForm(title=ui.title("Custom plate", "money"), controls=[
            TextInput(f"New plate ({money.fmt(PLATE_FEE)}). 2 to 7 letters, numbers and spaces.", "e.g. GALAXY1", car["plate"])],
            submit_button="Order plate", on_submit=submit))

    def set_plate(self, player, cid, raw):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        plate = clean_plate(raw)
        if plate is None:
            ui.say(player, "bad", "Plates have 2 to 7 letters, numbers and spaces.")
            return self.plate_form(player, cid)
        flt = getattr(self.plugin, "chatfilter", None)
        try:
            rude = bool(flt and flt.bad_spans(plate))
        except Exception:
            rude = False
        if rude:
            return ui.say(player, "bad", "The DMV won't print that plate.")
        if self.plate_taken(plate, but=cid):
            ui.say(player, "bad", f"{plate} is already on another car.")
            return self.plate_form(player, cid)
        if not self.eco.charge(player, PLATE_FEE):
            return ui.say(player, "bad", f"A custom plate costs {money.fmt(PLATE_FEE)}.")
        car["plate"] = plate
        self.save_car(cid)
        out = self.out.get(cid)
        if out is not None:
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.setup(cid, out["aid"]), delay=1)
        ui.say(player, "good", f"New plate: {plate}.")
        self.reg_page(player, cid)

    def confirm_sell(self, player, cid):
        car = self.cars[cid]
        back_for = int(car.get("paid", 0) * SELL_BACK)
        form = ActionForm(title=ui.title("Sell it back?", "money"), content=ui.intro(
            f"The DMV pays {money.fmt(back_for)} for your {car_name(car)} ({car['plate']}). This can't be undone."))
        form.add_button(ui.button(f"Sell · {money.fmt(back_for)}", "The car and its keys are gone", "§c"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda p: self.sell(p, cid))
        ui.back(form, lambda p: self.reg_page(p, cid))
        player.send_form(form)

    def sell(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        if cid in self.out:
            self.put_away(cid, quiet=True)
        back_for = int(car.get("paid", 0) * SELL_BACK)
        self.cars.pop(cid, None)
        self.db.execute("DELETE FROM cars WHERE id = ?", (cid,))
        self.db.commit()
        if back_for:
            self.eco.credit(player, back_for)
        ui.say(player, "good", f"Sold your {car_name(car)} for {money.fmt(back_for)}.")
        self.dmv(player)

    def staff_list(self, player):
        if not player.is_op:
            return
        rows = sorted(self.licenses.items(), key=lambda kv: kv[1].get("name", "").lower())
        form = ActionForm(title=ui.title("Licenses", "staff"), content=ui.intro(
            f"{len(rows)} driver's licenses. Tap one to suspend, restore or revoke it. Also: /dmv license <player> suspend|restore|revoke"))
        for x, lic in rows[:60]:
            form.add_button(ui.button(lic.get("name", "?"), f"{lic['number']} · {'valid' if lic.get('status') == 'valid' else 'suspended'}"),
                            icon=LICENSE_ICON, on_click=lambda p, x=x: self.staff_license(p, x))
        ui.back(form, self.dmv)
        player.send_form(form)

    def staff_license(self, player, x):
        lic = self.licenses.get(x)
        if lic is None:
            return self.staff_list(player)
        cars = [car_name(self.cars[c]) + " " + self.cars[c]["plate"] for c in self.mine(x)]
        form = ActionForm(title=ui.title(lic.get("name", "?"), "staff"), content=ui.page([
            ui.kv("License", lic["number"]) + "\n" + ui.kv("Status", lic.get("status", "valid")),
            ui.kv("Cars", ", ".join(cars) or "none")]))
        name = lic.get("name", "")
        if lic.get("status") == "valid":
            form.add_button(ui.button("Suspend", "They can't drive until restored"), icon="textures/ui/gsmp_mi_lock",
                            on_click=lambda p: (self.set_license(p, name, "suspend"), self.staff_license(p, x)))
        else:
            form.add_button(ui.button("Restore", "They can drive again"), icon="textures/ui/gsmp_mi_unlock",
                            on_click=lambda p: (self.set_license(p, name, "restore"), self.staff_license(p, x)))
        form.add_button(ui.button("Revoke", "They'll have to pay for a new one", "§c"), icon="textures/ui/gsmp_mi_trash",
                        on_click=lambda p: (self.set_license(p, name, "revoke"), self.staff_list(p)))
        ui.back(form, self.staff_list)
        player.send_form(form)

    # ---------- profile ----------
    def profile_lines(self, xuid):
        mine = self.mine(xuid)
        if not mine and not self.license(xuid):
            return []
        out = [f"§l§fMy Cars§r §7({len(mine)})"] + [f"§b• §f{car_name(self.cars[c])} §7{self.cars[c]['plate']}" for c in mine]
        out.append(f"§7Driver's license: {self.license_line(xuid)}")
        return out
