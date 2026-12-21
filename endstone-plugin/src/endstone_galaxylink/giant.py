"""Giant size: /giant makes you three times bigger, and a giant can pick players up and eat them.

Who may: nobody by default. The owner always may (the account the website lists as owner); everyone else needs a rank with
the "giant" command (galaxylink.command.giant), given in the rank editor like any other command. Losing it shrinks you back.

The camera: Bedrock keeps a player's eyes at normal height whatever their size, so a giant picks a view with /giant view:
  top     (default) the "galaxy:giant_view" camera: an orbit camera 0.1 block from a point just ABOVE the giant's head
          (EYE_UP over normal eye height; inside the head you'd see the inside of your own model), with the
          "locked_player_relative_strafe" control scheme so you face and walk where you look.
  third   the "galaxy:giant_third" camera: third person around the giant's head. Swing the camera all the way round to see
          yourself from the front; you walk the way the camera faces (camera_relative).
  normal  the game's own camera (normal eye height, F5 works as usual).
The owner can fine-tune the top view's height with /giant eye <blocks>.

How the size works: the GalaxySMP behavior pack (behavior-pack/src/entities/player.json) adds a "galaxy:giant" component
group with minecraft:scale to the player, switched with `event entity <player> galaxy:giant` / `galaxy:normal`. The body,
hitbox and steps all grow together, unlike the vanilla tricks. The game keeps the size through a restart, so on join the
plugin sets it again from its own list (and shrinks anyone who isn't on it any more).

Picking up and eating (controller: RT = attack, LT = use; touch: tap / hold; mouse: left / right click):
  RT or LT on a player   picks them up: they are held in front of the giant's face and can't walk off or use commands.
  RT or LT again         (on the held player, or anything else) eats them: they die, "<name> was eaten by <giant>".
  Crouch                 puts them down gently (slow falling). They are also let go after HOLD_SECONDS.
Players in Bedwars, PvP or a dungeon can't be picked up, and a giant can't pick anyone up while in one.
"""
import math
import time

PERMISSION = "galaxylink.command.giant"
SCALE = 3.0
HOLD_SECONDS = 45        # a held player is let go after this long
HOLD_UP = 3.2            # blocks above the giant's feet where the held player's feet are (in front of the giant's eyes)
HOLD_OUT = 1.9           # blocks in front of the giant
GRACE = 0.5              # seconds after a pick-up before another click counts as "eat" (one press can send two events)
CONFIG = "giants"
EYE_CONFIG = "giant_eye_v2"   # (v1 sat inside the head)
EYE_UP = 3.9             # the top view: this many blocks above a normal player's eyes (just above a 3x head: 5.4 - 1.62 + 0.1)
HEAD_UP = 3.24           # the giant's head centre over normal eye height (1.62 x 3 - 1.62): the third-person view orbits it
VIEW = "galaxy:giant_view"     # camera presets in the behavior pack (behavior-pack/src/cameras/presets/)
THIRD = "galaxy:giant_third"
VIEWS = ("top", "third", "normal")
VIEW_CONFIG = "giant_views"    # xuid -> view

HELP = ("§6/giant§f  grow to giant size (again to shrink)\n"
        "§6/giant off§f  back to normal size\n"
        "§6/giant view §f[top|third|normal]  how you see as a giant (no word: the next one)\n"
        "§7As a giant: §fRT/LT§7 (hit or use) a player to pick them up, §fRT/LT§7 again to eat them, §fcrouch§7 to put them down.")


def quoted(name):
    return '"' + str(name).replace('"', "").replace("\\", "") + '"'


class Giant:
    def __init__(self, plugin):
        self.plugin = plugin
        self.giants = set(str(x) for x in (plugin.economy.get_config(CONFIG) or []))   # xuids
        try:
            self.eye_up = float(plugin.economy.get_config(EYE_CONFIG) or EYE_UP)
        except (TypeError, ValueError):
            self.eye_up = EYE_UP
        self.views = dict(plugin.economy.get_config(VIEW_CONFIG) or {})   # xuid -> "top" / "third" / "normal"
        self.held = {}      # giant's unique id -> {"victim": unique id, "since": time, "name": victim name}
        self.eaten = {}     # victim's unique id -> giant's name (for the death message)
        self.eating = set() # victims being killed right now (their damage isn't cancelled)
        from endstone_galaxylink.giant_hunt import GiantHunt
        self.hunt = GiantHunt(plugin, self)   # the Giant Hunt minigame

    def save(self):
        self.plugin.economy.set_config(CONFIG, sorted(self.giants))

    # ---------- who may ----------
    def is_owner(self, player):
        control = getattr(self.plugin, "servercontrol", None)
        try:
            return bool(control and control.allowed(player))
        except Exception:
            return False

    def may(self, player):
        if self.is_owner(player) or self.hunt.is_hunt_giant(player):
            return True
        try:
            return bool(player.has_permission(PERMISSION))
        except Exception:
            return False

    def busy(self, player):
        """In a minigame or a dungeon: no growing, picking up or being picked up."""
        for name in ("bedwars", "pvp", "dungeons", "arcade"):   # bedwars.playing also covers PvP
            part = getattr(self.plugin, name, None)
            try:
                if part is not None and part.playing(player):
                    return True
            except Exception:
                pass
        return False

    def is_giant(self, player):
        return str(getattr(player, "xuid", "")) in self.giants

    def online(self, uid):
        return next((p for p in self.plugin.server.online_players if str(p.unique_id) == str(uid)), None)

    # ---------- size ----------
    def _event(self, player, event):
        server = self.plugin.server
        try:
            server.dispatch_command(server.command_sender, f"event entity {quoted(player.name)} {event}")
        except Exception as e:
            self.plugin.logger.warning(f"[Giant] Couldn't change {player.name}'s size: {e}")

    def _run(self, cmd):
        server = self.plugin.server
        try:
            return server.dispatch_command(server.command_sender, cmd)
        except Exception as e:
            self.plugin.logger.warning(f"[Giant] {cmd} failed: {e}")
            return False

    def view_of(self, player):
        v = self.views.get(str(player.xuid))
        return v if v in VIEWS else "top"

    def camera_on(self, player):
        """The giant's chosen view (see the top of this file)."""
        who = quoted(player.name)
        view = self.view_of(player)
        if view == "normal":
            self.camera_off(player)
            return
        preset, up, scheme = (VIEW, self.eye_up, "locked_player_relative_strafe") if view == "top" else (THIRD, HEAD_UP, "camera_relative")
        if self._run(f"camera {who} set {preset} entity_offset 0 {up:.2f} 0") is False:
            self._run(f"camera {who} set {preset}")   # the preset's own height
        self._run(f"controlscheme {who} set {scheme}")

    def view_command(self, sender, args):
        word = (args[0] if args else "").strip().lower()
        word = {"first": "top", "eyes": "top", "1": "top", "back": "third", "front": "third", "3": "third", "third_person": "third",
                "off": "normal", "vanilla": "normal"}.get(word, word)
        if not word:
            word = VIEWS[(VIEWS.index(self.view_of(sender)) + 1) % len(VIEWS)]
        if word not in VIEWS:
            sender.send_message("§7Views: §ftop§7 (from the top of your head), §fthird§7 (third person, swing the camera round to see "
                                "your front), §fnormal§7 (the game's own camera, F5 works). §f/giant view <name>")
            return
        self.views[str(sender.xuid)] = word
        self.plugin.economy.set_config(VIEW_CONFIG, self.views)
        if self.is_giant(sender):
            self.camera_on(sender)
        sender.send_message({"top": "§aView: from the top of your head.",
                             "third": "§aView: third person. Move the camera all the way round to see yourself from the front.",
                             "normal": "§aView: the game's own camera (F5 to change perspective)."}[word])

    def camera_off(self, player):
        who = quoted(player.name)
        self._run(f"camera {who} clear")
        self._run(f"controlscheme {who} clear")

    def grow(self, player, hunt=False):
        self.giants.add(str(player.xuid))
        self.save()
        self._event(player, "galaxy:giant")
        self.camera_on(player)
        if hunt:
            player.send_message("§6§lYou're the giant! §r§7RT/LT a survivor to pick them up, RT/LT again to eat them.")
            return
        player.send_message("§6§lYou're a giant! §r§7RT/LT a player to pick them up, RT/LT again to eat them, crouch to put them down. "
                            "§f/giant view§7 to change how you see (top, third person, normal). §f/giant§7 again to shrink.")
        try:
            player.play_sound(player.location, "mob.ravager.roar", 1.0, 0.7)
        except Exception:
            pass

    def shrink(self, player, quiet=False):
        self.drop(player)
        if str(player.xuid) in self.giants:
            self.giants.discard(str(player.xuid))
            self.save()
        self._event(player, "galaxy:normal")
        self.camera_off(player)
        if not quiet:
            player.send_message("§aYou're back to normal size.")

    def command(self, sender, args):
        if not hasattr(sender, "xuid"):
            sender.send_message("/giant can only be used in game.")
            return
        if not self.may(sender):
            sender.send_message("§cYou can't use /giant. It comes with a rank that has the giant command.")
            return
        word = (args[0] if args else "").strip().lower()
        if word in ("help", "?"):
            sender.send_message(HELP)
            return
        if word == "eye":
            return self.eye_command(sender, args[1:])
        if word in ("view", "camera", "cam"):
            return self.view_command(sender, args[1:])
        if word in ("off", "normal", "small", "shrink") or (not word and self.is_giant(sender)):
            self.shrink(sender)
            return
        if self.busy(sender):
            sender.send_message("§cYou can't become a giant in a minigame or a dungeon.")
            return
        self.grow(sender)

    def eye_command(self, sender, args):
        """/giant eye <blocks>: the owner fine-tunes how high a giant's camera sits (blocks above normal eye height)."""
        if not self.is_owner(sender):
            sender.send_message("§cOnly the owner can change the giant camera height.")
            return
        try:
            value = float(args[0])
        except (IndexError, ValueError):
            sender.send_message(f"§7Giant camera: §f{self.eye_up:.2f}§7 blocks above normal eye height. "
                                f"Change it with §f/giant eye <blocks>§7 (default {EYE_UP}).")
            return
        self.eye_up = max(0.0, min(20.0, value))
        self.plugin.economy.set_config(EYE_CONFIG, self.eye_up)
        for p in list(self.plugin.server.online_players):
            if self.is_giant(p) and self.view_of(p) == "top":
                self.camera_on(p)
        sender.send_message(f"§aGiant camera set to §f{self.eye_up:.2f}§a blocks above normal eye height.")

    # ---------- join / quit / losing the rank ----------
    def on_join(self, player):
        if self.is_giant(player) and self.may(player):
            self._event(player, "galaxy:giant")
            self.camera_on(player)
        else:
            if self.is_giant(player):
                self.giants.discard(str(player.xuid))
                self.save()
            self._event(player, "galaxy:normal")   # the game remembers the size; make sure a non-giant is normal

    def on_quit(self, player):
        self.hunt.on_quit(player)
        uid = str(player.unique_id)
        self.held.pop(uid, None)                    # a giant who leaves drops whoever they held
        for g, h in list(self.held.items()):        # a held player who leaves is gone from the giant's hand
            if h["victim"] == uid:
                self.held.pop(g, None)
        self.eaten.pop(uid, None)
        self.eating.discard(uid)

    def check_permissions(self):
        """Every second: someone whose rank lost the giant command shrinks back. (And the Giant Hunt's clock.)"""
        self.hunt.tick()
        for p in list(self.plugin.server.online_players):
            if self.is_giant(p) and not self.may(p):
                self.shrink(p, quiet=True)
                p.send_message("§eYou're back to normal size (your rank no longer has /giant).")
            elif self.is_giant(p) and self.busy(p) and not self.hunt.in_game(p):
                self.shrink(p, quiet=True)
                p.send_message("§eGiants shrink back in minigames and dungeons.")

    # ---------- holding ----------
    def holder_of(self, player):
        uid = str(player.unique_id)
        return next((g for g, h in self.held.items() if h["victim"] == uid), None)

    def pick_up(self, giant, victim):
        if self.hunt.in_game(giant) or self.hunt.in_game(victim):   # in the Giant Hunt: only its giant, only its survivors
            if not (self.hunt.is_hunt_giant(giant) and self.hunt.is_survivor(victim)):
                return
        elif self.busy(giant) or self.busy(victim):
            giant.send_message("§cYou can't pick up players in a minigame or a dungeon.")
            return
        if self.holder_of(victim) is not None:
            return
        if self.is_giant(victim):
            giant.send_message("§cThey're a giant too: too big to pick up.")
            return
        self.held[str(giant.unique_id)] = {"victim": str(victim.unique_id), "since": time.time(), "name": victim.name}
        giant.send_message(f"§6You picked up §f{victim.name}§6. §7RT/LT to eat them, crouch to put them down.")
        victim.send_message(f"§c{giant.name} the giant picked you up!")
        try:
            victim.send_title("§cPicked up!", f"§7by {giant.name}")
        except Exception:
            pass
        self.carry(giant, victim)

    def drop(self, giant, gently=True):
        h = self.held.pop(str(giant.unique_id), None)
        if h is None:
            return None
        victim = self.online(h["victim"])
        if victim is not None and gently:
            server = self.plugin.server
            try:
                server.dispatch_command(server.command_sender, f"effect {quoted(victim.name)} slow_falling 6 0 true")
            except Exception:
                pass
            victim.send_message(f"§a{giant.name} put you down.")
        return victim

    def eat(self, giant):
        victim = self.drop(giant, gently=False)
        if victim is None:
            return
        if self.hunt.is_hunt_giant(giant) and self.hunt.is_survivor(victim):
            self.hunt.out(victim, "eaten")      # the hunt: out, not dead
            try:
                giant.play_sound(giant.location, "random.burp", 1.0, 0.6)
            except Exception:
                pass
            return
        uid = str(victim.unique_id)
        self.eaten[uid] = giant.name
        self.eating.add(uid)
        try:
            victim.health = 0
        except Exception:
            server = self.plugin.server
            server.dispatch_command(server.command_sender, f"kill {quoted(victim.name)}")
        finally:
            self.eating.discard(uid)
        try:
            giant.play_sound(giant.location, "random.burp", 1.0, 0.6)
        except Exception:
            pass
        giant.send_message(f"§6Nom. You ate §f{victim.name}§6.")
        self.plugin.logger.info(f"[Giant] {giant.name} ate {victim.name}")

    def carry(self, giant, victim):
        from endstone.level import Location
        l = giant.location
        yaw = math.radians(l.yaw)
        x = l.x - math.sin(yaw) * HOLD_OUT
        z = l.z + math.cos(yaw) * HOLD_OUT
        victim.teleport(Location(giant.dimension, x, l.y + HOLD_UP, z, 0.0, (l.yaw + 180.0) % 360.0))  # facing the giant

    def tick(self):
        """Every tick while someone is held: keep them in the giant's hand."""
        if not self.held:
            return
        now = time.time()
        for g, h in list(self.held.items()):
            giant, victim = self.online(g), self.online(h["victim"])
            if giant is None or victim is None or getattr(victim, "is_dead", False) or getattr(giant, "is_dead", False):
                self.held.pop(g, None)
                continue
            if not self.is_giant(giant) or giant.is_sneaking or now - h["since"] > HOLD_SECONDS \
                    or victim.dimension.name != giant.dimension.name:
                self.drop(giant)
                continue
            self.carry(giant, victim)

    # ---------- RT / LT ----------
    def _press(self, giant, target):
        """A giant pressed RT or LT (on target, or on nothing in particular). True if it was used here."""
        h = self.held.get(str(giant.unique_id))
        if h is not None:
            if time.time() - h["since"] >= GRACE:
                self.eat(giant)
            return True
        if target is not None and hasattr(target, "xuid") and target is not giant:
            self.pick_up(giant, target)
            return True
        return False

    def on_damage(self, event):
        """Hits (RT): a giant hitting a player picks them up / eats; held players can't be hurt by anything else."""
        actor = event.actor
        uid = str(getattr(actor, "unique_id", ""))
        if uid in self.eating:
            return False
        if hasattr(actor, "xuid") and self.holder_of(actor) is not None:
            src = None
            try:
                src = event.damage_source.actor
            except Exception:
                pass
            holder = self.online(self.holder_of(actor))
            if src is not None and holder is not None and str(getattr(src, "unique_id", "")) == str(holder.unique_id):
                self._press(holder, actor)
            event.cancel()       # the held player is safe from everything but being eaten
            return True
        try:
            src = event.damage_source.actor
        except Exception:
            return False
        if src is None or not hasattr(src, "xuid") or not self.is_giant(src):
            return self.hunt.on_damage(event)
        giant = self.plugin.server.get_player(src.unique_id) if hasattr(src, "unique_id") else None
        if giant is None:
            return False
        if self.held.get(str(giant.unique_id)) is not None:
            self._press(giant, actor)
            event.cancel()
            return True
        if hasattr(actor, "xuid"):
            self._press(giant, actor)
            event.cancel()
            return True
        return self.hunt.on_damage(event)

    def on_interact_actor(self, event):
        """LT on a player: pick up / eat."""
        player = event.player
        if not self.is_giant(player):
            return False
        if self.held.get(str(player.unique_id)) is not None or hasattr(event.actor, "xuid"):
            self._press(player, event.actor)
            event.cancel()
            return True
        return False

    def on_interact(self, event):
        """LT on a block or the air while holding someone: eat."""
        player = event.player
        if self.is_giant(player) and self.held.get(str(player.unique_id)) is not None:
            self._press(player, None)
            event.cancel()
            return True
        return False

    def on_command(self, event):
        """Held players can't teleport (or anything else) out of the giant's hand. Giant Hunt players: only a few commands."""
        if self.hunt.on_command(event):
            return True
        if self.holder_of(event.player) is not None:
            event.player.send_message("§cYou can't use commands while a giant is holding you.")
            event.cancel()
            return True
        return False

    def on_death(self, event):
        self.hunt.on_death(event.player)
        uid = str(event.player.unique_id)
        name = self.eaten.pop(uid, None)
        for g, h in list(self.held.items()):
            if h["victim"] == uid or g == uid:
                self.held.pop(g, None)
        if name:
            try:
                event.death_message = f"§6{event.player.name} was eaten by §e{name}§6 the giant"
            except Exception:
                pass
