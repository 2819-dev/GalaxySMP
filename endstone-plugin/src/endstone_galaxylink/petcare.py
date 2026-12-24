"""Pet care (2.172): feed, wash and play with your Penguins, Dumplings, Blubs and Bunnies, and give them a bed and a food bowl.

Pet Supplies (no crafting recipe: factories make them in Galaxy Business, stores sell them, and the Shop has them under Pet Supplies
at a higher price; add-on side: resource-pack/draw_pet_care.py):
  Pet Food    (galaxysmp:pet_food)     tap your pet with it: it eats (Fed +45, a little Fun). Or put it in a Food Bowl.
  Pet Shampoo (galaxysmp:pet_shampoo)  tap your pet with it: a bubbly bath (Clean back to 100). One bottle, one bath.
  Toy Ball    (galaxysmp:pet_ball)     tap your pet with it: you throw it and your pet fetches it (lots of Fun). Never used up.
  Pet Bed     (galaxysmp:pet_cushion)  a round cushion bed. At night your pets curl up on a bed near them and sleep: they heal,
                                       don't get bored or hungry, and wake up at sunrise (or when you play with them).
  Food Bowl   (galaxysmp:pet_bowl)     tap it with Pet Food to fill it (4 servings). A hungry pet near it walks over and eats
                                       by itself, so pets that live at home are fed while you're away. Tap it empty-handed to see it.
(The block is called pet_cushion, not pet_bed: block names with "bed" in them count as dangerous to pets in petlife.py.)

Two new meters on every pet, next to Fun (pet_book.fed, pet_book.clean; they only go down while the pet is near a player, so
nothing happens to pets while nobody is around):
  Fed     100 -> 0 in about 8 hours together.  Hungry (under 25): it gets bored faster and learns at half speed (XP).
  Clean   100 -> 0 in about 12 hours together. Dirty (under 25): it gets bored a little faster and has dust on it.
           Penguins also get a little cleaner each time they play in the water.
Caring gives XP too (petlevels.py): feeding and washing count once every so often, so it can't be spammed.

Beds and bowls are remembered where they are placed (table pet_spots), so a pet can find one without looking at every block.
"""
import math
import random
import time

from endstone_galaxylink import money

FOOD, SHAMPOO, BALL = "galaxysmp:pet_food", "galaxysmp:pet_shampoo", "galaxysmp:pet_ball"
BED, BOWL = "galaxysmp:pet_cushion", "galaxysmp:pet_bowl"
SUPPLIES = {FOOD: "Pet Food", SHAMPOO: "Pet Shampoo", BALL: "Toy Ball", BED: "Pet Bed", BOWL: "Food Bowl"}
SERVINGS = "galaxysmp:servings"   # the bowl's block state, 0-4
BOWL_MAX = 4

FED_START = CLEAN_START = 80.0
FED_LOSS = 100.0 / (8 * 60)       # points a minute
CLEAN_LOSS = 100.0 / (12 * 60)
HUNGRY = DIRTY = 25.0
FEED_GAIN = 45.0
EAT_WHEN = 60.0                   # a pet goes to a bowl when Fed is under this
FEED_XP, WASH_XP, BALL_XP = 2.0, 3.0, 4.0
FEED_XP_EVERY, WASH_XP_EVERY, BALL_XP_EVERY = 600.0, 1800.0, 300.0
BALL_COOLDOWN = 20.0
BOWL_R = 12                       # a hungry pet notices a bowl this close...
BED_R = 16                        # ...and a bed this close at night
BED_R_HOME = 22                   # (a pet that lives at home looks across its whole room)
NAP_SECONDS = 45                  # one nap; at night it naps again and again until sunrise
SPLASH_CLEAN = 3.0                # a penguin's dip in the water

FED_LABELS = [(75, "Full", "§a"), (45, "Peckish", "§e"), (HUNGRY, "Hungry", "§6"), (0, "Starving", "§c")]
CLEAN_LABELS = [(75, "Sparkling", "§b"), (45, "Clean", "§a"), (DIRTY, "Grubby", "§e"), (0, "Dirty", "§6")]


def label(value, table):
    for need, name, col in table:
        if value >= need:
            return name, col
    return table[-1][1], table[-1][2]


def is_night(plugin):
    """True between dusk and dawn in the Overworld (game ticks 12,500 to 23,500)."""
    try:
        t = int(plugin.server.level.time) % 24000
    except Exception:
        return False
    return 12500 <= t <= 23500


class PetCare:
    def __init__(self, pets):
        self.pets = pets
        self.plugin = pets.plugin
        self.db = pets.db
        self.db.execute("CREATE TABLE IF NOT EXISTS pet_spots (dim TEXT, x INTEGER, y INTEGER, z INTEGER, kind TEXT, PRIMARY KEY (dim, x, y, z))")
        self.db.commit()
        self.spots = {(r[0], r[1], r[2], r[3]): r[4] for r in self.db.execute("SELECT dim, x, y, z, kind FROM pet_spots").fetchall()}
        self.washed, self.fed_xp, self.ball_at, self.last = {}, {}, {}, {}

    # ---------- where the beds and bowls are ----------
    def remember(self, dim_name, x, y, z, kind):
        self.spots[(dim_name, x, y, z)] = kind
        self.db.execute("INSERT OR REPLACE INTO pet_spots (dim, x, y, z, kind) VALUES (?,?,?,?,?)", (dim_name, x, y, z, kind))
        self.db.commit()

    def forget(self, dim_name, x, y, z):
        if self.spots.pop((dim_name, x, y, z), None) is not None:
            self.db.execute("DELETE FROM pet_spots WHERE dim = ? AND x = ? AND y = ? AND z = ?", (dim_name, x, y, z))
            self.db.commit()

    def near(self, dim_name, x, y, z, kind, r):
        """The beds or bowls within r blocks, closest first: [(x, y, z)]."""
        out = [(k[1], k[2], k[3]) for k, v in self.spots.items()
               if v == kind and k[0] == dim_name and abs(k[1] + 0.5 - x) <= r and abs(k[3] + 0.5 - z) <= r and abs(k[2] - y) <= 8]
        return sorted(out, key=lambda s: (s[0] + 0.5 - x) ** 2 + (s[2] + 0.5 - z) ** 2)

    def block(self, dim, s):
        try:
            return dim.get_block_at(s[0], s[1], s[2])
        except Exception:
            return None

    def check(self, dim, s, kind):
        """The block at s if it is still that kind of block (a stale spot is forgotten)."""
        b = self.block(dim, s)
        if b is None:
            return None
        if str(b.type) != kind:
            self.forget(dim.name, s[0], s[1], s[2])
            return None
        return b

    @staticmethod
    def servings(block):
        try:
            return int(dict(block.data.block_states).get(SERVINGS) or 0)
        except Exception:
            return 0

    def set_servings(self, block, n):
        try:
            st = dict(block.data.block_states)
            st[SERVINGS] = max(0, min(BOWL_MAX, int(n)))
            block.set_data(self.plugin.server.create_block_data(BOWL, st))
        except Exception:
            pass

    # ---------- block events (from plugin.py, after the plot rules) ----------
    def on_placed(self, event):
        try:
            b = event.block_replaced
        except Exception:
            b = getattr(event, "block", None)
        if b is None:
            return
        dim_name, x, y, z = b.dimension.name, b.x, b.y, b.z

        def look():
            d = next((d for d in self.plugin.server.level.dimensions if d.name == dim_name), None)
            if d is None:
                return
            t = str(d.get_block_at(x, y, z).type)
            if t in (BED, BOWL):
                self.remember(dim_name, x, y, z, t)
        self.plugin.server.scheduler.run_task(self.plugin, look, delay=2)

    def on_break(self, event):
        b = event.block
        t = str(b.type)
        if t not in (BED, BOWL):
            return
        if t == BOWL:
            n = self.servings(b)
            if n:
                money.give(event.player, money.make_stacks(FOOD, n))
        self.forget(b.dimension.name, b.x, b.y, b.z)

    def on_interact(self, event):
        """A Food Bowl: tap with Pet Food to fill it, empty-handed to see how full it is."""
        from endstone.event import PlayerInteractEvent
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        if not getattr(event, "has_block", False):
            return False
        b, p = event.block, event.player
        t = str(b.type)
        if t not in (BOWL, BED):
            return False
        if (b.dimension.name, b.x, b.y, b.z) not in self.spots:
            self.remember(b.dimension.name, b.x, b.y, b.z, t)     # placed before this was known: learn it now
        hand = p.inventory.item_in_main_hand
        item = money.item_id(hand) if hand is not None else None
        if t == BED:
            if item is None and not p.is_sneaking:
                p.send_popup("§fPet Bed §7· pets near it sleep here at night")
            return False
        if p.is_sneaking and item != FOOD:
            return False
        event.is_cancelled = True
        now, k = time.time(), str(p.unique_id)
        if now - self.last.get(k, 0) < 0.35:
            return True
        self.last[k] = now
        n = self.servings(b)
        if item == FOOD:
            if n >= BOWL_MAX:
                p.send_popup(f"§7The bowl is full ({BOWL_MAX} servings)")
                return True
            add = min(BOWL_MAX - n, hand.amount) if p.is_sneaking else 1
            self.set_servings(b, n + add)
            take(p, hand, add)
            try:
                p.play_sound(p.location, "random.pop", 0.7, 0.9)
            except Exception:
                pass
            p.send_popup(f"§aFood Bowl §f{n + add} of {BOWL_MAX} servings")
        else:
            p.send_popup(f"§fFood Bowl §7{n} of {BOWL_MAX} servings" + ("" if n else " · tap it with Pet Food"))
        return True

    # ---------- tapping your own pet with a supply ----------
    def on_pet_tap(self, player, actor, held):
        """Pet Food, Pet Shampoo or a Toy Ball on your own pet. True when it handled the tap."""
        if held not in (FOOD, SHAMPOO, BALL):
            return False
        life = self.pets.life
        e = life.entry_of(actor)
        name = life.name(e) if e else (str(getattr(actor, "name_tag", "") or "").strip() or "Your pet")
        now, k = time.time(), str(player.unique_id)
        if now - self.last.get(k, 0) < 0.5:
            return True
        self.last[k] = now
        if e is None or not e.valid():
            player.send_message(f"§e{name} §7can't do that right now. Try again in a moment.")
            return True
        hand = player.inventory.item_in_main_hand
        if held == FOOD:
            if life.fed_of(e.fun_key) >= 98:
                player.send_message(f"§7{name} is full and doesn't want any more.")
                return True
            take(player, hand, 1)
            self.eat(e, FEED_GAIN)
            player.send_message(f"§a{name} §7munches the food happily. §8Fed: {label(life.fed_of(e.fun_key), FED_LABELS)[0]}")
            if now - self.fed_xp.get(e.fun_key, 0) >= FEED_XP_EVERY:
                self.fed_xp[e.fun_key] = now
                life.add_xp(e, FEED_XP)
        elif held == SHAMPOO:
            if e.busy:
                player.send_message(f"§e{name} §7is busy right now. Try again in a moment.")
                return True
            take(player, hand, 1)
            life.start(e, self.bath(e))
            player.send_message(f"§b{name} §7gets a bubbly bath!")
            if now - self.washed.get(e.fun_key, 0) >= WASH_XP_EVERY:
                self.washed[e.fun_key] = now
                life.add_xp(e, WASH_XP)
        else:
            wait = BALL_COOLDOWN - (now - self.ball_at.get(e.fun_key, 0))
            if wait > 0:
                player.send_message(f"§7{name} is still catching its breath: try again in {int(wait) + 1} s.")
                return True
            if e.busy or not life.awake(actor):
                player.send_message(f"§e{name} §7can't play fetch right now." + (" Let it up first." if not life.awake(actor) else ""))
                return True
            spot = self.throw_spot(player, e)
            if spot is None:
                player.send_message("§7There's no room to throw the ball here. Find an open spot.")
                return True
            self.ball_at[e.fun_key] = now
            life.start(e, self.fetch(e, spot))
            player.send_message(f"§a{name} §7runs after the ball!")
        return True

    def eat(self, e, gain):
        life = self.pets.life
        life.add_fed(e, gain)
        life.add_fun(e, 4)
        if e.valid():
            life.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.6)
            life.at(e.actor, "playsound random.eat @a[x={x},y={y},z={z},r=12] {x} {y} {z} 0.7 1.3", dy=0.3)
            life.on_pet(e.actor, "effect {pet} regeneration 4 0 true")

    # ---------- scripts (run by PetLife.start) ----------
    def bath(self, e):
        life = self.pets.life
        for i in range(6):
            if not e.valid():
                return
            life.at(e.actor, "particle minecraft:bubble_column_up_particle {x} {y} {z}", dy=0.4, dx=random.uniform(-0.3, 0.3), dz=random.uniform(-0.3, 0.3))
            life.at(e.actor, "particle minecraft:water_splash_particle {x} {y} {z}", dy=0.6)
            if i % 2 == 0:
                life.at(e.actor, "playsound random.swim @a[x={x},y={y},z={z},r=12] {x} {y} {z} 0.5 1.6", dy=0.3)
            yield 5
        life.hop(e, 4)
        life.add_clean(e, 100)
        life.add_fun(e, 6)
        if e.valid():
            life.at(e.actor, "particle minecraft:totem_particle {x} {y} {z}", dy=0.8)
            life.say(e, "bath", f"§b{life.name(e)} §7is squeaky clean!", every=5)
        e.next_play = time.time() + 8

    def throw_spot(self, player, e):
        """Where the ball lands: about 6 blocks in front of the player, on a spot the pet can stand."""
        life = self.pets.life
        try:
            l = player.location
            yaw = math.radians(l.yaw)
            dim = e.actor.dimension
            if player.dimension.name != dim.name:
                return None
            for dist in (6.5, 5.0, 3.5):
                x, z = l.x - math.sin(yaw) * dist, l.z + math.cos(yaw) * dist
                if life.in_spawn(dim.name, x, z):
                    continue
                for dy in (0, 1, -1, 2, -2):
                    y = math.floor(l.y) + dy
                    if life.stand_at(dim, x, y, z) == "land":
                        return (x, float(y), z)
        except Exception:
            return None
        return None

    def fetch(self, e, spot):
        """Run to the ball, pick it up, bring it back to the owner and hop for joy."""
        life = self.pets.life
        life.at(e.actor, "playsound random.bow @a[x={x},y={y},z={z},r=12] {x} {y} {z} 0.5 1.4", dy=1.0)
        got = yield from life.walk(e, lambda: spot, 1.0)
        if got and e.valid():
            life.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.5)
            yield 4
            back = yield from life.walk(e, lambda: life.owner_spot(e), 2.0, steps=80)
            if back and e.valid():
                life.hop(e, 6)
                yield 4
                life.at(e.actor, "particle minecraft:heart_particle {x} {y} {z}", dy=1.0)
                life.say(e, "fetch", f"§b{life.name(e)} §7brought the ball back!", every=5)
                life.add_fun(e, 14)
                now = time.time()
                if now - self.ball_at.get(("xp", e.fun_key), 0) >= BALL_XP_EVERY:
                    self.ball_at[("xp", e.fun_key)] = now
                    life.add_xp(e, BALL_XP)
        e.next_play = time.time() + 10

    def go_eat(self, e, spot):
        """Walk to the bowl, eat a serving and walk on."""
        life = self.pets.life
        target = (spot[0] + 0.5, spot[1], spot[2] + 0.5)
        got = yield from life.walk(e, lambda: target, 1.3)
        if got and e.valid():
            b = self.check(e.actor.dimension, spot, BOWL)
            n = self.servings(b) if b is not None else 0
            if n:
                for _ in range(3):
                    if not e.valid():
                        return
                    life.at(e.actor, "playsound random.eat @a[x={x},y={y},z={z},r=12] {x} {y} {z} 0.6 1.3", dy=0.3)
                    yield 8
                b = self.check(e.actor.dimension, spot, BOWL)
                if b is not None and self.servings(b):
                    self.set_servings(b, self.servings(b) - 1)
                    self.eat(e, FEED_GAIN)
                    life.say(e, "bowl", f"§b{life.name(e)} §7ate from its bowl.", every=120)
        e.next_play = time.time() + 6

    def nap(self, e, spot):
        """Curl up on the bed: zzz, healing, no Fun or Fed lost (PetLife skips those while e.napping)."""
        life = self.pets.life
        target = (spot[0] + 0.5, spot[1], spot[2] + 0.5)
        got = yield from life.walk(e, lambda: target, 0.8)
        if not got or not e.valid():
            e.next_play = time.time() + 20
            return
        try:
            a = e.actor
            a.teleport(life.loc(a.dimension, target[0], spot[1] + 0.3, target[2]))
        except Exception:
            pass
        e.napping = True
        life.say(e, "nap", f"§b{life.name(e)} §7curled up in its bed. §8zzz", every=600)
        end = time.time() + NAP_SECONDS
        try:
            while time.time() < end and e.valid() and e.napping:
                if self.check(e.actor.dimension, spot, BED) is None:
                    break
                life.at(e.actor, "particle minecraft:note_particle {x} {y} {z}", dy=0.9)
                life.on_pet(e.actor, "effect {pet} regeneration 6 0 true")
                yield 60
        finally:
            e.napping = False
        life.add_fun(e, 3)
        e.next_play = time.time() + 2

    def plan(self, e, now, lives_here):
        """Something a pet should do for itself before playing: eat from a bowl when hungry, sleep in a bed at night.
        Returns a script to start, or None."""
        life = self.pets.life
        a = e.actor
        try:
            dim, l = a.dimension, a.location
        except Exception:
            return None
        if life.fed_of(e.fun_key) < EAT_WHEN:
            for s in self.near(dim.name, l.x, l.y, l.z, BOWL, BOWL_R if not lives_here else BED_R_HOME)[:3]:
                b = self.check(dim, s, BOWL)
                if b is not None and self.servings(b) and life.can_reach(dim, l, (s[0] + 0.5, s[1], s[2] + 0.5), 1.3):
                    return self.go_eat(e, s)
        if is_night(self.plugin) and dim.name == "Overworld":
            for s in self.near(dim.name, l.x, l.y, l.z, BED, BED_R_HOME if lives_here else BED_R)[:3]:
                if self.check(dim, s, BED) is not None and life.can_reach(dim, l, (s[0] + 0.5, s[1], s[2] + 0.5), 0.8):
                    return self.nap(e, s)
        return None


def take(player, hand, n):
    """Uses up n of the stack in the player's hand."""
    try:
        if hand.amount > n:
            hand.amount = hand.amount - n
            player.inventory.item_in_main_hand = hand
        else:
            player.inventory.item_in_main_hand = None
    except Exception:
        pass
