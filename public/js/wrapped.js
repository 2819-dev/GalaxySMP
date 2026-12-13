// Galaxy Wrapped: a Spotify-style story of your time on GalaxySMP. Full-screen slides that play by themselves
// (tap the right side for next, the left side for back, hold to pause), with music made right in the browser,
// a few slides about the whole server, and a share card at the end. All text goes in with textContent.
import { iconEl, toast } from "/js/site.js";
import { h, getJson, postJson } from "/js/dialog.js";
import { Music } from "/js/wrapped-music.js";
import { PIXEL } from "/js/wrapped-scenes.js";
import { Sfx } from "/js/wrapped-sfx.js";
import { Hud, advancement, makeOrb, mcIcon, spriteFor, mineSlide, chestSlide, craftSlide, quizSlide } from "/js/wrapped-fun.js";
import { spriteEl, sprite, pic, isoBlock, blockColors } from "/js/wrapped-mc.js";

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
const THEMES = [   // Aurora palettes: [sky, glow 1, glow 2, accent]
  ["#0a2a33", "#2fe0b4", "#6a4fdc", "#b8ffe9"], ["#0c2038", "#3d9bff", "#2fe0b4", "#c6f7ff"], ["#1a1848", "#a98bff", "#ff8fd0", "#ffe1f3"],
  ["#07302f", "#19f0b4", "#4f8bff", "#d8ffe9"], ["#261452", "#9a6bff", "#ff6fb8", "#8ff3ff"], ["#1a2250", "#6fd0ff", "#c25bff", "#a8ffe8"],
  ["#0b2442", "#4fb6ff", "#8a6bff", "#9bffe6"], ["#0a3030", "#5ff0c0", "#3d7bff", "#e6ffb0"],
];

// ===================================================================
// Effects: the pixel world behind each slide (see wrapped-scenes.js), block-shaped confetti, flying chips and a pixel dissolve
// between slides (all on <canvas>). With "reduce motion" the world is drawn once and nothing moves.
// ===================================================================
function makeFx(skyCv, fxCv, bgEl, still) {
  const sk = skyCv.getContext("2d"), fc = fxCv.getContext("2d");
  const bits = [], streaks = [], timers = new Set();
  let wipeState = null;
  let W = 0, H = 0, dpr = 1, raf = 0, last = 0, t = 0, beat = 0, boost = 0, lastPulse = -1, nextStreak = 2.5, stopped = false, dirty = false, seeded = false, u = 6;
  let cur = [[255, 255, 255], [255, 255, 255], [255, 255, 255]], tgt = cur;
  let scenes = [{ name: "stars", a: 1 }];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = skyCv.clientWidth; H = skyCv.clientHeight;
    if (!W || !H) return;
    for (const cv of [skyCv, fxCv]) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    sk.setTransform(dpr, 0, 0, dpr, 0, 0); fc.setTransform(dpr, 0, 0, dpr, 0, 0);
    u = Math.max(4, Math.min(10, Math.round(Math.min(W, H * 0.62) / 64)));       // one "pixel" of the world, in screen pixels
    if (still) drawSky(0);
  }

  function setColors(c1, c2, c3) {
    tgt = [hexRgb(c1), hexRgb(c2), hexRgb(c3)];
    if (!seeded || still) { cur = tgt.map((c) => [...c]); seeded = true; }   // the first colours appear at once, later ones fade in
    if (still) drawSky(0);
  }
  // the world behind the slide: it changes from slide to slide and fades between them
  function setScene(name) {
    if (scenes[scenes.length - 1].name === name) return;
    scenes.push({ name, a: still ? 1 : 0 });
    if (still) scenes = [scenes[scenes.length - 1]];
    if (still) drawSky(0);
  }
  const SCENE = { stars() {} };
  for (const [name, fn] of Object.entries(PIXEL)) {
    SCENE[name] = (a) => { sk.imageSmoothingEnabled = false; sk.globalAlpha = a; fn(sk, { W, H, t: still ? 0 : t, beat, a, u, boost, cur }); sk.globalAlpha = 1; };
  }

  function drawSky(dt) {
    sk.clearRect(0, 0, W, H);
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) cur[c][a] += (tgt[c][a] - cur[c][a]) * Math.min(1, dt * 2.5);
    scenes.forEach((s, k) => { s.a = k === scenes.length - 1 ? Math.min(1, s.a + dt * 1.8) : Math.max(0, s.a - dt * 1.8); });
    scenes = scenes.filter((s, k) => k === scenes.length - 1 || s.a > 0);
    for (const s of scenes) SCENE[s.name]?.(s.a);
    if (still) return;
    // a shooting star every few seconds, on the night and End skies
    const nm = scenes[scenes.length - 1].name;
    if (nm !== "night" && nm !== "end") return;
    nextStreak -= dt;
    if (nextStreak <= 0) {
      nextStreak = rnd(3, 6);
      const a = rnd(0.45, 0.8), sp = rnd(520, 760);
      streaks.push({ x: rnd(W * 0.3, W * 1.05), y: rnd(-10, H * 0.3), vx: -Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.8, max: 0.8 });
    }
    const q = Math.max(2, Math.round(u / 2));
    for (let k = streaks.length - 1; k >= 0; k--) {
      const s = streaks[k];
      s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.life <= 0) { streaks.splice(k, 1); continue; }
      const f = s.life / s.max;
      for (let j = 0; j < 8; j++) {
        sk.fillStyle = `rgba(255,255,255,${0.95 * f * (1 - j / 8)})`;
        sk.fillRect(Math.round((s.x - s.vx * 0.016 * j) / q) * q, Math.round((s.y - s.vy * 0.016 * j) / q) * q, q, q);
      }
    }
  }

  // ----- block-shaped confetti, sparkles and chips -----
  const palette = () => [rgba(cur[0].map((v) => v + (255 - v) * 0.25), 1), rgba(cur[1].map((v) => v + (255 - v) * 0.25), 1), rgba(cur[2].map((v) => v + (255 - v) * 0.25), 1), "#ffffff", "#ffd84f", "#6dd34a"];
  function add(b) { if (bits.length < 340) bits.push({ ...b, max: b.life }); }
  function burst(x, y, n = 26, { power = 380, life = [1.1, 1.9], stars = false, cols = null, size = null } = {}) {
    if (still || stopped) return;
    const pal = cols || palette();
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.283), p = rnd(0.35, 1) * power;
      add({ x, y, vx: Math.cos(a) * p, vy: Math.sin(a) * p - power * 0.25, g: stars ? 160 : 900, drag: stars ? 2.2 : 1.1, s: size || (stars ? rnd(u * 0.8, u * 1.4) : rnd(u * 0.7, u * 1.3)),
        col: stars ? "#fff" : pal[k % pal.length], shape: stars ? 2 : 0, life: rnd(life[0], life[1]) });
    }
  }
  const pop = (x, y) => burst(x, y, 14, { power: 260, life: [0.6, 1.1], stars: true });
  // the little pieces that fly off a block when you hit or break it
  function chips(x, y, cols, n = 8, power = 300) {
    if (still || stopped) return;
    for (let k = 0; k < n; k++) {
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), p = rnd(0.4, 1) * power;
      add({ x: x + rnd(-u * 3, u * 3), y, vx: Math.cos(a) * p, vy: Math.sin(a) * p, g: 1500, drag: 0.4, s: u * rnd(0.7, 1.2), col: cols[k % cols.length], shape: 0, life: rnd(0.7, 1.2) });
    }
  }
  function cannons() {
    if (still || stopped) return;
    const cols = palette();
    [0, 230, 460].forEach((ms) => later(() => {
      for (const side of [-1, 1]) for (let k = 0; k < 20; k++) {
        const a = -Math.PI / 2 + side * rnd(0.2, 0.95) * -1, p = rnd(0.7, 1.25) * H;
        add({ x: side < 0 ? -8 : W + 8, y: H * 0.96, vx: Math.cos(a) * p, vy: Math.sin(a) * p, g: 900, drag: 1.3, s: rnd(u * 0.8, u * 1.5), col: cols[(k + (side > 0 ? 3 : 0)) % cols.length], shape: k % 4 === 0 ? 2 : 0, life: rnd(2.2, 3.4) });
      }
    }, ms));
  }
  // a pixel dissolve: the whole screen is covered by dark squares that vanish one by one
  function wipe() {
    if (still || stopped || !W) return;
    const cs = Math.max(12, u * 2), cols = Math.ceil(W / cs), rows = Math.ceil(H / cs), d = new Float32Array(cols * rows);
    for (let k = 0; k < d.length; k++) d[k] = Math.random();
    wipeState = { cs, cols, rows, d, t: 0 };
  }

  function drawFx(dt) {
    if (!bits.length && !wipeState) { if (dirty) { fc.clearRect(0, 0, W, H); dirty = false; } return; }
    dirty = true;
    fc.clearRect(0, 0, W, H);
    if (wipeState) {
      const w = wipeState; w.t += dt;
      if (w.t > 0.75) wipeState = null;
      else {
        for (let r = 0; r < w.rows; r++) for (let c = 0; c < w.cols; c++) {
          const a = 1 - (w.t - w.d[r * w.cols + c] * 0.45) / 0.22;
          if (a <= 0) continue;
          fc.fillStyle = `rgba(6,5,22,${Math.min(1, a) * 0.94})`; fc.fillRect(c * w.cs, r * w.cs, w.cs + 0.5, w.cs + 0.5);
        }
      }
    }
    for (let k = bits.length - 1; k >= 0; k--) {
      const b = bits[k];
      b.life -= dt;
      if (b.life <= 0 || b.y > H + 40) { bits.splice(k, 1); continue; }
      const drag = Math.exp(-b.drag * dt);
      b.vy += b.g * dt; b.vx *= drag; b.vy *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt;
      fc.globalAlpha = Math.min(1, b.life / 0.5);
      fc.fillStyle = b.col;
      const s = Math.max(2, Math.round(b.s / 2) * 2), x = Math.round(b.x / 2) * 2, y = Math.round(b.y / 2) * 2;
      if (b.shape === 2) { fc.fillRect(x - s, y, s * 3, s); fc.fillRect(x, y - s, s, s * 3); }   // a plus-shaped sparkle
      else fc.fillRect(x, y, s, s);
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
    resize, setColors, setScene, burst, pop, cannons, chips, wipe,
    pulse: (k) => { beat = Math.max(beat, k); },
    warp: () => { boost = 1; },                         // the clouds and embers rush along for a moment
    size: () => ({ w: W, h: H, u }),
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
  if (el.classList.contains("split")) return;
  const text = el.textContent;
  el.setAttribute("aria-label", text);
  el.classList.add("split");
  let c = 0;
  el.replaceChildren(...text.split(/\s+/).filter(Boolean).flatMap((w, k) => [
    k ? document.createTextNode(" ") : null,
    h("span", { class: "wr-w", "aria-hidden": "true" }, ...[...w].map((ch) => h("span", { class: "wr-l", style: `--c:${c++}`, text: ch }))),
  ]).filter(Boolean));
}

// a long name shouldn't run off the side of the screen: make the heading a bit smaller until its widest word fits
function fitHeading(el) {
  const max = el.clientWidth;
  if (!max) return;
  let size = parseFloat(getComputedStyle(el).fontSize);
  for (let n = 0; n < 8; n++) {
    const widest = Math.max(0, ...[...el.querySelectorAll(".wr-w")].map((w) => w.offsetWidth));
    if (widest <= max) break;
    size *= Math.max(0.6, (max / widest) * 0.97);
    el.style.fontSize = `${size.toFixed(1)}px`;
  }
}

// a small screen (a small phone, or a phone held sideways): shrink the whole slide a little so it fits between the top bar and the hotbar
function fitSlide(stage, card) {
  card.style.removeProperty("zoom");
  const cs = getComputedStyle(stage);
  const room = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const need = card.offsetHeight;
  if (room > 0 && need > room) card.style.zoom = Math.max(0.45, room / need - 0.01).toFixed(3);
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

// how you compare with everyone else: a segmented bar (like the health bar) filled up to pct (0 to 100)
function ring(label, pct, text) {
  const n = 20, on = Math.max(1, Math.round((Math.min(100, Number(pct) || 0) / 100) * n));
  return h("div", { class: "wr-ring" }, h("span", { class: "wr-ring-l", text: label }),
    h("div", { class: "wr-seg", "aria-hidden": "true" }, ...Array.from({ length: n }, (_, k) => h("i", { class: k < on ? "on" : "", style: `--s:${k}` }))),
    h("b", { text }));
}

// The slides. Every slide has: a colour theme, a pixel world (scene), a little picture for the hotbar (ic), and an "advancement" pop-up.
// A few slides are small games: they have interact(ctx), which builds the game; when it's finished ctx.reveal() swaps in `children`.
function buildSlides(d, period) {
  const me = d.me, sv = d.server, slides = [];
  const year = period.kind === "year";
  const add = (o, ...children) => {
    const slide = { theme: THEMES[o.theme % THEMES.length], scene: o.scene, ic: o.ic, pri: o.pri || 9, hot: Boolean(o.hot), label: o.label || "", adv: o.adv || null, children };
    slides.push(slide);
    return slide;
  };
  const icon = (name) => h("div", { class: "wr-icon" }, mcIcon(name, 56));
  if (!me) {
    add({ theme: 0, scene: "night", ic: "star" }, kicker(period.title), h("h1", { class: "wr-title", text: year ? `GalaxySMP's ${period.short}` : `GalaxySMP in ${period.range}` }),
      line(d.linked ? "You didn't play in this period, but here's how the server did." : "Link your Minecraft account (type /link in game) to get your own recap. Here's how the server did."));
  } else {
    add({ theme: 0, scene: "night", ic: "star" }, kicker(period.title), h("h1", { class: "wr-title", text: `${me.name}, ${year ? `this was your ${period.short}` : "here are your last 2 months"}` }),
      line(year ? "Let's look back at your year on GalaxySMP." : `${period.range} on GalaxySMP.`),
      me.since ? h("div", { class: "wr-pills" }, pill(`On GalaxySMP since ${monthYear(me.since)}`)) : null,
      h("div", { class: "wr-spark" }, mcIcon("star", 72)));
    if (me.quiet) {
      add({ theme: 1, scene: "hills", ic: "clock" }, kicker("A quiet one"), h("h2", { class: "wr-h", text: me.hours ? `You played ${me.hours} hour${me.hours === 1 ? "" : "s"}` : "You took a little break" }),
        line("Play more and your next recap will be packed with stats. We'll be here!"));
    } else {
      // time played, with a comparison and how it stacks up
      const fun = timeFun(me.hours);
      const more = me.vsPrev && me.vsPrev.pct >= 5 ? pill(`${fmt(me.vsPrev.pct)}% more than ${year ? "last year" : "last time"}`) : null;
      const rank = me.rank && me.rank <= 10 && me.ranked >= 5 ? pill(`#${me.rank} most time played`) : null;
      add({ theme: 1, scene: "hills", ic: "clock", hot: 1, pri: 1, label: "Time played", adv: ["Time Flies", `${niceHours(me.hours)} on GalaxySMP`] },
        kicker("Time played"), big(me.hours, { decimals: me.hours < 100 && me.hours % 1 ? 1 : 0 }), h("p", { class: "wr-unit", text: "hours on GalaxySMP" }),
        fun ? line(fun) : null,
        me.playPct >= 50 ? line(`${beat(me.playPct)}${me.playPct >= 100 ? "" : "."}`, "hl") : fun ? null : line("Every hour counts."),
        h("div", { class: "wr-pills" }, pill(`${me.days} day${me.days === 1 ? "" : "s"} played`), pill(`${fmt(me.sessions)} sessions`), more, rank));
      // the year month by month / the 2 months week by week, behind a quick quiz
      if (me.buckets?.length >= 3) {
        const vals = me.buckets.map((b) => b.hours), peak = vals.indexOf(Math.max(...vals)), pk = me.buckets[peak];
        const slide = add({ theme: 5, scene: "ocean", ic: "book", hot: 1, pri: 2, label: year ? "Your year" : "Your weeks", adv: ["Peak Season", `${pk.name}: ${niceHours(pk.hours)}`] },
          kicker(year ? "Your year, month by month" : "Your 2 months, week by week"), h("h2", { class: "wr-h", text: year ? `${pk.name} was your month` : "Your busiest week" }),
          chart(vals, me.buckets.map((b) => b.label), { peak, label: `Hours played: ${me.buckets.map((b) => `${b.label} ${b.hours}`).join(", ")}` }),
          line(`${niceHours(pk.hours)} in ${pk.name}, your busiest ${year ? "month" : "week"}.`, "hl"));
        // two other choices that aren't the answer (picked from the busier ones, so the guess isn't obvious)
        const others = me.buckets.filter((_, k) => k !== peak).sort((a, b) => b.hours - a.hours).slice(0, 5).sort(() => Math.random() - 0.5).slice(0, 2);
        const options = [pk, ...others].sort(() => Math.random() - 0.5);
        slide.interact = (ctx) => quizSlide(ctx, { kicker: slide.children[0], title: year ? "Which month did you play the most?" : "Which week did you play the most?", options: options.map((b) => b.name), answer: options.indexOf(pk) });
        slide.quiz = true;
      }
      if (me.partOfDay) {
        const [ic, title, text] = PARTS[me.partOfDay];
        add({ theme: 2, scene: me.partOfDay === "morning" || me.partOfDay === "afternoon" ? "hills" : "night", ic: ic === "sun" ? "sun" : "moon", hot: 1, pri: 3, label: "When you play", adv: [title, text] },
          kicker("When you play"), icon(ic), h("h2", { class: "wr-h", text: title }), line(text),
          me.hourBars?.length === 24 ? chart(me.hourBars, me.hourBars.map((_, n) => hourTick(n)), { peak: me.peakHour ?? -1, label: "When you play, hour by hour" }) : null,
          h("div", { class: "wr-pills" }, me.peakHour != null ? pill(`Peak hour: ${hour12(me.peakHour)}`) : null, me.favoriteDay ? pill(`Favorite day: ${me.favoriteDay}`) : null,
            me.longestMin ? pill(`Longest session: ${minutesText(me.longestMin)}`) : null));
      }
      // dedication: a streak of days in a row, or the single biggest day
      if (me.streak >= 3) {
        add({ theme: 7, scene: "nether", ic: "flame", hot: 1, pri: 3, label: "Dedication", adv: ["On a Roll", `${me.streak} days in a row`] },
          kicker("Dedication"), icon("flame"), big(me.streak), h("p", { class: "wr-unit", text: "days in a row" }),
          me.bestDay ? line(`Your biggest day was ${longDay(me.bestDay.day)}: ${minutesText(me.bestDay.minutes)} in one day.`, "hl") : line("That's your longest streak."));
      } else if (me.bestDay && me.bestDay.minutes >= 180) {
        add({ theme: 7, scene: "nether", ic: "flame", hot: 1, pri: 3, label: "Your biggest day", adv: ["Marathon Day", minutesText(me.bestDay.minutes)] },
          kicker("Your biggest day"), icon("calendar"), h("h2", { class: "wr-h", text: longDay(me.bestDay.day) }),
          line(`You played ${minutesText(me.bestDay.minutes)} that day, your longest of ${year ? "the year" : "these 2 months"}.`, "hl"));
      }
      if (me.mined) {
        const slide = add({ theme: 3, scene: "cave", ic: "pickaxe", hot: 1, pri: 1, label: "Blocks mined", adv: ["Master Miner", `${fmt(me.mined)} blocks mined`] },
          kicker("Blocks mined"), icon("pickaxe"), big(me.mined), line(blockCompare(me.mined)),
          me.minedPct >= 50 ? h("div", { class: "wr-pills" }, pill(beat(me.minedPct))) : null);
        slide.interact = (ctx) => mineSlide(ctx, { kicker: slide.children[0], block: "diamond", loot: "diamond" });
      }
      if (me.placed) add({ theme: 4, scene: "hills", ic: "bricks", hot: 1, pri: 4, label: "Blocks placed", adv: ["Master Builder", `${fmt(me.placed)} blocks placed`] },
        kicker("Blocks placed"), icon("bricks"), big(me.placed), line(me.placed > me.mined ? "You built more than you broke. A true builder!" : "Block by block, you left your mark."),
        me.placedPct >= 50 ? h("div", { class: "wr-pills" }, pill(beat(me.placedPct))) : null);
      const pv = me.pvp, bw = me.bedwars;
      if (me.kills || me.bwWins || pv || bw) {
        const stats = [me.kills ? [me.kills, "mobs defeated"] : null, me.bwWins ? [me.bwWins, `Bedwars win${me.bwWins === 1 ? "" : "s"}`] : null, pv?.wins ? [pv.wins, `PvP win${pv.wins === 1 ? "" : "s"}`] : null].filter(Boolean).slice(0, 2);
        add({ theme: 5, scene: "end", ic: "sword", hot: 1, pri: 2, label: "In battle", adv: ["Mob Slayer", stats[0] ? `${fmt(stats[0][0])} ${stats[0][1]}` : "You joined the fight"] },
          kicker("In battle"), icon("sword"),
          stats.length ? h("div", { class: "wr-duo" }, ...stats.map(([n, t]) => h("div", {}, big(n), h("p", { class: "wr-unit", text: t })))) : h("h2", { class: "wr-h", text: "You joined the fight" }),
          h("div", { class: "wr-pills" }, pv ? pill(`${pv.matches} PvP match${pv.matches === 1 ? "" : "es"}`) : null, pv?.rating > 0 ? pill(`+${pv.rating} PvP rating`) : null,
            bw ? pill(`${bw.games} Bedwars game${bw.games === 1 ? "" : "s"}`) : null, bw?.beds > 0 ? pill(`${bw.beds} bed${bw.beds === 1 ? "" : "s"} destroyed`) : null,
            me.bwKills ? pill(`${fmt(me.bwKills)} Bedwars kills`) : null));
      }
      if (me.money > 0 || me.web.jobsDone || me.quests) add({ theme: 6, scene: "ocean", ic: "coin", hot: 1, pri: 3, label: "Money", adv: ["Treasure Hoarder", me.money > 0 ? `+${usd(me.money)} added to your balance` : "You kept busy"] },
        kicker("Money"), icon("coins"),
        me.money > 0 ? h("div", {}, big(me.money, { format: (v) => `+${usd(v)}` }), h("p", { class: "wr-unit", text: "added to your balance" })) : null,
        h("div", { class: "wr-pills" }, me.quests ? pill(`${fmt(me.quests)} quests done`) : null, me.web.jobsDone ? pill(`${me.web.jobsDone} #Jobs done (${usd(me.web.jobsEarned)})`) : null, me.web.trades ? pill(`${me.web.trades} trades`) : null));
      // how you compare with everyone else
      const cats = [["Playtime", me.playPct, me.hours > 0], ["Mining", me.minedPct, me.mined > 0], ["Building", me.placedPct, me.placed > 0],
        ["Fighting", me.killsPct, me.kills > 0], ["Earning", me.moneyPct, me.money > 0]]
        .filter(([, pct, has]) => has && Number.isFinite(pct)).sort((a, b) => b[1] - a[1]).slice(0, 4);
      if (cats.length >= 2 && cats[0][1] >= 50) {
        add({ theme: 0, scene: "night", ic: "heart", hot: 1, pri: 3, label: "How you stack up", adv: ["Top of the Class", `${cats[0][0]}: ${topPct(cats[0][1])}`] },
          kicker("How you stack up"), h("h2", { class: "wr-h", text: "Among all players" }),
          h("div", { class: "wr-rings" }, ...cats.map(([name, pct]) => ring(name, pct, topPct(pct)))),
          line(`Your strongest: ${cats[0][0].toLowerCase()}, ${cats[0][1] >= 100 ? "number one on the server" : `in the top ${Math.max(1, 100 - cats[0][1])}%`}.`, "hl"));
      }
      if (me.friends?.length) {
        const [f, ...rest] = me.friends;
        add({ theme: 7, scene: "hills", ic: "steve", hot: 1, pri: 2, label: "Your gaming partner", adv: ["Best Friends", `${f.name} · ${f.hours} hour${f.hours === 1 ? "" : "s"} together`] },
          kicker("Your gaming partner"), icon("users"), h("h2", { class: "wr-h wr-name", text: f.name }),
          line(`You played together for ${f.hours} hour${f.hours === 1 ? "" : "s"}.`, "hl"),
          me.friendCount > 1 ? line(`You shared the server with ${me.friendCount} different players.`) : null,
          rest.length ? h("div", { class: "wr-pills" }, ...rest.map((r) => pill(`${r.name} · ${r.hours}h`))) : null).fx = "burst";
      }
      if (me.pets || me.items >= 3) {
        add({ theme: 3, scene: "ocean", ic: "paw", pri: 6, label: "Along the way", adv: me.pets ? ["Animal Lover", `${me.pets.total} new pet${me.pets.total === 1 ? "" : "s"}`] : ["Collector", `${fmt(me.items)} new items`] },
          kicker("Along the way"), icon("paw"),
          h("h2", { class: "wr-h", text: me.pets ? `You welcomed ${me.pets.total} new pet${me.pets.total === 1 ? "" : "s"}` : `${fmt(me.items)} new items discovered` }),
          me.pets ? h("div", { class: "wr-pills" }, ...me.pets.names.map((n) => pill(n)), me.items >= 3 ? pill(`${fmt(me.items)} new items in your collection`) : null) : line("Another page filled in your collection book."));
      }
      if (me.achievements) {
        const slide = add({ theme: 0, scene: "end", ic: "trophy", hot: 1, pri: 1, label: "Achievements", adv: ["Trophy Hunter", `${me.achievements} achievement${me.achievements === 1 ? "" : "s"} unlocked`] },
          kicker("Achievements"), icon("trophy2"), big(me.achievements), h("p", { class: "wr-unit", text: `achievement${me.achievements === 1 ? "" : "s"} unlocked` }),
          me.rarest ? line(`Your rarest: ${me.rarest.name}. Only ${me.rarest.pct}% of players have it.`, "hl") : null,
          me.topAch?.length > 1 ? h("div", { class: "wr-pills" }, ...me.topAch.slice(1).map((a) => pill(`${a.name} · ${a.pct}% have it`))) : null);
        slide.fx = "burst";
        slide.interact = (ctx) => chestSlide(ctx, { kicker: slide.children[0] });
      }
      if (me.web.messages || me.web.dms || me.web.builds) add({ theme: 1, scene: "hills", ic: "chat", pri: 4, label: "In the community", adv: ["Chatterbox", `${fmt(me.web.messages + me.web.dms)} messages`] },
        kicker("In the community"), icon("chat"),
        big(me.web.messages + me.web.dms), h("p", { class: "wr-unit", text: "messages sent on the website" }),
        h("div", { class: "wr-pills" }, me.web.channel ? pill(`Favorite channel: #${me.web.channel}`) : null, me.web.reactions ? pill(`${fmt(me.web.reactions)} reactions on your messages`) : null,
          me.web.emoji && me.web.emoji.length <= 8 ? pill(`Your emoji: ${me.web.emoji}`) : null, me.web.builds ? pill(`${me.web.builds} build${me.web.builds === 1 ? "" : "s"} shared`) : null));
      // the player type: craft it from three things you did a lot
      const ing = [["pickaxe", "Pickaxe", me.minedPct, me.mined], ["bricks", "Bricks", me.placedPct, me.placed], ["sword", "Sword", me.killsPct, me.kills], ["coin", "Coin", me.moneyPct, me.money],
        ["clock", "Clock", me.playPct, me.hours], ["trophy", "Trophy", me.achievements ? 60 : 0, me.achievements], ["steve", "Friend", me.friends?.length ? 55 : 0, me.friends?.length], ["paw", "Pet", me.pets ? 50 : 0, me.pets]]
        .filter((x) => x[3] > 0).sort((a, b) => (b[2] || 0) - (a[2] || 0)).slice(0, 3);
      for (const extra of [["clock", "Clock"], ["star", "Star"], ["heart", "Heart"]]) if (ing.length < 3 && !ing.some((x) => x[0] === extra[0])) ing.push([extra[0], extra[1]]);
      const slide = add({ theme: 4, scene: "cave", ic: "table", hot: 1, pri: 1, label: "Your player type", adv: [me.type.name.replace(/^The /, ""), "Your player type"] },
        kicker("Your player type"), h("div", { class: "wr-type" }, h("div", { class: "wr-type-ic" }, mcIcon(me.type.icon, 84)), h("h2", { class: "wr-h", text: me.type.name })), line(me.type.line),
        me.alsoType ? h("div", { class: "wr-pills" }, pill(`Also a bit of ${me.alsoType.name}`)) : null);
      slide.fx = "cannons";
      slide.interact = (ctx) => craftSlide(ctx, { kicker: slide.children[0], items: ing.map(([sprite, label]) => ({ sprite, label })), result: spriteFor(me.type.icon) });
    }
  }
  // the whole server
  add({ theme: 6, scene: "ocean", ic: "globe", hot: 1, pri: 1, label: "The whole server", adv: ["We Did It Together", `${fmt(sv.hours)} hours played as a server`] },
    kicker("And together…"), h("h2", { class: "wr-h", text: "The whole server" }),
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
  if (rows.length >= 3) add({ theme: 5, scene: "end", ic: "star", hot: 1, pri: 4, label: "Server leaders" }, kicker("Server leaders"), h("h2", { class: "wr-h", text: "Who did the most" }),
    h("ol", { class: "wr-top wr-lead" }, ...rows.map(([ic, label, who, val]) => h("li", { class: me && who.name === me.name ? "me" : "" },
      h("span", { class: "wr-rank" }, mcIcon(ic, 24)), h("span", { class: "wr-lead-who" }, h("b", { text: who.name }), h("small", { text: me && who.name === me.name ? `${label} · That's you!` : label })), h("span", { text: val(who.value) })))));
  if (sv.top?.length) add({ theme: 7, scene: "night", ic: "diamond", hot: 1, pri: 5, label: "Top players" }, kicker("Most time played"), h("h2", { class: "wr-h", text: "Top players" }),
    h("ol", { class: "wr-top" }, ...sv.top.map((t, i) => h("li", { class: me && t.name === me.name ? "me" : "" }, h("span", { class: "wr-rank", text: String(i + 1) }), h("b", { text: t.name }), h("span", { text: `${t.hours}h` })))),
    sv.busiestDay ? line(`Busiest day: ${longDay(sv.busiestDay.day)}, with ${sv.busiestDay.peak} players online at once.`) : null);
  slides.push({ theme: THEMES[2], scene: "hills", share: true, fx: "cannons", children: [], pri: 99, label: "Share" });
  return slides;
}

// ===================================================================
// The share card (a 1080x1920 picture, in the style of the game: pixel sky, advancement-style rows, your XP level)
// ===================================================================
function shareCanvas(d, period, { level = 0, xp = 0 } = {}) {
  const W = 1080, H = 1920;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  const PIXFONT = '"Jersey 15", "Courier New", monospace';
  const font = (size) => `${size}px ${PIXFONT}`;
  // the night sky and hills (the same world as the slides)
  PIXEL.night(g, { W, H, t: 3.2, beat: 0, a: 1, u: 12, boost: 0, cur: [[47, 224, 180], [111, 208, 255], [169, 139, 255]] });
  const shade = g.createLinearGradient(0, 0, 0, H); shade.addColorStop(0, "rgba(0,0,0,.25)"); shade.addColorStop(0.25, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,.1)");
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const text = (txt, x, y, size, col, { shadow = Math.max(3, Math.round(size / 14)), align = "left" } = {}) => {
    g.font = font(size); g.textAlign = align;
    g.fillStyle = "rgba(0,0,0,.6)"; g.fillText(txt, x + shadow, y + shadow);
    g.fillStyle = col; g.fillText(txt, x, y);
  };
  const fit = (txt, maxW, size, min = 40) => { let n = size; g.font = font(n); while (g.measureText(txt).width > maxW && n > min) { n -= 4; g.font = font(n); } let t = txt; while (g.measureText(t).width > maxW && t.length > 3) t = `${t.slice(0, -2)}…`; return [t, n]; };
  const bevel = (x, y, w, hh, fill, light, dark, b = 6) => {
    g.fillStyle = fill; g.fillRect(x, y, w, hh);
    g.fillStyle = light; g.fillRect(x, y, w, b); g.fillRect(x, y, b, hh);
    g.fillStyle = dark; g.fillRect(x, y + hh - b, w, b); g.fillRect(x + w - b, y, b, hh);
  };
  const icon = (name, x, y, size) => { g.imageSmoothingEnabled = false; g.drawImage(sprite(name), x, y, size, size); };

  // title
  icon("star", 80, 84, 84);
  text("GALAXY WRAPPED", 188, 160, 92, "#ffe14a");
  text(period.short, 84, 372, 250, "#ffffff", { shadow: 14 });
  const me = d.me, name = me ? me.name : "GalaxySMP";
  g.font = font(76);
  const [nm] = fit(name, 800, 76, 44);
  const tw = Math.ceil(g.measureText(nm).width);
  bevel(84, 420, tw + 70, 110, "rgba(10,6,30,.82)", "rgba(255,255,255,.2)", "rgba(0,0,0,.45)", 6);
  text(nm, 119, 502, 76, "#ffffff", { shadow: 5 });
  if (me && !me.quiet && me.playPct >= 50) {
    const tag = me.rank && me.rank <= 10 && me.ranked >= 5 ? `#${me.rank} most time played` : `Top ${Math.max(1, 100 - me.playPct)}% in playtime`;
    text(tag, 90, 590, 54, "#7dffe9");
  }
  // the rows, like the advancement boxes in the game
  const rows = me && !me.quiet ? [
    ["Hours played", String(me.hours), "clock"], ["Blocks mined", fmt(me.mined), "pickaxe"], ["Blocks placed", fmt(me.placed), "bricks"],
    me.friends?.[0] ? ["Played most with", me.friends[0].name, "steve"] : ["Days played", String(me.days), "sun"],
    ["Player type", me.type.name.replace(/^The /, ""), spriteFor(me.type.icon)],
  ] : [["Server hours", fmt(d.server.hours), "clock"], ["Blocks mined", fmt(d.server.mined), "pickaxe"], ["Players", fmt(d.server.players), "steve"]];
  let y = 650;
  const rowH = 168, gap = 20;
  rows.forEach(([k, v, ic], n) => {
    const last = me && !me.quiet && n === rows.length - 1;
    bevel(70, y, 940, rowH, last ? "rgba(46,18,92,.94)" : "rgba(14,8,34,.9)", last ? "#ffd84f" : "#6a3cf0", last ? "#b8860b" : "#2a1070", 6);
    bevel(96, y + 24, 120, 120, "#373737", "#1c1c1c", "#c6c6c6", 6);               // an inventory slot
    icon(ic, 112, y + 40, 88);
    text(k.toUpperCase(), 250, y + 62, 40, last ? "#ffd84f" : "#a7a1c8", { shadow: 3 });
    const [val, size] = fit(v, 710, 98, 52);
    text(val, 250, y + 140, size, "#ffffff", { shadow: 5 });
    y += rowH + gap;
  });
  // your XP level from the little games (only if you collected some)
  const ly = y + 14;
  if (xp > 0) {
  bevel(70, ly, 940, 110, "rgba(10,6,30,.82)", "rgba(255,255,255,.18)", "rgba(0,0,0,.45)", 6);
  icon("xp", 96, ly + 20, 70);
  text(`LEVEL ${level}`, 190, ly + 70, 54, "#8dff6a", { shadow: 4 });
  text(`${xp} XP collected`, 190, ly + 100, 34, "#c9c4e8", { shadow: 3 });
  const segs = 20, need = 6 + level * 3, fill = Math.round((Math.min(xp, 999) % need) / need * segs) || (xp ? 1 : 0);
  for (let k = 0; k < segs; k++) { g.fillStyle = k < fill ? "#6dd34a" : "#2a2a36"; g.fillRect(560 + k * 22, ly + 40, 18, 30); if (k < fill) { g.fillStyle = "#b8f56a"; g.fillRect(560 + k * 22, ly + 40, 18, 8); } }
  }
  // footer
  bevel(70, 1790, 940, 96, "rgba(10,6,30,.88)", "rgba(255,255,255,.2)", "rgba(0,0,0,.5)", 6);
  text("galaxymc.us/wrapped", 112, 1856, 62, "#ffffff", { shadow: 4 });
  icon("star", 900, 1806, 64);
  return c;
}

// ===================================================================
// The player
// ===================================================================
const DURATION = 7000;

function play(d, period) {
  const slides = buildSlides(d, period);
  const music = new Music({ muted: () => muted });
  const sfx = new Sfx({ muted: () => muted });
  const hud = new Hud();
  const still = reduced();
  if (still) hud.tip.remove();                    // (no orbs float around when motion is reduced)
  let i = -1, timer = null, fxTimer = null, rewindTimer = null, started = 0, left = DURATION, paused = false, timing = false, shared = null, pings = 0, cur = { s: null, card: null };
  const slideTimers = new Set();
  const bars = h("div", { class: "wr-bars" }, ...slides.map(() => h("span", {}, h("i"))));
  const stage = h("div", { class: "wr-stage" });
  const sky = h("canvas", { class: "wr-sky", "aria-hidden": "true" });
  const confetti = h("canvas", { class: "wr-fx", "aria-hidden": "true" });
  const bg = h("div", { class: "wr-bg" }, h("div", { class: "wr-orbs" }, h("i", { class: "b1" }), h("i", { class: "b2" }), h("i", { class: "b3" }), h("i", { class: "b4" })), sky);
  const flash = h("div", { class: "wr-flash", "aria-hidden": "true" });
  const layer = h("div", { class: "wr-layer" });                      // XP orbs and pop-ups: above the tap zones
  const rew = h("div", { class: "wr-rew", "aria-hidden": "true" }, h("b", { text: "◀◀ REWIND" }));
  const muteBtn = h("button", { class: "wr-ctl", type: "button", "aria-label": "Mute music" });
  const closeBtn = h("button", { class: "wr-ctl", type: "button", "aria-label": "Close" }, iconEl("close"));
  const drawMute = () => { muteBtn.replaceChildren(h("span", { class: "wr-mute-ic", text: muted ? "Music off" : "Music on" })); muteBtn.setAttribute("aria-pressed", String(!muted)); };
  drawMute();
  const top = h("div", { class: "wr-top-bar" }, bars, h("div", { class: "wr-ctls" }, h("span", { class: "wr-brand" }, mcIcon("star", 20), period.title), muteBtn, closeBtn));
  const ov = h("div", { class: "wr-overlay", role: "dialog", "aria-modal": "true", "aria-label": period.title }, bg, top, stage,
    h("button", { class: "wr-tap prev", type: "button", "aria-label": "Previous" }), h("button", { class: "wr-tap next", type: "button", "aria-label": "Next" }), layer, hud.el, rew, flash, confetti);
  document.body.append(ov);
  document.body.classList.add("wr-open");
  const fx = makeFx(sky, confetti, bg, still);
  try { document.fonts?.load('48px "Jersey 15"'); } catch { /* the card falls back to another font */ }
  music.onBeat = (k) => fx.pulse(k);
  // a burst of colour when the music drops (and when a block breaks)
  const doFlash = (strong = false) => {
    if (still) return;
    flash.classList.remove("go", "big"); void flash.offsetWidth;
    flash.classList.add("go"); if (strong) flash.classList.add("big");
  };
  music.onDrop = () => { fx.pulse(1.6); fx.warp(); doFlash(true); };
  const onResize = () => { fx.resize(); if (cur?.card) fitSlide(stage, cur.card); };
  window.addEventListener("resize", onResize);
  document.fonts?.ready.then(() => { if (cur?.card) fitSlide(stage, cur.card); });   // the pixel font changes the sizes a little
  ov.addEventListener("pointerdown", () => sfx.unlock());
  // the card for the last slide is drawn in the background, so the slide opens without a stutter
  const getShare = () => {
    if (!shared || shared.xp !== hud.total) { const canvas = shareCanvas(d, period, { level: hud.level, xp: hud.total }); shared = { canvas, url: canvas.toDataURL("image/png"), xp: hud.total }; }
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
  const startTimer = (ms) => { left = ms; started = Date.now(); runBar(ms); timer = setTimeout(() => show(i + 1), ms); timing = true; };

  // ----- XP: orbs you tap fly into the bar at the bottom -----
  function giveXp(n, from) {
    const [x0, y0] = Array.isArray(from) ? from : from ? centerOf(from) : [innerWidth / 2, innerHeight / 2], [x1, y1] = hud.target();
    const land = () => {
      const up = hud.add(n); sfx.xp(pings++);
      if (up) { sfx.levelUp(); fx.pop(x1, y1); fx.burst(x1, y1, 22, { power: 320, cols: ["#6dd34a", "#b8f56a", "#f4ffd0", "#ffd84f"] }); }
    };
    const tag = h("span", { class: "wr-plus", text: `+${n} XP`, style: `left:${x0}px;top:${y0}px` });
    layer.append(tag); setTimeout(() => tag.remove(), 1000);
    const orb = h("span", { class: "wr-fly", style: `left:${x0 - 14}px;top:${y0 - 14}px` }, spriteEl("xp", 28));
    layer.append(orb);
    if (still || !orb.animate) { orb.remove(); land(); return; }
    const a = orb.animate([{ transform: "translate(0,0) scale(1.5)" }, { transform: `translate(${(x1 - x0) * 0.25}px,${(y1 - y0) * 0.1 - 50}px) scale(1.1)`, offset: 0.35 }, { transform: `translate(${x1 - x0}px,${y1 - y0}px) scale(.5)` }], { duration: 640, easing: "cubic-bezier(.5,0,.8,.5)" });
    a.onfinish = () => { orb.remove(); land(); };
  }
  function startOrbs(s) {
    if (still || s.share || i === 0) return;
    [1700, 3500, 5200].forEach((ms) => ctx.later(() => {
      if (i < 1) return;
      layer.append(makeOrb((el) => {
        const [x, y] = centerOf(el); el.remove();
        fx.burst(x, y, 9, { power: 220, life: [0.4, 0.8], cols: ["#6dd34a", "#b8f56a", "#f4ffd0"] });
        giveXp(2, [x, y]);
      }));
    }, ms));
  }
  function startAdv(s) {
    if (!s.adv || s.share || i === 0) return;
    ctx.later(() => { sfx.toast(); advancement(layer, { title: s.adv[0], desc: s.adv[1], icon: s.ic }); }, 1100);
  }
  // numbers count up, the parts of the slide come in one after another, the headings type in
  function prepare(card) {
    [...card.children].forEach((c, n) => c.style.setProperty("--i", String(n)));
    for (const box of card.querySelectorAll(".wr-pills, .wr-top, .wr-grid, .wr-duo, .wr-share, .wr-rings")) [...box.children].forEach((c, n) => c.style.setProperty("--j", String(n)));
    card.querySelectorAll(".wr-title, .wr-h").forEach((el) => { splitWords(el); fitHeading(el); });
    fitSlide(stage, card);
    card.querySelectorAll(".wr-big").forEach((el) => {
      const cs = getComputedStyle(el);
      const delay = 350 + (Number(cs.getPropertyValue("--i")) || 0) * 140 + (Number(cs.getPropertyValue("--j")) || 0) * 110;
      el._count(delay, () => { el.classList.add("done"); if (!still) { const [x, y] = centerOf(el); fx.pop(x, y); } });
    });
  }
  // a game is finished: the result takes the game's place
  function reveal() {
    const { s, card } = cur;
    if (!s || !card || card.dataset.revealed) return;
    card.dataset.revealed = "1"; s.done = true;
    const [keep, ...rest] = s.children.filter(Boolean);
    for (const c of [...card.children]) if (c !== keep) c.remove();
    card.append(...rest);
    card.classList.remove("is-game");
    prepare(card);
    if (s.fx === "burst") ctx.later(() => { const { w, h: ht } = fx.size(); fx.burst(w / 2, ht * 0.36, 34); }, 600);
    startTimer(DURATION - 1000); startAdv(s); startOrbs(s);
  }
  const ctx = {
    get fx() { return fx; }, sfx, still, centerOf, xp: giveXp, flash: doFlash, reveal,
    later: (fn, ms) => { const id = setTimeout(() => { slideTimers.delete(id); fn(); }, ms); slideTimers.add(id); return id; },
    every: (fn, ms) => { const id = setInterval(fn, ms); slideTimers.add(id); return id; },
    shake: () => { if (still) return; ov.classList.remove("shake"); void ov.offsetWidth; ov.classList.add("shake"); },
  };
  // the hotbar: up to 9 parts of the recap you can jump to
  const hot = slides.map((s, k) => ({ s, k })).filter(({ s }) => s.hot).sort((a, b) => a.s.pri - b.s.pri || a.k - b.k).slice(0, 9).sort((a, b) => a.k - b.k);
  hud.setSlots(hot.map(({ s, k }) => ({ index: k, icon: s.ic, label: s.label })), (k) => { sfx.unlock(); sfx.click(); show(k); });

  function show(k, force = false) {
    const next = Math.max(0, Math.min(slides.length - 1, k)), prev = i;
    if (next === i && !force) return;           // tapping "next" on the last slide shouldn't replay it
    clearTimeout(timer); clearTimeout(fxTimer);
    for (const id of slideTimers) { clearTimeout(id); clearInterval(id); }
    slideTimers.clear();
    layer.querySelectorAll(".wr-orb, .wr-adv").forEach((x) => x.remove());
    timing = false; paused = false; ov.classList.remove("paused", "shake");
    const dir = next >= i ? 1 : -1;
    i = next;
    const s = slides[i];
    const [c0, c1, c2, c3] = s.theme;
    ov.style.setProperty("--c0", c0); ov.style.setProperty("--c1", c1); ov.style.setProperty("--c2", c2); ov.style.setProperty("--c3", c3); ov.style.setProperty("--hi", lighten(c3, 0.5));
    fx.setColors(c1, c2, c3); fx.setScene(s.scene || "night");
    if (prev >= 0) fx.wipe();
    ov.classList.toggle("no-hud", i === 0 || Boolean(s.share));
    hud.select(i);
    // the old slide leaves in the direction we're moving, the new one comes in behind it
    for (const gone of stage.querySelectorAll(".wr-slide.out")) gone.remove();
    for (const old of stage.querySelectorAll(".wr-slide")) {
      old.querySelectorAll(".wr-big").forEach((el) => el._stop?.());
      if (still) old.remove(); else { old.style.setProperty("--dir", String(dir)); old.classList.add("out"); setTimeout(() => old.remove(), 380); }
    }
    // every slide types its headings in with a different style
    const game = Boolean(s.interact) && !s.done && !still;
    const card = h("div", { class: `wr-slide t${i === 0 ? 4 : i % 4}${s.share ? " is-share" : ""}${game ? " is-game" : ""}` });
    card.style.setProperty("--dir", String(dir));
    cur = { s, card };
    if (s.share) card.append(...shareSlide());
    else if (game) card.append(...s.interact(ctx).filter(Boolean));
    else card.append(...s.children.filter(Boolean));
    stage.append(card);
    prepare(card);
    setBars();
    left = DURATION;
    if (game) bars.children[i].classList.add("on");               // a game waits for you; the timer starts when it's done
    else if (!s.share && i > 0) { startTimer(DURATION); startAdv(s); startOrbs(s); }
    if (s.fx === "cannons") fxTimer = setTimeout(() => fx.cannons(), 650);
    else if (s.fx === "burst" && !game) fxTimer = setTimeout(() => { const { w, h: ht } = fx.size(); fx.burst(w / 2, ht * 0.36, 34); }, 750);
    if (i === 0) {
      card.append(h("button", { class: "btn wr-go", type: "button", text: "Let's go", onclick: (e) => {
        e.stopPropagation(); music.start(); sfx.unlock(); sfx.pop();
        const [x, y] = centerOf(e.currentTarget); fx.burst(x, y, 40, { power: 460 }); fx.warp(); fx.pulse(1.4); doFlash(true);
        show(1);
      } }));
    } else if (i === 1) setTimeout(() => { try { getShare(); } catch { /* the card is made again when it's needed */ } }, 1200);
  }

  // "Watch again" rewinds like an old video tape
  function rewind() {
    if (still) { show(1); return; }
    sfx.unlock(); sfx.rewind();
    ov.classList.add("rewinding");
    [...bars.children].forEach((b) => { const f = b.firstChild; void f.offsetWidth; f.style.transition = "width .9s linear"; f.style.width = "0%"; });
    clearTimeout(rewindTimer);
    rewindTimer = setTimeout(() => { ov.classList.remove("rewinding"); show(1); }, 1000);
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
    again.addEventListener("click", (e) => { e.stopPropagation(); rewind(); });
    return [kicker("That's a wrap!"), h("div", { class: "wr-card-wrap" }, card),
      h("div", { class: "wr-share" }, saveBtn, d.me && !period.preview ? postBtn : null, again)];
  }

  function pause() {
    if (paused || !timing) return;
    paused = true; ov.classList.add("paused"); clearTimeout(timer); freezeBar(); left -= Date.now() - started;
  }
  function resume() {
    if (!paused) return;
    paused = false; ov.classList.remove("paused"); started = Date.now(); runBar(Math.max(200, left)); timer = setTimeout(() => show(i + 1), Math.max(200, left));
  }
  function close() {
    clearTimeout(timer); clearTimeout(fxTimer); clearTimeout(rewindTimer);
    for (const id of slideTimers) { clearTimeout(id); clearInterval(id); }
    slideTimers.clear(); music.stop(); sfx.stop(); fx.stop();
    document.body.classList.remove("wr-open");
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("resize", onResize);
    if (still) ov.remove(); else { ov.classList.add("closing"); setTimeout(() => ov.remove(), 300); }
  }
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if ((e.key === " " || e.key === "Enter") && e.target instanceof Element && e.target.closest("button, a")) return;   // let a focused button do its own thing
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
      sfx.unlock();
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
  const SPLASH = ["Now with XP!", "Tap the green orbs!", "Mine it!", "Beware of creepers!", "100% pixels!", "Craft your type!", "Level up!"];
  const sky = h("canvas", { class: "wr-hero-sky", "aria-hidden": "true" });
  // three blocks that float above the grass: poke one for a crunch
  const heroSfx = new Sfx({ muted: () => muted });
  const blocks = h("div", { class: "wr-fblocks" });
  const hero = h("section", { class: "wr-hero" }, sky,
    h("div", { class: "wr-hero-in" },
      h("span", { class: "wr-hero-k" }, mcIcon("star", 22), "Galaxy Wrapped"),
      featured ? h("h1", { text: featured.kind === "year" ? `Your ${featured.short} is here` : `Your ${featured.short} recap is here` })
        : h("h1", { text: "Your time on GalaxySMP, wrapped up" }),
      h("p", { text: featured ? `${featured.range}: your playtime, blocks, best friend on the server, your player type and the whole server's story. Tap, mine and craft along the way.`
        : "Every 2 months you get a recap of what you did on GalaxySMP, and every December a big one for the whole year. With music, little games, and a card to share." }),
      featured ? h("button", { class: "btn wr-play", type: "button", onclick: () => open(featured.key) }, "Play my recap")
        : d.next ? h("p", { class: "wr-next", text: `Next: ${d.next.title}, out ${new Date(`${d.next.release}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}` }) : null),
    h("span", { class: "wr-splash", "aria-hidden": "true", text: SPLASH[Math.floor(Math.random() * SPLASH.length)] }), blocks);
  for (const [name, left, delay] of [["grass", "6%", "0s"], ["diamond", "calc(50% - 32px)", "-.9s"], ["gold", "calc(94% - 64px)", "-1.8s"]]) {
    const b = h("button", { class: "wr-fblock", type: "button", "aria-label": `Poke the ${name} block`, style: `left:${left};--d:${delay}` }, pic(isoBlock(name, 96), 64));
    b.addEventListener("click", () => {
      heroSfx.unlock(); heroSfx.breakBlock();
      const r = b.getBoundingClientRect(), hr = hero.getBoundingClientRect();
      for (const col of blockColors(name).concat(blockColors(name))) {
        const chip = h("i", { class: "wr-chip", style: `left:${r.left - hr.left + r.width / 2}px;top:${r.top - hr.top + r.height / 2}px;background:${col}` });
        hero.append(chip);
        const dx = (Math.random() - 0.5) * 150, dy = -30 - Math.random() * 90;
        if (chip.animate) chip.animate([{ transform: "translate(0,0)", opacity: 1 }, { transform: `translate(${dx}px,${dy}px)`, opacity: 1, offset: 0.45 }, { transform: `translate(${dx * 1.4}px,${dy + 130}px)`, opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = () => chip.remove();
        else chip.remove();
      }
      b.classList.add("pop"); setTimeout(() => b.classList.remove("pop"), 1300);
    });
    blocks.append(b);
  }
  // the pixel night sky behind the title (drawn once, and again if the box changes size)
  const paintHero = () => {
    const w = hero.clientWidth, ht = hero.clientHeight;
    if (!w || !ht) return;
    sky.width = w; sky.height = ht;
    const g = sky.getContext("2d");
    g.imageSmoothingEnabled = false;
    PIXEL.night(g, { W: w, H: ht, t: 4, beat: 0, a: 1, u: 6, boost: 0, cur: [[47, 224, 180], [111, 208, 255], [169, 139, 255]] });
  };
  if ("ResizeObserver" in window) new ResizeObserver(paintHero).observe(hero); else window.addEventListener("resize", paintHero);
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
