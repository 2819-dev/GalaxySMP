"""Small helpers that keep the server from crashing: only touch blocks in loaded chunks, and never keep
using a player object after that player left."""

import time

_cache = {}   # dimension name -> (time, {(cx, cz)})


def loaded_chunks(dim, max_age=0.25):
    """{(cx, cz)} of the chunks this dimension has loaded (remembered for a quarter of a second: a few ticks, enough to
    share one reading between several callers in the same tick). It used to be 2 seconds, long enough for a chunk to be
    unloaded in between and for a block read to hit an unloaded chunk, which can crash the whole server."""
    key = dim.name
    hit = _cache.get(key)
    now = time.monotonic()
    if hit and now - hit[0] < max_age:
        return hit[1]
    out = set()
    for c in dim.loaded_chunks:
        try:
            out.add((c.x, c.z))
        except Exception:
            continue
    _cache[key] = (now, out)
    return out


def area_loaded(dim, x1, z1, x2, z2, max_age=0.25):
    """True when every chunk of this box is loaded (so its blocks can be read or changed safely)."""
    have = loaded_chunks(dim, max_age)
    for cx in range(int(min(x1, x2)) >> 4, (int(max(x1, x2)) >> 4) + 1):
        for cz in range(int(min(z1, z2)) >> 4, (int(max(z1, z2)) >> 4) + 1):
            if (cx, cz) not in have:
                return False
    return True


def alive(plugin, player_or_uid):
    """The online player (fresh object) for a player or a unique id, or None if they left.
    A unique id must be the UUID object (player.unique_id), not its text: get_player(<text>) looks for a player with that NAME."""
    try:
        uid = getattr(player_or_uid, "unique_id", player_or_uid)
        p = plugin.server.get_player(uid)
        return p if p is not None and getattr(p, "is_valid", True) else None
    except Exception:
        return None


def online_ids(plugin):
    """{str(unique id)} of everyone online right now: use it to throw away per-player notes of people who already left
    (an answer from the website can arrive after the player quit, and would otherwise leave an entry behind forever)."""
    try:
        return {str(p.unique_id) for p in plugin.server.online_players}
    except Exception:
        return set()


def later(plugin, player, fn, delay):
    """Runs fn(player) after `delay` ticks, with a fresh player object, only if they're still online."""
    uid = player.unique_id

    def run():
        p = alive(plugin, uid)
        if p is not None:
            fn(p)
    plugin.server.scheduler.run_task(plugin, run, delay=delay)


def find_actor(plugin, actor_id, dim_name=None):
    """A fresh actor object for a runtime id (actor.id), or None when it is gone (died, despawned, chunk unloaded).
    Never keep an actor object for longer than the code that got it: ask for it again by id when you need it later.
    A stale object can crash the whole server (a native crash, not a Python error)."""
    try:
        for d in plugin.server.level.dimensions:
            if dim_name is not None and d.name != dim_name:
                continue
            try:
                for a in d.actors:
                    if a.id == actor_id:
                        return a if getattr(a, "is_valid", True) else None
            except Exception:
                continue
    except Exception:
        pass
    return None


_quiet_senders = {}


def run_cmd(plugin, line, quiet=False):
    """Runs a console command. Clean-up commands (kill @e[...], removing a ticking area that may not exist) often match
    nothing, which Minecraft reports as an error; those run quietly (quiet=True, or kill @e) so they don't fill the console."""
    server = plugin.server
    sender = server.command_sender
    if quiet or " kill @e" in f" {line}" or line.startswith("kill @e"):
        sender = _quiet_senders.get(id(server))
        if sender is None:
            try:
                from endstone.command import CommandSenderWrapper
                sender = CommandSenderWrapper(server.command_sender, on_message=lambda m: None, on_error=lambda m: None)
            except Exception:
                sender = server.command_sender
            _quiet_senders[id(server)] = sender
    return server.dispatch_command(sender, line)


def later_uid(plugin, uid, fn, delay=1):
    """Like later(), when only the player's unique id (the UUID object, player.unique_id) is known."""
    def run():
        p = alive(plugin, uid)
        if p is not None:
            fn(p)
    plugin.server.scheduler.run_task(plugin, run, delay=delay)


def guarded(plugin, what, fn):
    """fn wrapped for the scheduler: an error is logged (at most once a minute per task) instead of being raised.
    An error that escapes a scheduled task is printed by the server with its full traceback every time the task runs,
    which for a task that runs every tick fills the console and logs/latest.log at many megabytes a minute."""
    last = [0.0]

    def run(*a, **kw):
        try:
            return fn(*a, **kw)
        except Exception as e:
            now = time.time()
            if now - last[0] > 60:
                last[0] = now
                try:
                    plugin.logger.warning(f"{what} failed: {type(e).__name__}: {e}")
                except Exception:
                    pass
    return run


def message_text(server, m):
    """The text of one reply to a console command, as handed to CommandSenderWrapper's on_message / on_error.
    The server gives either plain text or a Translatable (a message id plus parameters that the game translates for the
    player); str() of a Translatable is only '<endstone._python.lang.Translatable object at 0x...>'. So translate it, and
    add the raw id and parameters too (a file list or a count can be one of them)."""
    if isinstance(m, str):
        return m
    out = []
    try:
        out.append(str(server.language.translate(m)))
    except Exception:
        pass
    try:
        out.append(str(m.text))
        out.extend(str(x) for x in m.params)
    except Exception:
        pass
    return "\n".join(x for x in out if x)
