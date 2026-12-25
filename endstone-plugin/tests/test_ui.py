"""The shared menu look (ui.py): plain text in, plain text out."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from endstone_galaxylink import ui  # noqa: E402


def strip(s):
    import re
    return re.sub(r"§.", "", s)


class FakeForm:
    def __init__(self):
        self.buttons = []

    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, icon, on_click))


class FakePlayer:
    def __init__(self):
        self.msgs = []

    def send_message(self, m):
        self.msgs.append(m)


def test_title_and_intro():
    assert ui.title("Pets", "pets") == "§l§fPets"   # 2.195: only the phone opens the phone
    assert ui.app_title("shop", "Shop") == "§l§fShop" and ui.app_title("elevator", "Lift") == "§l§fLift"
    assert ui.app_title("bank", "Bank").startswith("§l§fBank§p§h§b")
    assert ui.plain_title("X") == "§l§fX"
    assert strip(ui.intro("Hello")) == "Hello\n"
    assert ui.intro("Hello", divider=False) == "§7Hello§r"


def test_bar_and_meter():
    assert strip(ui.bar(50, 10)) == "|" * 10
    assert ui.bar(50, 10).count("§a|") == 1 and ui.bar(0, 4) == "§a" + "§8" + "||||" + "§r"
    assert strip(ui.meter(3, 10, 10)) == "|" * 10 + " 3/10"
    assert "§6" in ui.meter(10, 10, 10)                     # gold when full
    assert strip(ui.meter(99, 10, 10)).endswith("10/10")    # never past the goal
    assert strip(ui.meter(0, 0, 4)) == "||||" + " 0/1"      # no divide by zero
    assert ui.bar("junk", 4).startswith("§a§8")


def test_rows():
    assert strip(ui.kv("Money", "$5")) == "Money  $5"
    assert strip(ui.kv("A", "1", 4)) == "A     1"
    assert strip(ui.check(True, "Do it")) == "[x] Do it" and strip(ui.check(False, "Do it")) == "[ ] Do it"
    assert strip(ui.section("this week")) == "\nTHIS WEEK"
    assert strip(ui.page(["a", "", None, "b"])) == "a\n\nb"


def test_button_is_clipped_to_two_lines():
    b = ui.button("Label", "x" * 80)
    assert b.count("\n") == 1 and len(strip(b.split("\n")[1])) <= ui.SUB_MAX
    assert ui.button("Only") == "§lOnly§r"
    assert ui.clip("short", 10) == "short"


def test_nav_and_say():
    f = FakeForm()
    ui.back(f, print)
    ui.close(f)
    assert strip(f.buttons[0][0]) == "Back" and f.buttons[0][1] == ui.BACK_ICON and f.buttons[0][2] is print
    assert strip(f.buttons[1][0]) == "Close" and f.buttons[1][2] is None
    p = FakePlayer()
    ui.say(p, "good", "Saved")
    ui.say(p, "bad", "No")
    ui.say(p, "weird", "Hmm")
    assert p.msgs == ["§aSaved", "§cNo", "§7Hmm"]
    ui.say(None, "good", "x")  # never raises


def test_money_and_countdown():
    assert ui.money(1200) == "$12" and ui.money(1250) == "$12.50" and ui.money(123456700) == "$1,234,567"
    assert ui.countdown(7500) == "2h 5m" and ui.countdown(840) == "14m" and ui.countdown(40) == "40s" and ui.countdown(-5) == "0s"


def test_every_menu_file_imports_ui():
    """A menu file that calls ui.title / ui.back without importing ui only breaks when a player opens that menu."""
    import glob
    import re
    folder = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
    for path in glob.glob(os.path.join(folder, "*.py")):
        if path.endswith("ui.py"):
            continue
        text = open(path, encoding="utf-8").read()
        if re.search(r"(^|[^\w.])ui\.\w+\(", text, re.M):
            assert re.search(r"^\s*from endstone_galaxylink import [^\n]*\bui\b", text, re.M), os.path.basename(path) + " uses ui without importing it"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ui OK")

# 2.188: phone apps
assert ui.app_title("bank", "Cards") == "§l§fCards§p§h§b§p§w§1" and ui.app_title("gps", "GPS").endswith("§p§w§3")
assert ui.app_title("nope", "Cards") == ui.title("Cards")
assert len(set(ui.APPS.values())) == len(ui.APPS)
print("app titles OK")
