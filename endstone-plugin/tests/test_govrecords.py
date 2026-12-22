"""IDs and records for the Government app (govrecords.py): what is sent to the website, the ID list that comes back, an ID made at
the DMV desk (and the money back when it can't be made), and licenses changed on the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_govrecords.py"""
import os
import sys
import types

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


form_mod = types.ModuleType("endstone.form")
form_mod.ActionForm = form_mod.ModalForm = object
form_mod.Dropdown = form_mod.TextInput = form_mod.Toggle = lambda *a, **k: None
sys.modules.update({"endstone": types.ModuleType("endstone"), "endstone.form": form_mod})
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")]
sys.modules["endstone_galaxylink"] = pkg
online = {}
safety = types.ModuleType("endstone_galaxylink.safety")
safety.alive = lambda plugin, uid: online.get(uid)
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import govrecords as R   # noqa: E402


class Now:
    """Runs the background work straight away."""
    def __init__(self, target, daemon=None):
        self.start = target


R.threading = types.SimpleNamespace(Thread=Now)


class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.unique_id, self.got = name, xuid, "u" + xuid, []
        online[self.unique_id] = self

    def send_message(self, m):
        self.got.append(m)


class Eco:
    def __init__(self):
        self.bal = {}

    def charge(self, p, c):
        if self.bal.get(p.xuid, 0) < c:
            return False
        self.bal[p.xuid] -= c
        return True

    def credit(self, p, c):
        self.add(p.xuid, p.name, c)

    def add(self, x, name, c):
        self.bal[x] = self.bal.get(x, 0) + c


calls, answers, income, changed = [], {}, [], []


def request(path, body=None):
    calls.append((path, body))
    if isinstance(answers[path], Exception):
        raise answers[path]
    return 200, answers[path]


CAR = {"xuid": "1", "color": 1, "model": 1, "plate": "ABC 123", "bought": 5, "broken": False}
cars = types.SimpleNamespace(licenses={"1": {"name": "Alex", "number": "GS-1", "status": "valid", "issued": 1.5}}, cars={3: CAR})
cars.license = lambda x: cars.licenses.get(x)
cars.mine = lambda x: [i for i, c in cars.cars.items() if c["xuid"] == x]
cars.policy = lambda c: (None, {})
cars.set_license = lambda sender, name, action: changed.append((sender.name, name, action))
cars.dmv_income = lambda p, cents, what: income.append((p.name, cents, what))
FINE = {"id": 5, "cents": 5000, "reason": "Speeding", "status": "open"}
store = types.SimpleNamespace(db=types.SimpleNamespace(execute=lambda q: types.SimpleNamespace(fetchall=lambda: [("2",)])), wanted=lambda: {},
                              record=lambda x: {"owed": 0, "fines": 0, "arrests": 0}, open_fines=lambda x: [FINE] if x == "2" else [])
plugin = types.SimpleNamespace(cars=cars, school=types.SimpleNamespace(rows={}, license_names=lambda x: []), police=types.SimpleNamespace(store=store),
                               economy=Eco(), _request=request, npcs=types.SimpleNamespace(npcs={}),
                               server=types.SimpleNamespace(scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0: fn())))
rec = R.Records(plugin)
alex, zoe = Player("Alex", "1"), Player("Zoe", "4")
SYNC, MAKE = "/api/plugin/gov/records", "/api/plugin/gov/id"

# ---------- the sync ----------
ok(not rec.needs_id("4"), "no ID is asked for before the website's list is here")
answers[SYNC] = {"ok": True, "actions": [{"id": 7, "xuid": "1", "action": "suspend", "by": "Dana"}], "idsMark": "1:5", "ids": {"1": "ID-AAA222"}}
rec.tick()
body = calls[-1][1]
ok([p["xuid"] for p in body["players"]] == ["1", "2"] and body["players"][0]["data"]["cars"][0]["plate"] == "ABC 123", "the first call sends everyone with a record")
ok(body["idDesk"] is False and body["idsMark"] == "", "it says there's no DMV desk yet")
ok(changed == [("Dana", "Alex", "suspend")] and rec.number("1") == "ID-AAA222", "a license change is carried out and the IDs are kept")
ok(not rec.needs_id("4"), "no DMV desk: an ID isn't needed")
plugin.npcs.npcs[1] = {"actions": ["dmv"]}
ok(rec.needs_id("4") and not rec.needs_id("1"), "with a desk, only players without an ID need one")
answers[SYNC] = {"ok": True, "actions": [], "idsMark": "1:5"}
rec.last = 0
rec.tick()
body = calls[-1][1]
ok(body["players"] == [] and body["done"] == [7] and body["idDesk"] is True and body["idsMark"] == "1:5", "the next call only sends what changed")
ok(rec.number("1") == "ID-AAA222" and rec.done == [], "the same mark keeps the list")

# ---------- an ID at the desk ----------
n = len(calls)
rec.make_id(zoe)
ok(len(calls) == n and "costs" in zoe.got[-1], "no money, no ID")
plugin.economy.bal["4"] = 10_000
answers[MAKE] = OSError("down")
rec.make_id(zoe)
ok(plugin.economy.bal["4"] == 10_000 and rec.number("4") is None and "money back" in zoe.got[-1], "the website is down: the money comes back")
answers[MAKE] = {"ok": False, "error": "Your ID was cancelled."}
rec.make_id(zoe)
ok(plugin.economy.bal["4"] == 10_000 and "cancelled" in zoe.got[-1], "a cancelled ID isn't made again")
opened = []
answers[MAKE] = {"ok": True, "number": "ID-ZZZ999", "fresh": True}
rec.make_id(zoe, opened.append)
ok(plugin.economy.bal["4"] == 10_000 - R.ID_FEE and rec.number("4") == "ID-ZZZ999" and opened == [zoe] and income == [("Zoe", R.ID_FEE, "ID card")],
   "an ID is made and paid, and the fee goes to the DMV")
ok(calls[-1][1] == {"xuid": "4", "name": "Zoe"}, "only the gamertag and the player's number are sent")
rec.make_id(zoe)
ok(plugin.economy.bal["4"] == 10_000 - R.ID_FEE, "a second one isn't sold")
rec.ids = {}
answers[MAKE] = {"ok": True, "number": "ID-ZZZ999", "fresh": False}
rec.make_id(zoe)
ok(plugin.economy.bal["4"] == 10_000 - R.ID_FEE and rec.number("4") == "ID-ZZZ999", "someone who already had one gets their money back")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
