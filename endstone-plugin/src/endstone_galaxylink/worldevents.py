"""World events: short surprises that pop up by themselves every few hours while people are on (2.160).

    Traveling Merchant   30 min   /merchant sells 4 hard-to-get items below Shop price, one of each per player
    Market boom          60 min   the Shop pays 50% more for one category (Ores, Farming, Mob drops...)
    Market crash         60 min   the Shop pays half for one category (sell to players instead, or wait it out)
    Fishing frenzy       30 min   Fisher pay x2 and double Fishing XP
    Gold rush            30 min   Miner and Digger pay +50%
    Double XP            30 min   double XP for one skill (skills.py)

Pay boosts stay inside the daily job limit and Shop demand (shop.py): events change *what* is worth doing for a while,
not how much anyone can earn in a day. No meteor showers (the owner said no).

One event at a time. After one ends the next comes 1.5 to 3 hours later, and only while 2 or more players are online.
Staff: /worldevent start <kind>, /worldevent stop, /worldevent list. Everyone: /worldevent shows what's on.
"""

import random
import time

from endstone.form import ActionForm

from endstone_galaxylink import money, ui

KINDS = {   # kind -> (name, minutes, weight)
    "merchant": ("Traveling Merchant", 30, 3),
    "boom": ("Market boom", 60, 3),
    "crash": ("Market crash", 60, 1),
    "frenzy": ("Fishing frenzy", 30, 2),
    "gold_rush": ("Gold rush", 30, 2),
    "double_xp": ("Double XP", 30, 2),
}
MARKET_CATEGORIES = {"ores": "Ores", "farming": "Farming", "mobdrops": "Mob drops", "blocks": "Building blocks", "food": "Food"}
# (item, how many, price in cents): about 40% below the Shop, so the merchant is money leaving the economy, not entering it
MERCHANT = [
    ("minecraft:name_tag", 1, 9_000), ("minecraft:saddle", 1, 12_000), ("minecraft:ender_chest", 1, 72_000),
    ("minecraft:totem_of_undying", 1, 150_000), ("minecraft:experience_bottle", 32, 38_000),
    ("minecraft:golden_apple", 2, 30_000), ("minecraft:heart_of_the_sea", 1, 60_000), ("minecraft:nautilus_shell", 4, 24_000),
    ("minecraft:shulker_shell", 2, 180_000), ("minecraft:blaze_rod", 8, 29_000), ("minecraft:ender_pearl", 8, 19_000),
    ("minecraft:diamond", 4, 36_000), ("minecraft:netherite_scrap", 1, 90_000), ("minecraft:music_disc_pigstep", 1, 25_000),
]
OFFERS = 4
GAP_MINUTES = (90, 180)
FIRST_MINUTES = (30, 60)
MIN_PLAYERS = 2
CONFIG = "worldevent"


class WorldEvents:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.rng = random.Random()
        self.state = self.eco.get_config(CONFIG) or {}
        if not self.state.get("next_at"):
            self.state["next_at"] = time.time() + 60 * self.rng.randint(*FIRST_MINUTES)

    def save(self):
        self.eco.set_config(CONFIG, self.state)

    # ---------- what's on ----------
    def active(self, now=None):
        ev = self.state.get("event")
        if ev and ev.get("until", 0) > (now or time.time()):
            return ev
        return None

    def name(self, ev):
        base = KINDS[ev["kind"]][0]
        if ev["kind"] in ("boom", "crash"):
            return f"{base}: {MARKET_CATEGORIES.get(ev.get('category'), 'Shop')}"
        if ev["kind"] == "double_xp":
            from endstone_galaxylink.skills import SKILLS
            return f"Double {SKILLS.get(ev.get('skill'), ('Skill',))[0]} XP"
        return base

    def describe(self, ev):
        k = ev["kind"]
        if k == "merchant":
            return "A Traveling Merchant is in town. Type /merchant to see what they sell."
        if k == "boom":
            return f"The Shop pays 50% more for {MARKET_CATEGORIES.get(ev.get('category'), 'items').lower()}."
        if k == "crash":
            return (f"The Shop pays half for {MARKET_CATEGORIES.get(ev.get('category'), 'items').lower()}. "
                    "Sell to players instead, or wait it out.")
        if k == "frenzy":
            return "Fish are biting: Fisher pay x2 and double Fishing XP."
        if k == "gold_rush":
            return "Miners and Diggers earn 50% more."
        if k == "double_xp":
            return "Double XP for this skill. See Skills in the GalaxySMP Menu > Search."
        return ""

    def line(self):
        ev = self.active()
        if not ev:
            return ""
        return f"§dWorld event: §f{self.name(ev)}§7 ({ui.countdown(int(ev['until'] - time.time()))} left). {self.describe(ev)}"

    # ---------- effects other features ask about ----------
    def job_mult(self, job):
        ev = self.active()
        if not ev:
            return 1.0
        if ev["kind"] == "frenzy" and job == "fisher":
            return 2.0
        if ev["kind"] == "gold_rush" and job in ("miner", "digger"):
            return 1.5
        return 1.0

    def skill_mult(self, skill):
        ev = self.active()
        if not ev:
            return 1
        if ev["kind"] == "frenzy" and skill == "fishing":
            return 2
        if ev["kind"] == "double_xp" and ev.get("skill") == skill:
            return 2
        return 1

    def sell_mult(self, category):
        ev = self.active()
        if not ev or ev.get("category") != category:
            return 1.0
        return {"boom": 1.5, "crash": 0.5}.get(ev["kind"], 1.0)

    # ---------- starting and ending ----------
    def start(self, kind, by=None):
        if kind not in KINDS:
            return False
        minutes = KINDS[kind][1]
        ev = {"kind": kind, "until": time.time() + minutes * 60, "started": time.time(), "by": by or "", "bought": {}}
        if kind in ("boom", "crash"):
            ev["category"] = self.rng.choice(list(MARKET_CATEGORIES))
        if kind == "double_xp":
            from endstone_galaxylink.skills import ORDER
            ev["skill"] = self.rng.choice(ORDER)
        if kind == "merchant":
            ev["offers"] = [list(o) for o in self.rng.sample(MERCHANT, OFFERS)]
        self.state["event"] = ev
        self.save()
        self.announce(f"§d§lWorld event: §r§f{self.name(ev)}§7 for {minutes} minutes. {self.describe(ev)}", self.name(ev))
        return True

    def stop(self, quiet=False):
        ev = self.state.get("event")
        self.state["event"] = None
        self.state["next_at"] = time.time() + 60 * self.rng.randint(*GAP_MINUTES)
        self.save()
        if ev and not quiet:
            self.announce(f"§7The world event §f{self.name(ev)}§7 is over.")

    def announce(self, text, title=None):
        from endstone_galaxylink.announcements import show_title
        for p in list(self.plugin.server.online_players):
            try:
                p.send_message(text)
                if title:
                    show_title(self.plugin, p, "§dWorld event", f"§f{title}", 10, 60, 10)
            except Exception:
                continue

    def tick(self):
        """Every minute: end the event when its time is up, and start the next one when it's due."""
        now = time.time()
        ev = self.state.get("event")
        if ev and ev.get("until", 0) <= now:
            self.stop()
            return
        if ev or now < self.state.get("next_at", 0):
            return
        if len(list(self.plugin.server.online_players)) < MIN_PLAYERS:
            return
        kinds = list(KINDS)
        self.start(self.rng.choices(kinds, weights=[KINDS[k][2] for k in kinds])[0])

    # ---------- the Traveling Merchant ----------
    def merchant(self, player):
        ev = self.active()
        if not ev or ev["kind"] != "merchant":
            return ui.empty_page(self.plugin, player, "phone", "Traveling Merchant", "Rare things, for a short time",
                                 ["§fThe Merchant isn't in town right now.", "§7It comes with world events: you'll", "§7see a message when it's here."])
        mine = set(ev.get("bought", {}).get(str(player.xuid), []))
        lines = [ui.intro(f"Rare goods below Shop prices, one of each per visitor. Leaves in {ui.countdown(int(ev['until'] - time.time()))}.")]
        form = ActionForm(title=ui.title("Traveling Merchant", "shop"), content=ui.page(lines))
        for i, (item, n, cents) in enumerate(ev.get("offers", [])):
            label = f"{n}x {money.pretty_id(item)}" if n > 1 else money.pretty_id(item)
            sub = "Bought" if i in mine else money.fmt(cents)
            form.add_button(ui.button(label, sub), icon="textures/ui/gsmp_mi_store",
                            on_click=lambda p, i=i: self.buy(p, i))
        ui.close(form)
        player.send_form(form)

    def buy(self, player, i):
        ev = self.active()
        if not ev or ev["kind"] != "merchant":
            return ui.say(player, "info", "The Traveling Merchant has left town.")
        offers = ev.get("offers", [])
        if not 0 <= i < len(offers):
            return
        x = str(player.xuid)
        mine = ev.setdefault("bought", {}).setdefault(x, [])
        if i in mine:
            return ui.say(player, "info", "You already bought that one. One of each per visitor.")
        item, n, cents = offers[i]
        if not self.eco.charge(player, cents, "Traveling Merchant"):
            return ui.say(player, "bad", f"That costs {money.fmt(cents)}.")
        try:
            stacks = money.make_stacks(item, n)
        except Exception:
            if not player.is_op:
                self.eco.credit(player, cents)
            return ui.say(player, "bad", "The merchant couldn't find that item. Your money is back.")
        mine.append(i)
        self.save()
        dropped = money.give(player, stacks)
        ui.say(player, "good", f"Bought {n}x {money.pretty_id(item)} for {money.fmt(cents)}." + (" Some dropped at your feet." if dropped else ""))
        self.merchant(player)

    # ---------- /worldevent ----------
    def command(self, sender, args):
        args = [a for a in " ".join(args or []).split() if a]
        sub = args[0].lower() if args else ""
        if sub in ("start", "stop", "list") and not getattr(sender, "is_op", False):
            return sender.send_message("§cOnly staff can start or stop world events.")
        if sub == "list":
            return sender.send_message("§7World events: §f" + ", ".join(KINDS))
        if sub == "stop":
            if not self.active():
                return sender.send_message("§7No world event is on.")
            self.stop()
            return sender.send_message("§aStopped.")
        if sub == "start":
            kind = args[1].lower() if len(args) > 1 else ""
            if kind not in KINDS:
                return sender.send_message("§cUse /worldevent start <" + "|".join(KINDS) + ">")
            if self.active():
                self.stop(quiet=True)
            self.start(kind, getattr(sender, "name", "staff"))
            return sender.send_message(f"§aStarted {KINDS[kind][0]}.")
        ev = self.active()
        if not ev:
            left = max(0, int(self.state.get("next_at", 0) - time.time()))
            return sender.send_message("§7No world event right now. " + (f"The next one could start in about {ui.countdown(left)}." if left else
                                                                          "The next one starts when 2 or more players are on."))
        if ev["kind"] == "merchant" and hasattr(sender, "send_form"):
            return self.merchant(sender)
        sender.send_message(self.line())
