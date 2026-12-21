"""Bounties (/bounty): ask players to bring you items for a reward, or fill somebody else's bounty (2.160).

    Post        hold the item you want (or type its id), say how many and the total reward. The reward is taken now and
                held, so whoever fills it is always paid.
    Fill        hand over the items from your inventory (all of it or part of it). You're paid your share of the reward at
                once; the items go to the poster as a parcel at the Post Office (postoffice.py), so they don't have to be online.
    End         a bounty lasts 7 days. When it runs out or the poster cancels it, the unpaid part of the reward comes back.

Not the same as #Jobs on the website (jobboard.py), where a person is hired for a task and the poster confirms it's done:
a bounty is items only and needs no confirming, the hand-over is the proof. Money only moves between players
(no server money), so bounties never change how much the economy earns.
"""

import time

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import money, ui

DAYS = 7
MAX_OPEN = 5                 # open bounties one player can have
MAX_WANT = 36 * 64           # items in one bounty (a full inventory)
MIN_EACH = 1                 # cents an item at least
MAX_REWARD = 100_000_000     # $1,000,000
CONFIG = "bounties"
ICON = "textures/ui/gsmp_mi_target"


def share(reward, want, got_before, n):
    """The part of the reward paid for items got_before+1 .. got_before+n (the last item takes what's left)."""
    a = reward * got_before // want
    b = reward * (got_before + n) // want
    return b - a


class Bounties:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        saved = self.eco.get_config(CONFIG) or {}
        self.rows = saved.get("rows") or {}       # id -> bounty
        self.next_id = int(saved.get("next_id") or 1)

    def save(self):
        self.eco.set_config(CONFIG, {"rows": self.rows, "next_id": self.next_id})

    def open_rows(self):
        now = time.time()
        return [b for b in self.rows.values() if b["status"] == "open" and b["until"] > now]

    def mine(self, xuid):
        return [b for b in self.open_rows() if b["by"] == str(xuid)]

    # ---------- posting ----------
    def post(self, player, item, want, reward):
        """Returns (ok, message)."""
        want, reward = int(want), int(reward)
        if not item or ":" not in item:
            return False, "Pick an item."
        if want < 1 or want > MAX_WANT:
            return False, f"Ask for 1 to {MAX_WANT:,} items."
        if reward < want * MIN_EACH or reward > MAX_REWARD:
            return False, f"The reward must be at least {money.exact(want * MIN_EACH)} and at most {money.fmt(MAX_REWARD)}."
        if len(self.mine(player.xuid)) >= MAX_OPEN:
            return False, f"You can have {MAX_OPEN} open bounties at once."
        try:
            money.make_stacks(item, 1)
        except Exception:
            return False, "That isn't an item on this server."
        if not self.eco.charge(player, reward, "Bounty reward (held)"):
            return False, f"You need {money.fmt(reward)} for the reward."
        bid = str(self.next_id)
        self.next_id += 1
        self.rows[bid] = {"id": bid, "by": str(player.xuid), "by_name": player.name, "item": item, "want": want, "got": 0,
                          "reward": reward, "paid": 0, "op": bool(player.is_op), "status": "open",
                          "created": time.time(), "until": time.time() + DAYS * 86400}
        self.save()
        return True, f"Bounty posted: {want:,} {money.pretty_id(item)} for {money.fmt(reward)}. The reward is held until it's filled."

    # ---------- filling ----------
    def take_items(self, player, item, n):
        """Takes up to n plain items from the inventory. Returns snapshots of what was taken."""
        inv = player.inventory
        snaps, left = [], n
        for i in range(inv.size):
            if left <= 0:
                break
            s = inv.get_item(i)
            if s is None or money.item_id(s) != item or money.is_special(s):
                continue
            k = min(s.amount, left)
            snap = money.snapshot(s)
            snap["amount"] = k
            snaps.append(snap)
            if k == s.amount:
                inv.set_item(i, None)
            else:
                s.amount = s.amount - k
                inv.set_item(i, s)
            left -= k
        return snaps

    def fill(self, player, bid):
        """Returns (ok, message)."""
        b = self.rows.get(str(bid))
        if b is None or b["status"] != "open" or b["until"] <= time.time():
            return False, "That bounty isn't open any more."
        if b["by"] == str(player.xuid):
            return False, "That's your own bounty."
        need = b["want"] - b["got"]
        have = self.plugin.shop.count(player, b["item"])
        n = min(have, need)
        if n <= 0:
            return False, f"You don't have any {money.pretty_id(b['item'])} (named and enchanted items don't count)."
        snaps = self.take_items(player, b["item"], n)
        n = sum(s["amount"] for s in snaps)
        if n <= 0:
            return False, "Those items moved. Try again."
        pay = share(b["reward"], b["want"], b["got"], n)
        b["got"] += n
        b["paid"] += pay
        if b["got"] >= b["want"]:
            b["status"] = "done"
        self.save()
        self.eco.add(str(player.xuid), player.name, pay)
        po = getattr(self.plugin, "postoffice", None)
        label = f"{n:,}x {money.pretty_id(b['item'])}"
        if po is not None:
            po.post("parcel", player.xuid, player.name, b["by"], b["by_name"], "Bounty delivery",
                    f"For your bounty: {label}.", snaps, label)
        self.tell(b["by"], f"§a{player.name} filled your bounty with {label}. §7Pick it up at any Mailbox."
                  + (" §aYour bounty is complete!" if b["status"] == "done" else f" §7({b['got']:,}/{b['want']:,})"))
        prog = getattr(self.plugin, "progress", None)
        if prog is not None and hasattr(prog, "bump"):
            prog.bump(player.xuid, "bounties_filled", 1, name=player.name)
        return True, f"Handed over {label} and earned {money.exact(pay)}."

    # ---------- ending ----------
    def end(self, bid, why):
        b = self.rows.get(str(bid))
        if b is None or b["status"] != "open":
            return 0
        b["status"] = why
        back = 0 if b.get("op") else b["reward"] - b["paid"]
        if back > 0:
            self.eco.add(b["by"], b["by_name"], back)
        self.save()
        return back

    def cancel(self, player, bid):
        b = self.rows.get(str(bid))
        if b is None or b["by"] != str(player.xuid):
            return False, "That isn't your bounty."
        back = self.end(bid, "cancelled")
        return True, f"Bounty cancelled. {money.exact(back)} came back to you." if back else "Bounty cancelled."

    def tick(self):
        """Every few minutes: give back the rest of the reward for bounties that ran out, and forget old ones."""
        now = time.time()
        changed = False
        for bid, b in list(self.rows.items()):
            if b["status"] == "open" and b["until"] <= now:
                back = self.end(bid, "expired")
                self.tell(b["by"], f"§7Your bounty for {money.pretty_id(b['item'])} ran out ({b['got']:,}/{b['want']:,})."
                          + (f" §a{money.exact(back)} came back to you." if back else ""))
                changed = True
            elif b["status"] != "open" and now - b["until"] > 30 * 86400:
                del self.rows[bid]
                changed = True
        if changed:
            self.save()

    def tell(self, xuid, text):
        for p in self.plugin.server.online_players:
            if str(p.xuid) == str(xuid):
                p.send_message(text)

    # ---------- menus ----------
    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return sender.send_message("Players only.")
        self.board(sender)

    def board(self, player):
        rows = sorted(self.open_rows(), key=lambda b: -(b["reward"] / b["want"]))
        lines = [ui.intro("Players pay for items they need. Hand them over and get paid at once; the items are sent to them by post.")]
        if not rows:
            lines.append("§7No open bounties right now. Post one!")
        form = ActionForm(title=ui.title("Bounties", "money"), content=ui.page(lines))
        form.add_button(ui.button("Post a bounty", "Ask for items, set a reward"), icon="textures/ui/gsmp_mi_add", on_click=self.post_form)
        mine = self.mine(player.xuid)
        if mine:
            form.add_button(ui.button("My bounties", f"{len(mine)} open"), icon=ICON, on_click=self.my_list)
        for b in rows[:40]:
            if b["by"] == str(player.xuid):
                continue
            left = b["want"] - b["got"]
            each = (b["reward"] - b["paid"]) / max(1, left)
            form.add_button(ui.button(f"{left:,}x {money.pretty_id(b['item'])}", f"{money.exact(int(each))} each · {b['by_name']}"),
                            icon=ICON, on_click=lambda p, bid=b["id"]: self.detail(p, bid))
        ui.close(form)
        player.send_form(form)

    def detail(self, player, bid):
        b = self.rows.get(str(bid))
        if b is None or b["status"] != "open":
            return self.board(player)
        left = b["want"] - b["got"]
        have = self.plugin.shop.count(player, b["item"])
        n = min(have, left)
        lines = [ui.intro(f"{b['by_name']} wants {money.pretty_id(b['item'])}."),
                 ui.kv("Still needed", f"{left:,} of {b['want']:,}") + "\n" + ui.kv("Reward left", money.exact(b["reward"] - b["paid"]))
                 + "\n" + ui.kv("Ends in", ui.countdown(int(b["until"] - time.time()))),
                 f"§7You have {have:,}."]
        form = ActionForm(title=ui.title("Bounty", "money"), content=ui.page(lines))
        if n > 0:
            form.add_button(ui.button(f"Hand over {n:,}", f"Earn {money.exact(share(b['reward'], b['want'], b['got'], n))}", "§a"),
                            icon="textures/ui/gsmp_mi_check", on_click=lambda p: self.after(p, *self.fill(p, bid)))
        ui.back(form, self.board)
        player.send_form(form)

    def after(self, player, ok, text):
        ui.say(player, "good" if ok else "bad", text)
        if ok:
            self.board(player)

    def post_form(self, player):
        hand = player.inventory.item_in_main_hand
        item = money.item_id(hand) if hand is not None else ""

        def submit(p, data):
            import json
            v = json.loads(data) if isinstance(data, str) else data
            typed = str(v[0] or "").strip().lower().replace(" ", "_")
            it = item if not typed else (typed if ":" in typed else f"minecraft:{typed}")
            try:
                want = int(str(v[1]).replace(",", "").strip())
            except ValueError:
                return ui.say(p, "bad", "How many is a whole number, like 64.")
            reward = money.parse(str(v[2]))
            if reward is None:
                return ui.say(p, "bad", "The reward is an amount like 500 or 2.5k.")
            ok, text = self.post(p, it, want, reward)
            self.after(p, ok, text)

        hint = f"Leave empty for what you're holding ({money.pretty_id(item)})" if item else "e.g. diamond, oak_log, iron_ingot"
        player.send_form(ModalForm(title=ui.title("Post a bounty", "money"), controls=[
            TextInput("Item", hint, ""),
            TextInput("How many?", "e.g. 64", "64"),
            TextInput("Total reward ($), taken now and held", "e.g. 500", ""),
        ], submit_button="Post", on_submit=submit))

    def my_list(self, player):
        form = ActionForm(title=ui.title("My bounties", "money"), content=ui.page([ui.intro("Cancel one to get the unpaid part of its reward back.")]))
        for b in self.mine(player.xuid):
            form.add_button(ui.button(f"{money.pretty_id(b['item'])} · {b['got']:,}/{b['want']:,}", f"Cancel · {money.exact(b['reward'] - b['paid'])} back", "§c"),
                            icon="textures/ui/gsmp_mi_trash", on_click=lambda p, bid=b["id"]: self.after(p, *self.cancel(p, bid)))
        ui.back(form, self.board)
        player.send_form(form)
