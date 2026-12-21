"""Pet levels (2.130): a pet grows closer to its owner the more time they spend together, and levels up (1 to 20).

XP (kept in pet_book.xp, saved with the Fun meter):
- 1 XP for every minute the pet spends near its owner (same world, within TOGETHER_R blocks) while the owner isn't AFK.
- A little for playing by itself, more for a trick with its owner (counted once every TRICK_XP_EVERY seconds, so the
  Play button can't be spammed) and for running over to say hello.

Perks (given as effects every PERK_EVERY seconds to pets near a player, so they last while you are around):
- Lv 5  Quick healer: slowly heals (regeneration).
- Lv 10 Sturdy: 4 extra hearts (health boost), and it gets bored a quarter more slowly.
- Lv 15 Tough: takes less damage (resistance).
- Lv 20 Best friend: 8 extra hearts and a golden sparkle now and then.

Level 20 takes roughly 30 hours together. Shown in /pet (the list and each pet's page) and on galaxymc.us profiles.
"""

MAX_LEVEL = 20
TOGETHER_R = 24          # blocks: a pet this close to its owner counts as spending time together
XP_PER_MINUTE = 1.0
XP_PLAY = 0.5            # it played by itself
XP_GREET = 3.0           # it ran over to say hello
XP_TRICK = 4.0           # a trick with its owner...
TRICK_XP_EVERY = 300.0   # ...counted once every 5 minutes
PERK_EVERY = 30.0        # seconds between giving perks to the pets near players
PERK_SECONDS = 45        # how long each perk effect lasts (longer than PERK_EVERY, so it never runs out while you're near)

PERKS = [
    (5, "Quick healer", "Slowly heals while you're around"),
    (10, "Sturdy", "4 extra hearts, and gets bored more slowly"),
    (15, "Tough", "Takes less damage"),
    (20, "Best friend", "8 extra hearts and a golden sparkle"),
]


def need(level):
    """XP needed to go from this level to the next one."""
    return 20 + 10 * (max(1, level) - 1)


def level_of(xp):
    """(level, XP into this level, XP needed for the next level; 0 at the top level)."""
    xp = max(0.0, float(xp or 0.0))
    level = 1
    while level < MAX_LEVEL and xp >= need(level):
        xp -= need(level)
        level += 1
    if level >= MAX_LEVEL:
        return MAX_LEVEL, 0.0, 0
    return level, xp, need(level)


def total_for(level):
    """XP needed in all to reach a level."""
    return sum(need(n) for n in range(1, max(1, min(level, MAX_LEVEL))))


def perks_at(level):
    return [p for p in PERKS if level >= p[0]]


def next_perk(level):
    return next((p for p in PERKS if level < p[0]), None)


def bored_factor(level):
    """Sturdy pets (Lv 10+) lose Fun a quarter more slowly."""
    return 0.75 if level >= 10 else 1.0


def effects(level):
    """Effect commands (with {pet}) for a pet at this level."""
    lines = []
    if level >= 5:
        lines.append(f"effect {{pet}} regeneration {PERK_SECONDS} 0 true")
    if level >= 20:
        lines.append(f"effect {{pet}} health_boost {PERK_SECONDS} 1 true")
    elif level >= 10:
        lines.append(f"effect {{pet}} health_boost {PERK_SECONDS} 0 true")
    if level >= 15:
        lines.append(f"effect {{pet}} resistance {PERK_SECONDS} 0 true")
    return lines


def colour(level):
    return "§6" if level >= 20 else "§d" if level >= 15 else "§b" if level >= 10 else "§a" if level >= 5 else "§f"
