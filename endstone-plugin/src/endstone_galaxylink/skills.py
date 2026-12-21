"""Skills: five levels that grow from what you do, whatever your /jobs job is, each with a small perk (2.160).

    Mining     stone and ores                     Haste I from level 10, Haste II at 20 (while holding a pickaxe)
    Farming    fully grown crops                  1% a level for an extra crop when you harvest
    Cooking    orders cooked and served           food you eat fills +1 hunger for every 5 levels
    Driving    blocks driven                      the car uses 1% less fuel a level
    Fishing    fish caught with a rod             1% a level for a bonus fish

Levels 1 to 20 (the same curve as jobs: level n needs 50 * (n - 1) * n XP). Skills never pay money: the perks are small
on purpose, so they reward trying things rather than grinding one of them (see economy-balance notes in progress.py).

The rest bonus lives here too: a player who comes back after 3 or more days away gets one hour of +50% job pay (on top
of the daily job limit) and double skill XP.

XP is kept in the player's stats (progress.py, key "skills"), so it is saved and synced with everything else.
"""

import random
import time

from endstone.form import ActionForm

from endstone_galaxylink import ui

MAX_LEVEL = 20
SKILLS = {   # key -> (name, icon, how you earn XP, perk text)
    "mining": ("Mining", "textures/ui/gsmp_mi_pickaxe", "Mine stone and ores", "Haste I at level 10, Haste II at 20 (holding a pickaxe)"),
    "farming": ("Farming", "textures/ui/gsmp_mi_wheat", "Harvest fully grown crops", "1% a level for an extra crop"),
    "cooking": ("Cooking", "textures/ui/gsmp_mi_flame", "Cook and serve restaurant orders", "Food fills +1 hunger for every 5 levels"),
    "driving": ("Driving", "textures/ui/gsmp_mi_car", "Drive your car", "Your car uses 1% less fuel a level"),
    "fishing": ("Fishing", "textures/ui/gsmp_mi_fish", "Catch fish with a rod", "1% a level for a bonus fish"),
}
ORDER = list(SKILLS)
XP = {"stone": 1, "ore": 6, "crop": 2, "dish": 25, "serve": 10, "blocks_per_xp": 10, "fish": 10}
CROP_ITEM = {"wheat": "minecraft:wheat", "carrots": "minecraft:carrot", "potatoes": "minecraft:potato",
             "beetroot": "minecraft:beetroot", "nether_wart": "minecraft:nether_wart"}
REST_AWAY = 3 * 86400      # away this long...
REST_SECONDS = 3600        # ...earns an hour of rest bonus
REST_JOB_BONUS = 0.5       # +50% job pay while rested
PERK_EVERY = 30            # seconds between perk effects
SAVE_KEY = "skills"


def xp_for(level):
    return 50 * (level - 1) * level


def level_of(xp):
    level = 1
    while level < MAX_LEVEL and xp >= xp_for(level + 1):
        level += 1
    return level


def short(t):
    return str(t or "").replace("minecraft:", "")


def fuel_factor(level):
    """Share of the normal fuel a driver of this level uses."""
    return 1 - 0.01 * min(MAX_LEVEL, max(1, level))


def extra_hunger(level):
    return level // 5


class Skills:
    def __init__(self, plugin):
        self.plugin = plugin
        self.rng = random.Random()
        self.perk_at = 0.0
        self.carry = {}     # xuid -> blocks driven not yet turned into XP

    # ---------- storage ----------
    def _stats(self, player):
        prog = getattr(self.plugin, "progress", None)
        return prog.stats(player) if prog is not None else None

    def xp(self, player, skill):
        s = self._stats(player)
        return int(((s or {}).get(SAVE_KEY) or {}).get(skill, 0))

    def level(self, player, skill):
        return level_of(self.xp(player, skill))

    def rested(self, player):
        s = self._stats(player)
        return bool(s) and float(s.get("rested_until", 0) or 0) > time.time()

    def gain(self, player, skill, n):
        """Adds skill XP (doubled by the rest bonus or a world event's double XP). Tells the player about level ups."""
        if n <= 0 or skill not in SKILLS:
            return
        s = self._stats(player)
        if s is None:
            return
        mult = 2 if self.rested(player) else 1
        events = getattr(self.plugin, "worldevents", None)
        if events is not None:
            mult *= events.skill_mult(skill)
        book = s.setdefault(SAVE_KEY, {})
        before = level_of(int(book.get(skill, 0)))
        book[skill] = int(book.get(skill, 0)) + int(n * mult)
        self.plugin.progress.touch(player)
        after = level_of(book[skill])
        if after > before:
            name = SKILLS[skill][0]
            player.send_message(f"§a§lSkill up! §r§f{name} level {after}§7: {self.perk_now(skill, after)}")
            try:
                player.send_toast("§aSkill up!", f"{name} level {after}")
                player.play_sound(player.location, "random.levelup", 0.6, 1.2)
            except Exception:
                pass

    # ---------- what earns XP (called by plugin.py, jobs, cars, fishing, restaurants) ----------
    def on_break(self, player, block_type, states, placed=False):
        b = short(block_type)
        from endstone_galaxylink.jobs import STONE
        if placed and b not in CROP_ITEM:
            return
        if b in STONE:
            self.gain(player, "mining", XP["stone"])
        elif b.endswith("_ore") or b == "ancient_debris":
            self.gain(player, "mining", XP["ore"])
        elif b in CROP_ITEM:
            grown = {"nether_wart": 3}.get(b, 7)
            st = states or {}
            if int(st.get("growth", st.get("age", 0)) or 0) >= grown:
                self.gain(player, "farming", XP["crop"])
                self.bonus_drop(player, "farming", CROP_ITEM[b])

    def on_fish(self, player, item):
        self.gain(player, "fishing", XP["fish"])
        self.bonus_drop(player, "fishing", item)

    def on_drive(self, player, blocks):
        x = str(player.xuid)
        owed = self.carry.get(x, 0.0) + blocks
        n = int(owed // XP["blocks_per_xp"])
        if n:
            self.gain(player, "driving", n)
        self.carry[x] = owed - n * XP["blocks_per_xp"]

    def on_cooked(self, player, dishes):
        self.gain(player, "cooking", XP["dish"] * max(1, int(dishes)))

    def on_served(self, player):
        self.gain(player, "cooking", XP["serve"])

    # ---------- perks ----------
    def bonus_drop(self, player, skill, item):
        lvl = self.level(player, skill)
        if self.rng.random() < 0.01 * lvl:
            try:
                from endstone_galaxylink import money
                money.give(player, money.make_stacks(item, 1))
                player.send_tip(f"§a+1 bonus {short(item).replace('_', ' ')} §7({SKILLS[skill][0]} {lvl})")
            except Exception:
                pass

    def fuel_factor(self, player):
        return fuel_factor(self.level(player, "driving")) if player is not None else 1.0

    def on_eat(self, player):
        extra = extra_hunger(self.level(player, "cooking"))
        if extra:
            from endstone_galaxylink.safety import run_cmd
            run_cmd(self.plugin, f'effect "{player.name}" saturation 1 {extra - 1} true', quiet=True)

    def tick(self):
        """Every second or so: Haste for good miners holding a pickaxe (every 30 seconds, lasting 45)."""
        now = time.time()
        if now - self.perk_at < PERK_EVERY:
            return
        self.perk_at = now
        from endstone_galaxylink.safety import run_cmd
        for p in list(self.plugin.server.online_players):
            try:
                lvl = self.level(p, "mining")
                if lvl < 10:
                    continue
                hand = p.inventory.item_in_main_hand
                if hand is None or not str(getattr(hand.type, "id", hand.type)).endswith("_pickaxe"):
                    continue
                run_cmd(self.plugin, f'effect "{p.name}" haste 45 {1 if lvl >= 20 else 0} true', quiet=True)
            except Exception:
                continue

    # ---------- rest bonus ----------
    def on_join(self, player, last_seen):
        """last_seen: when they were last online (0 for a new player)."""
        if not last_seen or time.time() - last_seen < REST_AWAY:
            return
        s = self._stats(player)
        if s is None:
            return
        s["rested_until"] = time.time() + REST_SECONDS
        self.plugin.progress.touch(player)
        player.send_message("§6Welcome back! §fYou're rested: §a+50% job pay§f and §adouble skill XP§f for your first hour.")

    def rest_bonus(self, player, cents):
        """Extra job pay while rested (paid on top of the daily job limit)."""
        return int(cents * REST_JOB_BONUS) if self.rested(player) else 0

    # ---------- /skills ----------
    @staticmethod
    def perk_now(skill, level):
        if skill == "mining":
            return "Haste II while holding a pickaxe" if level >= 20 else "Haste I while holding a pickaxe" if level >= 10 else "no perk yet (Haste I at level 10)"
        if skill == "farming":
            return f"{level}% chance of an extra crop"
        if skill == "cooking":
            return f"food fills +{extra_hunger(level)} hunger" if extra_hunger(level) else "no perk yet (+1 hunger at level 5)"
        if skill == "driving":
            return f"{level}% less fuel"
        return f"{level}% chance of a bonus fish"

    def menu(self, player):
        lines = [ui.intro("Skills grow from what you do, whatever your job. Each level makes its perk a little better.")]
        if self.rested(player):
            left = int(float(self._stats(player).get("rested_until", 0)) - time.time())
            lines.append(f"§6Rested: §fdouble skill XP and +50% job pay for {ui.countdown(left)}.")
        events = getattr(self.plugin, "worldevents", None)
        if events is not None and events.line():
            lines.append(events.line())
        form = ActionForm(title=ui.title("Skills", "progress"), content=ui.page(lines))
        for key in ORDER:
            name, icon, how, perk = SKILLS[key]
            xp = self.xp(player, key)
            lvl = level_of(xp)
            sub = f"Level {lvl} · " + ("max" if lvl >= MAX_LEVEL else f"{xp - xp_for(lvl):,}/{xp_for(lvl + 1) - xp_for(lvl):,} XP")
            form.add_button(ui.button(name, sub), icon=icon, on_click=lambda p, k=key: self.detail(p, k))
        ui.close(form)
        player.send_form(form)

    def detail(self, player, key):
        name, icon, how, perk = SKILLS[key]
        xp = self.xp(player, key)
        lvl = level_of(xp)
        lines = [ui.intro(how + "."),
                 ui.kv("Level", f"{lvl} / {MAX_LEVEL}"),
                 ui.meter(xp - xp_for(lvl), xp_for(lvl + 1) - xp_for(lvl), 12) if lvl < MAX_LEVEL else "§6Max level!",
                 ui.kv("Perk now", self.perk_now(key, lvl)),
                 f"§7{perk}."]
        form = ActionForm(title=ui.title(name, "progress"), content=ui.page(lines))
        ui.back(form, self.menu)
        player.send_form(form)
