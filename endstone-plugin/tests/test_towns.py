"""Player towns in game: who can build on a plot shared with a town, sharing stopping when the owner leaves,
/town and the town chat both ways, with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_towns.py"""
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
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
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
class Action:
    RIGHT_CLICK_BLOCK, RIGHT_CLICK_AIR, LEFT_CLICK_BLOCK = 1, 2, 3
ev = types.ModuleType("endstone.event")
ev.PlayerInteractEvent = types.SimpleNamespace(Action=Action)
sys.modules["endstone.event"] = ev
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import towns as TW
from endstone_galaxylink import plots as PL
import types as _t


class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.is_op, self.got, self.forms = name, xuid, op, [], []
    def send_message(self, m):
        self.got.append(m)
    def send_form(self, f):
        self.forms.append(f)


class Eco:
    def __init__(self):
        self.cfg = {}
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = v


class Voice:
    ws = True
    def __init__(self):
        self.sent = []
    def send_json(self, m):
        self.sent.append(m)


alice, bob, cara, dan = Player("Alice", "x1"), Player("Bob", "x2"), Player("Cara", "x3"), Player("Dan", "x4")
plugin = _t.SimpleNamespace(economy=Eco(), _voice=Voice(), teams=None, moderation=None, chatfilter=None,
                            server=_t.SimpleNamespace(online_players=[alice, bob, cara, dan]))
saved = []
plot = {"id": 7, "kind": "plot", "owner": "x1", "owner_name": "Alice", "members": {}, "x1": 0, "x2": 15, "z1": 0, "z2": 15, "dim": "Overworld", "y0": 64}
fake_plots = _t.SimpleNamespace(plots={7: plot}, save=lambda pid: saved.append(pid), label=lambda p: "Plot 7",
                                _owns=lambda p, pid: str(p.xuid) == plot["owner"], manage=lambda p, pid: None)
plugin.plots = fake_plots
towns = TW.Towns(plugin)
plugin.towns = towns
towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": ["x2"]},
                        {"id": 2, "name": "Pine Hill", "mayor": "x3", "members": ["x3"], "officials": []}]})
ok(towns.town_of("x2")["name"] == "Maple Harbor" and towns.town_of("x4") is None, "towns load from the website message")
ok(plugin.economy.cfg["towns_cache"]["towns"][0]["id"] == 1, "towns are cached for restarts")
ok(towns.role_word(towns.town_of("x1"), "x1") == "Mayor" and towns.role_word(towns.town_of("x2"), "x2") == "Government official", "roles")

role = lambda p: PL.Plots.role(_t.SimpleNamespace(plugin=plugin), p, plot)
ok(role(bob) is None, "an unshared plot: townsfolk can't build")
towns.share_menu(alice, 7)
form = alice.forms[-1]
form.buttons[0][1](alice)
ok(plot["town"] == 1 and plugin._voice.sent[-1]["type"] == "town_plot" and plugin._voice.sent[-1]["townId"] == 1, "sharing a plot tells the website")
ok(role(bob) == "builder", "a citizen can build on a plot shared with their town")
ok(role(cara) is None and role(dan) is None, "people of another town, or no town, can't")
towns.share_menu(cara, 7)
ok(len(cara.forms) == 0, "only the owner can share a plot")

towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x2", "members": ["x2"], "officials": []}]})
ok(plot["town"] is None and plugin._voice.sent[-1]["townId"] is None, "the owner left the town: sharing stops and the website is told")
ok(role(bob) is None, "...and the town can't build there any more")

towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": []}]})
plot["town"] = 1
plot["owner"] = "x9"   # sold to someone outside the town before the next update
ok(role(bob) is None, "a shared plot that changed owner doesn't let the old town build")
plot["owner"] = "x1"

bob.got.clear(); alice.got.clear(); cara.got.clear()
towns.command(bob, ["hello", "town"])
ok(any("hello town" in m for m in alice.got) and not cara.got, "/town <message> reaches the town's people only")
ok(plugin._voice.sent[-1] == {"type": "towntalk", "townId": 1, "xuid": "x2", "name": "Bob", "text": "hello town"}, "...and goes to the website")
towns.from_website({"townId": 1, "name": "Web", "text": "hi from the site"})
ok(any("hi from the site" in m and "(web)" in m for m in bob.got), "website messages show in game")
dan.got.clear()
towns.command(dan, [])
ok("not in a town" in dan.got[-1], "/town without a town explains where to find one")
towns.command(alice, [])
ok("Maple Harbor" in alice.got[-1] and "1 shared plot" in alice.got[-1], "/town shows the town and its shared plots")

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
