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
    Crashes     driving into a wall fast (a sudden stop at 25 km/h or more with a block in front) breaks the car: nobody
                gets hurt, but it won't start. Call a tow truck from /car (it goes to the DMV), then repair it at the DMV.
                Insurance pays its share of the tow and the repair.
    Insurance   Galaxy Insurance (the server's own, at the DMV) or a plan sold by any company or bank: its Founder or
                Co-Founder sets the weekly price and how much of a claim it pays (/car > Insurance). Premiums go to the
                company's bank account; claims are paid from its owner's balance (the server covers what they can't).
                Policies renew every 7 days while the owner has the money (charged when they're online).
    Parking     meters, garages, tickets, towing and the impound are in parking.py. An impounded car can't be brought out.
    Fuel        every car has a tank (0-100%) that empties as it drives. Fill up at a gas station (fuel.py: Fuel Pumps
                players own), or call emergency fuel from /car when you're stuck.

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
# Prices (Dec 22 2026 rescale, one scale for the whole server: an hour of mixed play is about $250, a week of an hour a
# day about $2,000): a Golf Cart is a few days, a Sedan about a week, the Sports Car about a month.
# Cars bought before keep what was paid (selling back uses that).
    ("Golf Cart", 100000, 2, 1, "Small and easy. Great for spawn and the Shop District."),
    ("Sedan", 250000, 4, 3, "The everyday car. Room for four."),
    ("Sports Car", 800000, 2, 4, "The fastest car on the server. Convertible."),
    ("Pickup", 300000, 4, 2, "Two in the cab, two in the back. Carries some cargo."),
    ("Box Truck", 500000, 2, 2, "A big cargo box for business deliveries."),
    ("Semi Truck", 1000000, 2, 1, "A long trailer: the most cargo of all."),
    ("Fire Truck", 1200000, 4, 3, "The fire department's (firedept.py)."),
]
NOT_SOLD = {6}                 # models the DMV doesn't sell
CARGO_STACKS = [1, 3, 0, 9, 27, 54, 0]   # stacks of cargo each model carries (freight.py)
COLORS = ["Galaxy Blue", "Red", "Black", "White", "Silver", "Green", "Yellow", "Purple",
          # special paints: only from a tuning shop (tuning.py)
          "Matte Black", "Chrome", "Gold", "Hot Pink", "Sunset Orange", "Teal"]
COLOR_CODES = ["§9", "§c", "§8", "§f", "§7", "§2", "§e", "§5", "§0", "§f", "§6", "§d", "§6", "§3"]
BASIC_COLORS = 8               # the DMV paints the first 8; the rest are special paints
TUNE_NAMES = ["Stock", "Stage 1", "Stage 2", "Stage 3"]   # engine tune (the add-on's galaxysmp:tune: +10% speed a stage)
HORN_ITEM = "galaxysmp:car_horn"
# horn key -> (name, sound, pitch)
HORNS = {
    "classic": ("Classic", "note.didgeridoo", 1.4),
    "air": ("Air Horn", "raid.horn", 1.6),
    "goat": ("Goat Horn", "horn.call.0", 1.0),
    "melody": ("Melody", "note.pling", 1.0),
    "bell": ("Bell", "note.bell", 1.2),
}
LICENSE_FEE = 15000            # $150
REPAINT_FEE = 15000            # $150
PLATE_FEE = 50000              # $500 for a custom plate
SELL_BACK = 0.5                # the DMV buys a car back for half of what was paid
MAX_CARS = 3
DMV_RANGE = 16                 # blocks from a DMV desk (NPC) where /dmv works
DRIVER_RANGE = 4.0             # the driver walked further than this from the car: engine off
TOW_FEE = 7500                 # $75
REPAIR_PCT = 10                # a repair costs 10% of the car's price
CRASH_SPEED = 7.0              # blocks a second (25 km/h): stopping dead from this fast into a block is a crash
BLOCKS_PER_PCT = [60, 45, 35, 40, 30, 22, 40]   # how far each model goes on 1% of its tank
EMERGENCY_PCT = 10             # emergency fuel: 10% of a tank...
EMERGENCY_FEE = 4000           # ...for $40
WEEK = 7 * 86400
SERVER_PLAN = "galaxy"         # Galaxy Insurance, the server's own plan (sold at the DMV)
SERVER_WEEKLY = 10000          # $100 a week (shown when no car is picked; a car's own price is below)
SERVER_WEEKLY_BP = 150         # Galaxy Insurance costs 1.5% of the car's price a week...
SERVER_WEEKLY_MIN = 1500       # ...and at least $15 (a Golf Cart $15, a Sedan $37.50, a Sports Car $120)
SERVER_COVER = 80              # pays 80% of a claim
COVER_CHOICES = [25, 50, 75, 80, 90, 100]
MAX_WEEKLY = 100000            # $1,000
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


def repair_cost(car):
    return MODELS[car["model"]][1] * REPAIR_PCT // 100


def burn(model, blocks):
    """How much of the tank (percent) a model uses driving this many blocks."""
    return blocks / BLOCKS_PER_PCT[model]


def is_crash(prev_speed, speed, blocked):
    """Stopping dead (from CRASH_SPEED or faster to almost nothing in half a second) with a block in front."""
    return prev_speed >= CRASH_SPEED and speed < 1.0 and blocked


def kmh(blocks_per_second):
    return round(blocks_per_second * 3.6)


def fuel_of(car):
    return float(car.get("fuel", 100.0))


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
            CREATE TABLE IF NOT EXISTS car_insurers (id TEXT PRIMARY KEY, data TEXT);
        """)
        self.db.commit()
        self.cars = {cid: json.loads(d) for cid, d in self.db.execute("SELECT id, data FROM cars").fetchall()}
        self.licenses = {x: json.loads(d) for x, d in self.db.execute("SELECT xuid, data FROM licenses").fetchall()}
        self.plans = {k: json.loads(d) for k, d in self.db.execute("SELECT id, data FROM car_insurers").fetchall()}   # company plans
        self.motion = {}       # car id -> (x, y, z, speed, heading x, heading z) at the last check, while someone drives it
        self.quest_blocks = {}  # driver xuid -> blocks driven not yet counted towards quests
        self.billed = 0.0      # when insurance was last billed
        self.out = {}          # car id -> {"aid", "x", "y", "z", "at"}: cars in the world right now (runtime ids: never kept over a restart)
        self.fresh = {}        # actor id -> when it was summoned (not tagged yet: the scan leaves it alone for a moment)
        self.driving = {}      # car id -> xuid of the driver we started the engine for
        self.recent = {}       # car id -> when a driver last got in (the taken tag can be half a second behind)
        self.expecting = None  # car id being summoned right now
        self.last_out = {}     # xuid -> when they last brought a car out
        self.honked = {}       # car id -> when its horn last sounded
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

    def dmv_income(self, player, cents, what):
        """What a player pays the DMV goes to the government's DMV agency (or the government). Buying a car doesn't."""
        bank = getattr(self.plugin, "bank", None)
        if bank is not None and hasattr(bank, "government_income"):
            bank.government_income(cents, f"DMV: {what} ({player.name})", "dmv", player)

    def issue_license(self, player):
        x = str(player.xuid)
        lic = self.license(x)
        if lic is not None:
            return ui.say(player, "info", "You already have a driver's license.") if lic.get("status") == "valid" else \
                ui.say(player, "bad", "Your license is suspended. Talk to staff to get it back.")
        if self.needs_id(player):
            return ui.say(player, "bad", "Get an ID first. The DMV makes one for you right here.")
        school = getattr(self.plugin, "school", None)
        if school is not None and not player.is_op and not school.has(x, "driving"):
            return ui.say(player, "bad", "Pass Driving School first. It's free: type /school or visit the school.")
        if not self.eco.charge(player, LICENSE_FEE):
            return ui.say(player, "bad", f"A driver's license costs {money.fmt(LICENSE_FEE)}.")
        self.dmv_income(player, LICENSE_FEE, "Driver's license")
        taken = {l.get("number") for l in self.licenses.values()}
        number = next(n for n in (f"GS-{random.randrange(100000, 1000000)}" for _ in range(1000)) if n not in taken)
        self.licenses[x] = {"name": player.name, "number": number, "issued": time.time(), "status": "valid"}
        self.save_license(x)
        player.send_message(f"§a§lYou passed!§r §fHere's your driver's license, §b{number}§f. §7Drive safe.")
        self.celebrate(player, "§bDriver's license", f"§fNo. {number}")
        return True

    # ---------- IDs (govrecords.py) ----------
    def id_number(self, xuid):
        rec = getattr(self.plugin, "govrecords", None)
        return rec.number(xuid) if rec is not None else None

    def needs_id(self, player):
        rec = getattr(self.plugin, "govrecords", None)
        return rec is not None and rec.needs_id(player.xuid)

    def id_page(self, player):
        from endstone_galaxylink.govrecords import ID_FEE
        number = self.id_number(player.xuid)
        if number:
            card = "\n".join(["§l§fGALAXYSMP ID§r", "", ui.kv("Name", player.name), ui.kv("No.", number)])
            form = ActionForm(title=ui.app_title("cars", "ID", "money"), content=ui.page([card, "§7See it any time in the Government app: gov.galaxymc.us."]))
        else:
            form = ActionForm(title=ui.app_title("cars", "ID", "money"), content=ui.page([
                ui.intro("Your ID shows your gamertag and a number. You need it for a driver's license, to start a company and for a bank loan."),
                ui.kv("Fee", money.fmt(ID_FEE))]))
            form.add_button(ui.button(f"Get my ID · {money.fmt(ID_FEE)}", "It's yours for good"), icon=LICENSE_ICON,
                            on_click=lambda p: self.plugin.govrecords.make_id(p, self.id_page))
        ui.back(form, self.dmv)
        player.send_form(form)

    def driving_school_line(self, player):
        school = getattr(self.plugin, "school", None)
        if school is None or school.has(player.xuid, "driving"):
            return "§aPassed"
        return "§eNot yet §7(free, /school)"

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
            self.motion.pop(cid, None)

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
    def department(self, player, car):
        """A Fire Truck, and this player is a firefighter on duty."""
        fd = getattr(self.plugin, "fire", None)
        return car.get("dept") == "fire" and fd is not None and fd.can_use_truck(player)

    def bring(self, player, cid, force=False, at=None):
        """force: a car the player doesn't own (a test drive from a dealership, dealer.py; a Fire Truck).
        at: an exact spot, (x, y, z, yaw), instead of in front of the player (the fire station's truck bay)."""
        car = self.cars.get(cid)
        if car is None or (not force and car["xuid"] != str(player.xuid) and not player.is_op):
            return
        if car.get("impound"):
            return ui.say(player, "bad", "This car is in the impound. Settle its tickets in /police, then pick it up at a Police Desk or the DMV.")
        if car.get("broken"):
            return ui.say(player, "bad", "This car is broken. " + ("Repair it at the DMV." if car.get("at_dmv") else "Call a tow truck in /car first."))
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
        yaw = l.yaw
        if at is not None:
            x, y, z, yaw = at
        elif self.clear(player, x + dx, y, z + dz):
            x, z = x + dx, z + dz
        self.expecting = cid
        try:
            self.cmd(f"execute in overworld run summon {CAR} {x:.2f} {y:.2f} {z:.2f} {yaw:.1f} 0 galaxysmp:spawn_{car['model']}_{car['color']}",
                     quiet=False)
        finally:
            self.expecting = None
        if cid not in self.out:
            return ui.say(player, "bad", "Your car couldn't be brought here. Try a more open spot.")
        self.out[cid].update({"x": x, "y": y, "z": z})
        ui.say(player, "good", f"{'The Fire Truck' if car.get('dept') else f'Your {car_name(car)}'} ({car['plate']}) is here. Tap it to get in.")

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
        if car.get("tune"):
            self.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:tune_{int(car['tune'])}")

    # ---------- the horn ----------
    def on_use(self, event):
        """PlayerInteractEvent with the Car Horn: honk the car this player is driving."""
        from endstone_galaxylink.borders import item_id
        if item_id(event.item) != HORN_ITEM:
            return False
        p = event.player
        x = str(p.xuid)
        cid = next((c for c, d in self.driving.items() if d == x), None)
        now = time.time()
        if cid is None:
            try:
                p.send_tip("§7Use the horn while driving.")
            except Exception:
                pass
            return True
        if now - self.honked.get(cid, 0) < 0.8:
            return True
        self.honked[cid] = now
        name, sound, pitch = HORNS.get(self.cars[cid].get("horn") or "classic", HORNS["classic"])
        self.cmd(f"execute in overworld as @e[type={CAR},tag={TAG}_{cid}] at @s run playsound {sound} @a ~ ~ ~ 2 {pitch}")
        return True

    def give_horn(self, player):
        try:
            for slot in range(36):
                it = player.inventory.get_item(slot)
                if it is not None and str(getattr(it.type, "id", it.type)) == HORN_ITEM:
                    return ui.say(player, "info", "You already have a Car Horn.")
        except Exception:
            pass
        try:
            money.give(player, money.make_stacks(HORN_ITEM, 1))
            ui.say(player, "good", "Here's your Car Horn. Hold it and press use while driving to honk.")
        except Exception:
            ui.say(player, "bad", "Make room in your inventory first.")

    def put_away(self, cid, quiet=False, player=None):
        if player is not None and (self.cars.get(cid) or {}).get("broken"):
            return ui.say(player, "bad", "A crashed car can only be towed to the DMV.")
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
        if car.get("dept") == "fire" and player.is_sneaking and self.department(player, car):
            event.is_cancelled = True
            from endstone_galaxylink.safety import later
            later(self.plugin, player, self.plugin.fire.shift_page, 1)
            return True
        if player.is_sneaking and (owner or player.is_op):
            event.is_cancelled = True
            from endstone_galaxylink.safety import later
            later(self.plugin, player, lambda p: self.car_page(p, cid), 1)
            return True
        parking = getattr(self.plugin, "parking", None)
        if player.is_sneaking and parking is not None and parking.on_car_tap(player, cid):   # an officer: tickets and towing
            event.is_cancelled = True
            return True
        has_key = owner or x in car.get("keys", {}) or player.is_op or self.department(player, car)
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
        if car.get("broken"):
            event.is_cancelled = True
            ui.say(player, "bad", "This Fire Truck crashed. Call another one from the station." if car.get("dept") else
                   "This car crashed and won't start. Call a tow truck in /car to take it to the DMV.")
            return True
        if fuel_of(car) <= 0:
            event.is_cancelled = True
            ui.say(player, "bad", "The tank is empty. Fill up at a gas station, or get emergency fuel in /car.")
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
        if now - self.billed > 60:
            self.billed = now
            self.bill_insurance()
            freight = getattr(self.plugin, "freight", None)
            if freight is not None:
                freight.expire()
        for cid, xuid in list(self.driving.items()):
            p, o = self.online(xuid), self.out.get(cid)
            if o is None:
                self.driving.pop(cid, None)
                continue
            if self.drive_step(cid, o, p):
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
        parking = getattr(self.plugin, "parking", None)
        if sub == "parking" and parking is not None:
            return parking.find(sender)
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
        form = ActionForm(title=ui.app_title("cars", "My Cars", "home"), content=ui.page(lines))
        for cid in mine:
            car = self.cars[cid]
            state = ("§cImpounded§8" if car.get("impound") else "§cCrashed§8" if car.get("broken") else "Out" if cid in self.out else "In the garage") + f" · fuel {fuel_of(car):.0f}%"
            form.add_button(ui.button(f"{car_name(car)}", f"{car['plate']} · {state}"), icon=ICON, on_click=lambda p, c=cid: self.car_page(p, c))
        form.add_button(ui.button("Insurance", "Cover for crashes, or sell it as a company"), icon="textures/ui/gsmp_mi_shield", on_click=self.insurance)
        freight = getattr(self.plugin, "freight", None)
        if freight is not None:
            n = sum(1 for j in freight.jobs.values() if not j.get("driver"))
            form.add_button(ui.button("Freight jobs", f"{n} open · drive goods between businesses"), icon="textures/ui/gsmp_mi_truck",
                            on_click=freight.board)
        parking = getattr(self.plugin, "parking", None)
        if parking is not None and parking.lots:
            form.add_button(ui.button("Find parking", "Garages and meters, closest first"), icon="textures/ui/gsmp_mi_map", on_click=parking.find)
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
        broken = car.get("broken")
        if broken:
            where = "At the DMV" if car.get("at_dmv") else f"Crashed near {broken['x']}, {broken['z']}"
        if car.get("impound"):
            where = "§cIn the impound"
        plan, _ = self.policy(car)
        lines = [ui.intro(f"{MODELS[car['model']][2]} seats · speed {speed_dots(MODELS[car['model']][3])}"),
                 "\n".join([ui.kv("Plate", car["plate"]), ui.kv("Colour", COLOR_CODES[car["color"]] + COLORS[car["color"]]),
                            ui.kv("Where", where), ui.kv("Fuel", ui.meter(round(fuel_of(car)), 100, 10, "§a" if fuel_of(car) >= 20 else "§c") + "§7%"),
                            ui.kv("Condition", "§cCrashed: won't start" if broken else "§aGood"),
                            ui.kv("Engine", TUNE_NAMES[int(car.get("tune") or 0)]),
                            ui.kv("Horn", HORNS.get(car.get("horn") or "classic", HORNS["classic"])[0]),
                            ui.kv("Cargo", self.plugin.freight.cargo_line(car) if getattr(self.plugin, "freight", None) else "§7None"),
                            ui.kv("Insurance", f"{plan['name']} ({plan['cover']}%)" if plan else "§7None"),
                            ui.kv("Doors", "Locked" if car.get("locked", True) else "§aUnlocked"),
                            ui.kv("Keys given", ", ".join(keys.values()) or "nobody")])]
        if car["xuid"] != str(player.xuid):
            lines.append(f"§7Staff view: this is {car.get('name', '?')}'s car.")
        lines.append("§8Locked: only you and people with a key can get in. Unlocked: anyone can ride, only key holders can drive.")
        form = ActionForm(title=ui.app_title("cars", car_name(car), "home"), content=ui.page(lines))
        mine = car["xuid"] == str(player.xuid)
        parking = getattr(self.plugin, "parking", None)
        if out and not mine and parking is not None:
            form.add_button(ui.button("Police actions", "Ticket or tow it"), icon="textures/ui/gsmp_mi_shield", on_click=lambda p: parking.police_page(p, cid))
        if car.get("impound"):
            if mine and parking is not None:
                form.add_button(ui.button("Get it back", "Its tickets and where to pick it up", "§e"), icon="textures/ui/gsmp_mi_truck",
                                on_click=lambda p: parking.impound_page(p, cid))
        elif broken and not car.get("at_dmv") and mine:
            share, ins = self.split(car, TOW_FEE)
            form.add_button(ui.button(f"Call a tow truck · {money.fmt(share)}", "Takes it to the DMV for repair" + (" (insured)" if ins else "")),
                            icon="textures/ui/gsmp_mi_warning", on_click=lambda p: self.tow(p, cid))
        elif broken and mine:
            form.add_button(ui.button("Repair it at the DMV", f"{money.fmt(self.split(car, repair_cost(car))[0])} for you"), icon=LICENSE_ICON,
                            on_click=lambda p: self.dmv_command(p, []))
        else:
            if mine:
                form.add_button(ui.button("Bring it here", "It appears in front of you"), icon=ICON, on_click=lambda p: self.bring(p, cid))
            if out:
                form.add_button(ui.button("Put it away", "Back to your garage"), icon="textures/ui/gsmp_mi_home",
                                on_click=lambda p: (self.put_away(cid, player=p), None)[1])
            if fuel_of(car) < 100 - EMERGENCY_PCT:
                form.add_button(ui.button(f"Emergency fuel · {money.fmt(EMERGENCY_FEE)}", f"+{EMERGENCY_PCT}% by fuel truck (stations are cheaper)"),
                                icon="textures/ui/gsmp_mi_fuel", on_click=lambda p: self.emergency_fuel(p, cid))
        locked = car.get("locked", True)
        form.add_button(ui.button("Unlock the doors" if locked else "Lock the doors", "Anyone can ride, key holders drive" if locked
                                  else "Only you and key holders get in"),
                        icon="textures/ui/gsmp_mi_unlock" if locked else "textures/ui/gsmp_mi_lock", on_click=lambda p: self.toggle_lock(p, cid))
        form.add_button(ui.button("Keys", "Let a friend drive your car"), icon=KEY_ICON, on_click=lambda p: self.keys_page(p, cid))
        form.add_button(ui.button("Get a Car Horn", "Hold it while driving and press use to honk"), icon="textures/ui/gsmp_mi_music",
                        on_click=self.give_horn)
        if mine:
            form.add_button(ui.button("Insurance", f"{plan['name']}, {plan['cover']}%" if plan else "Not insured"),
                            icon="textures/ui/gsmp_mi_shield", on_click=lambda p: self.plans_for(p, cid))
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
        form = ActionForm(title=ui.app_title("cars", "Keys", "home"), content=ui.intro(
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
        player.send_form(ModalForm(title=ui.app_title("cars", "Give a key", "home"), controls=[Dropdown("Player", [n for _, n in names], 0)],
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
                 ui.kv("ID", f"§fNo. {self.id_number(player.xuid)}" if self.id_number(player.xuid) else "§7None") + "\n" + ui.kv("Driver's license", self.license_line(player.xuid)) + "\n" + ui.kv("Your cars", f"{len(mine)}/{MAX_CARS}")]
        form = ActionForm(title=ui.app_title("dmv", "DMV", "money"), content=ui.page(lines))
        if getattr(self.plugin, "govrecords", None) is not None:
            have = self.id_number(player.xuid)
            form.add_button(ui.button("My ID" if have else "Get an ID", f"No. {have}" if have else "For a license, a company or a loan"), icon=LICENSE_ICON, on_click=self.id_page)
        form.add_button(ui.button("Driver's license", "Needed to drive any car" if not self.license(player.xuid) else "See your license"),
                        icon=LICENSE_ICON, on_click=self.license_page)
        form.add_button(ui.button("Buy a car", "Cars, pickups and trucks"), icon=ICON, on_click=self.showroom)
        parking = getattr(self.plugin, "parking", None)
        for cid in (parking.impounded(player.xuid) if parking is not None else []):
            form.add_button(ui.button("Get your car back", f"{self.cars[cid]['plate']} is in the impound", "§e"), icon="textures/ui/gsmp_mi_truck",
                            on_click=lambda p, c=cid: parking.impound_page(p, c))
        fix = [c for c in mine if self.cars[c].get("broken") and self.cars[c].get("at_dmv")]
        if fix:
            form.add_button(ui.button("Repairs", f"{len(fix)} car{'s' if len(fix) != 1 else ''} waiting to be fixed", "§e"),
                            icon="textures/ui/gsmp_mi_build", on_click=self.repairs)
        if mine:
            form.add_button(ui.button("Registration", "Repaint, custom plate, sell back"), icon=KEY_ICON, on_click=self.registration)
        form.add_button(ui.button("Insurance", "Galaxy Insurance and company plans"), icon="textures/ui/gsmp_mi_shield", on_click=self.insurance)
        stations = getattr(self.plugin, "fuel", None)
        if stations is not None:
            form.add_button(ui.button("Open a gas station", f"Buy a Fuel Pump · {money.fmt(stations.PUMP_PRICE)}"), icon="textures/ui/gsmp_mi_fuel",
                            on_click=stations.buy_pump)
        tuning = getattr(self.plugin, "tuning", None)
        if tuning is not None:
            form.add_button(ui.button("Open a tuning shop", f"Buy a Tuning Station · {money.fmt(tuning.STATION_PRICE)}"),
                            icon="textures/ui/gsmp_mi_wrench", on_click=tuning.buy_station)
        dealers = getattr(self.plugin, "dealers", None)
        if dealers is not None:
            form.add_button(ui.button("Open a car dealership", f"Buy a Dealer Desk · {money.fmt(dealers.DESK_PRICE)}"),
                            icon="textures/ui/gsmp_mi_store", on_click=dealers.buy_desk)
        freight = getattr(self.plugin, "freight", None)
        if freight is not None:
            form.add_button(ui.button("Open a loading dock", f"For your company's deliveries · {money.fmt(freight.DOCK_PRICE)}"),
                            icon="textures/ui/gsmp_mi_box", on_click=freight.buy_dock)
        if parking is not None:
            form.add_button(ui.button("Open a parking garage", f"Buy a Pay Station · {money.fmt(parking.STATION_PRICE)}"),
                            icon=ICON, on_click=parking.buy_station)
        if player.is_op:
            form.add_button(ui.button("Licenses (staff)", f"{len(self.licenses)} issued"), icon="textures/ui/gsmp_mi_shield", on_click=self.staff_list)
        ui.close(form)
        player.send_form(form)

    def license_page(self, player):
        lic = self.license(player.xuid)
        if lic is None:
            form = ActionForm(title=ui.app_title("dmv", "Driver's license", "money"), content=ui.page([
                ui.intro("You need a license to drive any car, even your own. Passengers don't."),
                ui.kv("Fee", money.fmt(LICENSE_FEE)) + ("\n" + ui.kv("ID", "§eGet one first, at this desk") if self.needs_id(player) else "") + "\n" + ui.kv("Driving School", self.driving_school_line(player)),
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
            form = ActionForm(title=ui.app_title("dmv", "Driver's license", "money"), content=ui.page([card, extra]))
        ui.back(form, self.dmv)
        player.send_form(form)

    def showroom(self, player):
        form = ActionForm(title=ui.app_title("cars", "Buy a car", "money"), content=ui.page([
            ui.intro(f"Every car comes registered with its own number plate. You can own {MAX_CARS}."),
            ui.kv("Your money", money.fmt(self.eco.get(player.xuid)))]))
        for m, (name, price, seats, speed, about) in enumerate(MODELS):
            if m in NOT_SOLD:
                continue
            form.add_button(ui.button(f"{name} · {money.fmt(price)}", f"{seats} seats · {about}"), icon=ICON,
                            on_click=lambda p, m=m: self.pick_color(p, m))
        ui.back(form, self.dmv)
        player.send_form(form)

    def pick_color(self, player, m, then=None):
        name, price, seats, speed, about = MODELS[m]
        then = then or (lambda p, c: self.confirm_buy(p, m, c))
        form = ActionForm(title=ui.app_title("cars", name, "money"), content=ui.page([
            ui.intro(about), ui.kv("Seats", seats) + "\n" + ui.kv("Speed", speed_dots(speed)) + "\n" + ui.kv("Price", money.fmt(price)),
            "§7Pick a colour."]))
        for c, cname in enumerate(COLORS[:BASIC_COLORS]):
            form.add_button(f"§l{COLOR_CODES[c]}■ §r§l{cname}", on_click=lambda p, c=c: then(p, c))
        ui.back(form, self.showroom)
        player.send_form(form)

    def confirm_buy(self, player, m, c):
        name, price = MODELS[m][0], MODELS[m][1]
        form = ActionForm(title=ui.app_title("cars", "Confirm", "money"), content=ui.page([
            ui.intro(f"A new {COLORS[c]} {name}, registered to you."),
            ui.kv("Price", money.fmt(price)) + "\n" + ui.kv("You have", money.fmt(self.eco.get(player.xuid))),
            "" if self.can_drive(player) else "§eYou'll also need a driver's license to drive it."]))
        form.add_button(ui.button(f"Buy it · {money.fmt(price)}", "Keys and plate included", "§a"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.buy(p, m, c))
        ui.back(form, lambda p: self.pick_color(p, m))
        player.send_form(form)

    def register(self, xuid, name, m, c, paid=0, extra=None):
        """A new registered car (a plate, a full tank) for this owner; returns its id. Used by car dealerships (dealer.py)."""
        car = {"xuid": str(xuid), "name": name, "model": m, "color": c, "plate": self.new_plate(), "bought": time.time(),
               "paid": int(paid), "locked": True, "keys": {}, "fuel": 100.0, **(extra or {})}
        cur = self.db.execute("INSERT INTO cars (xuid, data) VALUES (?, ?)", (car["xuid"], json.dumps(car)))
        self.db.commit()
        self.cars[cur.lastrowid] = car
        return cur.lastrowid

    def buy(self, player, m, c):
        if len(self.mine(player.xuid)) >= MAX_CARS and not player.is_op:
            return ui.say(player, "bad", f"You can own {MAX_CARS} cars. Sell one back at the DMV first.")
        name, price = MODELS[m][0], MODELS[m][1]
        if not self.eco.charge(player, price):
            return ui.say(player, "bad", f"You need {money.fmt(price)} for a {name}.")
        car = {"xuid": str(player.xuid), "name": player.name, "model": m, "color": c, "plate": self.new_plate(),
               "bought": time.time(), "paid": 0 if player.is_op else price, "locked": True, "keys": {}, "fuel": 100.0}
        cur = self.db.execute("INSERT INTO cars (xuid, data) VALUES (?, ?)", (car["xuid"], json.dumps(car)))
        self.db.commit()
        cid = cur.lastrowid
        self.cars[cid] = car
        player.send_message(f"§a§lCongratulations!§r §fYour new {car_name(car)} is registered with plate §b{car['plate']}§f.")
        self.celebrate(player, "§bNew car!", f"§f{car_name(car)} · {car['plate']}")
        form = ActionForm(title=ui.app_title("cars", "It's yours!", "money"), content=ui.page([
            ui.intro(f"Your {car_name(car)} is ready. Plate {car['plate']}."),
            "§7Bring it out any time with §f/car§7." + ("" if self.can_drive(player) else " §eGet a driver's license before you drive.")]))
        form.add_button(ui.button("Drive it home", "Bring it out here"), icon=ICON, on_click=lambda p: self.bring(p, cid))
        if not self.license(player.xuid):
            form.add_button(ui.button("Get a driver's license", money.fmt(LICENSE_FEE)), icon=LICENSE_ICON, on_click=self.license_page)
        ui.close(form, "Later")
        player.send_form(form)

    def registration(self, player):
        mine = self.mine(player.xuid)
        form = ActionForm(title=ui.app_title("cars", "Registration", "money"), content=ui.intro("Pick a car to repaint it, give it a custom plate or sell it back."))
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
        form = ActionForm(title=ui.app_title("cars", car_name(car), "money"), content=ui.page([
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
        self.dmv_income(player, REPAINT_FEE, "Repaint")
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
        player.send_form(ModalForm(title=ui.app_title("cars", "Custom plate", "money"), controls=[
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
        self.dmv_income(player, PLATE_FEE, "Custom plate")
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
        form = ActionForm(title=ui.app_title("cars", "Sell it back?", "money"), content=ui.intro(
            f"The DMV pays {money.fmt(back_for)} for your {car_name(car)} ({car['plate']}). This can't be undone."))
        form.add_button(ui.button(f"Sell · {money.fmt(back_for)}", "The car and its keys are gone", "§c"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda p: self.sell(p, cid))
        ui.back(form, lambda p: self.reg_page(p, cid))
        player.send_form(form)

    def sell(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        if car.get("cargo") or car.get("freight"):
            return ui.say(player, "bad", "Unload its cargo at a Loading Dock first.")
        if car.get("impound"):
            return ui.say(player, "bad", "It's in the impound. Get it back first.")
        if getattr(self.plugin, "moving", None) and self.plugin.moving.in_car(cid):
            return ui.say(player, "bad", "Unload the moving boxes first (Plot Manager > Moving day).")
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
        form = ActionForm(title=ui.app_title("cars", "Licenses", "staff"), content=ui.intro(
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
        form = ActionForm(title=ui.app_title("cars", lic.get("name", "?"), "staff"), content=ui.page([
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

    # ---------- fuel and crashes (every half second while someone drives) ----------
    def overworld(self):
        for d in self.plugin.server.level.dimensions:
            if "overworld" in d.name.lower():
                return d
        return None

    def blocked(self, x, y, z, dx, dz):
        """Is there a block just in front of the car (the way it was going)?"""
        n = math.hypot(dx, dz)
        if n < 1e-6:
            return False
        d = self.overworld()
        if d is None:
            return False
        fx, fz = dx / n, dz / n
        # only a block the car's box (1.8 wide) is touching: stopping on purpose a little before a wall isn't a crash
        for ahead in (1.0, 1.25):
            for up in (0.5, 1.2):
                try:
                    t = str(d.get_block_at(math.floor(x + fx * ahead), math.floor(y + up), math.floor(z + fz * ahead)).type)
                except Exception:
                    continue
                if not t.endswith("air") and "water" not in t:
                    return True
        return False

    def drive_step(self, cid, o, driver):
        """Fuel used since the last check, and crashes. True when the drive ended (crash or empty tank)."""
        car = self.cars.get(cid)
        if car is None:
            return False
        x, y, z = o.get("x"), o.get("y"), o.get("z")
        if x is None:
            return False
        prev = self.motion.get(cid)
        if prev is None:
            self.motion[cid] = (x, y, z, 0.0, 0.0, 0.0)
            return False
        px, py, pz, pspeed, hx, hz = prev
        dist = math.dist((x, z), (px, pz))
        speed = dist / 0.5
        if dist > 20:      # a teleport, not driving
            dist, speed = 0.0, 0.0
        if dist > 0.3:     # the way it's heading (kept while it stands still, so a dead stop still knows what's in front)
            hx, hz = x - px, z - pz
        self.motion[cid] = (x, y, z, speed, hx, hz)
        traffic = getattr(self.plugin, "traffic", None)
        if traffic is not None and driver is not None:
            traffic.on_drive(driver, car, x, y, z)        # the speed limit
        if self.in_water(x, y, z):
            self.crash(cid, max(speed, pspeed), driver, water=True)
            return True
        if dist > 0:
            skills = getattr(self.plugin, "skills", None)
            factor = skills.fuel_factor(driver) if skills is not None and driver is not None else 1.0
            car["fuel"] = max(0.0, fuel_of(car) - burn(car["model"], dist) * factor)
            if skills is not None and driver is not None:
                skills.on_drive(driver, dist)
            car["odometer"] = car.get("odometer", 0) + dist
            car["_dirty"] = True
            if driver is not None:   # driving quests count whole blocks, a few at a time
                key = str(driver.xuid)
                owed = self.quest_blocks.get(key, 0.0) + dist
                if owed >= 10:
                    prog = getattr(self.plugin, "progress", None)
                    if prog is not None:
                        prog.did(driver, "drive", int(owed))
                    owed -= int(owed)
                self.quest_blocks[key] = owed
        if is_crash(pspeed, speed, self.blocked(x, y, z, hx, hz) if speed < 1.0 else False):
            self.crash(cid, pspeed, driver)
            return True
        if fuel_of(car) <= 0:
            self.engine(cid, False)
            car.pop("_dirty", None)
            self.save_car(cid)
            if driver is not None:
                ui.say(driver, "bad", "Out of gas! The engine stopped. Fill up at a gas station, or get emergency fuel in /car.")
            return True
        if fuel_of(car) < 10 and not car.get("_warned"):
            car["_warned"] = True
            if driver is not None:
                ui.say(driver, "warn", f"Low fuel: {fuel_of(car):.0f}% left. Find a gas station soon.")
        if car.get("_dirty") and self.ticks % 20 == 0:
            car.pop("_dirty", None)
            self.save_car(cid)
        return False

    def in_water(self, x, y, z):
        """Driven into deep water (over the wheels: the block above the one the car stands in is water)."""
        d = self.overworld()
        if d is None:
            return False
        try:
            return "water" in str(d.get_block_at(math.floor(x), math.floor(y + 1.0), math.floor(z)).type)
        except Exception:
            return False

    def crash(self, cid, speed, driver, water=False):
        car = self.cars[cid]
        o = self.out.get(cid) or {}
        car["broken"] = {"at": time.time(), "kmh": kmh(speed), "x": round(o.get("x") or 0), "z": round(o.get("z") or 0)}
        if water:
            car["broken"]["water"] = True
        car.pop("_dirty", None)
        car.pop("_warned", None)
        self.save_car(cid)
        self.engine(cid, False)
        if o.get("x") is not None:
            at = f"{o['x']:.1f} {o['y'] + 1:.1f} {o['z']:.1f}"
            if water:
                self.cmd(f"execute in overworld run playsound random.fizz @a {at} 0.8 0.8")
            else:
                self.cmd(f"execute in overworld run particle minecraft:large_explosion {at}")
                self.cmd(f"execute in overworld run playsound random.explode @a {at} 0.6 1.4")
        text = (f"§c§lThe engine flooded!§r §fCars can't drive through water. §7Call a tow truck in §f/car§7 to take it to the DMV." if water else
                f"§c§lCrash!§r §fYou hit something at {kmh(speed)} km/h. Nobody's hurt, but the car won't start. §7Call a tow truck in §f/car§7 to take it to the DMV.")
        if car.get("dept") == "fire":
            self.plugin.fire.on_truck_crash(cid)
            text = "§c§lCrash!§r §fNobody's hurt, but the Fire Truck won't start. §7It goes back to the station by itself and is fixed in a few minutes."
        if driver is not None:
            driver.send_message(text)
            try:
                from endstone_galaxylink.announcements import show_title
                show_title(self.plugin, driver, "§cFlooded!" if water else "§cCrash!", "§fThe car won't start", 5, 40, 10)
            except Exception:
                pass
        owner = self.online(car["xuid"])
        if owner is not None and (driver is None or str(owner.xuid) != str(driver.xuid)):
            owner.send_message(f"§c{driver.name if driver else 'Someone'} crashed your {car_name(car)}. §7It needs a tow to the DMV (/car).")

    def emergency_fuel(self, player, cid):
        car = self.cars.get(cid)
        if car is None or not self.may_use(player, car):
            return
        if fuel_of(car) >= 100 - EMERGENCY_PCT:
            return ui.say(player, "info", "The tank is nearly full already.")
        if not self.eco.charge(player, EMERGENCY_FEE):
            return ui.say(player, "bad", f"Emergency fuel costs {money.fmt(EMERGENCY_FEE)}.")
        self.add_fuel(cid, EMERGENCY_PCT)
        ui.say(player, "good", f"A fuel truck topped you up: {fuel_of(car):.0f}% in the tank. §7Gas stations are cheaper.")
        if car["xuid"] == str(player.xuid):
            self.car_page(player, cid)

    def add_fuel(self, cid, pct):
        car = self.cars[cid]
        car["fuel"] = min(100.0, fuel_of(car) + pct)
        car.pop("_warned", None)
        car.pop("_dirty", None)
        self.save_car(cid)

    def may_use(self, player, car):
        x = str(player.xuid)
        return car["xuid"] == x or x in car.get("keys", {}) or player.is_op or self.department(player, car)

    # ---------- towing and repairs ----------
    def tow(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid) or not car.get("broken") or car.get("at_dmv") or car.get("impound"):
            return
        share, insurer = self.split(car, TOW_FEE)
        if share and not self.eco.charge(player, share):
            return ui.say(player, "bad", f"The tow costs you {money.fmt(share)}.")
        self.dmv_income(player, share, "Tow")
        self.pay_claim(car, TOW_FEE - share, insurer, "tow")
        if cid in self.out:
            self.put_away(cid, quiet=True)
        car["at_dmv"] = True
        self.save_car(cid)
        paid = f" Your insurance paid {money.fmt(TOW_FEE - share)}." if insurer else ""
        ui.say(player, "good", f"A tow truck took your {car_name(car)} to the DMV for {money.fmt(share)}.{paid} §7Repair it there.")

    def repair(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid) or not car.get("broken"):
            return
        if not car.get("at_dmv"):
            return ui.say(player, "bad", "Tow it to the DMV first (in /car).")
        cost = repair_cost(car)
        share, insurer = self.split(car, cost)
        if share and not self.eco.charge(player, share):
            return ui.say(player, "bad", f"The repair costs you {money.fmt(share)}.")
        self.dmv_income(player, share, "Repair")
        self.pay_claim(car, cost - share, insurer, "repair")
        car.pop("broken", None)
        car.pop("at_dmv", None)
        car["repairs"] = car.get("repairs", 0) + 1
        self.save_car(cid)
        paid = f" Insurance paid {money.fmt(cost - share)}." if insurer else ""
        ui.say(player, "good", f"Your {car_name(car)} is fixed and back in your garage. You paid {money.fmt(share)}.{paid}")
        self.celebrate(player, "§aRepaired", f"§f{car_name(car)}")

    # ---------- insurance ----------
    def plan(self, pid, car=None):
        if pid == SERVER_PLAN:
            weekly = SERVER_WEEKLY
            if car is not None and 0 <= car.get("model", -1) < len(MODELS):
                weekly = max(SERVER_WEEKLY_MIN, MODELS[car["model"]][1] * SERVER_WEEKLY_BP // 10_000)
            return {"id": SERVER_PLAN, "name": "Galaxy Insurance", "weekly": weekly, "cover": SERVER_COVER, "server": True}
        p = self.plans.get(str(pid))
        return p if p and p.get("open", True) else None

    def licensed(self, plan):
        """A company plan is only sold while its company holds an Insurance license (when staff require licenses)."""
        bank = getattr(self.plugin, "bank", None)
        if plan.get("server") or bank is None:
            return True
        return bank.licensed(plan.get("company"), "insurance")

    def all_plans(self, car=None):
        out = [self.plan(SERVER_PLAN, car)]
        out += sorted((p for p in self.plans.values() if p.get("open", True) and self.licensed(p)), key=lambda p: (p["weekly"], -p["cover"]))
        return out

    def policy(self, car):
        """The car's insurance if it's paid up: (plan, policy) or (None, None)."""
        pol = car.get("insurance")
        if not pol or pol.get("paid_until", 0) < time.time():
            return None, None
        plan = self.plan(pol["plan"], car)
        return (plan, pol) if plan else (None, None)

    def split(self, car, cost):
        """(what the owner pays, the plan that pays the rest or None)."""
        plan, _ = self.policy(car)
        if plan is None:
            return cost, None
        return cost - cost * plan["cover"] // 100, plan

    def pay_claim(self, car, cents, plan, what):
        """The insurer's part of a claim: a company plan pays from its owner's balance; the server covers the rest."""
        if not plan or cents <= 0:
            return
        if plan.get("server"):
            return
        rec = self.plans.get(str(plan["id"]))
        if rec is None:
            return
        if self.eco.take(rec["owner"], cents):
            rec["paid"] = rec.get("paid", 0) + cents
        else:
            rec["unpaid"] = rec.get("unpaid", 0) + cents
            o = self.online(rec["owner"])
            if o is not None:
                o.send_message(f"§c{rec['name']} couldn't pay a {money.fmt(cents)} {what} claim. §7The server covered it, and customers can see it.")
        rec["claims"] = rec.get("claims", 0) + 1
        self.save_plan(rec)

    def save_plan(self, rec):
        self.plans[str(rec["id"])] = rec
        self.db.execute("INSERT OR REPLACE INTO car_insurers (id, data) VALUES (?, ?)", (str(rec["id"]), json.dumps(rec)))
        self.db.commit()

    def premium_to(self, plan, cents, car):
        """A premium goes to the insurer: a company plan's bank account (or its owner's balance)."""
        if plan.get("server") or cents <= 0:
            return
        rec = self.plans.get(str(plan["id"]))
        if rec is None:
            return
        bank = getattr(self.plugin, "bank", None)
        memo = f"Car insurance: {car_name(car)} {car['plate']}"
        try:
            if bank is not None and bank.banked(rec["company"]):
                bank.company_sale(rec["company"], cents, memo, rec["owner"], rec.get("owner_name", ""))
                return
        except Exception:
            pass
        self.eco.add(rec["owner"], rec.get("owner_name"), cents)

    def insure(self, player, cid, pid):
        car = self.cars.get(cid)
        plan = self.plan(pid, car)
        if car is None or plan is None or car["xuid"] != str(player.xuid):
            return
        if not self.licensed(plan):
            return ui.say(player, "bad", f"{plan['name']} can't sell insurance right now (no Insurance license).")
        if not self.eco.charge(player, plan["weekly"]):
            return ui.say(player, "bad", f"The first week costs {money.fmt(plan['weekly'])}.")
        self.premium_to(plan, plan["weekly"], car)
        car["insurance"] = {"plan": plan["id"], "since": time.time(), "paid_until": time.time() + WEEK}
        self.save_car(cid)
        ui.say(player, "good", f"Your {car_name(car)} is insured with {plan['name']}: {plan['cover']}% of tows and repairs, "
                               f"{money.fmt(plan['weekly'])} a week.")
        self.insurance(player)

    def cancel_insurance(self, player, cid):
        car = self.cars.get(cid)
        if car is None or car["xuid"] != str(player.xuid):
            return
        car.pop("insurance", None)
        self.save_car(cid)
        ui.say(player, "good", "Insurance cancelled. §7(No refunds for the rest of the week.)")
        self.insurance(player)

    def bill_insurance(self):
        """Every minute: renew the week for online owners whose policy is due (one week at a time, no back pay)."""
        now = time.time()
        for cid, car in list(self.cars.items()):
            pol = car.get("insurance")
            if not pol or pol.get("paid_until", 0) > now:
                continue
            p = self.online(car["xuid"])
            if p is None:
                continue
            plan = self.plan(pol["plan"], car)
            if plan is None:
                car.pop("insurance", None)
                self.save_car(cid)
                ui.say(p, "warn", f"Your car insurance for the {car_name(car)} ended: that plan isn't sold any more.")
                continue
            if self.eco.charge(p, plan["weekly"]):
                self.premium_to(plan, plan["weekly"], car)
                pol["paid_until"] = now + WEEK
                ui.say(p, "info", f"Car insurance renewed for your {car_name(car)}: {money.fmt(plan['weekly'])} ({plan['name']}).")
            else:
                car.pop("insurance", None)
                ui.say(p, "bad", f"Your car insurance for the {car_name(car)} ended: not enough money for this week.")
            self.save_car(cid)

    def insurance(self, player):
        """/car > Insurance: your cars' policies, the plans on sale, and selling insurance as a company."""
        mine = self.mine(player.xuid)
        lines = [ui.intro("Insurance pays its share of tows and repairs after a crash. Plans renew every week.")]
        rows = []
        for cid in mine:
            car = self.cars[cid]
            plan, pol = self.policy(car)
            rows.append(f"§f{car_name(car)} §7{car['plate']}: " + (f"§a{plan['name']} ({plan['cover']}%)" if plan else "§8not insured"))
        if rows:
            lines.append("\n".join(rows))
        form = ActionForm(title=ui.app_title("cars", "Car insurance", "money"), content=ui.page(lines))
        for cid in mine:
            car = self.cars[cid]
            plan, _ = self.policy(car)
            form.add_button(ui.button(car_name(car), f"Change or cancel · {plan['name']}" if plan else "Pick a plan"), icon=ICON,
                            on_click=lambda p, c=cid: self.plans_for(p, c))
        form.add_button(ui.button("Sell car insurance", "For your company or bank"), icon="textures/ui/gsmp_mi_business", on_click=self.sell_insurance)
        ui.back(form, self.menu)
        player.send_form(form)

    def plans_for(self, player, cid):
        car = self.cars.get(cid)
        if car is None:
            return
        cur, pol = self.policy(car)
        lines = [ui.intro(f"Insurance for your {car_name(car)}. A tow is {money.fmt(TOW_FEE)}, a repair {money.fmt(repair_cost(car))}.")]
        if cur:
            left = max(0, int((pol["paid_until"] - time.time()) // 86400))
            lines.append(ui.kv("Now", f"{cur['name']}, {cur['cover']}%") + "\n" + ui.kv("Paid for", f"{left} more day{'s' if left != 1 else ''}"))
        form = ActionForm(title=ui.app_title("cars", "Pick a plan", "money"), content=ui.page(lines))
        for plan in self.all_plans(car):
            if cur and plan["id"] == cur["id"]:
                continue
            rep = "" if plan.get("server") else (f" · §c{money.fmt(plan['unpaid'])} unpaid claims§8" if plan.get("unpaid") else
                                                 f" · {plan.get('claims', 0)} claims paid")
            form.add_button(ui.button(f"{plan['name']} · {money.fmt(plan['weekly'])}/week", f"Pays {plan['cover']}%{rep}"),
                            icon="textures/ui/gsmp_mi_shield", on_click=lambda p, pid=plan["id"]: self.insure(p, cid, pid))
        if cur:
            form.add_button(ui.button("Cancel insurance", "Stops at once, no refund", "§c"), icon="textures/ui/gsmp_mi_trash",
                            on_click=lambda p: self.cancel_insurance(p, cid))
        ui.back(form, self.insurance)
        player.send_form(form)

    def sell_insurance(self, player):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return ui.say(player, "bad", "Companies aren't available right now.")
        from endstone_galaxylink.registers import register_companies

        def got(p, data):
            companies = register_companies(data or {}, False)
            if not companies:
                return ui.say(p, "info", "You need to be the Founder or Co-Founder of a company (or bank) to sell insurance. See /business.")
            form = ActionForm(title=ui.app_title("cars", "Sell car insurance", "money"), content=ui.intro(
                "Pick your company. Premiums go to its bank account; claims are paid from your balance, so keep some money ready."))
            for c in companies:
                rec = self.plans.get(str(c["id"]))
                sub = (f"Selling: {money.fmt(rec['weekly'])}/week, pays {rec['cover']}%" if rec and rec.get("open", True) else "Not selling yet")
                form.add_button(ui.button(f"{c['name']} ({c.get('ticker', '')})", sub), icon="textures/ui/gsmp_mi_business",
                                on_click=lambda p2, c=c: self.plan_form(p2, c))
            ui.back(form, self.insurance)
            p.send_form(form)
        biz.ask(player, "GET", "/api/stocks", None, got)

    def plan_form(self, player, company):
        rec = self.plans.get(str(company["id"])) or {}

        def submit(p, data):
            try:
                v = json.loads(data)
                weekly = money.parse(str(v[0]))
                cover = COVER_CHOICES[int(v[1])]
                stop = int(v[2]) == 1
            except (ValueError, TypeError, IndexError):
                return
            if weekly is None or weekly <= 0 or weekly > MAX_WEEKLY:
                return ui.say(p, "bad", f"The weekly price is a number like 300, up to {money.fmt(MAX_WEEKLY)}.")
            bank = getattr(self.plugin, "bank", None)
            if not stop and bank is not None and not bank.licensed(company["id"], "insurance"):
                return ui.say(p, "bad", f"{company['name']} needs an Insurance license first. Apply in /business > {company['name']} > Licenses.")
            new = dict(rec, id=str(company["id"]), company=int(company["id"]), name=f"{company['name']} Insurance", ticker=company.get("ticker", ""),
                       owner=str(p.xuid), owner_name=p.name, weekly=int(weekly), cover=cover, open=not stop)
            self.save_plan(new)
            if stop:
                for cid, car in self.cars.items():
                    if (car.get("insurance") or {}).get("plan") == new["id"]:
                        car.pop("insurance", None)
                        self.save_car(cid)
                return ui.say(p, "good", f"{new['name']} stopped selling. Its policies have ended.")
            ui.say(p, "good", f"{new['name']} is on sale: {money.fmt(weekly)} a week, pays {cover}% of tows and repairs.")
            self.insurance(p)
        weekly = rec.get("weekly", 30000)
        cover = COVER_CHOICES.index(rec["cover"]) if rec.get("cover") in COVER_CHOICES else 2
        player.send_form(ModalForm(title=ui.app_title("cars", f"{company['name']} Insurance", "money"), controls=[
            TextInput("Weekly price per car", "e.g. 300", f"{weekly / 100:g}"),
            Dropdown("Pays this much of each tow and repair", [f"{c}%" for c in COVER_CHOICES], cover),
            Dropdown("Selling", ["Yes", "Stop selling"], 0 if rec.get("open", True) else 1)],
            submit_button="Save", on_submit=submit))

    def repairs(self, player):
        fix = [c for c in self.mine(player.xuid) if self.cars[c].get("broken") and self.cars[c].get("at_dmv")]
        form = ActionForm(title=ui.app_title("cars", "Repairs", "money"), content=ui.intro(
            "Cars towed here after a crash. A repair costs 10% of the car's price; insurance pays its share."))
        for cid in fix:
            car = self.cars[cid]
            cost = repair_cost(car)
            share, ins = self.split(car, cost)
            sub = f"You pay {money.fmt(share)}" + (f", {ins['name']} pays {money.fmt(cost - share)}" if ins else f" (not insured)")
            form.add_button(ui.button(f"Repair {car_name(car)}", sub), icon="textures/ui/gsmp_mi_build", on_click=lambda p, c=cid: (self.repair(p, c), self.dmv(p)))
        ui.back(form, self.dmv)
        player.send_form(form)
