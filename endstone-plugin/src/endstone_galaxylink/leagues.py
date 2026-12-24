"""Sports leagues in game: /league (leagues are run on galaxymc.us: Community > #Events > Leagues).

Shows the leagues your team plays in: the standings (inside each league only) and your team's next matches. A team
captain (the team's organizer or an admin) reports a score here after a match, and the other team's captain confirms
or disputes it.
"""

import json
import time

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import ui
from endstone_galaxylink.webcall import call, error_of

ICON = "textures/ui/gsmp_mi_trophy"
ICON_MATCH = "textures/ui/gsmp_mi_swords"
STATUS = {"signup": "Sign-ups open", "running": "In season", "done": "Season over"}


def table_text(lg):
    """The standings as lines: '1. GLXY Galaxy   P3 W2 D1 L0  7 pts' (your team in aqua)."""
    rows = lg.get("standings") or []
    if not rows:
        return "§7No teams yet."
    out = []
    for r in rows[:16]:
        c = "§b" if r.get("mine") else "§f"
        out.append(f"§7{r.get('place')}. {c}§l{ui.clip(r.get('name'), 18)}§r  §7P{r.get('played')} W{r.get('won')} D{r.get('drawn')} L{r.get('lost')}  §f§l{r.get('points')}§r§7 pts")
    return "\n".join(out)


def match_label(m, now=None):
    now = time.time() if now is None else now
    if m.get("status") == "reported":
        return f"Reported {m.get('homeScore')}-{m.get('awayScore')}" + (" · waiting for them" if m.get("reportedByUs") else " · confirm it")
    due = (m.get("due") or 0) - now
    return f"Round {m.get('round')} · " + (f"play within {ui.countdown(due)}" if due > 0 else "overdue")


class Leagues:
    def __init__(self, plugin):
        self.plugin = plugin

    def _call(self, player, body, then):
        call(self.plugin, player, "/api/plugin/leagues", {"xuid": str(player.xuid), "name": player.name, **body}, then)

    def command(self, sender, args=None):
        if hasattr(sender, "send_form"):
            self.open(sender)

    def open(self, player):
        def show(p, status, data):
            if status != 200 or not data.get("ok"):
                return ui.say(p, "bad", error_of(status, data, "Leagues couldn't be fetched right now."))
            if not data.get("team"):
                return ui.empty_page(self.plugin, p, "phone", "Leagues", "Team sports seasons",
                                     ["§fLeagues are for teams.", "§7Make or join a team on galaxymc.us", "§7(Community > Friends > Team), then", "§7sign up in Community > Events."])
            self.home(p, data)
        self._call(player, {"action": "mine"}, show)

    def home(self, player, data):
        team = data.get("team") or {}
        leagues = data.get("leagues") or []
        intro = f"Your team: [{team.get('tag')}] {team.get('name')}" + ("" if leagues else ". It isn't in a league yet: a captain signs it up on galaxymc.us.")
        form = ActionForm(title=ui.title("Leagues", "play"), content=ui.intro(intro))
        for lg in leagues:
            sub = f"{lg.get('game')} · season {lg.get('season')} · {STATUS.get(lg.get('status'), '')}"
            if lg.get("champion"):
                sub = f"Champions: {lg['champion']}"
            form.add_button(ui.button(ui.clip(lg.get("name"), 30), sub), icon=ICON, on_click=lambda p, lg=lg: self.league(p, lg, data))
        ui.close(form)
        player.send_form(form)

    def league(self, player, lg, data):
        lines = [ui.intro(f"{lg.get('game')} · season {lg.get('season')} · {STATUS.get(lg.get('status'), '')}")]
        if lg.get("prize"):
            lines.append(ui.kv("Champion prize", ui.money(lg["prize"])))
        lines.append(ui.section("Standings") + "\n" + table_text(lg))
        form = ActionForm(title=ui.title(ui.clip(lg.get("name"), 30), "play"), content=ui.page(lines))
        for m in (lg.get("matches") or [])[:6]:
            form.add_button(ui.button(f"{ui.clip(m.get('home'), 14)} vs {ui.clip(m.get('away'), 14)}", match_label(m)), icon=ICON_MATCH,
                            on_click=lambda p, m=m: self.match(p, lg, m, data))
        ui.back(form, lambda p: self.home(p, data))
        player.send_form(form)

    def match(self, player, lg, m, data):
        if not data.get("captain"):
            return ui.say(player, "info", "Your team's organizer or an admin reports results.")
        form = ActionForm(title=ui.title("Match", "play"), content=ui.page([ui.intro(match_label(m)), f"§l§f{m.get('home')}§r §7vs§r §l§f{m.get('away')}"]))
        if m.get("status") == "reported" and not m.get("reportedByUs"):
            form.add_button(ui.button(f"Confirm {m.get('homeScore')}-{m.get('awayScore')}", "It's right: make it final", "§a"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.answer(p, m, "confirm"))
            form.add_button(ui.button("Dispute", "That's not the score", "§c"), icon="textures/ui/gsmp_mi_warning", on_click=lambda p: self.answer(p, m, "dispute"))
        form.add_button(ui.button("Report the score", "The other team confirms it"), icon="textures/ui/gsmp_mi_write", on_click=lambda p: self.report_form(p, m))
        ui.back(form, lambda p: self.league(p, lg, data))
        player.send_form(form)

    def report_form(self, player, m):
        def submit(p, raw):
            try:
                v = json.loads(raw)
                home, away = int(str(v[0]).strip()), int(str(v[1]).strip())
            except (TypeError, ValueError, IndexError):
                return ui.say(p, "bad", "Type the two scores as whole numbers.")
            self.answer(p, m, "report", home, away)
        player.send_form(ModalForm(title=ui.title("Report the score", "play"), controls=[
            TextInput(f"{m.get('home')} scored", "0"), TextInput(f"{m.get('away')} scored", "0")], submit_button="Report", on_submit=submit))

    def answer(self, player, m, action, home=None, away=None):
        def done(p, status, d):
            ui.say(p, "good" if status == 200 and d.get("ok") else "bad", d.get("message") if status == 200 else error_of(status, d))
        self._call(player, {"action": action, "match": m.get("id"), "home": home, "away": away}, done)
