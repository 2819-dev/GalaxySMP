// A small fake of @minecraft/server for the tests: players, a dimension, dynamic properties, events and a
// system clock you can step. It records what the scripts ask for so the tests can look at it.
// There is ONE copy of this module; __mock.reset() gives every test a fresh world.

class Signal {
  constructor() {
    this.fns = [];
  }
  subscribe(fn) {
    this.fns.push(fn);
    return fn;
  }
  unsubscribe(fn) {
    this.fns = this.fns.filter((f) => f !== fn);
  }
  fire(event) {
    for (const fn of [...this.fns]) fn(event);
  }
}

const MAX_PROPERTY = 32767;

function propertyBag(owner) {
  owner.props = new Map();
  owner.getDynamicProperty = (key) => owner.props.get(key);
  owner.setDynamicProperty = (key, value) => {
    if (typeof value === "string" && value.length > MAX_PROPERTY) throw new Error("dynamic property value too long");
    if (value === undefined) owner.props.delete(key);
    else owner.props.set(key, value);
  };
}

// ---------- enums and small classes ----------
export const GameMode = { Adventure: "Adventure", Survival: "Survival", Creative: "Creative", Spectator: "Spectator" };
export const ItemLockMode = { none: "none", slot: "slot", inventory: "inventory" };

export class ItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this.nameTag = undefined;
    this.lockMode = ItemLockMode.none;
    this.keepOnDeath = false;
    this._lore = [];
  }
  setLore(lines) {
    this._lore = [...lines];
  }
  getLore() {
    return [...this._lore];
  }
}

export class BlockVolume {
  constructor(from, to) {
    this.from = from;
    this.to = to;
  }
}

export const BlockPermutation = {
  resolve(name, states) {
    if (__mock.unknownBlocks.has(name)) throw new Error(`Unknown block ${name}`);
    if (states && states.__bad__) throw new Error(`Invalid state for ${name}`);
    return { type: name, states: states || {} };
  },
};

// ---------- entities and the dimension ----------
class MockEntity {
  constructor(typeId, location, dimension) {
    this.typeId = typeId;
    this.location = { ...location };
    this.dimension = dimension;
    this.nameTag = "";
    this.removed = false;
  }
  remove() {
    this.removed = true;
  }
}

class UnloadedChunksError extends Error {
  constructor(m = "The location is in an unloaded chunk") {
    super(m);
    this.name = "UnloadedChunksError";
  }
}

class MockDimension {
  constructor(id) {
    this.id = `minecraft:${id}`;
    this.reset();
  }
  reset() {
    this.fills = []; // { box:[x1,y1,z1,x2,y2,z2], perm, tick }
    this.commands = [];
    this.particles = [];
    this.entities = [];
    this.blocks = new Map(); // "x,y,z" -> type id (set by tests)
    this.loaded = () => true; // (x, z) -> is that part of the world loaded?
    this.legacyFill = false; // true: only fillBlocks(begin, end, block) works (older game versions)
    this.badParticles = new Set();
    this.commandResult = () => ({ successCount: 1 });
    this.tickingAreas = [];
  }
  typeAt(x, y, z) {
    const k = `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
    if (this.blocks.has(k)) return this.blocks.get(k);
    for (let i = this.fills.length - 1; i >= 0; i--) {
      const b = this.fills[i].box;
      if (x >= b[0] && x < b[3] + 1 && y >= b[1] && y < b[4] + 1 && z >= b[2] && z < b[5] + 1) return this.fills[i].perm.type;
    }
    return "minecraft:air";
  }
  getBlock(loc) {
    if (!this.loaded(loc.x, loc.z)) return undefined;
    return { typeId: this.typeAt(loc.x, loc.y, loc.z), location: loc };
  }
  fillBlocks(a, b, c) {
    let from, to, perm;
    if (a instanceof BlockVolume) {
      if (this.legacyFill) throw new TypeError("Incorrect number of arguments to function 'fillBlocks'. Expected 3-4, received 2");
      from = a.from;
      to = a.to;
      perm = b;
    } else {
      if (!this.legacyFill) throw new TypeError("Native type conversion failed");
      from = a;
      to = b;
      perm = c;
    }
    const lo = [Math.min(from.x, to.x), Math.min(from.y, to.y), Math.min(from.z, to.z)];
    const hi = [Math.max(from.x, to.x), Math.max(from.y, to.y), Math.max(from.z, to.z)];
    if (lo[1] < -64 || hi[1] > 319) throw new Error("LocationOutOfWorldBoundariesError");
    const volume = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1);
    if (volume > 32768) throw new Error(`fill is too big: ${volume} blocks`);
    for (const x of [lo[0], hi[0]]) for (const z of [lo[2], hi[2]]) if (!this.loaded(x, z)) throw new UnloadedChunksError();
    this.fills.push({ box: [...lo, ...hi], perm, tick: __mock.system.currentTick });
    return {};
  }
  runCommand(command) {
    this.commands.push(command);
    const result = this.commandResult(command);
    if (result && result.successCount > 0) {
      if (command.startsWith("tickingarea add")) this.tickingAreas.push(command);
      if (command.startsWith("tickingarea remove")) this.tickingAreas = [];
    }
    return result;
  }
  spawnParticle(id, location) {
    if (this.badParticles.has(id)) throw new Error(`Particle ${id} not found`);
    this.particles.push({ id, location: { ...location } });
  }
  spawnEntity(typeId, location) {
    if (!this.loaded(location.x, location.z)) throw new UnloadedChunksError();
    const e = new MockEntity(typeId, location, this);
    this.entities.push(e);
    return e;
  }
  getEntities(options = {}) {
    return this.entities.filter((e) => {
      if (e.removed) return false;
      if (options.type && e.typeId !== options.type) return false;
      if (options.location && options.maxDistance !== undefined) {
        const d = Math.hypot(e.location.x - options.location.x, e.location.y - options.location.y, e.location.z - options.location.z);
        if (d > options.maxDistance) return false;
      }
      return true;
    });
  }
  // test helper: the live entities of one type
  live(type) {
    return this.entities.filter((e) => !e.removed && (!type || e.typeId === type));
  }
}

export const PlayerPermissionLevel = { Visitor: 0, Member: 1, Operator: 2, Custom: 3 };

// ---------- players ----------
let nextId = 1;

export class MockPlayer {
  constructor(name, { op = false, pos = { x: 0, y: 64, z: 0 }, noLevel = false } = {}) {
    this.name = name;
    this.noLevel = noLevel;
    this.id = `player-${nextId++}-${name}`;
    this.typeId = "minecraft:player";
    this.op = op;
    this._loc = { ...pos };
    this.locReads = 0;
    this.dimension = __mock.dims.overworld;
    this.nameTag = name;
    this.velocity = { x: 0, y: 0, z: 0 };
    this.gameMode = GameMode.Survival;
    this.slots = new Array(36).fill(undefined);
    this.effects = new Map();
    this.messages = [];
    this.titles = [];
    this.actionBars = [];
    this.sounds = [];
    this.teleports = [];
    this.selectedSlotIndex = 0;
    this.left = false;
    propertyBag(this);
    const self = this;
    this.onScreenDisplay = {
      setActionBar: (text) => self.actionBars.push(text),
      setTitle: (text, options) => self.titles.push({ text, ...(options || {}) }),
    };
    this.inventory = {
      container: {
        size: 36,
        getItem: (i) => self.slots[i],
        setItem: (i, item) => {
          self.slots[i] = item;
        },
        clearAll: () => self.slots.fill(undefined),
      },
    };
  }
  get location() {
    this.locReads += 1;
    if (this.left) throw new Error("player is no longer valid");
    return this._loc;
  }
  set location(v) {
    this._loc = { ...v };
  }
  // The real game (module 2.1.0+) says "Operator" here. Module 2.0.0 has neither this nor isOp(): noLevel mimics that.
  get playerPermissionLevel() {
    if (this.noLevel) return undefined;
    return this.op ? PlayerPermissionLevel.Operator : PlayerPermissionLevel.Member;
  }
  getComponent(id) {
    return id === "minecraft:inventory" ? this.inventory : undefined;
  }
  teleport(loc, options) {
    if (this.left) throw new Error("player is no longer valid");
    this._loc = { x: loc.x, y: loc.y, z: loc.z };
    this.teleports.push({ loc: { ...loc }, options });
  }
  clearVelocity() {
    this.velocity = { x: 0, y: 0, z: 0 };
  }
  getVelocity() {
    return this.velocity;
  }
  sendMessage(m) {
    this.messages.push(m);
  }
  playSound(id, options) {
    this.sounds.push({ id, options });
  }
  addEffect(id, duration, options) {
    this.effects.set(id, { typeId: id, duration, amplifier: (options && options.amplifier) || 0, showParticles: options ? options.showParticles : true });
  }
  getEffect(id) {
    return this.effects.get(id);
  }
  removeEffect(id) {
    return this.effects.delete(id);
  }
  getGameMode() {
    return this.gameMode;
  }
  setGameMode(mode) {
    this.gameMode = mode;
  }
  // test helpers
  get lastMessage() {
    return this.messages[this.messages.length - 1];
  }
  get allText() {
    return this.messages.join("\n");
  }
  held(slot) {
    return this.slots[slot];
  }
}

// ---------- the world and the clock ----------
export const world = {
  afterEvents: { playerSpawn: new Signal(), playerLeave: new Signal(), itemUse: new Signal(), playerInteractWithBlock: new Signal() },
  beforeEvents: {},
  players: [],
  messages: [],
  defaultSpawn: null,
  getAllPlayers() {
    return [...world.players];
  },
  getDimension(id) {
    const key = String(id).replace("minecraft:", "");
    if (!__mock.dims[key]) throw new Error(`Invalid dimension ${id}`);
    return __mock.dims[key];
  },
  sendMessage(m) {
    world.messages.push(m);
  },
  setDefaultSpawnLocation(loc) {
    world.defaultSpawn = { ...loc };
  },
};
propertyBag(world);

export const system = {
  afterEvents: { scriptEventReceive: new Signal() },
  currentTick: 0,
  timers: [],
  nextTimer: 1,
  runInterval(fn, every = 1) {
    const id = system.nextTimer++;
    system.timers.push({ id, fn, every: Math.max(1, every), next: system.currentTick + Math.max(1, every), once: false });
    return id;
  },
  runTimeout(fn, delay = 1) {
    const id = system.nextTimer++;
    system.timers.push({ id, fn, every: 0, next: system.currentTick + Math.max(1, delay), once: true });
    return id;
  },
  run(fn) {
    return system.runTimeout(fn, 1);
  },
  clearRun(id) {
    system.timers = system.timers.filter((t) => t.id !== id);
  },
  // test helper: go forward n ticks, running everything that is due
  advance(n = 1) {
    for (let i = 0; i < n; i++) {
      system.currentTick += 1;
      const due = system.timers.filter((t) => t.next <= system.currentTick).sort((a, b) => a.id - b.id);
      for (const t of due) {
        if (!system.timers.includes(t)) continue; // cleared meanwhile
        if (t.once) system.timers = system.timers.filter((x) => x !== t);
        else t.next = system.currentTick + t.every;
        t.fn();
      }
    }
  },
};

// ---------- what the tests use to control the fake ----------
export const __mock = {
  world,
  system,
  dims: {},
  unknownBlocks: new Set(),
  reset() {
    world.afterEvents.playerSpawn = new Signal();
    world.afterEvents.playerLeave = new Signal();
    world.afterEvents.itemUse = new Signal();
    world.afterEvents.playerInteractWithBlock = new Signal();
    system.afterEvents.scriptEventReceive = new Signal();
    world.players = [];
    world.messages = [];
    world.defaultSpawn = null;
    propertyBag(world);
    system.currentTick = 0;
    system.timers = [];
    system.nextTimer = 1;
    __mock.dims = { overworld: new MockDimension("overworld"), nether: new MockDimension("nether"), the_end: new MockDimension("the_end") };
    __mock.unknownBlocks = new Set();
  },
  get overworld() {
    return __mock.dims.overworld;
  },
  // A player types "/scriptevent <id> <message>". The real game only lets people who may use commands (operators) do that.
  runScriptEvent(player, id, message = "") {
    if (!player.op) return false;
    system.afterEvents.scriptEventReceive.fire({ id, message, sourceType: "Entity", sourceEntity: player });
    return true;
  },
  addPlayer(name, options) {
    const p = new MockPlayer(name, options);
    world.players.push(p);
    return p;
  },
  removePlayer(p) {
    p.left = true;
    world.players = world.players.filter((x) => x !== p);
  },
};
__mock.reset();
