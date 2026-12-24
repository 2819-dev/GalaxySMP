"""First Steps: the guided start for new players (2.176).

On their very first join a player gets a phone, a short hello and the rules, and then four steps:

    ID      get an ID card at the DMV
    Job     pick a first job (its tools are included) and earn the first pay
    Bank    link the website account and put the first money in the bank
    Home    claim a plot or an apartment, or save a home anywhere

Nobody has to remember a command: a bar at the top of the screen shows the next step, and the First Steps page (first in the
phone, the Main Menu and the Help menu, or a Guide NPC) says what to do and has a button that does it. When a step is at a place (the
DMV, an ATM, a free plot) GPS shows the way there. Places that don't exist on the server yet are left out: without a
DMV desk the ID is made right on the page, and without an ATM the bank opens there.

Steps finish by themselves, in any order, whichever way the player did them. Each one pays a little and all of them pay a
bonus, once, and only to players who started here as new. Anyone else can open the page too (steps they already did are
ticked); it pays them nothing. Every step can be skipped, and the bar can be hidden.
"""

import json
import math
import time

from endstone.form import ActionForm

from endstone_galaxylink import money, ui
from endstone_galaxylink.jobs import JOB_BY_KEY
from endstone_galaxylink.safety import later, online_ids

STEP_PAY = 50_00
BONUS = 250_00
ORDER = ("id", "job", "bank", "home")
ICON = "textures/ui/gsmp_mi_star"
STEPS = {   # name on the list, what the bar says, icon, toast when it's done
    "id": ("Get your ID", "Get your ID card", "textures/ui/gsmp_mi_license", "You have an ID"),
    "job": ("Start your first job", "Get a job and earn your first pay", "textures/ui/gsmp_mi_pickaxe", "You earned your first pay"),
    "bank": ("Open your bank account", "Put money in the bank", "textures/ui/gsmp_mi_wallet", "Your bank account is open"),
    "home": ("Find a home", "Find a place to live", "textures/ui/gsmp_mi_home", "You have a home"),
}
TOOLS = {   # what a first job needs that the welcome kit doesn't have
    "farmer": (("minecraft:stone_hoe", 1), ("minecraft:wheat_seeds", 16)),
    "digger": (("minecraft:stone_shovel", 1),),
    "fisher": (("minecraft:fishing_rod", 1),),
    "builder": (("minecraft:oak_planks", 64),),
}
HOW = {   # the first thing to do in each job
    "miner": "Mine stone or ore with your pickaxe.",
    "lumberjack": "Chop a tree with your axe.",
    "farmer": "Plant your seeds on hoed dirt near water, and harvest them when they turn golden. Melons and pumpkins pay too.",
    "hunter": "Defeat a mob. Zombies and skeletons come out at night.",
    "digger": "Dig dirt, sand or gravel with your shovel.",
    "builder": "Place some blocks, for example on your own plot.",
    "fisher": "Use your fishing rod at any water.",
    "pilot": "Glide with an elytra.",
}
FAR = 300                  # further than this from a place: also offer the way back to spawn
HELLO_TRIES = 3            # the hello comes back if something else closed it


class NewPlayer:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.execute("CREATE TABLE IF NOT EXISTS first_steps (xuid TEXT PRIMARY KEY, data TEXT)")
        self.db.commit()
        self.cache = {}      # xuid -> record, or None when they never started
        self.bars = {}       # player uuid text -> (boss bar, what it says)
        self.hellos = {}     # player uuid text -> how often the hello was shown

    # ---------- the record ----------
    def record(self, xuid):
        x = str(xuid)
        if x not in self.cache:
            row = self.db.execute("SELECT data FROM first_steps WHERE xuid = ?", (x,)).fetchone()
            self.cache[x] = json.loads(row[0]) if row else None
        return self.cache[x]

    def save(self, player, rec):
        self.cache[str(player.xuid)] = rec
        self.db.execute("INSERT OR REPLACE INTO first_steps (xuid, data) VALUES (?, ?)", (str(player.xuid), json.dumps(rec)))
        self.db.commit()
        prog = getattr(self.plugin, "progress", None)
        if prog is not None:
            prog.touch(player)   # the website's Getting started list shows it too

    def active(self, player):
        """Still on their First Steps?"""
        rec = self.record(player.xuid)
        return bool(rec) and not rec.get("finished")

    def summary(self, xuid):
        """For the website: which steps are behind them (None: never started)."""
        rec = self.record(xuid)
        return {"done": [k for k in ORDER if k in rec["done"]], "total": len(ORDER), "finished": bool(rec.get("finished"))} if rec else None

    def count_text(self, player):
        rec = self.record(player.xuid) or {"done": {}}
        return f"{len(rec['done'])} of {len(ORDER)} done"

    def next_step(self, rec):
        return next((k for k in ORDER if k not in rec["done"]), None)

    # ---------- is a step done? ----------
    def is_done(self, player, key):
        p, x = self.plugin, str(player.xuid)
        if key == "id":
            return bool(p.govrecords.number(x))
        if key == "job":
            return int((p.jobs.data.get(x) or {}).get("xp") or 0) > 0
        if key == "bank":
            return bool(p.bank.cards.get(x))   # a deposit is noticed by did()
        return bool(p.plots.owned(x) or p.plots.roommate_of(x) or p.teleports.homes(player))

    def did(self, player, key):
        """Another module saw the player finish a step."""
        rec = self.record(player.xuid)
        if rec and not rec.get("finished") and key not in rec["done"]:
            self.complete(player, rec, key)

    # ---------- starting ----------
    def begin(self, player):
        """The very first join, once the Main Menu is behind them: a phone, then the hello."""
        if self.record(player.xuid) is not None:
            return
        self.save(player, {"started": time.time(), "paid": True, "done": {}})
        phone = getattr(self.plugin, "phone", None)
        try:
            if phone is not None and not phone.has_phone(player):
                phone.give(player)   # in the last hotbar slot, like everyone's
        except Exception as e:
            self.plugin.logger.warning(f"First Steps: no phone for {player.name}: {e}")
        later(self.plugin, player, self.hello, 60)   # the joining screen has to be gone first

    def hello(self, player):
        rec = self.record(player.xuid)
        if rec is None or rec.get("rules"):
            return
        uid = str(player.unique_id)
        self.hellos[uid] = self.hellos.get(uid, 0) + 1
        form = ActionForm(title=ui.title("Welcome to GalaxySMP"), content=ui.page([
            f"§fHi {player.name}! This is a city people build and run together: they have jobs, shops, homes and cars.",
            "§fFour short steps get you settled: an §lID§r§f, a §ljob§r§f, a §lbank account§r§f and a §lhome§r§f.",
            f"§7Each step pays {money.fmt(STEP_PAY)}, and finishing them all pays {money.fmt(BONUS)} more.",
            "§7You also got a phone. First Steps is the first thing on it, whenever you need it."]))
        form.add_button(ui.button("Let's go", "First, the rules"), icon=ICON, on_click=self.rules)
        form.on_close = self.hello_closed
        player.send_form(form)

    def hello_closed(self, player):
        if self.hellos.get(str(player.unique_id), 0) < HELLO_TRIES:
            later(self.plugin, player, self.hello, 100)

    def rules(self, player):
        lines = [ui.intro("Everyone here follows these.", divider=False)]
        for sec in (self.plugin.help.data.get("rules") or [])[:8]:
            title = str(sec.get("title", "")).split(". ", 1)[-1]
            items = [str(i) for i in sec.get("items") or []]
            # the bold start of each rule is the rule; the rest explains it (Help > Rules has all of it)
            short = [i.split("**")[1].rstrip(" .,:") if i.count("**") >= 2 else i.rstrip(".") for i in items]
            lines.append(f"§l§f{title}§r\n" + "\n".join(f"§7- {s}" for s in short))
        form = ActionForm(title=ui.title("The rules"), content=ui.page(lines))
        form.add_button(ui.button("I'll follow the rules"), icon="textures/ui/gsmp_mi_check", on_click=self.agreed)
        form.on_close = self.hello_closed
        player.send_form(form)

    def agreed(self, player):
        rec = self.record(player.xuid)
        rec["rules"] = time.time()
        self.save(player, rec)
        self.open(player)

    # ---------- the pages ----------
    def open(self, player):
        """First Steps, for anyone."""
        rec = self.record(player.xuid)
        if rec is None:   # not new here: the same page without the pay
            rec = {"started": time.time(), "paid": False, "rules": time.time(), "done": {k: time.time() for k in ORDER if self.is_done(player, k)}}
            if len(rec["done"]) == len(ORDER):
                rec["finished"] = time.time()
            self.save(player, rec)
        if not rec.get("rules"):
            return self.hello(player)
        if rec.get("finished"):
            return self.whats_next(player)
        now = self.next_step(rec)
        lines = "\n".join(ui.check(k in rec["done"], STEPS[k][0] + (" §8(skipped)" if rec["done"].get(k) == "skip" else "")) for k in ORDER)
        form = ActionForm(title=ui.title("First Steps"), content=ui.page([
            ui.intro("Settle in, one step at a time. You can do them in any order.", divider=False), lines,
            f"§7Each step pays {money.fmt(STEP_PAY)}. All of them pay {money.fmt(BONUS)} more." if rec["paid"] else ""]))
        for k in sorted((k for k in ORDER if k not in rec["done"]), key=lambda k: k != now):
            form.add_button(ui.button(STEPS[k][0], "Do this next" if k == now else ""), icon=STEPS[k][2], on_click=lambda p, k=k: self.step(p, k))
        form.add_button(ui.button("Show the bar" if rec.get("nobar") else "Hide the bar", "The next step at the top of your screen"),
                        icon="textures/ui/gsmp_mi_settings", on_click=self.toggle_bar)
        ui.close(form)
        player.send_form(form)

    def toggle_bar(self, player):
        rec = self.record(player.xuid)
        rec["nobar"] = not rec.get("nobar")
        self.save(player, rec)
        self.open(player)

    def step(self, player, key):
        rec = self.record(player.xuid)
        if key in rec["done"]:
            return self.open(player)
        {"id": self.id_step, "job": self.job_step, "bank": self.bank_step, "home": self.home_step}[key](player)

    def page(self, player, key, lines, buttons):
        """One step: what it's for, then its buttons [(label, small line, icon, on_click)]."""
        form = ActionForm(title=ui.title(STEPS[key][0]), content=ui.page(lines))
        for label, sub, icon, click in buttons:
            form.add_button(ui.button(label, sub), icon=icon, on_click=click)
        form.add_button(ui.button("Skip this step", "You can still do it later"), icon="textures/ui/gsmp_mi_close", on_click=lambda p: self.skip(p, key))
        ui.back(form, self.open)
        player.send_form(form)

    def skip(self, player, key):
        rec = self.record(player.xuid)
        if key not in rec["done"]:
            rec["done"][key] = "skip"
            self.save(player, rec)
        self.open(player) if self.next_step(rec) else self.finish(player, rec)

    # ---------- the way there ----------
    @staticmethod
    def far(player, place):
        l = player.location
        return math.dist((l.x, l.z), (place["x"], place["z"])) if place["dim"] == player.dimension.name else None

    def nearest(self, player, places):
        """The closest of these places in the player's dimension (or the first one somewhere else), or None."""
        return min(places, key=lambda p: (self.far(player, p) is None, self.far(player, p) or 0), default=None)

    def way_buttons(self, player, place, label):
        d = self.far(player, place)
        out = [(label, f"GPS shows the way, {int(d):,} blocks" if d is not None else f"In the {place['dim']}", "textures/ui/gsmp_mi_map",
                lambda p: self.plugin.gps.go(p, place))]
        if (d is None or d > FAR) and self.eco.get_config("spawn"):
            out.append(("Go to spawn first", "Most places are near it", "textures/ui/gsmp_mi_warp", self.plugin.teleports.spawn))
        return out

    def desk(self, player, action, label, hint):
        """The closest NPC with this action, as a GPS place."""
        return self.nearest(player, [{**self.plugin.gps.spot_place(label, n), "hint": hint}
                                     for n in self.plugin.npcs.npcs.values() if action in (n.get("actions") or [])])

    # ---------- 1. ID ----------
    def id_step(self, player):
        from endstone_galaxylink.govrecords import ID_FEE
        rec = self.plugin.govrecords
        lines = ["§fYour ID card shows your gamertag and your number. You need it to drive, to start a company and for a bank loan.",
                 ui.kv("Fee", money.fmt(ID_FEE)) + "\n" + ui.kv("You have", self.eco.balance_text(player))]
        place = self.desk(player, "dmv", "the DMV", "Tap the clerk and pick Get an ID.")
        if place is None:
            buttons = [("Get my ID", money.fmt(ID_FEE), STEPS["id"][2], lambda p: rec.make_id(p, lambda q: self.did(q, "id")))]
        elif self.plugin.cars.at_dmv(player):
            lines.append("§aYou're at the DMV.")
            buttons = [("Get my ID", money.fmt(ID_FEE), STEPS["id"][2], self.plugin.cars.id_page)]
        else:
            lines.append("§7The DMV makes them. Tap the clerk at the desk and pick Get an ID.")
            buttons = self.way_buttons(player, place, "Take me to the DMV")
        self.page(player, "id", lines, buttons)

    # ---------- 2. job ----------
    def job_step(self, player):
        jobs = self.plugin.jobs
        info = jobs.info(player)
        if info is None:
            free = str(player.xuid) not in jobs.data
            return self.page(player, "job", [
                "§fA job pays you for things you already do, like mining, farming or fishing. The money lands in your pocket every few seconds.",
                "§7Your first job is free and comes with its tools. Pick what you enjoy: changing jobs later costs money." if free else ""],
                [("See the jobs", "Pick one", STEPS["job"][2], jobs.menu)])
        _, name, icon, pay = JOB_BY_KEY[info["job"]]
        self.page(player, "job", [f"§fYou're a §l{name}§r§f. Now earn your first pay.", f"§f{HOW.get(info['job'], '')}", f"§7{pay}"],
                  [(f"About being a {name}", "Your level and today's pay", icon, jobs.menu)])

    # ---------- 3. bank ----------
    def bank_step(self, player):
        bank = self.plugin.bank
        if not self.plugin.social.linked(player):
            return self.page(player, "bank", [
                "§fThe bank keeps your money safe, pays interest on savings, and gives you a card to pay with.",
                "§fYour account belongs to your GalaxySMP website account, so link that first. It takes a minute, with a phone or computer. Ask a parent if you need help.",
                "§7Then come back here."],
                [("Link my account", "Scan a code or type it on the website", "textures/ui/gsmp_mi_phone", self.plugin.welcome.open_link)])
        lines = ["§fYour account is linked, so your bank account is ready. Put in any amount to start using it, even $10.",
                 ui.kv("You have", self.eco.balance_text(player))]
        spots = []
        for key, pl in bank.places.items():
            try:
                dim, x, y, z = key.rsplit(":", 3)
                name = "the ATM" if pl.get("kind") == "atm" else "the bank"
                spots.append({**self.plugin.gps.spot_place(name, {"dim": dim, "x": int(x), "y": int(y), "z": int(z)}), "hint": "Tap it and pick Deposit cash."})
            except ValueError:
                continue
        place = self.nearest(player, spots)
        if place is None:
            buttons = [("Open the bank", "Pick Deposit cash", STEPS["bank"][2], bank.command)]
        else:
            lines.append("§7Cash goes in at an ATM or a bank counter. Tap it and pick Deposit cash.")
            buttons = self.way_buttons(player, place, f"Take me to {place['label']}")
        self.page(player, "bank", lines, buttons)

    # ---------- 4. home ----------
    def free_place(self, player, apt):
        """The closest plot (or apartment) this player may claim right now, or None."""
        plots = self.plugin.plots
        if not plots.room(player, "apt" if apt else False):
            return None
        free = [p for p in plots.plots.values() if p.get("kind") == "plot" and not p.get("owner") and p.get("status") == "ready"
                and p.get("claim", "all") == "all" and not p.get("shop") and bool(p.get("apt")) == apt]
        return self.nearest(player, [{**self.plugin.gps.plot_place(p), "plot": p, "hint": "Open First Steps on your phone to claim it."} for p in free])

    def home_step(self, player):
        plots = self.plugin.plots
        here = plots.at_player(player)
        buttons = []
        if here and here.get("kind") == "plot" and not here.get("owner") and not here.get("shop"):
            buttons.append((f"Claim {ui.clip(plots.label(here), 24)}", "You're standing in it", "textures/ui/gsmp_mi_check", self.claim_here))
        plot, flat = self.free_place(player, False), self.free_place(player, True)
        if plot and plot["plot"] is not here:
            buttons += self.way_buttons(player, plot, "Take me to a free plot")
        if flat and flat["plot"] is not here:
            rent, price = int(flat["plot"].get("rent") or 0), int(flat["plot"].get("price") or 0)
            cost = f"{money.exact(rent)} a day" if rent else money.exact(price) if price else "free"
            buttons.append(("Take me to an apartment", f"{cost}, {int(self.far(player, flat) or 0):,} blocks", "textures/ui/gsmp_mi_business",
                            lambda p: self.plugin.gps.go(p, flat)))
        buttons.append(("Live right here", "Save this spot as your home", STEPS["home"][2], self.save_home))
        self.page(player, "home", [
            "§fA plot is your own land: only you and people you add can build there. An apartment is the same, inside a building.",
            "§7Or live anywhere in the wild: save the spot as your home and you can always come back to it. Land in the wild isn't protected." if plot or flat or len(buttons) > 1
            else "§7There's no free plot right now. Save a spot as your home, and claim a plot when one opens up."], buttons)

    def claim_here(self, player):
        plots = self.plugin.plots
        plots.ensure_tool(player)   # claiming uses up the Plot Claiming Shovel
        l = player.location
        plots.try_claim(player, Spot(player.dimension, l))

    def save_home(self, player):
        self.plugin.teleports.set_home(player, [])

    # ---------- finishing ----------
    def complete(self, player, rec, key):
        rec["done"][key] = time.time()
        self.save(player, rec)   # saved before the money, so a crash can't pay twice
        if rec["paid"]:
            self.eco.credit(player, STEP_PAY)
        ui.say(player, "good", f"{STEPS[key][3]}!" + (f" §e+{money.fmt(STEP_PAY)}" if rec["paid"] else ""))
        try:
            player.send_toast("§aFirst Steps", STEPS[key][3])
            player.play_sound(player.location, "random.levelup", 0.6, 1.3)
        except Exception:
            pass
        nxt = self.next_step(rec)
        if nxt is None:
            return self.finish(player, rec)
        if key != "job":   # the first pay comes in the middle of working: don't put a page in front of them
            later(self.plugin, player, lambda p: self.step(p, nxt) if self.quiet(p) else None, 60)

    def finish(self, player, rec):
        if rec.get("finished"):
            return
        rec["finished"] = time.time()
        self.save(player, rec)
        self.drop_bar(player)
        # skipping everything isn't settling in: the bonus is for doing all the steps
        if rec["paid"] and all(v != "skip" for v in rec["done"].values()):
            self.eco.credit(player, BONUS)
            ui.say(player, "good", f"You finished your First Steps! §e+{money.fmt(BONUS)}")
            self.plugin.cars.celebrate(player, "§bWelcome home", "§fYou're all settled in")
            for p in self.plugin.server.online_players:
                if p.unique_id != player.unique_id:
                    p.send_message(f"§d✦ §b{player.name}§f has settled in on GalaxySMP. Say hi!")
        later(self.plugin, player, lambda p: self.whats_next(p) if self.quiet(p) else None, 100)

    def whats_next(self, player):
        p = self.plugin
        form = ActionForm(title=ui.title("What's next?"), content=ui.page([
            ui.intro("You're all settled in. A few things people like to do next:", divider=False)]))
        for label, sub, icon, click in (
                ("Today's quests", "Three new ones every day", "textures/ui/gsmp_mi_target", p.progress.quests_menu),
                ("Learn to drive", "Driving School is free", "textures/ui/gsmp_mi_car", lambda q: p.school.course_page(q, "driving")),
                ("Start a business", "Your own company, shop or restaurant", "textures/ui/gsmp_mi_business", p.business.open),
                ("Join a town", "Build and live with other players", "textures/ui/gsmp_mi_castle", lambda q: p.towns.command(q, [])),
                ("Minigames", "Bedwars, races, parkour and more", "textures/ui/gsmp_mi_games", p.minigames.open)):
            form.add_button(ui.button(label, sub), icon=icon, on_click=click)
        ui.close(form)
        player.send_form(form)

    # ---------- every second ----------
    def quiet(self, player):
        """Not in a minigame or on the Main Menu: a page or the bar is welcome."""
        p = self.plugin
        return not (p.welcome.waiting(player) or p.welcome.in_minigame(player) or p.police.busy(player))

    def tick(self):
        for p in self.plugin.server.online_players:
            rec = self.record(p.xuid)
            if not rec or rec.get("finished"):
                continue
            quiet = self.quiet(p)
            if quiet:
                self.job_tools(p, rec)
                key = next((k for k in ORDER if k not in rec["done"] and self.is_done(p, k)), None)
                if key:   # one at a time, so every step gets its moment
                    self.complete(p, rec, key)
                    if rec.get("finished"):
                        continue
            self.show_bar(p, rec, quiet)
        if self.bars:
            on = online_ids(self.plugin)
            for uid in [u for u in self.bars if u not in on]:
                self.bars.pop(uid)

    def job_tools(self, player, rec):
        info = self.plugin.jobs.info(player)
        if info is None or rec.get("tools") or not rec["paid"]:
            return
        rec["tools"] = True
        self.save(player, rec)
        for item, n in TOOLS.get(info["job"], ()):
            try:
                money.give(player, money.make_stacks(item, n))
            except Exception as e:
                self.plugin.logger.warning(f"First Steps: {item} couldn't be given: {e}")
        ui.say(player, "good", f"Your first task: §f{HOW.get(info['job'], 'Get to work.')}")

    def show_bar(self, player, rec, quiet):
        key = self.next_step(rec)
        if not quiet or rec.get("nobar") or not rec.get("rules") or key is None:
            return self.drop_bar(player)
        uid, n = str(player.unique_id), len(rec["done"])
        text = f"§l{STEPS[key][1]}§r §7· step {n + 1} of {len(ORDER)} · First Steps on your phone"
        have = self.bars.get(uid)
        if have and have[1] == text:
            return
        try:
            if have:
                bar = have[0]
                bar.title = text
            else:
                from endstone.boss import BarColor, BarStyle
                bar = self.plugin.server.create_boss_bar(text, BarColor.BLUE, BarStyle.SOLID)
                bar.add_player(player)
            bar.progress = max(0.04, n / len(ORDER))
            self.bars[uid] = (bar, text)
        except Exception as e:
            self.plugin.logger.warning(f"First Steps bar: {e}")

    def drop_bar(self, player):
        have = self.bars.pop(str(player.unique_id), None)
        if have:
            try:
                have[0].remove_player(player)
            except Exception:
                pass

    def on_quit(self, player):
        self.drop_bar(player)
        self.hellos.pop(str(player.unique_id), None)
        self.cache.pop(str(player.xuid), None)


class Spot:
    """The block a player stands in, for Plots.try_claim."""

    def __init__(self, dimension, at):
        self.dimension, self.x, self.y, self.z = dimension, math.floor(at.x), math.floor(at.y), math.floor(at.z)
