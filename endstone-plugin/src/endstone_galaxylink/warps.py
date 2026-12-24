"""Warps: public teleport points. Galaxy Pro+ members can set one warp (at their shop or build) with
/setwarp <name>; everyone can visit it with /warp <name>, or pick one from the /warp list. /delwarp removes
your own warp; staff can remove anyone's (/delwarp <name>)."""

import json
import re
import time

from endstone.form import ActionForm

from endstone_galaxylink import ui

from endstone_galaxylink.teleport import where

NAME_RE = re.compile(r"^[A-Za-z0-9_-]{3,16}$")


class Warps:
    def __init__(self, plugin):
        self.plugin = plugin
        self.db = plugin.economy.db
        self.db.execute("CREATE TABLE IF NOT EXISTS warps (owner TEXT PRIMARY KEY, owner_name TEXT, name TEXT UNIQUE COLLATE NOCASE, "
                        "data TEXT, created REAL, visits INTEGER DEFAULT 0)")
        self.db.execute("CREATE TABLE IF NOT EXISTS warp_visits (owner TEXT, t REAL)")
        self.db.commit()

    # ---------- popular this week ----------
    def log_visit(self, owner):
        self.db.execute("UPDATE warps SET visits = visits + 1 WHERE owner = ?", (owner,))
        self.db.execute("INSERT INTO warp_visits (owner, t) VALUES (?, ?)", (owner, time.time()))
        self.db.execute("DELETE FROM warp_visits WHERE t < ?", (time.time() - 8 * 86400,))
        self.db.commit()

    def popular(self, top=3, least=2):
        """The most-visited warps in the last 7 days (owners), at least `least` visits each."""
        rows = self.db.execute("SELECT owner, COUNT(*) AS n FROM warp_visits WHERE t > ? GROUP BY owner HAVING n >= ? ORDER BY n DESC LIMIT ?",
                               (time.time() - 7 * 86400, least, top)).fetchall()
        return {r[0]: r[1] for r in rows}

    # ---------- reading ----------
    def all(self):
        rows = self.db.execute("SELECT owner, owner_name, name, data, visits FROM warps ORDER BY visits DESC, name").fetchall()
        return [{"owner": r[0], "ownerName": r[1], "name": r[2], "spot": json.loads(r[3]), "visits": r[4]} for r in rows]

    def of(self, xuid):
        r = self.db.execute("SELECT owner, owner_name, name, data, visits FROM warps WHERE owner = ?", (str(xuid),)).fetchone()
        return {"owner": r[0], "ownerName": r[1], "name": r[2], "spot": json.loads(r[3]), "visits": r[4]} if r else None

    def find(self, name):
        r = self.db.execute("SELECT owner, owner_name, name, data, visits FROM warps WHERE name = ?", (str(name),)).fetchone()
        return {"owner": r[0], "ownerName": r[1], "name": r[2], "spot": json.loads(r[3]), "visits": r[4]} if r else None

    def is_pro(self, player):
        plans = getattr(self.plugin, "plans", None)
        return bool(plans and plans.plan_key(player) == "pro")

    # ---------- commands ----------
    def warp(self, player, args):
        name = " ".join(args).strip()
        if not name:
            return self.menu(player)
        w = self.find(name)
        if w is None:
            return player.send_message(f"§cThere's no warp called {name}. §7Type /warp to see them all.")
        self.log_visit(w["owner"])
        self.plugin.teleports.go(player, lambda: (self.find(w["name"]) or {}).get("spot"), f"{w['ownerName']}'s warp {w['name']}")

    def menu(self, player):
        warps = self.all()
        if not warps:
            return ui.empty_page(self.plugin, player, "phone", "Warps", "Places players made",
                                 ["§fNo warps yet.", "§7Galaxy Pro+ members can make one", "§7where they stand with /setwarp."])
        form = ActionForm(title=ui.title("Warps", "social"), content=ui.intro(f"{len(warps)} public place{'s' if len(warps) != 1 else ''} made by players. Tap one to go there.", divider=False))
        for w in warps[:60]:
            form.add_button(ui.button(w["name"], f"by {w['ownerName']} · {w['visits']} visit{'s' if w['visits'] != 1 else ''}"), icon="textures/ui/gsmp_mi_map",
                            on_click=lambda p, n=w["name"]: self.warp(p, [n]))
        ui.close(form)
        player.send_form(form)

    def set_warp(self, player, args):
        if not self.is_pro(player) and not player.is_op:
            return player.send_message("§cWarps are a §dGalaxy Pro+§c perk. §7See galaxymc.us/store.")
        name = "_".join(" ".join(args).split())
        if not NAME_RE.match(name):
            return player.send_message("§cUse /setwarp <name>: 3 to 16 letters, numbers, - or _ (e.g. /setwarp MyShop).")
        bw = getattr(self.plugin, "bedwars", None)
        if bw is not None and bw.playing(player):
            return player.send_message("§cYou can't set a warp in a Bedwars game.")
        taken = self.find(name)
        if taken and taken["owner"] != str(player.xuid):
            return player.send_message(f"§cThe name {name} is already taken. Pick another one.")
        filt = getattr(self.plugin, "chatfilter", None)
        if filt is not None and filt.bad_spans(name.replace("_", " ").replace("-", " ")):
            return player.send_message("§cThat name isn't allowed.")
        old = self.of(player.xuid)
        self.db.execute("INSERT OR REPLACE INTO warps (owner, owner_name, name, data, created, visits) VALUES (?,?,?,?,?,?)",
                        (str(player.xuid), player.name, name, json.dumps(where(player)), time.time(), old["visits"] if old else 0))
        self.db.commit()
        if old and old["name"] != name:
            self.unfeature(old["name"])   # renamed: the old name isn't featured any more
        msg = f"moved and renamed to §e{name}" if old and old["name"] != name else ("moved here" if old else f"§e{name}§a is ready")
        player.send_message(f"§aYour warp {msg}. §7Anyone can visit with §e/warp {name}§7.")

    def unfeature(self, name):
        """A deleted or renamed warp leaves the Featured Warps (so a new warp with that name isn't featured by mistake)."""
        eco = self.plugin.economy
        cur = eco.get_config("featured_warps") or []
        keep = [n for n in cur if str(n).lower() != str(name).lower()]
        if len(keep) != len(cur):
            eco.set_config("featured_warps", keep)

    def del_warp(self, player, args):
        name = " ".join(args).strip()
        staff = player.is_op or self.plugin.moderation.is_staff(player)
        w = self.find(name) if name else self.of(player.xuid)
        if w is None:
            return player.send_message("§7You don't have a warp." if not name else f"§cThere's no warp called {name}.")
        if w["owner"] != str(player.xuid) and not staff:
            return player.send_message("§cYou can only delete your own warp.")
        self.db.execute("DELETE FROM warps WHERE owner = ?", (w["owner"],))
        self.db.commit()
        self.unfeature(w["name"])
        player.send_message(f"§aDeleted the warp {w['name']}" + (f" (by {w['ownerName']})." if w["owner"] != str(player.xuid) else "."))
