"""The Galaxy Gazette in game (/paper): the front page, reading a story, Around GalaxySMP, older papers, writing an
article and the messages from the website, with stand-ins for Endstone and the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_newspaper.py"""
import json
import os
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
safety.alive = lambda plugin, p: p   # the stand-in passes the player itself
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import newspaper as NP


class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.unique_id, self.got, self.forms = name, xuid, self, [], []
    def send_message(self, m):
        self.got.append(m)
    def send_form(self, f):
        self.forms.append(f)


EDITION = {"id": 2, "number": 2, "day": "2026-12-21", "headline": "Bridge opens",
           "digest": {"sections": [{"title": "Around the server", "items": ["2 new players joined GalaxySMP. Say hi!"]}]},
           "articles": [{"id": 1, "title": "Bridge opens", "sectionName": "Towns", "author": "Alice", "body": "**Big** news:\n- one\n- *two*"},
                        {"id": 2, "title": "Market report", "sectionName": "Business", "author": "Bob", "body": "Shares rose."}]}
calls = []
answers = {"read": (200, {"ok": True, "edition": EDITION, "editions": [{"id": 2, "number": 2, "day": "2026-12-21", "headline": "Bridge opens"},
                                                                         {"id": 1, "number": 1, "day": "2026-12-20", "headline": ""}]}),
           "write": (200, {"ok": True, "id": 9}),
           "mine": (200, {"ok": True, "mine": [{"title": "Bridge opens", "status": "rejected", "note": "Add a picture"}]})}
def request(path, body):
    calls.append((path, body))
    return answers[body["action"]]

class Threads:   # run "background" work right away
    def __init__(self, target, daemon=True):
        self.target = target
    def start(self):
        self.target()
NP.threading = types.SimpleNamespace(Thread=Threads)

alice, bob = Player("Alice", "x1"), Player("Bob", "x2")
plugin = types.SimpleNamespace(_request=request, moderation=None,
                               server=types.SimpleNamespace(online_players=[alice, bob], scheduler=types.SimpleNamespace(run_task=lambda pl, fn: fn())))
paper = NP.Newspaper(plugin)

# formatting
ok(NP.plain("**Big** news\n- one\n# Head §ctext") == "§lBig§r§f news\n• one\nHead ctext", "markdown becomes game text, no colour codes from players")
ok(NP.long_day("2026-12-21") == "Monday, December 21", "dates read as words")
ok("first paper" in NP.front_page_text(None), "no paper yet: says so")

# the front page
paper.command(alice)
fp = alice.forms[-1]
labels = [b[0] for b in fp.buttons]
ok(calls[-1] == ("/api/plugin/newspaper", {"action": "read", "edition": None}), "/paper asks for the newest paper")
ok("No. 2" in fp.content and "Bridge opens" in fp.content and "2 stories" in fp.content, "front page shows the number, headline and stories")
ok(sum("Bridge opens" in l or "Market report" in l for l in labels) == 2, "one button per story")
ok(any("Around GalaxySMP" in l for l in labels) and any("Older papers" in l for l in labels) and any("Write an article" in l for l in labels), "Around, Older papers and Write")
fp.buttons[0][1](alice)
ok("BIG" not in alice.forms[-1].content and "TOWNS" in alice.forms[-1].content and "By Alice" in alice.forms[-1].content and "• one" in alice.forms[-1].content, "a story opens with its section, byline and text")
alice.forms[-1].buttons[0][1](alice)
ok(alice.forms[-1] is not fp and "No. 2" in alice.forms[-1].content, "Back goes to the front page")
[b for b in fp.buttons if "Around" in b[0]][0][1](alice)
ok("2 new players" in alice.forms[-1].content, "Around GalaxySMP lists what happened")
[b for b in fp.buttons if "Older" in b[0]][0][1](alice)
old = alice.forms[-1]
ok(len([b for b in old.buttons if "No." in b[0]]) == 2 and "(open)" in old.buttons[0][0], "older papers listed, the open one marked")
old.buttons[1][1](alice)
ok(calls[-1][1] == {"action": "read", "edition": 1}, "picking an older paper fetches it")

# writing
paper.write(alice)
w = alice.forms[-1]
w.on_submit(alice, json.dumps(["Short", 0, "too short"]))
ok("at least 80" in alice.got[-1] and alice.forms[-1] is not w, "too short: told, and the form comes back")
body = "The new bridge in Maple Town opened today, and dozens of players came by to walk across it and celebrate."
alice.forms[-1].on_submit(alice, json.dumps(["§cBridge opens", 2, body]))
ok(calls[-1][1] == {"action": "write", "xuid": "x1", "name": "Alice", "title": "cBridge opens", "section": "towns", "body": body}, "the article goes to the website, colour codes removed")
ok("Sent to The Galaxy Gazette" in alice.got[-1], "the writer is told it was sent")
answers["write"] = (429, {"ok": False, "error": "You can send 3 articles a day. Try again tomorrow."})
paper.write(alice)
alice.forms[-1].on_submit(alice, json.dumps(["Again", 0, body]))
ok("3 articles a day" in alice.got[-1], "the website's reason is shown when it says no")
plugin.moderation = types.SimpleNamespace(muted=lambda p: {"until": 1})
n = len(alice.forms)
paper.write(alice)
ok(len(alice.forms) == n and "muted" in alice.got[-1], "muted players can't write")
plugin.moderation = None

paper.mine(alice)
ok("Sent back" in alice.forms[-1].content and "Add a picture" in alice.forms[-1].content, "My articles shows the status and the staff note")

# from the website
paper.paper_out({"number": 3, "headline": "Snow §cday"})
ok(all("No. 3 is out" in p.got[-1] and "Snow cday" in p.got[-1] and "/paper" in p.got[-1] for p in (alice, bob)), "everyone online hears about a new paper")
paper.note({"xuid": "x2", "text": "§aYour article was accepted."})
ok(bob.got[-1] == "§aYour article was accepted." and "accepted" not in alice.got[-1], "only the writer hears about their article")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
