"""The Galaxy Gazette: the server's daily newspaper, in game (/paper, also /newspaper and /gazette).

The paper lives on the website (src/routes/newspaper.js, Community > #Updates > The Galaxy Gazette). Players write
articles there or here, staff accept them, and every morning at 8:00 AM US Eastern the accepted articles come out
together as that day's paper with an automatic "Around GalaxySMP" page. In game:
  /paper            today's paper: tap a story to read it, "Around GalaxySMP", older papers
  Write an article  a headline, a section and the article (staff read it first; up to 3 a day)
  My articles       where your articles are (waiting, accepted, sent back, in the paper)
When a new paper comes out, everyone online hears about it, and writers hear when staff accept or send back an article.
"""

import json
import re
import threading

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import ui

PAPER = "The Galaxy Gazette"
ICON_PAPER = "textures/ui/gsmp_mi_guide"
ICON_WRITE = "textures/ui/gsmp_mi_write"
ICON_LIST = "textures/ui/gsmp_mi_library"
ICON_OLD = "textures/ui/gsmp_mi_calendar"
ICON_AROUND = "textures/ui/gsmp_mi_users"
SECTIONS = [("news", "News"), ("business", "Business"), ("towns", "Towns"), ("events", "Events"), ("builds", "Builds"),
            ("opinion", "Opinion"), ("fun", "Fun & games")]
STATUS = {"submitted": "§eWaiting for review", "approved": "§aAccepted: in the next paper", "rejected": "§cSent back",
          "published": "§bIn the paper"}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def plain(text):
    """An article's simple formatting (the website's **bold**, *italic*, - lists) as game text. No colour codes from players."""
    out = []
    for line in str(text or "").replace("§", "").replace("\r", "").split("\n"):
        s = line.rstrip()
        s = re.sub(r"^\s*#+\s*", "", s)
        s = re.sub(r"^\s*[-*]\s+", "• ", s)
        s = re.sub(r"\*\*(.+?)\*\*", r"§l\1§r§f", s)
        s = re.sub(r"(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?![*\w])", r"§o\1§r§f", s)
        s = re.sub(r"__(.+?)__", r"\1", s)
        out.append(s)
    return "\n".join(out).strip()


def long_day(iso):
    """'2026-12-21' -> 'Monday, December 21'."""
    try:
        import datetime
        d = datetime.date.fromisoformat(str(iso)[:10])
        return f"{DAYS[d.weekday()]}, {MONTHS[d.month - 1]} {d.day}"
    except (ValueError, TypeError):
        return str(iso or "")


def front_page_text(edition):
    """The words at the top of the paper's menu."""
    if not edition:
        return ui.page([ui.intro("The first paper hasn't come out yet."),
                        "§7Players write the news. Send the first article with §fWrite an article§7, or on §bgalaxymc.us§7."])
    n = len(edition.get("articles") or [])
    lines = [ui.intro(f"No. {edition.get('number')}  ·  {long_day(edition.get('day'))}")]
    if edition.get("headline"):
        lines.append(f"§l§f{edition['headline']}§r")
    lines.append(f"§7{n} stor{'y' if n == 1 else 'ies'} by players. Tap one to read it." if n else "§7No stories in this paper: see Around GalaxySMP.")
    return ui.page(lines)


def article_text(a):
    return ui.page([f"§l§b{str(a.get('sectionName') or 'News').upper()}§r", f"§l§f{a.get('title')}§r\n§7§oBy {a.get('author')}§r",
                    "§f" + plain(a.get("body"))])


def around_text(digest):
    parts = [ui.intro("What happened since the last paper.")]
    for s in (digest or {}).get("sections") or []:
        parts.append(ui.section(s.get("title") or "") + "\n" + "\n".join(f"§7•§f {t}" for t in (s.get("items") or [])[:6]))
    return ui.page(parts)


class Newspaper:
    def __init__(self, plugin):
        self.plugin = plugin

    # ---------- talking to the website (in the background, then back on the main thread) ----------
    def _call(self, player, body, then):
        who = player.unique_id

        def run():
            try:
                status, data = self.plugin._request("/api/plugin/newspaper", body)
            except Exception:
                status, data = 0, {}

            def back():
                from endstone_galaxylink.safety import alive
                p = alive(self.plugin, who)
                if p is not None:
                    then(p, status, data if isinstance(data, dict) else {})
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=run, daemon=True).start()

    # ---------- reading ----------
    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return
        self.open(sender)

    def open(self, player, edition=None):
        def show(p, status, data):
            if status != 200 or not data.get("ok"):
                return ui.say(p, "bad", "The paper couldn't be fetched right now. Try again soon, or read it on galaxymc.us.")
            self.front_page(p, data)
        self._call(player, {"action": "read", "edition": edition}, show)

    def front_page(self, player, data):
        ed = data.get("edition")
        form = ActionForm(title=ui.title(PAPER, "info"), content=front_page_text(ed))
        if ed:
            for a in (ed.get("articles") or [])[:30]:
                form.add_button(ui.button(a.get("title") or "Story", f"{a.get('sectionName') or 'News'} · by {a.get('author')}"),
                                icon=ICON_PAPER, on_click=lambda p, a=a: self.read(p, a, data))
            if (ed.get("digest") or {}).get("sections"):
                form.add_button(ui.button("Around GalaxySMP", "Towns, markets, events and what's new"), icon=ICON_AROUND,
                                on_click=lambda p: self.around(p, data))
        if len(data.get("editions") or []) > 1:
            form.add_button(ui.button("Older papers", "The last two weeks"), icon=ICON_OLD, on_click=lambda p: self.older(p, data))
        form.add_button(ui.button("Write an article", "Staff read it, then it's in the next paper"), icon=ICON_WRITE, on_click=self.write)
        form.add_button(ui.button("My articles", "Where your articles are"), icon=ICON_LIST, on_click=self.mine)
        ui.close(form)
        player.send_form(form)

    def read(self, player, a, data):
        form = ActionForm(title=ui.title(PAPER, "info"), content=article_text(a))
        ui.back(form, lambda p: self.front_page(p, data), "Front page")
        player.send_form(form)

    def around(self, player, data):
        form = ActionForm(title=ui.title("Around GalaxySMP", "info"), content=around_text((data.get("edition") or {}).get("digest")))
        ui.back(form, lambda p: self.front_page(p, data), "Front page")
        player.send_form(form)

    def older(self, player, data):
        current = (data.get("edition") or {}).get("id")
        form = ActionForm(title=ui.title("Older papers", "info"), content=ui.intro("Pick a day.", divider=False))
        for e in (data.get("editions") or [])[:14]:
            mark = "  §a(open)" if e.get("id") == current else ""
            form.add_button(ui.button(f"No. {e.get('number')} · {long_day(e.get('day'))}{mark}", e.get("headline") or "Around GalaxySMP"),
                            icon=ICON_OLD, on_click=lambda p, e=e: self.open(p, e.get("id")))
        ui.back(form, lambda p: self.front_page(p, data), "Front page")
        player.send_form(form)

    # ---------- writing ----------
    def write(self, player, title="", section=0, body=""):
        mod = getattr(self.plugin, "moderation", None)
        try:
            if mod is not None and mod.muted(player):
                return ui.say(player, "warn", "You can't write for the paper while you're muted.")
        except Exception:
            pass

        def submit(p, raw):
            try:
                v = json.loads(raw)
            except (TypeError, ValueError):
                return
            t = str(v[0] or "").replace("§", "").strip()[:80]
            try:
                sec = SECTIONS[int(v[1])][0]
            except (TypeError, ValueError, IndexError):
                sec = "news"
            b = str(v[2] or "").replace("§", "").strip()[:3000]
            if not t or len(b) < 80:
                ui.say(p, "warn", "An article needs a headline and at least 80 characters (a few sentences).")
                return self.write(p, t, int(v[1] or 0), b)

            def done(q, status, data):
                if status == 200 and data.get("ok"):
                    return ui.say(q, "good", f"Sent to {PAPER}. Staff will read it, and you'll hear when it's accepted.")
                ui.say(q, "bad", str(data.get("error") or "The article couldn't be sent. Try again soon."))
            self._call(p, {"action": "write", "xuid": str(p.xuid), "name": p.name, "title": t, "section": sec, "body": b}, done)

        player.send_form(ModalForm(title=ui.title("Write an article", "info"), controls=[
            TextInput("Headline", "e.g. New bridge opens in Maple Town", title),
            Dropdown("Section", [name for _, name in SECTIONS], section),
            TextInput("Your article (at least 80 characters). Staff read it before it's printed. Longer articles are easier on galaxymc.us.",
                      "Write the story here", body),
        ], submit_button="Send to the paper", on_submit=submit, on_close=lambda p: self.open(p)))

    def mine(self, player):
        def show(p, status, data):
            rows = (data.get("mine") or []) if status == 200 else []
            lines = [ui.intro("Your last articles.")]
            for a in rows[:10]:
                lines.append(f"§l§f{a.get('title')}§r\n{STATUS.get(a.get('status'), '§7')}§r" + (f"\n§7Staff note: §f{a['note']}" if a.get("note") else ""))
            if not rows:
                lines.append("§7You haven't written for the paper yet." if status == 200 else "§7Couldn't fetch your articles right now.")
            lines.append("§7Edit or withdraw them on §bgalaxymc.us§7 (Community > Updates > The Galaxy Gazette).")
            form = ActionForm(title=ui.title("My articles", "info"), content=ui.page(lines))
            form.add_button(ui.button("Write an article"), icon=ICON_WRITE, on_click=self.write)
            ui.back(form, lambda q: self.open(q), "Front page")
            p.send_form(form)
        self._call(player, {"action": "mine", "xuid": str(player.xuid)}, show)

    # ---------- from the website ----------
    def paper_out(self, msg):
        """A new paper came out: everyone online hears about it."""
        head = str(msg.get("headline") or "").replace("§", "")[:80]
        text = f"§l§f{PAPER}§r §7No. {int(msg.get('number') or 0)} is out" + (f": §f{head}" if head else "") + "§7. Read it with §f/paper§7."
        for p in self.plugin.server.online_players:
            try:
                p.send_message(text)
            except Exception:
                pass

    def note(self, msg):
        """Staff accepted or sent back a player's article."""
        x = str(msg.get("xuid") or "")
        for p in self.plugin.server.online_players:
            if str(p.xuid) == x:
                p.send_message(str(msg.get("text") or "")[:300])
