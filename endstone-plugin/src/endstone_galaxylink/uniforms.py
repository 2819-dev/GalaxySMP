"""Work uniforms: police, firefighters, chefs and cashiers put on their uniform when a shift starts (2.179).

    Start a shift   Search > "Work shift" (or the Police menu). You pick one of the jobs you have:
                      Police        a Police Officer or Chief (police.py roles)
                      Firefighter   a firefighter (the fire department: plugin.fire.is_firefighter(player))
                      Chef          a business employee titled Chef or Cook, or a Founder / Co-Founder
                      Cashier       a business employee titled Cashier, or a Founder / Co-Founder
                    Whatever is in the four armor slots is saved FIRST (to the database, with its enchantments and
                    names), then the uniform goes on. Uniform pieces are locked in their slot (they can't be taken off,
                    dropped or put in a chest) and stay on through death.
    End a shift     the same menu. The uniform is removed and the saved clothes or armor go back in their slots
                    (anything in the way goes to the inventory, or at the player's feet if it's full).
    Safety          leaving the game (or a server restart) ends the shift: the saved clothes come back the next time
                    they join. While a minigame has their inventory put away (Bedwars, PvP, the Build Contest...), the
                    clothes go to that minigame's "kept for later" store (money.GIVE_HOOKS) instead. A uniform piece found on anyone who isn't on a shift is removed.
                    Losing the job (a police officer let go) ends the shift by itself.
"""
import json
import time

from endstone.form import ActionForm

from endstone_galaxylink import fashion_catalog as C
from endstone_galaxylink import money, ui

CONFIG = "uniform_shifts"     # xuid -> {job, name, since, saved: {slot: item snapshot}}
ARMOR = {"head": "helmet", "chest": "chestplate", "legs": "leggings", "feet": "boots"}
LOCK = '{"item_lock":{"mode":"lock_in_slot"},"keep_on_death":{}}'
ICON = "textures/ui/gsmp_mi_shirt"
JOB_ICON = {"police": "textures/ui/gsmp_mi_shield", "firefighter": "textures/ui/gsmp_mi_flame",
            "chef": "textures/ui/gsmp_mi_apple", "cashier": "textures/ui/gsmp_mi_store"}
JOB_TITLE = {"police": "Police", "firefighter": "Firefighter", "chef": "Chef", "cashier": "Cashier"}
TITLE_WORDS = {"chef": ("chef", "cook"), "cashier": ("cashier",)}


def business_jobs(companies):
    """Chef / cashier from a player's /api/stocks entries: Founders and Co-Founders can do both, employees by job title."""
    out = set()
    for c in companies or []:
        role = c.get("role")
        if role in ("founder", "cofounder"):
            out |= set(TITLE_WORDS)
        elif role == "employee":
            title = str(c.get("title") or "").lower()
            out |= {job for job, words in TITLE_WORDS.items() if any(w in title for w in words)}
    return out


def mins(seconds):
    m = int(seconds // 60)
    return f"{m // 60} h {m % 60} min" if m >= 60 else f"{m} min"


class Uniforms:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.shifts = dict(self.eco.get_config(CONFIG) or {})

    def save(self):
        self.eco.set_config(CONFIG, self.shifts)

    def on_shift(self, player):
        return self.shifts.get(str(player.xuid))

    # ---------- who can wear what ----------
    def local_jobs(self, player):
        out = set()
        police = getattr(self.plugin, "police", None)
        try:
            if police is not None and police.role(player.xuid) in ("officer", "chief"):
                out.add("police")
        except Exception:
            pass
        fire = getattr(self.plugin, "fire", None)
        try:
            if fire is not None and fire.is_firefighter(player):
                out.add("firefighter")
        except Exception:
            pass
        if player.is_op:   # staff can try every uniform
            out |= set(C.UNIFORMS)
        return out

    def jobs_for(self, player, then):
        """then(p, jobs): the uniforms this player may put on."""
        jobs = self.local_jobs(player)
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return then(player, jobs)

        def got(p, data):
            then(p, jobs | (business_jobs(data.get("companies")) if data.get("ok", True) else set()))
        biz.ask(player, "GET", "/api/stocks", None, got, busy=False)

    # ---------- the menu ----------
    def menu(self, player, back=None):
        cur = self.on_shift(player)
        if cur:
            job = cur["job"]
            form = ActionForm(title=ui.title("Work shift"), content=ui.page([
                ui.intro("You're on shift. Your own clothes are kept safe and come back when it ends."),
                "\n".join([ui.kv("Job", JOB_TITLE.get(job, job)), ui.kv("On shift for", mins(time.time() - cur.get("since", time.time())))])]))
            form.add_button(ui.button("End my shift", "Take off the uniform"), icon="textures/ui/gsmp_mi_close",
                            on_click=lambda p: self.end(p, "Shift over. Your own clothes are back."))
            if back:
                ui.back(form, back)
            else:
                ui.close(form)
            return player.send_form(form)
        self.jobs_for(player, lambda p, jobs: self.start_menu(p, jobs, back))

    def start_menu(self, player, jobs, back=None):
        lines = [ui.intro("Start a shift to put on your work uniform. What you're wearing now is kept safe until the shift ends.")]
        if not jobs:
            lines.append("§7You don't have a job with a uniform yet: police officers, firefighters, and chefs or cashiers "
                         "hired by a business (their job title says Chef, Cook or Cashier).")
        form = ActionForm(title=ui.title("Work shift"), content=ui.page(lines))
        for job in C.UNIFORMS:
            if job in jobs:
                form.add_button(ui.button(f"Start shift: {JOB_TITLE[job]}", " · ".join(p["name"] for p in C.UNIFORMS[job]["pieces"].values())),
                                icon=JOB_ICON.get(job, ICON), on_click=lambda p, j=job: self.start(p, j))
        if back:
            ui.back(form, back)
        else:
            ui.close(form)
        player.send_form(form)

    # ---------- starting and ending ----------
    def start(self, player, job):
        if job not in C.UNIFORMS:
            return
        if self.on_shift(player):
            return ui.say(player, "info", "You're already on shift.")
        inv = player.inventory
        saved = {}
        for slot, attr in ARMOR.items():
            stack = getattr(inv, attr, None)
            if stack is not None and not C.is_uniform(money.item_id(stack)):
                saved[slot] = money.snapshot(stack)
        # saved to the database before anything is taken off, so nothing can be lost
        self.shifts[str(player.xuid)] = {"job": job, "name": player.name, "since": time.time(), "saved": saved}
        self.save()
        for attr in ARMOR.values():
            try:
                setattr(inv, attr, None)
            except Exception:
                pass
        if not self.dress(player, job):
            return self.end(player, "Sorry, the uniform didn't go on. Your clothes are back.")
        ui.say(player, "good", f"Shift started: {JOB_TITLE[job]}. End it from Search > Work shift.")
        try:
            player.send_popup(f"§a{JOB_TITLE[job]} shift started")
        except Exception:
            pass

    def dress(self, player, job):
        server = self.plugin.server
        who = player.name.replace('"', "")
        ok = True
        for slot in C.SLOTS:
            item = C.uniform_id(job, slot)
            try:
                server.dispatch_command(server.command_sender,
                                        f'replaceitem entity "{who}" slot.armor.{slot} 0 {item} 1 0 {LOCK}')
            except Exception as e:
                self.plugin.logger.warning(f"Uniform: couldn't put on {item}: {e}")
                ok = False
        return ok

    def strip(self, player):
        """Removes every uniform piece from the armor slots and the inventory."""
        inv = player.inventory
        for attr in ARMOR.values():
            try:
                stack = getattr(inv, attr, None)
                if stack is not None and C.is_uniform(money.item_id(stack)):
                    setattr(inv, attr, None)
            except Exception:
                pass
        try:
            for i in range(inv.size):
                stack = inv.get_item(i)
                if stack is not None and C.is_uniform(money.item_id(stack)):
                    inv.set_item(i, None)
        except Exception:
            pass
        try:
            off = inv.item_in_off_hand
            if off is not None and C.is_uniform(money.item_id(off)):
                inv.item_in_off_hand = None
        except Exception:
            pass

    def end(self, player, message=None):
        cur = self.shifts.get(str(player.xuid))
        self.strip(player)
        if cur:
            inv = player.inventory
            back = []
            for slot, snap in (cur.get("saved") or {}).items():
                try:
                    back.append((slot, money.rebuild(snap)))
                except Exception as e:   # kept for staff to give back by hand, never just forgotten
                    self.plugin.logger.warning(f"Uniform: couldn't rebuild {snap.get('id')} for {player.name}: {e}")
                    lost = dict(self.eco.get_config("uniform_lost") or {})
                    lost.setdefault(str(player.xuid), []).append(snap)
                    self.eco.set_config("uniform_lost", lost)
            if back and self.kept_by_minigame(player, [st for _, st in back]):
                back = []
            extra = []
            for slot, stack in back:
                attr = ARMOR.get(slot)
                try:
                    if attr and getattr(inv, attr, None) is None:
                        setattr(inv, attr, stack)
                        continue
                except Exception:
                    pass
                extra.append(stack)
            if extra:
                money.give(player, extra)
            # forgotten only once everything is handed back
            self.shifts.pop(str(player.xuid), None)
            self.save()
        if message:
            ui.say(player, "good", message)

    @staticmethod
    def kept_by_minigame(player, stacks):
        """True when a minigame has this player's real inventory put away and keeps these for after the game."""
        for hook in money.GIVE_HOOKS + ([money.GIVE_HOOK] if money.GIVE_HOOK is not None else []):
            try:
                if hook(player, stacks):
                    return True
            except Exception:
                pass
        return False

    # ---------- events ----------
    def on_join(self, player):
        if self.on_shift(player):
            self.end(player, "Your shift ended when you left. Your own clothes are back.")
        else:
            self.strip(player)

    def tick(self):
        """Every few seconds: a shift ends when the job is gone (police let go), and stray uniform pieces are removed."""
        for p in list(self.plugin.server.online_players):
            try:
                cur = self.on_shift(p)
                if cur:
                    if cur["job"] in ("police", "firefighter") and cur["job"] not in self.local_jobs(p):
                        self.end(p, "Your shift ended: you no longer have that job. Your own clothes are back.")
                else:
                    self.strip(p)
            except Exception as e:
                self.plugin.logger.warning(f"Uniform check for {p.name}: {e}")

    def command(self, sender, args):
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"On shift: {', '.join(r['name'] + ' (' + r['job'] + ')' for r in self.shifts.values()) or 'nobody'}")
        self.menu(sender)
