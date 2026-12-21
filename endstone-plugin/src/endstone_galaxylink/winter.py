"""The winter event (December, until 6 January).

    Winter gifts    one gift a day, given by itself the first time you join that day (1 to 31 December). Most days
                    are money, crate keys, item packs or snowballs; some days are limited Winter Furniture; Christmas
                    (the 25th) and New Year's Eve (the 31st) are the big ones. A missed day stays missed, like a calendar.
    Snowball Fight  a free-for-all in PvP's Frost Fort (pvp.py kit "snowball", pvp_arenas.py "frost_fort"): snowballs
                    only, knock everyone into the void. Kills and streaks count like any PvP free-for-all.
    Winter Shop     the limited Winter Furniture (Fireplace, Decorated Tree, Gift Box, Snow Globe) for money. These
                    blocks have no crafting recipe: the gifts and this shop are the only way to get them, and only
                    while the event runs. Blocks already placed stay for good.
    /winter         the calendar, the Snowball Fight and the Winter Shop. Staff: /winter on | off | auto.
"""
import datetime

from endstone.form import ActionForm

from endstone_galaxylink import money, ui

CONFIG = "winter_event"      # "auto" (by the date), "on" or "off"
START = (12, 1)              # month, day (inclusive)
END = (1, 6)                 # the event runs over New Year and ends after 6 January
GIFT_DAYS = 31               # gifts on 1..31 December
ICON = "textures/ui/gsmp_mi_snowflake"

# the limited Winter Furniture: block id -> (name, price in cents, one line)
FURNITURE = {
    "galaxysmp:fireplace": ("Fireplace", 100000, "Brick fireplace with a crackling fire. Gives light."),
    "galaxysmp:decorated_tree": ("Decorated Tree", 75000, "A pine with baubles, lights and a gold star."),
    "galaxysmp:snow_globe": ("Snow Globe", 30000, "A glass globe with a snowy little tree inside."),
    "galaxysmp:gift_box": ("Gift Box", 15000, "A wrapped present with a gold ribbon."),
}

# day of December -> gift: cents, keys {kind: n}, packs {id: n}, items [(id, n)]
GIFTS = {
    1: dict(cents=5000, items=[("minecraft:snowball", 16)]),
    2: dict(packs={"food": 1}),
    3: dict(keys={"common": 1}),
    4: dict(cents=7500),
    5: dict(items=[("minecraft:cookie", 16), ("minecraft:milk_bucket", 1)]),
    6: dict(items=[("galaxysmp:gift_box", 2)]),
    7: dict(keys={"rare": 1}),
    8: dict(cents=5000, items=[("minecraft:snowball", 16)]),
    9: dict(packs={"tools": 1}),
    10: dict(keys={"common": 1}),
    11: dict(cents=10000),
    12: dict(items=[("minecraft:pumpkin_pie", 8), ("minecraft:cookie", 16)]),
    13: dict(items=[("galaxysmp:snow_globe", 1)]),
    14: dict(keys={"rare": 1}),
    15: dict(cents=7500, items=[("minecraft:snowball", 16)]),
    16: dict(packs={"builder": 1}),
    17: dict(keys={"common": 2}),
    18: dict(cents=10000),
    19: dict(packs={"miner": 1}),
    20: dict(items=[("galaxysmp:gift_box", 3)]),
    21: dict(keys={"rare": 1}, items=[("minecraft:snowball", 16)]),
    22: dict(cents=15000),
    23: dict(packs={"rare": 1}),
    24: dict(items=[("galaxysmp:decorated_tree", 1)], cents=10000),
    25: dict(items=[("galaxysmp:fireplace", 1), ("galaxysmp:snow_globe", 1)], keys={"galaxy": 1}, cents=25000),
    26: dict(packs={"food": 1}, keys={"common": 1}),
    27: dict(cents=10000),
    28: dict(keys={"rare": 1}),
    29: dict(items=[("galaxysmp:gift_box", 2)], cents=5000),
    30: dict(packs={"rare": 1}),
    31: dict(items=[("minecraft:firework_rocket", 32)], keys={"galaxy": 1}, cents=25000),
}
KEY_NAMES = {"common": "Common", "rare": "Rare", "galaxy": "Galaxy"}


def in_season(day):
    """Is this date inside the event (1 December to 6 January)?"""
    md = (day.month, day.day)
    return md >= START or md <= END


def gift_day(day):
    """The December day whose gift is given on this date (None after the 31st)."""
    return day.day if day.month == 12 and 1 <= day.day <= GIFT_DAYS else None


def item_name(item_id):
    if item_id in FURNITURE:
        return FURNITURE[item_id][0]
    return money.pretty_id(item_id)


def describe(gift):
    """One line for a gift, like: $50 + 16 Snowball + 1 Rare key."""
    from endstone_galaxylink.packs import name as pack_name
    parts = []
    if gift.get("cents"):
        parts.append(money.fmt(gift["cents"]))
    parts += [f"{n} {item_name(i)}" for i, n in gift.get("items", [])]
    parts += [pack_name(k, n) for k, n in gift.get("packs", {}).items()]
    parts += [f"{n} {KEY_NAMES.get(k, k.capitalize())} key{'s' if n != 1 else ''}" for k, n in gift.get("keys", {}).items()]
    return " + ".join(parts)


class Winter:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy

    # ---------- the season ----------
    def today(self):
        return self.plugin.progress.today()

    def mode(self):
        m = self.eco.get_config(CONFIG)
        return m if m in ("on", "off") else "auto"

    def active(self, day=None):
        m = self.mode()
        if m != "auto":
            return m == "on"
        return in_season(day or self.today())

    # ---------- gifts ----------
    def opened(self, player):
        """The December days this player has opened, this year."""
        s = self.plugin.progress.stats(player)
        w = s.get("winter") or {}
        return set(w.get("days", [])) if w.get("year") == self.today().year else set()

    def on_join(self, player):
        """The first time a player joins on a gift day, today's gift is opened for them."""
        if not self.active():
            return
        day = gift_day(self.today())
        if day is None or day in self.opened(player):
            if day is None:
                player.send_message("§b❄ Winter event: §7the Snowball Fight and the Winter Shop are open. §f/winter")
            return
        self.give(player, day)

    def give(self, player, day):
        gift = GIFTS[day]
        prog = self.plugin.progress
        s = prog.stats(player)
        year = self.today().year
        w = s.get("winter") or {}
        if w.get("year") != year:
            w = {"year": year, "days": []}
        if day in w["days"]:
            return False
        w["days"] = sorted(set(w["days"]) | {day})
        s["winter"] = w
        prog.touch(player)
        prog.save()   # saved before anything is handed over, so a crash can't give it twice
        if gift.get("cents"):
            self.eco.credit(player, gift["cents"])
        for kind, n in gift.get("keys", {}).items():
            prog.add_keys(player.xuid, player.name, kind, n)
        if gift.get("packs"):
            self.plugin.packs.give(player.xuid, gift["packs"])
        stacks = []
        for item, n in gift.get("items", []):
            try:
                stacks += money.make_stacks(item, n)
            except Exception as e:
                self.plugin.logger.warning(f"Winter gift: couldn't make {item}: {e}")
        if stacks:
            money.give(player, stacks)
        big = {25: "Merry Christmas!", 31: "Happy New Year's Eve!"}.get(day)
        player.send_message(f"§b§l❄ Winter gift, day {day}:§r §f{describe(gift)}" + (f" §6{big}" if big else "")
                            + "§7  (§f/winter§7 for the calendar, Snowball Fight and Winter Shop)")
        try:
            from endstone_galaxylink.announcements import show_title
            show_title(self.plugin, player, "§b❄ Winter gift", f"§fDay {day}: {describe(gift)}", 5, 60, 15)
        except Exception:
            pass
        try:
            from endstone_galaxylink import fx
            fx.reward(self.plugin, player)
        except Exception:
            pass
        return True

    # ---------- menus ----------
    def calendar(self, player):
        """The calendar as text: 31 little boxes, 7 to a row."""
        opened, today = self.opened(player), gift_day(self.today())
        rows, row = [], []
        for d in range(1, GIFT_DAYS + 1):
            if d in opened:
                cell = f"§a{d:>2}✓"
            elif today == d:
                cell = f"§e§l{d:>2}★§r"
            elif today is not None and d > today or (today is None and self.today().month == 11):
                cell = f"§8{d:>2} "
            else:
                cell = f"§7{d:>2}·"
            row.append(cell)
            if len(row) == 7:
                rows.append("  ".join(row))
                row = []
        if row:
            rows.append("  ".join(row))
        return "\n".join(rows)

    def menu(self, player):
        if not self.active():
            return player.send_message("§7The winter event isn't on right now. §fIt opens on 1 December.")
        opened = self.opened(player)
        today = gift_day(self.today())
        nxt = GIFTS.get(today + 1) if today else None
        lines = [ui.intro("A gift every day in December, a Snowball Fight and limited winter furniture."),
                 f"§fYour calendar §7({len(opened)}/{GIFT_DAYS} opened)§r\n{self.calendar(player)}"]
        if today:
            lines.append(f"§7Today: §f{describe(GIFTS[today])}" + (f"\n§7Tomorrow: §8a surprise" if nxt else ""))
        lines.append("§8Winter Furniture is only given and sold during the event. Placed blocks stay for good.")
        form = ActionForm(title=ui.title("Winter Event", "play"), content=ui.page(lines))
        if today and today not in opened:
            form.add_button(ui.button("Open today's gift", describe(GIFTS[today])), icon="textures/ui/gsmp_mi_gift",
                            on_click=lambda p: (self.give(p, today), self.menu(p)))
        form.add_button(ui.button("Snowball Fight", "Frost Fort free-for-all in PvP"), icon=ICON, on_click=self.snowball)
        form.add_button(ui.button("Winter Shop", "Fireplace, Decorated Tree and more"), icon="textures/ui/gsmp_mi_store", on_click=self.shop)
        ui.close(form)
        player.send_form(form)

    def snowball(self, player):
        pvp = getattr(self.plugin, "pvp", None)
        if pvp is None or not self.active():
            return
        a = pvp.ffa_arena("snowball")
        if not pvp.ready() or a is None or not pvp.builder.built(a["id"]):
            return player.send_message("§bThe Frost Fort is still being built. §7Try again in a few minutes.")
        if not pvp.playing(player):
            pvp.join(player)
            if not pvp.playing(player):
                return   # couldn't join (in another minigame): pvp already said why
            from endstone_galaxylink.safety import later
            return later(self.plugin, player, lambda p: pvp.playing(p) and pvp.join_ffa(p, "snowball"), 20)
        pvp.join_ffa(player, "snowball")

    def shop(self, player):
        bal = self.eco.get(player.xuid)
        form = ActionForm(title=ui.title("Winter Shop", "money"),
                          content=ui.intro(f"Limited winter furniture, only while the event runs. You have {money.fmt(bal)}."))
        for item, (name, price, about) in FURNITURE.items():
            form.add_button(ui.button(f"{name} · {money.fmt(price)}", about), icon=ICON,
                            on_click=lambda p, i=item: self.buy(p, i))
        ui.back(form, self.menu)
        player.send_form(form)

    def buy(self, player, item):
        if not self.active():
            return player.send_message("§7The Winter Shop is closed until next December.")
        name, price, _ = FURNITURE[item]
        if not self.eco.charge(player, price):
            player.send_message(f"§cYou need {money.fmt(price)} for a {name}.")
            return self.shop(player)
        try:
            money.give(player, money.make_stacks(item, 1))
        except Exception as e:
            self.eco.credit(player, price)   # couldn't make the item: money back
            self.plugin.logger.warning(f"Winter Shop: {item}: {e}")
            return player.send_message("§cSorry, that didn't work. §7Your money is back.")
        player.send_message(f"§aBought a {name} for {money.fmt(price)}. §7Happy holidays!")
        self.shop(player)

    # ---------- /winter ----------
    def command(self, sender, args):
        sub = (args[0].lower() if args else "")
        if sub in ("on", "off", "auto"):
            if not getattr(sender, "is_op", False):
                return sender.send_message("§cOnly staff can turn the winter event on or off.")
            self.eco.set_config(CONFIG, None if sub == "auto" else sub)
            return sender.send_message(f"§bWinter event: §f{sub}§7 (now {'on' if self.active() else 'off'}).")
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"§bWinter event: §f{self.mode()}§7 (now {'on' if self.active() else 'off'}). /winter on|off|auto")
        self.menu(sender)
