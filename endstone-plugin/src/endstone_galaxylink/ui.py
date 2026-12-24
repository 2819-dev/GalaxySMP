"""One look for every in-game menu (2.103).

Every menu used to pick its own colours, dividers, back buttons and wording. These small helpers give them all the same
anatomy, so a player always knows where things are:

    title        a bold white title
    intro        a short grey sentence under the title, then a thin divider
    section      a small "LABEL" heading that splits a long page
    kv / stat    "Label   value" rows, labels grey, values white
    meter        a bar made of `|` (the one bar glyph every platform draws) with its numbers
    check        [x] / [ ] ticks for lists of goals
    button       a bold label with a short grey line under it (Bedrock clips button text to two lines)
    back / close the same two navigation buttons at the bottom of every page
    say          one-line chat feedback in four flavours (good, warn, bad, info)

Everything here is plain text in, plain text out (no game objects), so it is cheap and easy to test.
"""

# one accent per feature, so a glance at the title colour says where you are
ACCENT = {"home": "§b", "help": "§b", "pets": "§d", "money": "§a", "shop": "§e", "social": "§3", "play": "§c", "build": "§6",
          "staff": "§5", "progress": "§6", "info": "§b"}
DIVIDER = ""   # 2.126: no dashed line (the rows are cards now; a blank line is enough)
BACK_ICON = "textures/ui/gsmp_mi_back"
CLOSE_ICON = "textures/ui/gsmp_mi_close"
SUB_MAX = 46            # a button's grey line is clipped past about this many characters (2.113: the window is wider)

SAY = {"good": "§a", "warn": "§e", "bad": "§c", "info": "§7"}


def title(text, feature="home"):
    """A form title: bold white (2.116: one calm colour everywhere, like the website; `feature` is kept for callers)."""
    return f"§l§f{text}"


# 2.188: phone apps get their own screen: a phone on the screen with the app's header and colours (resource pack:
# ui_forms_phone.py). The marker goes at the END of the title and is made of real colour codes, so it never shows.
APP_MARK = "§p§h"
APPS = {"bank": "b", "biz": "d", "community": "c", "delivery": "6", "gov": "g", "gps": "a", "camera": "8", "notes": "e",
        "search": "9", "start": "5", "home": "h"}
APP_TILE = "textures/ui/gsmp_app_{}_tile"   # an app's home screen icon


def app_title(app, text, feature="home"):
    """A title that opens the form as `app` on the phone (see APPS). Unknown apps get a plain title."""
    code = APPS.get(app)
    return title(text, feature) + (f"{APP_MARK}§{code}" if code else "")


def intro(text, divider=True):
    """The grey line under a title (and a blank line so the rows below stand apart)."""
    return f"§7{text}§r" + (f"\n{DIVIDER}" if divider else "")


def section(label):
    """A small heading in the middle of a page."""
    return f"\n§l§7{str(label).upper()}§r"


def kv(label, value, width=0):
    """A "Label   value" row. `width` pads the label so a column of rows lines up a little."""
    label = str(label)
    return f"§7{label}{' ' * max(0, width - len(label))}  §f§l{value}§r"


def stat(label, value, unit=""):
    return kv(label, f"{value}{(' ' + unit) if unit else ''}")


def bar(pct, width=12, colour="§a"):
    """A bar of `|` marks: coloured for the part that is done, dark grey for the rest."""
    try:
        pct = float(pct)
    except (TypeError, ValueError):
        pct = 0.0
    filled = max(0, min(width, round(pct / 100 * width)))
    return colour + "|" * filled + "§8" + "|" * (width - filled) + "§r"


def meter(n, goal, width=12, colour="§a", done_colour="§6"):
    """A bar plus its numbers: ||||||||---- 8/12. Turns gold when it is full."""
    goal = max(1, int(goal))
    n = max(0, int(n))
    full = n >= goal
    return f"{bar(100 * min(n, goal) / goal, width, done_colour if full else colour)} §f{min(n, goal):,}§7/{goal:,}"


def check(done, text):
    """A ticked or empty line for a list of goals."""
    return f"§a[x] §f{text}" if done else f"§8[ ] §7{text}"


def clip(text, n):
    text = str(text)
    return text if len(text) <= n else text[:max(0, n - 1)].rstrip() + "."


def button(label, sub="", colour=""):
    """Text for a form button: bold label, and (optionally) one short grey line under it."""
    out = f"§l{colour}{label}§r"
    if sub:
        out += f"\n§7{clip(sub, SUB_MAX)}"
    return out


def page(form_lines):
    """Join the pieces of a page's text with one blank line between blocks (empty pieces are skipped)."""
    return "\n\n".join(str(x) for x in form_lines if x)


def back(form, on_click, label="Back"):
    """The standard 'go back' button."""
    form.add_button(f"§l{label}", icon=BACK_ICON, on_click=on_click)


def close(form, label="Close"):
    """The standard 'close' button (does nothing but close the page)."""
    form.add_button(label, icon=CLOSE_ICON)


def say(player, kind, text):
    """One line in chat with a consistent colour for good news, warnings, problems and plain info."""
    try:
        player.send_message(f"{SAY.get(kind, '§7')}{text}")
    except Exception:
        pass


def money(cents):
    """Cents as dollars with a sensible number of decimals: $12, $12.50."""
    cents = int(cents)
    return f"${cents // 100:,}" if cents % 100 == 0 else f"${cents / 100:,.2f}"


def countdown(seconds):
    """'2h 5m', '14m', '40s'."""
    seconds = max(0, int(seconds))
    h, m = seconds // 3600, seconds % 3600 // 60
    if h:
        return f"{h}h {m}m"
    return f"{m}m" if m else f"{seconds}s"
