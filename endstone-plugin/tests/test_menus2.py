"""Opens the plot, crate and cosmetics menus with stand-ins (a typo in a button line can't hide until a player taps it).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_menus2.py"""
import re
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
        return s

    add_header = add_label

endstone.form.ActionForm = Form
import endstone_galaxylink.plots as PL, endstone_galaxylink.crates as CR, endstone_galaxylink.cosmetics as CO, endstone_galaxylink.pvp as PV
for m in (PL, CR, CO, PV):
    m.ActionForm = Form

class Player:
    def __init__(s, name="Alex", xuid="1"):
        s.name, s.xuid, s.unique_id, s.is_op, s.forms, s.sent = name, xuid, "u" + xuid, False, [], []
    def send_form(s, f): s.forms.append(f)
    def send_message(s, m): s.sent.append(m)
    @property
    def last(s): return s.forms[-1]
me = Player()

# plots
plot = {"id": "p1", "owner": "1", "x1": 0, "x2": 15, "z1": 0, "z2": 15, "y0": 64, "top": 100, "dim": "Overworld", "status": "ready",
        "members": {"2": {"name": "Bob", "role": "builder"}}, "shop": True}
fake = types.SimpleNamespace(plots={"p1": plot}, highlight=set(), label=lambda p: "Plot 1", plugin=types.SimpleNamespace(),
                             owned=lambda x, shop=None: [plot], save=lambda pid: None)
fake._owns = lambda p, pid: PL.Plots._owns(fake, p, pid)
fake.manage = lambda p, pid: PL.Plots.manage(fake, p, pid)
fake.members_menu = lambda p, pid: PL.Plots.members_menu(fake, p, pid)
PL.Plots.manage(fake, me, "p1")
f = me.last
ok(plain(f.title) == "Plot Manager" and "Size" in plain(f.content) and "Bob" in plain(f.content), "plot manager page")
ok(any("Shop name" in plain(b[0]) for b in f.buttons) and plain(f.buttons[-1][0]) == "Close", "plot manager: shop button and Close")
PL.Plots.members_menu(fake, me, "p1")
f = me.last
ok(plain(f.title) == "Members" and "Bob" in plain(f.buttons[1][0]) and plain(f.buttons[-1][0]) == "Back", "members page")
PL.Plots.member_form(fake, me, "p1", "2")
f = me.last
ok(plain(f.title) == "Bob" and "Make Visitor" in plain(f.buttons[0][0]), "member page offers the other role")
PL.Plots.confirm_unclaim(fake, me, "p1")
ok("Unclaim" in plain(me.last.title) and len(me.last.buttons) == 2, "unclaim confirmation")
PL.Plots.open_manager(types.SimpleNamespace(owned=lambda x: [plot, dict(plot, id="p2")], label=lambda p: "Plot", manage=lambda *a: None), me)
ok(plain(me.last.title) == "Your plots" and len(me.last.buttons) == 3, "plot chooser lists two plots and Close")

# crates
class Prog:
    def keys(s, p): return {"common": 2}
crate = types.SimpleNamespace(plugin=types.SimpleNamespace(progress=Prog()), key_price=500, rewards={}, open=lambda *a: None, buy_key=lambda *a: None)
kind, name, color = CR.TYPES[0]
crate.rewards = {kind: [{"weight": 70, "kind": "money", "cents": 100}, {"weight": 30, "kind": "money", "cents": 900}]}
try:
    CR.Crates.crate_menu(crate, me, kind)
    ok("keys" in plain(me.last.content) and "POSSIBLE PRIZES" in plain(me.last.content), "crate page lists keys and prizes")
    ok(plain(me.last.buttons[0][0]).startswith("Open") and plain(me.last.buttons[-1][0]) == "Close", "crate page: Open first, Close last")
except AttributeError as e:
    ok(False, f"crate page ({e})")

# cosmetics
co = types.SimpleNamespace(has=lambda p: {"rainbow"} if False else set(), settings=lambda p: {}, night={}, bw_owned=lambda p: set(),
                           menu=lambda p: None, bw_menu=lambda p: None)
CO.Cosmetics.menu(co, me)
ok(plain(me.last.title) == "Cosmetics" and "any cosmetics yet" in plain(me.last.content) and plain(me.last.buttons[-1][0]) == "Close", "cosmetics page with nothing owned")
CO.Cosmetics.bw_menu(co, me)
ok("Kill & victory" in plain(me.last.title) and plain(me.last.buttons[-1][0]) == "Back", "kill & victory page")

# pvp menus
pv = types.SimpleNamespace(ffa_arena=lambda kit: {"name": "The Pit", "id": "a1"}, ffa_count=lambda i: 3, join_ffa=lambda *a: None,
                           queued=lambda uid: None, data=lambda x: {}, rating=lambda d, k: 1000, queues={}, matches={}, queue=lambda *a: None,
                           challenge_menu=lambda *a: None, watch_menu=lambda *a: None,
                           plugin=types.SimpleNamespace(), builder=types.SimpleNamespace(built=lambda i: True))
PV.PvP.ffa_menu(pv, me)
ok(plain(me.last.title) == "Free-for-all" and len(me.last.buttons) == 5 and plain(me.last.buttons[-1][0]) == "Close", "free-for-all page")
pv.plugin.winter = types.SimpleNamespace(active=lambda: True)
PV.PvP.ffa_menu(pv, me)
ok(len(me.last.buttons) == 6 and "Snowball Fight" in plain(me.last.buttons[0][0]), "winter: Snowball Fight first on the free-for-all page")
pv.builder.built = lambda i: False
PV.PvP.ffa_menu(pv, me)
ok("being built" in plain(me.last.buttons[0][0]), "...or 'being built' until its arena is ready")
PV.PvP.duels_menu(pv, me)
ok(plain(me.last.title) == "Duels" and "Challenge a player" in plain(me.last.buttons[-2][0]), "duels page")
PV.PvP.duels_menu(pv, me, ranked=True)
ok(plain(me.last.title) == "Ranked" and "waiting" in plain(me.last.buttons[0][0]), "ranked page")

print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
