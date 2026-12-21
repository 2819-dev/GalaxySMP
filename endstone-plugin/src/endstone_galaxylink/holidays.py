"""Holiday events all year, built like the winter event (winter.py): New Year's, Valentine's Day, Easter and the
Jewish holidays (Rosh Hashanah, Sukkot, Chanukah, Tu BiShvat, Purim, Pesach, Lag BaOmer, Shavuot).

    Dates           worked out every year by themselves: Easter from the Easter date rule, the Jewish holidays from the
                    Hebrew calendar (hebcal.py). Days are the server's dates (progress.today, New York time).
    Holiday gifts   one gift on each day of the holiday, given by itself the first time you join that day (or at
                    midnight if you're online). A missed day stays missed. The last day or the main day is the big one.
    Holiday game    one small thing to do once a day while the holiday runs: a spin with prizes (Spin the Dreidel,
                    Crack an Egg, Find the Afikoman...) or a gift you send to another player online (a Valentine,
                    Mishloach Manot, a Shana Tova card). Sending pays both of you.
    Holiday Shop    that holiday's limited furniture (Menorah, Seder Plate, Easter Basket...). No crafting recipe:
                    only from the gifts and this shop, only while that holiday runs. Placed blocks stay for good.
    New Year        a countdown on screen for the last 10 seconds of the year, then fireworks over every player.
    /holiday        the holiday that's on now (or what's coming up). Staff: /holiday auto | off | <holiday> to start one
                    by hand for testing (it runs from today, for its usual number of days).

The winter event (/winter, December to 6 January) is separate and keeps running alongside.
"""
import datetime
import random

from endstone.form import ActionForm

from endstone_galaxylink import hebcal, money, ui

CONFIG = "holiday_event"      # "auto" (by the date), "off", or "<id>:<YYYY-MM-DD>" (started by hand on that date)
KEY_NAMES = {"common": "Common", "rare": "Rare", "galaxy": "Galaxy"}


def G(**kw):
    """A gift: cents, keys {kind: n}, packs {id: n}, items [(id, n)]."""
    return kw


HOLIDAYS = {
    "newyear": dict(
        name="New Year's", colour="§e", icon="textures/ui/gsmp_mi_fireworks", greeting="Happy New Year!",
        about="Three days of New Year's gifts, the Party Popper and a countdown with fireworks at midnight.",
        gifts=[G(items=[("minecraft:firework_rocket", 32)], cents=10000),
               G(keys={"rare": 1}, items=[("galaxysmp:firework_crate", 1)], cents=15000),
               G(packs={"food": 1}, keys={"common": 1})],
        game=dict(kind="spin", name="Party Popper", sub="Pop it for a surprise", icon="textures/ui/gsmp_mi_party", prizes=[
            (40, "Confetti!", G(cents=2500, items=[("minecraft:firework_rocket", 8)])),
            (30, "Streamers!", G(cents=5000)),
            (20, "A crate key!", G(keys={"common": 1})),
            (9, "Golden confetti!", G(cents=15000, keys={"rare": 1})),
            (1, "The grand finale!", G(cents=50000, keys={"galaxy": 1}))]),
        furniture={"galaxysmp:firework_crate": ("Firework Crate", 50000, "A wooden crate of rockets, ready to launch.")}),
    "valentines": dict(
        name="Valentine's Day", colour="§d", icon="textures/ui/gsmp_mi_heart", greeting="Happy Valentine's Day!",
        about="Gifts on the 12th to the 14th, Valentines to send and the Rose Vase.",
        gifts=[G(items=[("minecraft:poppy", 12), ("minecraft:cookie", 12)], cents=5000),
               G(keys={"common": 1}, items=[("minecraft:cake", 1)]),
               G(items=[("galaxysmp:rose_vase", 1)], keys={"rare": 1}, cents=15000)],
        game=dict(kind="send", name="Send a Valentine", sub="Roses and cookies for a friend", icon="textures/ui/gsmp_mi_mail",
                  gift=G(items=[("minecraft:poppy", 6), ("minecraft:cookie", 8)], cents=5000), sender_cents=2500,
                  line="sent you a Valentine"),
        furniture={"galaxysmp:rose_vase": ("Rose Vase", 30000, "A glass vase with a bunch of red roses.")}),
    "easter": dict(
        name="Easter", colour="§a", icon="textures/ui/gsmp_mi_rabbit", greeting="Happy Easter!",
        about="Gifts from Good Friday to Easter Monday, an egg to crack every day and Easter furniture.",
        gifts=[G(items=[("minecraft:egg", 16), ("minecraft:cookie", 12)], cents=5000),
               G(packs={"food": 1}, keys={"common": 1}),
               G(items=[("galaxysmp:easter_basket", 1), ("galaxysmp:painted_egg", 2)], keys={"rare": 1}, cents=20000),
               G(cents=10000, items=[("minecraft:carrot", 16)])],
        game=dict(kind="spin", name="Crack an Egg", sub="What's inside today's egg?", icon="textures/ui/gsmp_mi_gift", prizes=[
            (40, "Chocolate!", G(cents=2500, items=[("minecraft:cookie", 8)])),
            (30, "Jelly beans!", G(cents=5000)),
            (18, "A crate key!", G(keys={"common": 1})),
            (10, "A golden egg!", G(cents=15000, items=[("galaxysmp:painted_egg", 1)])),
            (2, "The Easter bunny's own egg!", G(cents=40000, keys={"rare": 1}))]),
        furniture={"galaxysmp:easter_basket": ("Easter Basket", 40000, "A woven basket full of painted eggs."),
                   "galaxysmp:painted_egg": ("Painted Egg", 15000, "A big egg painted with stripes and dots.")}),
    "rosh": dict(
        name="Rosh Hashanah", colour="§6", icon="textures/ui/gsmp_mi_apple", greeting="Shana Tova!",
        about="Two days of gifts for a sweet new year, Shana Tova cards to send and Apples & Honey.",
        gifts=[G(items=[("minecraft:apple", 12), ("minecraft:honey_bottle", 4)], cents=10000),
               G(items=[("galaxysmp:apples_honey", 1)], keys={"rare": 1}, cents=15000)],
        game=dict(kind="send", name="Send a Shana Tova card", sub="Wish a friend a sweet new year", icon="textures/ui/gsmp_mi_mail",
                  gift=G(items=[("minecraft:apple", 4), ("minecraft:honey_bottle", 2)], cents=5000), sender_cents=2500,
                  line="sent you a Shana Tova card: have a sweet new year"),
        furniture={"galaxysmp:apples_honey": ("Apples & Honey", 30000, "A plate of red apples and a jar of honey.")}),
    "sukkot": dict(
        name="Sukkot", colour="§a", icon="textures/ui/gsmp_mi_leaf", greeting="Chag Sameach!",
        about="A gift every day of Sukkot and Simchat Torah, a Lulav to shake and the Sukkah Lantern.",
        gifts=[G(items=[("minecraft:bamboo", 32), ("minecraft:oak_leaves", 16)], cents=5000),
               G(packs={"builder": 1}),
               G(keys={"common": 1}),
               G(cents=7500, items=[("minecraft:sweet_berries", 16)]),
               G(items=[("galaxysmp:sukkah_lantern", 1)]),
               G(packs={"food": 1}),
               G(keys={"common": 1}, cents=5000),
               G(cents=10000),
               G(items=[("galaxysmp:sukkah_lantern", 1)], keys={"rare": 1}, cents=15000)],
        game=dict(kind="spin", name="Shake the Lulav", sub="Shake it for a blessing (and a prize)", icon="textures/ui/gsmp_mi_leaf", prizes=[
            (45, "A good shake!", G(cents=2500)),
            (30, "Fruit falls out!", G(cents=4000, items=[("minecraft:apple", 4)])),
            (18, "A crate key!", G(keys={"common": 1})),
            (7, "A perfect shake!", G(cents=15000, keys={"rare": 1}))]),
        furniture={"galaxysmp:sukkah_lantern": ("Sukkah Lantern", 25000, "A warm hanging lantern for your sukkah. Gives light.")}),
    "chanukah": dict(
        name="Chanukah", colour="§b", icon="textures/ui/gsmp_mi_flame", greeting="Happy Chanukah!",
        about="Eight days of gifts, the Dreidel to spin every day and a Menorah that really glows.",
        gifts=[G(cents=5000, items=[("minecraft:candle", 9)]),
               G(keys={"common": 1}, items=[("minecraft:cookie", 12)]),
               G(items=[("galaxysmp:dreidel", 1)], cents=5000),
               G(packs={"food": 1}),
               G(keys={"rare": 1}),
               G(cents=10000, items=[("galaxysmp:dreidel", 1)]),
               G(packs={"rare": 1}),
               G(items=[("galaxysmp:menorah", 1)], keys={"galaxy": 1}, cents=25000)],
        game=dict(kind="spin", name="Spin the Dreidel", sub="Nun, Gimel, Hei or Shin?", icon="textures/ui/gsmp_mi_dot", prizes=[
            (30, "Nun: nothing... but here's a gelt coin.", G(cents=1000)),
            (30, "Shin: a little gelt.", G(cents=2500)),
            (28, "Hei: half the pot!", G(cents=7500)),
            (12, "Gimel: the whole pot!", G(cents=20000, keys={"common": 1}))]),
        furniture={"galaxysmp:menorah": ("Menorah", 75000, "A gold menorah with all nine candles lit. Gives light."),
                   "galaxysmp:dreidel": ("Dreidel", 15000, "A wooden dreidel with Nun, Gimel, Hei and Shin.")}),
    "tubishvat": dict(
        name="Tu BiShvat", colour="§a", icon="textures/ui/gsmp_mi_trees", greeting="Happy New Year of the Trees!",
        about="A gift of trees and fruit, a tree to plant and the Fruit Bowl.",
        gifts=[G(items=[("minecraft:oak_sapling", 4), ("minecraft:cherry_sapling", 4), ("galaxysmp:fruit_bowl", 1)], cents=10000)],
        game=dict(kind="spin", name="Plant a Tree", sub="Plant one and see what grows", icon="textures/ui/gsmp_mi_sprout", prizes=[
            (40, "A sapling!", G(items=[("minecraft:oak_sapling", 2)], cents=2500)),
            (30, "A cherry tree!", G(items=[("minecraft:cherry_sapling", 2)], cents=4000)),
            (22, "Fruit!", G(items=[("minecraft:apple", 6), ("minecraft:sweet_berries", 8)], cents=5000)),
            (8, "A mighty oak!", G(cents=15000, keys={"rare": 1}))]),
        furniture={"galaxysmp:fruit_bowl": ("Fruit Bowl", 25000, "A bowl of pomegranates, figs, dates and grapes.")}),
    "purim": dict(
        name="Purim", colour="§d", icon="textures/ui/gsmp_mi_party", greeting="Happy Purim!",
        about="Gifts on Purim and Shushan Purim, Mishloach Manot to send and the Purim Basket.",
        gifts=[G(items=[("minecraft:cookie", 16), ("minecraft:cake", 1)], keys={"common": 1}, cents=10000),
               G(items=[("galaxysmp:purim_basket", 1)], keys={"rare": 1}, cents=10000)],
        game=dict(kind="send", name="Send Mishloach Manot", sub="A basket of treats for a friend", icon="textures/ui/gsmp_mi_gift",
                  gift=G(items=[("minecraft:cookie", 8), ("minecraft:apple", 4), ("minecraft:bread", 4)], cents=5000), sender_cents=2500,
                  line="sent you Mishloach Manot"),
        furniture={"galaxysmp:purim_basket": ("Purim Basket", 25000, "Mishloach Manot: a basket of hamantaschen and treats.")}),
    "pesach": dict(
        name="Pesach", colour="§6", icon="textures/ui/gsmp_mi_library", greeting="Chag Pesach Sameach!",
        about="Eight days of Pesach gifts, the Afikoman to find every day and the Seder Plate.",
        gifts=[G(items=[("galaxysmp:seder_plate", 1)], cents=15000),
               G(keys={"common": 1}),
               G(packs={"food": 1}),
               G(cents=7500),
               G(keys={"common": 1}, cents=5000),
               G(packs={"tools": 1}),
               G(cents=10000),
               G(keys={"rare": 1}, cents=15000)],
        game=dict(kind="spin", name="Find the Afikoman", sub="Where is it hidden today?", icon="textures/ui/gsmp_mi_search", prizes=[
            (35, "Under a cushion!", G(cents=2500)),
            (30, "Behind the bookshelf!", G(cents=5000)),
            (25, "In the cupboard!", G(keys={"common": 1})),
            (10, "You found it first!", G(cents=20000, keys={"rare": 1}))]),
        furniture={"galaxysmp:seder_plate": ("Seder Plate", 40000, "A silver Seder plate with the six symbolic foods.")}),
    "lagbaomer": dict(
        name="Lag BaOmer", colour="§6", icon="textures/ui/gsmp_mi_flame", greeting="Happy Lag BaOmer!",
        about="A bonfire gift, a bonfire to light and a bow for the day out.",
        gifts=[G(items=[("minecraft:campfire", 2), ("minecraft:bow", 1), ("minecraft:arrow", 32), ("minecraft:potato", 8)], cents=10000)],
        game=dict(kind="spin", name="Light the Bonfire", sub="How big does it get?", icon="textures/ui/gsmp_mi_flame", prizes=[
            (40, "A cosy fire!", G(cents=2500)),
            (30, "A big fire!", G(cents=5000)),
            (22, "Roasted potatoes!", G(items=[("minecraft:baked_potato", 8)], cents=4000)),
            (8, "The biggest bonfire!", G(cents=15000, keys={"rare": 1}))]),
        furniture={}),
    "shavuot": dict(
        name="Shavuot", colour="§f", icon="textures/ui/gsmp_mi_cookie", greeting="Chag Shavuot Sameach!",
        about="Two days of gifts, cheesecake to bake and the Cheesecake to keep.",
        gifts=[G(items=[("minecraft:milk_bucket", 1), ("minecraft:wheat", 16), ("galaxysmp:cheesecake", 1)], cents=10000),
               G(keys={"rare": 1}, packs={"food": 1})],
        game=dict(kind="spin", name="Bake a Cheesecake", sub="How does it come out?", icon="textures/ui/gsmp_mi_cookie", prizes=[
            (40, "A bit cracked, still tasty!", G(cents=2500)),
            (35, "Golden brown!", G(cents=5000, items=[("minecraft:cake", 1)])),
            (18, "A crate key on top!", G(keys={"common": 1})),
            (7, "The perfect cheesecake!", G(cents=15000, keys={"rare": 1}))]),
        furniture={"galaxysmp:cheesecake": ("Cheesecake", 20000, "A tall cheesecake with berries on top.")}),
}
ORDER = list(HOLIDAYS)


# ---------------------------------------------------------------- dates
def easter(year):
    """Easter Sunday (the Western date), by the Anonymous Gregorian rule."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = (h + l - 7 * m + 114) % 31 + 1
    return datetime.date(year, month, day)


def occurrences(year):
    """Every holiday that starts in this Gregorian year: [(id, first day, number of days)]."""
    D = datetime.date
    hy = year + 3760          # the Hebrew year for January to September; Tishri on starts year + 3761
    heb = hebcal.to_date
    out = [("newyear", D(year, 12, 31), 3),
           ("valentines", D(year, 2, 12), 3),
           ("easter", easter(year) - datetime.timedelta(days=2), 4),
           ("tubishvat", heb(hy, "Shevat", 15), 1),
           ("purim", heb(hy, "Adar", 14), 2),          # Adar II in a leap year
           ("pesach", heb(hy, "Nisan", 15), 8),
           ("lagbaomer", heb(hy, "Iyar", 18), 1),
           ("shavuot", heb(hy, "Sivan", 6), 2),
           ("rosh", heb(hy + 1, "Tishri", 1), 2),
           ("sukkot", heb(hy + 1, "Tishri", 15), 9),     # Sukkot, Shemini Atzeret and Simchat Torah
           ("chanukah", heb(hy + 1, "Kislev", 25), 8)]
    return sorted(out, key=lambda o: o[1])


def current(day):
    """The holidays on this date (two can overlap, like Pesach and Easter): [(id, first day, number of days,
    which day it is (1..))], earliest first."""
    out = []
    for year in (day.year - 1, day.year):
        for hid, start, n in occurrences(year):
            k = (day - start).days
            if 0 <= k < n:
                out.append((hid, start, n, k + 1))
    return out


def upcoming(day, count=4):
    """The next holidays after this date: [(id, first day, number of days)]."""
    nxt = [o for y in (day.year, day.year + 1) for o in occurrences(y) if o[1] > day]
    return nxt[:count]


def item_name(item_id):
    for h in HOLIDAYS.values():
        if item_id in h["furniture"]:
            return h["furniture"][item_id][0]
    return money.pretty_id(item_id)


def describe(gift):
    """One line for a gift, like: $50 + 12 Apple + 1 Rare key."""
    from endstone_galaxylink.packs import name as pack_name
    parts = []
    if gift.get("cents"):
        parts.append(money.fmt(gift["cents"]))
    parts += [f"{n} {item_name(i)}" for i, n in gift.get("items", [])]
    parts += [pack_name(k, n) for k, n in gift.get("packs", {}).items()]
    parts += [f"{n} {KEY_NAMES.get(k, k.capitalize())} key{'s' if n != 1 else ''}" for k, n in gift.get("keys", {}).items()]
    return " + ".join(parts)


def gift_for(hid, k):
    gifts = HOLIDAYS[hid]["gifts"]
    return gifts[min(k, len(gifts)) - 1]


def when(start, n):
    end = start + datetime.timedelta(days=n - 1)
    a = f"{start:%a} {start.day} {start:%b}"
    return a if n == 1 else f"{a} to {end:%a} {end.day} {end:%b}"


class Holidays:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.last_day = None
        self.countdown_year = None    # the year whose New Year countdown has been shown

    # ---------- which holidays ----------
    def today(self):
        return self.plugin.progress.today()

    def mode(self):
        m = self.eco.get_config(CONFIG)
        return m if isinstance(m, str) and m else "auto"

    def running(self, day=None):
        """The holidays running today: [(id, first day, number of days, which day)]."""
        day = day or self.today()
        m = self.mode()
        if m == "off":
            return []
        out = current(day)
        if ":" in m:     # started by hand: runs from that day for its usual number of days, then the dates take over
            hid, _, iso = m.partition(":")
            try:
                start = datetime.date.fromisoformat(iso)
            except ValueError:
                start, hid = day, ""
            if hid in HOLIDAYS:
                n, k = len(HOLIDAYS[hid]["gifts"]), (day - start).days
                if 0 <= k < n:
                    out = [(hid, start, n, k + 1)] + [c for c in out if c[0] != hid]
        return out

    def find(self, hid):
        return next((c for c in self.running() if c[0] == hid), None)

    def active(self):
        return bool(self.running())

    # ---------- what a player has done this holiday ----------
    @staticmethod
    def key(cur):
        return f"{cur[0]}:{cur[1].isoformat()}"

    def record(self, player, cur):
        """This player's record for one running holiday: {"days": [...], "game": [...]}."""
        s = self.plugin.progress.stats(player)
        h = (s.get("holidays") or {}).get(self.key(cur)) or {}
        return {"days": list(h.get("days", [])), "game": list(h.get("game", []))}

    def keep(self, player, cur, h):
        prog = self.plugin.progress
        s = prog.stats(player)
        live = {self.key(c) for c in self.running()} | {self.key(cur)}
        s["holidays"] = {k: v for k, v in (s.get("holidays") or {}).items() if k in live}   # older holidays are dropped
        s["holidays"][self.key(cur)] = h
        prog.touch(player)
        prog.save()   # saved before anything is handed over, so a crash can't give it twice

    def hand_over(self, player, gift):
        prog = self.plugin.progress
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
                self.plugin.logger.warning(f"Holiday gift: couldn't make {item}: {e}")
        if stacks:
            money.give(player, stacks)

    def celebrate(self, player, title, subtitle):
        try:
            from endstone_galaxylink.announcements import show_title
            show_title(self.plugin, player, title, subtitle, 5, 60, 15)
        except Exception:
            pass
        try:
            from endstone_galaxylink import fx
            fx.reward(self.plugin, player)
        except Exception:
            pass

    # ---------- gifts ----------
    def on_join(self, player):
        """The first time a player joins on a holiday day, that day's gift is opened for them (each holiday's)."""
        for cur in self.running():
            if cur[3] not in self.record(player, cur)["days"]:
                self.give(player, cur)

    def give(self, player, cur):
        hid, start, n, k = cur
        h = self.record(player, cur)
        if k in h["days"]:
            return False
        h["days"] = sorted(set(h["days"]) | {k})
        self.keep(player, cur, h)
        hol, gift = HOLIDAYS[hid], gift_for(hid, k)
        self.hand_over(player, gift)
        c = hol["colour"]
        player.send_message(f"{c}§l{hol['name']} gift, day {k} of {n}:§r §f{describe(gift)} {c}{hol['greeting']}"
                            + "§7  (§f/holiday§7 for today's game and the Holiday Shop)")
        self.celebrate(player, f"{c}{hol['name']}", f"§fDay {k}: {describe(gift)}")
        return True

    def open_today(self, player, hid):
        cur = self.find(hid)
        if cur is not None:
            self.give(player, cur)
        self.menu(player, hid)

    # ---------- the holiday game ----------
    def play(self, player, hid):
        cur = self.find(hid)
        if cur is None:
            return self.menu(player)
        k = cur[3]
        game = HOLIDAYS[hid]["game"]
        h = self.record(player, cur)
        if k in h["game"]:
            player.send_message(f"§7You've already done {game['name']} today. §fCome back tomorrow!")
            return self.menu(player, hid)
        if game["kind"] == "send":
            return self.pick_friend(player, hid)
        h["game"] = sorted(set(h["game"]) | {k})
        self.keep(player, cur, h)
        prizes = game["prizes"]
        label, prize = random.choices([(p[1], p[2]) for p in prizes], weights=[p[0] for p in prizes])[0]
        self.hand_over(player, prize)
        c = HOLIDAYS[hid]["colour"]
        player.send_message(f"{c}§l{game['name']}:§r §f{label} §7You got §f{describe(prize)}§7.")
        self.celebrate(player, f"{c}{label}", f"§f{describe(prize)}")
        self.menu(player, hid)

    def pick_friend(self, player, hid):
        if self.find(hid) is None:
            return self.menu(player)
        game = HOLIDAYS[hid]["game"]
        others = [p for p in self.plugin.server.online_players if str(p.xuid) != str(player.xuid)][:40]
        text = (f"Pick who gets it: {describe(game['gift'])}. You get {money.fmt(game['sender_cents'])} too. Once a day."
                if others else "Nobody else is online right now. Try again when a friend joins!")
        form = ActionForm(title=ui.title(game["name"], "play"), content=ui.intro(text))
        for p in others:
            form.add_button(ui.button(p.name), icon=game["icon"], on_click=lambda me, xuid=str(p.xuid): self.send(me, hid, xuid))
        ui.back(form, lambda p: self.menu(p, hid))
        player.send_form(form)

    def send(self, player, hid, xuid):
        cur = self.find(hid)
        if cur is None:
            return self.menu(player)
        k = cur[3]
        game = HOLIDAYS[hid]["game"]
        friend = next((p for p in self.plugin.server.online_players if str(p.xuid) == xuid), None)
        if friend is None or str(friend.xuid) == str(player.xuid):
            player.send_message("§7They're not online any more. §fPick someone else.")
            return self.pick_friend(player, hid)
        h = self.record(player, cur)
        if k in h["game"]:
            return self.menu(player, hid)
        h["game"] = sorted(set(h["game"]) | {k})
        self.keep(player, cur, h)
        self.hand_over(friend, game["gift"])
        self.eco.credit(player, game["sender_cents"])
        c = HOLIDAYS[hid]["colour"]
        friend.send_message(f"{c}§l{player.name} {game['line']}!§r §f{describe(game['gift'])}")
        self.celebrate(friend, f"{c}{HOLIDAYS[hid]['greeting']}", f"§fFrom {player.name}: {describe(game['gift'])}")
        player.send_message(f"{c}Sent to {friend.name}! §7You got §f{money.fmt(game['sender_cents'])}§7 too.")
        self.menu(player, hid)

    # ---------- menus ----------
    def boxes(self, player, cur):
        hid, _, n, k = cur
        done = set(self.record(player, cur)["days"])
        cells = []
        for d in range(1, n + 1):
            if d in done:
                cells.append(f"§a{d}✓")
            elif d == k:
                cells.append(f"§e§l{d}★§r")
            elif d > k:
                cells.append(f"§8{d}")
            else:
                cells.append(f"§7{d}·")
        return "  ".join(cells)

    def coming_up(self):
        out = []
        today = self.today()
        for hid, start, n in upcoming(today, 4):
            days = (start - today).days
            soon = "tomorrow" if days == 1 else f"in {days} days"
            out.append(f"{HOLIDAYS[hid]['colour']}{HOLIDAYS[hid]['name']}§7  {when(start, n)} ({soon})")
        return "\n".join(out)

    def winter_button(self, form):
        winter = getattr(self.plugin, "winter", None)
        if winter is not None and winter.active():
            form.add_button(ui.button("Winter Event", "Gift calendar, Snowball Fight, Winter Shop"),
                            icon="textures/ui/gsmp_mi_snowflake", on_click=winter.menu)

    def menu(self, player, hid=None):
        run = self.running()
        cur = next((c for c in run if c[0] == hid), None) or (run[0] if len(run) == 1 else None)
        if cur is None and len(run) > 1:      # two holidays at once: pick one
            form = ActionForm(title=ui.title("Holidays", "play"),
                              content=ui.intro("Two holidays at once! Each has its own gifts, game and shop."))
            for c in run:
                hol = HOLIDAYS[c[0]]
                form.add_button(ui.button(hol["name"], f"Day {c[3]} of {c[2]} · {hol['game']['name']}"), icon=hol["icon"],
                                on_click=lambda p, i=c[0]: self.menu(p, i))
            self.winter_button(form)
            ui.close(form)
            return player.send_form(form)
        if cur is None:
            form = ActionForm(title=ui.title("Holidays", "play"),
                              content=ui.page([ui.intro("Every holiday brings daily gifts, a holiday game and limited furniture."),
                                               "§fNo holiday right now. Coming up:§r\n" + self.coming_up()]))
            self.winter_button(form)
            ui.close(form)
            return player.send_form(form)
        hid, start, n, k = cur
        hol = HOLIDAYS[hid]
        h = self.record(player, cur)
        lines = [ui.intro(f"{hol['greeting']} {hol['about']}"),
                 f"§fYour gifts §7(day {k} of {n}, {when(start, n)})§r\n{self.boxes(player, cur)}",
                 f"§7Today: §f{describe(gift_for(hid, k))}"]
        if hol["furniture"]:
            lines.append("§8Holiday furniture is only given and sold during the holiday. Placed blocks stay for good.")
        form = ActionForm(title=ui.title(hol["name"], "play"), content=ui.page(lines))
        if k not in h["days"]:
            form.add_button(ui.button("Open today's gift", describe(gift_for(hid, k))), icon="textures/ui/gsmp_mi_gift",
                            on_click=lambda p: self.open_today(p, hid))
        game = hol["game"]
        played = k in h["game"]
        form.add_button(ui.button(game["name"], "Done today, back tomorrow" if played else game["sub"], "§8" if played else ""),
                        icon=game["icon"], on_click=lambda p: self.play(p, hid))
        if hol["furniture"]:
            names = ", ".join(v[0] for v in hol["furniture"].values())
            form.add_button(ui.button("Holiday Shop", names), icon="textures/ui/gsmp_mi_store", on_click=lambda p: self.shop(p, hid))
        if len(run) > 1:
            other = next(c for c in run if c[0] != hid)
            form.add_button(ui.button(HOLIDAYS[other[0]]["name"], "Also on today"), icon=HOLIDAYS[other[0]]["icon"],
                            on_click=lambda p: self.menu(p, other[0]))
        form.add_button(ui.button("Coming up", "The next holidays"), icon="textures/ui/gsmp_mi_calendar",
                        on_click=lambda p: self.calendar(p, hid))
        self.winter_button(form)
        ui.close(form)
        player.send_form(form)

    def calendar(self, player, hid=None):
        form = ActionForm(title=ui.title("Coming up", "play"),
                          content=ui.page([ui.intro("Every holiday has daily gifts, a holiday game and its own furniture."), self.coming_up()]))
        ui.back(form, lambda p: self.menu(p, hid))
        player.send_form(form)

    def shop(self, player, hid):
        if self.find(hid) is None:
            return self.menu(player)
        hol = HOLIDAYS[hid]
        bal = self.eco.get(player.xuid)
        form = ActionForm(title=ui.title(f"{hol['name']} Shop", "money"),
                          content=ui.intro(f"Limited {hol['name']} furniture, only while the holiday runs. You have {money.fmt(bal)}."))
        for item, (name, price, about) in hol["furniture"].items():
            form.add_button(ui.button(f"{name} · {money.fmt(price)}", about), icon=hol["icon"],
                            on_click=lambda p, i=item: self.buy(p, hid, i))
        ui.back(form, lambda p: self.menu(p, hid))
        player.send_form(form)

    def buy(self, player, hid, item):
        if self.find(hid) is None or item not in HOLIDAYS[hid]["furniture"]:
            return player.send_message("§7The Holiday Shop is closed until the next holiday.")
        name, price, _ = HOLIDAYS[hid]["furniture"][item]
        if not self.eco.charge(player, price):
            player.send_message(f"§cYou need {money.fmt(price)} for a {name}.")
            return self.shop(player, hid)
        try:
            money.give(player, money.make_stacks(item, 1))
        except Exception as e:
            self.eco.credit(player, price)   # couldn't make the item: money back
            self.plugin.logger.warning(f"Holiday Shop: {item}: {e}")
            return player.send_message("§cSorry, that didn't work. §7Your money is back.")
        player.send_message(f"§aBought a {name} for {money.fmt(price)}. §7{HOLIDAYS[hid]['greeting']}")
        self.shop(player, hid)

    # ---------- every second: midnight gifts and the New Year countdown ----------
    def tick(self):
        if self.mode() == "off":
            return
        from endstone_galaxylink.progress import TZ
        now = datetime.datetime.now(TZ)
        day = now.date()
        if self.last_day is not None and day != self.last_day:
            for p in list(self.plugin.server.online_players):
                try:
                    self.on_join(p)
                except Exception as e:
                    self.plugin.logger.warning(f"Holiday gift at midnight: {e}")
        self.last_day = day
        self.new_year(now)

    def new_year(self, now):
        players = list(self.plugin.server.online_players)
        if now.month == 12 and now.day == 31 and now.hour == 23 and now.minute == 59 and now.second >= 50:
            left = 60 - now.second
            for p in players:
                try:
                    p.send_title(f"§e§l{left}", f"§7until {now.year + 1}", 0, 22, 0)
                except Exception:
                    pass
            return
        if now.month == 1 and now.day == 1 and now.hour == 0 and now.minute == 0 and self.countdown_year != now.year:
            self.countdown_year = now.year
            server = self.plugin.server
            for p in players:
                self.celebrate(p, f"§e§lHappy New Year!", f"§fWelcome to {now.year} on GalaxySMP")
                who = p.name.replace('"', "")
                for dx, dz in ((0, 0), (3, 2), (-3, 1), (2, -3), (-2, -2)):
                    try:
                        server.dispatch_command(server.command_sender, f'execute at "{who}" run summon fireworks_rocket ~{dx} ~2 ~{dz}')
                    except Exception:
                        pass

    # ---------- /holiday ----------
    def now_text(self):
        return ", ".join(f"{HOLIDAYS[c[0]]['name']} day {c[3]}" for c in self.running()) or "none"

    def command(self, sender, args):
        sub = (args[0].lower() if args else "")
        if sub:
            if not getattr(sender, "is_op", False):
                return sender.send_message("§cOnly staff can start or stop holidays. §7Type /holiday to see what's on.")
            if sub in ("auto", "off"):
                self.eco.set_config(CONFIG, None if sub == "auto" else "off")
            elif sub in HOLIDAYS:
                self.eco.set_config(CONFIG, f"{sub}:{self.today().isoformat()}")
            else:
                return sender.send_message(f"§c/holiday auto | off | {' | '.join(ORDER)}")
            return sender.send_message(f"§eHolidays: §f{sub}§7 (now: {self.now_text()}).")
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"§eHolidays: §f{self.mode()}§7 (now: {self.now_text()}). /holiday auto|off|<holiday>")
        self.menu(sender)
