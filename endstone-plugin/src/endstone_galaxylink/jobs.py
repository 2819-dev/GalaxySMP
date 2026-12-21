"""Jobs: earn a little money for what you already do.

/jobs   pick one job. Your first job is free; switching costs $250 and starts the new job at level 1.
        Every paid action gives job XP. Each level pays 5% more, up to level 21 (2x pay).

Pay is small on purpose (realistic economy), and there's a daily limit of $300 from jobs.
Blocks that players placed don't pay when broken (no place-and-break farming), and Builders are only
paid once per spot per day.
Money is added every few seconds and shown above the hotbar.

Licensed jobs (2.151.0) need a license from the school (school.py) before you can pick them:
    Pilot   (Pilot license, Flight School) paid for the distance glided with an elytra, checked every 5 seconds:
            in the air, wearing an elytra, not riding anything, height changed, 8 to 300 blocks moved. Minigames don't count.
"""

import datetime
import math
import sys
import time

from endstone.form import ActionForm

from endstone_galaxylink import ui

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/New_York")
except Exception:
    TZ = datetime.timezone.utc

SWITCH_CENTS = 25000
DAILY_CAP = 30000
MAX_LEVEL = 21
PLACED_MEMORY = 60000      # player-placed blocks remembered (so they don't pay when broken again); about 10 MB
SAVE_EVERY = 60            # seconds between saves of everyone's job levels (and when the server stops)

STONE = {"stone", "cobblestone", "deepslate", "cobbled_deepslate", "andesite", "diorite", "granite", "tuff", "netherrack",
         "blackstone", "basalt", "calcite", "end_stone", "sandstone", "red_sandstone", "dripstone_block"}
ORES = {"coal": (50, 3), "copper": (30, 2), "iron": (75, 4), "gold": (100, 5), "redstone": (50, 3), "lapis": (75, 4),
        "diamond": (300, 15), "emerald": (400, 20), "quartz": (30, 2)}
DIRT = {"dirt", "grass_block", "sand", "red_sand", "gravel", "coarse_dirt", "clay", "mud", "podzol", "mycelium", "soul_sand",
        "soul_soil", "rooted_dirt", "snow", "snow_layer"}
CROPS = {"wheat": 7, "carrots": 7, "potatoes": 7, "beetroot": 7, "nether_wart": 3}
EASY_FARM = {"melon_block": 3, "pumpkin": 3, "cocoa": 3, "sweet_berry_bush": 2}
# Pay per action, in cents. Balanced (Dec 2026) so every job earns about $150-200 an hour at level 1 when played
# normally, and reaches the daily limit in roughly 1.5 to 2 hours. Past that, quests, minigames, businesses and the
# rest of GalaxySMP pay better than grinding one job.
LOG_PAY = 20                 # Lumberjack: $0.20 a log (logs are slower to get than stone)
CROP_PAY = 10                # Farmer: $0.10 a fully grown crop
EASY_FARM_PAY = 5            # Farmer: $0.05 a melon, pumpkin, cocoa pod or berry bush
BUILD_PAY = 4                # Builder: $0.04 a block (once per spot per day)
HOSTILE_PAY = 50
FISH_PAY = 100               # Fisher: $1 a fish caught with a rod
PILOT_BLOCKS_PER_CENT = 5    # Pilots: 1 cent for every 5 blocks flown ($2 per 1,000 blocks)
PILOT_XP_BLOCKS = 50         # 1 job XP for every 50 blocks
LICENSED = {"pilot": "flight"}   # job -> school course whose license it needs
PASSIVE_PAY = 10
TEAM_RANGE = 24              # co-op: another player with the same job this close...
TEAM_BONUS = 0.25            # ...adds 25% to your pay (still inside the daily limit)
TEAM_CHECK = 5               # seconds a teammate check is reused

JOBS = [
    ("miner", "Miner", "textures/ui/gsmp_mi_pickaxe", "Stone $0.05, coal $0.50, iron $0.75, gold $1, diamond $3, emerald $4"),
    ("lumberjack", "Lumberjack", "textures/ui/gsmp_mi_axe", "Logs $0.20 each"),
    ("farmer", "Farmer", "textures/ui/gsmp_mi_wheat", "Fully grown crops $0.10, melons and pumpkins $0.05"),
    ("hunter", "Hunter", "textures/ui/gsmp_mi_sword", "Hostile mobs $0.50, other mobs $0.10"),
    ("digger", "Digger", "textures/ui/gsmp_mi_shovel", "Dirt, sand, gravel and snow $0.03"),
    ("builder", "Builder", "textures/ui/gsmp_mi_bricks", "Placing blocks $0.04 (once per spot per day)"),
    ("fisher", "Fisher", "textures/ui/gsmp_mi_fish", "Fish caught with a rod $1 each"),
    ("pilot", "Pilot", "textures/ui/gsmp_mi_orbit", "Flying with an elytra $2 per 1,000 blocks · needs a Pilot license"),
]
JOB_BY_KEY = {j[0]: j for j in JOBS}


def short(t):
    return str(t or "").replace("minecraft:", "")


def xp_for(level):
    """Total XP needed to reach a level (level 2 = 100, level 3 = 300, ... grows each level)."""
    return 50 * (level - 1) * level


def level_of(xp):
    level = 1
    while level < MAX_LEVEL and xp >= xp_for(level + 1):
        level += 1
    return level


def multiplier(level):
    return 1 + 0.05 * (level - 1)


def dollars(cents):
    from endstone_galaxylink.money import fmt
    return fmt(cents)


class Jobs:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.data = self.eco.get_config("jobs") or {}   # xuid -> {job, xp, earned_today, day}
        self.pending = {}     # xuid -> (cents not yet paid, player)
        self.placed = {}      # (dim, x, y, z) -> time a player placed a block there
        self.paid_spots = {}  # (dim, x, y, z) -> day a Builder was paid there
        self.flights = {}     # xuid -> (dim, x, y, z, blocks not yet paid) at the last check, for Pilots
        self.team_cache = {}  # xuid -> (when checked, name of a teammate nearby or None)
        self.team_tip = {}    # xuid -> teammate name, for the next pay tip

    def save(self):
        self.eco.set_config("jobs", self.data)

    def today(self):
        return str(datetime.datetime.now(TZ).date())

    def info(self, player):
        """The player's job record, or None if they have no job right now."""
        info = self.data.get(str(player.xuid))
        return info if info and info.get("job") else None

    # ---------- what pays ----------
    def break_pay(self, job, block_type, states):
        b = short(block_type)
        if job == "miner":
            if b in STONE:
                return 5, 1
            for name, (cents, xp) in ORES.items():
                if b.endswith(f"{name}_ore") or (name == "quartz" and b == "quartz_ore"):
                    return cents, xp
            if b == "ancient_debris":
                return 500, 25
        elif job == "lumberjack" and b.endswith(("_log", "_stem")) and not b.startswith("stripped"):
            return LOG_PAY, 1
        elif job == "digger" and b in DIRT:
            return 3, 1
        elif job == "farmer":
            if b in CROPS and int((states or {}).get("growth", (states or {}).get("age", 0))) >= CROPS[b]:
                return CROP_PAY, 1
            if b in EASY_FARM:
                need = {"cocoa": 2, "sweet_berry_bush": 3}.get(b)   # only ripe ones pay
                if need is not None and int((states or {}).get("age", (states or {}).get("growth", 0))) < need:
                    return 0, 0
                return EASY_FARM_PAY, 1
        return 0, 0

    # ---------- events ----------
    def on_break(self, player, block):
        key = (block.dimension.name, block.x, block.y, block.z)
        placed_by_player = self.placed.pop(key, None) is not None
        info = self.info(player)
        crop = short(block.type) in CROPS or short(block.type) in EASY_FARM
        if not info or (placed_by_player and not crop):  # planted crops still pay when fully grown
            return
        if placed_by_player and short(block.type) in ("pumpkin", "melon_block"):
            return   # a pumpkin or melon someone placed (not grown) never pays, or it could be placed and broken forever
        try:
            states = dict(block.data.block_states)
        except Exception:
            states = {}
        cents, xp = self.break_pay(info["job"], block.type, states)
        if cents:
            self.pay(player, info, cents, xp)

    def on_place(self, player, block):
        key = (sys.intern(block.dimension.name), block.x, block.y, block.z)
        if len(self.placed) > PLACED_MEMORY:
            for _ in range(PLACED_MEMORY // 4):   # forget the oldest quarter
                self.placed.pop(next(iter(self.placed)), None)
        self.placed[key] = time.time()
        info = self.info(player)
        if info and info["job"] == "builder":
            day = self.today()
            if self.paid_spots.get(key) != day:
                if len(self.paid_spots) > PLACED_MEMORY:
                    self.paid_spots.clear()
                self.paid_spots[key] = day
                self.pay(player, info, BUILD_PAY, 1)

    def teammate(self, player, job):
        """Is another player with the same job working near this one? (Co-op jobs: +25%.) Cached a few seconds."""
        x = str(player.xuid)
        now = time.time()
        hit = self.team_cache.get(x)
        if hit and now - hit[0] < TEAM_CHECK:
            return hit[1]
        found = None
        try:
            here = player.location
            for q in self.plugin.server.online_players:
                if q.unique_id == player.unique_id:
                    continue
                qi = self.data.get(str(q.xuid))
                if not qi or qi.get("job") != job:
                    continue
                at = q.location
                if at.dimension.name == here.dimension.name and (at.x - here.x) ** 2 + (at.z - here.z) ** 2 <= TEAM_RANGE ** 2 \
                        and abs(at.y - here.y) <= TEAM_RANGE:
                    found = q.name
                    break
        except Exception:
            found = None
        if len(self.team_cache) > 500:
            self.team_cache.clear()
        self.team_cache[x] = (now, found)
        return found

    def on_fish(self, player):
        info = self.info(player)
        if info and info["job"] == "fisher":
            self.pay(player, info, FISH_PAY, 3)

    def on_kill(self, player, mob_type, hostile):
        info = self.info(player)
        if info and info["job"] == "hunter":
            self.pay(player, info, HOSTILE_PAY if hostile else PASSIVE_PAY, 3 if hostile else 1)

    # ---------- licensed jobs ----------
    def licensed(self, player, key):
        """True when the player may pick this job (it needs no license, or they have it)."""
        course = LICENSED.get(key)
        school = getattr(self.plugin, "school", None)
        return course is None or school is None or player.is_op or school.has(player.xuid, course)

    def flying(self, p):
        """Gliding with an elytra, as far as we can tell: wearing one, off the ground, not in water, not riding anything."""
        try:
            chest = p.inventory.chestplate
            if chest is None or "elytra" not in str(chest.type):
                return False
        except Exception:
            return False
        if bool(getattr(p, "is_on_ground", True)) or bool(getattr(p, "is_in_water", False)):
            return False
        if getattr(p, "vehicle", None) is not None or bool(getattr(p, "is_flying", False)):
            return False
        try:
            welcome = getattr(self.plugin, "welcome", None)
            if welcome is not None and welcome.in_minigame(p):
                return False
            police = getattr(self.plugin, "police", None)
            if police is not None and police.busy(p):
                return False
        except Exception:
            return False
        return True

    def pilot_tick(self):
        """Every 5 seconds: pay Pilots for the distance flown since the last check."""
        seen = set()
        for p in list(self.plugin.server.online_players):
            x = str(p.xuid)
            info = self.data.get(x)
            if not info or info.get("job") != "pilot":
                continue
            seen.add(x)
            try:
                l, dim = p.location, p.dimension.name
            except Exception:
                continue
            last = self.flights.get(x)
            carry = last[4] if last else 0.0
            if last and last[0] == dim and self.flying(p):
                d = math.hypot(l.x - last[1], l.z - last[3])
                if 8 <= d <= 300 and abs(l.y - last[2]) >= 1:
                    carry += d
            cents = int(carry // PILOT_BLOCKS_PER_CENT)
            if cents:
                self.pay(p, info, cents, max(1, int(cents * PILOT_BLOCKS_PER_CENT // PILOT_XP_BLOCKS)))
                carry -= cents * PILOT_BLOCKS_PER_CENT
            self.flights[x] = (dim, l.x, l.y, l.z, carry)
        for x in list(self.flights):
            if x not in seen:
                del self.flights[x]

    # ---------- paying ----------
    def pay(self, player, info, cents, xp):
        if not cents:
            return
        day = self.today()
        if info.get("day") != day:
            info["day"], info["earned_today"] = day, 0
        level = level_of(info["xp"])
        mult = multiplier(level)
        team = self.teammate(player, info["job"])
        if team:
            mult += TEAM_BONUS
        events = getattr(self.plugin, "worldevents", None)
        if events is not None:
            mult *= events.job_mult(info["job"])
        cents = int(round(cents * mult))
        room = DAILY_CAP - info["earned_today"]
        if room <= 0:
            if not info.get("capped_told") == day:
                info["capped_told"] = day
                player.send_message(f"§eYou've earned the daily job limit ({dollars(DAILY_CAP)}). §7Jobs pay again tomorrow.")
            return
        cents = min(cents, room)
        info["earned_today"] += cents
        skills = getattr(self.plugin, "skills", None)
        if skills is not None:
            rest = skills.rest_bonus(player, cents)   # the rest bonus is paid on top of the daily limit
            if rest:
                cents += rest
        if team:
            self.team_tip[str(player.xuid)] = team
        info["xp"] += xp
        new_level = level_of(info["xp"])
        if new_level > level:
            self.plugin.progress.bump(player.xuid, "job_level", new_level, most=True)
            name = JOB_BY_KEY[info["job"]][1]
            player.send_message(f"§a§lLevel up! §r§f{name} level {new_level}§a: you now earn {multiplier(new_level):.2f}x.")
            try:
                player.send_toast("§aJob level up!", f"{name} level {new_level}")
            except Exception:
                pass
            from endstone_galaxylink import fx
            fx.level_up(self.plugin, player)
        x = str(player.xuid)
        owed = self.pending.get(x, (0, None, None))[0]
        self.pending[x] = (owed + cents, player.name, player.unique_id)   # never keep the player object (they may leave)

    def tick(self):
        """Every 5 seconds: add what players earned and show it above the hotbar."""
        try:
            self.pilot_tick()
        except Exception:
            pass
        if not self.pending:
            return
        from endstone_galaxylink.safety import alive
        for x, (cents, name, uid) in list(self.pending.items()):
            if cents <= 0:
                continue
            self.eco.add(x, name, cents)
            info = self.data.get(x)
            player = alive(self.plugin, uid)
            if player is None:
                continue
            try:
                team = self.team_tip.get(x)
                extra = f" §b· teamwork with {team}" if team else ""
                player.send_tip((f"§a+{dollars(cents)} §7({JOB_BY_KEY[info['job']][1]}){extra}") if info else f"§a+{dollars(cents)}")
            except Exception:
                pass
        self.pending.clear()
        self.team_tip.clear()
        if time.time() - getattr(self, "saved_at", 0) >= SAVE_EVERY:
            self.saved_at = time.time()
            self.save()

    # ---------- /jobs ----------
    def menu(self, player):
        info = self.info(player)
        if info:
            name = JOB_BY_KEY[info["job"]][1]
            level = level_of(info["xp"])
            if level < MAX_LEVEL:
                need = xp_for(level + 1) - xp_for(level)
                have = info["xp"] - xp_for(level)
                prog = f"XP: {have:,}/{need:,} to level {level + 1}"
            else:
                prog = "Max level!"
            earned = info["earned_today"] if info.get("day") == self.today() else 0
            head = ui.page([
                ui.intro("Earn money while you play."),
                f"{ui.kv('Your job', name, 14)}\n{ui.kv('Level', f'{level} ({multiplier(level):.2f}x pay)', 14)}\n§7{prog}",
                f"{ui.kv('Earned today', f'{dollars(earned)} of {dollars(DAILY_CAP)}', 14)}\n{ui.meter(min(earned, DAILY_CAP), DAILY_CAP, 14, '§2')}",
                "§bTeamwork:§7 work near another player with the same job for +25% pay.",
                f"§7Switching jobs costs {dollars(SWITCH_CENTS)} and starts at level 1."])
        else:
            head = ui.intro("Pick a job to earn money while you play. Your first job is free!" if str(player.xuid) not in self.data
                            else f"You don't have a job. Picking one costs {dollars(SWITCH_CENTS)}.", divider=False)
        form = ActionForm(title=ui.title("Jobs", "money"), content=head)
        for key, name, icon, pay in JOBS:
            mark = " §a(yours)" if info and info["job"] == key else ""
            form.add_button(ui.button(f"{name}{mark}", pay), icon=icon, on_click=lambda p, k=key: self.job_detail(p, k))
        if getattr(self.plugin, "bounties", None) is not None:
            form.add_button(ui.button("Bounties", "Bring players the items they need, get paid"), icon="textures/ui/gsmp_mi_target",
                            on_click=self.plugin.bounties.board)
        if getattr(self.plugin, "skills", None) is not None:
            form.add_button(ui.button("Skills", "Mining, Farming, Cooking, Driving, Fishing"), icon="textures/ui/gsmp_mi_star",
                            on_click=self.plugin.skills.menu)
        if getattr(self.plugin, "school", None) is not None:
            form.add_button(ui.button("School", "Courses that unlock jobs like Pilot and Police"), icon="textures/ui/gsmp_mi_library",
                            on_click=self.plugin.school.open)
        if info:
            form.add_button("§cLeave my job", icon="textures/ui/gsmp_mi_trash", on_click=self.confirm_leave)
        ui.close(form)
        player.send_form(form)

    def job_detail(self, player, key):
        _, name, icon, pay = JOB_BY_KEY[key]
        info = self.info(player)
        form = ActionForm(title=ui.title(name, "money"), content=ui.page([
            f"§f{pay}", ui.section("Levelling up") + f"\n§7Each level pays 5% more, up to 2x at level {MAX_LEVEL}."]))
        if info and info["job"] == key:
            form.add_button("§7This is your job")
        elif not self.licensed(player, key):
            from endstone_galaxylink.school import COURSES
            c = COURSES[LICENSED[key]]
            form.add_button(ui.button(f"Get a {c['license']}", f"{c['name']} at the school · /school", "§e"), icon="textures/ui/gsmp_mi_library",
                            on_click=lambda p: self.plugin.school.course_page(p, LICENSED[key]))
        elif str(player.xuid) in self.data:
            form.add_button(ui.button(f"Switch to {name}", f"Costs {dollars(SWITCH_CENTS)}, starts at level 1"), on_click=lambda p: self.join(p, key))
        else:
            form.add_button(ui.button(f"Become a {name}", "Free", "§a"), on_click=lambda p: self.join(p, key))
        ui.back(form, self.menu)
        player.send_form(form)

    def join(self, player, key):
        info = self.info(player)
        if info and info["job"] == key:
            return
        if not self.licensed(player, key):
            return player.send_message("§cThis job needs a license from the school. §7Type /school.")
        record = self.data.get(str(player.xuid))  # anyone who had a job before pays to pick a new one
        if record and not self.eco.charge(player, SWITCH_CENTS):
            return player.send_message(f"§cSwitching jobs costs {dollars(SWITCH_CENTS)}. You don't have enough money.")
        self.data[str(player.xuid)] = {"job": key, "xp": 0, "earned_today": record.get("earned_today", 0) if record else 0,
                                       "day": record.get("day") if record else self.today()}
        self.save()
        player.send_message(f"§aYou're now a §l{JOB_BY_KEY[key][1]}§r§a! §7{JOB_BY_KEY[key][3]}.")

    def confirm_leave(self, player):
        form = ActionForm(title=ui.title("Leave your job?", "money"), content="You'll stop earning job money and lose your job level. "
                                                           "Picking a job again later costs " + dollars(SWITCH_CENTS) + ".")
        form.add_button("§c§lLeave my job", on_click=self.leave)
        form.add_button("Cancel", on_click=self.menu)
        player.send_form(form)

    def leave(self, player):
        info = self.data.get(str(player.xuid))
        if info and info.get("job"):
            info.update({"job": None, "xp": 0})
            self.save()
            player.send_message("§7You left your job.")
