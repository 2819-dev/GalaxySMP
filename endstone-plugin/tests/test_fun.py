"""Player events (/events), leagues (/league), clubs (/club) and fishing tournaments in game, with stand-ins for Endstone
and the website. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_fun.py"""
import json
import os
import random
import sys
import time
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))
class Control:
    def __init__(self, *a, **k):
        self.a = a
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, Control)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
safety = types.ModuleType("endstone_galaxylink.safety")
safety.alive = lambda plugin, p: p
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import webcall, playerevents as PE, clubs as CL, leagues as LG, fishing as FI

class Threads:   # run "background" work right away
    def __init__(self, target, daemon=True):
        self.target = target
    def start(self):
        self.target()
webcall.threading = types.SimpleNamespace(Thread=Threads)

class Stack:
    def __init__(self, t):
        self.type = types.SimpleNamespace(id=t)
class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.unique_id, self.is_op, self.got, self.forms, self.popups = name, xuid, self, op, [], [], []
        self.inventory = types.SimpleNamespace(item_in_main_hand=Stack("minecraft:fishing_rod"))
        self.location = types.SimpleNamespace(x=10.04, y=64, z=-5.55)
        self.dimension = types.SimpleNamespace(name="Overworld")
    def send_message(self, m):
        self.got.append(m)
    def send_form(self, f):
        self.forms.append(f)
    def send_popup(self, m):
        self.popups.append(m)

calls = []
answers = {}
def request(path, body):
    calls.append((path, body))
    a = answers.get((path, body.get("action")))
    return a if a else (200, {"ok": True})

config = {}
went = []
alice, bob, carl = Player("Alice", "x1"), Player("Bob", "x2"), Player("Carl", "x3")
plugin = types.SimpleNamespace(_request=request, moderation=None,
                               economy=types.SimpleNamespace(get_config=lambda k: config.get(k), set_config=lambda k, v: config.__setitem__(k, v)),
                               teleports=types.SimpleNamespace(go=lambda p, get, label: went.append((p.name, get(), label))),
                               server=types.SimpleNamespace(online_players=[alice, bob], scheduler=types.SimpleNamespace(run_task=lambda pl, fn, **k: fn())))
now = time.time()

# ---------- /events ----------
EV = {"id": 5, "title": "Midnight Concert", "about": "Live §cmusic", "kind": "Concert", "place": "Plaza", "host": "Bob", "start": now + 600, "end": now + 4200,
      "price": 2500, "capacity": 50, "sold": 3, "soldOut": False, "live": False, "mine": False, "ticket": None, "spot": None, "hasSpot": True}
answers[("/api/plugin/events", "list")] = (200, {"ok": True, "hasCard": True, "events": [EV, {**EV, "id": 6, "title": "My party", "mine": True, "price": 0, "spot": {"x": 1, "y": 70, "z": 2}}]})
answers[("/api/plugin/events", "buy")] = (200, {"ok": True, "message": "Ticket ABC123 for Midnight Concert: $25 paid with Galaxy Debit ••1234."})
ev = PE.PlayerEvents(plugin)
ev.command(alice)
page = alice.forms[-1]
ok(calls[-1] == ("/api/plugin/events", {"xuid": "x1", "name": "Alice", "action": "list"}), "/events asks the website for the list")
ok(len(page.buttons) == 3 and "Midnight Concert" in page.buttons[0][0] and "$25" in page.buttons[0][0] and "you host" in page.buttons[1][0], "one row per event, price and 'you host'")
page.buttons[0][1](alice)
detail = alice.forms[-1]
ok("Plaza" in detail.content and "§c" not in detail.content.split("Live")[1][:3] and "$25" in detail.content and "3/50" in detail.content, "the event page: where, price, seats; no colour codes from players")
ok(any("Get a ticket" in b[0] for b in detail.buttons) and not any("Go to the venue" in b[0] for b in detail.buttons), "a ticket button; no teleport without a ticket")
[b for b in detail.buttons if "Get a ticket" in b[0]][0][1](alice)
ok(calls[-2][1]["action"] == "buy" and calls[-2][1]["eventId"] == 5 and "ABC123" in alice.got[-1], "buying goes to the website and the ticket is shown")
answers[("/api/plugin/events", "list")] = (200, {"ok": True, "hasCard": False, "events": [EV]})
ev.command(alice)
alice.forms[-1].buttons[0][1](alice)
n = len(calls)
[b for b in alice.forms[-1].buttons if "Get a ticket" in b[0]][0][1](alice)
ok(len(calls) == n and "/bank" in alice.got[-1], "no card: told to get one, nothing sent")
host = {**EV, "id": 6, "mine": True, "spot": {"x": 1, "y": 70, "z": 2}}
ev.event_page(alice, host, {"events": [host]})
hp = alice.forms[-1]
ok(any("Set venue here" in b[0] for b in hp.buttons) and any("Guests" in b[0] for b in hp.buttons) and any("Go to the venue" in b[0] for b in hp.buttons), "the host gets venue and guest tools")
[b for b in hp.buttons if "Set venue" in b[0]][0][1](alice)
ok(calls[-1][1]["action"] == "spot" and calls[-1][1]["spot"] == {"dim": "Overworld", "x": 10.0, "y": 64, "z": -5.5}, "Set venue sends where the host stands")
[b for b in hp.buttons if "Go to the venue" in b[0]][0][1](alice)
ok(went[-1][1] == {"x": 1, "y": 70, "z": 2, "dim": "Overworld"} and went[-1][2] == "Midnight Concert", "Go to the venue teleports (with the usual wait)")
answers[("/api/plugin/events", "guests")] = (200, {"ok": True, "guests": [{"xuid": "x2", "name": "Bob", "checkedIn": False}, {"xuid": "x9", "name": "Zed", "checkedIn": True}]})
[b for b in hp.buttons if "Guests" in b[0]][0][1](alice)
gp = alice.forms[-1]
ok("2 tickets" in gp.content and "1 checked in" in gp.content and "Online now" in gp.buttons[0][0], "guest list: online people first")
gp.buttons[0][1](alice)
ok(any(c[1].get("action") == "checkin" and c[1].get("guest") == "x2" for c in calls[-3:]), "tapping a guest checks them in")
ok(PE.when_text(now - 10, now + 3600, now).startswith("Live now") and PE.when_text(now + 3 * 86400, now + 4 * 86400, now) == "Starts in 3 days", "when the event is, in words")

# ---------- /club ----------
CLUBS = [{"id": 1, "name": "Night Fishers", "about": "We fish", "badge": "fish", "color": "#10b981", "role": "owner", "roleName": "Owner", "members": 3,
          "home": {"dim": "Overworld", "x": 5, "y": 63, "z": 9}, "homeLabel": "The Dock", "people": ["x1", "x2", "x7"]},
         {"id": 2, "name": "Builders", "about": "", "badge": "pickaxe", "color": "#2457eb", "role": "member", "roleName": "Member", "members": 9, "home": None, "homeLabel": "", "people": ["x1"]}]
answers[("/api/plugin/clubs", "mine")] = (200, {"ok": True, "clubs": CLUBS})
cl = CL.Clubs(plugin)
cl.command(alice, [])
cp = alice.forms[-1]
ok(len(cp.buttons) == 3 and "2 online" in cp.buttons[0][0] and "(chat)" in cp.buttons[0][0], "my clubs, who's online, which one gets /club messages")
cp.buttons[0][1](alice)
one = alice.forms[-1]
ok("Bob" in one.content and "The Dock" in one.content and any("Set hangout here" in b[0] for b in one.buttons), "a club: online members, hangout, owner tools")
[b for b in one.buttons if "Go to the hangout" in b[0]][0][1](alice)
ok(went[-1][1]["x"] == 5 and "Night Fishers" in went[-1][2], "go to the hangout")
cp.buttons[1][1](alice)
ok(not any("Set hangout" in b[0] for b in alice.forms[-1].buttons) and not any("Go to the hangout" in b[0] for b in alice.forms[-1].buttons), "members can't set the hangout; no hangout, no teleport")
cl.command(alice, ["hello", "§cthere"])
ok(calls[-1][1] == {"xuid": "x1", "name": "Alice", "action": "say", "clubId": 1, "text": "hello cthere"}, "/club <message> goes to the picked club, no colour codes")
cl.from_website({"clubId": 1, "club": "Night Fishers", "color": "#10b981", "name": "Alice", "text": "hello", "members": ["x1", "x3"]})
ok(alice.got[-1] == "§a[Night Fishers]§r §fAlice§7: §fhello" and not (bob.got and "Night Fishers" in bob.got[-1]), "club chat reaches only online members, in the club's colour")
plugin.moderation = types.SimpleNamespace(muted=lambda p: True)
n = len(calls)
cl.command(alice, ["hi"])
ok(len(calls) == n and "muted" in alice.got[-1], "muted players can't talk in clubs")
plugin.moderation = None

# ---------- /league ----------
LEAGUES = {"ok": True, "team": {"id": 3, "name": "Galaxy", "tag": "GLXY"}, "captain": True, "leagues": [{"id": 1, "name": "Bedwars League", "game": "Bedwars", "season": 2, "status": "running", "prize": 100000,
           "standings": [{"place": 1, "name": "Galaxy", "tag": "GLXY", "played": 2, "won": 2, "drawn": 0, "lost": 0, "points": 6, "mine": True},
                         {"place": 2, "name": "Rivals", "tag": "RIV", "played": 2, "won": 0, "drawn": 0, "lost": 2, "points": 0, "mine": False}],
           "matches": [{"id": 9, "round": 3, "due": now + 7200, "home": "Galaxy", "away": "Rivals", "status": "reported", "homeScore": 1, "awayScore": 3, "reportedByUs": False}], "champion": None}]}
answers[("/api/plugin/leagues", "mine")] = (200, LEAGUES)
lg = LG.Leagues(plugin)
lg.command(alice)
alice.forms[-1].buttons[0][1](alice)
lp = alice.forms[-1]
ok("§b§lGalaxy" in lp.content and "6§r§7 pts" in lp.content and "$1,000" in lp.content, "standings with your team marked, and the prize")
ok("confirm it" in lp.buttons[0][0], "a reported result waits for your confirmation")
lp.buttons[0][1](alice)
mp = alice.forms[-1]
[b for b in mp.buttons if "Confirm" in b[0]][0][1](alice)
ok(calls[-1][1]["action"] == "confirm" and calls[-1][1]["match"] == 9, "confirming goes to the website")
lg.report_form(alice, LEAGUES["leagues"][0]["matches"][0])
alice.forms[-1].on_submit(alice, json.dumps(["2", " 1"]))
ok(calls[-1][1]["action"] == "report" and calls[-1][1]["home"] == 2 and calls[-1][1]["away"] == 1, "reporting a score")
answers[("/api/plugin/leagues", "mine")] = (200, {"ok": True, "team": None, "leagues": []})
lg.command(bob)
ok("Leagues are for teams" in " ".join(getattr(bob.forms[-1], "labels", [])), "no team: told how to get one")

# ---------- fishing ----------
rng = random.Random(1)
sizes = [FI.measure("minecraft:salmon", rng) for _ in range(2000)]
ok(all(35 <= s[2] <= 156 for s in sizes) and all(s[3] > 0 for s in sizes) and sizes[0][0] == "salmon", "salmon sizes stay in range")
ok(max(s[2] for s in sizes) > 120 and sum(1 for s in sizes if s[2] > 120) < 150, "trophy fish happen, but rarely")
ok(FI.measure("minecraft:dirt") is None, "only fish count")
fi = FI.Fishing(plugin)
fi.update({"tournaments": [{"id": 4, "title": "Bass Bash", "start": now + 200, "end": now + 1800, "prizes": [100000, 50000]}, {"id": "bad"}]})
ok(len(fi.tournaments) == 1 and config["fishing_cache"]["tournaments"][0]["id"] == 4, "the schedule is kept (and survives a restart)")
ok(fi.live() is None and fi.upcoming()["id"] == 4, "not started yet")
fi.tick()
ok("in 5 minutes" in alice.got[-1] and "in 5 minutes" in bob.got[-1], "a 5-minute warning")
fired = []
FI.fire = lambda pl, path, body, done=None: fired.append(body)
drop = types.SimpleNamespace(player=alice, item=Stack("minecraft:cod"), is_cancelled=False)
ok(fi.on_drop(drop) is False and not drop.is_cancelled, "fish can be dropped before it starts")
fi.tournaments[0]["start"] = now - 5
fi.tick()
ok("has started" in alice.got[-1] and "1st $1,000" in alice.got[-1], "the start is announced with the prizes")
pick = types.SimpleNamespace(player=alice, item=types.SimpleNamespace(item_stack=Stack("minecraft:salmon")))
fi.on_pickup(pick)
ok(len(fired) == 1 and fired[0]["tournamentId"] == 4 and fired[0]["fish"] == "salmon" and fired[0]["weight"] > 0 and alice.popups, "a fish reeled in counts, and the player sees its size")
fi.on_pickup(pick)
ok(len(fired) == 1, "two pickups in a moment count once")
fi.last.clear()
bob.inventory.item_in_main_hand = Stack("minecraft:diamond_sword")
fi.on_pickup(types.SimpleNamespace(player=bob, item=types.SimpleNamespace(item_stack=Stack("minecraft:cod"))))
ok(len(fired) == 1, "without a rod in hand it doesn't count")
fi.on_pickup(types.SimpleNamespace(player=alice, item=types.SimpleNamespace(item_stack=Stack("minecraft:stick"))))
ok(len(fired) == 1, "only fish count")
drop = types.SimpleNamespace(player=alice, item=Stack("minecraft:cod"), is_cancelled=False)
ok(fi.on_drop(drop) is True and drop.is_cancelled, "no dropping fish during the tournament")
answers[("/api/plugin/fishing", "board")] = (200, {"ok": True, "players": 2, "board": [{"place": 1, "xuid": "x1", "name": "Alice", "fishName": "Salmon", "length": 99.5, "weight": 10800}], "mine": None})
fi.command(alice)
ok("Alice" in alice.forms[-1].content and "10.80 kg" in alice.forms[-1].content and "2 fishing" in alice.forms[-1].content, "/fishing shows the standings")
fi.tournaments[0]["end"] = now - 1
fi.tick()
ok("is over" in alice.got[-1], "the end is announced")
fi.update({"tournaments": []})
fi.command(bob)
ok("No tournament is planned" in " ".join(getattr(bob.forms[-1], "labels", [])), "nothing planned: says so")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
