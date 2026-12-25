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


def plain_title(text):
    """A title that is only text (bold white): forms that keep the old centred look."""
    return f"§l§f{text}"


def title(text, feature="home"):
    """A form title: bold white (2.116: one calm colour everywhere, like the website; `feature` is kept for callers).
    2.193: every menu opens in the phone, as a page of the phone's own (app "phone", the website's look), so all of
    them look like the apps. Menus of an app of their own use app_title instead.
    2.195: only the phone opens the phone (Hillel): every other menu (shops, elevators, blocks, NPCs, commands) is the
    normal window again, with its own Close button."""
    return plain_title(text)


# 2.188: phone apps get their own screen: a phone on the screen in the app's own look (resource pack:
# ui_forms_phone.py). The markers go at the END of a text and are made of real colour codes, so they never show.
APP_MARK = "§p§h"
APPS = {"bank": "b", "biz": "d", "community": "c", "delivery": "6", "gov": "g", "gps": "a", "camera": "8", "notes": "e",
        "search": "9", "start": "5", "home": "h",
        # 2.192: the other menus open in the phone too (tiles: gsmp_app_<app>_tile)
        "jobs": "j", "shop": "s", "plot": "p", "cars": "q", "pets": "t", "quests": "u", "staff": "n", "police": "m", "dmv": "i",
        "hotels": "1", "parking": "2", "fire": "3", "food": "4", "register": "7", "towns": "f", "editor": "v",
        "phone": "0"}   # a page of the phone itself (link your account, no connection)
APP_LOOK = "§p§w"                         # the look: like bank.galaxymc.us, biz.galaxymc.us or the website
LOOKS = {"bank": "1", "biz": "2", "site": "3"}
APP_TILE = "textures/ui/gsmp_app_{}_tile"   # an app's home screen icon
GLYPH = "textures/ui/gsmp_ag_{}"            # a white line icon for quick actions and tabs (tinted by the phone)
# 2.189: the parts of an app page, like the real apps (see ui_forms_phone.py)
PART = "§p§u§"
ROW = "§p§r§"                             # which row of the home screen an icon is on (2.191)
TOP = "§p§v"                               # above the quick actions


# 2.195: the apps that open in the phone frame. The rest (shop, jobs, cars, hotels, elevators...) open as normal menus,
# also when a block, an NPC or a command opens them.
PHONE_APPS = {"bank", "biz", "community", "delivery", "gov", "gps", "camera", "notes", "search", "start", "home", "phone"}


def app_title(app, text, feature="home"):
    """A title that opens the form as `app` on the phone (see APPS). Other apps get a plain title."""
    code = APPS.get(app)
    if not code or app not in PHONE_APPS:
        return title(text, feature)
    lk = app if app in LOOKS else "site"
    return plain_title(text) + f"{APP_MARK}§{code}{APP_LOOK}§{LOOKS[lk]}"


class Page:
    """Builds an app page like the real apps: a balance card, quick actions, cards of lines and rows, and tabs.

    Every method adds to `form` (an ActionForm) in order. Cards are opened and closed around their lines."""

    def __init__(self, form):
        self.form = form

    def _label(self, text, code, top=False, big=False):
        t = f"{text}§r{PART}{code}" + (TOP if top else "")
        (self.form.add_header if big else self.form.add_label)(t)

    # the big balance card at the top (above the quick actions)
    def hero(self, lines, big=None):
        """`big` is the large number; `lines` the smaller lines (strings), all inside one blue card."""
        self._label("", "4", True)
        if big is not None:
            for small in (lines[:1] if lines else []):
                self._label(small, "5", True)
            self._label(big, "5", True, big=True)
            lines = lines[1:]
        for line in lines:
            self._label(line, "5", True)
        self._label("", "6", True)
        return self

    def quick(self, text, glyph, on_click):
        """A quick action: a round icon tile in the row under the balance card (4 across)."""
        self.form.add_button(f"{text}§r{PART}7", icon=GLYPH.format(glyph), on_click=on_click)
        return self

    def card(self, lines=(), rows=(), big=None):
        """A card: optional big text, lines, then rows (text, icon, on_click) inside the same card."""
        self._label("", "1")
        if big is not None:
            self._label(big, "2", big=True)
        for line in lines:
            self._label(line, "2")
        for text, icon, on_click in rows:
            self.form.add_button(f"{text}§r{PART}2", icon=icon, on_click=on_click)
        self._label("", "3")
        return self

    def section(self, text):
        """A title over the next part, like "Recent activity"."""
        self.form.add_header(f"§l{text}")
        return self

    def line(self, text):
        self.form.add_label(text)
        return self

    def row(self, text, icon, on_click):
        """A row of its own: icon, text (two lines with ui.button) and a chevron."""
        self.form.add_button(text, icon=icon, on_click=on_click)
        return self

    def primary(self, text, on_click):
        """The big pill button (the real apps' main button)."""
        self.form.add_button(f"{text}§r{PART}a", on_click=on_click)
        return self

    def tabs(self, tabs, current):
        """The tab bar at the bottom: (key, name, glyph, on_click), 5 of them; `current` is the page you're on."""
        for key, name, glyph, on_click in tabs:
            self.form.add_button(f"{name}§r{PART}{'9' if key == current else '8'}", icon=GLYPH.format(glyph), on_click=on_click)
        return self


def empty_page(plugin, player, app, name, sub, lines, actions=()):
    """2.192: an app with nothing to show yet (no plot, no pet...): a page that says so and what to do, instead of
    closing the phone with a chat line. `actions` are (text, on_click); a Phone home row comes last."""
    from endstone.form import ActionForm
    form = ActionForm(title=app_title(app, name), content=sub)
    page = Page(form)
    page.card(lines)
    for i, (text, on_click) in enumerate(actions):
        if i == 0:
            page.primary(text, on_click)
        else:
            page.row(text, "textures/ui/gsmp_mi_add", on_click)
    phone = getattr(plugin, "phone", None)
    if phone is not None and APP_MARK in str(form.title):
        page.row("Phone home", "textures/ui/gsmp_mi_phone", phone.home)
    else:
        close(form)
    player.send_form(form)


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
    # 2.193: the marker at the end shows this text in a card on the phone (a short line without it is the grey line
    # under the title)
    return "\n\n".join(str(x) for x in form_lines if x) + CARD


CARD = "§r§p§k"


def back(form, on_click, label="Back"):
    """The standard 'go back' button."""
    form.add_button(f"§l{label}", icon=BACK_ICON, on_click=on_click)


HOME = None   # the phone's home screen (phone.py sets it)


def close(form, label="Close"):
    """The standard 'close' button (does nothing but close the page). 2.192: in a phone app it's "Phone home" instead
    (the X at the top still closes the phone)."""
    if HOME is not None and APP_MARK in str(getattr(form, "title", "") or ""):
        return form.add_button("Phone home", icon="textures/ui/gsmp_mi_phone", on_click=HOME)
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
