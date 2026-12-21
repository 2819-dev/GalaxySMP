"""The Glass Door from the Shop Furniture set (blocks pack): two blocks tall, opens and closes like a vanilla door.

The door item (galaxysmp:glass_door) places the bottom half (galaxysmp:glass_door_block). Custom blocks can't add a
second block by themselves, so this module:
  - adds the top half right after a player places the door (and stops the placing when there's no room above),
  - opens / closes both halves when a player uses either one (plot rules for doors still apply: they run first),
  - removes the other half when one half is broken (only the broken half drops the door).
"""

import time

DOOR = "galaxysmp:glass_door_block"
ITEM = "galaxysmp:glass_door"
UPPER, OPEN, FACING = "galaxysmp:upper", "galaxysmp:open", "minecraft:cardinal_direction"
# blocks that a placed block replaces instead of going next to them
REPLACEABLE = ("minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:large_fern", "minecraft:snow_layer",
               "minecraft:deadbush", "minecraft:dead_bush", "minecraft:seagrass", "minecraft:vine")
EMPTY = ("minecraft:air",) + REPLACEABLE


def states(block):
    try:
        return dict(block.data.block_states)
    except Exception:
        return {}


def other_half(block):
    """(x, y, z) of the other half of a door block."""
    return block.x, block.y + (-1 if states(block).get(UPPER) else 1), block.z


class GlassDoors:
    def __init__(self, plugin):
        self.plugin = plugin
        self.last = {}

    def _debounce(self, p):
        now = time.time()
        key = str(p.unique_id)
        if now - self.last.get(key, 0) < 0.3:
            return False
        self.last[key] = now
        return True

    # ---------- placing ----------
    def is_door_item(self, stack):
        try:
            return stack is not None and str(getattr(stack.type, "id", stack.type)) == ITEM
        except Exception:
            return False

    def on_place_tap(self, event):
        """A player taps a block holding the door: check there's room for the top half, then add it once the door is down."""
        block = event.block
        target = block if str(block.type) in REPLACEABLE else block.get_relative(event.block_face)
        dim = target.dimension
        above = dim.get_block_at(target.x, target.y + 1, target.z)
        if str(target.type) not in EMPTY:
            return   # the game won't place it here anyway
        if str(above.type) not in EMPTY:
            event.is_cancelled = True
            if self._debounce(event.player):
                event.player.send_message("§cThe Glass Door is two blocks tall: there's no room above.")
            return
        x, y, z, dim_name = target.x, target.y, target.z, dim.name

        def finish():
            try:
                d = next((d for d in self.plugin.server.level.dimensions if d.name == dim_name), None)
                if d is None:
                    return
                lower = d.get_block_at(x, y, z)
                if str(lower.type) != DOOR or states(lower).get(UPPER):
                    return
                top = d.get_block_at(x, y + 1, z)
                if str(top.type) not in EMPTY:
                    return
                st = states(lower)
                st[UPPER], st[OPEN] = True, False
                top.set_data(self.plugin.server.create_block_data(DOOR, st))
            except Exception as e:
                self.plugin.logger.warning(f"glass door: couldn't add the top half: {e}")
        self.plugin.server.scheduler.run_task(self.plugin, finish, delay=2)

    # ---------- opening ----------
    def toggle(self, block, player):
        st = states(block)
        open_ = not bool(st.get(OPEN))
        server = self.plugin.server
        x, y, z = other_half(block)
        pair = block.dimension.get_block_at(x, y, z)
        for b in (block, pair):
            if str(b.type) != DOOR:
                continue
            s = states(b)
            s[OPEN] = open_
            s[FACING] = st.get(FACING, s.get(FACING))
            b.set_data(server.create_block_data(DOOR, s), False)
        try:
            player.play_sound(player.location, "random.door_open" if open_ else "random.door_close", 0.9, 1.15)
        except Exception:
            pass

    def on_interact(self, event):
        """Runs after the plot rules: a cancelled tap (no permission) does nothing."""
        from endstone.event import PlayerInteractEvent
        if getattr(event, "is_cancelled", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        if not getattr(event, "has_block", False):
            return False
        block = event.block
        if str(block.type) == DOOR:
            event.is_cancelled = True   # don't place the held block against the door
            if self._debounce(event.player):
                self.toggle(block, event.player)
            return True
        if getattr(event, "has_item", False) and self.is_door_item(event.item):
            self.on_place_tap(event)
            return True
        return False

    # ---------- breaking ----------
    def on_break(self, event):
        """After the break is allowed: the other half goes too (without dropping a second door)."""
        block = event.block
        if str(block.type) != DOOR:
            return
        x, y, z = other_half(block)
        dim_name = block.dimension.name

        def clear():
            d = next((d for d in self.plugin.server.level.dimensions if d.name == dim_name), None)
            if d is None:
                return
            b = d.get_block_at(x, y, z)
            if str(b.type) == DOOR:
                b.set_type("minecraft:air", False)
        self.plugin.server.scheduler.run_task(self.plugin, clear, delay=1)
