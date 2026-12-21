"""Calls to the website from a menu: run in the background, then come back on the main thread with the player
(only if they're still online). Used by /events, /league, /club and /fishing."""

import threading


def call(plugin, player, path, body, then):
    """POST `body` to `path`; then(player, status, data) runs on the main thread. status 0 = the website didn't answer."""
    who = player.unique_id

    def run():
        try:
            status, data = plugin._request(path, body)
        except Exception:
            status, data = 0, {}

        def back():
            from endstone_galaxylink.safety import alive
            p = alive(plugin, who)
            if p is not None:
                then(p, status, data if isinstance(data, dict) else {})
        plugin.server.scheduler.run_task(plugin, back)
    threading.Thread(target=run, daemon=True).start()


def fire(plugin, path, body, done=None):
    """POST in the background without a player; done(status, data) runs on the main thread (if given)."""
    def run():
        try:
            status, data = plugin._request(path, body)
        except Exception:
            status, data = 0, {}
        if done is not None:
            plugin.server.scheduler.run_task(plugin, lambda: done(status, data if isinstance(data, dict) else {}))
    threading.Thread(target=run, daemon=True).start()


def error_of(status, data, fallback="The website didn't answer. Try again in a moment."):
    """The website's own error text, or a plain fallback."""
    if status == 0:
        return fallback
    return str(data.get("error") or data.get("message") or fallback)[:200]


def where(player):
    l = player.location
    return {"dim": player.dimension.name, "x": round(l.x, 1), "y": round(l.y, 1), "z": round(l.z, 1)}
