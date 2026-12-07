// Pixel art for Galaxy Wrapped. Everything is drawn in code at 16x16 and shown big with crisp pixels (nothing is downloaded):
// block textures, little item pictures, isometric blocks with cracks (for "mine it"), and a chest.
// All the pictures are our own simple drawings in the spirit of the game, not copies of the game's files.

const cache = new Map();
export const rng = (seed) => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
const mk = (w = 16, h = 16) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const px = (g, x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; g.fillStyle = c; g.fillRect(x | 0, y | 0, 1, 1); };
const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const mix = (a, b, t) => {
  const p = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(a), [r2, g2, b2] = p(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
};
function line(g, x0, y0, x1, y1, c) {
  x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    px(g, x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
function disc(g, cx, cy, r, c) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) px(g, x, y, c);
}
// a dark 1-pixel edge around everything drawn (so little pictures stand out on any background)
function outline(cv, ink = "#150c2c") {
  const g = cv.getContext("2d"), d = g.getImageData(0, 0, cv.width, cv.height), o = new Uint8ClampedArray(d.data);
  const rgb = [parseInt(ink.slice(1, 3), 16), parseInt(ink.slice(3, 5), 16), parseInt(ink.slice(5, 7), 16)];
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
    const i = (y * cv.width + x) * 4;
    if (d.data[i + 3]) continue;
    let near = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < cv.width && ny < cv.height && d.data[(ny * cv.width + nx) * 4 + 3]) near = true;
    }
    if (near) { o[i] = rgb[0]; o[i + 1] = rgb[1]; o[i + 2] = rgb[2]; o[i + 3] = 255; }
  }
  g.putImageData(new ImageData(o, cv.width, cv.height), 0, 0);
}

// ---------------------------------------------------------------- block textures
// a speckled surface: each pixel picks one of the colours (weights make some rarer)
function speckle(seed, colors, weights) {
  const cv = mk(), g = cv.getContext("2d"), r = rng(seed), total = weights.reduce((a, b) => a + b, 0);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let t = r() * total, k = 0;
    while (t > weights[k]) { t -= weights[k]; k++; }
    px(g, x, y, colors[k]);
  }
  return cv;
}
const STONE = ["#8a8a92", "#7b7b84", "#6d6d76", "#9b9ba3"], DIRT = ["#8a5d3a", "#7a4f30", "#6a4328", "#9a6a44"];
function ore(seed, col, hi) {
  const cv = speckle(seed, STONE, [5, 4, 3, 2]), g = cv.getContext("2d"), r = rng(seed * 7 + 3);
  for (let n = 0; n < 6; n++) {                                     // little clusters of ore
    const cx = 1 + Math.floor(r() * 13), cy = 1 + Math.floor(r() * 13);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (r() < 0.8) px(g, cx + dx, cy + dy, r() < 0.3 ? hi : col);
  }
  return cv;
}
function planks() {
  const cv = mk(), g = cv.getContext("2d"), r = rng(11);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(g, x, y, ["#b88a4f", "#ad7f46", "#c4985c"][Math.floor(r() * 3)]);
  for (const y of [3, 7, 11, 15]) rect(g, 0, y, 16, 1, "#7b5630");
  for (const [x, y] of [[5, 0], [11, 4], [3, 8], [9, 12]]) rect(g, x, y, 1, 3, "#7b5630");
  return cv;
}
function bricks() {
  const cv = mk(), g = cv.getContext("2d"), r = rng(5);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(g, x, y, ["#a2492f", "#94402a", "#b0553a"][Math.floor(r() * 3)]);
  for (const y of [0, 4, 8, 12]) rect(g, 0, y + 3, 16, 1, "#c9c2bd");
  for (let row = 0; row < 4; row++) for (const x of row % 2 ? [3, 11] : [7, 15]) rect(g, x, row * 4, 1, 3, "#c9c2bd");
  return cv;
}
function obsidian() {
  const cv = speckle(21, ["#140d26", "#1c1236", "#0d0818", "#2a1a4d"], [5, 4, 3, 1]), g = cv.getContext("2d");
  for (const [x, y] of [[3, 3], [4, 3], [10, 6], [11, 6], [6, 11], [7, 11], [12, 12]]) px(g, x, y, "#4a2c86");
  return cv;
}
function lava() {
  const cv = speckle(31, ["#ff8a1f", "#ffb12e", "#ff6a10", "#ffd45a"], [4, 3, 3, 2]);
  return cv;
}
const TEX = {
  stone: () => speckle(1, STONE, [5, 4, 3, 2]),
  dirt: () => speckle(2, DIRT, [5, 4, 3, 2]),
  grass_top: () => speckle(3, ["#5fb04a", "#55a243", "#6bc152", "#4c9439"], [5, 4, 3, 2]),
  grass_side: () => {
    const cv = TEX.dirt(), g = cv.getContext("2d"), r = rng(9);
    for (let x = 0; x < 16; x++) { const h = 3 + Math.floor(r() * 3); for (let y = 0; y < h; y++) px(g, x, y, ["#5fb04a", "#55a243", "#6bc152"][Math.floor(r() * 3)]); }
    return cv;
  },
  diamond_ore: () => ore(41, "#4de8e0", "#d6fffb"),
  gold_ore: () => ore(42, "#f6cf3c", "#fff2a0"),
  emerald_ore: () => ore(43, "#2fdc64", "#c2ffd2"),
  redstone_ore: () => ore(44, "#e0302b", "#ff8a80"),
  coal_ore: () => ore(45, "#26262e", "#4a4a56"),
  lapis_ore: () => ore(46, "#2d56d6", "#8fb0ff"),
  gold_block: () => speckle(51, ["#f7d23e", "#ffe27a", "#e0b020", "#fff0a8"], [5, 3, 3, 1]),
  planks, bricks, obsidian, lava,
  netherrack: () => speckle(61, ["#7a2c2c", "#6a2323", "#8a3636", "#5a1c1c"], [5, 4, 3, 2]),
  endstone: () => speckle(62, ["#e4e1a4", "#d6d296", "#efecb8", "#c9c586"], [5, 4, 3, 2]),
  bedrock: () => speckle(63, ["#3a3a40", "#2a2a30", "#4a4a52", "#1e1e24"], [5, 4, 3, 3]),
  glow: () => speckle(64, ["#ffe08a", "#ffd25a", "#fff0b8", "#e8b04a"], [5, 4, 3, 2]),
};
export function tex(name) {
  if (!cache.has("t:" + name)) cache.set("t:" + name, (TEX[name] || TEX.stone)());
  return cache.get("t:" + name);
}
// which texture goes on the top and sides of each block
const BLOCKS = {
  grass: ["grass_top", "grass_side"], dirt: ["dirt", "dirt"], stone: ["stone", "stone"], planks: ["planks", "planks"], bricks: ["bricks", "bricks"],
  diamond: ["diamond_ore", "diamond_ore"], gold: ["gold_ore", "gold_ore"], emerald: ["emerald_ore", "emerald_ore"], redstone: ["redstone_ore", "redstone_ore"],
  coal: ["coal_ore", "coal_ore"], lapis: ["lapis_ore", "lapis_ore"], goldblock: ["gold_block", "gold_block"], obsidian: ["obsidian", "obsidian"],
  netherrack: ["netherrack", "netherrack"], endstone: ["endstone", "endstone"], lava: ["lava", "lava"], glowstone: ["glow", "glow"], bedrock: ["bedrock", "bedrock"],
};
export const blockColors = (name) => {   // a few typical colours of a block (for the chips that fly off it)
  const t = tex((BLOCKS[name] || BLOCKS.stone)[1]).getContext("2d");
  return [[2, 2], [9, 3], [5, 9], [12, 12], [3, 13], [13, 8]].map(([x, y]) => { const d = t.getImageData(x, y, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; });
};

// ---------------------------------------------------------------- cracks (stage 0 = none, 9 = about to break)
let crackOrder = null;
function cracks() {
  if (crackOrder) return crackOrder;
  const r = rng(77), seen = new Set(), out = [];
  const walk = (x, y, dx, dy, len) => {
    for (let n = 0; n < len; n++) {
      const k = `${x},${y}`;
      if (x < 0 || y < 0 || x > 15 || y > 15) return;
      if (!seen.has(k)) { seen.add(k); out.push([x, y]); }
      if (r() < 0.45) { if (dx) dy = r() < 0.5 ? -1 : 1; else dx = r() < 0.5 ? -1 : 1; }
      x += dx; y += r() < 0.55 ? dy : 0;
      if (r() < 0.1) walk(x, y, -dx || 1, dy || 1, Math.floor(len / 2));
    }
  };
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) walk(7 + (dx > 0), 7 + (dy > 0), dx, dy, 10);
  crackOrder = out;
  return out;
}
function crackTex(stage) {
  const key = "c:" + stage;
  if (cache.has(key)) return cache.get(key);
  const cv = mk(), g = cv.getContext("2d"), all = cracks(), n = Math.min(all.length, Math.round((stage / 9) * all.length));
  g.fillStyle = "rgba(10,6,20,.62)";
  for (let k = 0; k < n; k++) g.fillRect(all[k][0], all[k][1], 1, 1);
  cache.set(key, cv);
  return cv;
}

// ---------------------------------------------------------------- an isometric block (and a flat one)
export function isoBlock(name, W = 160, stage = 0) {
  const [top, side] = BLOCKS[name] || BLOCKS.stone, k = W / 32;
  const cv = mk(W, Math.round(W * 1.0)), g = cv.getContext("2d");
  g.imageSmoothingEnabled = false;
  const ox = W / 2, oy = 0;
  const face = (t, m, shade) => {
    g.save(); g.setTransform(...m);
    g.drawImage(tex(t), 0, 0, 16, 16);
    if (stage > 0) g.drawImage(crackTex(stage), 0, 0, 16, 16);
    if (shade) { g.fillStyle = `rgba(0,0,0,${shade})`; g.fillRect(0, 0, 16, 16); }
    g.restore();
  };
  face(top, [k, k / 2, -k, k / 2, ox, oy], 0);                                    // top: (tx,ty) -> (ox + (tx-ty)k, oy + (tx+ty)k/2)
  face(side, [k, k / 2, 0, k, ox - 16 * k, oy + 8 * k], 0.2);                     // left
  face(side, [k, -k / 2, 0, k, ox, oy + 16 * k], 0.42);                           // right
  return cv;
}
export function flatBlock(name, size = 128, stage = 0) {
  const [, side] = BLOCKS[name] || BLOCKS.stone, cv = mk(size, size), g = cv.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(tex(side), 0, 0, size, size);
  if (stage > 0) g.drawImage(crackTex(stage), 0, 0, size, size);
  return cv;
}

// ---------------------------------------------------------------- little item pictures (16x16)
const GOLD = "#ffd84f", GOLD2 = "#e0a020", WOOD = "#9a6a38", WOOD2 = "#6e4620", IRON = "#d9dee8", IRON2 = "#9aa4ba", DIA = "#5eeaf0", DIA2 = "#26a9c4", RED = "#e8403e", RED2 = "#a82430", INK = "#150c2c";
const SPRITES = {
  pickaxe(g) {
    line(g, 2, 14, 10, 6, WOOD); line(g, 3, 14, 11, 6, WOOD2);
    for (const [x, y] of [[3, 3], [4, 2], [5, 2], [6, 2], [7, 2], [8, 3], [9, 3], [10, 4], [11, 5], [12, 6], [12, 7], [13, 8], [13, 9]]) { px(g, x, y, DIA); px(g, x, y + 1, DIA2); }
    px(g, 5, 2, "#d6fffb"); px(g, 7, 2, "#d6fffb");
  },
  sword(g) {
    line(g, 4, 11, 12, 3, IRON); line(g, 5, 11, 13, 3, IRON2); line(g, 3, 10, 5, 12, IRON2);
    line(g, 4, 9, 7, 12, GOLD2); line(g, 5, 9, 8, 12, GOLD);
    line(g, 3, 14, 6, 11, WOOD); px(g, 2, 15, GOLD2);
    px(g, 11, 4, "#fff");
  },
  bricks(g) { g.drawImage(tex("bricks"), 0, 0); },
  heart(g) {
    for (const [x, y, w] of [[2, 3, 4], [9, 3, 4], [1, 4, 6], [8, 4, 6], [1, 5, 14], [1, 6, 14], [2, 7, 12], [3, 8, 10], [4, 9, 8], [5, 10, 6], [6, 11, 4], [7, 12, 2]]) rect(g, x, y, w, 1, RED);
    rect(g, 2, 4, 2, 2, "#ff9a98"); rect(g, 10, 7, 3, 1, RED2); rect(g, 8, 9, 4, 1, RED2); rect(g, 7, 11, 3, 1, RED2);
  },
  creeper(g) {
    const r = rng(13);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(g, x, y, ["#4ec04a", "#43b043", "#5ad055", "#37993a"][Math.floor(r() * 4)]);
    rect(g, 3, 4, 3, 3, "#0d1a0d"); rect(g, 10, 4, 3, 3, "#0d1a0d"); rect(g, 6, 7, 4, 3, "#0d1a0d");
    rect(g, 5, 9, 2, 4, "#0d1a0d"); rect(g, 9, 9, 2, 4, "#0d1a0d");
  },
  clock(g) {
    disc(g, 8, 8, 7, "#f3d27a"); disc(g, 8, 8, 5.4, "#fff8e6");
    rect(g, 7, 3, 2, 1, "#6e4620"); rect(g, 7, 12, 2, 1, "#6e4620"); rect(g, 3, 7, 1, 2, "#6e4620"); rect(g, 12, 7, 1, 2, "#6e4620");
    line(g, 8, 8, 8, 4, "#2a1a4d"); line(g, 8, 8, 11, 9, "#e8403e");
  },
  star(g) {
    const pts = [[8, 1, 8, 4], [7, 4, 9, 4]];
    for (const [x, y, x2] of [[8, 1, 8], [7, 2, 9], [7, 3, 9], [2, 5, 13], [3, 6, 12], [4, 7, 11], [5, 8, 10], [4, 9, 11], [3, 10, 12], [4, 11, 5], [10, 11, 11], [3, 12, 4], [11, 12, 12]]) rect(g, x, y, x2 - x + 1, 1, GOLD);
    rect(g, 6, 4, 4, 4, GOLD); rect(g, 6, 3, 4, 1, GOLD); rect(g, 7, 9, 2, 2, GOLD); rect(g, 6, 8, 4, 1, GOLD);
    rect(g, 7, 2, 1, 2, "#fff6c8"); rect(g, 5, 5, 2, 1, "#fff6c8"); rect(g, 9, 9, 3, 1, GOLD2); rect(g, 8, 11, 1, 1, GOLD2);
    void pts;
  },
  trophy(g) {
    rect(g, 4, 2, 8, 6, GOLD); rect(g, 5, 8, 6, 2, GOLD); rect(g, 7, 10, 2, 2, GOLD2); rect(g, 4, 12, 8, 2, GOLD2);
    rect(g, 2, 3, 2, 1, GOLD2); rect(g, 2, 4, 1, 3, GOLD2); rect(g, 3, 7, 1, 1, GOLD2); rect(g, 12, 3, 2, 1, GOLD2); rect(g, 13, 4, 1, 3, GOLD2); rect(g, 12, 7, 1, 1, GOLD2);
    rect(g, 5, 3, 2, 4, "#fff2a0"); rect(g, 9, 4, 2, 3, GOLD2);
  },
  coin(g) { disc(g, 8, 8, 7, GOLD2); disc(g, 8, 8, 5.6, GOLD); rect(g, 7, 4, 2, 8, GOLD2); rect(g, 5, 5, 1, 1, "#fff6c8"); rect(g, 6, 4, 1, 1, "#fff6c8"); },
  steve(g) {
    rect(g, 3, 2, 10, 12, "#c58c6a");
    rect(g, 3, 2, 10, 3, "#4a2c18"); rect(g, 3, 5, 2, 2, "#4a2c18"); rect(g, 11, 5, 2, 2, "#4a2c18");
    rect(g, 4, 7, 3, 2, "#fff"); rect(g, 9, 7, 3, 2, "#fff"); rect(g, 5, 7, 2, 2, "#4a5fd0"); rect(g, 9, 7, 2, 2, "#4a5fd0");
    rect(g, 7, 9, 2, 1, "#a8694a"); rect(g, 5, 11, 6, 1, "#7a4a30"); rect(g, 6, 12, 4, 1, "#a8694a");
  },
  flame(g) {
    for (const [x, y, w] of [[7, 1, 2], [6, 3, 3], [5, 5, 5], [4, 7, 7], [3, 9, 9], [3, 11, 9], [4, 13, 7]]) rect(g, x, y, w, 2, "#ff7a1f");
    for (const [x, y, w] of [[6, 6, 3], [5, 8, 5], [5, 10, 5], [6, 12, 3]]) rect(g, x, y, w, 2, GOLD);
    rect(g, 7, 10, 2, 3, "#fff6c8");
  },
  moon(g) {
    disc(g, 8, 8, 7, "#f4f0d8"); rect(g, 4, 9, 2, 2, "#d6cfa8"); rect(g, 6, 12, 2, 1, "#d6cfa8");
    g.save(); g.globalCompositeOperation = "destination-out"; disc(g, 11.5, 6, 5.6, "#000"); g.restore();   // bite out of it: a crescent
  },
  sun(g) {
    disc(g, 8, 8, 4.4, "#ffd84f"); disc(g, 7.4, 7.4, 2.4, "#fff3a8");
    for (const [x, y] of [[7, 0], [7, 14], [0, 7], [14, 7]]) rect(g, x, y, 2, 2, "#ffb12e");
    for (const [x, y] of [[2, 2], [12, 2], [2, 12], [12, 12]]) rect(g, x, y, 2, 2, "#ffc93a");
  },
  paw(g) {
    disc(g, 8, 10, 4, "#d8a06a"); for (const [x, y] of [[3, 6], [6, 3], [10, 3], [13, 6]]) disc(g, x + 0.5, y + 0.5, 1.8, "#d8a06a");
    rect(g, 7, 9, 2, 2, "#8a5a38");
  },
  chat(g) { rect(g, 2, 3, 12, 8, "#f4f6ff"); rect(g, 4, 11, 3, 3, "#f4f6ff"); rect(g, 4, 6, 8, 1, "#6a7cc8"); rect(g, 4, 8, 5, 1, "#6a7cc8"); },
  globe(g) { disc(g, 8, 8, 7, "#3a7bd8"); for (const [x, y, w, h] of [[4, 3, 4, 3], [9, 6, 4, 4], [5, 9, 3, 3]]) rect(g, x, y, w, h, "#4cb04a"); rect(g, 5, 3, 2, 1, "#8adf7a"); },
  xp(g) { disc(g, 8, 8, 6, "#6dd34a"); disc(g, 7, 7, 3.2, "#b8f56a"); px(g, 5, 5, "#f4ffd0"); },
  chest(g) {
    rect(g, 1, 4, 14, 10, "#a8682a"); rect(g, 1, 4, 14, 4, "#b87832"); rect(g, 1, 8, 14, 1, "#6e3e14");
    rect(g, 1, 4, 14, 1, "#d09448"); rect(g, 1, 13, 14, 1, "#6e3e14"); rect(g, 1, 4, 1, 10, "#6e3e14"); rect(g, 14, 4, 1, 10, "#6e3e14");
    rect(g, 7, 7, 2, 3, "#d8dde8"); rect(g, 7, 7, 2, 1, "#fff"); rect(g, 7, 9, 2, 1, "#8a94ad");
  },
  chestopen(g) {
    rect(g, 1, 8, 14, 6, "#a8682a"); rect(g, 1, 8, 1, 6, "#6e3e14"); rect(g, 14, 8, 1, 6, "#6e3e14"); rect(g, 1, 13, 14, 1, "#6e3e14");
    rect(g, 2, 8, 12, 2, "#2a1408"); rect(g, 2, 10, 12, 1, "#8a5420");
    rect(g, 1, 1, 14, 5, "#b87832"); rect(g, 1, 1, 14, 1, "#d09448"); rect(g, 1, 1, 1, 5, "#6e3e14"); rect(g, 14, 1, 1, 5, "#6e3e14"); rect(g, 1, 5, 14, 1, "#6e3e14");
  },
  table(g) {
    rect(g, 1, 1, 14, 6, "#c98a45"); rect(g, 1, 1, 14, 1, "#e6b070");                       // the top: planks with a grid of 3 x 3
    for (const x of [5, 10]) rect(g, x, 1, 1, 6, "#6e3e14");
    for (const y of [3, 5]) rect(g, 1, y, 14, 1, "#6e3e14");
    rect(g, 1, 7, 14, 8, "#a8682a"); rect(g, 1, 7, 14, 1, "#6e3e14"); rect(g, 1, 14, 14, 1, "#6e3e14");   // the front
    rect(g, 3, 9, 1, 4, "#6e4620"); rect(g, 2, 9, 3, 1, "#c9ced8");                          // a hammer
    rect(g, 8, 9, 5, 1, "#c9ced8"); rect(g, 8, 10, 5, 1, "#9aa4ba"); rect(g, 12, 11, 1, 3, "#6e4620");   // a saw
  },
  bed(g) { rect(g, 1, 6, 14, 6, "#b8302c"); rect(g, 1, 6, 5, 6, "#f4f6ff"); rect(g, 1, 12, 2, 2, WOOD2); rect(g, 13, 12, 2, 2, WOOD2); rect(g, 6, 6, 1, 6, "#8a2020"); },
  torch(g) { rect(g, 7, 6, 2, 9, WOOD); rect(g, 7, 6, 1, 9, "#b8884a"); rect(g, 6, 2, 4, 4, "#ff7a1f"); rect(g, 7, 1, 2, 2, GOLD); rect(g, 7, 3, 2, 2, "#fff6c8"); },
  diamond(g) { for (const [x, y, w] of [[5, 2, 6], [3, 4, 10], [2, 6, 12], [4, 8, 8], [6, 10, 4], [7, 12, 2]]) rect(g, x, y, w, 2, DIA); rect(g, 4, 4, 3, 2, "#d6fffb"); rect(g, 7, 8, 4, 2, DIA2); rect(g, 9, 5, 3, 2, DIA2); },
  emerald(g) { for (const [x, y, w] of [[5, 2, 6], [3, 4, 10], [3, 6, 10], [4, 8, 8], [6, 10, 4]]) rect(g, x, y, w, 2, "#2fdc64"); rect(g, 4, 4, 3, 2, "#c2ffd2"); rect(g, 9, 6, 3, 3, "#1c9a48"); },
  arrow(g) { line(g, 2, 13, 13, 2, WOOD); px(g, 14, 1, IRON); rect(g, 12, 1, 3, 1, IRON); rect(g, 14, 1, 1, 3, IRON); line(g, 2, 11, 4, 13, "#e8403e"); line(g, 1, 12, 3, 14, "#f4f6ff"); },
  book(g) { rect(g, 2, 2, 12, 12, "#7a2c2c"); rect(g, 3, 2, 10, 12, "#a84040"); rect(g, 4, 4, 8, 2, "#ffd84f"); rect(g, 4, 8, 6, 1, "#f4e8c8"); rect(g, 4, 10, 6, 1, "#f4e8c8"); },
  bone(g) { line(g, 3, 13, 12, 4, "#f4f0e0"); line(g, 4, 13, 13, 4, "#d8d2c0"); for (const [x, y] of [[2, 12], [3, 14], [12, 3], [13, 5]]) rect(g, x, y, 2, 2, "#f4f0e0"); },
};
const NO_OUTLINE = new Set(["bricks", "creeper", "sun", "moon"]);
export function sprite(name) {
  if (!cache.has("s:" + name)) {
    const cv = mk(), g = cv.getContext("2d");
    (SPRITES[name] || SPRITES.star)(g);
    if (!NO_OUTLINE.has(name)) outline(cv);
    cache.set("s:" + name, cv);
  }
  return cache.get("s:" + name);
}
export const hasSprite = (name) => name in SPRITES;

// ---------------------------------------------------------------- DOM helpers
// an <canvas> element that shows a picture with crisp pixels at the given size
export function pic(source, size = 32, cls = "") {
  const cv = document.createElement("canvas");
  cv.width = source.width; cv.height = source.height;
  cv.getContext("2d").drawImage(source, 0, 0);
  cv.className = `mc-pic ${cls}`.trim();
  cv.style.width = `${size}px`; cv.style.height = `${Math.round((size * source.height) / source.width)}px`;
  cv.setAttribute("aria-hidden", "true");
  return cv;
}
export const spriteEl = (name, size = 32, cls = "") => pic(sprite(name), size, cls);
export const blockEl = (name, size = 64, cls = "") => pic(isoBlock(name, 96), size, cls);
