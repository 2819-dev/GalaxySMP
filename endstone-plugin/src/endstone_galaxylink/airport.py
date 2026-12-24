"""Airports: fly to far parts of the map.

    Staff build the airports themselves, then register each one where arriving passengers should land (the arrivals
    gate), facing the way they should look:
        /airport add <CODE> <name...>     e.g. /airport add GSA Galaxy International
        /airport remove <CODE>
        /airport list                     every airport, with where it is
        /airport price <base> <per1000>   ticket price: base + this much for every 1,000 blocks (dollars)
        /airport go <CODE>                staff: fly there for free
    Check-in   a Shop NPC with the "Airport check-in" action ticked (/shopnpc), or /airport within CHECKIN_RANGE blocks of
               an airport's gate. Players pick a destination on the departures board and pay (cash or bank card).
    The flight the screen fades to black, a "now boarding" title, then the player lands at the destination's gate.
               Their car (if one is out) goes back to their garage.
"""
import math
import time

from endstone.form import ActionForm

from endstone_galaxylink import money, ui

CONFIG = "airports"
PRICES = "airport_prices"
ICON = "textures/ui/gsmp_mi_plane"
CHECKIN_RANGE = 48           # /airport works this close to an airport's gate (or near a check-in NPC)
DEFAULT_BASE = 2500          # $25 a ticket...
DEFAULT_PER_1000 = 5000      # ...plus $50 for every 1,000 blocks
OTHER_DIM = 25000            # flights between dimensions: a flat $250 on top of the base
FLIGHT_TICKS = 70            # about 3.5 seconds in the air
COOLDOWN = 10


def clean_code(text):
    code = "".join(ch for ch in str(text).upper() if ch.isalnum())[:4]
    return code if len(code) >= 2 else None


def fare(a, b, base=DEFAULT_BASE, per=DEFAULT_PER_1000):
    if a["dim"] != b["dim"]:
        return base + OTHER_DIM
    d = math.dist((a["x"], a["z"]), (b["x"], b["z"]))
    return int(base + per * d / 1000)


def distance(a, b):
    return None if a["dim"] != b["dim"] else int(math.dist((a["x"], a["z"]), (b["x"], b["z"])))


class Airports:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.ports = self.eco.get_config(CONFIG) or {}    # CODE -> {"name", "dim", "x", "y", "z", "yaw"}
        self.flying = {}                                  # xuid -> when their flight left

    def save(self):
        self.eco.set_config(CONFIG, self.ports)

    def prices(self):
        p = self.eco.get_config(PRICES) or {}
        return int(p.get("base", DEFAULT_BASE)), int(p.get("per1000", DEFAULT_PER_1000))

    # ---------- where is the player ----------
    def nearest(self, player, within=CHECKIN_RANGE):
        """The airport whose gate is closest to the player (within range), or None."""
        try:
            l, dim = player.location, player.dimension.name
        except Exception:
            return None
        best = None
        for code, a in self.ports.items():
            if a["dim"] != dim:
                continue
            d = math.dist((l.x, l.z), (a["x"], a["z"]))
            if d <= within and (best is None or d < best[0]):
                best = (d, code)
        return best[1] if best else None

    def near_checkin_npc(self, player):
        npcs = getattr(self.plugin, "npcs", None)
        if npcs is None:
            return False
        try:
            l, dim = player.location, player.dimension.name
            return any("airport" in rec.get("actions", []) and rec.get("dim") == dim and math.dist((l.x, l.z), (rec["x"], rec["z"])) <= 16
                       for rec in npcs.npcs.values())
        except Exception:
            return False

    def here(self, player):
        """The airport the player is checking in at: the nearest one, also from a check-in NPC a bit further out."""
        return self.nearest(player) or (self.nearest(player, 400) if self.near_checkin_npc(player) else None)

    # ---------- /airport ----------
    def command(self, sender, args):
        sub = args[0].lower() if args else ""
        is_op = getattr(sender, "is_op", True)
        if sub in ("add", "set", "remove", "delete", "list", "price", "go") and is_op:
            return self.staff(sender, sub, args[1:])
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"§bAirports: §f{', '.join(self.ports) or 'none yet'}.")
        if sub in ("add", "set", "remove", "delete", "price", "go"):
            return ui.say(sender, "bad", "Only staff can set up airports.")
        self.open(sender)

    def staff(self, sender, sub, rest):
        if sub == "list":
            if not self.ports:
                return sender.send_message("§7No airports yet. Stand at an arrivals gate and use /airport add <CODE> <name>.")
            base, per = self.prices()
            lines = [f"§b{code} §f{a['name']} §7({a['dim']} {round(a['x'])}, {round(a['y'])}, {round(a['z'])})" for code, a in sorted(self.ports.items())]
            return sender.send_message("§bAirports\n" + "\n".join(lines) + f"\n§7Tickets: {money.fmt(base)} + {money.fmt(per)} per 1,000 blocks.")
        if sub == "price":
            a, b = (money.parse(rest[0]) if len(rest) > 0 else None), (money.parse(rest[1]) if len(rest) > 1 else None)
            if a is None or b is None or a < 0 or b < 0:
                return sender.send_message("§cUse /airport price <base> <per 1,000 blocks>, in dollars. Example: /airport price 100 50")
            self.eco.set_config(PRICES, {"base": int(a), "per1000": int(b)})
            return sender.send_message(f"§aTickets now cost {money.fmt(a)} + {money.fmt(b)} per 1,000 blocks.")
        code = clean_code(rest[0]) if rest else None
        if code is None:
            return sender.send_message(f"§cGive an airport code of 2 to 4 letters, e.g. /airport {sub} GSA" + (" Galaxy International" if sub in ("add", "set") else ""))
        if sub in ("remove", "delete"):
            if self.ports.pop(code, None) is None:
                return sender.send_message(f"§cThere's no airport {code}.")
            self.save()
            return sender.send_message(f"§aAirport {code} removed.")
        if sub == "go":
            if code not in self.ports or not hasattr(sender, "xuid"):
                return sender.send_message(f"§cThere's no airport {code}.")
            return self.fly(sender, code, 0, free=True)
        if not hasattr(sender, "location"):
            return sender.send_message("§cStand at the arrivals gate in game to add an airport.")
        name = " ".join(rest[1:]).strip()[:40] or self.ports.get(code, {}).get("name") or f"{code} Airport"
        l = sender.location
        self.ports[code] = {"name": name, "dim": sender.dimension.name, "x": round(l.x, 2), "y": round(l.y, 2), "z": round(l.z, 2),
                            "yaw": round(l.yaw, 1)}
        self.save()
        sender.send_message(f"§a{code} · {name} is set here: passengers land on this spot, facing this way. "
                            f"§7Add a Shop NPC with \"Airport check-in\" ticked (/shopnpc) at its desk.")

    # ---------- the departures board ----------
    def open(self, player):
        if not self.ports:
            return ui.empty_page(self.plugin, player, "phone", "Airport", "Flights between cities",
                                 ["§fThere are no airports yet.", "§7When staff open one, you can book", "§7flights there."])
        code = self.here(player)
        if code is None and not player.is_op:
            return ui.empty_page(self.plugin, player, "gps", "Airport", "Flights between cities",
                                 ["§fGo to an airport to book a flight.", "§7Airports: §f" + ", ".join(self.ports)[:120]],
                                 [("Directions with GPS", lambda p: self.plugin.gps.home(p))] if getattr(self.plugin, "gps", None) else [])
        self.board(player, code)

    def board(self, player, code):
        base, per = self.prices()
        here = self.ports.get(code)
        lines = [ui.intro(f"{here['name']} ({code}) · Departures" if here else "Departures (staff: from anywhere)"),
                 ui.kv("Your money", money.fmt(self.eco.get(player.xuid)))]
        form = ActionForm(title=ui.title("Airport", "home"), content=ui.page(lines))
        others = [(c, a) for c, a in sorted(self.ports.items()) if c != code]
        if not others:
            form.content += "\n\n§7No other airports to fly to yet."
        for c, a in others:
            cost = fare(here, a, base, per) if here else 0
            dist = distance(here, a) if here else None
            sub = (f"{dist:,} blocks" if dist is not None else "Another dimension") if here else "Free (staff)"
            form.add_button(ui.button(f"{c} · {a['name']}", f"{sub} · {money.fmt(cost)}" if here else sub), icon=ICON,
                            on_click=lambda p, c=c, cost=cost: self.confirm(p, code, c, cost))
        ui.close(form)
        player.send_form(form)

    def confirm(self, player, frm, to, cost):
        a = self.ports.get(to)
        if a is None:
            return
        form = ActionForm(title=ui.title("Boarding pass", "home"), content=ui.page([
            "\n".join(["§l§fGALAXY AIRWAYS§r", "", ui.kv("Passenger", player.name), ui.kv("From", frm or "Staff"),
                       ui.kv("To", f"{to} · {a['name']}"), ui.kv("Fare", money.fmt(cost))]),
            "§7Your car, if one is out, goes back to your garage."]))
        form.add_button(ui.button(f"Board · {money.fmt(cost)}", "Take off now"), icon=ICON, on_click=lambda p: self.fly(p, to, cost, free=frm is None))
        ui.back(form, lambda p: self.board(p, frm))
        player.send_form(form)

    # ---------- the flight ----------
    def busy(self, player):
        cars = getattr(self.plugin, "cars", None)
        return cars is not None and cars.busy(player)

    def fly(self, player, to, cost, free=False):
        a = self.ports.get(to)
        if a is None:
            return
        x = str(player.xuid)
        now = time.time()
        if now - self.flying.get(x, 0) < COOLDOWN:
            return ui.say(player, "warn", "You're already on a flight.")
        if self.busy(player):
            return ui.say(player, "bad", "You can't fly from a minigame.")
        if not free and cost and not self.eco.charge(player, cost):
            return ui.say(player, "bad", f"The ticket is {money.fmt(cost)}.")
        if not free and cost and getattr(self.plugin, "bank", None) is not None:
            self.plugin.bank.government_income(cost, f"Plane ticket ({player.name})", "airport", player)
        self.flying[x] = now
        prog = getattr(self.plugin, "progress", None)
        if prog is not None:
            prog.did(player, "flight")
        cars = getattr(self.plugin, "cars", None)
        if cars is not None:
            for cid in cars.mine(x):
                if cid in cars.out and not cars.cars[cid].get("broken"):
                    cars.put_away(cid, quiet=True)
        from endstone_galaxylink.safety import later, run_cmd
        try:
            run_cmd(self.plugin, f'camera "{player.name}" fade time 0.6 {FLIGHT_TICKS / 20:.1f} 0.8 color 8 14 40', quiet=True)
            run_cmd(self.plugin, f'execute as "{player.name}" at @s run playsound elytra.loop @s ~ ~ ~ 0.6 0.7', quiet=True)
        except Exception:
            pass
        self.title(player, "§fNow boarding", f"§7Flying to §b{a['name']}")
        later(self.plugin, player, lambda p: self.land(p, to), FLIGHT_TICKS)

    def land(self, player, to):
        a = self.ports.get(to)
        if a is None:
            return
        from endstone.level import Location
        try:
            dim = self.plugin.server.level.get_dimension(a["dim"])
        except Exception:
            dim = player.dimension
        try:
            player.teleport(Location(dim, float(a["x"]), float(a["y"]), float(a["z"]), 0.0, float(a.get("yaw", 0.0))))
        except Exception as e:
            self.plugin.logger.warning(f"Airport: {e}")
            return ui.say(player, "bad", "The flight couldn't land. Please tell staff.")
        self.title(player, f"§fWelcome to §b{a['name']}", "§7Thanks for flying Galaxy Airways")

    def title(self, player, top, sub):
        try:
            from endstone_galaxylink.announcements import show_title
            show_title(self.plugin, player, top, sub, 10, 50, 15)
        except Exception:
            pass
