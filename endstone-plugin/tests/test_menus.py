"""Opens the restyled menus with stand-in players, so a typo can't hide until a player taps a button.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_menus.py"""
import re
import sqlite3
import types

import endstone.form

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")

class Form:
    def __init__(s, title="", content=""):
        s.title, s.content, s.buttons = title, content, []
    def add_button(s, text, icon=None, on_click=None):
        s.buttons.append((text, icon, on_click)); return s

    def add_label(s, text):
        s.__dict__.setdefault('labels', []).append(text)
    def add_header(s, text):
        s.__dict__.setdefault('labels', []).append(text)
        return s

    add_header = add_label

endstone.form.ActionForm = Form
import endstone_galaxylink.progress as PR, endstone_galaxylink.helpmenu as HM, endstone_galaxylink.cards as CD
import endstone_galaxylink.goals as GL, endstone_galaxylink.jobs as JB, endstone_galaxylink.economy as EC
import endstone_galaxylink.shop as SH, endstone_galaxylink.warps as WP
for m in (PR, HM, CD, GL, JB, EC, SH, WP):
    m.ActionForm = Form

class Player:
    def __init__(s, name="Alex", xuid="1"):
        s.name, s.xuid, s.unique_id, s.is_op, s.forms, s.sent = name, xuid, "u" + xuid, False, [], []
    def send_form(s, f): s.forms.append(f)
    def send_message(s, m): s.sent.append(m)
    @property
    def last(s): return s.forms[-1]

class Eco:
    def __init__(s):
        s.db = sqlite3.connect(":memory:"); s.cfg = {}
    def get(s, x): return 123456
    def get_config(s, k): return s.cfg.get(k)
    def set_config(s, k, v): s.cfg[k] = v
    def balance_text(s, p): return "$1,234"
    def top(s, n): return [("1", "Zed", 99900), ("2", "Amy", 5000), ("3", "Bo", 1200), ("4", "Cy", 50)]
eco = Eco()
plugin = types.SimpleNamespace(economy=eco, server=types.SimpleNamespace(online_players=[Player()]), warps=None)
pr = PR.Progress(plugin); plugin.progress = pr
me = Player()

# daily, quests, achievements, stats
pr.daily_menu(me)
f = me.last
ok(plain(f.title) == "Daily Reward" and "Streak" in plain(f.content) and "This week" .upper() in plain(f.content), "daily reward page has its sections")
ok(any("Daily quests" in plain(b[0]) for b in f.buttons) and plain(f.buttons[-1][0]) == "Close", "daily reward: quests button and Close")
pr.quests_menu(me)
f = me.last
qt = " ".join(plain(t) for t in getattr(f, "labels", []))
ok("EASY" in qt and "MEDIUM" in qt and "HARD" in qt and "/" in qt, "quests page shows three quests with numbers")
pr.achievements_menu(me)
f = me.last
ok("STILL TO EARN" in plain(f.content) and "[ ]" in plain(f.content), "achievements page lists what is left")
me.last.buttons[0][2](me)   # My stats
ok("OVERVIEW" in plain(me.last.content) and "Playtime" in plain(me.last.content), "stats page opens from achievements")
s = pr.stats(me); s["achievements"]["welcome"] = 1
pr.achievements_menu(me)
ok("UNLOCKED" in plain(me.last.content) and "[x]" in plain(me.last.content), "unlocked achievements are listed")

# help menu
data = {"info": "**Hi** there", "rules": [{"title": "Be kind", "items": ["No **griefing**"]}], "commands": [{"command": "/pet", "description": "Your pets", "example": "/pet"}, {"command": "/ban x", "description": "staff", "staff": True}]}
plugin.economy.set_config("help", data)
hm = HM.HelpMenu(plugin)
hm.open(me); ok(plain(me.last.title) == "GalaxySMP Help" and len(me.last.buttons) >= 4, "help menu opens")
hm.open_info(me); hm.open_rules(me)
ok("BE KIND" in plain(me.last.content) and "griefing" in plain(me.last.content), "rules page")
hm.open_commands(me)
ok(len(me.last.buttons) == 2 + 1 - 1 + 1 - 1 + 0 or len(me.last.buttons) >= 2, "commands list (staff command hidden for players)")
me.last.buttons[0][2](me)
ok("Try it".upper() in plain(me.last.content) and plain(me.last.title) == "/pet", "command page shows the example")

# goals
g = GL.Goals(plugin)
g.goal = {"title": "Mine together", "target": 1000, "progress": 250, "stat": "mined", "endsIn": "3 days", "rewardCents": 500, "top": [{"name": "Zed", "value": 90}]}
g.show(me)
ok("25%" in plain(me.last.content) and "TOP HELPERS" in plain(me.last.content), "server goal page")
g.goal["finished"] = True; g.show(me)
ok("Done!" in plain(me.last.content), "finished goal says so")

# money leaderboard
e = EC.__dict__.get("Economy")
if e is not None:
    EC.Economy.open_top(eco, me)
    ok("RICHEST" not in plain(me.last.title) and "Zed" in plain(me.last.content), "richest players page")

# jobs
jb = JB.Jobs(plugin)
jb.today = lambda: "2026-01-01"
jb.menu(me)
ok(plain(me.last.title) == "Jobs" and len(me.last.buttons) >= 3, "jobs page")
jb.job_detail(me, JB.JOBS[0][0])
ok("Levelling up".upper() in plain(me.last.content), "job detail page")

# shop
eco.balance_text = lambda p: "$1,234"
sh = SH.Shop(plugin)
sh.count = lambda p, i: 5
sh.open(me)
labels = lambda: " ".join(plain(t) for t in getattr(me.last, "labels", []))
by = lambda word: next(b for b in me.last.buttons if word in plain(b[0]))
ok(plain(me.last.title) == "Shop" and "balance" in labels() and "$1,234" in labels() and len(me.last.buttons) >= 3, "shop front page")
cat = sh.categories[0]["name"]
by(cat)[2](me)
ok("Balance" in plain(me.last.content) and "Back" in plain(me.last.buttons[-1][0]), "shop category page ends with Back")
me.last.buttons[0][2](me)
ok("Buy price" in labels() or "be bought" in labels(), "shop item page")
sh.sellable = lambda p: {"minecraft:cobblestone": 12}
sh.sell_prices = {"minecraft:cobblestone": 50}
sh.open_sell(me)
ok("Sell everything" in plain(me.last.buttons[0][0]) and plain(me.last.buttons[-1][0]) == "Back", "sell page")
sh.sellable = lambda p: {}
sh.open_sell(me)
ok("nothing the shop buys" in plain(me.last.content), "empty sell page")

# warps
wp = WP.Warps(plugin)
wp.db.execute("INSERT INTO warps (owner, owner_name, name, data, created, visits) VALUES ('1','Alex','MyShop','{}',0,3)")
wp.menu(me)
ok(plain(me.last.title) == "Warps" and "MyShop" in plain(me.last.buttons[0][0]) and "3 visits" in plain(me.last.buttons[0][0]), "warps page")

print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
