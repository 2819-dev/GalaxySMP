// The pixel worlds behind the Galaxy Wrapped slides: a starry night, green hills by day, a cave, the Nether, the End and the sea.
// Each one is drawn with plain squares (fillRect), a few hundred per frame, and everything snaps to a grid of "pixels" (o.u wide).
// A scene is called as scene(g, o) with o = { W, H, t (seconds), beat (0..1, pulses with the music), a (fade 0..1), u, boost, cur (3 theme colours) }.
import { tex, sprite, rng } from "/js/wrapped-mc.js";

const memo = new Map();
const lay = (key, make) => { if (!memo.has(key)) { if (memo.size > 60) memo.clear(); memo.set(key, make()); } return memo.get(key); };
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mixc = (a, b, k) => { const x = hex(a), y = hex(b); return `rgb(${Math.round(x[0] + (y[0] - x[0]) * k)},${Math.round(x[1] + (y[1] - x[1]) * k)},${Math.round(x[2] + (y[2] - x[2]) * k)})`; };
const sn = (v, u) => Math.round(v / u) * u;

// a sky whose colours change in steps (like old pixel games) instead of a smooth fade
function bands(g, o, stops, from = 0, to = o.H) {
  const n = Math.max(8, Math.round((to - from) / (o.u * 3))), bh = Math.ceil((to - from) / n);
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * (stops.length - 1), i0 = Math.min(stops.length - 2, Math.floor(s));
    g.fillStyle = mixc(stops[i0], stops[i0 + 1], s - i0);
    g.fillRect(0, from + i * bh, o.W, bh + 1);
  }
}
// square stars that twinkle; the big ones are little plus signs
function stars(g, o, n, seed, { top = 0.62, tint = null } = {}) {
  const S = lay(`st:${seed}:${n}:${o.W}:${o.H}`, () => { const r = rng(seed); return Array.from({ length: n }, () => ({ x: r() * o.W, y: r() * o.H * top, big: r() < 0.14, ph: r() * 6.3, sp: 0.8 + r() * 2 })); });
  const s0 = Math.max(2, Math.round(o.u / 2.2));
  for (const s of S) {
    const tw = Math.sin(o.t * s.sp + s.ph);
    if (tw < -0.6) continue;
    g.globalAlpha = o.a * Math.min(1, 0.4 + 0.5 * ((tw + 1) / 2) + o.beat * 0.25);
    g.fillStyle = s.big && tint ? tint : "#fff";
    const x = sn(s.x, s0), y = sn(s.y, s0);
    g.fillRect(x, y, s0, s0);
    if (s.big) { g.fillRect(x - s0, y, s0, s0); g.fillRect(x + s0, y, s0, s0); g.fillRect(x, y - s0, s0, s0); g.fillRect(x, y + s0, s0, s0); }
  }
  g.globalAlpha = o.a;
}
// blocky clouds that drift sideways
function clouds(g, o, color, { rows = 3, y0 = 0.08, y1 = 0.42, speed = 7, seed = 4 } = {}) {
  const u = o.u, C = lay(`cl:${seed}:${rows}:${o.W}:${o.H}:${u}`, () => { const r = rng(seed); return Array.from({ length: rows }, (_, i) => ({ y: sn((y0 + (y1 - y0) * (i / rows + r() * 0.12)) * o.H, u), w: 6 + Math.floor(r() * 5), x: r() * o.W, v: speed * (0.6 + r() * 0.8) })); });
  g.fillStyle = color;
  for (const c of C) {
    const w = c.w * u, span = o.W + w + u * 8, x = sn(((c.x + o.t * c.v * (1 + o.boost * 3)) % span) - w, u);
    g.fillRect(x + u * 2, c.y - u, w - u * 4, u); g.fillRect(x, c.y, w, u); g.fillRect(x + u, c.y + u, w - u * 2, u);
  }
}
// a row of hills made of grass, dirt and stone columns, with a few trees (and flowers)
function hills(g, o, { base, amp, seed, grass, dirt, dirt2, stone, trees = 0, leaf = "#2f7d32", leaf2 = "#256a2a", trunk = "#6b4a2a", flowers = false, f = [1.1, 2.3] }) {
  const u = o.u, cols = Math.ceil(o.W / u) + 1;
  const L = lay(`h:${seed}:${o.W}:${o.H}:${u}:${base}:${amp}:${trees}`, () => {
    const r = rng(seed), p1 = r() * 6.3, p2 = r() * 6.3, p3 = r() * 6.3, tops = [];
    for (let i = 0; i < cols; i++) {
      const x = i / cols, v = Math.sin(x * f[0] * 6.283 + p1) * 0.6 + Math.sin(x * f[1] * 6.283 + p2) * 0.3 + Math.sin(x * 5.1 * 6.283 + p3) * 0.1;
      tops.push(sn(o.H * base - v * o.H * amp, u));
    }
    const tr = [], fl = [];
    for (let k = 0, i = 4 + Math.floor(r() * 4); k < trees && i < cols - 4; k++, i += 9 + Math.floor(r() * 10)) tr.push(i);
    if (flowers) for (let i = 2; i < cols; i += 3 + Math.floor(r() * 5)) fl.push([i, r() < 0.5 ? "#e04a4a" : "#f2d33c"]);
    return { tops, tr, fl };
  });
  for (let i = 0; i < cols; i++) {
    const top = L.tops[i], x = i * u;
    g.fillStyle = grass; g.fillRect(x, top, u, u);
    g.fillStyle = (i * 7) % 3 ? dirt : dirt2; g.fillRect(x, top + u, u, u * 2);
    g.fillStyle = stone; g.fillRect(x, top + u * 3, u, o.H - top - u * 3);
  }
  for (const [i, col] of L.fl) { g.fillStyle = col; g.fillRect(i * u, L.tops[i] - u, u, u); }
  for (const i of L.tr) {
    const top = L.tops[i], x = i * u;
    g.fillStyle = trunk; g.fillRect(x, top - u * 4, u, u * 4);
    g.fillStyle = leaf; g.fillRect(x - u * 2, top - u * 8, u * 5, u * 4);
    g.fillStyle = leaf2; g.fillRect(x - u * 2, top - u * 5, u * 5, u);
    g.fillStyle = leaf; g.fillRect(x - u, top - u * 10, u * 3, u * 2);
  }
}
// fill a rectangle with a block texture, tile after tile
function tiles(g, cv, x, y, w, h, ts) {
  for (let ty = y; ty < y + h; ty += ts) for (let tx = x; tx < x + w; tx += ts) {
    const dw = Math.min(ts, x + w - tx), dh = Math.min(ts, y + h - ty);
    g.drawImage(cv, 0, 0, (16 * dw) / ts, (16 * dh) / ts, tx, ty, dw, dh);
  }
}
const picture = (g, name, x, y, size) => { g.imageSmoothingEnabled = false; g.drawImage(sprite(name), Math.round(x), Math.round(y), size, size); };

export const PIXEL = {
  // a starry night over dark hills
  night(g, o) {
    const u = o.u;
    bands(g, o, ["#060a22", "#15174a", "#32286f"]);
    stars(g, o, 80, 11, { tint: o.cur[2] && `rgb(${o.cur[2].map((v) => Math.round(v + (255 - v) * 0.4)).join(",")})` });
    picture(g, "moon", o.W * 0.74, o.H * 0.1 + Math.sin(o.t * 0.4) * u, u * 12);
    clouds(g, o, "rgba(140,130,210,.28)", { rows: 3, y0: 0.14, y1: 0.4, seed: 5 });
    hills(g, o, { base: 0.82, amp: 0.05, seed: 21, grass: "#1f3f4a", dirt: "#1b2a3a", dirt2: "#17243a", stone: "#121a2e", f: [0.8, 1.9] });
    hills(g, o, { base: 0.9, amp: 0.045, seed: 33, grass: "#2f7a3a", dirt: "#4b3320", dirt2: "#413020", stone: "#2c2c38", trees: 4, leaf: "#1f5a2a", leaf2: "#194a22", trunk: "#3d2a18", f: [1.3, 2.7] });
  },
  // green hills in the sun
  hills(g, o) {
    const u = o.u;
    bands(g, o, ["#5fb0f5", "#9ad2ff", "#d6efff"]);
    picture(g, "sun", o.W * 0.12, o.H * 0.09 + Math.sin(o.t * 0.5) * u * 0.6, u * 12);
    clouds(g, o, "rgba(255,255,255,.9)", { rows: 4, y0: 0.1, y1: 0.45, speed: 9, seed: 8 });
    hills(g, o, { base: 0.78, amp: 0.05, seed: 41, grass: "#74c25a", dirt: "#8a6a44", dirt2: "#7d5f3c", stone: "#808089", f: [0.9, 2.1], leaf: "#3f9a3a", leaf2: "#348a32", trees: 2 });
    hills(g, o, { base: 0.88, amp: 0.045, seed: 53, grass: "#5fb04a", dirt: "#8a5d3a", dirt2: "#7a4f30", stone: "#7b7b84", trees: 4, flowers: true, f: [1.4, 2.8] });
  },
  // underground: stone, glittering ore and torches
  cave(g, o) {
    const u = o.u, ts = 16 * Math.max(2, Math.round(u / 2));
    g.fillStyle = "#0b0912"; g.fillRect(0, 0, o.W, o.H);
    tiles(g, tex("stone"), 0, 0, o.W, o.H, ts);
    g.fillStyle = "rgba(6,4,14,.76)"; g.fillRect(0, 0, o.W, o.H);
    const cols = Math.ceil(o.W / ts), rows = Math.ceil(o.H / ts);
    const C = lay(`cave:${o.W}:${o.H}:${ts}`, () => {
      const r = rng(7), names = ["diamond_ore", "gold_ore", "emerald_ore", "redstone_ore", "coal_ore", "lapis_ore", "diamond_ore", "gold_ore"];
      const ores = names.map((n) => ({ n, c: Math.floor(r() * cols), r: Math.floor(r() * rows) }));
      const tor = [{ c: 1 + Math.floor(r() * (cols - 3)), r: Math.floor(rows * 0.2) }, { c: 1 + Math.floor(r() * (cols - 3)), r: Math.floor(rows * 0.62) }];
      const drip = Array.from({ length: Math.ceil(o.W / u) }, () => (r() < 0.3 ? 1 + Math.floor(r() * 4) : 0));
      return { ores, tor, drip };
    });
    for (const k of C.ores) { g.drawImage(tex(k.n), k.c * ts, k.r * ts, ts, ts); g.fillStyle = "rgba(6,4,14,.4)"; g.fillRect(k.c * ts, k.r * ts, ts, ts); }
    // stalactites hanging from the top
    g.fillStyle = "#26232f";
    C.drip.forEach((n, i) => { for (let j = 0; j < n; j++) g.fillRect(i * u, j * u, u, u); });
    for (const [n, k] of C.tor.entries()) {
      const flick = 0.75 + 0.25 * Math.sin(o.t * (9 + n * 3) + n) * Math.sin(o.t * 5.3 + n * 2) + o.beat * 0.2, cx = k.c * ts + ts / 2, cy = k.r * ts + ts / 2;
      for (let i = 5; i >= 1; i--) { g.fillStyle = `rgba(255,150,40,${0.045 * flick})`; const rr = i * ts * 0.95; g.fillRect(sn(cx - rr, u), sn(cy - rr, u), sn(rr * 2, u), sn(rr * 2, u)); }
      picture(g, "torch", k.c * ts, k.r * ts, ts);
    }
  },
  // the Nether: red rock, hanging glowstone, a lava sea and rising embers
  nether(g, o) {
    const u = o.u, ts = 16 * Math.max(2, Math.round(u / 2));
    bands(g, o, ["#180303", "#4a0c0a", "#a22e0e"]);
    const y0 = sn(o.H * 0.5, ts);
    tiles(g, tex("netherrack"), 0, y0, o.W, o.H - y0, ts);
    g.fillStyle = "rgba(24,2,2,.5)"; g.fillRect(0, y0, o.W, o.H - y0);
    const C = lay(`nth:${o.W}:${o.H}:${ts}`, () => {
      const r = rng(19), cols = Math.ceil(o.W / ts);
      return { glow: Array.from({ length: 3 }, () => ({ c: Math.floor(r() * cols), n: 2 + Math.floor(r() * 3) })), em: Array.from({ length: 36 }, () => ({ x: r() * o.W, v: 22 + r() * 40, ph: r() * 6.3, s: r() < 0.3 ? 2 : 1, y: r() * o.H })) };
    });
    // lava along the bottom
    const ly = sn(o.H * 0.84, ts), off = (o.t * 16) % ts;
    g.save(); g.beginPath(); g.rect(0, ly, o.W, o.H - ly); g.clip();
    for (let tx = -ts; tx < o.W + ts; tx += ts) for (let ty = ly; ty < o.H; ty += ts) g.drawImage(tex("lava"), tx - off, ty, ts, ts);
    g.fillStyle = `rgba(255,214,110,${0.1 + 0.07 * Math.sin(o.t * 2.1) + o.beat * 0.12})`; g.fillRect(0, ly, o.W, o.H - ly);
    g.restore();
    g.fillStyle = "rgba(255,170,60,.35)"; g.fillRect(0, ly - u, o.W, u);
    for (const k of C.glow) {
      for (let j = 0; j < k.n; j++) g.drawImage(tex("glow"), k.c * ts, j * ts, ts, ts);
      for (let i = 3; i >= 1; i--) { g.fillStyle = `rgba(255,214,110,${0.025 + o.beat * 0.015})`; const rr = i * ts * 0.75; g.fillRect(sn(k.c * ts + ts / 2 - rr, u), sn(k.n * ts - rr, u), sn(rr * 2, u), sn(rr * 2, u)); }
    }
    for (const e of C.em) {
      const y = o.H - ((e.y + o.t * e.v * (1 + o.boost * 2)) % (o.H + 20)), x = e.x + Math.sin(o.t * 0.8 + e.ph) * u * 2;
      g.fillStyle = e.s === 2 ? "#ffd45a" : "#ff8a1f"; g.globalAlpha = o.a * (0.5 + 0.5 * Math.sin(o.t * 3 + e.ph));
      g.fillRect(sn(x, u / 2), sn(y, u / 2), (u / 2) * e.s, (u / 2) * e.s);
    }
    g.globalAlpha = o.a;
  },
  // the End: black sky, obsidian pillars with glowing crystals, a floating island
  end(g, o) {
    const u = o.u, ts = u * 4;
    bands(g, o, ["#04010b", "#10032a", "#2a0b52"]);
    stars(g, o, 110, 17, { top: 0.78, tint: "#d9b3ff" });
    const C = lay(`end:${o.W}:${o.H}:${u}`, () => {
      const r = rng(23), cols = Math.ceil(o.W / u), tops = [];
      const p1 = r() * 6.3;
      for (let i = 0; i < cols; i++) { const x = i / cols, mid = 1 - Math.abs(x - 0.5) * 2; tops.push(sn(o.H * 0.86 + (1 - Math.min(1, mid * 2.2)) * o.H * 0.1 + Math.sin(x * 14 + p1) * u, u)); }
      const path = new Path2D();
      tops.forEach((t, i) => path.rect(i * u, t, u, o.H - t));
      const pil = [[0.07, 0.3], [0.93, 0.34], [0.76, 0.17]].map(([x, h]) => ({ x: sn(x * o.W, ts) - ts, h: sn(h * o.H, ts) }));
      const mote = Array.from({ length: 34 }, () => ({ x: r() * o.W, y: r() * o.H, v: 6 + r() * 14, ph: r() * 6.3 }));
      return { path, pil, mote };
    });
    for (const p of C.pil) {
      const top = o.H * 0.86 - p.h;
      g.save(); g.beginPath(); g.rect(p.x, top, ts * 2, p.h + u * 6); g.clip();
      tiles(g, tex("obsidian"), p.x, top, ts * 2, p.h + u * 6, ts);
      g.restore();
      const bob = Math.sin(o.t * 1.6 + p.x) * u * 0.7, cx = p.x + ts, cy = top - ts * 1.1 + bob;
      for (let i = 4; i >= 1; i--) { g.fillStyle = `rgba(255,79,216,${0.05 + o.beat * 0.03})`; const rr = i * ts * 0.55; g.fillRect(sn(cx - rr, u), sn(cy - rr, u), sn(rr * 2, u), sn(rr * 2, u)); }
      g.fillStyle = "#ff4fd8"; g.fillRect(sn(cx - ts * 0.5, u), sn(cy - ts * 0.5, u), ts, ts);
      g.fillStyle = "#ffd6f6"; g.fillRect(sn(cx - ts * 0.25, u), sn(cy - ts * 0.25, u), ts / 2, ts / 2);
    }
    g.save(); g.clip(C.path);
    tiles(g, tex("endstone"), 0, o.H * 0.8, o.W, o.H * 0.25, ts);
    g.fillStyle = "rgba(20,8,40,.35)"; g.fillRect(0, o.H * 0.8, o.W, o.H * 0.25);
    g.restore();
    g.fillStyle = o.cur[2] ? `rgb(${o.cur[2].join(",")})` : "#c58bff";
    for (const m of C.mote) {
      g.globalAlpha = o.a * (0.3 + 0.5 * Math.sin(o.t * 1.4 + m.ph) ** 2);
      g.fillRect(sn(m.x + Math.sin(o.t * 0.5 + m.ph) * u * 3, u / 2), sn(o.H - ((m.y + o.t * m.v) % o.H), u / 2), u / 2, u / 2);
    }
    g.globalAlpha = o.a;
  },
  // the sea: waves on top, light rays, fish swimming by and sand below
  ocean(g, o) {
    const u = o.u, wl = sn(o.H * 0.5, u);
    bands(g, o, ["#4aa3f0", "#8ccdfb", "#cdeaff"], 0, wl + u);
    picture(g, "sun", o.W * 0.68, o.H * 0.07, u * 12);
    clouds(g, o, "rgba(255,255,255,.85)", { rows: 3, y0: 0.07, y1: 0.3, speed: 6, seed: 12 });
    const cols = Math.ceil(o.W / u);
    const C = lay(`oc:${o.W}:${o.H}:${u}`, () => {
      const r = rng(31);
      return { fish: Array.from({ length: 7 }, (_, i) => ({ y: wl + u * 6 + r() * (o.H * 0.38), x: r() * o.W, v: (10 + r() * 22) * (i % 2 ? 1 : -1), col: ["#ff9f43", "#ffd45a", "#ff6b81", "#7bed9f", "#ced6e0"][i % 5] })), bub: Array.from({ length: 18 }, () => ({ x: r() * o.W, y: r() * o.H, v: 14 + r() * 20, ph: r() * 6.3 })) };
    });
    // the water, with a wavy top edge
    for (let i = 0; i < cols; i++) {
      const wy = wl + sn(Math.sin(i * 0.33 + o.t * 1.5) * 0.6 * u + Math.sin(i * 0.11 - o.t * 0.9) * 0.9 * u, u);
      g.fillStyle = "#6fc0ff"; g.fillRect(i * u, wy, u, u);
      g.fillStyle = "#2b7be0"; g.fillRect(i * u, wy + u, u, o.H - wy - u);
    }
    bands(g, o, ["#2b7be0", "#1a4fb0", "#0a2260"], wl + u * 3, o.H);
    // light shafts
    for (let k = 0; k < 5; k++) {
      const x = sn(((k + 0.5) / 5) * o.W + Math.sin(o.t * 0.4 + k) * u * 4, u);
      g.fillStyle = "rgba(255,255,255,.06)"; g.fillRect(x, wl + u * 2, u * 3, o.H * 0.5); g.fillRect(x + u * 3, wl + u * 2, u, o.H * 0.5);
    }
    for (const f of C.fish) {
      const span = o.W + u * 10, x = ((f.x + o.t * f.v) % span + span) % span - u * 5, dir = f.v > 0 ? 1 : -1, y = sn(f.y + Math.sin(o.t * 1.3 + f.x) * u, u);
      g.save(); g.translate(sn(x, u), y); if (dir < 0) g.scale(-1, 1);
      g.fillStyle = f.col; g.fillRect(u, u, u * 4, u * 2); g.fillRect(u * 2, 0, u * 2, u); g.fillRect(0, 0, u, u); g.fillRect(0, u * 2, u, u);
      g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(u, u * 2, u * 4, u / 2); g.fillStyle = "#101626"; g.fillRect(u * 4, u, u / 1.5, u / 1.5);
      g.restore();
    }
    g.fillStyle = "rgba(220,240,255,.55)";
    for (const b of C.bub) { const y = o.H - ((b.y + o.t * b.v) % (o.H - wl)); if (y > wl + u) g.fillRect(sn(b.x + Math.sin(o.t + b.ph) * u, u / 2), sn(y, u / 2), u / 2, u / 2); }
    // sand and gravel on the sea floor
    const fy = sn(o.H * 0.93, u);
    g.fillStyle = "#d8c27a"; g.fillRect(0, fy, o.W, o.H - fy);
    const r2 = rng(5);
    for (let i = 0; i < cols; i++) { g.fillStyle = r2() < 0.3 ? "#c4ad63" : "#e6d390"; g.fillRect(i * u, fy, u, u); }
  },
};
