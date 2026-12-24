"""Store shopping (Shop Furniture): fill a basket from the shelves, pay at the Cash Register, and Anti-Theft Alarms.

Shopping basket
  In a shop plot that has a Cash Register, tapping a shop chest that sells something offers "Add to basket". Nothing is
  taken yet: the basket remembers what you picked (in this shop only). Pay for it all at once at a register: by yourself
  (self checkout) or a cashier rings it up for you. Tap a placed Shopping Basket block to see your basket.
  Leaving the shop with an unpaid basket puts everything back on the shelves.

Anti-Theft Alarm
  The shop owner (or anyone who can set up a register there) places one, usually on the wall above the door, and taps it to
  turn it on. When someone with an unpaid basket walks under or past it, it sounds an alarm and flashes, the items go back on
  the shelves, and the shop owner is told. Nothing can actually be stolen: unpaid items are never in anyone's inventory.
"""

import json
import math
import time

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import money, ui

ALARM = "galaxysmp:anti_theft_alarm"
BASKET = "galaxysmp:shopping_basket"
MAX_LINES = 12          # different items in one basket
REACH = 1.8             # blocks (sideways) from an alarm that set it off
BELOW = 4               # blocks under an alarm that still count (a door is two blocks tall)
COOLDOWN = 4            # seconds before the same alarm can sound again


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def under_alarm(a, x, y, z):
    """Is a player at (x, y, z) walking under or right past this alarm?"""
    if math.hypot(x - (a["x"] + 0.5), z - (a["z"] + 0.5)) > REACH:
        return False
    return -1 <= a["y"] - y <= BELOW


def basket_total(lines, shops):
    """(total cents, [(shop chest id, times, shop chest)] still on sale) for a basket's lines."""
    out, total = [], 0
    for sid, times in lines:
        s = shops.get(sid)
        if not s or s.get("mode") != "sell":
            continue
        times = min(times, s["stock"] // max(1, s["amount"]))
        if times <= 0:
            continue
        out.append((sid, times, s))
        total += times * s["price"]
    return total, out


class Baskets:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.alarms = self.eco.get_config("theft_alarms") or {}    # "dim:x:y:z" -> {dim, x, y, z, plot, owner, owner_name}
        self.baskets = {}       # player xuid -> {"plot": plot id, "lines": [[shop chest id, times]]}
        self.sounded = {}       # alarm key -> when it last went off
        self.last_tap = {}

    def save(self):
        self.eco.set_config("theft_alarms", self.alarms)

    # ---------- the basket ----------
    def can_basket(self, s):
        """Only in a shop with a Cash Register (somewhere to pay)."""
        regs = getattr(self.plugin, "registers", None)
        return bool(regs) and s.get("mode") == "sell" and any(r.get("plot") == s.get("plot") for r in regs.regs.values())

    def of(self, xuid):
        return self.baskets.get(str(xuid))

    def summary(self, xuid, plot=None):
        """(total, items, lines) of a player's basket (in this plot, if given)."""
        b = self.of(xuid)
        if not b or (plot is not None and b["plot"] != plot):
            return 0, 0, []
        total, lines = basket_total(b["lines"], self.plugin.shopchests.shops)
        return total, sum(t * s["amount"] for _, t, s in lines), lines

    def add_form(self, p, sid):
        sc = self.plugin.shopchests
        s = sc.shops.get(sid)
        if not s:
            return

        def submit(p2, data):
            try:
                times = max(1, min(64, int(float(json.loads(data)[0]))))
            except (ValueError, IndexError, TypeError):
                return
            self.add(p2, sid, times)
        p.send_form(ModalForm(title=ui.title("Add to basket", "shop"), controls=[
            TextInput(f"How many? ({s['amount']} {sc.item_name(s)} for {money.exact(s['price'])} each time)", "1", "1")],
            submit_button="Add", on_submit=submit))

    def add(self, p, sid, times):
        sc = self.plugin.shopchests
        s = sc.shops.get(sid)
        if not s or not self.can_basket(s):
            return ui.say(p, "bad", "This shop doesn't have a checkout.")
        b = self.of(p.xuid)
        if b is None or b["plot"] != s["plot"]:
            b = self.baskets[str(p.xuid)] = {"plot": s["plot"], "lines": []}
        line = next((l for l in b["lines"] if l[0] == sid), None)
        have = line[1] if line else 0
        times = min(times, s["stock"] // s["amount"] - have)
        if times <= 0:
            return ui.say(p, "warn", "There isn't any more of that in stock.")
        if line:
            line[1] += times
        elif len(b["lines"]) >= MAX_LINES:
            return ui.say(p, "warn", f"Your basket is full ({MAX_LINES} different items). Pay for it at the register first.")
        else:
            b["lines"].append([sid, times])
        total, items, _ = self.summary(p.xuid)
        ui.say(p, "good", f"Added {times * s['amount']}x {sc.item_name(s)}. Basket: {items} items, {money.exact(total)}. Pay at the register.")

    def show(self, p):
        total, items, lines = self.summary(p.xuid)
        sc = self.plugin.shopchests
        rows = [ui.kv(f"{t * s['amount']}x {sc.item_name(s)}", money.exact(t * s["price"])) for _, t, s in lines]
        body = [ui.intro("Pay for these at the Cash Register. If you leave the shop first, they go back on the shelves." if lines
                         else "Your basket is empty. Tap a shop chest in a store and pick Add to basket.")]
        if rows:
            body += ["\n".join(rows), ui.kv("Total", money.exact(total))]
        form = ActionForm(title=ui.title("Your basket", "shop"), content=ui.page(body))
        for sid, t, s in lines:
            form.add_button(ui.button(f"Remove {sc.item_name(s)}", f"{t * s['amount']} in the basket"), icon="textures/ui/gsmp_mi_trash",
                            on_click=lambda p2, sid=sid: self.remove(p2, sid))
        if lines:
            form.add_button(ui.button("Empty the basket", "Put everything back"), icon="textures/ui/gsmp_mi_back", on_click=lambda p2: self.empty(p2))
        ui.close(form)
        p.send_form(form)

    def remove(self, p, sid):
        b = self.of(p.xuid)
        if b:
            b["lines"] = [l for l in b["lines"] if l[0] != sid]
        self.show(p)

    def empty(self, p, why=None):
        if self.baskets.pop(str(p.xuid), None) is not None and why:
            ui.say(p, "warn", why)

    def settle(self, customer, plot, expect=None, cut=0):
        """Pays for the basket (in this plot): money from the customer, items into their inventory, each shop chest's owner
        paid (their company, when the register is linked to one), minus `cut` cents kept back for the cashier.
        Returns (total, label) or None (and tells the customer why)."""
        sc = self.plugin.shopchests
        total, items, lines = self.summary(customer.xuid, plot)
        if not lines:
            ui.say(customer, "warn", "Your basket is empty (or what you picked sold out).")
            return None
        if expect is not None and total != expect:
            ui.say(customer, "warn", f"Your basket changed: it's {money.exact(total)} now. Ask the cashier to ring it up again.")
            return None
        if any(sc.no_bank(s) for _, _, s in lines):
            ui.say(customer, "bad", "This business can't take payments yet (it has no bank account). Nothing was charged.")
            return None
        if not self.eco.charge(customer, total):
            ui.say(customer, "bad", f"You need {money.exact(total)} for your basket.")
            return None
        dropped = False
        for sid, t, s in lines:
            n = t * s["amount"]
            s["stock"] -= n
            sc.save(sid)
            cost = t * s["price"]
            kept = min(cut, cost)
            cut -= kept
            if cost > kept:
                sc.pay_owner(s, cost - kept, n)
            self.plugin.progress.add(customer, "shop_buys")
            self.plugin.progress.did(customer, "shop_buy")
            self.plugin.progress.bump(s["owner"], "shop_earned", cost, name=s["owner_name"])
            sc._sale(s, sid, customer.xuid, customer.name, n, cost)
            dropped = money.give(customer, money.make_stacks(s["item"], n)) or dropped
            if s["owner"] != str(customer.xuid):
                sc.tell_owner(s, f"§a{customer.name} bought {n}x {sc.item_name(s)} from your shop for {money.exact(t * s['price'])}.")
        self.baskets.pop(str(customer.xuid), None)
        label = ", ".join(f"{t * s['amount']}x {sc.item_name(s)}" for _, t, s in lines)
        if len(label) > 60:
            label = f"{items} items ({len(lines)} kinds)"
        if dropped:
            customer.send_message("§7Some items didn't fit and dropped at your feet.")
        return total, label

    # ---------- blocks: alarms and basket stacks ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        t = str(event.block.type)
        if t not in (ALARM, BASKET):
            return False
        p = event.player
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.7:
            event.is_cancelled = True
            return True
        self.last_tap[str(p.unique_id)] = now
        if t == BASKET:
            if p.is_sneaking:
                return False          # sneak + tap: place blocks against it as usual
            event.is_cancelled = True
            self.show(p)
            return True
        event.is_cancelled = True
        self.tap_alarm(p, event.block)
        return True

    def tap_alarm(self, p, block):
        from endstone_galaxylink.registers import may_own
        k = key_of(block)
        plot = self.plugin.plots.at_block(block)
        a = self.alarms.get(k)
        if a is not None and (plot is None or plot["id"] != a["plot"]):
            del self.alarms[k]
            self.save()
            a = None
        if not may_own(self.plugin, p, plot):
            return ui.say(p, "info", "An Anti-Theft Alarm. It sounds when someone leaves the shop without paying for their basket."
                          + (" It's on." if a else ""))
        if a is None:
            self.alarms[k] = {"dim": block.dimension.name, "x": block.x, "y": block.y, "z": block.z, "plot": plot["id"],
                              "owner": str(p.xuid), "owner_name": p.name}
            self.save()
            ui.say(p, "good", "Alarm on. It sounds when someone walks under or past it with an unpaid basket. Tap again to turn it off.")
            self.beep(self.alarms[k], test=True)
        else:
            del self.alarms[k]
            self.save()
            ui.say(p, "info", "Alarm off.")

    def on_break(self, event):
        if str(event.block.type) != ALARM:
            return
        k = key_of(event.block)
        a = self.alarms.get(k)
        if a is None:
            return
        p = event.player
        if a["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            return p.send_message("§cOnly the shop's owner can take down this alarm.")
        del self.alarms[k]
        self.save()

    # ---------- watching the doors ----------
    def tick(self):
        """Every half second, only for players carrying an unpaid basket."""
        if not self.baskets:
            return
        online = {str(q.xuid): q for q in self.plugin.server.online_players}
        for xuid, b in list(self.baskets.items()):
            p = online.get(xuid)
            if p is None:
                self.baskets.pop(xuid, None)
                continue
            l = p.location
            for k, a in self.alarms.items():
                if a["plot"] == b["plot"] and a["dim"] == p.dimension.name and under_alarm(a, l.x, l.y, l.z):
                    self.trigger(k, a, p)
                    break
            else:
                here = self.plugin.plots.at_player(p)
                if not here or here["id"] != b["plot"]:
                    self.empty(p, "You left the shop without paying, so your basket went back on the shelves.")

    def trigger(self, k, a, p):
        total, items, _ = self.summary(p.xuid, a["plot"])
        self.baskets.pop(str(p.xuid), None)
        if time.time() - self.sounded.get(k, 0) >= COOLDOWN:
            self.sounded[k] = time.time()
            self.beep(a)
        ui.say(p, "bad", "The Anti-Theft Alarm went off: you can't leave with unpaid items. They went back on the shelves.")
        try:
            from endstone_galaxylink.safety import run_cmd
            run_cmd(self.plugin, f'title "{p.name}" actionbar §c§lALARM §r§fPay at the register first', quiet=True)
        except Exception:
            pass
        plot = self.plugin.plots.plots.get(a["plot"])
        shop = self.plugin.plots.label(plot) if plot else "your shop"
        msg = f"§c[Alarm] {p.name} tried to leave {shop} with {items} unpaid items ({money.exact(total)}). They went back on the shelves."
        told = {a["owner"]}
        if plot and plot.get("owner"):
            told.add(plot["owner"])
        regs = getattr(self.plugin, "registers", None)
        if regs:
            told |= {r["owner"] for r in regs.regs.values() if r.get("plot") == a["plot"]}
        for q in self.plugin.server.online_players:
            if str(q.xuid) in told and q.unique_id != p.unique_id:
                q.send_message(msg)

    def beep(self, a, test=False):
        """Alarm sound and red flashes at the alarm. A test (turning it on) is one short chirp."""
        from endstone_galaxylink.plots import dim_cmd
        from endstone_galaxylink.safety import run_cmd
        x, y, z = a["x"] + 0.5, a["y"] + 0.3, a["z"] + 0.5
        pre = f"execute in {dim_cmd(a['dim'])} run "

        def one(pitch):
            try:
                run_cmd(self.plugin, pre + f"playsound note.bit @a[x={x:.1f},y={y:.1f},z={z:.1f},r=24] {x:.1f} {y:.1f} {z:.1f} 1 {pitch}", quiet=True)
                run_cmd(self.plugin, pre + f"particle minecraft:redstone_ore_dust_particle {x:.1f} {y:.1f} {z:.1f}", quiet=True)
            except Exception:
                pass
        if test:
            return one(2)
        sched = self.plugin.server.scheduler
        for i in range(10):
            sched.run_task(self.plugin, lambda i=i: one(2 if i % 2 == 0 else 1.5), delay=1 + i * 5)
