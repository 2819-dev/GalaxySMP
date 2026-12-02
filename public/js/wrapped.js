// Galaxy Wrapped: a Spotify-style story of your time on GalaxySMP. Full-screen slides that play by themselves
// (tap the right side for next, the left side for back, hold to pause), with music made right in the browser,
// a few slides about the whole server, and a share card at the end. All text goes in with textContent.
import { iconEl, toast } from "/js/site.js";
import { h, getJson, postJson } from "/js/dialog.js";
import { Music } from "/js/wrapped-music.js";

const root = document.getElementById("wr-root");
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const usd = (c) => {
  const d = Math.abs(Number(c) / 100);
  for (const [s, u] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (d >= s) return `$${(d / s).toFixed(d / s >= 100 ? 0 : 1).replace(/\.0$/, "")}${u}`;
  return `$${d.toFixed(d % 1 ? 2 : 0)}`;
};
const PARTS = {
  morning: ["sun", "Morning player", "You started your days on GalaxySMP."],
  afternoon: ["sun", "Afternoon player", "After school or work, you logged in."],
  evening: ["moon", "Evening player", "Your evenings belonged to GalaxySMP."],
  night: ["moon", "Night Owl", "When everyone else was asleep, you were playing."],
};
// "More than 87% of players" (or "More than anyone else!" when they're the top)
const beat = (pct) => (pct >= 100 ? "More than anyone else!" : `More than ${pct}% of players`);
const longDay = (s) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" });
let muted = false;
try { muted = localStorage.getItem("wr-muted") === "1"; } catch { /* private mode */ }
// People who asked their device for less motion get the same story without the moving parts.
const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const reduced = () => Boolean(reducedQuery?.matches);
const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lighten = (hex, k) => `rgb(${hexRgb(hex).map((v) => Math.round(v + (255 - v) * k)).join(",")})`;

// ===================================================================
// Slides
// ===================================================================
const THEMES = [
  ["#240a52", "#ff2d95", "#27e6ff", "#ffe14a"], ["#06224d", "#2f8bff", "#2cff9a", "#d6ff4a"], ["#3a0b16", "#ff6a1f", "#ffcf3d", "#ff3d8b"],
  ["#052d29", "#19f0b4", "#3d7bff", "#e0ff4f"], ["#2a0847", "#9a4dff", "#ff4fa3", "#4ff3ff"], ["#3a1d05", "#ffb21f", "#ff3d5a", "#fff08a"],
  ["#081a40", "#3d8dff", "#c25bff", "#5bffe0"], ["#0b3012", "#6dff3a", "#19f0e6", "#fff36a"],
];
// the moving picture behind each palette
const SCENES = ["warp", "aurora", "rays", "waves", "grid", "aurora", "warp", "rays"];

// ===================================================================
// Effects: a twinkling night sky that pulses with the music, shooting stars and confetti (all on <canvas>).
// With "reduce motion" the sky is drawn once and nothing moves.
// ===================================================================
function makeFx(skyCv, fxCv, bgEl, still) {
  const sk = skyCv.getContext("2d"), fc = fxCv.getContext("2d");
  const stars = [], dust = [], bits = [], streaks = [], warpP = [], timers = new Set();
  let W = 0, H = 0, dpr = 1, raf = 0, last = 0, t = 0, beat = 0, boost = 0, lastPulse = -1, nextStreak = 2.5, stopped = false, dirty = false, seeded = false;
  let cur = [[255, 255, 255], [255, 255, 255], [255, 255, 255]], tgt = cur;
  let scenes = [{ name: "stars", a: 1 }];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const WHITE = [255, 255, 255];
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
  // a four-pointed sparkle
  const spark = (g, x, y, r) => {
    g.beginPath(); g.moveTo(x, y - r);
    g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r);
    g.fill();
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = skyCv.clientWidth; H = skyCv.clientHeight;
    if (!W || !H) return;
    for (const cv of [skyCv, fxCv]) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    sk.setTransform(dpr, 0, 0, dpr, 0, 0); fc.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars.length = 0; dust.length = 0; warpP.length = 0;
    const n = Math.round(Math.min(110, Math.max(45, (W * H) / 9000)));
    for (let k = 0; k < n; k++) { const big = Math.random() < 0.08; stars.push({ x: rnd(0, W), y: rnd(0, H), big, r: big ? rnd(1.5, 2) : rnd(0.5, 1.5), z: rnd(0.25, 1), ph: rnd(0, 6.3), sp: rnd(0.8, 2.4) }); }
    if (!still) for (let k = 0; k < 16; k++) dust.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(3, 11), v: rnd(6, 20), ph: rnd(0, 6.3), k: k % 3 });
    for (let k = 0; k < (W * H > 500000 ? 130 : 95); k++) warpP.push({ a: rnd(0, 6.283), r: Math.random() ** 1.6, s: rnd(0.6, 1.4), k: k % 3 });
    if (still) drawSky(0);
  }

  function setColors(c1, c2, c3) {
    tgt = [hexRgb(c1), hexRgb(c2), hexRgb(c3)];
    if (!seeded || still) { cur = tgt.map((c) => [...c]); seeded = true; }   // the first colours appear at once, later ones fade in
    if (still) drawSky(0);
  }
  // the animated picture behind everything: it changes from slide to slide and fades between them
  function setScene(name) {
    if (scenes[scenes.length - 1].name === name) return;
    scenes.push({ name, a: still ? 1 : 0 });
    if (still) scenes = [scenes[scenes.length - 1]];
    if (still) drawSky(0);
  }

  const SCENE = {
    stars() {},
    // flying through space: streaks rush out from the middle
    warp(a, dt) {
      const cx = W / 2, cy = H * 0.46, maxR = Math.hypot(W, H) * 0.6, speed = 0.34 + boost * 2.4 + beat * 0.5;
      sk.lineCap = "round";
      for (const p of warpP) {
        const before = p.r;
        p.r += dt * speed * (0.1 + p.r * 1.7) * p.s;
        if (p.r > 1) { p.r = rnd(0.01, 0.08); p.a = rnd(0, 6.283); p.s = rnd(0.6, 1.4); continue; }
        const len = Math.max(0.003, p.r - before) * 1.2 + p.r * p.r * 0.09 * (0.7 + speed * 1.6);
        const ca = Math.cos(p.a), sa = Math.sin(p.a), r0 = Math.max(0, p.r - len) * maxR, r1 = p.r * maxR;
        sk.strokeStyle = rgba(p.k ? cur[p.k - 1] : WHITE, a * Math.min(1, p.r * 1.8) * 0.9);
        sk.lineWidth = 0.6 + p.r * 2.6;
        sk.beginPath(); sk.moveTo(cx + ca * r0, cy + sa * r0); sk.lineTo(cx + ca * r1, cy + sa * r1); sk.stroke();
      }
    },
    // curtains of northern lights, swaying across the sky
    aurora(a) {
      sk.globalCompositeOperation = "lighter";
      const strip = Math.max(2, Math.min(4, Math.round(W / 90)));
      for (let i = 0; i < 3; i++) {
        const base = H * (0.14 + i * 0.2), amp = H * (0.05 + 0.012 * i) * (1 + beat * 0.4), th = H * (0.2 + i * 0.03);
        const f = 1.3 + i * 0.6, sp = 0.28 + i * 0.1, ph = i * 2.1;
        const g = sk.createLinearGradient(0, 0, 0, th);        // drawn in local coordinates, so it moves with each strip
        g.addColorStop(0, rgba(cur[i], 0)); g.addColorStop(0.18, rgba(cur[i], 0.5 * a)); g.addColorStop(0.6, rgba(cur[(i + 1) % 3], 0.2 * a)); g.addColorStop(1, rgba(cur[(i + 1) % 3], 0));
        sk.fillStyle = g;
        for (let x = 0; x < W; x += strip) {
          const u = x / W, y = base + Math.sin(u * f * 6.283 + t * sp * 2 + ph) * amp + Math.sin(u * f * 2.3 * 6.283 - t * sp + ph) * amp * 0.4;
          const k = 0.75 + 0.35 * Math.sin(u * 17 + t * 0.9 + ph) ** 2;
          sk.setTransform(dpr, 0, 0, dpr * k, x * dpr, y * dpr);
          sk.fillRect(0, 0, strip, th);
        }
        sk.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      sk.globalCompositeOperation = "source-over";
    },
    // a spinning sunburst
    rays(a) {
      const cx = W / 2, cy = H * 0.42, R = Math.hypot(W, H) * 0.75, n = 16, rot = t * 0.08;
      const g = sk.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, rgba(cur[2], 0.2 * a * (1 + beat * 0.6))); g.addColorStop(0.5, rgba(cur[0], 0.12 * a)); g.addColorStop(1, rgba(cur[0], 0));
      sk.fillStyle = g;
      for (let k = 0; k < n; k++) {
        const a0 = rot + (k / n) * 6.283, a1 = a0 + (6.283 / n) * 0.5;
        sk.beginPath(); sk.moveTo(cx, cy); sk.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); sk.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); sk.closePath(); sk.fill();
      }
      const rr = 170 + beat * 50, core = sk.createRadialGradient(cx, cy, 0, cx, cy, rr);
      core.addColorStop(0, rgba(WHITE, 0.2 * a)); core.addColorStop(0.35, rgba(cur[2], 0.22 * a)); core.addColorStop(1, rgba(cur[2], 0));
      sk.fillStyle = core; sk.beginPath(); sk.arc(cx, cy, rr, 0, 6.3); sk.fill();
    },
    // a glowing grid road running into a big sun
    grid(a) {
      const hy = H * 0.7, cx = W / 2, sr = Math.min(W * 0.3, H * 0.26) * (1 + beat * 0.05);
      const sun = sk.createLinearGradient(0, hy - sr, 0, hy);
      sun.addColorStop(0, rgba(cur[2], 0)); sun.addColorStop(0.45, rgba(cur[2], 0.42 * a)); sun.addColorStop(1, rgba(cur[1], 0.6 * a));
      sk.fillStyle = sun; sk.beginPath(); sk.arc(cx, hy, sr, Math.PI, 0); sk.fill();
      const floor = sk.createLinearGradient(0, hy, 0, H);
      floor.addColorStop(0, rgba(cur[1], 0.28 * a)); floor.addColorStop(1, "rgba(0,0,0,0.35)");
      sk.fillStyle = floor; sk.fillRect(0, hy, W, H - hy);
      sk.strokeStyle = rgba(cur[2], 0.8 * a); sk.lineWidth = 2; sk.beginPath(); sk.moveTo(0, hy); sk.lineTo(W, hy); sk.stroke();
      sk.lineWidth = 1.4;
      const move = (t * (0.5 + boost) + beat * 0.02) % 1;
      for (let i = 0; i < 12; i++) {
        const z = (i + move) / 12, y = hy + (H - hy) * z * z;
        sk.strokeStyle = rgba(cur[1], (0.15 + z * 0.65) * a); sk.beginPath(); sk.moveTo(0, y); sk.lineTo(W, y); sk.stroke();
      }
      sk.strokeStyle = rgba(cur[1], 0.5 * a);
      for (let j = -9; j <= 9; j++) { sk.beginPath(); sk.moveTo(cx + j * W * 0.012, hy); sk.lineTo(cx + j * W * 0.2, H); sk.stroke(); }
    },
    // rolling waves along the bottom
    waves(a) {
      const step = Math.max(8, W / 48);
      for (let i = 0; i < 4; i++) {
        const base = H * (0.6 + i * 0.09), amp = H * (0.03 + i * 0.008) * (1 + beat * 0.6), f = 1.3 + i * 0.5, sp = 0.6 + i * 0.22, ph = i * 1.7;
        const g = sk.createLinearGradient(0, base - amp, 0, H);
        g.addColorStop(0, rgba(cur[i % 3], (0.42 - i * 0.06) * a)); g.addColorStop(1, rgba(cur[(i + 1) % 3], 0.06 * a));
        sk.fillStyle = g; sk.beginPath(); sk.moveTo(0, H);
        for (let x = 0; x <= W + step; x += step) sk.lineTo(x, base + Math.sin((x / W) * f * 6.283 + t * sp + ph) * amp);
        sk.lineTo(W, H); sk.closePath(); sk.fill();
      }
    },
  };

  function drawSky(dt) {
    sk.clearRect(0, 0, W, H);
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) cur[c][a] += (tgt[c][a] - cur[c][a]) * Math.min(1, dt * 2.5);
    scenes.forEach((s, k) => { s.a = k === scenes.length - 1 ? Math.min(1, s.a + dt * 1.6) : Math.max(0, s.a - dt * 1.6); });
    scenes = scenes.filter((s, k) => k === scenes.length - 1 || s.a > 0);
    for (const s of scenes) SCENE[s.name]?.(s.a, dt);
    for (const p of dust) {
      p.y -= p.v * dt; p.x += Math.sin(t * 0.4 + p.ph) * 6 * dt;
      if (p.y < -30) { p.y = H + 30; p.x = rnd(0, W); }
      const r = p.r * (1 + beat * 0.35);
      const glow = sk.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.6);
      glow.addColorStop(0, rgba(cur[p.k], 0.34)); glow.addColorStop(0.5, rgba(cur[p.k], 0.14)); glow.addColorStop(1, rgba(cur[p.k], 0));
      sk.fillStyle = glow; sk.beginPath(); sk.arc(p.x, p.y, r * 2.6, 0, 6.3); sk.fill();
    }
    sk.fillStyle = "#fff";
    for (const s of stars) {
      if (!still) { s.y -= s.z * 5 * dt; if (s.y < -6) { s.y = H + 6; s.x = rnd(0, W); } }
      const tw = still ? 0.7 : 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
      sk.globalAlpha = Math.min(1, (0.25 + 0.6 * tw) * (1 + beat * 0.5) * (0.5 + s.z * 0.5));
      const r = s.r * (1 + beat * 0.6 * s.z);
      if (s.big) spark(sk, s.x, s.y, r * 3.4);
      else { sk.beginPath(); sk.arc(s.x, s.y, r, 0, 6.3); sk.fill(); }
    }
    sk.globalAlpha = 1;
    if (still) return;
    // a shooting star every few seconds
    nextStreak -= dt;
    if (nextStreak <= 0) {
      nextStreak = rnd(3, 6);
      const a = rnd(0.45, 0.8), sp = rnd(520, 760);
      streaks.push({ x: rnd(W * 0.3, W * 1.05), y: rnd(-10, H * 0.35), vx: -Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.9, max: 0.9 });
    }
    for (let k = streaks.length - 1; k >= 0; k--) {
      const s = streaks[k];
      s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.life <= 0) { streaks.splice(k, 1); continue; }
      const f = s.life / s.max, tx = s.x - s.vx * 0.14, ty = s.y - s.vy * 0.14;
      const g = sk.createLinearGradient(s.x, s.y, tx, ty);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * f})`); g.addColorStop(1, "rgba(255,255,255,0)");
      sk.strokeStyle = g; sk.lineWidth = 2; sk.lineCap = "round";
      sk.beginPath(); sk.moveTo(s.x, s.y); sk.lineTo(tx, ty); sk.stroke();
    }
  }

  // ----- confetti and sparkles -----
  const palette = () => [rgba(cur[0].map((v) => v + (255 - v) * 0.25), 1), rgba(cur[1].map((v) => v + (255 - v) * 0.25), 1), rgba(cur[2].map((v) => v + (255 - v) * 0.25), 1), "#ffffff", "#ffd84f", "#ff5cc8"];
  function add(b) { if (bits.length < 300) bits.push({ rot: rnd(0, 6.3), vr: rnd(-9, 9), wob: rnd(0, 6.3), ws: rnd(4, 11), ...b, max: b.life }); }
  function burst(x, y, n = 26, { power = 380, life = [1.1, 1.9], stars = false } = {}) {
    if (still || stopped) return;
    const cols = palette();
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.283), p = rnd(0.35, 1) * power;
      add({ x, y, vx: Math.cos(a) * p, vy: Math.sin(a) * p - power * 0.25, g: stars ? 160 : 760, drag: stars ? 2.2 : 1.1, s: stars ? rnd(7, 13) : rnd(6, 11),
        col: stars ? "#fff" : cols[k % cols.length], shape: stars ? 2 : k % 3, life: rnd(life[0], life[1]) });
    }
  }
  const pop = (x, y) => burst(x, y, 14, { power: 260, life: [0.6, 1.1], stars: true });
  function cannons() {
    if (still || stopped) return;
    const cols = palette();
    [0, 230, 460].forEach((ms) => later(() => {
      for (const side of [-1, 1]) for (let k = 0; k < 20; k++) {
        const a = -Math.PI / 2 + side * rnd(0.2, 0.95) * -1, p = rnd(0.7, 1.25) * H;
        add({ x: side < 0 ? -8 : W + 8, y: H * 0.96, vx: Math.cos(a) * p, vy: Math.sin(a) * p, g: 900, drag: 1.3, s: rnd(7, 12), col: cols[(k + (side > 0 ? 3 : 0)) % cols.length], shape: k % 3, life: rnd(2.2, 3.4) });
      }
    }, ms));
  }

  function drawFx(dt) {
    if (!bits.length) { if (dirty) { fc.clearRect(0, 0, W, H); dirty = false; } return; }
    dirty = true;
    fc.clearRect(0, 0, W, H);
    for (let k = bits.length - 1; k >= 0; k--) {
      const b = bits[k];
      b.life -= dt;
      if (b.life <= 0 || b.y > H + 40) { bits.splice(k, 1); continue; }
      const drag = Math.exp(-b.drag * dt);
      b.vy += b.g * dt; b.vx *= drag; b.vy *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt; b.wob += b.ws * dt;
      fc.globalAlpha = Math.min(1, b.life / 0.5);
      fc.fillStyle = b.col;
      if (b.shape === 2) { spark(fc, b.x, b.y, b.s); continue; }
      fc.save(); fc.translate(b.x, b.y); fc.rotate(b.rot);
      if (b.shape === 0) { fc.scale(1, Math.cos(b.wob)); fc.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); }
      else { fc.beginPath(); fc.arc(0, 0, b.s / 3, 0, 6.3); fc.fill(); }
      fc.restore();
    }
    fc.globalAlpha = 1;
  }

  function frame(now) {
    if (stopped) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now; t += dt;
    beat *= Math.exp(-dt * 5.5);
    boost *= Math.exp(-dt * 1.3);
    drawSky(dt); drawFx(dt);
    const pv = beat < 0.01 ? 0 : Math.round(beat * 100) / 100;
    if (pv !== lastPulse) { lastPulse = pv; bgEl.style.setProperty("--pulse", String(pv)); }
    raf = requestAnimationFrame(frame);
  }
  resize();
  if (!still) raf = requestAnimationFrame((n) => { last = n; frame(n); });

  return {
    resize, setColors, setScene, burst, pop, cannons,
    pulse: (k) => { beat = Math.max(beat, k); },
    warp: () => { boost = 1; },                         // hyperspace jump: the streaks rush for a moment
    size: () => ({ w: W, h: H }),
    stop() { stopped = true; cancelAnimationFrame(raf); for (const id of timers) clearTimeout(id); timers.clear(); },
  };
}

// Numbers count up (and the number's space is reserved up front, so the layout doesn't jump around).
function countUp(el, to, { format, decimals = 0, ms = 1800, delay = 0, done } = {}) {
  const fmtVal = format || ((v) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  const v = el.querySelector(".v") || el;
  if (reduced()) { v.textContent = fmtVal(to); done?.(); return; }
  el._to = setTimeout(() => {
    const start = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - (1 - k) ** 4;
      v.textContent = fmtVal(to * e);
      if (k < 1) el._raf = requestAnimationFrame(step); else done?.();
    };
    el._raf = requestAnimationFrame(step);
  }, delay);
}

const big = (to, opts = {}) => {
  const fmtVal = opts.format || ((v) => v.toLocaleString("en-US", { minimumFractionDigits: opts.decimals || 0, maximumFractionDigits: opts.decimals || 0 }));
  const el = h("div", { class: "wr-big" }, h("span", { class: "v", text: fmtVal(0) }), h("span", { class: "s", "aria-hidden": "true", text: fmtVal(to) }));
  el._count = (delay, done) => countUp(el, to, { ...opts, delay, done });
  el._stop = () => { cancelAnimationFrame(el._raf); clearTimeout(el._to); };
  return el;
};

// Headings come in letter by letter (a different style on every slide).
function splitWords(el) {
  const text = el.textContent;
  el.setAttribute("aria-label", text);
  el.classList.add("split");
  let c = 0;
  el.replaceChildren(...text.split(/\s+/).filter(Boolean).flatMap((w, k) => [
    k ? document.createTextNode(" ") : null,
    h("span", { class: "wr-w", "aria-hidden": "true" }, ...[...w].map((ch) => h("span", { class: "wr-l", style: `--c:${c++}`, text: ch }))),
  ]).filter(Boolean));
}

const kicker = (t) => h("p", { class: "wr-k", text: t });
const line = (t, cls = "") => h("p", { class: `wr-line ${cls}`, text: t });
const pill = (t) => h("span", { class: "wr-pill", text: t });

function blockCompare(n) {
  if (n >= 8848) return `Stacked up, that's taller than Mount Everest${n >= 17696 ? ` (${Math.floor(n / 8848)} times!)` : "!"}`;
  if (n >= 828) return `Stacked up, that's taller than ${Math.floor(n / 828) > 1 ? `${Math.floor(n / 828)} of the world's tallest building` : "the world's tallest building"}!`;
  if (n >= 330) return `Stacked up, that's taller than the Eiffel Tower!`;
  if (n >= 64) return `That's ${Math.floor(n / 64)} full stack${Math.floor(n / 64) === 1 ? "" : "s"} of blocks.`;
  return "Every block counts!";
}

const hour12 = (n) => `${n % 12 || 12} ${n < 12 ? "AM" : "PM"}`;
const hourTick = (n) => (n % 6 ? "" : n === 0 ? "12a" : n < 12 ? `${n}a` : n === 12 ? "12p" : `${n - 12}p`);
const topPct = (pct) => (pct >= 100 ? "#1" : `Top ${Math.max(1, 100 - pct)}%`);
const niceHours = (v) => `${Number(v) % 1 ? Number(v).toFixed(1) : Number(v)} hour${Number(v) === 1 ? "" : "s"}`;
const minutesText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const monthYear = (s) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

// something fun to compare the hours with
function timeFun(hours) {
  if (hours >= 48) { const d = Number((hours / 24).toFixed(hours / 24 >= 10 ? 0 : 1)); return `That's ${d} days without a single break.`; }
  if (hours >= 8) return `That's about ${Math.round(hours / 2)} movies back to back.`;
  return null;
}

// bars that grow (values are compared with the biggest one)
function chart(values, labels, { peak = -1, label = "" } = {}) {
  const top = Math.max(1e-9, ...values);
  return h("div", { class: "wr-chart", role: "img", "aria-label": label },
    ...values.map((v, k) => h("div", { class: `wr-col${k === peak ? " peak" : ""}`, style: `--k:${k}` },
      h("div", { class: "wr-bar" }, h("i", { style: `height:${Math.max(v > 0 ? 7 : 2, Math.round((v / top) * 100))}%` })),
      h("small", { text: labels[k] || "" }))));
}

// a ring that fills up to pct (0 to 100)
function ring(label, pct, text) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("aria-hidden", "true");
  for (const cls of ["track", "arc"]) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", "50"); c.setAttribute("cy", "50"); c.setAttribute("r", "41"); c.setAttribute("class", cls);
    if (cls === "arc") { c.setAttribute("pathLength", "100"); c.style.setProperty("--p", String(Math.max(4, Math.min(100, Number(pct) || 0)))); }
    svg.append(c);
  }
  return h("div", { class: "wr-ring" }, h("div", { class: "wr-ring-box" }, svg, h("b", { text })), h("small", { text: label }));
}

function buildSlides(d, period) {
  const me = d.me, sv = d.server, slides = [];
  const year = period.kind === "year";
  const add = (theme, ...children) => { const slide = { theme: THEMES[theme % THEMES.length], scene: SCENES[theme % THEMES.length], children }; slides.push(slide); return slide; };
  if (!me) {
    add(0, kicker(period.title), h("h1", { class: "wr-title", text: year ? `GalaxySMP's ${period.short}` : `GalaxySMP in ${period.range}` }),
      line(d.linked ? "You didn't play in this period, but here's how the server did." : "Link your Minecraft account (type /link in game) to get your own recap. Here's how the server did."));
  } else {
    add(0, kicker(period.title), h("h1", { class: "wr-title", text: `${me.name}, ${year ? `this was your ${period.short}` : "here are your last 2 months"}` }),
      line(year ? "Let's look back at your year on GalaxySMP." : `${period.range} on GalaxySMP.`),
      me.since ? h("div", { class: "wr-pills" }, pill(`On GalaxySMP since ${monthYear(me.since)}`)) : null,
      h("div", { class: "wr-spark" }, iconEl("sparkles")));
    if (me.quiet) {
      add(1, kicker("A quiet one"), h("h2", { class: "wr-h", text: me.hours ? `You played ${me.hours} hour${me.hours === 1 ? "" : "s"}` : "You took a little break" }),
        line("Play more and your next recap will be packed with stats. We'll be here!"));
    } else {
      // time played, with a comparison and how it stacks up
      const fun = timeFun(me.hours);
      const more = me.vsPrev && me.vsPrev.pct >= 5 ? pill(`${fmt(me.vsPrev.pct)}% more than ${year ? "last year" : "last time"}`) : null;
      const rank = me.rank && me.rank <= 10 && me.ranked >= 5 ? pill(`#${me.rank} most time played`) : null;
      add(1, kicker("Time played"), big(me.hours, { decimals: me.hours < 100 && me.hours % 1 ? 1 : 0 }), h("p", { class: "wr-unit", text: "hours on GalaxySMP" }),
        fun ? line(fun) : null,
        me.playPct >= 50 ? line(`${beat(me.playPct)}${me.playPct >= 100 ? "" : "."}`, "hl") : fun ? null : line("Every hour counts."),
        h("div", { class: "wr-pills" }, pill(`${me.days} day${me.days === 1 ? "" : "s"} played`), pill(`${fmt(me.sessions)} sessions`), more, rank));
      // the year month by month / the 2 months week by week
      if (me.buckets?.length >= 3) {
        const vals = me.buckets.map((b) => b.hours), peak = vals.indexOf(Math.max(...vals)), pk = me.buckets[peak];
        add(5, kicker(year ? "Your year, month by month" : "Your 2 months, week by week"), h("h2", { class: "wr-h", text: year ? `${pk.name} was your month` : "Your busiest week" }),
          chart(vals, me.buckets.map((b) => b.label), { peak, label: `Hours played: ${me.buckets.map((b) => `${b.label} ${b.hours}`).join(", ")}` }),
          line(`${niceHours(pk.hours)} in ${pk.name}, your busiest ${year ? "month" : "week"}.`, "hl"));
      }
      if (me.partOfDay) {
        const [ic, title, text] = PARTS[me.partOfDay];
        add(2, kicker("When you play"), h("div", { class: "wr-icon" }, iconEl(ic)), h("h2", { class: "wr-h", text: title }), line(text),
          me.hourBars?.length === 24 ? chart(me.hourBars, me.hourBars.map((_, n) => hourTick(n)), { peak: me.peakHour ?? -1, label: "When you play, hour by hour" }) : null,
          h("div", { class: "wr-pills" }, me.peakHour != null ? pill(`Peak hour: ${hour12(me.peakHour)}`) : null, me.favoriteDay ? pill(`Favorite day: ${me.favoriteDay}`) : null,
            me.longestMin ? pill(`Longest session: ${minutesText(me.longestMin)}`) : null));
      }
      // dedication: a streak of days in a row, or the single biggest day
      if (me.streak >= 3) {
        add(7, kicker("Dedication"), h("div", { class: "wr-icon" }, iconEl("flame")), big(me.streak), h("p", { class: "wr-unit", text: "days in a row" }),
          me.bestDay ? line(`Your biggest day was ${longDay(me.bestDay.day)}: ${minutesText(me.bestDay.minutes)} in one day.`, "hl") : line("That's your longest streak."));
      } else if (me.bestDay && me.bestDay.minutes >= 180) {
        add(7, kicker("Your biggest day"), h("div", { class: "wr-icon" }, iconEl("calendar")), h("h2", { class: "wr-h", text: longDay(me.bestDay.day) }),
          line(`You played ${minutesText(me.bestDay.minutes)} that day, your longest of ${year ? "the year" : "these 2 months"}.`, "hl"));
      }
      if (me.mined) add(3, kicker("Blocks mined"), h("div", { class: "wr-icon" }, iconEl("pickaxe")), big(me.mined), line(blockCompare(me.mined)),
        me.minedPct >= 50 ? h("div", { class: "wr-pills" }, pill(beat(me.minedPct))) : null);
      if (me.placed) add(4, kicker("Blocks placed"), h("div", { class: "wr-icon" }, iconEl("bricks")), big(me.placed), line(me.placed > me.mined ? "You built more than you broke. A true builder!" : "Block by block, you left your mark."),
        me.placedPct >= 50 ? h("div", { class: "wr-pills" }, pill(beat(me.placedPct))) : null);
      const pv = me.pvp, bw = me.bedwars;
      if (me.kills || me.bwWins || pv || bw) {
        const stats = [me.kills ? [me.kills, "mobs defeated"] : null, me.bwWins ? [me.bwWins, `Bedwars win${me.bwWins === 1 ? "" : "s"}`] : null, pv?.wins ? [pv.wins, `PvP win${pv.wins === 1 ? "" : "s"}`] : null].filter(Boolean).slice(0, 2);
        add(5, kicker("In battle"), h("div", { class: "wr-icon" }, iconEl("sword")),
          stats.length ? h("div", { class: "wr-duo" }, ...stats.map(([n, t]) => h("div", {}, big(n), h("p", { class: "wr-unit", text: t })))) : h("h2", { class: "wr-h", text: "You joined the fight" }),
          h("div", { class: "wr-pills" }, pv ? pill(`${pv.matches} PvP match${pv.matches === 1 ? "" : "es"}`) : null, pv?.rating > 0 ? pill(`+${pv.rating} PvP rating`) : null,
            bw ? pill(`${bw.games} Bedwars game${bw.games === 1 ? "" : "s"}`) : null, bw?.beds > 0 ? pill(`${bw.beds} bed${bw.beds === 1 ? "" : "s"} destroyed`) : null,
            me.bwKills ? pill(`${fmt(me.bwKills)} Bedwars kills`) : null));
      }
      if (me.money > 0 || me.web.jobsDone || me.quests) add(6, kicker("Money"), h("div", { class: "wr-icon" }, iconEl("coins")),
        me.money > 0 ? h("div", {}, big(me.money, { format: (v) => `+${usd(v)}` }), h("p", { class: "wr-unit", text: "added to your balance" })) : null,
        h("div", { class: "wr-pills" }, me.quests ? pill(`${fmt(me.quests)} quests done`) : null, me.web.jobsDone ? pill(`${me.web.jobsDone} #Jobs done (${usd(me.web.jobsEarned)})`) : null, me.web.trades ? pill(`${me.web.trades} trades`) : null));
      // how you compare with everyone else
      const cats = [["Playtime", me.playPct, me.hours > 0], ["Mining", me.minedPct, me.mined > 0], ["Building", me.placedPct, me.placed > 0],
        ["Fighting", me.killsPct, me.kills > 0], ["Earning", me.moneyPct, me.money > 0]]
        .filter(([, pct, has]) => has && Number.isFinite(pct)).sort((a, b) => b[1] - a[1]).slice(0, 4);
      if (cats.length >= 2 && cats[0][1] >= 50) {
        add(0, kicker("How you stack up"), h("h2", { class: "wr-h", text: "Among all players" }),
          h("div", { class: "wr-rings" }, ...cats.map(([name, pct]) => ring(name, pct, topPct(pct)))),
          line(`Your strongest: ${cats[0][0].toLowerCase()}, ${cats[0][1] >= 100 ? "number one on the server" : `in the top ${Math.max(1, 100 - cats[0][1])}%`}.`, "hl"));
      }
      if (me.friends?.length) {
        const [f, ...rest] = me.friends;
        add(7, kicker("Your gaming partner"), h("div", { class: "wr-icon" }, iconEl("users")), h("h2", { class: "wr-h wr-name", text: f.name }),
          line(`You played together for ${f.hours} hour${f.hours === 1 ? "" : "s"}.`, "hl"),
          me.friendCount > 1 ? line(`You shared the server with ${me.friendCount} different players.`) : null,
          rest.length ? h("div", { class: "wr-pills" }, ...rest.map((r) => pill(`${r.name} · ${r.hours}h`))) : null).fx = "burst";
      }
      if (me.pets || me.items >= 3) {
        add(3, kicker("Along the way"), h("div", { class: "wr-icon" }, iconEl("paw")),
          h("h2", { class: "wr-h", text: me.pets ? `You welcomed ${me.pets.total} new pet${me.pets.total === 1 ? "" : "s"}` : `${fmt(me.items)} new items discovered` }),
          me.pets ? h("div", { class: "wr-pills" }, ...me.pets.names.map((n) => pill(n)), me.items >= 3 ? pill(`${fmt(me.items)} new items in your collection`) : null) : line("Another page filled in your collection book."));
      }
      if (me.achievements) add(0, kicker("Achievements"), h("div", { class: "wr-icon" }, iconEl("trophy2")), big(me.achievements), h("p", { class: "wr-unit", text: `achievement${me.achievements === 1 ? "" : "s"} unlocked` }),
        me.rarest ? line(`Your rarest: ${me.rarest.name}. Only ${me.rarest.pct}% of players have it.`, "hl") : null,
        me.topAch?.length > 1 ? h("div", { class: "wr-pills" }, ...me.topAch.slice(1).map((a) => pill(`${a.name} · ${a.pct}% have it`))) : null).fx = "burst";
      if (me.web.messages || me.web.dms || me.web.builds) add(1, kicker("In the community"), h("div", { class: "wr-icon" }, iconEl("chat")),
        big(me.web.messages + me.web.dms), h("p", { class: "wr-unit", text: "messages sent on the website" }),
        h("div", { class: "wr-pills" }, me.web.channel ? pill(`Favorite channel: #${me.web.channel}`) : null, me.web.reactions ? pill(`${fmt(me.web.reactions)} reactions on your messages`) : null,
          me.web.emoji && me.web.emoji.length <= 8 ? pill(`Your emoji: ${me.web.emoji}`) : null, me.web.builds ? pill(`${me.web.builds} build${me.web.builds === 1 ? "" : "s"} shared`) : null));
      add(4, kicker("Your player type"), h("div", { class: "wr-type" }, h("div", { class: "wr-type-ic" }, iconEl(me.type.icon)), h("h2", { class: "wr-h", text: me.type.name })), line(me.type.line),
        me.alsoType ? h("div", { class: "wr-pills" }, pill(`Also a bit of ${me.alsoType.name}`)) : null).fx = "cannons";
    }
  }
  // the whole server
  add(6, kicker("And together…"), h("h2", { class: "wr-h", text: "The whole server" }),
    h("div", { class: "wr-grid" },
      h("div", {}, big(sv.hours), h("p", { class: "wr-unit", text: "hours played" })),
      h("div", {}, big(sv.mined), h("p", { class: "wr-unit", text: "blocks mined" })),
      h("div", {}, big(sv.placed), h("p", { class: "wr-unit", text: "blocks placed" })),
      h("div", {}, big(sv.players), h("p", { class: "wr-unit", text: "players" }))),
    h("div", { class: "wr-pills" }, sv.newPlayers ? pill(`${sv.newPlayers} new player${sv.newPlayers === 1 ? "" : "s"} joined`) : null,
      sv.messages ? pill(`${fmt(sv.messages)} messages`) : null, sv.jobsDone ? pill(`${sv.jobsDone} jobs done`) : null, sv.bwWins ? pill(`${fmt(sv.bwWins)} Bedwars wins`) : null));
  // who did the most of each thing
  const L = sv.leaders || {};
  const rows = [["pickaxe", "Most blocks mined", L.miner, (v) => `${fmt(v)} blocks`], ["bricks", "Most blocks placed", L.builder, (v) => `${fmt(v)} blocks`],
    ["sword", "Most mobs defeated", L.fighter, (v) => `${fmt(v)} mobs`], ["coins", "Biggest earner", L.earner, (v) => `+${usd(v)}`], ["trophy2", "Most Bedwars wins", L.winner, (v) => `${fmt(v)} wins`]]
    .filter(([, , who]) => who);
  if (rows.length >= 3) add(5, kicker("Server leaders"), h("h2", { class: "wr-h", text: "Who did the most" }),
    h("ol", { class: "wr-top wr-lead" }, ...rows.map(([ic, label, who, val]) => h("li", { class: me && who.name === me.name ? "me" : "" },
      h("span", { class: "wr-rank" }, iconEl(ic)), h("span", { class: "wr-lead-who" }, h("b", { text: who.name }), h("small", { text: me && who.name === me.name ? `${label} · That's you!` : label })), h("span", { text: val(who.value) })))));
  if (sv.top?.length) add(7, kicker("Most time played"), h("h2", { class: "wr-h", text: "Top players" }),
    h("ol", { class: "wr-top" }, ...sv.top.map((t, i) => h("li", { class: me && t.name === me.name ? "me" : "" }, h("span", { class: "wr-rank", text: String(i + 1) }), h("b", { text: t.name }), h("span", { text: `${t.hours}h` })))),
    sv.busiestDay ? line(`Busiest day: ${longDay(sv.busiestDay.day)}, with ${sv.busiestDay.peak} players online at once.`) : null);
  slides.push({ theme: THEMES[2], scene: SCENES[2], share: true, fx: "cannons" });
  return slides;
}

// ===================================================================
// The share card (a 1080x1920 picture)
// ===================================================================
function shareCanvas(d, period) {
  const W = 1080, H = 1920;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (w, s) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  // the night sky
  const bg = g.createLinearGradient(0, 0, W * 0.7, H);
  bg.addColorStop(0, "#2a0d62"); bg.addColorStop(0.5, "#0b1d4a"); bg.addColorStop(1, "#04060f");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const blob = (x, y, r, col) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, W, H); };
  blob(940, 230, 650, "rgba(255,79,216,.5)"); blob(120, 1150, 760, "rgba(79,235,253,.34)"); blob(820, 1760, 650, "rgba(138,92,255,.46)"); blob(240, 120, 420, "rgba(255,216,79,.16)");
  // rings behind the title
  g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 3;
  for (const r of [300, 420, 540, 660]) { g.beginPath(); g.arc(930, 300, r, 0, 7); g.stroke(); }
  // stars: dots, plus bigger four-pointed sparkles
  const spark = (x, y, r) => { g.beginPath(); g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r); g.fill(); };
  g.fillStyle = "#fff";
  for (let i = 0; i < 130; i++) {
    const x = (i * 397 + 53) % W, y = (i * 733 + 29) % H;
    g.globalAlpha = 0.2 + (i % 6) / 12;
    if (i % 13 === 0) spark(x, y, 16 + (i % 4) * 5); else { g.beginPath(); g.arc(x, y, (i % 3) + 0.8, 0, 7); g.fill(); }
  }
  g.globalAlpha = 1;
  // a thin glowing frame
  const frame = g.createLinearGradient(0, 0, W, H);
  frame.addColorStop(0, "rgba(255,92,200,.7)"); frame.addColorStop(0.5, "rgba(79,235,253,.55)"); frame.addColorStop(1, "rgba(138,92,255,.7)");
  g.strokeStyle = frame; g.lineWidth = 4; g.beginPath(); g.roundRect(34, 34, W - 68, H - 68, 56); g.stroke();
  // title
  g.textAlign = "left";
  const grad = g.createLinearGradient(0, 0, 360, 0); grad.addColorStop(0, "#4febfd"); grad.addColorStop(1, "#c86bff");
  g.fillStyle = grad; spark(112, 150, 38);
  g.fillStyle = "#9ff4ff"; g.font = font(800, 42);
  if ("letterSpacing" in g) g.letterSpacing = "6px";
  g.fillText("GALAXY WRAPPED", 170, 166);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
  const year = g.createLinearGradient(90, 200, 90, 330); year.addColorStop(0, "#ffffff"); year.addColorStop(1, "#b9f3ff");
  g.fillStyle = year; g.font = font(900, 150); g.fillText(period.short, 86, 318);
  const me = d.me;
  const name = me ? me.name : "GalaxySMP";
  g.fillStyle = "#fff"; g.font = font(800, 64);
  g.fillText(name.length > 22 ? `${name.slice(0, 21)}…` : name, 90, 430);
  const bar = g.createLinearGradient(90, 0, 330, 0); bar.addColorStop(0, "#ff5cc8"); bar.addColorStop(1, "#4febfd");
  g.fillStyle = bar; g.beginPath(); g.roundRect(90, 456, 240, 10, 5); g.fill();
  if (me && !me.quiet && me.playPct >= 50) {
    const tag = me.rank && me.rank <= 10 && me.ranked >= 5 ? `#${me.rank} most time played` : `Top ${Math.max(1, 100 - me.playPct)}% in playtime`;
    g.fillStyle = "#9ff4ff"; g.font = font(800, 40); g.fillText(tag, 90, 522);
  }
  // the stat cards
  const rows = me && !me.quiet ? [
    ["Hours played", String(me.hours)], ["Blocks mined", fmt(me.mined)], ["Blocks placed", fmt(me.placed)],
    me.friends?.[0] ? ["Played most with", me.friends[0].name] : ["Days played", String(me.days)],
    ["Player type", me.type.name.replace(/^The /, "")],
  ] : [["Server hours", fmt(d.server.hours)], ["Blocks mined", fmt(d.server.mined)], ["Players", fmt(d.server.players)]];
  const accents = ["#4febfd", "#ff5cc8", "#ffd84f", "#7dff5a", "#c86bff"];
  let y = 600;
  rows.forEach(([k, v], n) => {
    const last = me && !me.quiet && n === rows.length - 1;     // the player type gets the spotlight
    const fill = g.createLinearGradient(70, y - 30, 1010, y + 170);
    if (last) { fill.addColorStop(0, "rgba(255,92,200,.55)"); fill.addColorStop(1, "rgba(138,92,255,.5)"); }
    else { fill.addColorStop(0, "rgba(255,255,255,.16)"); fill.addColorStop(1, "rgba(255,255,255,.05)"); }
    g.fillStyle = fill; g.beginPath(); g.roundRect(70, y - 30, 940, 200, 40); g.fill();
    g.strokeStyle = "rgba(255,255,255,.2)"; g.lineWidth = 2; g.stroke();
    g.fillStyle = accents[n % accents.length]; g.beginPath(); g.roundRect(70, y - 30, 20, 200, 10); g.fill();
    g.fillStyle = "rgba(255,255,255,.7)"; g.font = font(700, 36);
    if ("letterSpacing" in g) g.letterSpacing = "3px";
    g.fillText(k.toUpperCase(), 130, y + 36);
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.fillStyle = "#fff";
    let size = 84; g.font = font(900, size);
    while (g.measureText(v).width > 830 && size > 52) { size -= 4; g.font = font(900, size); }
    let val = v; while (g.measureText(val).width > 830 && val.length > 3) val = `${val.slice(0, -2)}…`;
    g.fillText(val, 130, y + 132);
    y += 240;
  });
  // footer
  g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(90, 1790, 900, 2);
  g.fillStyle = "#fff"; g.font = font(800, 42); g.fillText("galaxymc.us/wrapped", 90, 1856);
  g.fillStyle = "#4febfd"; spark(990, 1840, 26);
  return c;
}

// ===================================================================
// The player
// ===================================================================
const DURATION = 7000;

function play(d, period) {
  const slides = buildSlides(d, period);
  const music = new Music({ muted: () => muted });
  const still = reduced();
  let i = -1, timer = null, fxTimer = null, started = 0, left = DURATION, paused = false, shared = null;
  const bars = h("div", { class: "wr-bars" }, ...slides.map(() => h("span", {}, h("i"))));
  const stage = h("div", { class: "wr-stage" });
  const sky = h("canvas", { class: "wr-sky", "aria-hidden": "true" });
  const confetti = h("canvas", { class: "wr-fx", "aria-hidden": "true" });
  const bg = h("div", { class: "wr-bg" }, h("div", { class: "wr-orbs" }, h("i", { class: "b1" }), h("i", { class: "b2" }), h("i", { class: "b3" }), h("i", { class: "b4" })), sky);
  const flash = h("div", { class: "wr-flash", "aria-hidden": "true" });
  const muteBtn = h("button", { class: "wr-ctl", type: "button", "aria-label": "Mute music" });
  const closeBtn = h("button", { class: "wr-ctl", type: "button", "aria-label": "Close" }, iconEl("close"));
  const drawMute = () => { muteBtn.replaceChildren(h("span", { class: "wr-mute-ic", text: muted ? "Music off" : "Music on" })); muteBtn.setAttribute("aria-pressed", String(!muted)); };
  drawMute();
  const top = h("div", { class: "wr-top-bar" }, bars, h("div", { class: "wr-ctls" }, h("span", { class: "wr-brand" }, iconEl("sparkles"), period.title), muteBtn, closeBtn));
  const ov = h("div", { class: "wr-overlay", role: "dialog", "aria-modal": "true", "aria-label": period.title }, bg, top, stage,
    h("button", { class: "wr-tap prev", type: "button", "aria-label": "Previous" }), h("button", { class: "wr-tap next", type: "button", "aria-label": "Next" }), flash, confetti);
  document.body.append(ov);
  document.body.classList.add("wr-open");
  const fx = makeFx(sky, confetti, bg, still);
  music.onBeat = (k) => fx.pulse(k);
  // a burst of colour when the slide changes and when the music drops
  const doFlash = (strong = false) => {
    if (still) return;
    flash.classList.remove("go", "big"); void flash.offsetWidth;
    flash.classList.add("go"); if (strong) flash.classList.add("big");
  };
  music.onDrop = () => { fx.pulse(1.6); fx.warp(); doFlash(true); };
  const onResize = () => fx.resize();
  window.addEventListener("resize", onResize);
  // the card for the last slide is drawn in the background, so the slide opens without a stutter
  const getShare = () => {
    if (!shared) { const canvas = shareCanvas(d, period); shared = { canvas, url: canvas.toDataURL("image/png") }; }
    return shared;
  };

  const setBars = () => [...bars.children].forEach((b, k) => {
    const fill = b.firstChild;
    fill.style.transition = "none";
    fill.style.width = k < i ? "100%" : "0%";
    b.classList.toggle("on", k === i);
  });
  const runBar = (ms) => {
    const fill = bars.children[i].firstChild;
    void fill.offsetWidth;
    fill.style.transition = `width ${ms}ms linear`;
    fill.style.width = "100%";
  };
  const freezeBar = () => {
    const fill = bars.children[i].firstChild, w = getComputedStyle(fill).width;
    fill.style.transition = "none"; fill.style.width = w;
  };
  const centerOf = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  function show(k, force = false) {
    const next = Math.max(0, Math.min(slides.length - 1, k)), prev = i;
    if (next === i && !force) return;           // tapping "next" on the last slide shouldn't replay it
    clearTimeout(timer); clearTimeout(fxTimer);
    const dir = next >= i ? 1 : -1;
    i = next;
    const s = slides[i];
    const [c0, c1, c2, c3] = s.theme;
    ov.style.setProperty("--c0", c0); ov.style.setProperty("--c1", c1); ov.style.setProperty("--c2", c2); ov.style.setProperty("--c3", c3); ov.style.setProperty("--hi", lighten(c3, 0.5));
    fx.setColors(c1, c2, c3); fx.setScene(s.scene || "stars");
    if (prev >= 0) doFlash();
    // the old slide leaves in the direction we're moving, the new one comes in behind it
    for (const gone of stage.querySelectorAll(".wr-slide.out")) gone.remove();
    for (const old of stage.querySelectorAll(".wr-slide")) {
      old.querySelectorAll(".wr-big").forEach((el) => el._stop?.());
      if (still) old.remove(); else { old.style.setProperty("--dir", String(dir)); old.classList.add("out"); setTimeout(() => old.remove(), 380); }
    }
    // every slide types its headings in with a different style
    const card = h("div", { class: `wr-slide t${i === 0 ? 4 : i % 4}${s.share ? " is-share" : ""}` });
    card.style.setProperty("--dir", String(dir));
    if (s.share) card.append(...shareSlide());
    else card.append(...s.children.filter(Boolean));
    [...card.children].forEach((c, n) => c.style.setProperty("--i", String(n)));
    for (const box of card.querySelectorAll(".wr-pills, .wr-top, .wr-grid, .wr-duo, .wr-share, .wr-rings")) [...box.children].forEach((c, n) => c.style.setProperty("--j", String(n)));
    card.querySelectorAll(".wr-title, .wr-h").forEach(splitWords);
    stage.append(card);
    // numbers start counting once they've come in
    card.querySelectorAll(".wr-big").forEach((el) => {
      const cs = getComputedStyle(el);
      const delay = 350 + (Number(cs.getPropertyValue("--i")) || 0) * 140 + (Number(cs.getPropertyValue("--j")) || 0) * 110;
      el._count(delay, () => { el.classList.add("done"); if (!still) { const [x, y] = centerOf(el); fx.pop(x, y); } });
    });
    setBars();
    left = DURATION;
    if (!s.share && i > 0) { started = Date.now(); runBar(left); timer = setTimeout(() => show(i + 1), left); }
    if (s.fx === "cannons") fxTimer = setTimeout(() => fx.cannons(), 650);
    else if (s.fx === "burst") fxTimer = setTimeout(() => { const { w, h: ht } = fx.size(); fx.burst(w / 2, ht * 0.36, 34); }, 750);
    if (i === 0) {
      card.append(h("button", { class: "btn wr-go", type: "button", text: "Let's go", onclick: (e) => {
        e.stopPropagation(); music.start();
        const [x, y] = centerOf(e.currentTarget); fx.burst(x, y, 40, { power: 460 }); fx.warp(); fx.pulse(1.4); doFlash(true);
        show(1);
      } }));
    } else if (i === 1) setTimeout(() => { try { getShare(); } catch { /* the card is made again when it's needed */ } }, 1200);
  }

  function shareSlide() {
    const { canvas, url } = getShare();
    const img = h("img", { class: "wr-card-img", alt: "Your recap card", draggable: "false" });
    img.src = url;
    const card = h("div", { class: "wr-card" }, img);
    // on a computer the card tilts towards the pointer
    card.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" || still) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--rx", `${(-((e.clientY - r.top) / r.height - 0.5) * 14).toFixed(1)}deg`);
      card.style.setProperty("--ry", `${(((e.clientX - r.left) / r.width - 0.5) * 16).toFixed(1)}deg`);
    });
    card.addEventListener("pointerleave", () => { card.style.setProperty("--rx", "0deg"); card.style.setProperty("--ry", "0deg"); });
    const saveBtn = h("button", { class: "btn wr-btn", type: "button" }, iconEl("share"), "Share picture");
    saveBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      canvas.toBlob(async (blob) => {
        const file = new File([blob], `galaxy-wrapped-${period.key}.png`, { type: "image/png" });
        try {
          if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: period.title }); return; }
        } catch (err) { if (err?.name === "AbortError") return; }
        const a = h("a", { href: URL.createObjectURL(blob), download: file.name });
        document.body.append(a); a.click(); a.remove();
        toast("Picture saved.");
      }, "image/png");
    });
    const postBtn = h("button", { class: "btn wr-btn ghost", type: "button" }, iconEl("send"), "Post on #Timeline");
    postBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try { const r = await postJson(`/api/wrapped/${period.key}/share`, {}); toast(r.message); postBtn.disabled = true; } catch (err) { toast(err.message); }
    });
    const again = h("button", { class: "btn wr-btn ghost", type: "button" }, iconEl("arrow"), "Watch again");
    again.addEventListener("click", (e) => { e.stopPropagation(); show(1); });
    return [kicker("That's a wrap!"), h("div", { class: "wr-card-wrap" }, card),
      h("div", { class: "wr-share" }, saveBtn, d.me && !period.preview ? postBtn : null, again)];
  }

  function pause() {
    if (paused || slides[i].share || i === 0) return;
    paused = true; ov.classList.add("paused"); clearTimeout(timer); freezeBar(); left -= Date.now() - started;
  }
  function resume() {
    if (!paused) return;
    paused = false; ov.classList.remove("paused"); started = Date.now(); runBar(Math.max(200, left)); timer = setTimeout(() => show(i + 1), Math.max(200, left));
  }
  function close() {
    clearTimeout(timer); clearTimeout(fxTimer); music.stop(); fx.stop();
    document.body.classList.remove("wr-open");
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("resize", onResize);
    if (still) ov.remove(); else { ov.classList.add("closing"); setTimeout(() => ov.remove(), 300); }
  }
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(i + 1); }
    else if (e.key === "ArrowLeft") show(i - 1);
  };
  const onVisible = () => { if (document.hidden) pause(); };
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVisible);
  closeBtn.addEventListener("click", close);
  muteBtn.addEventListener("click", () => {
    muted = !muted; drawMute();
    try { localStorage.setItem("wr-muted", muted ? "1" : "0"); } catch { /* private mode */ }
    if (!muted) music.start();
    music.setMuted(muted);
  });
  // tap left/right; holding pauses (like stories)
  let downAt = 0;
  for (const side of ov.querySelectorAll(".wr-tap")) {
    side.addEventListener("pointerdown", () => { downAt = Date.now(); setTimeout(() => { if (downAt) pause(); }, 220); });
    side.addEventListener("pointerup", () => {
      const held = Date.now() - downAt; downAt = 0;
      if (held > 220) { resume(); return; }
      if (i === 0) music.start();
      show(i + (side.classList.contains("next") ? 1 : -1));
    });
    side.addEventListener("pointerleave", () => { if (downAt) { downAt = 0; resume(); } });
  }
  show(0);
}

// ===================================================================
// The page: the newest recap, older ones, and the owner's preview
// ===================================================================
async function open(key) {
  try {
    const d = await getJson(`/api/wrapped/${key}`);
    play(d, d.period);
  } catch (e) { toast(e.message); }
}

async function load() {
  let d;
  try { d = await getJson("/api/wrapped"); } catch (e) {
    const signIn = h("a", { href: "/community", text: "Sign in" });
    root.replaceChildren(h("section", { class: "panel" }, h("p", { class: "text-2", style: "margin:0" }, "Sign in to see your Galaxy Wrapped. ", signIn)));
    return;
  }
  const featured = d.periods.find((p) => p.key === d.featured);
  const hero = h("section", { class: "wr-hero" }, h("div", { class: "wr-hero-bg" }, h("i"), h("i"), h("i")), h("div", { class: "wr-hero-stars" }),
    h("span", { class: "wr-hero-sp", style: "right:9%;top:14%;width:34px;height:34px" }, iconEl("sparkles")),
    h("span", { class: "wr-hero-sp", style: "right:22%;bottom:16%;width:20px;height:20px;--d:-1.4s" }, iconEl("sparkles")),
    h("span", { class: "wr-hero-sp", style: "left:46%;top:9%;width:16px;height:16px;--d:-2.6s" }, iconEl("sparkles")),
    h("div", { class: "wr-hero-in" },
      h("span", { class: "wr-hero-k" }, iconEl("sparkles"), "Galaxy Wrapped"),
      featured ? h("h1", { text: featured.kind === "year" ? `Your ${featured.short} is here` : `Your ${featured.short} recap is here` })
        : h("h1", { text: "Your time on GalaxySMP, wrapped up" }),
      h("p", { text: featured ? `${featured.range}: your playtime, blocks, best friend on the server, your player type and the whole server's story.`
        : "Every 2 months you get a recap of what you did on GalaxySMP, and every December a big one for the whole year. With music, and a card to share." }),
      featured ? h("button", { class: "btn wr-play", type: "button", onclick: () => open(featured.key) }, iconEl("sparkles"), "Play my recap")
        : d.next ? h("p", { class: "wr-next", text: `Next: ${d.next.title}, out ${new Date(`${d.next.release}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}` }) : null));
  const others = d.periods.filter((p) => p.key !== d.featured);
  const past = others.length ? h("section", { class: "panel wr-past" }, h("h2", { text: "Past recaps" }),
    h("div", { class: "wr-past-list" }, ...others.map((p, n) => h("button", { class: `wr-past-item${p.kind === "year" ? " year" : ""}`, type: "button", style: `--n:${n}`, onclick: () => open(p.key) },
      h("span", { class: "wr-past-ic" }, iconEl(p.kind === "year" ? "star" : "sparkles")), h("span", {}, h("b", { text: p.title }), h("small", { text: p.range })))))) : null;
  const preview = d.canPreview ? h("section", { class: "panel wr-preview" }, h("h2", { text: "Owner preview" }),
    h("p", { class: "text-3 small", text: "Watch the recap for the period that's still going (with the numbers so far). Only you can see this. Players get theirs when it comes out." }),
    h("div", { class: "wr-share" }, h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Preview this 2-month recap", onclick: () => open("preview") }),
      h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Preview this year's Wrapped", onclick: () => open("preview-year") }))) : null;
  const when = h("section", { class: "panel wr-when" }, h("h2", { text: "When do recaps come out?" }),
    h("ul", {}, h("li", { text: "Every 2 months, on the 1st: Jan+Feb on March 1, Mar+Apr on May 1, May+Jun on July 1, Jul+Aug on September 1, Sep+Oct on November 1, Nov+Dec on January 1." }),
      h("li", { text: "The big yearly Wrapped comes out on December 1." }),
      h("li", { text: "You get a notification when yours is ready." })));
  root.replaceChildren(...[hero, past, preview, when].filter(Boolean));
  if (new URLSearchParams(location.search).get("play") && featured) open(featured.key);
}

load();
