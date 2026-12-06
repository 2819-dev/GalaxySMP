// Checks map data against the contract in SPEC.md ("Data contract: data/levels.js" and "data/build.js"),
// plus the few things the engine relies on. Returns a list of problems in plain words (empty = fine).
const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const isInt = (n) => Number.isInteger(n);
const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isBox = (b) => Array.isArray(b) && b.length === 6 && b.every(isInt) && b[0] <= b[3] && b[1] <= b[4] && b[2] <= b[5];
const inBox = (box, p) => Math.floor(p[0]) >= box[0] && Math.floor(p[0]) <= box[3] && Math.floor(p[1] + 0.001) >= box[1] && Math.floor(p[1] + 0.001) <= box[4] && Math.floor(p[2]) >= box[2] && Math.floor(p[2]) <= box[5];
const boxInside = (inner, outer) => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] >= outer[2] && inner[3] <= outer[3] && inner[4] <= outer[4] && inner[5] <= outer[5];
const volume = (b) => (b[3] - b[0] + 1) * (b[4] - b[1] + 1) * (b[5] - b[2] + 1);

export function checkLevels(L) {
  const bad = [];
  const need = (cond, text) => { if (!cond) bad.push(text); };
  need(L && L.version === 1, "levels: version must be 1");
  need(Array.isArray(L.worlds) && L.worlds.length > 0, "levels: worlds is missing");
  need(Array.isArray(L.levels), "levels: levels is missing");
  if (!Array.isArray(L.worlds) || !Array.isArray(L.levels)) return bad;

  const ids = new Set();
  const worldIds = new Set();
  for (const w of L.worlds) {
    need(isInt(w.id) && !worldIds.has(w.id), `world ${w.id}: id missing or repeated`);
    worldIds.add(w.id);
    need(typeof w.name === "string" && w.name && typeof w.theme === "string" && typeof w.color === "string", `world ${w.id}: name, theme and color are needed`);
    need(Array.isArray(w.levels) && w.levels.every(isInt), `world ${w.id}: levels must be a list of level ids (may be empty)`);
  }
  const hub = L.hub || {};
  need(hub.spawn && isVec(hub.spawn.pos) && isNum(hub.spawn.yaw), "hub.spawn needs pos [x,y,z] and yaw");
  need(isBox(hub.bounds), "hub.bounds must be a box [x1,y1,z1,x2,y2,z2]");
  need(isVec(hub.welcomeBoard), "hub.welcomeBoard must be [x,y,z]");
  need(isNum(hub.killY), "hub.killY must be a number");
  need(Array.isArray(hub.boards) && hub.boards.every((b) => isInt(b.levelId) && isVec(b.pos)), "hub.boards must be a list of { levelId, pos }");
  if (hub.spawn && isVec(hub.spawn.pos) && isBox(hub.bounds)) need(inBox(hub.bounds, hub.spawn.pos), "the hub spawn is outside the hub bounds");

  for (const l of L.levels) {
    const t = `level ${l.id} (${l.name})`;
    need(isInt(l.id) && !ids.has(l.id), `${t}: id missing or repeated`);
    ids.add(l.id);
    need(worldIds.has(l.world), `${t}: world ${l.world} is not in worlds`);
    need(isInt(l.index) && l.index >= 1 && l.index <= 10, `${t}: index must be 1..10`);
    need(typeof l.name === "string" && l.name.length > 0, `${t}: name`);
    need(isNum(l.difficulty) && l.difficulty >= 1 && l.difficulty <= 10, `${t}: difficulty must be 1..10`);
    need(isNum(l.par) && l.par > 0, `${t}: par must be seconds > 0`);
    need(isNum(l.killY), `${t}: killY`);
    need(isBox(l.bounds), `${t}: bounds must be a box`);
    need(isVec(l.board), `${t}: board must be [x,y,z]`);
    need(l.hazards === undefined || (Array.isArray(l.hazards) && l.hazards.every((h) => /^minecraft:[a-z_]+$/.test(h))), `${t}: hazards must be block names like "minecraft:lava"`);
    need(l.start && isVec(l.start.pos) && isNum(l.start.yaw) && isBox(l.start.box), `${t}: start needs pos, yaw and box`);
    need(Array.isArray(l.checkpoints) && l.checkpoints.every((c) => isVec(c.pos) && isNum(c.yaw) && isBox(c.box)), `${t}: every checkpoint needs pos, yaw and box`);
    need(l.finish && isVec(l.finish.pos) && isBox(l.finish.box), `${t}: finish needs pos and box`);
    if (!l.start || !l.finish || !Array.isArray(l.checkpoints) || !isBox(l.bounds)) continue;
    if (isVec(l.start.pos) && isBox(l.start.box)) need(inBox(l.start.box, l.start.pos), `${t}: start.pos is not inside start.box (the timer starts when the player LEAVES the box)`);
    l.checkpoints.forEach((c, i) => {
      if (isVec(c.pos) && isBox(c.box)) need(inBox(c.box, c.pos), `${t}: checkpoint ${i + 1}: pos is not inside its box`);
      if (isBox(c.box)) need(boxInside(c.box, l.bounds), `${t}: checkpoint ${i + 1}: box is outside the level bounds`);
    });
    if (isVec(l.finish.pos) && isBox(l.finish.box)) need(inBox(l.finish.box, l.finish.pos), `${t}: finish.pos is not inside finish.box`);
    if (isBox(l.start.box)) need(boxInside(l.start.box, l.bounds), `${t}: start.box is outside the level bounds`);
    if (isBox(l.finish.box)) need(boxInside(l.finish.box, l.bounds), `${t}: finish.box is outside the level bounds`);
    if (isNum(l.killY)) {
      const lowest = Math.min(l.start.pos[1], l.finish.pos[1], ...l.checkpoints.map((c) => c.pos[1]));
      need(l.killY < lowest, `${t}: killY ${l.killY} is not below the lowest place a player stands (${lowest})`);
    }
    if (isBox(l.start.box) && isBox(l.finish.box)) need(!(boxInside(l.finish.box, l.start.box) || boxInside(l.start.box, l.finish.box)), `${t}: start and finish boxes overlap completely`);
  }
  for (const w of L.worlds) for (const id of w.levels || []) {
    const lv = L.levels.find((x) => x.id === id);
    need(lv, `world ${w.id}: lists level ${id}, which does not exist`);
    if (lv) need(lv.world === w.id, `level ${id}: its world is ${lv.world} but world ${w.id} lists it`);
  }
  for (const l of L.levels) {
    const w = L.worlds.find((x) => x.id === l.world);
    if (w) need(w.levels.includes(l.id), `level ${l.id}: is not listed in world ${l.world}'s levels`);
  }
  for (const b of hub.boards || []) need(ids.has(b.levelId), `hub.boards: level ${b.levelId} does not exist`);
  return bad;
}

export function checkBuild(B, L) {
  const bad = [];
  const need = (cond, text) => { if (!cond) bad.push(text); };
  need(B && B.version === 1, "build: version must be 1");
  need(Array.isArray(B.palette) && B.palette.length > 0 && B.palette.every((n) => /^minecraft:[a-z0-9_]+$/.test(n)), "build: palette must be a list of block names like minecraft:stone");
  need(Array.isArray(B.palette) && B.palette.includes("minecraft:air"), "build: the palette needs minecraft:air");
  need(Array.isArray(B.states) && B.states.length >= 1 && Object.keys(B.states[0]).length === 0, "build: states[0] must be {} (no states)");
  need(Array.isArray(B.steps) && B.steps.length > 0, "build: steps is missing");
  if (!Array.isArray(B.steps) || !Array.isArray(B.palette) || !Array.isArray(B.states)) return bad;
  for (const s of B.steps) {
    const t = `step "${s.label}"`;
    need(typeof s.label === "string" && s.label.length > 0, `${t}: label`);
    need(isBox(s.area), `${t}: area must be a box`);
    need(Array.isArray(s.boxes), `${t}: boxes`);
    if (!isBox(s.area) || !Array.isArray(s.boxes)) continue;
    let bigger = 0, outside = 0, badRef = 0, badShape = 0;
    for (const b of s.boxes) {
      if (!Array.isArray(b) || b.length !== 8 || !b.every(isInt)) { badShape++; continue; }
      if (!B.palette[b[0]] || !B.states[b[1]]) badRef++;
      const box = b.slice(2);
      if (!isBox(box)) { badShape++; continue; }
      if (volume(box) > 32768) bigger++;
      if (!boxInside(box, s.area)) outside++;
    }
    need(badShape === 0, `${t}: ${badShape} box(es) are not [paletteIdx, stateIdx, x1,y1,z1,x2,y2,z2] with whole numbers and x1<=x2`);
    need(badRef === 0, `${t}: ${badRef} box(es) point at a palette or state number that does not exist`);
    need(bigger === 0, `${t}: ${bigger} box(es) are bigger than 32,768 blocks (the spec says each box <= 32768; the builder splits them anyway)`);
    need(outside === 0, `${t}: ${outside} box(es) stick out of the step's area (they would be placed, but the area was not cleared or loaded for them)`);
  }
  need(/^hub\b/i.test(B.steps[0] && B.steps[0].label), 'build: the first step should be labelled "Hub"');
  if (L && Array.isArray(L.levels)) {
    for (const l of L.levels) {
      const re = new RegExp(`^World ${l.world} - Level ${l.index}\\b`, "i");
      const steps = B.steps.filter((s) => re.test(s.label));
      need(steps.length === 1, `level ${l.id}: expected exactly one step labelled "World ${l.world} - Level ${l.index}: ...", found ${steps.length}`);
      if (steps.length === 1) need(boxInside(l.bounds, steps[0].area) || boxInside(steps[0].area, l.bounds), `level ${l.id}: its build area is not its bounds`);
    }
    const hubStep = B.steps.find((s) => /^hub\b/i.test(s.label));
    if (hubStep && L.hub && isBox(L.hub.bounds)) need(boxInside(L.hub.bounds, hubStep.area), "the hub step's area does not contain hub.bounds");
  }
  return bad;
}

// The lowest and highest height (relative to the map position) that any step touches: the map position's height must keep
// this inside -64..319.
export function heightRange(B) {
  let lo = Infinity, hi = -Infinity;
  for (const s of B.steps) {
    lo = Math.min(lo, s.area[1], ...s.boxes.map((b) => b[3]));
    hi = Math.max(hi, s.area[4], ...s.boxes.map((b) => b[6]));
  }
  return { lo, hi, anchorMin: -64 - lo, anchorMax: 319 - hi };
}
