"""The school: courses, lessons, tests, licenses, and what they unlock (police roles, judges, the Pilot job, the DMV).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_school.py"""
import json
import os
import random
import sqlite3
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
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons, self.controls, self.on_submit = title, content, [], controls or [], on_submit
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
    setattr(form_mod, n, lambda *a, **k: a)
sys.modules["endstone.form"] = form_mod
level_mod = types.ModuleType("endstone.level")
class Location:
    def __init__(self, dim, x, y, z, pitch=0.0, yaw=0.0):
        self.dimension, self.x, self.y, self.z = dim, x, y, z
level_mod.Location = Location
sys.modules["endstone.level"] = level_mod
event_mod = types.ModuleType("endstone.event")
class PIE:
    class Action:
        RIGHT_CLICK_BLOCK = "rcb"
event_mod.PlayerInteractEvent = PIE
sys.modules["endstone.event"] = event_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import police as P
from endstone_galaxylink import school as S
from endstone_galaxylink import jobs as J
from endstone_galaxylink import cars as C

# ---------- the plugin side, with stand-ins ----------
class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal, self.cfg = {}, {}
    def get(self, x):
        return self.bal.get(str(x), 0)
    def add(self, x, name, c):
        self.bal[str(x)] = self.get(x) + c
    def take(self, x, c):
        if self.get(x) < c:
            return False
        self.bal[str(x)] -= c
        return True
    def charge(self, p, c, what=""):
        return p.is_op or self.take(p.xuid, c)
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = json.loads(json.dumps(v))

class Loc:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

class Dim:
    name = "Overworld"

DIM = Dim()

class Player:
    def __init__(self, name, xuid, x=0.0, op=False):
        self.name, self.xuid, self.unique_id, self.is_op = name, xuid, f"u{xuid}", op
        self.location, self.dimension = Loc(x, 64, 0), DIM
        self.msgs, self.forms, self.is_sneaking = [], [], False
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)
    def teleport(self, loc):
        self.location = Loc(loc.x, loc.y, loc.z)
    def send_toast(self, *a): pass
    def send_title(self, *a): pass
    def send_tip(self, *a): pass
    def play_sound(self, *a): pass

class Bank:
    def __init__(self):
        self.gov = []
    def government_income(self, c, memo, agency=None, player=None):
        self.gov.append((c, memo))

class Server:
    def __init__(self):
        self.online_players = []
        self.level = types.SimpleNamespace(get_dimension=lambda n: DIM)
    def get_player(self, n):
        return next((p for p in self.online_players if p.name == n), None)

class Mod:
    def __init__(self, server, eco):
        self.server, self.eco = server, eco
    def is_staff(self, p):
        return p.is_op
    def known(self, name):
        for p in self.server.online_players:
            if p.name.lower() == name.lower():
                return str(p.xuid), p.name
        return None

class Post:
    def __init__(self):
        self.letters = []
    def post(self, kind, fx, fn, tx, tn, subject="", body="", items=None, label=""):
        self.letters.append((tx, subject, body))


server, eco = Server(), Eco()
plugin = types.SimpleNamespace(server=server, economy=eco, bank=Bank(), moderation=None, postoffice=Post(), npcs=None,
                               logger=types.SimpleNamespace(warning=print))
plugin.moderation = Mod(server, eco)
eco.cfg["police_roles"] = {"9": {"name": "OldCop", "role": "officer", "badge": "1001", "since": 0},
                           "8": {"name": "OldJudge", "role": "judge", "badge": "1002", "since": 0}}
plugin.police = P.Police(plugin)
plugin.school = sch = S.School(plugin)
staff, amy, bob = Player("Hillel", "1", op=True), Player("Amy", "5", 0), Player("Bob", "4", 0)
server.online_players = [staff, amy, bob]
for p in server.online_players:
    eco.bal[p.xuid] = 500000

def press(player, label_part):
    f = player.forms[-1]
    for text, icon, fn in f.buttons:
        if label_part in text:
            return fn(player)
    raise AssertionError(f"no button {label_part!r} in {[b[0] for b in f.buttons]}")

def answer(player, right=True, wrong=0):
    """Answers the open test: all right, or `wrong` of them wrong."""
    held = sch.tests[str(player.xuid)][1]
    picks = []
    for n, (q, answers, correct) in enumerate(held):
        i = answers.index(correct) + 1
        if n < wrong:
            i = 1 if i != 1 else 2
        picks.append(i)
    player.forms[-1].on_submit(player, json.dumps(picks))

# courses are complete
for k, c in S.COURSES.items():
    ok(len(c["lessons"]) >= 3 and len(c["questions"]) >= S.QUESTIONS, f"{c['name']}: lessons and enough questions")
    ok(all(len(q) >= 3 and len(set(q[1:])) == len(q) - 1 for q in c["questions"]), f"{c['name']}: every question has distinct answers")
    ok(os.path.exists(os.path.join(src, "..", "..", "..", "resource-pack", "src", c["icon"] + ".png")), f"{c['name']}: icon exists")
ok(os.path.exists(os.path.join(src, "..", "..", "..", "resource-pack", "src", S.ICON + ".png")), "school icon exists")

# grading
t = S.make_test("police", random.Random(1))
ok(len(t) == S.QUESTIONS and all(c in a for q, a, c in t), "a test has 5 questions with the right answer among them")
ok(S.grade(t, [a.index(c) + 1 for q, a, c in t]) == 5 and S.grade(t, [0] * 5) == 0, "grading: all right 5, none picked 0")

# people already on the job keep it
ok(sch.has("9", "police") and sch.has("8", "law") and not sch.has("9", "law"), "existing officers and judges got their license")
sch.seed()
ok(len(sch.rows) == 2, "seeding only happens once")

# enroll, lessons, test
sch.open(amy)
press(amy, "Police Academy")
ok("Enroll" in amy.forms[-1].buttons[0][0], "course page offers to enroll")
press(amy, "Enroll")
ok(eco.bal["5"] == 500000 - 25000 and plugin.bank.gov[-1][0] == 25000, "fee paid, to the government")
ok(sch.record("5", "police")["status"] == "enrolled", "enrolled")
sch.start_test(amy, "police")
ok("Read every lesson" in amy.msgs[-1], "no test before reading the lessons")
for _ in range(len(S.COURSES["police"]["lessons"]) - 1):
    press(amy, "Next lesson")
press(amy, "Take the test")
answer(amy, wrong=2)
ok(not sch.has("5", "police") and "3/5" in amy.msgs[-1], "3/5 fails")
sch.start_test(amy, "police")
ok("again in" in amy.msgs[-1] and str(amy.xuid) not in sch.tests, "must wait before retrying")
sch.record("5", "police")["last_fail"] = time.time() - S.RETRY_WAIT - 1
bal = eco.bal["5"]
sch.start_test(amy, "police")
answer(amy, wrong=1)
ok(sch.has("5", "police") and eco.bal["5"] == bal, "4/5 passes, retake was free")
ok(sch.record("5", "police")["number"].startswith("POL-") and sch.record("5", "police")["tries"] == 2, "license number and tries kept")
ok("Police license" in sch.license_names("5"), "license names")

# police roles need licenses
pol = plugin.police
ok(pol.needs_license("4", "officer") and pol.needs_license("5", "officer") is None and pol.needs_license("5", "judge"), "officer needs Police license, judge Law degree")
pol.appoint_form(staff)
staff.forms[-1].on_submit(staff, json.dumps([2, "", 0]))   # Bob as officer
ok(pol.role("4") is None and "can't be a Police Officer" in staff.msgs[-1], "can't appoint without a license")
pol.appoint_form(staff)
staff.forms[-1].on_submit(staff, json.dumps([1, "", 0]))   # Amy as officer
ok(pol.role("5") == "officer", "appointed with a license")

# staff take and give
sch.command(staff, ["revoke", "Amy", "police"])
ok(not sch.has("5", "police") and pol.role("5") is None, "taking the Police license takes the badge too")
sch.command(amy, ["grant", "Amy", "police"])
ok(not sch.has("5", "police") and "Only staff" in amy.msgs[-1], "players can't give licenses")
sch.command(staff, ["grant", "Bob", "law"])
ok(sch.has("4", "law") and sch.record("4", "law")["by"] == "Hillel", "staff can give a license")

# a School NPC makes lessons happen there
plugin.npcs = types.SimpleNamespace(npcs={1: {"actions": ["school"], "dim": "Overworld", "x": 500, "z": 0}})
ok(not sch.at_school(amy) and sch.at_school(staff), "away from the school: no lessons (staff anywhere)")
amy.location = Loc(495, 64, 3)
ok(sch.at_school(amy), "near the School NPC: lessons work")
plugin.npcs = None

# the Pilot job
plugin.welcome = None
jobs = J.Jobs(plugin)
plugin.jobs = jobs
jobs.join(bob, "pilot")
ok(jobs.info(bob) is None and "needs a license" in bob.msgs[-1], "Pilot needs a Pilot license")
sch.give("4", "Bob", "flight")
jobs.join(bob, "pilot")
ok(jobs.info(bob)["job"] == "pilot", "with a Pilot license, Bob is a Pilot")
class Inv:
    chestplate = types.SimpleNamespace(type="minecraft:elytra")
bob.inventory, bob.is_on_ground, bob.is_in_water = Inv(), False, False
bob.location = Loc(0, 120, 0)
jobs.pilot_tick()
bob.location = Loc(150, 110, 0)
jobs.pilot_tick()
ok(jobs.pending.get("4", (0,))[0] == 30, "150 blocks flown pays 30 cents ($2 per 1,000)")
bob.location = Loc(2000, 110, 0)
jobs.pilot_tick()
ok(jobs.pending.get("4", (0,))[0] == 30, "a teleport doesn't pay")
bob.is_on_ground = True
bob.location = Loc(2100, 100, 0)
jobs.pilot_tick()
ok(jobs.pending.get("4", (0,))[0] == 30, "walking doesn't pay")
sch.take("4", "flight")
ok(jobs.info(bob) is None, "losing the Pilot license ends the Pilot job")

# the DMV needs Driving School
fake = types.SimpleNamespace(dmv_income=lambda *a: None, needs_id=lambda p: False, plugin=plugin, eco=eco, licenses={}, license=lambda x: None, save_license=lambda x: None,
                             celebrate=lambda *a: None)
C.Cars.issue_license(fake, amy)
ok(not fake.licenses and "Driving School" in amy.msgs[-1], "no driver's license without Driving School")
sch.give("5", "Amy", "driving")
C.Cars.issue_license(fake, amy)
ok("5" in fake.licenses, "with the certificate, the DMV gives a license")

print("ALL PASSED" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
