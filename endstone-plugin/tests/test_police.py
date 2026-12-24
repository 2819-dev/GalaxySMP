"""Police and courts: the furniture (blocks, no recipe, files match) and the plugin side (roles, fines, overdue fines,
jail and keeping prisoners in their cell, bail, crime reports, court cases, statements and rulings, setup).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_police.py"""
import json
import os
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
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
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

# ---------- the furniture ----------
recipes = os.listdir(os.path.join(bp, "recipes"))
lang = open(os.path.join(rp, "texts", "en_US.lang"), encoding="utf-8").read()
terrain = json.load(open(os.path.join(rp, "textures", "terrain_texture.json")))["texture_data"]
for ident, name, _ in P.FURNITURE:
    key = ident.split(":")[1]
    blk = json.load(open(os.path.join(bp, "blocks", f"{key}.json")))["minecraft:block"]
    ok(blk["description"]["identifier"] == ident and blk["components"]["minecraft:display_name"] == name, f"{name}: block file")
    ok(not any(key in f for f in recipes), f"{name}: no crafting recipe")
    ok(f"tile.{ident}.name={name}" in lang and f"galaxysmp_{key}" in terrain, f"{name}: name and texture")
    geos = {blk["components"].get("minecraft:geometry")} | {p["components"].get("minecraft:geometry") for p in blk["permutations"]}
    for g in geos - {None}:
        f = os.path.join(rp, "models", "blocks", g.replace("geometry.", "") + ".geo.json")
        ok(os.path.exists(f) and json.load(open(f))["minecraft:geometry"][0]["description"]["identifier"] == g, f"{name}: model {g}")
door = json.load(open(os.path.join(bp, "blocks", "cell_door.json")))["minecraft:block"]
ok(door["description"]["states"] == {"galaxysmp:open": [False, True]} and len(door["permutations"]) == 8, "Cell Door opens and closes, 4 ways round")
ok(os.path.exists(os.path.join(rp, "textures", "ui", "gsmp_mi_gavel.png")), "gavel icon for the court")
bpm, rpm = json.load(open(os.path.join(bp, "manifest.json"))), json.load(open(os.path.join(rp, "manifest.json")))
ok(bpm["dependencies"][0]["version"] == rpm["header"]["version"], "blocks pack depends on this icons pack version")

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
plugin = types.SimpleNamespace(server=server, economy=eco, bank=Bank(), moderation=None, postoffice=Post(),
                               logger=types.SimpleNamespace(warning=print))
plugin.moderation = Mod(server, eco)
pol = P.Police(plugin)
staff, cop, judge, bob, amy = Player("Hillel", "1", op=True), Player("Cop", "2", 3), Player("Judy", "3", 5), Player("Bob", "4", 4), Player("Amy", "5", 200)
server.online_players = [staff, cop, judge, bob, amy]
for p in server.online_players:
    eco.bal[p.xuid] = 100000

def press(player, label_part):
    f = player.forms[-1]
    for text, icon, fn in f.buttons:
        if label_part in text:
            return fn(player)
    raise AssertionError(f"no button {label_part!r} in {[b[0] for b in f.buttons]}")

def submit(player, values):
    player.forms[-1].on_submit(player, json.dumps(values))

# roles
pol.set_role(cop.xuid, cop.name, "officer")
pol.set_role(judge.xuid, judge.name, "judge")
ok(pol.is_officer(cop) and not pol.is_officer(bob) and pol.is_judge(judge) and pol.is_officer(staff) and pol.is_judge(staff), "roles: officer, judge, staff can do both")
ok(eco.cfg["police_roles"]["2"]["role"] == "officer" and eco.cfg["police_roles"]["2"]["badge"], "roles are saved with a badge number")

# a fine
pol.fine_form(cop, bob.xuid, bob.name)
submit(cop, ["999999", "Way too big"])
ok(not pol.store.open_fines(bob.xuid) and "up to" in cop.msgs[-1], "officers can't fine over the limit")
pol.fine_form(cop, amy.xuid, amy.name)
submit(cop, ["100", "Too far"])
ok(not pol.store.open_fines(amy.xuid), "officers only fine players near them")
pol.fine_form(cop, bob.xuid, bob.name)
submit(cop, ["250", "Speeding in spawn"])
fines = pol.store.open_fines(bob.xuid)
ok(len(fines) == 1 and fines[0]["cents"] == 25000 and fines[0]["status"] == "due" and "fine" in bob.msgs[-1].lower(), "a fine is given and the player is told")
fid = fines[0]["id"]
pol.pay_fine(bob, fid)
ok(pol.store.fine(fid)["status"] == "paid" and eco.get(bob.xuid) == 75000 and plugin.bank.gov[-1][0] == 25000, "paying a fine: money to the government")

# a law from the government (gov.py): the officer picks it, and it says how much
plugin.gov = types.SimpleNamespace(laws=lambda: [{"id": 1, "title": "No racing", "fine": 30000}])
pol.fine_form(cop, bob.xuid, bob.name)
submit(cop, [1, "", ""])
f = pol.store.open_fines(bob.xuid)[-1]
ok(f["cents"] == 30000 and f["reason"] == "No racing", "a fine by law: the law's amount and name")
pol.store.set_fine(f["id"], "cancelled")
plugin.gov = None

# overdue fines
fid2 = pol.store.add_fine(amy.xuid, amy.name, cop.xuid, cop.name, 500000, "Griefing", 3)
pol.collect(time.time() + 4 * 86400)
ok(pol.store.fine(fid2)["status"] == "overdue" and amy.xuid in pol.store.wanted(), "overdue and can't pay: on the Wanted Board")
eco.bal[amy.xuid] = 600000
pol.collect(time.time() + 4 * 86400)
ok(pol.store.fine(fid2)["status"] == "paid" and eco.get(amy.xuid) == 100000 and amy.xuid not in pol.store.wanted(), "an overdue fine is taken once they have the money")

# jail
pol.arrest_form(cop, bob.xuid, bob.name)
submit(cop, [1, "Stealing"])
ok(bob.xuid not in pol.jailed and "no jail cells" in cop.msgs[-1], "no arrest without a jail cell")
pol.places["Overworld:10:60:10"] = "cell"
pol.places["Overworld:500:60:500"] = "cell"
pol.arrest_form(cop, bob.xuid, bob.name)
submit(cop, [1, "Stealing"])
row = pol.jailed.get(bob.xuid)
ok(row and row["minutes"] == 5 and row["cell"] == "Overworld:10:60:10" and (bob.location.x, bob.location.z) == (10.5, 10.5), "arrested: on the nearest free bunk")
bob.location = Loc(40, 60, 40)
pol._last = time.time() - 1
pol.tick()
ok((bob.location.x, bob.location.z) == (10.5, 10.5), "a prisoner who walks off is put back")
class Ev:
    def __init__(self, p, cmd):
        self.player, self.command, self.is_cancelled = p, cmd, False
e = Ev(bob, "/spawn")
ok(pol.on_command(e) and e.is_cancelled, "no /spawn in jail")
e = Ev(bob, "/police")
ok(not pol.on_command(e) and not e.is_cancelled, "/police works in jail")
bail = pol.bail_for(pol.jailed[bob.xuid])
ok(bail == 5 * 10000, "bail: $100 a minute left")
gov_before = len(plugin.bank.gov)
pol.pay_bail(bob)
ok(bob.xuid not in pol.jailed and pol.store.jail_of(bob.xuid, ("bailed",)) and len(plugin.bank.gov) == gov_before + 1, "bail paid: free, money to the government")
ok((bob.location.x, bob.location.z) == (4, 0), "let out where they were arrested")
# time runs out
pol.jail(bob, 1, "Test", cop.xuid, cop.name, near=cop)
pol.jailed[bob.xuid]["left"] = 0.5
pol._last = time.time() - 1
pol.tick()
ok(bob.xuid not in pol.jailed, "free when the time is up")
# time stops while offline
pol.jail(bob, 10, "Test", cop.xuid, cop.name, near=cop)
pol.on_quit(bob)
ok(bob.xuid not in pol.jailed and pol.store.jail_of(bob.xuid)["status"] == "serving", "offline: time stops, still serving")
bob.location = Loc(300, 64, 300)
pol.on_join(bob)
ok(bob.xuid in pol.jailed and (bob.location.x, bob.location.z) == (10.5, 10.5), "back in the cell when they come back")
pol.release(bob.xuid, "released", "Officer Cop")
ok(bob.xuid not in pol.jailed, "an officer can release a prisoner")

# crime report -> court
pol.report_form(amy)
others = [p.name for p in server.online_players if p is not amy]
submit(amy, [others.index("Bob"), "", "Bob took my diamonds"])
reps = pol.store.reports()
ok(len(reps) == 1 and reps[0]["suspect_name"] == "Bob" and any("crime report" in m for m in cop.msgs), "a crime report reaches officers")
pol.file_form(cop, ("4", "Bob"), as_police=True, text=reps[0]["what"], report=reps[0]["id"])
submit(cop, ["Bob took Amy's diamonds"])
case = pol.store.docket()[-1]
ok(case["plaintiff_name"] == "Police (Cop)" and case["defendant_name"] == "Bob" and not pol.store.reports(), "sent to court: a case, the report closed")

# a money claim filed by a player
pol.file_form(amy)
submit(amy, [others.index("Bob"), "", 1, "Bob never paid for the house I built", "1500"])
claim = pol.store.docket()[-1]
ok(claim["kind"] == "claim" and claim["claim_cents"] == 150000, "a money claim is filed")
pol.statement_form(bob, claim["id"])
submit(bob, ["I paid her in diamonds"])
pol.statement_form(judge, None)
submit(judge, [str(claim["id"]), "I saw it"])
st = pol.store.case(claim["id"])["statements"]
ok([s["role"] for s in st] == ["defendant", "witness"], "statements from the defendant and a witness")

# rulings
pol.rule_form(judge, claim["id"])
submit(judge, [0, "100", "3", "1500", "No proof of payment."])
c = pol.store.case(claim["id"])
ok(c["status"] == "closed" and c["verdict"] == "guilty" and c["judge_name"] == "Judy", "the judge rules")
owed = pol.store.open_fines(bob.xuid)
ok(sorted(f["cents"] for f in owed) == [10000, 150000] and any(f["payee"] == amy.xuid for f in owed), "court fine to the government and a payment to the plaintiff")
ok(bob.xuid in pol.jailed and pol.jailed[bob.xuid]["case_id"] == claim["id"] and pol.bail_for(pol.jailed[bob.xuid]) == 0, "jail sentence starts now (online), no bail")
pay = next(f for f in owed if f["payee"] == amy.xuid)
eco.bal[bob.xuid] = 1000000
before = eco.get(amy.xuid)
pol.pay_fine(bob, pay["id"])
ok(eco.get(amy.xuid) == before + 150000, "paying the court order pays the plaintiff")
pol.release(bob.xuid)

# contest a fine
fid3 = pol.store.add_fine(amy.xuid, amy.name, cop.xuid, cop.name, 30000, "Littering", 3)
pol.contest_form(amy, fid3)
submit(amy, ["It wasn't me"])
f3 = pol.store.fine(fid3)
ok(f3["status"] == "contested" and f3["case_id"], "a contested fine goes on hold")
pol.collect(time.time() + 10 * 86400)
ok(pol.store.fine(fid3)["status"] == "contested", "a contested fine isn't collected")
pol.rule_form(judge, f3["case_id"])
submit(judge, [1, "Wrong person."])
ok(pol.store.fine(fid3)["status"] == "cancelled", "the judge cancels the fine")
pol.rule_form(cop, claim["id"])
ok(cop.forms[-1].on_submit is None or "Rule" not in str(cop.forms[-1].title), "officers can't rule")
pol.file_form(judge, ("5", "Amy"), as_police=True)
submit(judge, ["test"])
own = pol.store.docket()[-1]
n = len(judge.forms)
pol.rule_form(judge, own["id"])
ok(len(judge.forms) == n and "part of" in judge.msgs[-1], "a judge can't rule on their own case")

# tickets: fines with a kind and a plate (parking.py, speed cameras)
t1 = pol.ticket(bob.xuid, bob.name, "parking", 2500, "Expired meter", by=cop, plate="ABC 123")
t2 = pol.ticket(bob.xuid, bob.name, "speeding", 5000, "42 in a 30 zone")
a, b = pol.store.fine(t1), pol.store.fine(t2)
ok((a["kind"], a["plate"], a["by_name"], a["status"]) == ("parking", "ABC 123", "Cop", "due") and any("parking ticket" in m for m in bob.msgs[-2:]), "an officer's parking ticket")
ok(b["kind"] == "speeding" and b["by_xuid"] == "" and b["by_name"] == "Traffic enforcement", "an automatic ticket has no officer")
pol.fine_page(bob, t1)
ok("ABC 123" in bob.forms[-1].content and "Parking ticket" in bob.forms[-1].content, "a ticket shows the car")
pol.contest_form(bob, t2)
submit(bob, ["The camera is wrong"])
pol.rule_form(judge, pol.store.fine(t2)["case_id"])
submit(judge, [1, "Broken camera."])
ok(pol.store.fine(t2)["status"] == "cancelled", "an automatic ticket can be contested")
eco.bal[bob.xuid] = 1000000
pol.pay_fine(bob, t1)
ok(pol.store.fine(t1)["status"] == "paid", "a ticket is paid like a fine")
old = sqlite3.connect(":memory:")
old.execute("CREATE TABLE police_fines (id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, name TEXT, by_xuid TEXT, by_name TEXT, cents INTEGER NOT NULL, reason TEXT, "
            "at REAL, due REAL, status TEXT NOT NULL DEFAULT 'due', payee TEXT NOT NULL DEFAULT 'government', payee_name TEXT, case_id INTEGER, paid_at REAL)")
old.execute("INSERT INTO police_fines (xuid, name, cents) VALUES ('1', 'Old', 500)")
P.Store(old)
ok(P.Store(old).fine(1)["kind"] == "fine", "fines from before tickets keep working")

# setup
pol.setup(cop)
ok("Only staff" in cop.msgs[-1], "setup is staff only")
pol.setup(staff)
press(staff, "Rules")
vals = ["1000", "45", "5", "0", "25", "50000", "120"]
submit(staff, vals)
ok(pol.rules["max_fine"] == 100000 and pol.rules["max_jail"] == 45 and pol.rules["bail_per_minute"] == 0 and pol.rules["filing_fee"] == 2500,
   "rules can be changed (0 = no bail)")
pol.appoint_form(staff)
submit(staff, [0, "Amy", 1])
ok(pol.role(amy.xuid) == "chief", "staff appoint a chief")
pol.appoint_form(amy)
submit(amy, [0, "Judy", 0])
ok(pol.role(judge.xuid) == "judge" and "Only staff" in amy.msgs[-1], "a chief can't change a judge")
ok(P.parse_money("2.5k") == 250000 and P.parse_money("0") == 0 and P.parse_money("abc") is None, "money amounts")

print("\n" + ("ALL PASSED" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
