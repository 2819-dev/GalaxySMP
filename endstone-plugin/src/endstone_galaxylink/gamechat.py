"""#Chat on galaxymc.us and Minecraft chat are one conversation.

Game -> website: every chat message players send in game is passed to the website, which shows it in #Chat.
Website -> game: messages members write in #Chat arrive here and are shown to everyone online, formatted
exactly like normal game chat (rank tag and name color). The website's chat filter has already checked them.
"""

import re
import time


class _Member:
    """A website member who may not be online: enough of a player for the rank and plan lookups."""

    def __init__(self, xuid, name):
        self.xuid = str(xuid or "")
        self.name = name
        self.is_op = False
        self.unique_id = None


LEAVE_GRACE_TICKS = 300   # 15 seconds: someone who reconnects straight away doesn't show up as left and joined again


class GameChat:
    def __init__(self, plugin):
        self.plugin = plugin
        self.shown = {}      # xuid -> name: who #Chat has been told is in the game
        self.leaving = {}    # xuid -> marker: who just left (their "left the game" line waits a moment in case they come right back)

    # ---------- joining and leaving: small lines in #Chat ("Steve joined the game") ----------
    def presence(self, event, xuid, name, text=""):
        voice = getattr(self.plugin, "_voice", None)
        if voice is None:
            return
        msg = {"type": "gamepresence", "event": event, "xuid": str(xuid), "name": name}
        if text:
            msg["text"] = text[:60]
        voice.send_json(msg)

    def on_join(self, player, own_message=""):
        """own_message: the player's own join message (the Store cosmetic), shown instead of "joined the game"."""
        xuid = str(player.xuid)
        if not xuid:
            return
        self.leaving.pop(xuid, None)       # back before their "left" line went out: nothing to show for either
        if xuid in self.shown:
            self.shown[xuid] = player.name
            return
        self.shown[xuid] = player.name
        self.presence("join", xuid, player.name, own_message)

    def on_quit(self, player):
        xuid = str(player.xuid)
        if xuid not in self.shown:         # never announced (kicked on the way in): nothing to take back
            return
        marker = object()
        self.leaving[xuid] = marker
        name = player.name

        def later():
            if self.leaving.get(xuid) is marker:   # still gone
                self.leaving.pop(xuid, None)
                self.shown.pop(xuid, None)
                self.presence("leave", xuid, name)
        try:
            self.plugin.server.scheduler.run_task(self.plugin, later, delay=LEAVE_GRACE_TICKS)
        except Exception:
            later()

    def to_website(self, player, text):
        voice = getattr(self.plugin, "_voice", None)
        text = str(text or "").strip()
        if voice is None or not text:
            return
        voice.send_json({"type": "gamechat", "xuid": str(player.xuid), "name": player.name, "text": text[:500]})

    def lines(self, name, xuid, text):
        """The chat line(s) for a website message, in the same style as game chat."""
        ranks = self.plugin.ranks
        who = _Member(xuid, name)
        try:
            from endstone_galaxylink.ranks import tag_spec
            style = ranks.display_tag(who) if xuid else None
            pics = getattr(self.plugin, "ranktags", None)
            badge = pics.glyphs_for(tag_spec(style)) if pics is not None and pics.chat_pictures and style else None
            if badge:
                now = time.time()
                last = getattr(self.plugin, "_last_chat", None)
                out = []
                key = who.xuid or f"web:{name}"
                if not last or last[0] != key or now - last[1] > 120:
                    out.append(ranks.chat_header(who))
                self.plugin._last_chat = (key, now)
                return out + [f"§f{text}"]
            return [ranks.chat_format(who).format(name, text)]
        except Exception as e:
            self.plugin.logger.warning(f"Website chat format failed: {e}")
            return [f"§f§l{name}§r§7:§r {text}"]

    def from_website(self, msg):
        name = re.sub("§.?", "", str(msg.get("name") or ""))[:32]
        text = re.sub("§.?", "", str(msg.get("text") or "")).strip()[:500]  # no color codes from the website
        if not name or not text:
            return
        streets, found = getattr(self.plugin, "streets", None), False
        if streets is not None:
            text, found = streets.mark(text, name)    # addresses in green
        lines = self.lines(name, msg.get("xuid"), text)
        for p in self.plugin.server.online_players:
            for line in lines:
                try:
                    p.send_message(line)
                except Exception:
                    pass
        if found:
            streets.hint()
        self.plugin.logger.info(f"<{name}> {text}")
