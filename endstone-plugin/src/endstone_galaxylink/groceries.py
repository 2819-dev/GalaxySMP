"""Groceries: ingredients, drinks and the Pizza Tray (add-on side: resource-pack/draw_groceries.py).

Ingredients and drinks have no crafting recipe. Factories make them (Galaxy Business), stores sell them, and the Shop has them
under Groceries and Snacks & Drinks at a higher price. Dishes are cooked from them at a Cooking Stove (restaurants.py).

Pizza Tray (galaxysmp:pizza_tray)  a round tray for up to 8 slices of one kind of pizza; 8 make a whole pie.
  tap with a pizza slice    puts it on the tray (sneak: as many of the slices you hold as fit)
  tap with an empty hand    takes one slice into your hand, to eat like any food (so it fills exactly what a slice fills)
  break it                  the slices go to whoever broke it
Plot rules run first (plots.py): in someone's plot only people who may open its containers can use a tray.
"""

import time

from endstone_galaxylink import money

INGREDIENTS = {
    "galaxysmp:flour": "Flour", "galaxysmp:pizza_dough": "Pizza Dough", "galaxysmp:pizza_sauce": "Pizza Sauce",
    "galaxysmp:cheese": "Cheese", "galaxysmp:pepperoni": "Pepperoni", "galaxysmp:sausage": "Sausage", "galaxysmp:bun": "Bun",
    "galaxysmp:pasta": "Pasta", "galaxysmp:tortilla": "Tortilla",
}
# id -> (name, hunger filled, saturation modifier). Keep in step with draw_groceries.py DRINKS.
DRINKS = {
    "galaxysmp:crafty_cola": ("Crafty Cola", 2, 0.3), "galaxysmp:berry_soda": ("Berry Soda", 2, 0.3),
    "galaxysmp:citrus_soda": ("Citrus Soda", 2, 0.3), "galaxysmp:root_beer": ("Root Beer", 2, 0.4),
    "galaxysmp:apple_juice": ("Apple Juice", 3, 0.4), "galaxysmp:milkshake": ("Milkshake", 4, 0.5),
}
TRAY = "galaxysmp:pizza_tray"
SLICES, TOPPING = "galaxysmp:slices", "galaxysmp:topping"
FULL = 8
PIZZA = {"cheese": "galaxysmp:pizza_slice", "pepperoni": "galaxysmp:pepperoni_pizza_slice", "veggie": "galaxysmp:veggie_pizza_slice"}
KIND = {item: topping for topping, item in PIZZA.items()}


def states(block):
    try:
        return dict(block.data.block_states)
    except Exception:
        return {}


def on_tray(block):
    """(slices, topping) on a Pizza Tray."""
    st = states(block)
    return int(st.get(SLICES) or 0), str(st.get(TOPPING) or "cheese")


class PizzaTrays:
    def __init__(self, plugin):
        self.plugin = plugin
        self.last = {}

    def _debounce(self, p):
        now, key = time.time(), str(p.unique_id)
        if now - self.last.get(key, 0) < 0.35:
            return False
        self.last[key] = now
        return True

    def _set(self, block, count, topping):
        st = states(block)
        st[SLICES], st[TOPPING] = count, topping if count else "cheese"
        block.set_data(self.plugin.server.create_block_data(TRAY, st))

    @staticmethod
    def _sound(p, name, pitch=1.0):
        try:
            p.play_sound(p.location, name, 0.8, pitch)
        except Exception:
            pass

    def on_interact(self, event):
        """Runs after the plot rules: a cancelled tap (no permission) does nothing."""
        from endstone.event import PlayerInteractEvent
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        if not getattr(event, "has_block", False) or str(event.block.type) != TRAY:
            return False
        p, block = event.player, event.block
        hand = p.inventory.item_in_main_hand
        item = money.item_id(hand) if hand is not None else None
        if p.is_sneaking and item is not None and item not in KIND:
            return False   # sneak + tap: place a block against it like normal
        event.is_cancelled = True
        if not self._debounce(p):
            return True
        if item in KIND:
            self.add(p, block, hand, KIND[item])
        else:
            self.take(p, block)
        return True

    def add(self, p, block, hand, topping):
        count, on = on_tray(block)
        if count >= FULL:
            return p.send_popup("§7The pie is whole: 8 slices")
        if count and on != topping:
            return p.send_popup(f"§7This tray has {self.name(on)}s on it. Use another tray for a different pizza.")
        n = min(FULL - count, hand.amount) if p.is_sneaking else 1
        self._set(block, count + n, topping)
        if hand.amount > n:
            hand.amount = hand.amount - n
            p.inventory.item_in_main_hand = hand
        else:
            p.inventory.item_in_main_hand = None
        self._sound(p, "random.pop", 0.9)
        p.send_popup("§aA whole pie!" if count + n == FULL else f"§f{count + n} of {FULL} slices")

    def take(self, p, block):
        count, topping = on_tray(block)
        if not count:
            return p.send_popup("§7The tray is empty. Tap it with a pizza slice.")
        self._set(block, count - 1, topping)
        stacks = money.make_stacks(PIZZA[topping], 1)
        if p.inventory.item_in_main_hand is None:
            p.inventory.item_in_main_hand = stacks[0]   # ready to eat
        else:
            money.give(p, stacks)
        self._sound(p, "random.pop", 1.1)
        p.send_popup(f"§f{count - 1} of {FULL} slices left")

    @staticmethod
    def name(topping):
        from endstone_galaxylink.restaurants import FOODS
        return FOODS[PIZZA[topping]][0]

    def on_break(self, event):
        """After the break is allowed: the slices go to whoever broke the tray (the tray itself drops like any block)."""
        if str(event.block.type) != TRAY:
            return
        count, topping = on_tray(event.block)
        if count:
            money.give(event.player, money.make_stacks(PIZZA[topping], count))
