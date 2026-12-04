"""Server-wide goals made on the website (Control Panel > Server goals), e.g. "Mine 1,000,000 blocks together".
The website counts everyone's progress and sends it here every few minutes; /goal shows it."""

from endstone.form import ActionForm

from endstone_galaxylink import money, ui

UNITS = {"mined": "blocks mined", "placed": "blocks placed", "playtime": "hours played", "kills": "mobs defeated",
         "quests": "quests completed", "bw_wins": "Bedwars wins", "bw_games": "Bedwars games played"}


def bar(pct, width=20):
    filled = max(0, min(width, round(pct / 100 * width)))
    return "§a" + "|" * filled + "§8" + "|" * (width - filled)


class Goals:
    def __init__(self, plugin):
        self.plugin = plugin
        self.goal = plugin.economy.get_config("server_goal")  # the latest one from the website

    def from_website(self, msg):
        self.goal = msg.get("goal") if isinstance(msg.get("goal"), dict) else None
        self.plugin.economy.set_config("server_goal", self.goal)

    def show(self, player):
        g = self.goal
        if not g:
            return player.send_message("§7There's no server goal right now. Watch §egalaxymc.us§7 for the next one!")
        target, done = max(1, int(g.get("target") or 1)), int(g.get("progress") or 0)
        pct = min(100, int(done * 100 / target))
        unit = UNITS.get(g.get("stat"), "")
        parts = [f"§l§f{g.get('title', 'Server goal')}§r\n{ui.DIVIDER}",
                 f"{ui.bar(pct, 20, '§d' if not g.get('finished') else '§6')} §f§l{pct}%§r\n§7{done:,} of {target:,} {unit}"]
        if g.get("finished"):
            parts.append("§a§lDone!§r §aEveryone who helped got the reward.")
        else:
            facts = []
            if g.get("endsIn"):
                facts.append(ui.kv("Time left", g["endsIn"], 14))
            if int(g.get("rewardCents") or 0):
                facts.append(ui.kv("Reward", f"§e{money.fmt(int(g['rewardCents']))}§7 for everyone who helps", 14))
            if facts:
                parts.append("\n".join(facts))
        top = g.get("top") or []
        if top:
            parts.append(ui.section("Top helpers") + "\n" + "\n".join(
                f"§6{i + 1}§7  §f{t.get('name')} §8{int(t.get('value') or 0):,}" for i, t in enumerate(top[:5])))
        parts.append("§7See it on §bgalaxymc.us")
        form = ActionForm(title=ui.title("Server Goal", "progress"), content=ui.page(parts))
        ui.close(form)
        player.send_form(form)
