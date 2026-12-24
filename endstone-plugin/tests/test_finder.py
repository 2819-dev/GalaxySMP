"""Search in the GalaxySMP Menu (finder.py): matching, what players can see, and opening a result."""
import json
import types

import endstone.form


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
endstone.form.Dropdown = lambda *a, **k: ("dropdown", a)
endstone.form.TextInput = lambda *a, **k: ("input", a)

from endstone_galaxylink import finder  # noqa: E402
from endstone_galaxylink.finder import FEATURES, MENU_ONLY, Finder, search, score  # noqa: E402


def names(hits):
    return [h[0] for h in hits]


# matching
assert names(search("bank"))[0] == "bank"
assert "car" in names(search("car"))[:2] and "dmv" in names(search("car"))
assert names(search("fish"))[0] == "fishing"
assert "jobs" in names(search("job"))[:2]
assert "homes" in names(search("home"))[:2]
assert search("") == [] and search("zzzzqq") == []
assert score(FEATURES[0], "spawn") > score(FEATURES[0], "spa") > 0
assert names(search("farm"))[0] == "farmers"
assert "support" in names(search("help"))
assert names(search("Bank!"))[0] == "bank"          # punctuation and case don't matter

# every feature has 7 parts, a known group and a texture
for f in FEATURES:
    assert len(f) == 7 and f[6] in finder.GROUPS and f[5].startswith("textures/ui/"), f
assert all(m in [f[0] for f in FEATURES] for m in MENU_ONLY - {"delhome"})   # deleting a home is in My homes


class FakePlayer:
    def __init__(self, op=False):
        self.is_op = op
        self.unique_id = "u1"
        self.name = "Steve"
        self.forms = []
        self.said = []

    def has_permission(self, perm):
        return self.is_op or not perm.endswith(("mod", "ranks", "baltop", "quests"))

    def send_form(self, f):
        self.forms.append(f)

    def send_message(self, m):
        self.said.append(m)


class FakePlugin:
    def __init__(self):
        self.ran = []
        self.commands = {f[0]: {"permissions": [f"galaxylink.command.{f[0]}"]} for f in FEATURES}
        self.logger = types.SimpleNamespace(warning=lambda *a: None)
        self.server = types.SimpleNamespace(online_players=[])

    def on_command(self, sender, command, args):
        self.ran.append((command.name, list(args)))
        return True


plug = FakePlugin()
fd = Finder(plug)
pl = FakePlayer()
seen = [f[0] for f in fd.features(pl)]
assert "mod" not in seen and "ranks" not in seen       # staff tools only for staff
assert "baltop" in seen and "quests" in seen            # menu-only commands open for everyone
assert "@firststeps" not in seen                         # only once the First Steps guide exists
plug.newplayer = types.SimpleNamespace(open=lambda p: plug.ran.append(("firststeps", [])))
assert "@firststeps" in [f[0] for f in fd.features(pl)]
assert "mod" in [f[0] for f in fd.features(FakePlayer(op=True))]

# opening: runs the command handler; things that need a name ask first
bank = next(f for f in FEATURES if f[0] == "bank")
fd.run(pl, bank)
assert plug.ran[-1] == ("bank", [])
pay = next(f for f in FEATURES if f[0] == "pay")
fd.run(pl, pay)
assert pl.said and "Nobody else" in pl.said[-1]          # nobody online to pay
plug.server.online_players = [types.SimpleNamespace(name="Alex", unique_id="u2")]
fd.run(pl, pay)
form = pl.forms[-1]
form.on_submit(pl, json.dumps([0, "2.5k"]))
assert plug.ran[-1] == ("pay", ["Alex", "2.5k"])
fd.run(pl, next(f for f in fd.features(pl) if f[0] == "@firststeps"))
assert plug.ran[-1] == ("firststeps", [])

# the menus build without errors
fd.open(pl)
fd.results(pl, "bank")
fd.group(pl, "Money and work")
fd.ask(pl)
pl.forms[-1].on_submit(pl, json.dumps(["car"]))
res = pl.forms[-1]
assert "car" in res.buttons[0][0].lower()
res.buttons[0][2](pl)                                     # tapping a result opens it
assert plug.ran[-1][0] in ("car", "dmv")
# opened from the Main Menu: leave the menu first
left = []
fd.open(pl, back=lambda p: None, before=lambda p: left.append(1))
import endstone_galaxylink.safety as safety  # noqa: E402
safety_later = []
finder_later = lambda plugin, p, fn, d: (safety_later.append(d), fn(p))
safety.later = finder_later
fd.pick(pl, bank)
assert left == [1] and plug.ran[-1] == ("bank", []) and safety_later == [2]
print("finder OK")
