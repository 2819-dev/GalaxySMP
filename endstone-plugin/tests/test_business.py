"""The in-game Business menu (/business) with a stand-in website, so a typo can't hide until a player taps a button.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_business.py"""
import json
import re
import types

import endstone.form

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


plain = lambda s: re.sub("§.", "", s or "")  # noqa: E731


class Form:
    def __init__(s, title="", content="", controls=None, submit_button=None, on_submit=None, on_close=None):
        s.title, s.content, s.buttons, s.controls, s.on_submit, s.on_close = title, content, [], controls or [], on_submit, on_close

    def add_button(s, text, icon=None, on_click=None):
        s.buttons.append((text, icon, on_click))
        return s

    def add_label(s, text):
        s.__dict__.setdefault('labels', []).append(text)
        return s

    add_header = add_label


endstone.form.ActionForm = Form
endstone.form.ModalForm = Form
import endstone_galaxylink.business as B  # noqa: E402
B.ActionForm = B.ModalForm = Form


class Thread:   # runs the website call straight away
    def __init__(s, target, daemon=True):
        s.target = target

    def start(s):
        s.target()


B.threading = types.SimpleNamespace(Thread=Thread)


class Player:
    def __init__(s):
        s.name, s.xuid, s.unique_id, s.forms, s.sent = "Alex", "1", "u1", [], []

    def send_form(s, f): s.forms.append(f)
    def send_message(s, m): s.sent.append(m)

    @property
    def last(s): return s.forms[-1]


me = Player()
B.alive = lambda plugin, uid: me

COMPANY = {"id": 7, "name": "Diamond Diggers", "ticker": "DIGS", "kind": "company", "owner": "Alex", "price": 250, "change24": 0.05,
           "marketCap": 250000, "role": "founder", "held": {"shares": 600, "value": 140000}, "todo": {"applications": 1, "payday": True},
           "visibility": "private", "maxBuy": 50}
OTHER = {"id": 9, "name": "Bread Co", "ticker": "BRED", "kind": "shop", "owner": "Zed", "price": 100, "change24": -0.02, "marketCap": 100000,
         "role": None, "invited": True, "maxBuy": 80}
calls = []
answers = {
    ("GET", "/api/stocks"): {"ok": True, "me": {"balance": 500000}, "portfolio": {"positions": 1, "value": 140000, "pnl": 2000},
                             "companies": [COMPANY, OTHER], "rules": {"maxCompanies": 3, "companies": 1}},
    ("GET", "/api/stocks/7/business"): {"ok": True, "jobs": [], "applications": [{"id": 3, "name": "Bo", "job": "Miner", "message": "hi"}],
                                        "team": [{"name": "Cy", "title": "Cashier"}], "founder": "Alex", "canApply": False},
    ("GET", "/api/stocks/9/business"): {"ok": True, "jobs": [{"id": 4, "title": "Baker", "wage": 20000, "description": "Bake", "applied": None}],
                                        "applications": [], "team": [], "founder": "Zed", "canApply": True},
    ("GET", "/api/stocks/7/manage"): {"ok": True, "isFounder": True, "limits": {"employees": 10},
                                      "employees": [{"name": "Cy", "title": "Cashier", "wage": 25000}]},
}


def request(path, body):
    calls.append(body)
    key = (body["method"], body["path"])
    if key in answers:
        return 200, answers[key]
    if body["method"] == "POST":
        return 200, {"ok": True, "message": "Done: " + body["path"]}
    return 404, {"ok": False, "error": "Not found."}


plugin = types.SimpleNamespace(_request=request, server=types.SimpleNamespace(scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0: fn())))
biz = B.Business(plugin)

biz.command(me, [])
f = me.last
texts = " | ".join(plain(x) for x in getattr(f, "labels", []))
ok(plain(f.title) == "Companies" and "$5K" in texts, "/business opens with your balance")
labels = [plain(b[0]) for b in f.buttons]
ok(any("Diamond Diggers (DIGS)" in x and "payday ready" in x and "1 applicant" in x for x in labels), "your company shows what needs you")
ok(any(x.startswith("+ Start a company") and "1 of 3" in x for x in labels), "start a business shows the slots")
ok(any(x.startswith("Invites") and "1 company" in x for x in labels) and "Browse" in labels and labels[-1] in ("Browse", "Logos", "Build"), "browse (with invites) and the tab bar")
ok(calls[-1]["uuid"] == "u1" and calls[-1]["path"] == "/api/stocks", "asks the website for this player")

next(b for b in f.buttons if plain(b[0]).startswith("Diamond Diggers"))[2](me)    # Diamond Diggers
f = me.last
labels = [plain(b[0]) for b in f.buttons]
ok(plain(f.title) == "Diamond Diggers (DIGS)" and "Founder" in plain(f.content) and "600" in plain(f.content), "company page: role and shares")
ok(any(x.startswith("Team") for x in labels) and any(x.startswith("Pay wages") for x in labels) and any(x.startswith("Applications (1)") for x in labels),
   "founder sees Team, Pay wages and Applications")
ok(any(x.startswith("Invite a player") for x in labels) and any(x.startswith("Sell shares") for x in labels) and labels[-1] == "Back", "private: invite; sell; Back")

company = f
next(b for b in f.buttons if plain(b[0]).startswith("Pay wages"))[2](me)
ok("Cy" in plain(me.last.content) and "$250" in plain(me.last.content), "pay wages lists who gets what")
me.last.buttons[0][2](me)
ok(calls[-3]["path"] == "/api/stocks/7/payroll" and any("Done: /api/stocks/7/payroll" in m for m in me.sent), "paying runs the website's payroll and says so")

next(b for b in company.buttons if plain(b[0]).startswith("Applications"))[2](me)
me.last.buttons[0][2](me)          # Bo
me.last.buttons[0][2](me)          # Hire
hire = next(c for c in calls if c["path"] == "/api/stocks/7/applications/decide")
ok(hire["data"] == {"id": 3, "accept": True}, "hiring an applicant")

next(b for b in company.buttons if plain(b[0]).startswith("Team"))[2](me)
team = me.last
ok(plain(team.buttons[0][0]).startswith("Hire a player") and "Cy" in plain(team.buttons[1][0]), "team page: hire and employees")
team.buttons[0][2](me)
me.last.on_submit(me, json.dumps(["Dee", "Miner", "1.5k"]))
emp = [c for c in calls if c["path"] == "/api/stocks/7/employees"][-1]
ok(emp["data"] == {"name": "Dee", "title": "Miner", "wage": 150000}, "hire a player with a wage like 1.5k")
team.buttons[1][2](me)            # Cy
me.last.buttons[1][2](me)         # Let them go
me.last.buttons[0][2](me)         # yes
ok([c for c in calls if c["path"] == "/api/stocks/7/employees/remove"][-1]["data"] == {"name": "Cy"}, "letting someone go asks first, then removes them")

next(b for b in company.buttons if plain(b[0]).startswith("Sell shares"))[2](me)
n = len(calls)
me.last.on_submit(me, json.dumps(["999"]))
ok(len(calls) == n and "1 to 600" in me.sent[-1], "selling more than you have is stopped in game")
me.last.on_submit(me, json.dumps(["10"]))
ok([c for c in calls if c["path"] == "/api/stocks/7/sell"][-1]["data"] == {"shares": 10}, "selling 10 shares")

# browsing someone else's company: jobs
biz.open(me)
next(b for b in me.last.buttons if plain(b[0]).startswith("Browse"))[2](me)
ok("Invited you" in plain(me.last.buttons[0][0]), "browse puts invites first")
me.last.buttons[0][2](me)
labels = [plain(b[0]) for b in me.last.buttons]
ok(any(x.startswith("Jobs (1)") for x in labels) and not any(x.startswith("Team") for x in labels), "a visitor sees jobs, not the team tools")
next(b for b in me.last.buttons if plain(b[0]).startswith("Jobs"))[2](me)
me.last.buttons[0][2](me)
me.last.on_submit(me, json.dumps(["I bake"]))
ok([c for c in calls if c["path"] == "/api/stocks/9/jobs/apply"][-1]["data"] == {"id": 4, "message": "I bake"}, "applying for a job")

# starting a company
biz.found_form(me)
n = len(calls)
me.last.on_submit(me, json.dumps([0, "Ok", "AB", 0, 0, "1k", 0, ""]))
ok(len(calls) == n and "3 characters" in me.sent[-1], "a short name is caught before asking the website")
me.last.on_submit(me, json.dumps([1, "Glass Works", "glass", 1, 2, "2k", 1, "Windows"]))
conf = me.last
ok("$2.5K" in plain(conf.content) and "$500" in plain(conf.content) and "held until" in plain(conf.content), "an LLC: the confirm page adds the $500 filing fee and says it waits")
conf.buttons[0][2](me)
found = [c for c in calls if c["path"] == "/api/stocks" and c["method"] == "POST"][-1]["data"]
ok(found == {"entity": "llc", "name": "Glass Works", "ticker": "GLASS", "kind": "shop", "industry": "farming", "seed": 200000, "visibility": "private", "description": "Windows"},
   "starting a company sends what was typed")

# errors from the website are shown
answers[("GET", "/api/stocks")] = {"ok": False, "error": "Link your account first."}
biz.open(me)
ok("Link account" in me.forms[-1].title, "not linked: a page that says how to link, not a closed phone")
answers[("GET", "/api/stocks")] = {"ok": False, "error": "That company is closed."}
biz.open(me)
ok(me.sent[-1] == "§cThat company is closed.", "other website errors are shown in chat")

print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
