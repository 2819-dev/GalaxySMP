"""Legendary gear, owner only: George the Sword, Bow of Beluga, Mace of the Master, Spear of Potatos and George's Armor.

Only the owner can make them, with /legend (the account the website lists as owner, the same one maintenance mode lets in, or the
server console), and the owner can hand them to other players with /legend <item> <player>. Nobody else can make them.

  George the Sword   Fire Aspect lights the other player up. Then, for a few seconds, nothing can hurt them: they shoot up into the
                     sky, a lightning bolt strikes them and they explode (a flash and a bang, no damage to blocks).
  Bow of Beluga      Infinity. Minecraft won't draw a bow without an arrow in the inventory, so a Beluga Arrow quietly appears while
                     the bow is in the hotbar (it is never used up) and goes away when the bow does.
  Mace of the Master, Spear of Potatos   the strongest versions, unbreakable.
  George's Armor     four pieces that put themselves on. While ANY piece is worn (even with an elytra instead of the chestplate)
                     nothing can kill the wearer: all damage is cancelled, health is topped up and the void sends them back.

How an item is recognised: a hidden last line of lore ("legend:sword"). An anvil can rename an item but can't write lore, so a
player can't turn an ordinary sword into George by naming it. The Auction House and player trades refuse these items.
"""
import time

MARK = "§8legend:"

SHOW_LAUNCH = 10       # ticks after the hit: up they go
SHOW_FINALE = 62       # ticks after the launch: lightning, bang, gone
TICK = 10              # how often tick() runs (half a second)
VOID_Y = -62
MIN_RISE = 12          # blocks they must have risen for the lightning to be called down

PIECES = ("helmet", "chestplate", "leggings", "boots")
ARMOR_IDS = {"helmet": "minecraft:netherite_helmet", "chestplate": "minecraft:netherite_chestplate",
             "leggings": "minecraft:netherite_leggings", "boots": "minecraft:netherite_boots"}
ARMOR_ENCHANTS = {
    "helmet": [("protection", 5), ("respiration", 3), ("aqua_affinity", 1), ("thorns", 3), ("unbreaking", 3), ("mending", 1)],
    "chestplate": [("protection", 5), ("thorns", 3), ("unbreaking", 3), ("mending", 1)],
    "leggings": [("protection", 5), ("swift_sneak", 3), ("thorns", 3), ("unbreaking", 3), ("mending", 1)],
    "boots": [("protection", 5), ("feather_falling", 4), ("depth_strider", 3), ("soul_speed", 3), ("thorns", 3), ("unbreaking", 3), ("mending", 1)],
}

ITEMS = {
    "sword": {"id": "minecraft:netherite_sword", "name": "§6§lGeorge the Sword",
              "lore": ["§7Sets them ablaze, sends them to the sky,", "§7and the sky answers."],
              "enchants": [("sharpness", 5), ("fire_aspect", 2), ("knockback", 2), ("looting", 3), ("sweeping_edge", 3), ("unbreaking", 3), ("mending", 1)]},
    "bow": {"id": "minecraft:bow", "name": "§b§lBow of Beluga",
            "lore": ["§7Never runs out of arrows."],
            "enchants": [("infinity", 1), ("power", 5), ("punch", 2), ("flame", 1), ("unbreaking", 3)]},
    "mace": {"id": "minecraft:mace", "name": "§5§lMace of the Master",
             "lore": ["§7Bow to the Master."],
             "enchants": [("density", 5), ("breach", 4), ("wind_burst", 3), ("fire_aspect", 2), ("unbreaking", 3), ("mending", 1)]},
    "spear": {"id": "minecraft:netherite_spear", "fallback": ["minecraft:diamond_spear", "minecraft:trident"], "name": "§e§lSpear of Potatos",
              "lore": ["§7Mashed, baked or fried: it always hits."],
              "enchants": [("sharpness", 5), ("lunge", 3), ("fire_aspect", 2), ("unbreaking", 3), ("mending", 1)]},
}
KINDS = ("sword", "bow", "mace", "spear", "armor")
NICE = {"sword": "George the Sword", "bow": "Bow of Beluga", "mace": "Mace of the Master", "spear": "Spear of Potatos", "armor": "George's Armor"}

HELP = ("§6/legend §f<sword|bow|mace|spear|armor|all> §7[player]§f  give legendary gear (to yourself, or to a player)\n"
        "§6/legend §frevoke §7<player>§f  take all legendary gear back from a player")


def quoted(name):
    """A player's name for use inside a command: in quotes, no quotes of its own."""
    return '"' + str(name).replace('"', "").replace("\\", "") + '"'


class Legend:
    def __init__(self, plugin):
        self.plugin = plugin
        self.show = {}              # victim's unique id -> {"attacker", "stage"} (the sword's show is running; the player object is never kept)
        self.safe = {}              # xuid -> where a protected player last stood safely
        self.arrow_holders = set()  # xuids who currently carry a Beluga Arrow
        self.failed = set()         # enchantments this version of the game didn't take (logged once each)

    # ---------- who may ----------
    def can_use(self, sender):
        """The owner (or the console, which is the owner's own server)."""
        if type(sender).__name__ == "ConsoleCommandSender":
            return True
        if not hasattr(sender, "xuid"):      # command blocks and anything else without an account
            return False
        control = getattr(self.plugin, "servercontrol", None)
        try:
            return bool(control and control.allowed(sender))
        except Exception:
            return False

    # ---------- the items ----------
    def make(self, kind, piece=None):
        """-> an ItemStack for sword/bow/mace/spear, an armor piece (kind "armor" + piece) or the Beluga arrow (kind "arrow")."""
        from endstone.inventory import ItemStack
        if kind == "arrow":
            stack = ItemStack("minecraft:arrow", 1)
            spec = {"name": "§b§lBeluga Arrow", "lore": ["§7Comes with the Bow of Beluga."], "enchants": []}
            tag = "arrow"
        elif kind == "armor":
            stack = ItemStack(ARMOR_IDS[piece], 1)
            spec = {"name": f"§d§lGeorge's Armor §r§7({piece.title()})", "lore": ["§7Nothing can hurt the one who wears it."],
                    "enchants": ARMOR_ENCHANTS[piece]}
            tag = f"armor:{piece}"
        else:
            spec = ITEMS[kind]
            stack = None
            for item_id in [spec["id"]] + spec.get("fallback", []):
                try:
                    stack = ItemStack(item_id, 1)
                    break
                except Exception:
                    continue
            if stack is None:
                raise ValueError(f"No item for {kind}")
            tag = kind
        meta = stack.item_meta
        meta.display_name = spec["name"]
        meta.lore = list(spec["lore"]) + [MARK + tag]
        try:
            meta.is_unbreakable = True
        except Exception:
            pass
        for name, level in spec["enchants"]:
            try:
                took = meta.add_enchant(name, level, True)
            except Exception:
                took = False
            if took is False and name not in self.failed:
                self.failed.add(name)
                self.plugin.logger.warning(f"[Legend] This version of Minecraft didn't take the {name} enchantment.")
        stack.set_item_meta(meta)
        return stack

    @staticmethod
    def kind_of(stack):
        """"sword", "bow", "mace", "spear", "arrow", "armor:helmet"... or None for anything that isn't legendary gear."""
        if stack is None:
            return None
        try:
            meta = stack.item_meta
            for line in (meta.lore or []) if meta.has_lore else []:
                if line.startswith(MARK):
                    return line[len(MARK):]
        except Exception:
            pass
        return None

    def is_legend(self, stack):
        return self.kind_of(stack) is not None

    # ---------- giving and taking back ----------
    def give(self, target, kind):
        """Gives one item (or equips the armor). Returns the name shown to the owner."""
        from endstone_galaxylink import money
        if kind == "armor":
            self.equip_armor(target)
        else:
            money.give(target, self.make(kind))
        return NICE[kind]

    def equip_armor(self, player):
        """The four pieces put themselves on; whatever was worn goes back into the inventory."""
        from endstone_galaxylink import money
        inv = player.inventory
        for piece in PIECES:
            old = getattr(inv, piece, None)
            setattr(inv, piece, self.make("armor", piece))
            if old is not None and getattr(old, "amount", 0) and not self.is_legend(old):
                money.give(player, old)

    def revoke(self, player):
        """Takes every piece of legendary gear off a player. Returns how many items went."""
        inv = player.inventory
        n = 0
        for i in range(inv.size):
            s = inv.get_item(i)
            if self.is_legend(s):
                inv.set_item(i, None)
                n += 1
        for piece in PIECES:
            if self.is_legend(getattr(inv, piece, None)):
                setattr(inv, piece, None)
                n += 1
        if self.is_legend(inv.item_in_off_hand):
            inv.item_in_off_hand = None
            n += 1
        self.arrow_holders.discard(str(player.xuid))
        return n

    def find_player(self, name):
        want = str(name or "").strip().strip('"').lower()
        for p in self.plugin.server.online_players:
            if p.name.lower() == want:
                return p
        return None

    # ---------- /legend ----------
    def command(self, sender, args):
        if not self.can_use(sender):
            sender.send_message("§cOnly the owner can use /legend.")
            return
        word = (args[0] if args else "").lower()
        if word not in KINDS + ("all", "revoke"):
            sender.send_message(HELP)
            return
        name = " ".join(args[1:]).strip()
        if word == "revoke" and not name:
            sender.send_message("§eName the player to take it back from: /legend revoke <player>")
            return
        if name:
            target = self.find_player(name)
            if target is None:
                sender.send_message(f"§c{name.strip(chr(34))} isn't online.")
                return
        elif hasattr(sender, "xuid"):
            target = sender
        else:
            sender.send_message("§eName a player: /legend " + word + " <player>")
            return
        who = sender.name if hasattr(sender, "name") else "the console"
        if word == "revoke":
            n = self.revoke(target)
            sender.send_message(f"§aTook {n} legendary item{'s' if n != 1 else ''} from §f{target.name}§a.")
            self.plugin.logger.info(f"[Legend] {who} took legendary gear from {target.name} ({n})")
            return
        kinds = KINDS if word == "all" else (word,)
        given = []
        for k in kinds:
            try:
                given.append(self.give(target, k))
            except Exception as e:
                sender.send_message(f"§cCouldn't make {NICE[k]}: {e}")
        if not given:
            return
        text = ", ".join(given)
        if target is sender:
            sender.send_message(f"§6You got §f{text}§6.")
        else:
            sender.send_message(f"§aGave §f{text}§a to §f{target.name}§a.")
            target.send_message(f"§6{who} gave you §f{text}§6.")
        self.plugin.logger.info(f"[Legend] {who} gave {text} to {target.name}")

    # ---------- George's Armor: nothing can kill the wearer ----------
    def armor_count(self, player):
        inv = player.inventory
        return sum(1 for piece in PIECES if (self.kind_of(getattr(inv, piece, None)) or "").startswith("armor:"))

    def protected(self, actor):
        return hasattr(actor, "xuid") and hasattr(actor, "inventory") and self.armor_count(actor) > 0

    # ---------- the sword's show ----------
    def holds(self, player, kind):
        try:
            return self.kind_of(player.inventory.item_in_main_hand) == kind
        except Exception:
            return False

    def on_damage(self, event):
        """Runs before everything else, so nothing (Bedwars, PvP, plots...) can override it. True = handled."""
        victim = event.actor
        if self.protected(victim):
            event.is_cancelled = True
            return True
        uid = str(getattr(victim, "unique_id", ""))
        if uid in self.show:                      # mid-show: only the finale may end them
            event.is_cancelled = True
            return True
        attacker = None
        try:
            attacker = event.damage_source.actor
        except Exception:
            pass
        if attacker is not None and attacker is not victim and hasattr(attacker, "xuid") and hasattr(victim, "xuid") and self.holds(attacker, "sword"):
            # the hit still lands (Fire Aspect sets them alight) but can't finish them: the show does that
            try:
                event.damage = max(0.01, min(float(event.damage), float(victim.health) - 0.5))
            except Exception:
                pass
            self.start_show(attacker, victim)
        return False

    def start_show(self, attacker, victim):
        uid = str(victim.unique_id)
        if uid in self.show:
            return
        self.show[uid] = {"attacker": attacker.name, "stage": "burning"}
        sched = self.plugin.server.scheduler
        sched.run_task(self.plugin, lambda: self.launch(uid), delay=SHOW_LAUNCH)

    def _run(self, text):
        self.plugin.server.dispatch_command(self.plugin.server.command_sender, text)

    def _victim(self, uid):
        """A fresh player object for the show's victim, or None (and the show is forgotten) when they left, died or the show was
        cancelled. The show runs over several seconds, so the player object from the hit is never kept: one kept across ticks
        can be stale after they quit, and touching a stale one is a native crash that stops the whole server."""
        if uid not in self.show:
            return None
        try:
            v = next((p for p in self.plugin.server.online_players if str(p.unique_id) == uid), None)
            if v is not None and v.is_valid and not v.is_dead:
                return v
        except Exception:
            pass
        self.show.pop(uid, None)
        return None

    def _gone(self, uid):
        """True (and the show is forgotten) when the victim left, died or the show was cancelled."""
        return self._victim(uid) is None

    def launch(self, uid):
        v = self._victim(uid)
        if v is None:
            return
        s = self.show[uid]
        if self.protected(v):                     # they put George's Armor on in time: the show is off
            self.show.pop(uid, None)
            return
        s["stage"] = "rising"
        s["y0"] = v.location.y
        n = quoted(v.name)
        self._run(f"effect {n} levitation 3 24 true")
        self._run(f'execute as {n} at @s run playsound mob.enderdragon.flap @a ~ ~ ~ 3 0.6')
        try:
            v.send_title("§c§l⚡", f"§e{s['attacker']} has spoken", 0, 40, 10)
        except Exception:
            pass
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self.finale(uid), delay=SHOW_FINALE)

    def finale(self, uid):
        v = self._victim(uid)
        if v is None:
            return
        s = self.show[uid]
        n = quoted(v.name)
        if self.protected(v):
            self.show.pop(uid, None)
            return
        s["stage"] = "finale"
        try:
            rise = v.location.y - s.get("y0", v.location.y)
        except Exception:
            rise = 0
        if rise >= MIN_RISE:   # (a roof stopped them? then no bolt: lightning near the ground can set a build on fire)
            self._run(f"execute as {n} at @s run summon lightning_bolt ~ ~ ~")
        else:
            self._run(f"execute as {n} at @s run playsound ambient.weather.thunder @a ~ ~ ~ 4 1")
        self._run(f"execute as {n} at @s run particle minecraft:huge_explosion_emitter ~ ~1 ~")
        self._run(f"execute as {n} at @s run playsound random.explode @a ~ ~ ~ 4 0.9")
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self.end(uid), delay=2)

    def end(self, uid):
        s = self.show.get(uid)
        if s is None:
            return
        v = self._victim(uid)   # (forgets the show when they're gone)
        if v is not None and not self.protected(v):
            s["stage"] = "dead"
            self._run(f"effect {quoted(v.name)} clear")
            self.show.pop(uid, None)          # (the show's shield comes down first, so the kill below goes through)
            self.show[uid + ":done"] = s      # remembered for the death message
            self._run(f"kill {quoted(v.name)}")
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.show.pop(uid + ":done", None), delay=40)
        else:
            self.show.pop(uid, None)

    def on_death(self, event):
        """The death message for someone the sword sent up."""
        try:
            s = self.show.get(str(event.player.unique_id) + ":done")
            if s is not None:
                event.death_message = f"§6{event.player.name} was struck down by §e{s['attacker']}§6 with §lGeorge the Sword"
        except Exception:
            pass

    def on_quit(self, player):
        self.show.pop(str(player.unique_id), None)
        self.safe.pop(str(player.xuid), None)
        self.arrow_holders.discard(str(player.xuid))

    # ---------- the Bow of Beluga's arrow ----------
    def _bow_ready(self, inv):
        """True while a Bow of Beluga is in the hotbar or the off hand."""
        if self.kind_of(inv.item_in_off_hand) == "bow":
            return True
        return any(self.kind_of(inv.get_item(i)) == "bow" for i in range(9))

    @staticmethod
    def _has_arrow(inv):
        from endstone_galaxylink import money
        for i in range(inv.size):
            s = inv.get_item(i)
            if s is not None and getattr(s, "amount", 0) and money.item_id(s) == "minecraft:arrow":
                return True
        return False

    def _drop_arrows(self, inv):
        for i in range(inv.size):
            if self.kind_of(inv.get_item(i)) == "arrow":
                inv.set_item(i, None)

    def supply_arrow(self, player):
        inv = player.inventory
        uid = str(player.xuid)
        if self._bow_ready(inv):
            if not self._has_arrow(inv):
                try:
                    inv.add_item(self.make("arrow"))
                    self.arrow_holders.add(uid)
                except Exception:
                    pass
        elif uid in self.arrow_holders:
            self._drop_arrows(inv)
            self.arrow_holders.discard(uid)

    # ---------- every half second ----------
    def tick(self):
        for p in list(self.plugin.server.online_players):
            try:
                self.watch(p)
            except Exception as e:
                self.plugin.logger.warning(f"[Legend] {e}")

    def watch(self, player):
        self.supply_arrow(player)
        if self.armor_count(player) == 0:
            self.safe.pop(str(player.xuid), None)
            return
        # protected: topped up, and the void gives them back
        try:
            if player.health < player.max_health:
                player.health = player.max_health
        except Exception:
            pass
        loc = player.location
        if loc.y < VOID_Y:
            spot = self.safe.get(str(player.xuid))
            if spot is not None:
                player.teleport(spot)
            else:
                teleports = getattr(self.plugin, "teleports", None)
                if teleports is not None:
                    teleports.spawn(player)
            return
        try:
            if player.is_on_ground and not player.is_in_lava:
                self.safe[str(player.xuid)] = loc
        except Exception:
            pass

    def on_join(self, player):
        """Stray Beluga arrows go if the bow is gone (it may have been taken while they were away)."""
        inv = player.inventory
        if not self._bow_ready(inv):
            self._drop_arrows(inv)
