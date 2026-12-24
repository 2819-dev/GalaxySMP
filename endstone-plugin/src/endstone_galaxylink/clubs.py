"""Clubs in game: /club (clubs are made on galaxymc.us: Community > #Town Chat > Clubs).

  /club              your clubs: each one shows who's online, teleports to its hangout, and (owner and officers)
                     sets the hangout to where you stand
  /club <message>    talks in your club's chat (your first club; pick another in /club); also on the website
Messages from the website arrive as "clubtalk" with the club's members, and are shown to the ones online.
"""

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import ui
from endstone_galaxylink.webcall import call, error_of, where

ICON = "textures/ui/gsmp_mi_users"
ICON_GO = "textures/ui/gsmp_mi_warp"
ICON_HOME = "textures/ui/gsmp_mi_home"
ICON_TALK = "textures/ui/gsmp_mi_send"
COLOR_CODE = {"#2457eb": "§9", "#0ea5e9": "§b", "#10b981": "§a", "#f59e0b": "§6", "#ef4444": "§c", "#8b5cf6": "§5", "#ec4899": "§d", "#64748b": "§7"}


def chat_line(club, badge, color, name, text):
    """'§9[Night Fishers] §fSteve§7: hi' (the club's colour, so a glance tells clubs apart)."""
    c = COLOR_CODE.get(color, "§9")
    return f"{c}[{club}]§r §f{name}§7: §f{str(text).replace('§', '')}"


class Clubs:
    def __init__(self, plugin):
        self.plugin = plugin
        self.picked = {}   # player xuid -> club id that /club <message> goes to
        self.colors = {}   # club id -> colour (learnt from /club, used for chat lines)

    def _call(self, player, body, then):
        call(self.plugin, player, "/api/plugin/clubs", {"xuid": str(player.xuid), "name": player.name, **body}, then)

    # ---------- /club ----------
    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return
        text = " ".join(args or []).strip()
        if text:
            return self.say(sender, text)
        self.open(sender)

    def open(self, player):
        def show(p, status, data):
            if status != 200 or not data.get("ok"):
                return ui.say(p, "bad", error_of(status, data, "Your clubs couldn't be fetched right now."))
            self.list_page(p, data.get("clubs") or [])
        self._call(player, {"action": "mine"}, show)

    def list_page(self, player, clubs):
        for c in clubs:
            self.colors[c.get("id")] = c.get("color")
        if not clubs:
            return ui.empty_page(self.plugin, player, "phone", "Clubs", "Groups for things you like",
                                 ["§fYou're not in a club yet.", "§7Find or start one on galaxymc.us", "§7(Community > Town Chat > Clubs)."])
        online = {str(p.xuid) for p in self.plugin.server.online_players}
        form = ActionForm(title=ui.title("My clubs", "social"), content=ui.intro("Tap a club. Type /club <message> to talk in the one you picked."))
        for c in clubs[:10]:
            here = sum(1 for x in (c.get("people") or []) if x in online)
            picked = self.picked.get(str(player.xuid), clubs[0].get("id")) == c.get("id")
            form.add_button(ui.button(ui.clip(c.get("name"), 28) + ("  §a(chat)" if picked else ""), f"{c.get('roleName')} · {c.get('members')} members · {here} online"),
                            icon=ICON, on_click=lambda p, c=c: self.club_page(p, c, clubs))
        ui.close(form)
        player.send_form(form)

    def club_page(self, player, c, clubs):
        online = [p.name for p in self.plugin.server.online_players if str(p.xuid) in (c.get("people") or [])]
        lines = [ui.intro(f"You're {'an' if c.get('roleName') in ('Officer', 'Owner') else 'a'} {str(c.get('roleName') or 'Member').lower()} · {c.get('members')} members"),
                 f"§l§f{c.get('name')}§r"]
        if c.get("about"):
            lines.append("§7" + str(c["about"]).replace("§", ""))
        lines.append(ui.kv("Online", ", ".join(sorted(online)) or "nobody"))
        lines.append(ui.kv("Hangout", (c.get("homeLabel") or "Set") if c.get("home") else "Not set yet"))
        form = ActionForm(title=ui.title(ui.clip(c.get("name"), 28), "social"), content=ui.page(lines))
        if c.get("home"):
            form.add_button(ui.button("Go to the hangout", c.get("homeLabel") or "Teleport there"), icon=ICON_GO, on_click=lambda p: self.go(p, c))
        form.add_button(ui.button("Talk here", "Send a message to the club"), icon=ICON_TALK, on_click=lambda p: self.talk_form(p, c))
        if c.get("role") in ("owner", "officer") or player.is_op:
            form.add_button(ui.button("Set hangout here", "Members teleport to where you stand"), icon=ICON_HOME, on_click=lambda p: self.set_home(p, c))
        ui.back(form, lambda p: self.list_page(p, clubs))
        player.send_form(form)

    def go(self, player, c):
        spot = dict(c.get("home") or {})
        tp = getattr(self.plugin, "teleports", None)
        if not spot or tp is None:
            return
        spot.setdefault("dim", "Overworld")
        tp.go(player, lambda: spot, f"{c.get('name')}'s hangout")

    def set_home(self, player, c):
        def done(p, status, d):
            ui.say(p, "good" if status == 200 and d.get("ok") else "bad", d.get("message") if status == 200 else error_of(status, d))
        self._call(player, {"action": "sethome", "clubId": c.get("id"), "spot": where(player), "op": bool(player.is_op)}, done)

    def talk_form(self, player, c):
        self.picked[str(player.xuid)] = c.get("id")

        def submit(p, raw):
            import json
            try:
                text = str(json.loads(raw)[0] or "").strip()
            except (TypeError, ValueError, IndexError):
                return
            if text:
                self.say(p, text, c.get("id"))
        player.send_form(ModalForm(title=ui.title(ui.clip(c.get("name"), 28), "social"), controls=[TextInput("Message", "Say something to the club")],
                                   submit_button="Send", on_submit=submit))

    def say(self, player, text, club_id=None):
        moderation = getattr(self.plugin, "moderation", None)
        try:
            if moderation is not None and moderation.muted(player):
                return ui.say(player, "bad", "You can't send messages while you're muted.")
        except Exception:
            pass
        cid = club_id or self.picked.get(str(player.xuid))
        text = str(text).replace("§", "")[:300]

        def send(p, cid):
            def done(pp, status, d):
                if status != 200 or not d.get("ok"):
                    ui.say(pp, "bad", error_of(status, d))
            self._call(p, {"action": "say", "clubId": cid, "text": text}, done)

        if cid:
            return send(player, cid)

        def first(p, status, data):   # no club picked yet: the first one
            clubs = (data.get("clubs") or []) if status == 200 else []
            if not clubs:
                return ui.say(p, "info", "You're not in a club yet. Find one on galaxymc.us (Community > Town Chat > Clubs).")
            self.picked[str(p.xuid)] = clubs[0].get("id")
            send(p, clubs[0].get("id"))
        self._call(player, {"action": "mine"}, first)

    # ---------- from the website ----------
    def from_website(self, msg):
        members = {str(x) for x in (msg.get("members") or [])}
        line = chat_line(str(msg.get("club") or "Club")[:28], msg.get("badge"), msg.get("color") or self.colors.get(msg.get("clubId")), str(msg.get("name") or "")[:32], str(msg.get("text") or "")[:300])
        for p in self.plugin.server.online_players:
            if str(p.xuid) in members:
                try:
                    p.send_message(line)
                except Exception:
                    pass
