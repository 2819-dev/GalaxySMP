"""Parking: meters, garages, No Parking signs, parking tickets, towing and the impound (cars.py has the cars, police.py the tickets).

    Parking Meter   galaxysmp:parking_meter: the city's (staff only: /police setup > Get furniture). Place it by a street.
    Pay Station     galaxysmp:parking_station: one runs a whole garage or parking lot. Players buy one at the DMV ("Open a
                    parking garage") for their own plot; staff place one anywhere else for a city garage.
    No Parking      galaxysmp:no_parking_sign: staff only. Cars parked near it can be ticketed and towed right away.
    Spaces          the lot's settings paint parking spaces on the ground (white or yellow lines, like the roads) and can
                    take them away again. A lot with painted spaces covers exactly those; without them, a meter covers a few
                    blocks around it and a pay station its whole plot (or CITY_RANGE around it).
    Paying          park, tap the meter or pay station, pick the car and how long. A garage can also sell a 7-day pass. The
                    owner of a private garage parks free there and gets the money (or a company they run); the city's money
                    goes to Public Works (or the government).
    Tickets         an officer crouches and taps a parked car (or /police > Officer tools > Parked cars): what's wrong with
                    it is worked out here. A ticket goes to the car's owner and is paid or contested like any fine.
    Towing          an officer can tow a car that is parked illegally, blocks a road or was crashed and left. The owner of a
                    garage can tow a car that hasn't paid for TOW_AFTER. A towed car sits in the impound until its tickets
                    are paid (or a judge has the case); then its owner picks it up at a Police Desk or the DMV.
Nobody is ever ticketed or towed by itself: a person decides. A car somebody is driving or sitting in can't be.
"""
import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui
from endstone_galaxylink.cars import car_name
from endstone_galaxylink.police import mins, parse_money

METER, STATION, SIGN = "galaxysmp:parking_meter", "galaxysmp:parking_station", "galaxysmp:no_parking_sign"
BLOCKS = {METER: "meter", STATION: "garage", SIGN: "sign"}
CITY = "city"
ICON, TICKET_ICON, TOW_ICON = "textures/ui/gsmp_mi_car", "textures/ui/gsmp_mi_write", "textures/ui/gsmp_mi_truck"
MAP_ICON, SET_ICON, PAY_ICON = "textures/ui/gsmp_mi_map", "textures/ui/gsmp_mi_settings", "textures/ui/gsmp_mi_coins"

DEFAULT_RATE = 800          # $8 an hour ($2 for 15 minutes)
MAX_RATE = 5000             # $50 an hour
MAX_PASS = 50000            # $500 for 7 days
PASS_TIME = 7 * 86400
TIMES = [15, 30, 60, 120]   # minutes a driver can buy at once
MAX_AHEAD = 4 * 3600        # and how far ahead a car can be paid
METER_RANGE = 4             # a meter without painted spaces covers cars this close
CITY_RANGE = 14             # a city pay station without painted spaces
TAP_RANGE = 24              # paint spaces this close to the meter or pay station (a private one: anywhere in its plot)
FLOOR = 2.5                 # a painted space covers cars this much above or below it (so floors of a garage are apart)
GRACE = 5 * 60              # parked without paying: this long before a ticket
TOW_AFTER = 10 * 60         # a garage's owner can tow a car that hasn't paid for this long
WARN = 3 * 60               # "your time is almost up"
TICKET_GAP = 30 * 60        # one ticket per car in this long
OFFICER_RANGE = 24
DESK_RANGE = 16
WIDE, LONGS = 3, [("Cars (6 blocks long)", 6), ("Trucks (11 blocks long)", 11)]
PAINTS = [("White", "minecraft:white_concrete"), ("Yellow", "minecraft:yellow_concrete")]
SIGN_RANGES = [3, 5, 8, 12]


def fee(rate, minutes):
    return -(-int(rate) * int(minutes) // 60)


def ago(seconds):
    """How long ago: '12 min ago'."""
    return "just now" if seconds < 60 else mins(seconds // 60) + " ago"


def key_of(b):
    return f"{b.dimension.name}:{b.x}:{b.y}:{b.z}"


def layout(x, z, yaw, count, length):
    """Painted spaces from where someone stands (the front left corner, looking in):
    ([(x, z)] of the lines, [(x1, z1, x2, z2)] of the spaces between them)."""
    f = [(0, 1), (-1, 0), (0, -1), (1, 0)][round(yaw / 90) % 4]    # south, west, north, east
    r = (-f[1], f[0])                                              # to the right of it
    at = lambda t, w: (x + f[0] * t + r[0] * w, z + f[1] * t + r[1] * w)
    step = WIDE + 1
    lines = {at(t, i * step) for i in range(count + 1) for t in range(length)} | {at(length - 1, w) for w in range(count * step + 1)}
    spaces = []
    for i in range(count):
        a, b = at(0, i * step + 1), at(length - 2, i * step + WIDE)
        spaces.append((min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])))
    return sorted(lines), spaces


def in_space(s, x, y, z):
    """s: [x1, z1, x2, z2, y of the ground]. The middle of the car has to be over it (half a block of slack)."""
    return s[0] - 0.5 <= x <= s[2] + 1.5 and s[1] - 0.5 <= z <= s[3] + 1.5 and -0.6 <= y - (s[4] + 1) <= FLOOR


class Parking:
    STATION_PRICE = 100000      # $1,000 at the DMV

    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.lots = self.eco.get_config("parking_lots") or {}     # "dim:x:y:z" -> lot
        self.signs = self.eco.get_config("parking_signs") or {}   # "dim:x:y:z" -> range
        self.paid = self.eco.get_config("parking_paid") or {}     # car id (text) -> {"lot", "until"}
        self.parked = {}        # car id -> {"x", "y", "z", "since", "lot", "driver", "told"}: standing still with nobody driving
        self.drivers = {}       # car id -> who drove it last
        self.ticketed = {}      # car id -> when it last got a ticket
        self.called = {}        # lot -> when its owner last called the police
        self.last_tap = {}

    @property
    def cars(self):
        return self.plugin.cars

    @property
    def police(self):
        return self.plugin.police

    def save(self):
        self.eco.set_config("parking_lots", self.lots)

    def save_paid(self):
        self.eco.set_config("parking_paid", self.paid)

    # ---------- where a car stands ----------
    def covers(self, k, lot, x, y, z):
        if lot.get("spaces"):
            return any(in_space(s, x, y, z) for s in lot["spaces"])
        if lot["kind"] == "meter":
            return math.dist((x, z), (lot["x"] + 0.5, lot["z"] + 0.5)) <= METER_RANGE and abs(y - lot["y"]) <= FLOOR
        if lot["owner"] != CITY:
            plot = self.plugin.plots.at(lot["dim"], math.floor(x), math.floor(y), math.floor(z))
            return plot is not None and plot["id"] == lot.get("plot")
        return math.dist((x, z), (lot["x"] + 0.5, lot["z"] + 0.5)) <= CITY_RANGE and abs(y - lot["y"]) <= CITY_RANGE

    def lot_at(self, x, y, z):
        """The lot a spot belongs to: painted spaces first, then the closest meter, then a garage."""
        hits = [(not lot.get("spaces"), lot["kind"] != "meter", math.dist((x, z), (lot["x"], lot["z"])), k)
                for k, lot in self.lots.items() if "overworld" in lot["dim"].lower() and self.covers(k, lot, x, y, z)]
        return min(hits)[3] if hits else None

    def sign_at(self, x, y, z):
        for k, r in self.signs.items():
            dim, sx, sy, sz = k.rsplit(":", 3)
            if "overworld" in dim.lower() and math.dist((x, z), (int(sx) + 0.5, int(sz) + 0.5)) <= r and abs(y - int(sy)) <= 4:
                return k
        return None

    def spot(self, cid):
        o = self.cars.out.get(cid)
        return (o["x"], o["y"], o["z"]) if o and o.get("x") is not None else None

    def free_here(self, cid, lot):
        """The garage's owner and people with a pass don't pay."""
        x = self.cars.cars[cid]["xuid"]
        return lot["owner"] == x or lot.get("passes", {}).get(x, 0) > time.time()

    def paid_until(self, cid, k):
        p = self.paid.get(str(cid))
        return p["until"] if p and p["lot"] == k else 0

    def offence(self, cid):
        """What's wrong with a parked car: (kind of rule, words), or None. `since` counts from when its driver left it."""
        at, rec = self.spot(cid), self.parked.get(cid)
        if at is None or rec is None:
            return None
        now = time.time()
        k = self.lot_at(*at)
        if k is None:     # a paid space right by a No Parking sign is still a parking space
            return ("no_parking_fine", "Parked in a no parking zone") if self.sign_at(*at) else None
        lot = self.lots[k]
        if self.free_here(cid, lot):
            return None
        until = self.paid_until(cid, k)
        if until > now or now - max(until, rec["since"]) < GRACE:
            return None
        return "parking_fine", f"{'Time ran out' if until else 'Parked without paying'} at {lot['name']}"

    # ---------- every few seconds ----------
    def tick(self):
        cars, now = self.cars, time.time()
        for cid in [c for c in self.parked if c not in cars.out or c in cars.driving or c not in cars.cars]:
            del self.parked[cid]
        for cid, x in cars.driving.items():
            self.drivers[cid] = x
        for cid in list(cars.out):
            if cid in cars.driving or cid not in cars.cars or now - cars.recent.get(cid, 0) < 3:
                continue
            if cars.cars[cid].get("dept"):
                continue      # Fire Trucks park where they're needed
            at = self.spot(cid)
            if at is None or at == (0, 0, 0):
                continue
            rec = self.parked.get(cid)
            if rec is None or math.dist((rec["x"], rec["z"]), (at[0], at[2])) > 2:
                rec = self.parked[cid] = {"x": at[0], "y": at[1], "z": at[2], "since": now, "told": set()}
                self.arrived(cid, at)
            self.remind(cid, rec, at, now)
        gone = [c for c, p in self.paid.items() if p["until"] < now - 3600 or p["lot"] not in self.lots]
        for c in gone:
            del self.paid[c]
        if gone:
            self.save_paid()

    def who(self, cid):
        """Who to tell about a parked car: its last driver if they're here, else its owner."""
        return self.cars.online(self.drivers.get(cid, "")) or self.cars.online(self.cars.cars[cid]["xuid"])

    def arrived(self, cid, at):
        p, k = self.who(cid), self.lot_at(*at)
        if p is None:
            return
        if k is None:
            if self.sign_at(*at):
                ui.say(p, "warn", "No parking here. Your car can be ticketed or towed.")
            return
        lot = self.lots[k]
        if not lot["rate"] or self.free_here(cid, lot) or self.paid_until(cid, k) > time.time():
            return
        ui.say(p, "info", f"Paid parking at {lot['name']}: {money.fmt(lot['rate'])} an hour. Tap the {self.word(lot)} to pay.")

    def remind(self, cid, rec, at, now):
        k = self.lot_at(*at)
        until = self.paid_until(cid, k) if k else 0
        if not until or self.free_here(cid, self.lots[k]):
            return
        step = "over" if until <= now else "soon" if until - now <= WARN else None
        if step is None:
            rec["told"].clear()     # more time was bought
        elif step not in rec["told"]:
            rec["told"].add(step)
            p = self.who(cid)
            if p is not None:
                car = car_name(self.cars.cars[cid])
                ui.say(p, "warn", f"Parking time for your {car} is up. Move it or pay for more." if step == "over"
                       else f"Parking for your {car} runs out in {max(1, round((until - now) / 60))} min.")

    @staticmethod
    def word(lot):
        return "meter" if lot["kind"] == "meter" else "pay station"

    # ---------- the blocks ----------
    def buy_station(self, player):
        if not self.eco.charge(player, self.STATION_PRICE):
            return ui.say(player, "bad", f"A Parking Pay Station costs {money.fmt(self.STATION_PRICE)}.")
        try:
            money.give(player, money.make_stacks(STATION, 1))
        except Exception as e:
            self.eco.credit(player, self.STATION_PRICE)
            self.plugin.logger.warning(f"Pay Station: {e}")
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        ui.say(player, "good", "Here's your Parking Pay Station. Place it in your own plot and tap it to open your garage or parking lot.")

    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        b = event.block
        kind = BLOCKS.get(str(b.type))
        if kind is None:
            return False
        event.is_cancelled = True
        p, now = event.player, time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.7:
            return True
        self.last_tap[str(p.unique_id)] = now
        if kind == "sign":
            self.sign_page(p, key_of(b))
        else:
            self.tap(p, key_of(b), kind, self.plugin.plots.at_block(b), (b.dimension.name, b.x, b.y, b.z))
        return True

    def on_placed(self, event):
        try:
            b, p = event.block_placed_state, event.player
            kind = BLOCKS.get(str(b.type))
        except Exception:
            return
        if kind == "sign" and self.police.is_staff(p):
            self.signs[key_of(b)] = 5
            self.eco.set_config("parking_signs", self.signs)
            ui.say(p, "info", "No parking within 5 blocks of this sign. Tap it to change that.")
        elif kind:
            ui.say(p, "info", f"Tap the {'meter' if kind == 'meter' else 'pay station'} to set it up.")

    def on_break(self, event):
        kind = BLOCKS.get(str(event.block.type))
        if kind is None:
            return
        p, k = event.player, key_of(event.block)
        if kind == "sign":
            if k in self.signs:
                if not self.police.is_staff(p):
                    event.is_cancelled = True
                    return ui.say(p, "bad", "Only staff can take down a No Parking sign.")
                del self.signs[k]
                self.eco.set_config("parking_signs", self.signs)
            return
        lot = self.lots.get(k)
        if lot is None:
            return
        if not self.runs(p, lot):
            event.is_cancelled = True
            return ui.say(p, "bad", f"Only {'staff' if lot['owner'] == CITY else 'its owner'} can remove this {self.word(lot)}.")
        if lot.get("paint"):
            event.is_cancelled = True
            return ui.say(p, "warn", f"Take its painted spaces away first (tap the {self.word(lot)} > Settings).")
        del self.lots[k]
        self.save()

    def runs(self, p, lot):
        return self.police.is_staff(p) or (lot["owner"] != CITY and lot["owner"] == str(p.xuid))

    def sign_page(self, p, k):
        r = self.signs.get(k)
        form = ActionForm(title=ui.app_title("parking", "No parking", "staff"), content=ui.page([
            ui.intro("Cars parked here can be ticketed or towed by the police."), ui.kv("Covers", f"{r} blocks around it" if r else "Nothing yet")]))
        if self.police.is_staff(p):
            for n in SIGN_RANGES:
                form.add_button(ui.button(f"{n} blocks", "Now" if n == r else ""), icon=SET_ICON, on_click=lambda p2, n=n: self.set_sign(p2, k, n))
        ui.close(form)
        p.send_form(form)

    def set_sign(self, p, k, n):
        self.signs[k] = n
        self.eco.set_config("parking_signs", self.signs)
        ui.say(p, "good", f"No parking within {n} blocks of this sign.")

    # ---------- a meter or a pay station ----------
    def tap(self, p, k, kind, plot, where):
        from endstone_galaxylink.registers import may_own, still_valid
        lot = self.lots.get(k)
        if lot is not None and lot["owner"] != CITY and not still_valid(lot, plot):
            del self.lots[k]       # the plot changed hands: its new owner sets it up again (and keeps the paint)
            self.save()
            lot = None
        if lot is None:
            private = plot is not None and plot.get("kind") != "area"
            if kind == "garage" and private and may_own(self.plugin, p, plot):
                return self.setup(p, k, kind, plot, where, str(p.xuid))
            if self.police.is_staff(p) and not private:
                return self.setup(p, k, kind, plot, where, CITY)
            return ui.say(p, "info", "City parking goes by a street, not in a player's plot." if self.police.is_staff(p) else
                          "This isn't set up yet." + (" The owner of the plot it's in can tap it." if kind == "garage" else ""))
        self.page(p, k)

    def setup(self, p, k, kind, plot, where, owner, lot=None):
        lot = lot or {}
        garage = kind == "garage"

        def submit(p2, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            rate, week = parse_money(v[1]), parse_money(v[2]) if garage else 0
            if rate is None or rate > MAX_RATE:
                return ui.say(p2, "bad", f"The price per hour is from $0 (free) to {money.fmt(MAX_RATE)}.")
            if week is None or week > MAX_PASS:
                return ui.say(p2, "bad", f"A 7-day pass costs up to {money.fmt(MAX_PASS)} (0: no passes).")
            fallback = "City parking" if owner == CITY else f"{p2.name}'s Garage"
            dim, x, y, z = where
            new = dict(self.lots.get(k) or lot, kind=kind, name=ui.clip(str(v[0]).replace("§", "").strip(), 32) or fallback, rate=int(rate), week=int(week),
                       owner=owner, dim=dim, x=x, y=y, z=z)
            if not lot:
                new.update(owner_name="" if owner == CITY else p2.name, plot=plot["id"] if plot else None)
            self.lots[k] = new
            self.save()
            ui.say(p2, "good", f"{new['name']}: " + (f"{money.fmt(rate)} an hour." if rate else "free parking."))
            self.settings(p2, k)
        p.send_form(ModalForm(title=ui.app_title("parking", "Parking", "money"), controls=[
            TextInput("Name", "e.g. Main Street parking", lot.get("name", "")),
            TextInput("Price per hour ($, 0 = free)", "e.g. 8", f"{lot.get('rate', DEFAULT_RATE) / 100:g}")] + ([
                TextInput("Price of a 7-day pass ($, 0 = no passes)", "e.g. 60", f"{lot.get('week', 0) / 100:g}")] if garage else []),
            submit_button="Save", on_submit=submit))

    def cars_in(self, k):
        out = []
        for cid in self.cars.out:
            at = self.spot(cid)
            if at is not None and cid in self.cars.cars and self.lot_at(*at) == k:
                out.append(cid)
        return out

    def spaces_line(self, k):
        n = len(self.lots[k].get("spaces") or [])
        return f"{max(0, n - len(self.cars_in(k)))} of {n} free" if n else ""

    def page(self, p, k):
        lot = self.lots[k]
        mine = [c for c in self.cars_in(k) if self.cars.may_use(p, self.cars.cars[c]) and (not p.is_op or self.cars.cars[c]["xuid"] == str(p.xuid)
                                                                                        or self.drivers.get(c) == str(p.xuid))]
        rows = [ui.kv("Price", f"{money.fmt(lot['rate'])} an hour" if lot["rate"] else "Free")]
        if lot.get("spaces"):
            rows.append(ui.kv("Spaces", self.spaces_line(k)))
        until = lot.get("passes", {}).get(str(p.xuid), 0)
        if until > time.time():
            rows.append(ui.kv("Your pass", f"{math.ceil((until - time.time()) / 86400)} days left"))
        lines = [ui.intro(lot["name"]), "\n".join(rows)]
        if not mine and lot["rate"]:
            lines.append(f"§7Park your car {'in a space' if lot.get('spaces') else 'here'}, then tap the {self.word(lot)} again.")
        form = ActionForm(title=ui.app_title("parking", "Parking", "money"), content=ui.page(lines))
        for cid in mine:
            left = self.paid_until(cid, k) - time.time()
            state = "Parks free here" if self.free_here(cid, lot) or not lot["rate"] else f"Paid, {mins(left / 60)} left" if left > 0 else "Not paid"
            form.add_button(ui.button(f"{car_name(self.cars.cars[cid])}", state), icon=ICON, on_click=lambda p2, c=cid: self.pay_page(p2, k, c))
        if lot.get("week") and lot["owner"] != str(p.xuid):
            form.add_button(ui.button(f"7-day pass · {money.fmt(lot['week'])}", "All your cars park here without paying each time"), icon="textures/ui/gsmp_mi_calendar",
                            on_click=lambda p2: self.buy_pass(p2, k))
        if self.runs(p, lot):
            form.add_button(ui.button("Cars parked here", f"{len(self.cars_in(k))} now"), icon=TOW_ICON, on_click=lambda p2: self.lot_cars(p2, k))
            form.add_button(ui.button("Settings", "Name, price, painted spaces"), icon=SET_ICON, on_click=lambda p2: self.settings(p2, k))
        ui.close(form)
        p.send_form(form)

    def pay_page(self, p, k, cid):
        lot, car = self.lots.get(k), self.cars.cars.get(cid)
        if lot is None or car is None:
            return
        if self.free_here(cid, lot) or not lot["rate"]:
            return ui.say(p, "good", "This car parks here for free.")
        left = self.paid_until(cid, k) - time.time()
        form = ActionForm(title=ui.app_title("parking", car_name(car), "money"), content=ui.page([
            ui.intro(f"{lot['name']} · {car['plate']}"), ui.kv("Paid for", mins(left / 60) if left > 0 else "Nothing yet")]))
        for m in TIMES:
            if max(0, left) + m * 60 <= MAX_AHEAD:
                form.add_button(ui.button(f"{'Add ' if left > 0 else ''}{m} min · {money.fmt(fee(lot['rate'], m))}" if m < 60 else
                                          f"{'Add ' if left > 0 else ''}{m // 60} hour{'s' if m > 60 else ''} · {money.fmt(fee(lot['rate'], m))}"),
                                icon=PAY_ICON, on_click=lambda p2, m=m: self.pay(p2, k, cid, m))
        ui.back(form, lambda p2: self.page(p2, k) if k in self.lots else None)
        p.send_form(form)

    def pay(self, p, k, cid, minutes):
        lot, car = self.lots.get(k), self.cars.cars.get(cid)
        if lot is None or car is None or cid not in self.cars_in(k):
            return ui.say(p, "bad", "Your car has to be parked here.")
        now = time.time()
        until = max(now, self.paid_until(cid, k)) + minutes * 60
        if until - now > MAX_AHEAD + 60:
            return ui.say(p, "bad", f"You can pay up to {MAX_AHEAD // 3600} hours ahead.")
        cents = fee(lot["rate"], minutes)
        if not self.eco.charge(p, cents, f"Parking: {lot['name']}"):
            return ui.say(p, "bad", f"That's {money.fmt(cents)}. Try less time.")
        self.paid[str(cid)] = {"lot": k, "until": until}
        self.save_paid()
        self.income(k, cents, f"Parking: {car['plate']}", p)
        ui.say(p, "good", f"Your {car_name(car)} is paid for {mins((until - now) / 60)}.")

    def buy_pass(self, p, k):
        lot = self.lots.get(k)
        if lot is None or not lot.get("week"):
            return
        if not self.eco.charge(p, lot["week"], f"Parking pass: {lot['name']}"):
            return ui.say(p, "bad", f"A pass costs {money.fmt(lot['week'])}.")
        passes = lot.setdefault("passes", {})
        for x in [x for x, t in passes.items() if t < time.time()]:
            del passes[x]
        passes[str(p.xuid)] = max(time.time(), passes.get(str(p.xuid), 0)) + PASS_TIME
        self.income(k, lot["week"], "Parking pass", p)
        ui.say(p, "good", f"Your cars park at {lot['name']} for {math.ceil((passes[str(p.xuid)] - time.time()) / 86400)} days.")

    def income(self, k, cents, memo, player):
        lot = self.lots[k]
        lot["earned"] = lot.get("earned", 0) + cents
        self.save()
        if lot["owner"] == CITY:
            self.police.to_government(cents, f"{memo} ({lot['name']})", "works", player)
        else:
            self.plugin.fuel.pay_owner(lot, cents, memo)

    # ---------- running a lot ----------
    def settings(self, p, k):
        lot = self.lots.get(k)
        if lot is None or not self.runs(p, lot):
            return
        n = len(lot.get("spaces") or [])
        cover = f"{n} painted" if n else f"{METER_RANGE} blocks around it" if lot["kind"] == "meter" else "The whole plot" if lot["owner"] != CITY else f"{CITY_RANGE} blocks around it"
        form = ActionForm(title=ui.app_title("parking", lot["name"], "money"), content=ui.page([
            ui.intro("City parking." if lot["owner"] == CITY else f"{lot['owner_name']}'s parking."),
            "\n".join([ui.kv("Spaces", cover), ui.kv("Earned", money.fmt(lot.get("earned", 0)))])]))
        form.add_button(ui.button("Name and price", f"{money.fmt(lot['rate'])} an hour" if lot["rate"] else "Free"), icon="textures/ui/gsmp_mi_edit",
                        on_click=lambda p2: self.setup(p2, k, lot["kind"], None, (lot["dim"], lot["x"], lot["y"], lot["z"]), lot["owner"], lot))
        form.add_button(ui.button("Paint parking spaces", "Stand at the front left corner, looking in"), icon="textures/ui/gsmp_mi_add",
                        on_click=lambda p2: self.paint_form(p2, k))
        if lot.get("paint"):
            form.add_button(ui.button("Take the paint away", "The ground goes back to what it was"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p2: self.unpaint(p2, k))
        if lot["owner"] == str(p.xuid):
            form.add_button(ui.button("Who gets the money", lot.get("company_name") or "Your own balance"), icon="textures/ui/gsmp_mi_business",
                            on_click=lambda p2: self.link_company(p2, k))
        ui.back(form, lambda p2: self.page(p2, k) if k in self.lots else None)
        p.send_form(form)

    def link_company(self, p, k):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return ui.say(p, "bad", "Galaxy Business isn't connected right now.")
        from endstone_galaxylink.registers import register_companies

        def got(p2, data):
            companies, lot = register_companies(data or {}, False), self.lots.get(k)
            if lot is None:
                return
            if not companies:
                return ui.say(p2, "info", "You don't run a company yet, so the money goes to your own balance.")
            cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(lot.get("company"))), 0)

            def submit(p3, raw):
                try:
                    i = int(json.loads(raw)[0])
                except (ValueError, TypeError, IndexError):
                    return
                c = companies[i - 1] if i > 0 else None
                lot["company"], lot["company_name"] = (int(c["id"]), c["name"]) if c else (None, None)
                self.save()
                ui.say(p3, "good", f"The money goes to {c['name']}'s bank account." if c else "The money goes to your own balance.")
            p2.send_form(ModalForm(title=ui.app_title("parking", "Who gets the money", "money"), controls=[
                Dropdown("Parking money goes to", ["My own balance"] + [c["name"] for c in companies], cur)], submit_button="Save", on_submit=submit))
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    # ---------- painted spaces ----------
    def paint_form(self, p, k):
        def submit(p2, data):
            try:
                v = json.loads(data)
                n, length, paint = int(v[0]) + 1, LONGS[int(v[1])][1], PAINTS[int(v[2])][1]
            except (ValueError, TypeError, IndexError):
                return
            self.paint(p2, k, n, length, paint)
        p.send_form(ModalForm(title=ui.app_title("parking", "Paint parking spaces", "money"), controls=[
            Dropdown("You're standing at the front left corner of the first space, looking in. How many spaces, to your right?", [str(i) for i in range(1, 11)], 3),
            Dropdown("Size", [n for n, _ in LONGS], 0), Dropdown("Paint", [n for n, _ in PAINTS], 0)], submit_button="Paint", on_submit=submit))

    def paint(self, p, k, count, length, paint):
        from endstone_galaxylink.roads import is_a, keeps, LOOSE
        lot = self.lots.get(k)
        if lot is None or not self.runs(p, lot):
            return
        if p.dimension.name != lot["dim"]:
            return ui.say(p, "bad", f"Go to {lot['name']} first.")
        l, dim = p.location, p.dimension
        y = math.floor(l.y - 0.1)       # the ground under their feet (also on a slab or a path)
        lines, spaces = layout(math.floor(l.x), math.floor(l.z), l.yaw, count, length)
        xs, zs = [c[0] for c in lines], [c[1] for c in lines]
        if lot["owner"] == CITY and math.dist((l.x, l.z), (lot["x"], lot["z"])) > TAP_RANGE:
            return ui.say(p, "bad", f"Stand within {TAP_RANGE} blocks of the {self.word(lot)}.")
        for other in self.lots.values():
            for s in (other.get("spaces") or []) if other["dim"] == lot["dim"] else []:
                if abs(s[4] - y) < 3 and any(a[0] <= s[2] and s[0] <= a[2] and a[1] <= s[3] and s[1] <= a[3] for a in spaces):
                    return ui.say(p, "bad", "There's a painted space there already.")
        plots, on_line, old = self.plugin.plots, set(lines), []
        for x in range(min(xs), max(xs) + 1):
            for z in range(min(zs), max(zs) + 1):
                plot = plots.at(lot["dim"], x, y, z)
                if (plot is None or plot["id"] != lot.get("plot")) if lot["owner"] != CITY else (plot is not None and plot.get("kind") != "area"):
                    return ui.say(p, "bad", "That goes outside your plot." if lot["owner"] != CITY else "That goes into a player's plot.")
                ground, above = dim.get_block_at(x, y, z), str(dim.get_block_at(x, y + 1, z).type)
                if above not in BLOCKS and not is_a(above, LOOSE):
                    return ui.say(p, "bad", f"Something is in the way at {x}, {z}.")
                if is_a(ground.type, LOOSE):
                    return ui.say(p, "bad", f"The ground isn't level at {x}, {z}.")
                if (x, z) in on_line:
                    if keeps(ground.type):
                        return ui.say(p, "bad", f"The {money.pretty_id(str(ground.type))} at {x}, {z} can't be painted over.")
                    if str(ground.type) != paint:
                        old.append([x, y, z, str(ground.type), dict(ground.data.block_states), paint])
        self.set_blocks(dim, [(r[0], r[1], r[2], r[3], r[5], None) for r in old])
        lot["paint"] = (lot.get("paint") or []) + old
        lot["spaces"] = (lot.get("spaces") or []) + [[*s, y] for s in spaces]
        self.save()
        ui.say(p, "good", f"Painted {count} parking space{'s' if count != 1 else ''}. {lot['name']} covers {len(lot['spaces'])} now.")

    def set_blocks(self, dim, rows):
        """[(x, y, z, only when it's this type, new type, new states)]. Returns how many were left alone."""
        make, skipped = self.plugin.server.create_block_data, 0
        for x, y, z, was, new, states in rows:
            b = dim.get_block_at(x, y, z)
            if str(b.type) != was:
                skipped += 1
                continue
            try:
                data = make(new, states) if states else make(new)
            except Exception:
                data = make(new)
            b.set_data(data, False)
        return skipped

    def unpaint(self, p, k):
        from endstone_galaxylink.safety import area_loaded
        lot = self.lots.get(k)
        if lot is None or not self.runs(p, lot):
            return
        rows = list(reversed(lot.get("paint") or []))
        xs, zs = [r[0] for r in rows], [r[2] for r in rows]
        if p.dimension.name != lot["dim"] or (rows and not area_loaded(p.dimension, min(xs), min(zs), max(xs), max(zs))):
            return ui.say(p, "bad", f"Go to {lot['name']} first.")
        self.set_blocks(p.dimension, [(x, y, z, paint, was, states) for x, y, z, was, states, paint in rows])
        lot["paint"], lot["spaces"] = [], []
        self.save()
        ui.say(p, "good", "The painted spaces are gone.")

    # ---------- the owner of a lot and the cars in it ----------
    def lot_cars(self, p, k):
        lot = self.lots.get(k)
        if lot is None or not self.runs(p, lot):
            return
        cars = self.cars_in(k)
        form = ActionForm(title=ui.app_title("parking", "Cars parked here", "money"), content=ui.intro(
            f"Tap a car that hasn't paid. You can have it towed after {TOW_AFTER // 60} minutes." if cars else "No cars right now."))
        for cid in cars:
            car = self.cars.cars[cid]
            form.add_button(ui.button(f"{car_name(car)} · {car['plate']}", f"{car.get('name', '?')} · {self.state(cid, k)}"), icon=ICON,
                            on_click=lambda p2, c=cid: self.lot_car(p2, k, c))
        ui.back(form, lambda p2: self.page(p2, k) if k in self.lots else None)
        p.send_form(form)

    def state(self, cid, k=None):
        """In a few words: how a car is parked."""
        if cid in self.cars.driving or cid not in self.parked:
            return "Driver in it"
        wrong = self.offence(cid)
        if wrong:
            return "§c" + wrong[1]
        k = k or self.lot_at(*self.spot(cid))
        if k is None:
            return "Free parking"
        left = self.paid_until(cid, k) - time.time()
        return f"Paid, {mins(left / 60)} left" if left > 0 else "Parks free" if self.free_here(cid, self.lots[k]) or not self.lots[k]["rate"] else "Just parked"

    def unpaid_for(self, cid, k):
        rec = self.parked.get(cid)
        if rec is None or self.free_here(cid, self.lots[k]) or not self.lots[k]["rate"]:
            return 0
        return max(0, time.time() - max(rec["since"], self.paid_until(cid, k)))

    def lot_car(self, p, k, cid):
        lot, car = self.lots.get(k), self.cars.cars.get(cid)
        if lot is None or car is None or cid not in self.cars_in(k):
            return
        late = self.unpaid_for(cid, k)
        form = ActionForm(title=ui.app_title("parking", car_name(car), "money"), content=ui.page([
            ui.intro(lot["name"]), "\n".join([ui.kv("Plate", car["plate"]), ui.kv("Owner", car.get("name", "?")), ui.kv("Parking", self.state(cid, k))]),
            "" if late >= TOW_AFTER else f"§7A car can be towed when it hasn't paid for {TOW_AFTER // 60} minutes."]))
        if late >= TOW_AFTER and self.police.is_officer(p):
            form.add_button(ui.button("Police actions", "Ticket or tow it"), icon="textures/ui/gsmp_mi_shield", on_click=lambda p2: self.police_page(p2, cid))
        elif late >= TOW_AFTER:
            form.add_button(ui.button("Have it towed", "It goes to the impound. Its owner pays the fee"), icon=TOW_ICON, on_click=lambda p2: self.owner_tow(p2, k, cid))
        if late >= GRACE:
            form.add_button(ui.button("Call the police", "Ask an officer to come and look"), icon="textures/ui/gsmp_mi_shield", on_click=lambda p2: self.call_police(p2, k, cid))
        ui.back(form, lambda p2: self.lot_cars(p2, k))
        p.send_form(form)

    def owner_tow(self, p, k, cid):
        lot = self.lots.get(k)
        if lot is None or not self.runs(p, lot) or cid not in self.cars_in(k) or self.unpaid_for(cid, k) < TOW_AFTER:
            return ui.say(p, "bad", "That car can't be towed right now.")
        self.tow(p, cid, f"Parked without paying at {lot['name']}", who=lot["name"])

    def call_police(self, p, k, cid):
        now = time.time()
        if now - self.called.get(k, 0) < 120:
            return ui.say(p, "warn", "The police already know. Give them a moment.")
        officers = [o for o in self.plugin.server.online_players if self.police.role(o.xuid) in ("officer", "chief")]
        if not officers:
            return ui.say(p, "info", "No police officers are online right now.")
        self.called[k] = now
        lot, car = self.lots[k], self.cars.cars[cid]
        for o in officers:
            o.send_message(f"§9[Police] §f{p.name}§7 asks for an officer at §f{lot['name']}§7 ({lot['x']}, {lot['z']}): {car_name(car)} {car['plate']} hasn't paid.")
        ui.say(p, "good", "The police were told.")

    # ---------- officers: tickets ----------
    def on_car_tap(self, player, cid):
        """An officer crouched and tapped somebody's car (cars.py). True when it's handled here."""
        if self.police.role(player.xuid) not in ("officer", "chief"):
            return False
        from endstone_galaxylink.safety import later
        later(self.plugin, player, lambda p: self.police_page(p, cid), 1)
        return True

    def near(self, p, cid):
        at = self.spot(cid)
        try:
            return at is not None and "overworld" in p.dimension.name.lower() and math.dist((p.location.x, p.location.z), (at[0], at[2])) <= OFFICER_RANGE
        except Exception:
            return False

    def officer_cars(self, p):
        if not self.police.is_officer(p):
            return
        cars = sorted((c for c in self.cars.out if c in self.cars.cars and self.near(p, c) and self.cars.cars[c]["xuid"] != str(p.xuid)), key=lambda c: self.offence(c) is None)
        form = ActionForm(title=ui.app_title("parking", "Parked cars", "staff"), content=ui.intro(
            "Cars near you. You can also crouch and tap a car." if cars else f"No cars within {OFFICER_RANGE} blocks of you."))
        for cid in cars[:30]:
            car = self.cars.cars[cid]
            form.add_button(ui.button(f"{car_name(car)} · {car['plate']}", self.state(cid)), icon=ICON, on_click=lambda p2, c=cid: self.police_page(p2, c))
        ui.back(form, self.police.officer)
        p.send_form(form)

    def why_not(self, p, cid):
        """Why this officer can't act on this car, or None."""
        car = self.cars.cars.get(cid)
        if car is None or cid not in self.cars.out:
            return "That car isn't here any more."
        if not self.police.is_officer(p):
            return "Only police officers can do that."
        if car["xuid"] == str(p.xuid):
            return "That's your own car."
        if str(car["xuid"]).startswith("lot:"):
            return "It's a dealership's test car. It goes back by itself."
        if car.get("dept"):
            return "Fire Trucks may park anywhere."
        if cid in self.cars.driving or cid not in self.parked:
            return "Someone is driving it. Ask them to move, or fine the driver."
        owner = self.cars.online(car["xuid"])
        if owner is not None and self.police.is_staff(owner) and not self.police.is_staff(p):
            return "Officers can't ticket staff."
        return None if self.near(p, cid) else f"Go within {OFFICER_RANGE} blocks of it."

    def police_page(self, p, cid):
        if not self.police.is_officer(p) or cid not in self.cars.cars or cid not in self.cars.out:
            return ui.say(p, "bad", "That car isn't here any more.")
        car, rec, rules = self.cars.cars[cid], self.parked.get(cid), self.police.rules
        no, wrong = self.why_not(p, cid), self.offence(cid)
        rows = [ui.kv("Plate", car["plate"]), ui.kv("Owner", car.get("name", "?")), ui.kv("Parked", ago(time.time() - rec["since"]).capitalize() if rec else "-"),
                ui.kv("Parking", self.state(cid))]
        if car.get("broken"):
            rows.append(ui.kv("Condition", "§cCrashed"))
        lately = time.time() - self.ticketed.get(cid, 0)
        if lately < TICKET_GAP:
            rows.append(ui.kv("Last ticket", ago(lately).capitalize()))
        form = ActionForm(title=ui.app_title("parking", car_name(car), "staff"), content=ui.page([ui.intro("Police actions on this car."), "\n".join(rows), f"§7{no}" if no else ""]))
        if not no:
            if lately >= TICKET_GAP:
                if wrong:
                    form.add_button(ui.button(f"Write a ticket · {money.fmt(rules[wrong[0]])}", wrong[1]), icon=TICKET_ICON, on_click=lambda p2: self.ticket(p2, cid, *wrong))
                form.add_button(ui.button(f"Ticket: blocking · {money.fmt(rules['blocking_fine'])}", "It blocks a road, a driveway or a door"), icon=TICKET_ICON,
                                on_click=lambda p2: self.ticket(p2, cid, "blocking_fine", "Blocking the way"))
            form.add_button(ui.button(f"Tow it · {money.fmt(rules['tow_fee'])}", "To the impound. The owner pays to get it back"), icon=TOW_ICON, on_click=lambda p2: self.tow_page(p2, cid))
        ui.back(form, self.officer_cars)
        p.send_form(form)

    def ticket(self, p, cid, rule, why):
        no = self.why_not(p, cid)
        if no is None and time.time() - self.ticketed.get(cid, 0) < TICKET_GAP:
            no = "This car just got a ticket."
        if no is None and rule != "blocking_fine" and (self.offence(cid) or [None])[0] != rule:
            no = "It's parked fine now."
        if no:
            return ui.say(p, "bad", no)
        car, cents = self.cars.cars[cid], int(self.police.rules[rule])
        if cents <= 0:
            return ui.say(p, "info", "Staff set this ticket to $0.")
        self.ticketed[cid] = time.time()
        fid = self.police.ticket(car["xuid"], car.get("name", ""), "parking", cents, why, by=p, plate=car["plate"])
        ui.say(p, "good", f"Ticket #{fid}: {money.fmt(cents)} for {car['plate']} ({why}).")
        self.show_ticket(cid)

    def show_ticket(self, cid):
        """The sound of paper at the car, so people around notice."""
        at = self.spot(cid)
        if at:
            self.cars.cmd(f"execute in overworld run playsound item.book.page_turn @a {at[0]:.1f} {at[1] + 1:.1f} {at[2]:.1f} 1 1")

    # ---------- towing ----------
    def tow_page(self, p, cid):
        no = self.why_not(p, cid)
        if no:
            return ui.say(p, "bad", no)
        car, wrong = self.cars.cars[cid], self.offence(cid)
        reasons = ([wrong[1]] if wrong else []) + (["Crashed and left behind"] if car.get("broken") else []) + ["Blocking the way"]
        form = ActionForm(title=ui.app_title("parking", "Tow it?", "staff"), content=ui.page([
            ui.intro(f"{car_name(car)} · {car['plate']}"), f"§7{car.get('name', 'The owner')} pays {money.fmt(self.police.rules['tow_fee'])} to get it back, and can contest it in court."]))
        for why in reasons:
            form.add_button(ui.button(why, "Tow it to the impound"), icon=TOW_ICON, on_click=lambda p2, w=why: self.officer_tow(p2, cid, w))
        ui.back(form, lambda p2: self.police_page(p2, cid))
        p.send_form(form)

    def officer_tow(self, p, cid, why):
        no = self.why_not(p, cid)
        if no:
            return ui.say(p, "bad", no)
        self.tow(p, cid, why)

    def tow(self, p, cid, why, who=None):
        """To the impound: a towing ticket, plus the parking tickets this car hasn't paid."""
        car, at = self.cars.cars[cid], self.spot(cid)
        fines = [f["id"] for f in self.police.store.open_fines(car["xuid"]) if f.get("kind") == "parking" and f.get("plate") == car["plate"]]
        cost = int(self.police.rules["tow_fee"])
        if cost > 0:
            fines.append(self.police.ticket(car["xuid"], car.get("name", ""), "towing", cost, why, by=p, plate=car["plate"], who=who))
        self.cars.put_away(cid, quiet=True)
        self.parked.pop(cid, None)
        car["impound"] = {"at": time.time(), "why": why, "by": who or f"Officer {p.name}", "fines": fines}
        self.cars.save_car(cid)
        if at:
            self.cars.cmd(f"execute in overworld run playsound random.anvil_use @a {at[0]:.1f} {at[1]:.1f} {at[2]:.1f} 0.6 0.7")
        self.police.tell(car["xuid"], car.get("name", ""), f"§cYour {car_name(car)} ({car['plate']}) was towed§7: {why}. Pay its tickets in §f/police§7, "
                         "then pick it up at a Police Desk or the DMV.", toast=("§cYour car was towed", car["plate"]))
        ui.say(p, "good", f"{car['plate']} was towed to the impound.")

    # ---------- the impound ----------
    def impounded(self, xuid):
        return [c for c in self.cars.mine(xuid) if self.cars.cars[c].get("impound")]

    def owed(self, car):
        """The tickets that keep a car in the impound: not paid, not cancelled and not waiting for a judge."""
        rows = [self.police.store.fine(i) for i in car["impound"]["fines"]]
        return [f for f in rows if f and f["status"] in ("due", "overdue")]

    def at_desk(self, p):
        """Near a Police Desk or a DMV desk. When the server has neither yet, anywhere is fine."""
        if p.is_op or self.cars.at_dmv(p):
            return True
        desks = [k for k, kind in self.police.places.items() if kind == "desk"]
        for k in desks:
            dim, x, _, z = k.rsplit(":", 3)
            if dim == p.dimension.name and math.dist((p.location.x, p.location.z), (int(x), int(z))) <= DESK_RANGE:
                return True
        npcs = getattr(self.plugin, "npcs", None)
        return not desks and not any("dmv" in r.get("actions", []) for r in (npcs.npcs.values() if npcs else []))

    def impound_page(self, p, cid):
        car = self.cars.cars.get(cid)
        if car is None or not car.get("impound") or car["xuid"] != str(p.xuid):
            return
        owed, imp = self.owed(car), car["impound"]
        form = ActionForm(title=ui.app_title("parking", "In the impound", "money"), content=ui.page([
            ui.intro(f"{car_name(car)} · {car['plate']}"),
            "\n".join([ui.kv("Why", imp["why"]), ui.kv("Towed by", imp["by"]), ui.kv("Towed", ago(time.time() - imp["at"]).capitalize()),
                       ui.kv("To pay", money.fmt(sum(f["cents"] for f in owed)) if owed else "§aNothing")]),
            "§7Pay its tickets, or contest them in court, then pick it up at a Police Desk or the DMV." if owed else
            "" if self.at_desk(p) else "§7Everything is settled. Pick it up at a Police Desk or the DMV."]))
        if owed:
            form.add_button(ui.button(f"Pay it all · {money.fmt(sum(f['cents'] for f in owed))}", f"{len(owed)} ticket{'s' if len(owed) != 1 else ''}", "§a"), icon=PAY_ICON,
                            on_click=lambda p2: self.pay_all(p2, cid))
            form.add_button(ui.button("See the tickets", "Pay one, or contest it in court"), icon=TICKET_ICON, on_click=self.police.my_fines)
        elif self.at_desk(p):
            form.add_button(ui.button("Pick it up", "Back to your garage"), icon=ICON, on_click=lambda p2: self.release(p2, cid))
        ui.back(form, self.cars.menu)
        p.send_form(form)

    def pay_all(self, p, cid):
        car = self.cars.cars.get(cid)
        if car is None or not car.get("impound") or car["xuid"] != str(p.xuid):
            return
        owed = self.owed(car)
        total = sum(f["cents"] for f in owed)
        if owed:
            if not self.eco.charge(p, total, f"Impound: {car['plate']}"):
                return ui.say(p, "bad", f"You need {money.fmt(total)}.")
            for f in owed:
                self.police.store.set_fine(f["id"], "paid", paid_at=time.time())
                self.police.pay_out(f, f["cents"])
            ui.say(p, "good", f"Paid {money.fmt(total)}.")
        self.impound_page(p, cid)

    def release(self, p, cid):
        car = self.cars.cars.get(cid)
        if car is None or not car.get("impound") or car["xuid"] != str(p.xuid) or self.owed(car):
            return
        if not self.at_desk(p):
            return ui.say(p, "info", "Pick it up at a Police Desk or the DMV.")
        car.pop("impound")
        if car.get("broken"):
            car["at_dmv"] = True      # it was towed already: only the repair is left
        self.cars.save_car(cid)
        ui.say(p, "good", f"Your {car_name(car)} is back in your garage." + (" It still needs a repair at the DMV." if car.get("broken") else " Bring it out with /car."))

    # ---------- finding a place to park ----------
    def find(self, p):
        """/car > Find parking: the closest lots and meters, with GPS."""
        l = p.location
        rows = sorted((math.dist((l.x, l.z), (lot["x"], lot["z"])), k) for k, lot in self.lots.items() if lot["dim"] == p.dimension.name)
        form = ActionForm(title=ui.app_title("parking", "Find parking", "home"), content=ui.intro("Closest first. GPS shows the way." if rows else "There's no paid parking here yet."))
        seen = set()
        for d, k in rows:
            lot = self.lots[k]
            if (lot["name"], lot["kind"]) in seen and lot["kind"] == "meter":
                continue           # a street of meters with one name is one place
            seen.add((lot["name"], lot["kind"]))
            if len(seen) > 30:
                break
            free = self.spaces_line(k)
            form.add_button(ui.button(lot["name"], " · ".join([f"{int(d):,} blocks", f"{money.fmt(lot['rate'])} an hour" if lot["rate"] else "Free"] + ([free] if free else []))),
                            icon=MAP_ICON, on_click=lambda p2, lot=lot: self.plugin.freight.gps(p2, lot))
        ui.back(form, self.cars.menu)
        p.send_form(form)
