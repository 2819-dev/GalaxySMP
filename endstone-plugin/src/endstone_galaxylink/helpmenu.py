"""The Help menu (/guide): Server Information, Rules and Commands.

The text is edited on the website (Staff Tools > Help menu) and sent to the server;
a copy is saved on the server so the menu works even when the website is down.
"""

import json
import re
from importlib import resources

from endstone.form import ActionForm

from endstone_galaxylink import ui

# The GalaxySMP logo, drawn by the GalaxySMP Icons resource pack (font/glyph_F8.png).
LOGO = "".join(chr(0xF800 + i) for i in range(6))

INFO_ICON = "textures/ui/gsmp_mi_tip"
RULES_ICON = "textures/ui/gsmp_mi_edit"
COMMANDS_ICON = "textures/ui/gsmp_mi_send"


def default_help():
    return json.loads(resources.files("endstone_galaxylink").joinpath("help_default.json").read_text("utf-8"))


def bold(text):
    """**words** -> bold in Minecraft."""
    return re.sub(r"\*\*(.+?)\*\*", lambda m: f"§l{m.group(1)}§r", text)


class HelpMenu:
    def __init__(self, plugin):
        self.plugin = plugin
        self.data = plugin.economy.get_config("help") or default_help()

    def update_from_website(self, msg):
        if isinstance(msg.get("help"), dict):
            self.data = msg["help"]
            self.plugin.economy.set_config("help", self.data)

    # ---------- main menu ----------
    def open(self, player):
        online = len(list(self.plugin.server.online_players))
        form = ActionForm(title=ui.title("GalaxySMP Help", "help"), content=ui.page([
            ui.intro("Everything you need, in one place."),
            f"§7{online} player{'s' if online != 1 else ''} online now.  Type §f/menu§7 any time for the Main Menu.",
        ]))
        first = getattr(self.plugin, "newplayer", None)
        if first is not None:
            form.add_button(ui.button("First Steps", "An ID, a job, a bank account and a home"), icon="textures/ui/gsmp_mi_star", on_click=first.open)
        finder = getattr(self.plugin, "finder", None)
        if finder is not None:
            form.add_button(ui.button("Search", "Find any feature: bank, car, jobs..."), icon="textures/ui/gsmp_mi_search",
                            on_click=lambda p: finder.open(p, back=self.open))
        form.add_button(ui.button("Server Information", "About GalaxySMP and the website"), icon=INFO_ICON, on_click=self.open_info)
        form.add_button(ui.button("Rules", "How we keep it fun and safe"), icon=RULES_ICON, on_click=self.open_rules)
        form.add_button(ui.button("Commands", "What you can type, with examples"), icon=COMMANDS_ICON, on_click=self.open_commands)
        welcome = getattr(self.plugin, "welcome", None)
        if welcome is not None:
            form.add_button(ui.button("Main Menu", "Featured Servers, How to Play, Store"), icon="textures/ui/gsmp_mi_menu",
                            on_click=welcome.open_menu)
        ui.close(form)
        player.send_form(form)

    def back_button(self, form):
        ui.back(form, self.open)

    # ---------- pages ----------
    def open_info(self, player):
        text = bold(self.data.get("info") or "")
        form = ActionForm(title=ui.title("Server Information", "help"), content=f"§r{LOGO}\n\n{text}")
        self.back_button(form)
        player.send_form(form)

    def open_rules(self, player):
        lines = [ui.intro("Be kind, play fair, have fun.")]
        for section in self.data.get("rules") or []:
            block = [ui.section(section.get("title", ""))]
            for item in section.get("items") or []:
                block.append(f"§6-§r {bold(item)}")
            lines.append("\n".join(block))
        lines.append("§7Full rules: §bgalaxymc.us/rules")
        form = ActionForm(title=ui.title("Rules", "help"), content=ui.page(lines))
        self.back_button(form)
        player.send_form(form)

    def visible_commands(self, player):
        from endstone_galaxylink.finder import MENU_ONLY   # these open from Search now, not by typing
        cmds = self.data.get("commands") or []
        cmd = lambda c: str(c.get("command") or "").lstrip("/").split(" ")[0].lower()
        return [c for c in cmds if (player.is_op or not c.get("staff")) and (player.is_op or cmd(c) not in MENU_ONLY)]

    def open_commands(self, player):
        cmds = self.visible_commands(player)
        form = ActionForm(title=ui.title("Commands", "help"), content=ui.intro(f"{len(cmds)} commands. Tap one to see how it works.", divider=False))
        for i, c in enumerate(cmds):
            staff = " §c(staff)" if c.get("staff") else ""
            form.add_button(ui.button(f"{c['command']}{staff}", c.get("description", "")), on_click=lambda p, i=i: self.open_command(p, i))
        self.back_button(form)
        player.send_form(form)

    def open_command(self, player, index):
        cmds = self.visible_commands(player)
        if index >= len(cmds):
            return self.open_commands(player)
        c = cmds[index]
        parts = [f"§l§f{c['command']}§r\n§7{c.get('description', '')}"]
        if c.get("example"):
            parts.append(ui.section("Try it") + f"\n§e{c['example']}")
        form = ActionForm(title=ui.title(c["command"].split(" ")[0], "help"), content=ui.page(parts))
        ui.back(form, self.open_commands, "All commands")
        player.send_form(form)
