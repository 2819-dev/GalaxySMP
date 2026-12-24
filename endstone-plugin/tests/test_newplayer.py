"""First Steps: the guided start (hello, rules, ID, job, bank, home, rewards once, skipping, the bar).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_newplayer.py"""
import os
import sqlite3
import sys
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
    def __init__(self, title="", content="", **k):
        self.title, self.content, self.buttons, self.on_close = title, content, [], None
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, icon, on_click))
form_mod.ActionForm = form_mod.ModalForm = Form
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: a)
sys.modules["endstone.form"] = form_mod
boss_mod = types.ModuleType("endstone.boss")
boss_mod.BarColor = types.SimpleNamespace(BLUE=1)
boss_mod.BarStyle = types.SimpleNamespace(SOLID=1)
sys.modules["endstone.boss"] = boss_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import money
from endstone_galaxylink import newplayer as N

given = []
money.give = lambda p, what: given.append(what)
money.make_stacks = lambda item, n: (item, n)
NS = types.SimpleNamespace

class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.unique_id, self.is_op, self.is_valid = name, xuid, f"u{xuid}", False, True
        self.location, self.dimension = NS(x=0.0, y=64.0, z=0.0, yaw=0.0), NS(name="Overworld")
        self.forms, self.msgs = [], []
    def send_form(self, f): self.forms.append(f)
    def send_message(self, m): self.msgs.append(m)
    def send_toast(self, *a): pass
    def play_sound(self, *a): pass

class Bar:
    def __init__(self, title): self.title, self.progress, self.players = title, 0, []
    def add_player(self, p): self.players.append(p)
    def remove_player(self, p): self.players.remove(p)

class World:
    """The plugin with stand-ins for the modules First Steps talks to."""
    def __init__(self):
        self.bal, self.cfg, self.bars, self.went, self.opened, self.queue = {}, {}, [], [], [], []
        db = sqlite3.connect(":memory:")
        self.economy = NS(db=db, get_config=self.cfg.get, credit=lambda p, c: self.bal.__setitem__(p.xuid, self.bal.get(p.xuid, 0) + c),
                          balance_text=lambda p: "$1,250")
        self.ids, self.free, self.owned, self.home_names, self.linked, self.waiting = {}, {}, [], [], set(), set()
        self.logger = NS(warning=lambda m: self.opened.append(("warning", m)))
        self.online = []
        self.server = NS(online_players=self.online, get_player=lambda u: next((p for p in self.online if p.unique_id == u), None),
                         scheduler=NS(run_task=lambda pl, fn, delay=0: self.queue.append(fn)), create_boss_bar=self.make_bar)
        self.progress = NS(touch=lambda p: None, quests_menu=lambda p: None)
        self.govrecords = NS(number=lambda x: self.ids.get(x), make_id=lambda p, then=None: self.ids.__setitem__(p.xuid, "A1"))
        self.jobs = NS(data={}, info=lambda p: (lambda i: i if i and i.get("job") else None)(self.jobs.data.get(p.xuid)), menu=lambda p: self.opened.append("jobs"))
        self.bank = NS(cards={}, places={}, command=lambda p: self.opened.append("bank"))
        self.plots = NS(plots=self.free, owned=lambda x: self.owned, roommate_of=lambda x: [], room=lambda p, s: True, label=lambda p: "Plot 7",
                        at_player=lambda p: self.here, ensure_tool=lambda p: None, try_claim=lambda p, b: self.opened.append(("claim", b.x, b.z)))
        self.here = None
        self.teleports = NS(homes=lambda p: self.home_names, set_home=lambda p, a: self.home_names.append("home"), spawn=lambda p: None)
        self.gps = NS(go=lambda p, pl: self.went.append(pl), spot_place=lambda label, s: {"label": label, "dim": s["dim"], "x": s["x"], "y": s["y"], "z": s["z"], "box": None},
                      plot_place=lambda p: {"label": "Plot 7", "dim": p["dim"], "x": p["x1"], "y": 64, "z": p["z1"], "box": p})
        self.npcs = NS(npcs={})
        self.social = NS(linked=lambda p: p.xuid in self.linked)
        self.welcome = NS(waiting=lambda p: p.xuid in self.waiting, in_minigame=lambda p: False, open_link=lambda p: self.opened.append("link"))
        self.police = NS(busy=lambda p: False)
        self.cars = NS(at_dmv=lambda p: False, id_page=None, celebrate=lambda *a: None)
        self.help = NS(data={"rules": [{"title": "1. Respect", "items": ["**No bullying or harassment.** This includes..."]}]})
        self.phone = NS(has_phone=lambda p: False, make_item=lambda: "phone", give=lambda p: given.append("phone"))
        self.business = self.minigames = NS(open=None)
        self.school = self.towns = NS()
    def make_bar(self, title, *a):
        self.bars.append(Bar(title))
        return self.bars[-1]
    def run(self):
        while self.queue:
            self.queue.pop(0)()

def press(p, text):
    b = next(b for b in p.forms[-1].buttons if text in b[0])
    b[2](p)
def labels(p):
    return " | ".join(b[0] for b in p.forms[-1].buttons)

w = World()
a, b = Player("Ava", "1"), Player("Ben", "2")
w.online += [a, b]
n = N.NewPlayer(w)

# ---------- the first join ----------
n.begin(a)
w.run()
ok(given == ["phone"], "a new player gets a phone")
ok("Welcome to GalaxySMP" in a.forms[-1].title, "then the hello")
n.tick()
ok(not w.bars, "no bar before the rules")
a.forms[-1].on_close(a); w.run()
ok(len(a.forms) == 2, "the hello comes back when something else closed it")
press(a, "Let's go")
ok("No bullying or harassment" in a.forms[-1].content and "This includes" not in a.forms[-1].content, "the rules, in short")
press(a, "I'll follow")
ok("First Steps" in a.forms[-1].title and all(t in labels(a) for t in ("Get your ID", "first job", "bank account", "Find a home")), "then the four steps")
ok(a.forms[-1].buttons[0][0].count("Do this next") == 1, "the next one is on top")
n.begin(a)
ok(len(given) == 1, "starting twice gives nothing twice")
n.tick()
ok(len(w.bars) == 1 and "Get your ID card" in w.bars[0].title, "the bar shows the next step")
w.waiting.add("1"); n.tick()
ok(w.bars[0].players == [], "no bar on the Main Menu")
w.waiting.clear()

# ---------- ID ----------
n.step(a, "id")
ok("Get my ID" in labels(a), "no DMV yet: the ID is made on the page")
w.npcs.npcs[1] = {"name": "DMV", "actions": ["dmv"], "dim": "Overworld", "x": 900, "y": 64, "z": 0}
w.npcs.npcs[2] = {"name": "DMV", "actions": ["dmv"], "dim": "Overworld", "x": 40, "y": 64, "z": 0}
n.step(a, "id")
press(a, "Take me to the DMV")
ok(w.went[-1]["x"] == 40 and "ID" in w.went[-1]["hint"], "GPS goes to the closest DMV and says what to do there")
ok("spawn" not in labels(a), "a DMV nearby: no trip to spawn offered")
w.cfg["spawn"] = {"x": 0}
a.location.x = 5000.0; n.step(a, "id")
ok("Go to spawn first" in labels(a), "far away: spawn is offered")
a.location.x = 0.0
w.govrecords.make_id(a)
n.tick()
ok(w.bal["1"] == N.STEP_PAY and "id" in n.record("1")["done"], "the ID step finishes by itself and pays")
n.tick()
ok(w.bal["1"] == N.STEP_PAY, "only once")
w.run()
ok("first job" in a.forms[-1].title, "the next step opens")

# ---------- job ----------
press(a, "See the jobs")
ok(w.opened[-1] == "jobs", "the job list opens")
w.jobs.data["1"] = {"job": "fisher", "xp": 0}
n.tick(); n.tick()
ok(given[1:] == [("minecraft:fishing_rod", 1)], "a Fisher gets a rod, once")
ok("job" not in n.record("1")["done"], "having a job isn't enough")
w.jobs.data["1"]["xp"] = 3
forms = len(a.forms)
n.tick(); w.run()
ok("job" in n.record("1")["done"] and len(a.forms) == forms, "the first pay finishes it, without a page in the way")

# ---------- bank ----------
n.step(a, "bank")
press(a, "Link my account")
ok(w.opened[-1] == "link", "not linked: link first")
w.linked.add("1")
n.step(a, "bank"); press(a, "Open the bank")
ok(w.opened[-1] == "bank", "no ATM yet: the bank opens")
w.bank.places["Overworld:10:64:-3"] = {"kind": "atm"}
n.step(a, "bank"); press(a, "Take me to the ATM")
ok((w.went[-1]["x"], w.went[-1]["z"]) == (10, -3), "GPS goes to the ATM")
n.did(b, "bank")
ok(n.record("2") is None, "a deposit by someone who never started changes nothing")
n.did(a, "bank")
ok("bank" in n.record("1")["done"], "a deposit finishes the bank step")

# ---------- home ----------
base = {"kind": "plot", "owner": None, "status": "ready", "dim": "Overworld"}
w.free.update({1: {**base, "x1": 100, "z1": 0, "claim": "pro"}, 2: {**base, "x1": 200, "z1": 0}, 3: {**base, "x1": 120, "z1": 0, "shop": True},
               4: {**base, "x1": 60, "z1": 0, "apt": True, "rent": 2000}, 5: {**base, "x1": 90, "z1": 0, "owner": "9"}})
n.step(a, "home")
press(a, "Take me to a free plot")
ok(w.went[-1]["x"] == 200, "the closest plot that's free for everyone")
ok("$20 a day" in labels(a), "apartments show their rent")
w.here = w.free[2]
n.step(a, "home"); press(a, "Claim Plot 7")
ok(w.opened[-1] == ("claim", 0, 0), "standing in it: claim it from the page")
n.step(a, "home"); press(a, "Live right here")
n.tick()
ok(n.record("1")["finished"] and w.bal["1"] == 4 * N.STEP_PAY + N.BONUS, "all four done: the bonus, once")
ok(any("Ava" in m for m in b.msgs) and not any("settled in on" in m for m in a.msgs), "the others are told")
ok(w.bars[-1].players == [], "the bar goes away")
w.run()
ok("What's next" in a.forms[-1].title, "and ideas for what's next")
n.on_quit(a)
ok(not n.active(a) and n.summary("1") == {"done": list(N.ORDER), "total": 4, "finished": True}, "saved for the next time, and for the website")

# ---------- someone who was already here ----------
w.ids["2"] = "B2"
n.open(b)
ok(set(n.record("2")["done"]) == {"id", "home"} and not n.record("2")["paid"], "what they already did is ticked")
for k in ("job", "bank"):
    n.skip(b, k)
ok(n.record("2")["finished"] and w.bal.get("2") is None, "no rewards, and skipping works")

# ---------- skipping as a new player ----------
c = Player("Cam", "3")
w.home_names = []
w.online.append(c)
n.begin(c); n.rules(c); n.agreed(c)
for k in N.ORDER:
    n.skip(c, k)
ok(n.record("3")["finished"] and w.bal.get("3") is None, "skipping everything pays nothing")
ok(not any(x[0] == "warning" for x in w.opened if isinstance(x, tuple)), "no warnings")

print("\n" + (f"{fails} FAILED" if fails else "ALL PASS"))
sys.exit(1 if fails else 0)
