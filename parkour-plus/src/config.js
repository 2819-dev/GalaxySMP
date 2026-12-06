// Parkour Plus: every number and word you may want to change lives here.
// (Colour codes: §a green, §b aqua, §e yellow, §f white, §7 grey, §c red, §l bold, §r reset.)

export const CONFIG = {
  // The add-on version. The builder writes the real number here; players see it when they join, so you can tell which copy a world is running.
  version: "dev",

  // Turn on to get extra lines in the content log while testing.
  debug: false,

  // "sequence": levels unlock one after another, a world opens when the last level of the one before is cleared.
  // "open": every built level is open to everybody. Operators can always play everything.
  unlockMode: "sequence",

  prefix: "§b[Parkour]§r ",

  // How often things are checked (in ticks, 20 ticks = 1 second).
  checkEvery: 2, // players who are in a run: timer, checkpoints, falling, hazards
  maintainEvery: 100, // effects, hotbar, name tags (everybody)
  trailEvery: 4, // particle trails
  boardEvery: 40, // leaderboard boards near players

  // Players: Adventure mode (on join and respawn) and effects that keep them alive and fed.
  setAdventure: true,
  effects: [
    { id: "resistance", amplifier: 4 }, // level 5: no damage from lava, fire or falls
    { id: "saturation", amplifier: 0 },
  ],
  effectTicks: 20000000,

  // Points. A first clear is worth perWorld x the level's world number (World 1 = 10, World 10 = 100).
  // Finishing under par for the first time gives parBonusFactor x that, once per level.
  points: { perWorld: 10, parBonusFactor: 0.5 },
  // A finish faster than this share of par is not believable: it is flagged and no record is saved.
  fastRunFactor: 0.25,
  // After a teleport the position is not checked for a moment (so an old position can not count).
  startGraceTicks: 10,
  respawnGraceTicks: 10,

  // How many times each level's leaderboard keeps.
  leaderboardSize: 10,

  // A dynamic property holds at most 32767 characters. We refuse to write more than this.
  maxPropertyChars: 30000,

  // The ladder. points = total points needed. color = the colour of [Rank] above the head.
  ranks: [
    { name: "Rookie", points: 0, color: "§7" },
    { name: "Runner", points: 100, color: "§a" },
    { name: "Jumper", points: 300, color: "§2" },
    { name: "Climber", points: 600, color: "§b" },
    { name: "Acrobat", points: 1000, color: "§3" },
    { name: "Pro", points: 1600, color: "§9" },
    { name: "Expert", points: 2400, color: "§6" },
    { name: "Master", points: 3500, color: "§d" },
    { name: "Legend", points: 5000, color: "§e", bold: true },
    { name: "Mythic", points: 7000, color: "§c", bold: true },
  ],

  // Particle trails. rank = the index in the ladder above that unlocks it (0 = everybody).
  // Only vanilla particles. Legend and Mythic get brighter ones.
  trails: [
    { id: "none", name: "No trail", rank: 0, particles: [] },
    { id: "sparkles", name: "Green Sparkles", rank: 1, particles: ["minecraft:villager_happy"] },
    { id: "drops", name: "Water Drops", rank: 2, particles: ["minecraft:water_splash_particle"] },
    { id: "notes", name: "Music Notes", rank: 3, particles: ["minecraft:note_particle"] },
    { id: "hearts", name: "Hearts", rank: 4, particles: ["minecraft:heart_particle"] },
    { id: "flames", name: "Flames", rank: 5, particles: ["minecraft:basic_flame_particle"] },
    { id: "souls", name: "Soul Wisps", rank: 6, particles: ["minecraft:soul_particle"] },
    { id: "stardust", name: "Star Dust", rank: 7, particles: ["minecraft:endrod"] },
    { id: "totem", name: "Golden Totem", rank: 8, particles: ["minecraft:totem_particle"] },
    { id: "mythic", name: "Mythic Glow", rank: 9, particles: ["minecraft:totem_particle", "minecraft:dragon_breath_trail", "minecraft:endrod"] },
  ],

  // Rank-up celebration (a few bursts around the player).
  rankUpParticles: ["minecraft:totem_particle", "minecraft:villager_happy"],

  sounds: {
    checkpoint: "note.pling",
    finish: "random.levelup",
    newBest: "random.toast",
    respawn: "random.pop",
    rankUp: "random.levelup",
    rankUpBurst: "fireworks.blast",
    menu: "random.click",
    deny: "note.bass",
  },

  // The hotbar. Vanilla items that do nothing when used (nothing to place, throw or wear).
  // They are locked to their slot and come back after death.
  hotbar: {
    menu: { slot: 0, item: "minecraft:compass", name: "§l§bLevel Menu", lore: ["§7Pick a world and a level."] },
    restart: { slot: 1, item: "minecraft:clock", name: "§l§eRestart Level", lore: ["§7Go back to the start", "§7of this level."] },
    checkpoint: { slot: 2, item: "minecraft:feather", name: "§l§aLast Checkpoint", lore: ["§7Go back to your", "§7last checkpoint."] },
    rewards: { slot: 3, item: "minecraft:nether_star", name: "§l§dRewards and Rank", lore: ["§7Your rank, trails", "§7and name colour."] },
    admin: { slot: 7, item: "minecraft:enchanted_book", name: "§l§cAdmin Menu", lore: ["§7Operators only."], adminOnly: true },
    hub: { slot: 8, item: "minecraft:emerald", name: "§l§fBack to the Hub", lore: ["§7Leave the level", "§7and go to the hub."] },
  },

  // The in-world leaderboards (a custom entity whose name tag shows the text).
  boards: {
    entity: "parkourplus:board",
    rows: 10, // how many times a board lists (it lists fewer if the text would not fit)
    maxNameTag: 255, // the longest name tag text we will set
    nameLength: 14, // names are cut to this on boards
    yOffset: -1.5, // the entity is put this far below the position in the data (move it if the text sits too high or low)
    nearDistance: 48, // boards are only looked after while a player is this close
    verifyEveryTicks: 1200, // a nearby board is checked again this often (duplicates, missing, wrong text)
    perRun: 3, // at most this many boards are handled in one pass
  },

  // The builder (admin menu). One pass every runEvery ticks does at most fillsPerRun fills (each at most maxFillBlocks blocks).
  build: {
    maxFillBlocks: 32768,
    maxPieceSide: 16, // a piece is at most this wide in x and in z: standing at its middle, it touches at most 4 chunks, all right next to the player
    fillsPerRun: 4,
    runEvery: 2,
    loadWaitTicks: 100, // after adding a ticking area, wait this long for the chunks
    retryEveryTicks: 20, // an unloaded area is tried again this often
    giveUpTicks: 1800, // ...for this long (90 seconds), then that piece is skipped and listed (3 skipped pieces: the rest of the step too)
    tickingArea: "pp_build",
    tickingAreaNear: "pp_near", // a small one around the piece that is being waited for
    minY: -64,
    maxY: 319,
  },

  // Names (gamertags, any capitals) that are always admins, even if the game does not say they are an operator. Normally empty.
  admins: [],

  welcome: [
    "§l§bWelcome to Parkour Plus!",
    "§fOpen the §bcompass§f to pick a level.",
    "§fReach the end. Beat par for a bonus. Earn ranks and rewards.",
  ],
};
