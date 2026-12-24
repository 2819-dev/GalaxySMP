"""The government in game (gov.py): /government pages, asking for and answering papers, votes, NPCs named like an agency,
the laws police can pick, and where fees go (bank.py government_income). Stand-ins for Endstone and the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_gov.py"""
import json
import os
import sys
import types

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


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


endstone = types.ModuleType("endstone")
form_mod = types.ModuleType("endstone.form")
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.TextInput = form_mod.Toggle = lambda *a, **k: (a, k)
inv_mod = types.ModuleType("endstone.inventory")
inv_mod.ItemStack = object
sys.modules.update({"endstone": endstone, "endstone.form": form_mod, "endstone.inventory": inv_mod})
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")]
sys.modules["endstone_galaxylink"] = pkg
safety = types.ModuleType("endstone_galaxylink.safety")
safety.alive = lambda plugin, uid: uid
safety.later = safety.run_cmd = lambda *a, **k: None
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import gov as G   # noqa: E402


class Player:
    def __init__(self, name):
        self.name, self.xuid, self.unique_id, self.got, self.forms, self.is_op = name, "1", self, [], [], False
        self.location = types.SimpleNamespace(x=100.4, y=64.0, z=-20.2)
        self.dimension = types.SimpleNamespace(name="Overworld")

    def send_message(self, m):
        self.got.append(m)

    def send_form(self, f):
        self.forms.append(f)


END = "2099-01-01T00:00:00Z"
AGENCY = {"id": 7, "kind": "dmv", "name": "Department of Motor Vehicles", "description": "Cars", "open": True, "hours": "4 to 8 PM", "place": "Main St", "head": "Dana",
          "office": {"dim": "Overworld", "x": 1, "y": 64, "z": 2}, "balance": 5000, "waiting": 1}
MAIN = {"ok": True, "government": {"id": 1, "name": "Galaxy Government", "slogan": "", "president": "Hillel", "balance": 100000},
        "me": {"leader": True, "title": "President", "powers": ["agencies", "budget", "laws", "petitions", "taxes"]}, "agencies": [AGENCY], "taxes": {"sales": 250},
        "laws": [{"id": 3, "title": "No racing", "body": "Drive slowly.", "category": "traffic", "categoryName": "Traffic", "fine": 25000, "jail": 5, "status": "voting", "by": "Hillel", "yes": 1, "no": 0, "endsAt": END, "myVote": None}],
        "petitions": [{"id": 4, "title": "A bridge", "body": "Please", "by": "Mike", "mine": False, "status": "open", "answer": "", "signs": 1, "signed": False}],
        "notices": [{"title": "Hi", "body": "Hello"}], "requests": [{"id": 9, "service": "Inspection", "status": "approved", "number": "DMV-00009", "agency": "DMV", "answer": ""},
                                                                    {"id": 10, "service": "Permit", "status": "pending", "number": None, "agency": "DMV", "answer": ""}]}
PAGE = {"ok": True, "role": "lead", "agency": AGENCY, "services": [{"id": 5, "name": "Inspection", "about": "A check", "fee": 5000, "days": 30}],
        "requests": [{"id": 11, "service": "Inspection", "name": "Zoe", "note": "red car", "status": "pending"}], "notices": []}
sent, trips = [], []


class Biz:
    def ask(self, p, method, path, data, done, busy=True):
        if "documents" in path:
            return done(p, {"ok": True, "document": {"number": "DMV-00009", "service": "Inspection", "agency": "DMV", "name": "Zoe", "status": "valid", "issued": "2026-12-21", "expires": None}})
        done(p, PAGE if "agencies/" in path else MAIN)

    def failed(self, p, d):
        return not d.get("ok", True)

    def act(self, p, path, data, then=None):
        sent.append((path, data))


gov = G.Government(types.SimpleNamespace(business=Biz(), gps=types.SimpleNamespace(go=lambda p, t: trips.append(t))))
p = Player("Hillel")


def tap(text):
    f = p.forms[-1]
    next(cb for t, cb in f.buttons if text in t)(p)


gov.command(p, [])
ok("Galaxy Government" in p.forms[-1].title and "2.5%" in p.forms[-1].content, "the main page")
tap("Agencies")
ok(any("1 waiting" in t for t, _ in p.forms[-1].buttons), "agencies show what waits for you")
tap("Department of Motor Vehicles")
ok("Dana" in p.forms[-1].content and any("Answer requests" in t for t, _ in p.forms[-1].buttons), "the agency's page")
page = p.forms[-1]
tap("Take me there")
ok(trips and trips[0]["x"] == 1 and trips[0]["box"] is None, "GPS to the office")
tap("Inspection")
p.forms[-1].on_submit(p, json.dumps(["my car"]))
ok(sent[-1] == ("/api/government/services/5/apply", {"note": "my car"}), "asking for a paper")
p.forms.append(page)
tap("Answer requests")
tap("Zoe")
p.forms[-1].on_submit(p, json.dumps([1, "Fix the brakes"]))
ok(sent[-1] == ("/api/government/requests/11", {"action": "deny", "answer": "Fix the brakes"}), "answering a request")
p.forms.append(page)
tap("The office is here")
ok(sent[-1][1]["office"] == {"dim": "Overworld", "x": 100, "y": 64, "z": -21}, "setting the office where you stand")
gov.open(p)
tap("Laws")
laws = p.forms[-1]
tap("No racing")
ok("$250 fine and 5 min in jail" in p.forms[-1].content.replace(".00", ""), "a law's penalty")
tap("Vote no")
ok(sent[-1] == ("/api/government/laws/3/vote", {"yes": False}), "voting")
p.forms.append(laws)
tap("Write a law")
p.forms[-1].on_submit(p, json.dumps(["No PvP", "Not in towns", 1, "$1,000", "3", 0]))
ok(sent[-1][1] == {"title": "No PvP", "body": "Not in towns", "category": "safety", "fine": 100000, "jail": 3, "mode": "vote", "days": 1}, "writing a law")
n = len(sent)
gov.law_form(p)
p.forms[-1].on_submit(p, json.dumps(["No PvP", "x", 1, "lots", "3", 0]))
ok(len(sent) == n, "a fine that isn't money is refused")
gov.open(p)
tap("Petitions")
tap("A bridge")
tap("Sign it")
ok(sent[-1] == ("/api/government/petitions/4", {"action": "sign"}), "signing a petition")
gov.open(p)
tap("My papers")
ok("DMV-00009" in p.forms[-1].content, "my papers show their numbers")
tap("Withdraw: Permit")
ok(sent[-1] == ("/api/government/requests/10", {"action": "withdraw"}), "withdrawing")
gov.check_form(p)
p.forms[-1].on_submit(p, json.dumps(["dmv-00009"]))
ok("Zoe" in p.forms[-1].content, "checking a paper")
n = len(p.forms)
gov.check_form(p)
p.forms[-1].on_submit(p, json.dumps(["../../x"]))
ok(len(p.forms) == n + 1, "a wrong paper number is refused")
staff = {"people": [{"name": "Mia", "title": "Clerk", "wage": 10000}], "applications": [{"id": 31, "name": "Zoe", "job": "Inspector", "wage": 5000, "message": "I like cars", "answers": [{"q": "When do you play?", "a": "Evenings"}]}], "payday": {"total": 10000, "auto": False}}
gov.agency_page(p, dict(PAGE, staff=staff, jobs=[{"id": 21, "title": "Inspector", "wage": 5000}]))
ok(not any("Job: " in t for t, _ in p.forms[-1].buttons), "the team doesn't see Apply buttons")
tap("Team")
team = p.forms[-1]
tap("Zoe: Inspector")
ok("Evenings" in str(p.forms[-1].controls) and "I like cars" in str(p.forms[-1].controls), "an application shows its answers")
p.forms[-1].on_submit(p, json.dumps([0, "Welcome"]))
ok(sent[-1] == ("/api/government/applications/31", {"action": "approve", "answer": "Welcome"}), "hiring an applicant")
p.forms.append(team)
tap("Mia")
p.forms[-1].on_submit(p, json.dumps([0, "Senior clerk", "$120.50"]))
ok(sent[-1] == ("/api/government/agencies/7/team", {"name": "Mia", "title": "Senior clerk", "wage": 12050}), "changing a job and its pay")
p.forms.append(team)
tap("Mia")
p.forms[-1].on_submit(p, json.dumps([1, "", ""]))
ok(sent[-1] == ("/api/government/agencies/7/team/remove", {"name": "Mia"}), "letting someone go")
p.forms.append(team)
tap("Hire someone")
p.forms[-1].on_submit(p, json.dumps(["Sam", "", ""]))
ok(sent[-1] == ("/api/government/agencies/7/team", {"name": "Sam", "title": "", "wage": 0}), "hiring by gamertag")
p.forms.append(team)
tap("Pay everyone now")
ok(sent[-1] == ("/api/government/agencies/7/payday", {}), "payday")
gov.agency_page(p, dict(PAGE, role=None, jobs=[{"id": 21, "title": "Inspector", "wage": 5000, "questions": ["When do you play?"]}, {"id": 22, "title": "Clerk", "wage": 0, "applied": "pending"}]))
ok(any("You applied" in t for t, _ in p.forms[-1].buttons), "a job you applied for says so")
tap("Job: Inspector")
p.forms[-1].on_submit(p, json.dumps(["Evenings", "I like cars"]))
ok(sent[-1] == ("/api/government/jobs/21/apply", {"answers": ["Evenings"], "message": "I like cars"}), "applying for a job")
gov.create_form(p, {"dmv"})
ok("Motor vehicles (DMV)" not in p.forms[-1].controls[0][0][1], "one agency for each job")
p.forms[-1].on_submit(p, json.dumps([0, "", ""]))
ok(sent[-1][1] == {"kind": "police", "name": "Police Department"}, "opening an agency with the usual name")

gov.update({"name": "Galaxy Government", "laws": [{"id": 3, "title": "No racing", "fine": 25000}], "agencies": [{"id": 7, "name": "Department of Motor Vehicles", "kind": "dmv", "open": True}]})
gov.open_named(p, "§b§lDepartment of Motor Vehicles§r")
ok("Department of Motor Vehicles" in p.forms[-1].title, "an NPC named like an agency opens it")
gov.open_named(p, "Clerk")
ok("Galaxy Government" in p.forms[-1].title, "any other NPC opens the main page")
ok(gov.laws()[0]["title"] == "No racing", "laws for the police")

# where fees go
from endstone_galaxylink import bank as B   # noqa: E402
bank = B.Bank.__new__(B.Bank)
bank.deposits, bank.save = [], lambda: None
bank.government_income(1000, "License", "dmv", p)
ok(bank.deposits[-1]["agency"] == "dmv" and bank.deposits[-1]["company"] == "government", "a DMV fee is marked for the DMV")
op = Player("Op")
op.is_op = True
bank.government_income(1000, "License", "dmv", op)
ok(len(bank.deposits) == 1, "operators don't pay, so nothing is sent")

# the kinds are the same as on the website
js = open(os.path.join(os.path.dirname(__file__), "..", "..", "public", "js", "gov-math.js")).read()
ok(all(f'  {k}: {{ name: "{label}"' in js and (not name or f'example: "{name}"' in js) for k, label, name in G.KINDS), "agency kinds match the website")

# ---------- my ID, companies' filings and approvals ----------
CO = {"id": 9, "name": "Mike Motors", "ticker": "MOTO", "entityName": "LLC", "number": "LLC-00009", "standing": "late"}
BUSINESS = {"ok": True, "companies": [CO], "filings": [{"id": 6, "company": "Dana Foods", "ticker": "DFD", "status": "pending", "kind": "formation"}],
            "desk": {"boss": False, "waiting": [{"id": 5, "company": "Zoe Two", "ticker": "ZOO", "by": "Zoe", "kind": "formation", "entityName": "Corp.", "data": {"description": "Cakes"}}]}}
ONE = {"ok": True, "canFile": True, "company": CO, "report": {"due": "2026-12-01T00:00:00Z", "state": "late", "late": 1875, "total": 9375},
       "tax": {"due": "2027-01-01T00:00:00Z", "state": "open", "income": 300000, "costs": 50000, "profit": 250000, "tax": 7500, "late": 0, "total": 7500}}
ME = {"ok": True, "name": "Hillel", "id": {"number": "ID-ABC234", "status": "valid"},
      "record": {"license": {"number": "GS-1", "status": "suspended"}, "cars": [{"name": "Red Sedan", "plate": "ABC"}], "fines": [{"cents": 5000, "reason": "Speeding"}]}}
did = []


class Filing:
    """The website, for the company pages."""
    def found_form(self, p):
        did.append("found")

    def ask(self, p, method, path, data, done, busy=True):
        done(p, ONE if "business/" in path else BUSINESS if path.endswith("business") else ME if path.endswith("/me") else MAIN)

    def failed(self, p, d):
        return False

    def act(self, p, path, data, then=None):
        did.append((path, data))


q = Player("Hillel")
g2 = G.Government(types.SimpleNamespace(business=Filing()))


def tap(text):
    next(cb for t, cb in q.forms[-1].buttons if text in t)(q)


g2.my_id(q)
ok(all(x in q.forms[-1].content for x in ("ID-ABC234", "suspended", "Red Sedan", "Speeding")), "My ID shows the ID, license, cars and fines")
g2.open(q)
tap("My companies")
ok(any("New companies (1)" in t for t, _ in q.forms[-1].buttons), "officials see new companies waiting")
tap("New companies")
tap("Zoe Two")
q.forms[-1].on_submit(q, json.dumps([1, "Too vague"]))
ok(did[-1] == ("/api/government/filings/5", {"action": "deny", "answer": "Too vague"}), "a new company is answered")
g2.companies(q)
tap("Dana Foods")
tap("Withdraw")
ok(did[-1] == ("/api/government/filings/6", {"action": "withdraw"}), "an application can be withdrawn")
g2.companies(q)
tap("Mike Motors")
ok("late fee" in q.forms[-1].content, "a late report shows its late fee")
tap("File the report")
ok(did[-1] == ("/api/government/business/9/report", {}), "the report is filed")
tap("File the tax return")
ok("$2.5K" in q.forms[-1].content, "the tax return is filled in")
tap("File and pay")
ok(did[-1] == ("/api/government/business/9/tax", {"expect": 7500}), "the tax return is filed")
g2.companies(q)
tap("Start a company")
ok(did[-1] == "found", "starting a company opens the form")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
