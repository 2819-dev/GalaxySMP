"""Fishing tournaments: timed contests with prizes for the biggest catch.

Staff schedule them on galaxymc.us (Community > #Events > Fishing). The website sends the list ("fishing") when we
connect and whenever it changes; this runs them by itself:
  - it announces the start (and a 5-minute warning before it);
  - while one runs, every fish a player picks up while holding a fishing rod (that's how a catch reaches you) gets a
    length and weight, is shown on the action bar and sent to the website; the heaviest catch per player counts;
  - fish can't be dropped during a tournament (so nobody hands fish to a friend);
  - /fishing shows the current standings (or when the next one starts).
The website ends it, pays the prizes and announces the winner.
Any time (tournament or not), a fish picked up with a rod in hand counts for the Fisher job and fishing quests; fish
somebody dropped don't.
"""

import random
import time
import uuid

from endstone.form import ActionForm

from endstone_galaxylink import ui
from endstone_galaxylink.webcall import call, fire, error_of

ICON = "textures/ui/gsmp_mi_fish"
FISH = {  # item -> (name, min cm, max cm, grams per cm³ factor)
    "minecraft:cod": ("Cod", 25, 90, 0.0105),
    "minecraft:salmon": ("Salmon", 35, 120, 0.0110),
    "minecraft:tropical_fish": ("Tropical fish", 6, 30, 0.0200),
    "minecraft:pufferfish": ("Pufferfish", 10, 45, 0.0300),
}
TROPHY_CHANCE = 0.03     # a rare monster: up to 30% bigger than the usual maximum
MIN_GAP = 1.5            # seconds between two counted catches of one player
LOOSE_SECONDS = 300      # a dropped fish item lasts 5 minutes in the world


def measure(item_type, rng=random):
    """A caught fish's (key, name, length cm, weight g), or None if it isn't a fish. Most fish are mid-sized; big ones are rare."""
    spec = FISH.get(item_type)
    if spec is None:
        return None
    name, lo, hi, k = spec
    r = (rng.random() + rng.random() + rng.random()) / 3   # a bell curve between 0 and 1
    length = lo + (hi - lo) * r
    if rng.random() < TROPHY_CHANCE:
        length = hi * (1 + 0.3 * rng.random())
    length = round(length, 1)
    weight = max(1, int(round(k * length ** 3)))
    return item_type.split(":", 1)[1], name, length, weight


def type_of(stack):
    """An item stack's id, e.g. 'minecraft:cod' (ItemStack.type is an ItemType on newer Endstone)."""
    return str(getattr(stack.type, "id", stack.type))


def weight_text(g):
    return f"{g / 1000:.2f} kg" if g >= 1000 else f"{int(g)} g"


class Fishing:
    def __init__(self, plugin):
        self.plugin = plugin
        saved = plugin.economy.get_config("fishing_cache") or {}
        self.tournaments = list(saved.get("tournaments") or [])
        self.told = set()        # (id, "start" | "soon") already announced
        self.last = {}           # player xuid -> time of the last counted catch
        self.best = {}           # (tournament id, xuid) -> best weight this session (for "new best!")
        self.loose = {}          # fish item -> times players dropped one (so picking it up again isn't a catch)

    # ---------- the schedule ----------
    def update(self, msg):
        rows = []
        for t in (msg.get("tournaments") or [])[:10]:
            try:
                rows.append({"id": int(t["id"]), "title": str(t.get("title") or "Fishing tournament")[:60], "start": float(t["start"]), "end": float(t["end"]),
                             "prizes": [int(x) for x in (t.get("prizes") or [])][:3]})
            except (KeyError, TypeError, ValueError):
                continue
        self.tournaments = rows
        self.plugin.economy.set_config("fishing_cache", {"tournaments": rows})

    def live(self, now=None):
        now = time.time() if now is None else now
        for t in self.tournaments:
            if t["start"] <= now < t["end"]:
                return t
        return None

    def upcoming(self, now=None):
        now = time.time() if now is None else now
        later = [t for t in self.tournaments if t["start"] > now]
        return min(later, key=lambda t: t["start"]) if later else None

    def prize_text(self, t):
        return " · ".join(f"{place} {ui.money(c)}" for place, c in zip(("1st", "2nd", "3rd"), t.get("prizes") or []) if c)

    def tick(self):
        """Every few seconds: start and warning announcements."""
        now = time.time()
        for t in self.tournaments:
            soon = (t["id"], "soon")
            if soon not in self.told and 0 < t["start"] - now <= 300:
                self.told.add(soon)
                self._broadcast(f"§b§lFishing tournament in 5 minutes:§r §f{t['title']}§7. Grab a fishing rod!")
            start = (t["id"], "start")
            if start not in self.told and t["start"] <= now < min(t["end"], t["start"] + 120):
                self.told.add(start)
                prizes = self.prize_text(t)
                self._broadcast(f"§b§lThe fishing tournament has started!§r §f{t['title']}§7 runs for {ui.countdown(t['end'] - t['start'])}. "
                                f"The heaviest fish wins{(': ' + prizes) if prizes else ''}. §e/fishing§7 shows the standings.")
            if start in self.told and now >= t["end"] and (t["id"], "end") not in self.told:
                self.told.add((t["id"], "end"))
                self._broadcast(f"§b{t['title']}§7 is over! Results in a moment.")

    def _broadcast(self, text):
        for p in self.plugin.server.online_players:
            try:
                p.send_message(text)
            except Exception:
                pass

    # ---------- catches ----------
    def holding_rod(self, player):
        try:
            item = player.inventory.item_in_main_hand
            return item is not None and type_of(item) == "minecraft:fishing_rod"
        except Exception:
            return False

    def on_pickup(self, event):
        """A fish picked up with a rod in hand is a catch: it counts for the Fisher job and fishing quests, and during a
        tournament it gets a length and weight. Fish someone dropped don't count. Never cancels the pickup."""
        try:
            stack = event.item.item_stack
            kind = type_of(stack)
        except Exception:
            return False
        if kind not in FISH or not self.holding_rod(event.player):
            return False
        p = event.player
        x = str(p.xuid)
        now = time.time()
        if self.was_dropped(kind, now):
            return False
        if now - self.last.get(x, 0) < MIN_GAP:
            return False
        self.last[x] = now
        for part, call_it in (("jobs", lambda o: o.on_fish(p)), ("progress", lambda o: o.did(p, "fish")),
                              ("skills", lambda o: o.on_fish(p, kind))):
            obj = getattr(self.plugin, part, None)
            if obj is not None:
                try:
                    call_it(obj)
                except Exception as e:
                    self.plugin.logger.error(f"Fishing catch ({part}): {e}")
        t = self.live()
        if t is None:
            return False
        key, name, length, weight = measure(kind)
        best_key = (t["id"], x)
        before = self.best.get(best_key, 0)
        if weight > before:
            self.best[best_key] = weight
        new_best = weight > before
        try:
            p.send_popup(f"§b{name}§f  {length} cm · §l{weight_text(weight)}§r" + ("  §a§lNew best!" if new_best and before else ""))
        except Exception:
            pass
        fire(self.plugin, "/api/plugin/fishing", {"action": "catch", "tournamentId": t["id"], "xuid": x, "name": p.name, "fish": key,
                                                   "length": length, "weight": weight, "ref": f"{t['id']}-{x}-{uuid.uuid4().hex[:12]}"})
        return False

    def was_dropped(self, kind, now):
        """True (and forgets one) if a player dropped this kind of fish in the last 5 minutes: picking it up again isn't a catch."""
        times = [t for t in self.loose.get(kind, []) if now - t < LOOSE_SECONDS]
        hit = bool(times)
        if hit:
            times.pop(0)
        self.loose[kind] = times
        return hit

    def on_drop(self, event):
        """No dropping fish during a tournament (no handing fish to a friend). Other times, dropped fish are remembered so
        picking them up again doesn't count as a catch."""
        try:
            kind = type_of(event.item)
        except Exception:
            return False
        if kind not in FISH:
            return False
        if self.live() is None:
            try:
                n = max(1, int(getattr(event.item, "amount", 1) or 1))
            except Exception:
                n = 1
            lst = self.loose.setdefault(kind, [])
            lst.extend([time.time()] * min(n, 64))
            del lst[:-500]
            return False
        event.is_cancelled = True
        ui.say(event.player, "warn", "Fish can't be dropped during the fishing tournament.")
        return True

    # ---------- /fishing ----------
    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return
        t = self.live()
        if t is None:
            nxt = self.upcoming()
            if nxt is None:
                return ui.empty_page(self.plugin, sender, "phone", "Fishing", "Fishing tournaments",
                                     ["§fNo tournament is planned right now.", "§7Watch Community > Events > Fishing", "§7on galaxymc.us."])
            prizes = self.prize_text(nxt)
            return ui.empty_page(self.plugin, sender, "phone", "Fishing", "The next fishing tournament",
                                 [f"§f{nxt['title']}", f"§7Starts in §f{ui.countdown(nxt['start'] - time.time())}"] + ([f"§7Prizes: §f{prizes}"] if prizes else []))

        def show(p, status, data):
            if status != 200 or not data.get("ok"):
                return ui.say(p, "bad", error_of(status, data, "The standings couldn't be fetched right now."))
            lines = [ui.intro(f"Ends in {ui.countdown(t['end'] - time.time())} · {data.get('players', 0)} fishing"),
                     f"§l§f{t['title']}§r"]
            prizes = self.prize_text(t)
            if prizes:
                lines.append(ui.kv("Prizes", prizes))
            board = data.get("board") or []
            if board:
                lines.append(ui.section("Biggest catches") + "\n" + "\n".join(
                    f"§7{r.get('place')}. {'§b' if r.get('xuid') == str(p.xuid) else '§f'}{r.get('name')}§7  {r.get('fishName')} {r.get('length')} cm · §f{weight_text(r.get('weight') or 0)}"
                    for r in board[:10]))
            else:
                lines.append("§7No catches yet. Be the first!")
            mine = data.get("mine")
            if mine and mine.get("place", 0) > 10:
                lines.append(f"§7You: place {mine.get('place')}, {mine.get('fishName')} {weight_text(mine.get('weight') or 0)}")
            lines.append("§7Hold your fishing rod when you reel a fish in. Fish can't be dropped while the tournament runs.")
            form = ActionForm(title=ui.title("Fishing tournament", "play"), content=ui.page(lines))
            form.add_button(ui.button("Refresh", "See the latest standings"), icon="textures/ui/gsmp_mi_refresh", on_click=lambda pp: self.command(pp))
            ui.close(form)
            p.send_form(form)
        call(self.plugin, sender, "/api/plugin/fishing", {"action": "board", "tournamentId": t["id"], "xuid": str(sender.xuid)}, show)
