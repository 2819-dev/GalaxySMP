"""Player trades, started on galaxymc.us.

A seller picks an item from their inventory on the website (they must be online in game), a buyer and a
price. The item is taken out of the seller's inventory and held, so it can't be traded twice:
  - the buyer accepts (website or /trade in game): the buyer pays, the seller is paid, the buyer gets the item;
  - the buyer declines, the seller cancels, or 24 hours pass: the item goes back to the seller.
Anyone offline gets their item the next time they join. Every change is reported to the website.

A trade can also carry money from the person offering (taken when they offer, given back if it doesn't happen),
so you can offer just money, and it can ask for an item back (e.g. "16x Diamond"): the receiver must have it in
their inventory and be online to accept. With no price and no item asked for, it's a gift.
"""

import json
import time

from endstone.form import ActionForm

from endstone_galaxylink import money
from endstone_galaxylink import ui


class Trades:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS trades (
                id INTEGER PRIMARY KEY, seller TEXT, seller_name TEXT, buyer TEXT, buyer_name TEXT,
                item TEXT, label TEXT, amount INTEGER, price INTEGER,
                status TEXT,           -- held, give (buyer gets it on join), back (seller gets it on join), done
                result TEXT,           -- accepted, declined, cancelled, expired
                created REAL
            );
        """)
        for col in ("offer INTEGER DEFAULT 0", "want_id TEXT", "want_amount INTEGER DEFAULT 0", "got TEXT", "seller_due INTEGER DEFAULT 0"):
            try:
                self.db.execute(f"ALTER TABLE trades ADD COLUMN {col}")
            except Exception:
                pass  # already there
        self.db.commit()

    # ---------- helpers ----------
    def online(self, xuid):
        return next((p for p in self.plugin.server.online_players if str(p.xuid) == str(xuid)), None)

    def row(self, tid):
        r = self.db.execute("SELECT id, seller, seller_name, buyer, buyer_name, item, label, amount, price, status, result, "
                            "coalesce(offer, 0), want_id, coalesce(want_amount, 0) FROM trades WHERE id = ?", (int(tid),)).fetchone()
        if not r:
            return None
        keys = ("id", "seller", "seller_name", "buyer", "buyer_name", "item", "label", "amount", "price", "status", "result",
                "offer", "want_id", "want_amount")
        return dict(zip(keys, r))

    @staticmethod
    def gives(t):
        """What the person offering gives: "16x Diamond + $500", "$500"."""
        parts = []
        if t.get("item"):
            parts.append(f"{t['amount']}x {t['label']}")
        if t.get("offer"):
            parts.append(money.exact(int(t["offer"])))
        return " + ".join(parts) or "nothing"

    @staticmethod
    def wants(t):
        """What they ask for back: "$500", "8x Emerald", "$500 + 8x Emerald", or "nothing (a gift)"."""
        parts = []
        if t.get("price"):
            parts.append(money.exact(int(t["price"])))
        if t.get("want_id") and t.get("want_amount"):
            parts.append(f"{int(t['want_amount'])}x {money.pretty_id(t['want_id'])}")
        return " + ".join(parts) or "nothing (it's a gift)"

    def count_wanted(self, player, want_id):
        """How many plain (not named, enchanted or damaged) items of this kind the player carries."""
        inv = player.inventory
        n = 0
        for slot in range(min(inv.size, 36)):
            st = inv.get_item(slot)
            if st is not None and st.amount and money.item_id(st) == want_id and self.tradable(st) and not money.is_special(st):
                n += st.amount
        return n

    def take_wanted(self, player, want_id, amount):
        """Takes the asked-for items out of the player's inventory; returns their snapshots."""
        inv = player.inventory
        left = int(amount)
        taken = []
        for slot in range(min(inv.size, 36)):
            if left <= 0:
                break
            st = inv.get_item(slot)
            if st is None or not st.amount or money.item_id(st) != want_id or not self.tradable(st) or money.is_special(st):
                continue
            k = min(left, st.amount)
            snap = money.snapshot(st)
            snap["amount"] = k
            taken.append(snap)
            if k >= st.amount:
                inv.set_item(slot, None)
            else:
                st.amount = st.amount - k
                inv.set_item(slot, st)
            left -= k
        return taken

    def report(self, tid, result, by):
        voice = getattr(self.plugin, "_voice", None)
        if voice:
            voice.send_json({"type": "trade_update", "id": int(tid), "result": result, "by": by})

    def tradable(self, stack):
        if stack is None or not stack.amount:
            return False
        plots = getattr(self.plugin, "plots", None)
        if plots is not None and plots.tool_kind(stack):
            return False  # plot tools can't be traded
        legend = getattr(self.plugin, "legend", None)
        if legend is not None and legend.is_legend(stack):
            return False  # legendary gear can't be traded
        return True

    # ---------- asked by the website ----------
    def inventory(self, xuid):
        """The seller's inventory, so they can pick what to offer."""
        p = self.online(xuid)
        if p is None:
            return None
        bw = getattr(self.plugin, "bedwars", None)
        if bw is not None and bw.playing(p):
            return None
        bc = getattr(self.plugin, "buildcontest", None)
        if bc is not None and bc.building(p):
            return None  # Creative items from the Build Contest can't be traded
        inv = p.inventory
        out = []
        for slot in range(min(inv.size, 36)):
            s = inv.get_item(slot)
            if not self.tradable(s):
                continue
            out.append({"slot": slot, "id": money.item_id(s), "label": money.item_label(s), "amount": s.amount,
                        "enchants": money.enchant_lines(s)})
        return out

    def create(self, tid, seller_xuid, slot, expect_id, expect_amount, buyer_xuid, buyer_name, price,
               offer=0, want_id=None, want_amount=0, seller_name=None):
        has_item = slot is not None
        p = self.online(seller_xuid)
        price, offer, want_amount = int(price or 0), int(offer or 0), int(want_amount or 0)
        want_id = str(want_id) if want_id and want_amount > 0 else None
        if has_item and p is None:
            return False, "You need to be online in Minecraft to offer an item: it's taken from your inventory."
        if self.row(tid):
            return False, "That trade already exists."
        if price < 0 or offer < 0 or (0 < price < 100) or (0 < offer < 100):
            return False, "Amounts of money must be at least $1."
        if not has_item and not offer:
            return False, "Offer an item, some money, or both."
        if not has_item and want_id is None and not price:
            return False, "Offering only money as a gift? Use a bank transfer instead, or ask for something back."
        if p is not None:
            bc = getattr(self.plugin, "buildcontest", None)
            if has_item and bc is not None and bc.building(p):
                return False, "You can't offer items while you're in a Build Contest."
            bw = getattr(self.plugin, "bedwars", None)
            if has_item and bw is not None and bw.playing(p):
                return False, "You can't offer items while you're in Bedwars."
        snap, label, amount = None, "", 0
        if has_item:
            inv = p.inventory
            stack = inv.get_item(int(slot)) if 0 <= int(slot) < inv.size else None
            if not self.tradable(stack) or money.item_id(stack) != expect_id or stack.amount != int(expect_amount):
                return False, "That item moved in your inventory. Pick it again."
            snap = money.snapshot(stack)
            label = money.item_label(stack)
            amount = snap["amount"]
        if offer and not (p is not None and p.is_op) and not self.eco.take(str(seller_xuid), offer):
            return False, f"You need {money.exact(offer)} in cash to offer it."
        if has_item:
            p.inventory.set_item(int(slot), None)
        name = p.name if p is not None else (seller_name or "A player")
        self.db.execute("INSERT INTO trades (id, seller, seller_name, buyer, buyer_name, item, label, amount, price, status, created, offer, want_id, want_amount) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'held', ?, ?, ?, ?)",
                        (int(tid), str(seller_xuid), name, str(buyer_xuid), buyer_name, json.dumps(snap) if snap else None, label, amount,
                         price, time.time(), offer, want_id, want_amount if want_id else 0))
        self.db.commit()
        t = self.row(tid)
        if p is not None:
            p.send_message(f"§aYou offered §f{self.gives(t)}§a to §f{buyer_name}§a for §e{self.wants(t)}§a. "
                           "§7It's held until they answer (24 hours), then comes back to you.")
        b = self.online(buyer_xuid)
        if b is not None:
            b.send_message(f"§d{name} offers you §f{self.gives(t)}§d for §e{self.wants(t)}§d. "
                           "§7Type §e/trade§7 to accept or decline (or use galaxymc.us/trades).")
        return True, label or "money"

    def accept(self, tid, by_xuid, via="website"):
        t = self.row(tid)
        if not t or t["status"] != "held":
            return False, "This trade is no longer open."
        if str(by_xuid) != t["buyer"]:
            return False, "This trade isn't for you."
        buyer = self.online(t["buyer"])
        want = t["want_id"] if t["want_id"] and t["want_amount"] else None
        if want:
            if buyer is None:
                return False, f"Be online in Minecraft to accept: {t['want_amount']}x {money.pretty_id(want)} is taken from your inventory."
            have = self.count_wanted(buyer, want)
            if have < t["want_amount"]:
                return False, f"You need {t['want_amount']}x {money.pretty_id(want)} in your inventory (you have {have}). Named, enchanted or damaged ones don't count."
        if t["price"]:
            paid = True if (buyer is not None and buyer.is_op) else self.eco.take(t["buyer"], t["price"])
            if not paid:
                return False, f"You need {money.exact(t['price'])} to accept this trade."
        got = self.take_wanted(buyer, want, t["want_amount"]) if want else []
        if t["price"]:
            self.eco.add(t["seller"], t["seller_name"], t["price"])
        if t["offer"]:
            self.eco.add(t["buyer"], t["buyer_name"], t["offer"])
        seller = self.online(t["seller"])
        has_item = bool(t["item"])
        status = "give" if (has_item and buyer is None) else "done"
        seller_due = 1 if (got and seller is None) else 0
        self.db.execute("UPDATE trades SET status = ?, result = 'accepted', got = ?, seller_due = ? WHERE id = ?",
                        (status, json.dumps(got) if got else None, seller_due, t["id"]))
        self.db.commit()
        if buyer is not None:
            dropped = money.give(buyer, money.rebuild(json.loads(t["item"]))) if has_item else 0
            buyer.send_message(f"§aTrade done: you got §f{self.gives(t)}§a for §e{self.wants(t)}§a."
                               + (" §7(Your inventory was full, so it dropped at your feet.)" if dropped else ""))
        if seller is not None:
            if got:
                money.give(seller, [money.rebuild(g) for g in got])
            seller.send_message(f"§a{t['buyer_name']} accepted your trade: you got §e{self.wants(t)}§a for §f{self.gives(t)}§a.")
        if via == "game":
            self.report(t["id"], "accepted", "game")
        return True, f"Trade done: you got {self.gives(t)} for {self.wants(t)}." + ("" if (buyer or not has_item) else " The item is waiting for you the next time you join.")

    def give_back(self, tid, result, via="website"):
        """Declined, cancelled or expired: the item and any money go back to the person who offered them."""
        t = self.row(tid)
        if not t or t["status"] != "held":
            return False, "This trade is no longer open."
        seller = self.online(t["seller"])
        has_item = bool(t["item"])
        self.db.execute("UPDATE trades SET status = ?, result = ? WHERE id = ?", ("back" if (has_item and seller is None) else "done", result, t["id"]))
        self.db.commit()
        if t["offer"]:
            self.eco.add(t["seller"], t["seller_name"], t["offer"])
        if seller is not None:
            if has_item:
                money.give(seller, money.rebuild(json.loads(t["item"])))
            why = {"declined": f"{t['buyer_name']} declined your trade", "expired": "Nobody answered your trade in 24 hours",
                   "cancelled": "Trade cancelled"}.get(result, "Trade closed")
            seller.send_message(f"§e{why}: §f{self.gives(t)}§e is back with you.")
        if via == "game":
            self.report(t["id"], result, "game")
        return True, "Done."

    def on_join(self, player):
        """Items waiting for this player (bought or returned while they were offline)."""
        xuid = str(player.xuid)
        rows = self.db.execute("SELECT id, item, label, amount, status FROM trades WHERE (status = 'give' AND buyer = ?) OR (status = 'back' AND seller = ?)",
                               (xuid, xuid)).fetchall()
        for tid, item, label, amount, status in rows:
            if item:
                money.give(player, money.rebuild(json.loads(item)))
            self.db.execute("UPDATE trades SET status = 'done' WHERE id = ?", (tid,))
            player.send_message(f"§a{'Your trade arrived' if status == 'give' else 'A trade item came back'}: §f{amount}x {label}§a.")
        due = self.db.execute("SELECT id, got, want_id, want_amount FROM trades WHERE seller = ? AND seller_due = 1", (xuid,)).fetchall()
        for tid, got, want_id, want_amount in due:
            try:
                money.give(player, [money.rebuild(g) for g in json.loads(got or "[]")])
            except Exception as e:
                self.plugin.logger.warning(f"Trade {tid}: couldn't give the traded items: {e}")
                continue
            self.db.execute("UPDATE trades SET seller_due = 0 WHERE id = ?", (tid,))
            player.send_message(f"§aA trade paid you in items: §f{want_amount}x {money.pretty_id(want_id)}§a.")
        if rows or due:
            self.db.commit()
        n = self.db.execute("SELECT count(*) FROM trades WHERE status = 'held' AND buyer = ?", (xuid,)).fetchone()[0]
        if n:
            player.send_message(f"§dYou have {n} trade offer{'s' if n != 1 else ''} waiting. §7Type §e/trade§7 to see {'them' if n != 1 else 'it'}.")

    def from_website(self, msg):
        """{type: trade, op: inventory|create|accept|decline|cancel|expire, ...} -> answer."""
        op = msg.get("op")
        try:
            if op == "inventory":
                items = self.inventory(msg.get("xuid"))
                ans = {"ok": items is not None, "items": items or [],
                       "message": None if items is not None else "You need to be online in Minecraft (and not in a Bedwars game) to offer an item."}
            elif op in ("create", "create2"):  # create2: with money offered or an item asked for (older plugins don't know it)
                ok, text = self.create(msg["id"], msg["seller"], msg.get("slot"), msg.get("expectId"), msg.get("expectAmount"), msg["buyer"], msg["buyerName"],
                                       msg.get("price", 0), msg.get("offer", 0), msg.get("wantId"), msg.get("wantAmount", 0), msg.get("sellerName"))
                ans = {"ok": ok, "message": None if ok else text, "label": text if ok else None}
            elif op == "accept":
                ok, text = self.accept(msg["id"], msg["by"])
                ans = {"ok": ok, "message": text}
            elif op in ("decline", "cancel", "expire"):
                ok, text = self.give_back(msg["id"], {"decline": "declined", "cancel": "cancelled", "expire": "expired"}[op])
                ans = {"ok": ok, "message": text}
            else:
                ans = {"ok": False, "message": "Unknown trade action."}
        except Exception as e:
            self.plugin.logger.warning(f"Trade from the website failed: {e}")
            ans = {"ok": False, "message": "Something went wrong with the trade. Nothing was taken."}
        voice = getattr(self.plugin, "_voice", None)
        if voice:
            voice.send_json({"type": "answer", "req": msg.get("req"), **ans})

    # ---------- /trade in game ----------
    def command(self, player):
        xuid = str(player.xuid)
        incoming = [self.row(r[0]) for r in self.db.execute("SELECT id FROM trades WHERE status = 'held' AND buyer = ? ORDER BY id", (xuid,)).fetchall()]
        outgoing = [self.row(r[0]) for r in self.db.execute("SELECT id FROM trades WHERE status = 'held' AND seller = ? ORDER BY id", (xuid,)).fetchall()]
        if not incoming and not outgoing:
            return ui.empty_page(self.plugin, player, "phone", "Trades", "Swap items with other players",
                                 ["§fNo trades right now.", "§7Offer an item to another player", "§7at galaxymc.us/trades while you're", "§7online in game."])
        form = ActionForm(title=ui.title("Trades", "money"), content=ui.intro("Offers to you, and your offers waiting for an answer."))
        for t in incoming:
            form.add_button(f"§a{self.gives(t)}§r\n§7from {t['seller_name']} · for {self.wants(t)}", on_click=lambda p, i=t["id"]: self.answer_form(p, i))
        for t in outgoing:
            form.add_button(f"§7{self.gives(t)}§r\n§7to {t['buyer_name']} · tap to cancel",
                            on_click=lambda p, i=t["id"]: self.give_back(i, "cancelled", via="game"))
        ui.close(form)
        player.send_form(form)

    def answer_form(self, player, tid):
        t = self.row(tid)
        if not t or t["status"] != "held":
            player.send_message("§cThis trade is no longer open.")
            return
        ench = money.enchant_lines(money.rebuild(json.loads(t["item"]))) if t["item"] else []
        form = ActionForm(title=ui.title(f"Trade from {t['seller_name']}", "money"),
                          content=f"§7You get: §f{self.gives(t)}{(' §7(' + ', '.join(ench) + ')') if ench else ''}\n§7You give: §e{self.wants(t)}\n"
                                  f"§7You have {self.eco.balance_text(player)}.")

        def accept(p):
            ok, text = self.accept(tid, p.xuid, via="game")
            if not ok:
                p.send_message("§c" + text)
        form.add_button("§a§lAccept" + (" and pay" if t["price"] else ""), on_click=accept)
        form.add_button("§c§lDecline", on_click=lambda p: self.give_back(tid, "declined", via="game"))
        ui.back(form, self.command)
        player.send_form(form)
