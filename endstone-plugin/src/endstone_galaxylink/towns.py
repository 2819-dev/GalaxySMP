"""Player towns (made and run on galaxymc.us: Community > #Town Chat).

The website sends every town (name, colour, mayor, people by Minecraft id). In game:
  - /town shows your town and who's online; /town <message> talks in the town chat (also on the website, and the other way round);
  - a plot owner can share a plot with their town from the Plot Manager: then every citizen, official and the mayor can build there.
    Sharing stops by itself when the owner leaves the town (or the town closes).
"""

import time

from endstone.form import ActionForm

from endstone_galaxylink import ui


class Towns:
    def __init__(self, plugin):
        self.plugin = plugin
        saved = plugin.economy.get_config("towns_cache") or {}
        self.load(saved.get("towns") or [])

    def load(self, towns):
        self.towns = {}
        self.by_xuid = {}
        for t in towns[:2000]:
            try:
                tid = int(t["id"])
            except (KeyError, TypeError, ValueError):
                continue
            town = {"id": tid, "name": str(t.get("name") or "")[:28], "mayor": str(t.get("mayor") or ""),
                    "members": [str(x) for x in (t.get("members") or [])][:200],
                    "officials": [str(x) for x in (t.get("officials") or [])][:200]}
            self.towns[tid] = town
            for x in town["members"]:
                self.by_xuid[x] = town

    def update(self, msg):
        towns = msg.get("towns") or []
        self.load(towns)
        self.plugin.economy.set_config("towns_cache", {"towns": towns})
        self.check_plots()

    def town_of(self, xuid):
        return self.by_xuid.get(str(xuid))

    def role_word(self, town, xuid):
        x = str(xuid)
        return "Mayor" if x == town["mayor"] else "Government official" if x in town["officials"] else "Citizen"

    def may_build(self, player, plot):
        """A plot shared with a town: its people can build there (only while the plot's owner is still in that town)."""
        tid = plot.get("town")
        if not tid:
            return False
        t = self.town_of(player.xuid)
        return t is not None and t["id"] == tid and str(plot.get("owner") or "") in t["members"]

    def online_members(self, town):
        return [p for p in self.plugin.server.online_players if str(p.xuid) in town["members"]]

    def _send(self, msg):
        voice = getattr(self.plugin, "_voice", None)
        if voice is not None and getattr(voice, "ws", None):
            voice.send_json(msg)

    # ---------- shared plots ----------
    def report_plot(self, plot):
        size = f"{plot['x2'] - plot['x1'] + 1}x{plot['z2'] - plot['z1'] + 1}"
        self._send({"type": "town_plot", "plotId": str(plot["id"]), "townId": plot.get("town") or None,
                    "label": self.plugin.plots.label(plot), "ownerXuid": str(plot.get("owner") or ""), "ownerName": plot.get("owner_name") or "",
                    "size": size, "x": (plot["x1"] + plot["x2"]) // 2, "z": (plot["z1"] + plot["z2"]) // 2})

    def check_plots(self):
        """Stops sharing plots whose owner left the town (or whose town closed)."""
        plots = getattr(self.plugin, "plots", None)
        if plots is None:
            return
        for pid, plot in list(plots.plots.items()):
            tid = plot.get("town")
            if not tid:
                continue
            t = self.towns.get(tid)
            if t is None or str(plot.get("owner") or "") not in t["members"]:
                plot["town"] = None
                plots.save(pid)
                self.report_plot(plot)

    def share_menu(self, player, pid):
        plots = self.plugin.plots
        plot = plots.plots.get(pid)
        if not plot or plot.get("owner") != str(player.xuid):
            return
        t = self.town_of(player.xuid)
        if t is None:
            player.send_message("§7You're not in a town. §eFound or join one on galaxymc.us (Community > #Town Chat).")
            return
        shared = plot.get("town") == t["id"]
        content = ui.page([ui.intro(plots.label(plot)),
                           f"§fShared with {t['name']}." if shared else
                           f"§7Share this plot with §f{t['name']}§7: every citizen, official and the mayor can build here. "
                           "You stay the owner, and you can stop sharing at any time."])
        form = ActionForm(title=ui.title("Share with my town", "build"), content=content)

        def toggle(p):
            if not plots._owns(p, pid):
                return
            plot["town"] = None if shared else t["id"]
            plot["town_at"] = time.time()
            plots.save(pid)
            self.report_plot(plot)
            p.send_message(f"§a{plots.label(plot)} is {'no longer shared' if shared else 'now shared'} with {t['name']}.")
            plots.manage(p, pid)

        form.add_button(ui.button("Stop sharing" if shared else f"Share with {ui.clip(t['name'], 24)}",
                                  "Only you and your plot members can build" if shared else "Your town can build here", "§c" if shared else ""),
                        icon="textures/ui/gsmp_mi_castle", on_click=toggle)
        ui.back(form, lambda p: plots.manage(p, pid))
        player.send_form(form)

    # ---------- /town ----------
    def command(self, player, args):
        t = self.town_of(player.xuid)
        if t is None:
            player.send_message("§7You're not in a town. §eFound or join one on galaxymc.us (Community > #Town Chat).")
            return
        text = " ".join(args).strip()
        if not text:
            names = ", ".join(sorted(p.name for p in self.online_members(t))) or "nobody"
            plots = getattr(self.plugin, "plots", None)
            shared = sum(1 for p in plots.plots.values() if p.get("town") == t["id"]) if plots else 0
            player.send_message(f"§fTown §b{t['name']}§7 · you're the §f{self.role_word(t, player.xuid)}§7 · {len(t['members'])} people, "
                                f"{shared} shared plot{'s' if shared != 1 else ''} · online: §f{names}§7.\n"
                                "§7Type §e/town <message>§7 to talk in the town chat. Share a plot from your Plot Manager.")
            return
        moderation = getattr(self.plugin, "moderation", None)
        if moderation is not None and moderation.muted(player):
            player.send_message("§cYou can't send messages while you're muted.")
            return
        filt = getattr(self.plugin, "chatfilter", None)
        if filt is not None and hasattr(filt, "clean"):
            try:
                text = filt.clean(text)
            except Exception:
                pass
        text = text[:300]
        self.deliver(t, player.name, text, role=self.role_word(t, player.xuid))
        self._send({"type": "towntalk", "townId": t["id"], "xuid": str(player.xuid), "name": player.name, "text": text})

    def deliver(self, town, name, text, web=False, role=""):
        badge = " §6[Mayor]" if role == "Mayor" else " §9[Official]" if role == "Government official" else ""
        line = f"§b[{town['name']}]{badge} §8» §f{name}{' §8(web)' if web else ''}§7: §f{text}"
        for p in self.online_members(town):
            p.send_message(line)

    def from_website(self, msg):
        """A message written in the town's chat on the website."""
        try:
            t = self.towns.get(int(msg.get("townId")))
        except (TypeError, ValueError):
            return
        if t is not None:
            self.deliver(t, str(msg.get("name") or "?")[:32], str(msg.get("text") or "")[:300], web=True)
