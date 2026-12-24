"""Player towns (made and run on galaxymc.us: Community > #Town Chat).

The website sends every town (name, colour, mayor, people by Minecraft id). In game:
  - /town shows your town and who's online; /town <message> talks in the town chat (also on the website, and the other way round);
  - a plot owner can share a plot with their town from the Plot Manager: then every citizen, official and the mayor can build there.
    Sharing stops by itself when the owner leaves the town (or the town closes).
  - town government (run on the website): building permits (when the town requires them, a citizen needs an approved permit
    for a shared plot to build there), utilities (power off = no machines, water off = no water on the town's shared plots;
    unpaid bills cut both), and level perks: /town warp + /town setwarp (level 2), /town announce (level 4).
  - local laws the town votes for on the website, on its shared plots: No PvP, Curfew (10 PM to 6 AM Eastern, people from
    outside the town can't come onto the town's plots) and No fire (no flint and steel or fire charges).
"""

import time
from datetime import datetime
try:
    from zoneinfo import ZoneInfo
    EASTERN = ZoneInfo("America/New_York")
except Exception:   # no time zone data: fall back to UTC-5
    from datetime import timedelta, timezone
    EASTERN = timezone(timedelta(hours=-5))

CURFEW = (22, 6)   # 10 PM to 6 AM, Eastern time

from endstone.form import ActionForm

from endstone_galaxylink import ui


class Towns:
    def __init__(self, plugin):
        self.plugin = plugin
        saved = plugin.economy.get_config("towns_cache") or {}
        self.load(saved.get("towns") or [])
        self.safe = {}   # player uuid -> last spot outside a town under curfew (to send visitors back to)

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
                    "officials": [str(x) for x in (t.get("officials") or [])][:200],
                    "level": int(t.get("level") or 1) if str(t.get("level") or "1").isdigit() else 1,
                    "power": t.get("power", True) is not False, "water": t.get("water", True) is not False, "cut": bool(t.get("cut")),
                    "permits_required": bool(t.get("permitsRequired")),
                    "permits": {(str(x.get("plot")), str(x.get("xuid"))) for x in (t.get("permits") or [])[:2000] if isinstance(x, dict)},
                    "warp": t.get("warp") if isinstance(t.get("warp"), dict) else None,
                    "laws": {str(x) for x in (t.get("laws") or [])[:10]}}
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
        return self.xuid_may_build(player.xuid, plot)

    def xuid_may_build(self, xuid, plot):
        tid = plot.get("town")
        if not tid:
            return False
        t = self.town_of(xuid)
        if t is None or t["id"] != tid or str(plot.get("owner") or "") not in t["members"]:
            return False
        if t["permits_required"]:   # big builds need a permit approved by the mayor and staff
            return (str(plot.get("id")), str(xuid)) in t["permits"]
        return True

    # ---------- local laws ----------
    def town_of_plot(self, plot):
        tid = plot.get("town") if plot else None
        return self.towns.get(tid) if tid else None

    def law(self, plot, name):
        t = self.town_of_plot(plot)
        return t if t is not None and name in t["laws"] else None

    def no_pvp(self, plot):
        return self.law(plot, "no_pvp") is not None

    def no_fire(self, plot, item_type):
        it = str(item_type).split(":")[-1]
        t = self.law(plot, "no_fire")
        return f"§cFire is against the law in {t['name']}." if t is not None and it in ("flint_and_steel", "fire_charge") else None

    @staticmethod
    def curfew_now():
        h = datetime.now(EASTERN).hour
        return h >= CURFEW[0] or h < CURFEW[1]

    def patrol(self, player, plot):
        """Every second: people from outside the town are sent back when they come onto its plots during the curfew."""
        key = str(player.unique_id)
        t = self.law(plot, "curfew")
        if t is None or player.is_op or str(player.xuid) in t["members"] or not self.curfew_now():
            if plot is None or not plot.get("town"):
                from endstone_galaxylink.teleport import where
                self.safe[key] = where(player)
            return False
        spot = self.safe.get(key)
        tp = getattr(self.plugin, "teleports", None)
        if spot and tp is not None:
            try:
                player.teleport(tp.location(spot))
            except Exception:
                pass
        player.send_message(f"§c{t['name']} has a curfew from 10 PM to 6 AM (Eastern): only its citizens can be on its plots now.")
        return True

    # ---------- utilities ----------
    POWERED = ("furnace", "smoker", "hopper", "dropper", "dispenser", "crafter", "lever", "button", "pressure_plate", "redstone",
               "repeater", "comparator", "observer", "piston", "daylight_detector", "note_block", "jukebox", "lamp", "rail", "beacon", "bell")

    def utility_block(self, plot, block_type, item_type=""):
        """On a town's shared plot: why this can't be used right now (power or water is off), or None."""
        tid = plot.get("town") if plot else None
        t = self.towns.get(tid) if tid else None
        if t is None:
            return None
        b = str(block_type).split(":")[-1]
        it = str(item_type).split(":")[-1]
        why = " (the utility bill is unpaid)" if t["cut"] else ""
        if not t["power"] and any(k in b for k in self.POWERED):
            return f"§cThe power is off in {t['name']}{why}."
        if not t["water"] and (it == "water_bucket" or "cauldron" in b):
            return f"§cThe water is off in {t['name']}{why}."
        return None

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
            return ui.empty_page(self.plugin, player, "towns", "Town", "Your town, its warp and its news",
                                 ["§fYou're not in a town yet.", "§7Found or join one on galaxymc.us", "§7(Community > #Town Chat)."])
        shared = plot.get("town") == t["id"]
        content = ui.page([ui.intro(plots.label(plot)),
                           f"§fShared with {t['name']}." if shared else
                           f"§7Share this plot with §f{t['name']}§7: every citizen, official and the mayor can build here. "
                           "You stay the owner, and you can stop sharing at any time."])
        form = ActionForm(title=ui.app_title("towns", "Share with my town", "build"), content=content)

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
        words = [str(a) for a in args]
        first = words[0].lower() if words else ""
        if first == "warp" and len(words) == 1:
            return self.warp(player, t)
        if first == "setwarp" and len(words) == 1:
            return self.set_warp(player, t)
        if first == "announce" and len(words) > 1:
            return self.announce(player, t, " ".join(words[1:]))
        text = " ".join(args).strip()
        if not text:
            names = ", ".join(sorted(p.name for p in self.online_members(t))) or "nobody"
            plots = getattr(self.plugin, "plots", None)
            shared = sum(1 for p in plots.plots.values() if p.get("town") == t["id"]) if plots else 0
            player.send_message(f"§fTown §b{t['name']}§7 · you're the §f{self.role_word(t, player.xuid)}§7 · {len(t['members'])} people, "
                                f"{shared} shared plot{'s' if shared != 1 else ''} · online: §f{names}§7.\n"
                                f"§7Level §f{t['level']}§7 · power {'§aon' if t['power'] else '§coff'}§7 · water {'§aon' if t['water'] else '§coff'}§7"
                                f"{' · §epermits required' if t['permits_required'] else ''}§7.\n"
                                "§7Type §e/town <message>§7 to talk in the town chat. Share a plot from your Plot Manager."
                                + (" §e/town warp§7 goes to the town." if t["level"] >= 2 else ""))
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

    def warp(self, player, t):
        if t["level"] < 2:
            player.send_message("§7The town warp comes at §flevel 2§7. The mayor can upgrade the town on galaxymc.us (#Town Chat > Treasury).")
            return
        w = t.get("warp")
        if not w:
            player.send_message("§7The mayor hasn't set a town warp yet (§e/town setwarp§7, standing in one of the town's shared plots).")
            return
        tp = getattr(self.plugin, "teleports", None)
        if tp is None:
            return
        tp.go(player, lambda: {"dim": w.get("dim") or "Overworld", "x": float(w.get("x") or 0), "y": float(w.get("y") or 64), "z": float(w.get("z") or 0)}, t["name"])

    def set_warp(self, player, t):
        if str(player.xuid) != t["mayor"]:
            player.send_message("§cOnly the mayor can set the town warp.")
            return
        if t["level"] < 2:
            player.send_message("§7The town warp comes at §flevel 2§7. Upgrade the town on galaxymc.us (#Town Chat > Treasury).")
            return
        plots = getattr(self.plugin, "plots", None)
        here = plots.at_player(player) if plots is not None else None
        if here is None or here.get("town") != t["id"]:
            player.send_message("§cStand in one of the town's shared plots to set the warp there.")
            return
        l = player.location
        self._send({"type": "town_warp", "townId": t["id"], "xuid": str(player.xuid), "dim": player.dimension.name,
                    "x": round(l.x, 1), "y": round(l.y, 1), "z": round(l.z, 1)})
        t["warp"] = {"dim": player.dimension.name, "x": round(l.x, 1), "y": round(l.y, 1), "z": round(l.z, 1)}
        player.send_message(f"§aThe {t['name']} warp is set here. Everyone in the town can use §e/town warp§a.")

    def announce(self, player, t, text):
        if str(player.xuid) != t["mayor"]:
            player.send_message("§cOnly the mayor can make town announcements.")
            return
        if t["level"] < 4:
            player.send_message("§7Town announcements come at §flevel 4§7. Upgrade the town on galaxymc.us (#Town Chat > Treasury).")
            return
        filt = getattr(self.plugin, "chatfilter", None)
        if filt is not None and hasattr(filt, "clean"):
            try:
                text = filt.clean(text)
            except Exception:
                pass
        text = text[:120]
        for p in self.online_members(t):
            try:
                p.send_title(f"§b{t['name']}", f"§f{text}")
            except Exception:
                pass
            p.send_message(f"§b[{t['name']}] §6Mayor's announcement§7: §f{text}")
        self._send({"type": "towntalk", "townId": t["id"], "xuid": str(player.xuid), "name": player.name, "text": f"📢 {text}"})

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
