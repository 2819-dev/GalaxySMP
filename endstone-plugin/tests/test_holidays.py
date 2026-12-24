"""Holiday events: the Hebrew calendar and Easter dates, which holiday runs when (two can overlap), every gift and prize is
real, gifts are given once a day, the holiday game (spin or send to a friend), the Holiday Shop, the limited Holiday
Furniture blocks, and the New Year countdown.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_holidays.py"""
import datetime
import json
import os
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

# ---------- stand-ins: Endstone forms, and the package without its plugin (which needs the real Endstone) ----------
src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons = title, content, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, icon, on_click))
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: None)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import holidays as H
from endstone_galaxylink import hebcal
from endstone_galaxylink import money
from endstone_galaxylink.packs import PACKS

D = datetime.date

# ---------- the calendars (checked against published dates) ----------
ok(hebcal.from_date(D(2026, 12, 21)) == (5787, "Tevet", 11), "21 Dec 2026 is 11 Tevet 5787")
ok(hebcal.to_date(5787, "Tishri", 1) == D(2026, 9, 12), "Rosh Hashanah 5787 is 12 Sep 2026")
ok(hebcal.to_date(5784, "Adar II", 14) == D(2024, 3, 24), "Purim in a leap year (5784) is in Adar II: 24 Mar 2024")
ok([H.easter(y) for y in (2024, 2025, 2026, 2027, 2028)] == [D(2024, 3, 31), D(2025, 4, 20), D(2026, 4, 5), D(2027, 3, 28), D(2028, 4, 16)],
   "Easter Sunday 2024 to 2028")
known = {  # first day of each holiday (the daytime date), from the published calendars
    2027: {"tubishvat": D(2027, 1, 23), "valentines": D(2027, 2, 12), "purim": D(2027, 3, 23), "easter": D(2027, 3, 26),
           "pesach": D(2027, 4, 22), "lagbaomer": D(2027, 5, 25), "shavuot": D(2027, 6, 11), "rosh": D(2027, 10, 2),
           "sukkot": D(2027, 10, 16), "chanukah": D(2027, 12, 25), "newyear": D(2027, 12, 31)},
    2026: {"pesach": D(2026, 4, 2), "chanukah": D(2026, 12, 5), "rosh": D(2026, 9, 12), "purim": D(2026, 3, 3)},
}
for year, want in known.items():
    got = {hid: start for hid, start, n in H.occurrences(year)}
    bad = {k: (got.get(k), v) for k, v in want.items() if got.get(k) != v}
    ok(not bad, f"{year} holiday dates {bad}")
ok(sorted(h for h, _, _ in H.occurrences(2028)) == sorted(H.HOLIDAYS), "every holiday comes round every year")

# ---------- which holiday is on ----------
ok(H.current(D(2026, 12, 21)) == [], "nothing on 21 Dec 2026")
ok([c[0] for c in H.current(D(2027, 1, 1))] == ["newyear"] and H.current(D(2027, 1, 1))[0][3] == 2, "1 January is New Year's day 2")
ok([(c[0], c[3]) for c in H.current(D(2026, 12, 8))] == [("chanukah", 4)], "8 Dec 2026 is Chanukah day 4")
both = H.current(D(2026, 4, 5))
ok([c[0] for c in both] == ["pesach", "easter"], f"Pesach and Easter can overlap: {[c[0] for c in both]}")
ok({c[0] for c in H.current(D(2027, 12, 31))} == {"chanukah", "newyear"}, "...and Chanukah and New Year's (2027)")
ok([u[0] for u in H.upcoming(D(2026, 12, 21), 3)] == ["newyear", "tubishvat", "valentines"], "coming up after 21 Dec 2026")

# ---------- every gift and prize is real ----------
block_ids = {json.load(open(os.path.join(bp, "blocks", f)))["minecraft:block"]["description"]["identifier"]
             for f in os.listdir(os.path.join(bp, "blocks"))}
lengths = {hid: n for hid, _, n in H.occurrences(2027)}
bad = []
def check(where, g):
    if not any(g.get(k) for k in ("cents", "items", "packs", "keys")):
        bad.append((where, "empty"))
    for item, n in g.get("items", []):
        if item.startswith("galaxysmp:") and item not in block_ids:
            bad.append((where, item))
        if not (1 <= n <= 64):
            bad.append((where, item, n))
    bad.extend((where, p) for p in g.get("packs", {}) if p not in PACKS)
    bad.extend((where, k) for k in g.get("keys", {}) if k not in H.KEY_NAMES)
for hid, h in H.HOLIDAYS.items():
    if len(h["gifts"]) != lengths[hid]:
        bad.append((hid, "gifts", len(h["gifts"]), "days", lengths[hid]))
    for i, g in enumerate(h["gifts"]):
        check(f"{hid} day {i + 1}", g)
    game = h["game"]
    if game["kind"] == "spin":
        for w, label, prize in game["prizes"]:
            check(f"{hid} {label}", prize)
    else:
        check(f"{hid} send", game["gift"])
    for item in h["furniture"]:
        if item not in block_ids:
            bad.append((hid, "shop", item))
    for item, n in sum((g.get("items", []) for g in h["gifts"]), []):
        if item.startswith("galaxysmp:") and item not in h["furniture"]:
            bad.append((hid, "gives furniture from another holiday", item))
ok(not bad, f"gifts, prizes and shop items are real {bad}")
ok(all(any(i in h["furniture"] for g in h["gifts"] for i, _ in g.get("items", [])) for h in H.HOLIDAYS.values() if h["furniture"]),
   "every holiday with furniture gives some of it as a gift")
ok("Menorah" in H.describe(H.gift_for("chanukah", 8)) and "Galaxy key" in H.describe(H.gift_for("chanukah", 8)),
   "Chanukah's last day is the big one: " + H.describe(H.gift_for("chanukah", 8)))

# ---------- the furniture blocks: both packs, no recipe (limited) ----------
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
furniture = {i: f for h in H.HOLIDAYS.values() for i, f in h["furniture"].items()}
ok(len(furniture) == 12, f"12 holiday furniture blocks ({len(furniture)})")
for item, (name, price, about) in furniture.items():
    key = item.split(":")[1]
    b = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    geo = json.load(open(os.path.join(rp, "models", "blocks", f"galaxysmp_{key}.geo.json")))["minecraft:geometry"][0]
    ok(geo["description"]["identifier"] == b["components"]["minecraft:geometry"], f"{key}: geometry matches")
    ok(f"galaxysmp_{key}" in terrain and os.path.exists(os.path.join(rp, "textures", "blocks", f"galaxysmp_{key}.png")), f"{key}: texture")
    ok(f"tile.galaxysmp:{key}.name={name}" in lang and b["components"]["minecraft:display_name"] == name, f"{key}: named {name}")
    ok(not os.path.exists(os.path.join(bp, "recipes", f"{key}.json")), f"{key}: no crafting recipe (limited)")
    cubes = geo["bones"][0]["cubes"]
    lo = [min(c["origin"][i] for c in cubes) for i in range(3)]
    hi = [max(c["origin"][i] + c["size"][i] for c in cubes) for i in range(3)]
    ok(all(h - l <= 30 for l, h in zip(lo, hi)) and hi[1] <= 30 and lo[1] >= 0, f"{key}: inside the 30-pixel block limit")
    ok(all(0 not in u["uv_size"] for c in cubes for u in c["uv"].values()), f"{key}: no empty faces")
    box = b["components"]["minecraft:collision_box"]
    ok(box["size"][1] + box["origin"][1] <= 16, f"{key}: collision box no taller than a block")
ok(json.load(open(os.path.join(bp, "blocks", "menorah.json")))["minecraft:block"]["components"].get("minecraft:light_emission", 0) > 0,
   "the Menorah gives light")

# ---------- gifts, the game and the shop ----------
class Stack:
    def __init__(self, item, n):
        self.type, self.amount = item, n
money.make_stacks = lambda item, n: [Stack(item, n)]
given = []
money.give = lambda player, stacks: given.extend((player.name, s) for s in stacks)

class Prog:
    def __init__(self):
        self.s, self.keys, self.day = {}, [], D(2026, 12, 12)
    def today(self):
        return self.day
    def stats(self, p):
        return self.s.setdefault(p.xuid, {})
    def touch(self, p): pass
    def save(self): pass
    def add_keys(self, xuid, name, kind, n):
        self.keys.append((xuid, kind, n))

class Eco:
    def __init__(self):
        self.cfg, self.bal = {}, {"1": 0, "2": 0}
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = v
    def credit(self, p, c):
        self.bal[p.xuid] += c
    def get(self, x):
        return self.bal[x]
    def charge(self, p, c):
        if self.bal[p.xuid] < c:
            return False
        self.bal[p.xuid] -= c
        return True

class Packs:
    def __init__(self):
        self.got = []
    def give(self, x, packs):
        self.got.append((x, packs))

class Player:
    is_op = False
    def __init__(self, xuid, name):
        self.xuid, self.name = xuid, name
        self.msgs, self.forms = [], []
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)

steve, alex = Player("1", "Steve"), Player("2", "Alex")
plugin = types.SimpleNamespace(progress=Prog(), economy=Eco(), packs=Packs(), logger=types.SimpleNamespace(warning=print),
                               server=types.SimpleNamespace(online_players=[steve, alex]))
hol = H.Holidays(plugin)
hol.on_join(steve)        # 12 Dec 2026: Chanukah day 8
ok(plugin.economy.bal["1"] == 25000 and ("1", "galaxy", 1) in plugin.progress.keys, "Chanukah day 8: money and a Galaxy key")
ok(("Steve", "galaxysmp:menorah") in [(n, s.type) for n, s in given], "...and the Menorah")
hol.on_join(steve)
ok(plugin.economy.bal["1"] == 25000, "joining again the same day gives nothing more")
hol.menu(steve)
f = steve.forms[-1]
ok("Chanukah" in f.title and "Spin the Dreidel" in f.buttons[0][0] and not any("Open today's gift" in b[0] for b in f.buttons),
   "the menu: Chanukah, the Dreidel first (today's gift already opened)")
ok("8★" not in f.content and "8✓" in f.content, "...with today ticked")
before = plugin.economy.bal["1"] + len(plugin.progress.keys)
hol.play(steve, "chanukah")
ok(plugin.economy.bal["1"] + len(plugin.progress.keys) > before and any("Spin the Dreidel" in m for m in steve.msgs), "spinning the dreidel pays")
after = plugin.economy.bal["1"]
hol.play(steve, "chanukah")
ok(plugin.economy.bal["1"] == after and any("already" in m for m in steve.msgs), "...once a day")
plugin.economy.bal["1"] = 80000
hol.buy(steve, "chanukah", "galaxysmp:dreidel")
ok(plugin.economy.bal["1"] == 65000 and given[-1][1].type == "galaxysmp:dreidel", "the Holiday Shop sells a Dreidel")
hol.buy(steve, "chanukah", "galaxysmp:menorah")
ok(plugin.economy.bal["1"] == 65000 and any("You need" in m for m in steve.msgs), "...and refuses when you can't afford it")
hol.buy(steve, "chanukah", "galaxysmp:seder_plate")
ok(plugin.economy.bal["1"] == 65000 and any("closed" in m for m in steve.msgs), "...and only sells this holiday's furniture")

# a new holiday: the old record is dropped, a send game pays both players
plugin.progress.day = D(2027, 3, 23)      # Purim
hol.on_join(steve)
ok(list(plugin.progress.s["1"]["holidays"]) == ["purim:2027-03-23"], "a new holiday starts a fresh record (Chanukah's is dropped)")
hol.play(steve, "purim")
ok("Mishloach Manot" in steve.forms[-1].title and [b[0] for b in steve.forms[-1].buttons][0].find("Alex") >= 0,
   "Purim: pick a friend to send Mishloach Manot to")
a0, s0 = plugin.economy.bal["2"], plugin.economy.bal["1"]
steve.forms[-1].buttons[0][2](steve)
ok(plugin.economy.bal["2"] == a0 + 5000 and plugin.economy.bal["1"] == s0 + 2500, "sending pays your friend and you")
ok(any("Steve sent you Mishloach Manot" in m for m in alex.msgs), "...and your friend is told who it's from")
hol.send(steve, "purim", "2")
ok(plugin.economy.bal["2"] == a0 + 5000, "...once a day")

# two at once
plugin.progress.day = D(2026, 4, 5)       # Pesach day 4 and Easter Sunday
plugin.progress.s = {}
hol.on_join(alex)
ok(len(plugin.progress.s["2"]["holidays"]) == 2, "two holidays at once: both gifts")
hol.menu(alex)
ok("Two holidays" in alex.forms[-1].content and len(alex.forms[-1].buttons) == 3, "...and the menu lets you pick one")

# staff controls
plugin.progress.day = D(2026, 7, 1)
ok(hol.running() == [], "nothing in July")
hol.menu(steve)
ok("Coming up" in steve.forms[-1].content and "Rosh Hashanah" in steve.forms[-1].content, "no holiday: the menu shows what's coming")
hol.command(steve, ["purim"])
ok(plugin.economy.cfg.get(H.CONFIG) is None and any("Only staff" in m for m in steve.msgs), "players can't start a holiday")
steve.is_op = True
hol.command(steve, ["purim"])
ok([c[0] for c in hol.running()] == ["purim"], "staff can start one by hand")
plugin.progress.day = D(2026, 7, 3)
ok(hol.running() == [], "...and it ends after its usual number of days")
hol.command(steve, ["off"])
plugin.progress.day = D(2027, 3, 23)
ok(hol.running() == [], "off: no holidays at all")
hol.command(steve, ["auto"])
ok([c[0] for c in hol.running()] == ["purim"], "auto: back to the calendar")

# the New Year countdown
titles = []
for p in (steve, alex):
    p.send_title = lambda t, s, a, b, c, p=p: titles.append((p.name, t))
cmds = []
plugin.server.dispatch_command = lambda sender, cmd: cmds.append(cmd)
plugin.server.command_sender = None
hol.new_year(datetime.datetime(2026, 12, 31, 23, 59, 55))
ok(("Steve", "§e§l5") in titles and ("Alex", "§e§l5") in titles, "the last seconds of the year count down on screen")
hol.new_year(datetime.datetime(2027, 1, 1, 0, 0, 0))
ok(len([c for c in cmds if "fireworks_rocket" in c]) == 10, "fireworks over every player at midnight")
hol.new_year(datetime.datetime(2027, 1, 1, 0, 0, 1))
ok(len([c for c in cmds if "fireworks_rocket" in c]) == 10, "...only once")

print("\n" + ("ALL PASSED" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
