"""Player profiles: crouch (sneak) and tap another player, or type /profile <name> (or /whois), to see their profile.

From the game: rank, plan, playtime, money, streak, blocks mined, Bedwars wins, achievements, warp.
From galaxymc.us (asked in the background, kept for a few minutes): the companies they own or work at, their badges,
their website role (Moderator, Admin...), their bio and what they like to play, and how many friends they have.
Players who are offline have a profile too: it comes from the website alone.
"""

import threading
import time

from endstone.form import ActionForm

from endstone_galaxylink import ui

from endstone_galaxylink.progress import ACHIEVEMENTS, dollars


DIVIDER_LINE = ui.DIVIDER
WEB_KEEP = 300   # seconds a website profile is kept


def fmt_hours(seconds):
    seconds = int(seconds or 0)
    return f"{seconds // 3600}h {seconds % 3600 // 60}m"


def web_lines(web):
    """The website part of a profile (plain text, easy to test). web: the "player" of /api/plugin/profile, or None."""
    if not web:
        return []
    out = []
    if web.get("role"):
        out.append(ui.kv("Staff role", web["role"], 14))
    comps = web.get("companies") or []
    if comps:
        out.append(ui.kv("Company", ", ".join(f"{c.get('title') or 'Employee'} at {c.get('name')}" if c.get("title") != "Founder"
                                               else f"Founder of {c.get('name')}" for c in comps[:3]), 14))
    if web.get("linked"):
        out.append(ui.kv("Friends", f"{int(web.get('friends') or 0):,}", 14))
    lines = ["\n".join(out)] if out else []
    badges = web.get("badges") or []
    if badges:
        lines.append("§7Badges  §f" + ", ".join(badges[:8]) + (f" §7+{len(badges) - 8} more" if len(badges) > 8 else ""))
    if web.get("bio"):
        lines.append(f"§o§f\"{web['bio']}\"§r")
    if web.get("interests"):
        lines.append("§7Likes to play  §f" + ", ".join(web["interests"][:5]))
    return lines


class PlayerCards:
    def __init__(self, plugin):
        self.plugin = plugin
        self.last = {}  # viewer uuid -> time of the last card (a tap can fire twice)
        self.web = {}   # xuid or lower-case name -> (time, website profile or None)

    def on_interact(self, event):
        """Crouching and tapping a player shows their card. Returns True when it did."""
        viewer = event.player
        if not viewer.is_sneaking:
            return False
        actor = event.actor
        aid = getattr(actor, "unique_id", None) if actor is not None else None
        target = next((p for p in self.plugin.server.online_players if aid is not None and p.unique_id == aid), None)
        if target is None or target.unique_id == viewer.unique_id:
            return False
        bw = getattr(self.plugin, "bedwars", None)
        if bw is not None and bw.playing(viewer):
            return False  # not during Bedwars
        now = time.monotonic()
        if now - self.last.get(str(viewer.unique_id), 0) < 1.0:
            event.is_cancelled = True
            return True
        self.last[str(viewer.unique_id)] = now
        event.is_cancelled = True
        self.show(viewer, target)
        return True

    def command(self, sender, args):
        name = " ".join(args).strip().strip('"').lstrip(".").lower()
        if not name:
            return self.show(sender, sender)
        online = list(self.plugin.server.online_players)
        target = next((p for p in online if p.name.lower() == name), None) or next((p for p in online if p.name.lower().startswith(name)), None)
        if target is not None:
            return self.show(sender, target)
        self.show_offline(sender, name)

    # ---------- the website ----------
    def fetch(self, key, body, viewer, then):
        """then(fresh viewer, website profile or None) on the main thread, if the viewer is still online."""
        hit = self.web.get(key)
        if hit and time.time() - hit[0] < WEB_KEEP:
            return then(viewer, hit[1])
        who = viewer.unique_id

        def run():
            web = None
            try:
                status, data = self.plugin._request("/api/plugin/profile", body)
                if status == 200 and isinstance(data, dict) and data.get("ok"):
                    web = data.get("player") if data.get("found") else False
            except Exception:
                web = None

            def back():
                if web is not None:
                    self.web[key] = (time.time(), web)
                    if len(self.web) > 300:   # keep it small
                        for k in sorted(self.web, key=lambda k: self.web[k][0])[:100]:
                            self.web.pop(k, None)
                from endstone_galaxylink.safety import alive
                v = alive(self.plugin, who)
                if v is not None:
                    then(v, web)
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=run, daemon=True).start()

    # ---------- the profile ----------
    def show(self, viewer, target):
        tuid, txuid = target.unique_id, str(target.xuid)

        def go(v, web):
            from endstone_galaxylink.safety import alive
            t = alive(self.plugin, tuid)
            if t is None:
                return self.show_offline(v, None, web or None)
            self.render(v, t, web or None)
        self.fetch(txuid, {"xuid": txuid}, viewer, go)

    def render(self, viewer, target, web=None):
        from endstone_galaxylink.ranks import tag_text, name_text
        ranks = self.plugin.ranks
        style = ranks.display_tag(target)
        tag = tag_text(style) + "§r " if style else ""
        plans = getattr(self.plugin, "plans", None)
        plan_key = plans.plan_key(target) if plans else "free"
        plan_name = {"plus": "§bGalaxy+", "pro": "§dGalaxy Pro+"}.get(plan_key, "§7Galaxy Free")
        s = self.plugin.progress.stats(target)
        warp = self.plugin.warps.of(str(target.xuid)) if getattr(self.plugin, "warps", None) else None
        bw = int(s.get("bw_wins", 0))
        parts = [
            f"{tag}{name_text(target.name, style, True)}§r\n{plan_name}§r  §a● Online\n{DIVIDER_LINE}",
            *web_lines(web),
            "\n".join([ui.kv("Playtime", fmt_hours(s["playtime"]), 14), ui.kv("Money", dollars(self.plugin.economy.get(target.xuid)), 14),
                        ui.kv("Streak", f"{s['streak']} (best {s['best_streak']})", 14), ui.kv("Blocks mined", f"{s['mined']:,}", 14),
                        ui.kv("Bedwars wins", f"{bw:,}", 14)]),
            f"{ui.meter(len(s['achievements']), len(ACHIEVEMENTS), 12, '§d')}  §7achievements",
        ]
        if warp:
            parts.append(f"§7Warp  §e/warp {warp['name']}")
        parts.append(f"§7Full profile: §bgalaxymc.us/player/{target.name.replace(' ', '%20')}")
        form = ActionForm(title=ui.title(target.name, "social"), content=ui.page(parts))
        if target is not viewer and str(target.xuid) != str(viewer.xuid):
            tname = target.name   # read now: the button is tapped later, and by then that player may have left (a stale player object can crash the server)
            form.add_button(ui.button("Ask to teleport to them", "They get a request to accept"), icon="textures/ui/gsmp_mi_users",
                            on_click=lambda p: self.plugin.teleports.request(p, [tname], "to"))
            if warp:
                form.add_button(ui.button("Visit their warp", f"/warp {warp['name']}"), icon="textures/ui/gsmp_mi_map",
                                on_click=lambda p: self.plugin.warps.warp(p, [warp["name"]]))
            self.friend_button(form, viewer, str(target.xuid), tname, web)
        ui.close(form)
        viewer.send_form(form)

    def friend_button(self, form, viewer, xuid, name, web):
        social = getattr(self.plugin, "social", None)
        if social is None or not web or not web.get("linked") or not social.linked(viewer):
            return
        if xuid in {f.get("xuid") for f in social.friends(viewer)}:
            return
        form.add_button(ui.button("Add friend", "They get a friend request"), icon="textures/ui/gsmp_mi_add",
                        on_click=lambda p: (ui.say(p, "info", f"Sending a friend request to {name}..."), social.act(p, "request", username=name)))

    def show_offline(self, viewer, name, web=None):
        """A profile from the website alone (the player isn't online)."""
        if web is None and name:
            return self.fetch(name, {"name": name}, viewer, lambda v, w: self.show_offline(v, None, w) if w else
                              v.send_message(f"§7Nobody called {name} has joined GalaxySMP yet." if w is False
                                             else "§7Couldn't load that profile right now. Try again in a moment."))
        if not web:
            return
        st = web.get("stats") or {}
        last = web.get("lastSeen")
        parts = [f"§l§f{web.get('name')}§r\n§8○ Offline" + (f" §7· last played {str(last)[:10]}" if last else "") + f"\n{DIVIDER_LINE}",
                 *web_lines(web),
                 "\n".join([ui.kv("Playtime", fmt_hours(st.get("playtime")), 14),
                            ui.kv("Money", dollars(st["money"]) if st.get("money") is not None else "-", 14),
                            ui.kv("Streak", f"{st.get('streak', 0)} (best {st.get('bestStreak', 0)})", 14),
                            ui.kv("Blocks mined", f"{int(st.get('mined') or 0):,}", 14)]),
                 f"{ui.meter(int(st.get('achievements') or 0), len(ACHIEVEMENTS), 12, '§d')}  §7achievements",
                 f"§7Full profile: §bgalaxymc.us/player/{str(web.get('name')).replace(' ', '%20')}"]
        form = ActionForm(title=ui.title(web.get("name") or "Profile", "social"), content=ui.page(parts))
        if str(web.get("xuid")) != str(viewer.xuid):
            self.friend_button(form, viewer, str(web.get("xuid")), web.get("name"), web)
        ui.close(form)
        viewer.send_form(form)
