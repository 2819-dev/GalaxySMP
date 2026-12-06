// The map builder (used from the Admin Menu). It reads data/build.js and places the blocks:
// for each step it clears `area` to air, then fills each box. It never freezes the game: a few fills per pass.
// The chunks have to be loaded: it asks for a ticking area first, and if a fill still says "not loaded" it waits,
// tries again, and moves the admin to the area. It is safe to run twice (clear, then fill: same result).
import { world, system, BlockPermutation, BlockVolume } from "./mc.js";
import { CONFIG } from "./config.js";
import { BUILD } from "./data.js";
import { getAnchor } from "./state.js";
import { getLevel, hub } from "./levels.js";
import { markAllDirty } from "./boards.js";
import { offsetBox, splitBox, boxVolume, boxCentre, isUnloadedError, describeError, actionBar, safe, debugLog, standPos } from "./util.js";

let job = null; // the build that is running (only one at a time)

export function isBuilding() {
  return job !== null;
}

// ---------- which steps ----------
const HUB_RE = /^hub\b/i;
const WORLD_RE = /^World (\d+)\b/i;
const LEVEL_RE = /^World (\d+) - Level (\d+)\b/i;
const sameBox = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === 6 && a.every((n, i) => n === b[i]);

// sel: { kind: "all" } | { kind: "hub" } | { kind: "world", world: 1 } | { kind: "level", levelId: 3 }
export function selectSteps(sel) {
  const steps = BUILD.steps || [];
  if (sel.kind === "all") return steps.slice();
  if (sel.kind === "hub") return steps.filter((s) => HUB_RE.test(s.label));
  if (sel.kind === "world") return steps.filter((s) => Number((WORLD_RE.exec(s.label) || [])[1]) === sel.world);
  if (sel.kind === "level") {
    const level = getLevel(sel.levelId);
    if (!level) return [];
    const byLabel = steps.filter((s) => {
      const m = LEVEL_RE.exec(s.label);
      return m && Number(m[1]) === level.world && Number(m[2]) === level.index;
    });
    return byLabel.length ? byLabel : steps.filter((s) => sameBox(s.area, level.bounds));
  }
  return [];
}

// ---------- how tall the map is, and fitting it into the world ----------

// The lowest and highest height of the WHOLE map, relative to the map position (all parts, not only the ones being built).
export function mapHeightRange() {
  let low = Infinity;
  let high = -Infinity;
  const see = (a, b) => {
    if (Number.isFinite(a) && Number.isFinite(b)) {
      low = Math.min(low, a, b);
      high = Math.max(high, a, b);
    }
  };
  for (const step of BUILD.steps || []) {
    if (Array.isArray(step.area) && step.area.length === 6) see(step.area[1], step.area[4]);
    for (const b of step.boxes || []) if (Array.isArray(b) && b.length === 8) see(b[3], b[6]);
  }
  return low === Infinity ? { low: 0, high: 0 } : { low, high };
}

// The height the map position should have so that the whole map fits between the world's bottom and top.
// A flat world has its ground near height -60 and the hub reaches 26 blocks below the map position, so standing on the
// ground would put the hub under the bottom of the world. Then the map is raised until its lowest part is where the
// player stands (so it sits on the ground instead of in it). Returns null only if the map is taller than the world.
export function fitAnchorY(y) {
  const { minY, maxY } = CONFIG.build;
  const { low, high } = mapHeightRange();
  if (high - low > maxY - minY) return null;
  let fitted = y;
  if (fitted + low < minY) fitted = y - low;      // lowest part of the map = where the player stands
  if (fitted + low < minY) fitted = minY - low;   // (a player cannot stand below the world, but be safe)
  if (fitted + high > maxY) fitted = maxY - high;
  return fitted;
}

// ---------- checking the plan before anything is changed ----------

// A list of problems in plain words; empty when the plan is fine.
export function checkPlan(steps, anchor) {
  const problems = [];
  const { minY, maxY } = CONFIG.build;
  const palette = BUILD.palette || [];
  const states = BUILD.states || [{}];
  const yOk = (y1, y2) => anchor.y + Math.min(y1, y2) >= minY && anchor.y + Math.max(y1, y2) <= maxY;
  for (const step of steps) {
    const area = step.area;
    if (!Array.isArray(area) || area.length !== 6 || !area.every(Number.isFinite)) {
      problems.push(`${step.label}: the area is missing or broken`);
      continue;
    }
    if (!yOk(area[1], area[4])) problems.push(`${step.label}: it would be built between height ${anchor.y + area[1]} and ${anchor.y + area[4]}, but the world only goes from ${minY} to ${maxY}. Tap \"Set map position here\" again: it raises the map by itself so it fits.`);
    for (const b of step.boxes || []) {
      if (!Array.isArray(b) || b.length !== 8 || !b.every(Number.isFinite)) {
        problems.push(`${step.label}: a block box is broken`);
        break;
      }
      if (!palette[b[0]]) {
        problems.push(`${step.label}: a box uses block number ${b[0]}, which is not in the block list`);
        break;
      }
      if (b[1] !== 0 && !states[b[1]]) {
        problems.push(`${step.label}: a box uses block state number ${b[1]}, which is not in the list`);
        break;
      }
      if (!yOk(b[3], b[6])) {
        problems.push(`${step.label}: a box sticks out above or below the world (${anchor.y + b[3]} to ${anchor.y + b[6]}). Move the map position.`);
        break;
      }
    }
  }
  return problems;
}

// ---------- placing blocks ----------

let useVolume = true; // the newer way to fill (a BlockVolume); falls back to the older way (two corners) if the game rejects it

function fillBox(dim, box, perm) {
  const from = { x: box[0], y: box[1], z: box[2] };
  const to = { x: box[3], y: box[4], z: box[5] };
  if (useVolume && BlockVolume) {
    try {
      dim.fillBlocks(new BlockVolume(from, to), perm);
      return;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      useVolume = false; // the game wanted the other way
    }
  }
  dim.fillBlocks(from, to, perm);
}

function permutationFor(j, paletteIndex, stateIndex) {
  const key = `${paletteIndex}/${stateIndex}`;
  if (j.perms.has(key)) return j.perms.get(key);
  const name = BUILD.palette[paletteIndex];
  const states = stateIndex ? (BUILD.states || [])[stateIndex] : null;
  const wanted = states && Object.keys(states).length ? states : undefined;
  let perm = null;
  try {
    perm = BlockPermutation.resolve(name, wanted);
  } catch (e) {
    if (wanted) {
      try {
        perm = BlockPermutation.resolve(name);
        j.warnings.push(`${name}: the block settings ${JSON.stringify(wanted)} were not accepted, so it was placed without them`);
      } catch (e2) {
        perm = null;
      }
    }
    if (!perm) j.failures.push(`${name}: the game does not know this block`);
  }
  j.perms.set(key, perm);
  return perm;
}

// Turns one step into a list of small jobs, each at most CONFIG.build.maxFillBlocks blocks: clear first, then the boxes.
function planTasks(j, step) {
  const max = CONFIG.build.maxFillBlocks;
  const side = CONFIG.build.maxPieceSide;
  const tasks = [];
  if (!j.air) j.air = BlockPermutation.resolve("minecraft:air");
  const air = j.air;
  for (const piece of splitBox(offsetBox(step.area, j.anchor), max, side)) tasks.push({ box: piece, perm: air });
  for (const b of step.boxes || []) {
    const perm = permutationFor(j, b[0], b[1]);
    if (!perm) continue; // already listed as a problem
    for (const piece of splitBox(offsetBox(b.slice(2), j.anchor), max, side)) tasks.push({ box: piece, perm });
  }
  return tasks;
}

// ---------- ticking area (keeps the chunks loaded while we build) ----------

function overworld() {
  return world.getDimension("overworld");
}

function removeTickingArea() {
  safe(() => overworld().runCommand(`tickingarea remove ${CONFIG.build.tickingAreaNear}`));
  safe(() => overworld().runCommand(`tickingarea remove ${CONFIG.build.tickingArea}`));
}

// Asks the game to keep a box of the world loaded. Returns { ok, note }: the note says what happened (it ends up in the
// error text if the area never loads, so that a failure explains itself).
function addTicking(box, name) {
  const [x1, y1, z1, x2, y2, z2] = box;
  const coords = `${x1} ${y1} ${z1} ${x2} ${y2} ${z2} ${name}`;
  const notes = [];
  for (const command of [`tickingarea add ${coords} true`, `tickingarea add ${coords}`]) {
    try {
      const result = overworld().runCommand(command);
      if (result && result.successCount > 0) return { ok: true, note: "added" };
      notes.push(`not accepted (count ${result ? result.successCount : "none"})`);
    } catch (e) {
      notes.push(describeError(e).slice(0, 80));
      debugLog(`tickingarea: ${describeError(e)}`);
    }
  }
  return { ok: false, note: notes.join(" / ") };
}

function addTickingArea(area) {
  safe(() => overworld().runCommand(`tickingarea remove ${CONFIG.build.tickingArea}`)); // one left over from an earlier build
  return addTicking(area, CONFIG.build.tickingArea);
}

// ---------- the job ----------

// Starts a build. Returns { ok, message, problems? }. The result of the build itself comes later through onDone(summary).
export function startBuild(admin, steps, what, onDone) {
  if (job) return { ok: false, message: "A build is already running. Wait until it says it is done." };
  const anchor = getAnchor();
  if (!anchor) return { ok: false, message: 'The map position is not set. Use "Set map position here" first.' };
  if (!steps.length) return { ok: false, message: "There is nothing to build for that. The map data has no matching part." };
  const problems = checkPlan(steps, anchor);
  if (problems.length) return { ok: false, message: "Nothing was built. " + problems[0], problems };

  const origin = safe(() => ({ ...admin.location }), null);
  job = {
    admin,
    anchor,
    what,
    onDone,
    steps: steps.map((s) => ({ label: s.label, step: s, tasks: null, next: 0, readyAt: 0, retryAt: 0, firstUnloaded: null, ticking: false })),
    i: 0,
    perms: new Map(),
    failures: [],
    warnings: [],
    blocks: 0,
    stepsDone: 0,
    hold: origin,
    hadHub: steps.some((s) => HUB_RE.test(s.label)),
    handle: 0,
  };
  safe(() => admin.addEffect("slow_falling", CONFIG.effectTicks, { amplifier: 0, showParticles: false }));
  removeTickingArea();
  job.handle = system.runInterval(run, CONFIG.build.runEvery);
  return { ok: true, message: `Building ${what} (${steps.length} part${steps.length === 1 ? "" : "s"}). Stay near the map position; it can take a minute.` };
}

function run() {
  const j = job;
  if (!j) return;
  try {
    advance(j);
  } catch (e) {
    j.failures.push(`Unexpected error: ${describeError(e)}`);
    j.i = j.steps.length;
  }
  if (j.i >= j.steps.length) finish(j);
}

function advance(j) {
  const now = system.currentTick;
  keepAdminUp(j);
  let budget = CONFIG.build.fillsPerRun;
  while (budget > 0 && j.i < j.steps.length) {
    const s = j.steps[j.i];
    if (!s.tasks) beginStep(j, s, now);
    if (now < s.readyAt && !isLoaded(j, s)) break; // waiting for the ticking area to load
    if (now < s.retryAt) break; // waiting to try the unloaded area again
    while (budget > 0 && s.next < s.tasks.length) {
      const task = s.tasks[s.next];
      const outcome = place(j, s, task);
      if (outcome === "unloaded") {
        onUnloaded(j, s, now, task);
        break;
      }
      if (outcome === "ok") {
        j.blocks += boxVolume(task.box);
        s.firstUnloaded = null;
      }
      s.next += 1;
      budget -= 1;
    }
    if (now < s.retryAt) break;
    if (s.next >= s.tasks.length) {
      if (s.lost) {
        const why = `${s.lastError || "no error text"}; ${s.lastWhere || "no position"}; keep-loaded command: ${s.tickNote || "not used"}${s.nearNote && s.nearNote !== s.tickNote ? ` / near: ${s.nearNote}` : ""}`;
        j.failures.push(`${s.label}: that area would not load (${why}), so ${s.lost} part(s) were not placed. Walk there and build it again.`);
      }
      if (s.ticking) removeTickingArea();
      j.stepsDone += 1;
      j.i += 1;
    }
  }
  showProgress(j);
}

function beginStep(j, s, now) {
  s.tasks = planTasks(j, s.step);
  const area = offsetBox(s.step.area, j.anchor);
  const t = addTickingArea(area);
  s.ticking = t.ok;
  s.tickNote = t.note;
  s.readyAt = s.ticking ? now + CONFIG.build.loadWaitTicks : 0;
  s.centre = boxCentre(area);
}

function isLoaded(j, s) {
  return safe(() => overworld().getBlock({ x: Math.floor(s.centre.x), y: Math.floor(s.centre.y), z: Math.floor(s.centre.z) }) !== undefined, false);
}

// Returns "ok", "unloaded" or "error" (the error is written to the problem list).
function place(j, s, task) {
  try {
    fillBox(overworld(), task.box, task.perm);
    return "ok";
  } catch (e) {
    if (isUnloadedError(e)) {
      s.lastError = describeError(e).slice(0, 120);
      return "unloaded";
    }
    const text = `${s.label}: ${describeError(e)}`;
    if (!j.failures.includes(text)) j.failures.push(text);
    return "error";
  }
}

// A piece is not loaded yet: try again soon, and make it load. The game only keeps the chunks near the player (and in
// ticking areas) loaded, and an area is over 100 blocks wide, so the admin is moved right next to THIS piece (a piece is
// at most 32 blocks wide) and a small ticking area is asked for around it. Gives up on the rest of the step after a while.
function onUnloaded(j, s, now, task) {
  if (s.firstUnloaded === null) {
    s.firstUnloaded = now;
    s.tries = 0;
  }
  const where = () => {
    const l = safe(() => j.admin.location, null);
    const here = l ? `${Math.round(l.x)} ${Math.round(l.y)} ${Math.round(l.z)}` : "?";
    return `piece ${task ? task.box.join(" ") : "?"}, admin at ${here}`;
  };
  if (now - s.firstUnloaded > CONFIG.build.giveUpTicks) {
    // this piece will not load: skip it and go on with the next one; after three skipped pieces the rest of the step is dropped
    s.lost = (s.lost || 0) + 1;
    s.skipped = (s.skipped || 0) + 1;
    s.lastWhere = where();
    if (s.skipped >= 3) {
      s.lost += s.tasks.length - s.next - 1;
      s.next = s.tasks.length;
    } else {
      s.next += 1;
    }
    s.firstUnloaded = null;
    s.retryAt = 0;
    return;
  }
  s.retryAt = now + CONFIG.build.retryEveryTicks;
  s.tries += 1;
  s.lastWhere = where();
  const c = boxCentre(task ? task.box : s.step.area);
  const spot = { x: c.x, y: Math.max(CONFIG.build.minY + 2, Math.min(CONFIG.build.maxY - 2, Math.floor(c.y))), z: c.z };
  j.hold = spot;
  // move the admin next to the piece; once there, leave them alone (moving again and again can restart the loading),
  // and only move again now and then in case something else moved them away
  const l = safe(() => j.admin.location, null);
  const far = !l || Math.abs(l.x - spot.x) > 12 || Math.abs(l.z - spot.z) > 12 || Math.abs(l.y - spot.y) > 40;
  if (far || s.tries % 5 === 0) safe(() => j.admin.teleport(spot, { dimension: overworld() }));
  if (task && s.nearKey !== task.box.join(",")) {
    s.nearKey = task.box.join(",");
    safe(() => overworld().runCommand(`tickingarea remove ${CONFIG.build.tickingAreaNear}`));
    const near = addTicking(task.box, CONFIG.build.tickingAreaNear);
    s.nearNote = near.note;
  }
}

// While the ground is being cleared the admin must not fall into the void: put them back if they drop far.
function keepAdminUp(j) {
  if (!j.hold) return;
  safe(() => {
    if (j.admin.location.y < j.hold.y - 6) {
      j.admin.teleport(j.hold, { dimension: overworld() });
      j.admin.clearVelocity();
    }
  });
}

function showProgress(j) {
  if (j.i >= j.steps.length) return;
  const s = j.steps[j.i];
  const inStep = s.tasks && s.tasks.length ? s.next / s.tasks.length : 0;
  const pct = Math.floor(((j.stepsDone + inStep) / j.steps.length) * 100);
  const waiting = s.retryAt > system.currentTick ? " §7(waiting for the area to load)" : "";
  actionBar(j.admin, `§bBuilding ${j.stepsDone + 1}/${j.steps.length}: §f${s.label} §e${pct}%${waiting}`);
}

function finish(j) {
  system.clearRun(j.handle);
  removeTickingArea();
  job = null;
  markAllDirty();
  safe(() => j.admin.removeEffect("slow_falling"));
  if (j.hadHub && !j.failures.some((f) => HUB_RE.test(f))) safe(() => j.admin.teleport(standPos(j.anchor, hub.spawn.pos), { dimension: overworld() }));

  const ok = j.failures.length === 0;
  const lines = [ok ? `§a§lBuild done: §f${j.what}` : `§c§lBuild finished, but some things were not placed: §f${j.what}`];
  lines.push(`§7${j.stepsDone}/${j.steps.length} parts, ${j.blocks} blocks set.`);
  for (const f of j.failures.slice(0, 8)) lines.push(`§c- ${f}`);
  if (j.failures.length > 8) lines.push(`§c- and ${j.failures.length - 8} more`);
  for (const w of j.warnings.slice(0, 3)) lines.push(`§e- ${w}`);
  safe(() => j.admin.sendMessage(lines.join("\n")));
  console.warn(`[ParkourPlus] build ${ok ? "done" : "had problems"}: ${j.what}; ${j.failures.join(" | ")}`);
  const summary = { ok, what: j.what, failures: j.failures, warnings: j.warnings, blocks: j.blocks, steps: j.stepsDone };
  if (j.onDone) safe(() => j.onDone(summary));
}
