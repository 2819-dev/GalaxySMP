// Draws a logo from its recipe (spec) on a canvas, and writes the PNG that is saved. Used by the logo maker (logos.js).
// The PNG is written here instead of by the browser so the game server can read it quickly: 8-bit RGB or RGBA, and every
// row uses a simple filter (none, sub or up). GalaxyLink's logosigns.py reads exactly that.
import { ICONS } from "/biz/logo-icons.js";

export const FONTS = {
  modern: ["Modern", "LogoPoppins", "/fonts/logo/poppins.woff2", 700], wide: ["Wide", "LogoUnbounded", "/fonts/unbounded-var.woff2", 800],
  tall: ["Tall", "LogoBebas", "/fonts/logo/bebas.woff2", 400], strong: ["Strong", "LogoOswald", "/fonts/logo/oswald.woff2", 700],
  classic: ["Classic", "LogoPlayfair", "/fonts/logo/playfair.woff2", 700], roman: ["Roman", "LogoCinzel", "/fonts/logo/cinzel.woff2", 700],
  script: ["Script", "LogoPacifico", "/fonts/logo/pacifico.woff2", 400], retro: ["Retro", "LogoRighteous", "/fonts/logo/righteous.woff2", 400],
  pixel: ["Pixel", "LogoJersey", "/fonts/jersey-15.woff2", 400],
  round: ["Round", "LogoFredoka", "/fonts/logo/fredoka.woff2", 700], slab: ["Slab", "LogoAlfa", "/fonts/logo/alfaslab.woff2", 400],
  block: ["Block", "LogoBungee", "/fonts/logo/bungee.woff2", 400], tech: ["Tech", "LogoRusso", "/fonts/logo/russo.woff2", 400],
  stencil: ["Stencil", "LogoBlackOps", "/fonts/logo/blackops.woff2", 400], comic: ["Comic", "LogoBangers", "/fonts/logo/bangers.woff2", 400],
  diner: ["Diner", "LogoLobster", "/fonts/logo/lobster.woff2", 400], fancy: ["Fancy", "LogoVibes", "/fonts/logo/greatvibes.woff2", 400],
  neon: ["Neon", "LogoMonoton", "/fonts/logo/monoton.woff2", 400],
};
export const CURSIVE = new Set(["script", "diner", "fancy"]);   // joined letters: never in capitals, no letter spacing, and the tagline uses a plain font
export const RATIOS = { sq: ["Square", 768, 768], wide: ["Wide", 1024, 512], xwide: ["Extra wide", 1024, 340] };
export const LAYOUTS = { stack: "Icon on top", side: "Icon beside", badge: "Badge", mark: "Icon only", word: "Name only", seal: "Round seal", arch: "Arched name", ribbon: "Ribbon", crest: "Crest", split: "Two parts" };
export const SHAPES = { none: "None", circle: "Circle", ring: "Ring", rounded: "Rounded", square: "Square", shield: "Shield", hexagon: "Hexagon", diamond: "Diamond", octagon: "Octagon", burst: "Starburst", scallop: "Scallop", arch: "Arch" };
export const BACKS = { solid: "Plain", fade: "Fade", glow: "Glow", rays: "Sun rays", stripes: "Stripes", dots: "Dots", checks: "Checks", split: "Diagonal" };
export const BORDERS = { none: "None", line: "Line", double: "Double line", thick: "Thick", corners: "Corners" };
export const EFFECTS = { none: "Plain", shadow: "Shadow", outline: "Outline", block: "3D", glow: "Glow" };
export const TRIMS = { none: "None", lines: "Lines", stars: "Stars", dots: "Dots" };
// [background, shape, icon, text]
export const PALETTES = [
  ["#0f1b3d", "#2457eb", "#ffffff", "#ffffff"], ["#ffffff", "#2457eb", "#ffffff", "#0f1b3d"], ["#111111", "#f5b800", "#111111", "#ffffff"], ["#ffffff", "#111111", "#ffffff", "#111111"],
  ["#0e3b2e", "#e9c46a", "#0e3b2e", "#fdf6e3"], ["#fdf6e3", "#1f6f54", "#fdf6e3", "#173f32"], ["#b3261e", "#ffffff", "#b3261e", "#ffffff"], ["#fff4ec", "#d9480f", "#ffffff", "#5c1f07"],
  ["#2b2118", "#c98a3d", "#2b2118", "#f4e3c8"], ["#eaf6fb", "#0b7fab", "#ffffff", "#083c52"], ["#3a1d5c", "#c9a7f5", "#3a1d5c", "#ffffff"], ["#fde8ef", "#c2255c", "#ffffff", "#5e1230"],
  ["#1f2933", "#9fb3c8", "#1f2933", "#f0f4f8"], ["#f5b800", "#111111", "#f5b800", "#111111"],
  ["#12372a", "#fbfada", "#12372a", "#fbfada"], ["#f7f1e5", "#a4351f", "#f7f1e5", "#3b2417"], ["#0b2545", "#8ecae6", "#0b2545", "#ffffff"], ["#e8f3ec", "#2d8a4e", "#ffffff", "#12372a"],
  ["#4a1c1c", "#f0c9a0", "#4a1c1c", "#fff3e6"], ["#ffffff", "#e0452f", "#ffffff", "#1c1c1c"], ["#22223b", "#f2a65a", "#22223b", "#f8f4ec"], ["#f3eefc", "#5b3aa6", "#ffffff", "#2c1a57"],
  ["#005f73", "#ffd166", "#003844", "#ffffff"], ["#fff8d6", "#1d4ed8", "#ffffff", "#14285a"],
];
export const DEFAULT = { v: 1, ratio: "sq", layout: "stack", name: "", tag: "", mark: "icon", icon: "storefront", shape: "circle", font: "modern", caps: false, clear: false,
  bgs: "solid", bg2: "", border: "none", fx: "none", ec: "", trim: "none", sp: 0, isz: 100, tsz: 100, ini: "", px: null,
  bg: PALETTES[0][0], sc: PALETTES[0][1], ic: PALETTES[0][2], tc: PALETTES[0][3] };

const HEX = /^#[0-9a-f]{6}$/i;
export const PIXEL_SIZES = [16, 32], PIXEL_KEYS = "0123456789ab";   // a drawn icon: { n, c: [up to 12 colors], d: n * n characters, "." is empty }
export function normPixels(p) {
  if (!p || !PIXEL_SIZES.includes(p.n) || typeof p.d !== "string" || p.d.length !== p.n * p.n || !Array.isArray(p.c)) return null;
  const c = p.c.slice(0, PIXEL_KEYS.length).map((x) => (HEX.test(x) ? x : "#000000"));
  return { n: p.n, c, d: p.d.replace(/[^.]/g, (x) => { const i = PIXEL_KEYS.indexOf(x); return i >= 0 && i < c.length ? x : "."; }) };
}
export function normSpec(s) {
  const o = { ...DEFAULT, ...(s && typeof s === "object" ? s : {}) };
  const pick = (k, set) => { if (!Object.hasOwn(set, o[k])) o[k] = DEFAULT[k]; };
  pick("ratio", RATIOS); pick("layout", LAYOUTS); pick("shape", SHAPES); pick("font", FONTS); pick("icon", ICONS);
  pick("bgs", BACKS); pick("border", BORDERS); pick("fx", EFFECTS); pick("trim", TRIMS);
  for (const k of ["bg2", "ec"]) if (!HEX.test(o[k])) o[k] = "";   // empty: worked out from the other colors
  for (const [k, lo, hi] of [["sp", 0, 30], ["isz", 60, 140], ["tsz", 50, 100]]) { const n = Math.round(Number(o[k])); o[k] = Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : DEFAULT[k]; }
  o.px = normPixels(o.px); o.ini = String(o.ini || "").slice(0, 3);
  for (const k of ["bg", "sc", "ic", "tc"]) if (!HEX.test(o[k])) o[k] = DEFAULT[k];
  if (!["icon", "letters", "pixels"].includes(o.mark) || (o.mark === "pixels" && !o.px)) o.mark = "icon";
  o.name = String(o.name || "").slice(0, 28); o.tag = String(o.tag || "").slice(0, 40); o.caps = Boolean(o.caps); o.clear = Boolean(o.clear);
  return o;
}

const loaded = new Map();
export function loadFont(id) {
  const [, family, src, weight] = FONTS[id] || FONTS.modern;
  if (!loaded.has(family)) {
    const f = new FontFace(family, `url("${src}")`, { weight: family === "LogoUnbounded" ? "200 900" : String(weight) });
    loaded.set(family, f.load().then((x) => { document.fonts.add(x); }).catch(() => { loaded.delete(family); }));
  }
  return loaded.get(family);
}
// the fonts one logo uses, or every font
export const loadFonts = (s) => Promise.all((s ? [s.font, CURSIVE.has(s.font) ? "modern" : s.font === "neon" ? "wide" : s.font] : Object.keys(FONTS)).map(loadFont));
const fontCss = (id, px) => { const [, family, , w] = FONTS[id]; return `${w} ${px}px ${family}, "Inter", sans-serif`; };

export const initials = (name) => {
  const w = String(name || "").replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "G").slice(0, 1)).toUpperCase();
};

// ---------- colors ----------
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("")}`; };
const nudge = (c, k) => (lum(c) > 0.35 ? mix(c, "#000000", k) : mix(c, "#ffffff", k));   // a little darker, or lighter when it's dark
export const secondBack = (s) => s.bg2 || nudge(s.bg, s.bgs === "fade" || s.bgs === "glow" ? 0.22 : 0.08);
export const effectColor = (s, colour = nameOn(s)[0], ground = nameOn(s)[1]) => s.ec || (s.fx === "glow" ? colour : ground === s.bg && contrast(s.sc, ground) > 1.4 && contrast(s.sc, colour) > 1.6 ? s.sc : mix(ground, lum(ground) > 0.12 ? "#000000" : "#ffffff", 0.42));
// what the name is drawn on: [its color, the color behind it]
const PANEL = new Set(["badge", "seal", "ribbon", "crest"]);
export const nameOn = (s) => (PANEL.has(s.layout) ? [s.ic, s.sc] : [s.tc, s.bg]);

// ---------- words ----------
// every way to break a name into 1 to n lines (a name has few words, so this stays small)
function breaks(words, n) {
  if (n <= 1 || words.length < 2) return [[words.join(" ")]];
  const out = [[words.join(" ")]];
  for (let i = 1; i < words.length; i++) for (const rest of breaks(words.slice(i), n - 1)) out.push([words.slice(0, i).join(" "), ...rest]);
  return out;
}
// the biggest text that fits a box: { px, lines, h }. Real glyph bounds are used, so tall and script fonts are never cut off.
// `sp` is the space added between letters, in hundredths of the letter size.
function fit(ctx, font, text, w, h, maxLines, sp = 0) {
  let best = { px: 0, lines: [], h: 0 };
  ctx.font = fontCss(font, 100);
  const lead = CURSIVE.has(font) ? 1.3 : font === "tall" || font === "pixel" ? 0.95 : 1.08;
  for (const lines of breaks(String(text).trim().split(/\s+/), maxLines)) {
    const ms = lines.map((l) => ctx.measureText(l));
    const wide = Math.max(...ms.map((m, i) => Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + ([...lines[i]].length - 1) * sp), 1);
    const up = ms[0].actualBoundingBoxAscent, down = ms.at(-1).actualBoundingBoxDescent;
    const tall = up + down + (lines.length - 1) * 100 * lead;
    const px = Math.min(w / wide, h / tall) * 100;
    if (px > best.px) best = { px, lines, up: (up * px) / 100, lead: px * lead, h: (tall * px) / 100, w: (wide * px) / 100 };
  }
  return best;
}
const shrink = (f, k) => (k === 1 ? f : { ...f, px: f.px * k, up: f.up * k, lead: f.lead * k, h: f.h * k, w: f.w * k });
// draws words with an effect. `put(kind, dx, dy)` puts the letters on the canvas once, filled or stroked, moved a little.
function paint(ctx, put, px, colour, fx, ec) {
  ctx.save(); ctx.lineJoin = "round"; ctx.fillStyle = ec; ctx.strokeStyle = ec;
  if (fx === "shadow") put("fill", px * 0.05, px * 0.06);
  else if (fx === "outline") { ctx.lineWidth = px * 0.15; put("stroke", 0, 0); }
  else if (fx === "block") { const n = Math.max(3, Math.round(px * 0.09)); for (let i = n; i > 0; i--) put("fill", i * 0.8, i); }
  else if (fx === "glow") { ctx.shadowColor = ec; ctx.shadowBlur = px * 0.32 * ctx.getTransform().a; ctx.fillStyle = colour; put("fill", 0, 0); put("fill", 0, 0); }
  ctx.restore(); ctx.save(); ctx.fillStyle = colour; put("fill", 0, 0); ctx.restore();
}
function drawText(ctx, font, f, cx, top, colour, align = "center", { sp = 0, fx = "none", ec = "" } = {}) {
  ctx.font = fontCss(font, f.px); ctx.textBaseline = "alphabetic"; ctx.textAlign = sp ? "left" : align;
  const gap = (sp * f.px) / 100;
  paint(ctx, (kind, dx, dy) => f.lines.forEach((l, i) => {
    const y = top + f.up + i * f.lead + dy, go = kind === "stroke" ? "strokeText" : "fillText";
    if (!sp) return ctx[go](l, cx + dx, y);
    const chars = [...l], x0 = align === "left" ? cx : cx - (ctx.measureText(l).width + (chars.length - 1) * gap) / 2;
    chars.forEach((ch, n) => ctx[go](ch, x0 + dx + n * gap + ctx.measureText(chars.slice(0, n + 1).join("")).width - ctx.measureText(ch).width, y));
  }), f.px, colour, fx, ec);
}
// words along a circle, over the top or along the bottom. They get smaller when they'd take more than `most` radians.
function arcText(ctx, font, text, cx, cy, r, px, most, colour, { bottom = false, sp = 0, fx = "none", ec = "" } = {}) {
  ctx.font = fontCss(font, 100);
  const chars = [...text], m = ctx.measureText(text), cap = ctx.measureText("H").actualBoundingBoxAscent / 100;
  const wide = m.width + (chars.length - 1) * sp;
  const size = Math.min(px, ((most * r) / wide) * 100), at = bottom ? r + size * cap : r, turn = ((wide / 100) * size) / at;
  ctx.font = fontCss(font, size); ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  const spots = chars.map((ch, n) => { const w = ctx.measureText(ch).width; return (ctx.measureText(chars.slice(0, n + 1).join("")).width - w / 2 + (n * sp * size) / 100) / at - turn / 2; });
  paint(ctx, (kind, dx, dy) => chars.forEach((ch, n) => {
    ctx.save();
    ctx.translate(cx + dx + at * Math.sin(spots[n]), cy + dy + (bottom ? 1 : -1) * at * Math.cos(spots[n]));
    ctx.rotate(bottom ? -spots[n] : spots[n]);
    ctx[kind === "stroke" ? "strokeText" : "fillText"](ch, 0, 0); ctx.restore();
  }), size, colour, fx, ec);
  return { size, cap: size * cap, turn };
}

// ---------- shapes ----------
function starPath(cx, cy, r, points = 5, inner = 0.42) {
  const p = new Path2D();
  for (let i = 0; i < points * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / points, k = i % 2 ? r * inner : r; p[i ? "lineTo" : "moveTo"](cx + k * Math.cos(a), cy + k * Math.sin(a)); }
  p.closePath(); return p;
}
function shapePath(kind, cx, cy, r) {
  const p = new Path2D();
  if (kind === "circle" || kind === "ring") p.arc(cx, cy, r, 0, Math.PI * 2);
  else if (kind === "rounded") p.roundRect(cx - r * 0.92, cy - r * 0.92, r * 1.84, r * 1.84, r * 0.42);
  else if (kind === "square") p.rect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
  else if (kind === "diamond") { p.moveTo(cx, cy - r); p.lineTo(cx + r, cy); p.lineTo(cx, cy + r); p.lineTo(cx - r, cy); p.closePath(); }
  else if (kind === "hexagon") { for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; p[i ? "lineTo" : "moveTo"](cx + r * Math.cos(a), cy + r * Math.sin(a)); } p.closePath(); }
  else if (kind === "octagon") { for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; p[i ? "lineTo" : "moveTo"](cx + r * Math.cos(a), cy + r * Math.sin(a)); } p.closePath(); }
  else if (kind === "burst") return starPath(cx, cy, r, 20, 0.88);
  else if (kind === "scallop") { const n = 14, k = r * 0.89, a = (Math.PI * 2) / n, e = r - k * Math.cos(a / 2) * 0.98; for (let i = 0; i < n; i++) { const t = i * a, x = cx + k * Math.cos(t), y = cy + k * Math.sin(t); p.moveTo(x + e, y); p.arc(x, y, Math.max(e, k * Math.sin(a / 2)), 0, Math.PI * 2); } p.moveTo(cx + k, cy); p.arc(cx, cy, k, 0, Math.PI * 2); }
  else if (kind === "arch") { const w = r * 0.8; p.moveTo(cx - w, cy + r * 0.95); p.lineTo(cx - w, cy - r * 0.15); p.arc(cx, cy - r * 0.15, w, Math.PI, 0); p.lineTo(cx + w, cy + r * 0.95); p.closePath(); }
  else if (kind === "shield") {
    p.moveTo(cx, cy - r); p.quadraticCurveTo(cx + r * 0.45, cy - r * 0.72, cx + r * 0.86, cy - r * 0.7);
    p.lineTo(cx + r * 0.86, cy); p.quadraticCurveTo(cx + r * 0.82, cy + r * 0.68, cx, cy + r);
    p.quadraticCurveTo(cx - r * 0.82, cy + r * 0.68, cx - r * 0.86, cy); p.lineTo(cx - r * 0.86, cy - r * 0.7);
    p.quadraticCurveTo(cx - r * 0.45, cy - r * 0.72, cx, cy - r); p.closePath();
  }
  return p;
}
const INNER = { none: 1, circle: 0.62, ring: 0.6, rounded: 0.66, square: 0.68, shield: 0.56, hexagon: 0.6, diamond: 0.5, octagon: 0.62, burst: 0.56, scallop: 0.58, arch: 0.56 };

function drawPixels(ctx, p, x, y, size) {
  const k0 = ctx.getTransform().a, whole = (v) => Math.round(v * k0) / k0, at = (i) => whole((i * size) / p.n);   // whole-pixel edges, so no thin lines show between the squares
  x = whole(x); y = whole(y);
  for (let r = 0; r < p.n; r++) for (let c = 0; c < p.n; c++) {
    const k = p.d[r * p.n + c]; if (k === ".") continue;
    ctx.fillStyle = p.c[PIXEL_KEYS.indexOf(k)]; ctx.fillRect(x + at(c), y + at(r), at(c + 1) - at(c), at(r + 1) - at(r));
  }
}
function drawMark(ctx, s, cx, cy, r) {
  if (s.shape === "ring") { ctx.strokeStyle = s.sc; ctx.lineWidth = r * 0.1; ctx.stroke(shapePath("ring", cx, cy, r * 0.95)); }
  else if (s.shape !== "none") { ctx.fillStyle = s.sc; ctx.fill(shapePath(s.shape, cx, cy, r)); }
  // without a filled shape behind it the icon sits on the background, so it takes the shape's colour
  const colour = s.shape === "none" || s.shape === "ring" ? s.sc : s.ic;
  const half = r * INNER[s.shape];
  if (s.mark === "letters") {
    const t = s.ini.trim() || initials(s.name), f = fit(ctx, s.font, t, half * 1.75, half * 1.45, 1);
    drawText(ctx, s.font, f, cx, cy - f.h / 2, colour);
  } else if (s.mark === "pixels") drawPixels(ctx, s.px, cx - half, cy - half, half * 2);
  else {
    ctx.save(); ctx.translate(cx - half, cy - half); ctx.scale((half * 2) / 256, (half * 2) / 256);
    ctx.fillStyle = colour; ctx.fill(new Path2D(ICONS[s.icon])); ctx.restore();
  }
}

function drawBack(ctx, s, W, H) {
  ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H);
  if (s.bgs === "solid") return;
  const two = secondBack(s), M = Math.min(W, H);
  ctx.fillStyle = two;
  if (s.bgs === "fade" || s.bgs === "glow") {
    const g = s.bgs === "fade" ? ctx.createLinearGradient(0, 0, 0, H) : ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    g.addColorStop(0, s.bgs === "fade" ? s.bg : two); g.addColorStop(1, s.bgs === "fade" ? two : s.bg); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (s.bgs === "rays") {
    const n = 16, r = Math.hypot(W, H);
    for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.lineTo(W / 2 + r * Math.cos(a), H / 2 + r * Math.sin(a)); ctx.lineTo(W / 2 + r * Math.cos(a + Math.PI / n), H / 2 + r * Math.sin(a + Math.PI / n)); ctx.fill(); }
  } else if (s.bgs === "stripes") { const b = M / 12; for (let x = -H; x < W; x += b * 2) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + H, 0); ctx.lineTo(x + H + b, 0); ctx.lineTo(x + b, H); ctx.fill(); } }
  else if (s.bgs === "dots") { const b = M / 12; for (let y = 0; y * b < H + b; y++) for (let x = 0; x * b < W + b; x++) { ctx.beginPath(); ctx.arc((x + (y % 2 ? 0.5 : 0)) * b, y * b, b * 0.2, 0, Math.PI * 2); ctx.fill(); } }
  else if (s.bgs === "checks") { const b = M / 8; for (let y = 0; y * b < H; y++) for (let x = y % 2; x * b < W; x += 2) ctx.fillRect(x * b, y * b, b + 0.5, b + 0.5); }
  else if (s.bgs === "split") { ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill(); }
}
function drawBorder(ctx, s, W, H) {
  if (s.border === "none") return;
  const M = Math.min(W, H), box = (m, lw) => { ctx.lineWidth = lw; ctx.strokeRect(m, m, W - m * 2, H - m * 2); };
  ctx.strokeStyle = s.sc; ctx.lineJoin = "miter";
  if (s.border === "line") box(M * 0.035, M * 0.012);
  else if (s.border === "double") { box(M * 0.024, M * 0.014); box(M * 0.05, M * 0.006); }
  else if (s.border === "thick") box(M * 0.0225, M * 0.045);
  else { const m = M * 0.04, l = M * 0.15; ctx.lineWidth = M * 0.016; for (const [x, y, a, b] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x + a * l, y); ctx.lineTo(x, y); ctx.lineTo(x, y + b * l); ctx.stroke(); } }
}

// `k` draws a smaller copy (the previews in the logo maker)
export function drawLogo(canvas, spec, k = 1) {
  const s = normSpec(spec), [, W, H] = RATIOS[s.ratio], cw = Math.round(W * k), ch = Math.round(H * k);
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!s.clear) drawBack(ctx, s, W, H);
  const cursive = CURSIVE.has(s.font), plain = cursive ? "modern" : s.font === "neon" ? "wide" : s.font;
  const up = (t) => (s.caps ? t.toUpperCase() : t);
  const name = s.caps && !cursive ? up(s.name.trim() || "Your name") : s.name.trim() || "Your name", tag = up(s.tag.trim());
  const pad = Math.min(W, H) * 0.1, iw = W - pad * 2, ih = H - pad * 2, big = s.isz / 100;
  const sp = cursive ? 0 : s.sp, [nameColour] = nameOn(s), look = { sp, fx: s.fx, ec: effectColor(s) };
  const inset = s.fx === "none" ? 1 : 0.94;
  if (!PANEL.has(s.layout) || s.layout === "ribbon") drawBorder(ctx, s, W, H);

  // the tagline with its trim on both sides, inside a width
  const tagline = (ax, top, g, w, colour, align) => {
    drawText(ctx, plain, g, ax, top, colour, align);
    if (s.trim === "none" || align === "left") return;
    const y = top + g.h / 2, x = g.w / 2 + g.px * 0.45, len = Math.min(w / 2 - x, g.px * 3);
    if (len < g.px * 0.5) return;
    ctx.fillStyle = colour;
    for (const d of [-1, 1]) {
      if (s.trim === "lines") ctx.fillRect(d < 0 ? ax - x - len : ax + x, y - g.px * 0.04, len, g.px * 0.08);
      else for (let i = 0; i < 3 && (i + 0.8) * g.px * 0.75 < len; i++) { const cx = ax + d * (x + g.px * (0.3 + i * 0.75)); if (s.trim === "stars") ctx.fill(starPath(cx, y, g.px * 0.32)); else { ctx.beginPath(); ctx.arc(cx, y, g.px * 0.13, 0, Math.PI * 2); ctx.fill(); } }
    }
  };
  // the name and tagline as one block, centred in a box (align "left" puts it against the left edge)
  const words = (x, y, w, h, align = "center", lines = 2) => {
    const th = tag ? h * 0.2 : 0, gap = tag ? h * 0.08 : 0;
    const f = shrink(fit(ctx, s.font, name, w * inset, (h - th - gap) * inset, lines, sp), s.tsz / 100);
    const g = tag ? fit(ctx, plain, tag, Math.max(f.w, w * 0.7) * (s.trim === "none" || align === "left" ? 1 : 0.72), Math.min(th, f.px * 0.42), 1) : null;
    const top = y + (h - f.h - (g ? gap + g.h : 0)) / 2;
    const ax = align === "left" ? x : x + w / 2;
    drawText(ctx, s.font, f, ax, top, nameColour, align, look);
    if (g) tagline(ax, top + f.h + gap, g, w, nameColour, align);
    return f;
  };

  if (s.layout === "mark") drawMark(ctx, s, W / 2, H / 2, (Math.min(iw, ih) / 2) * Math.min(1.12, big));
  else if (s.layout === "word") words(pad, pad, iw, ih, "center", s.ratio === "sq" ? 3 : 2);
  else if (s.layout === "side") {
    const r = Math.min(ih, iw * 0.34 * big) / 2;
    // measure first so the icon and the words are centred together
    const x0 = pad + r * 2 + pad * 0.7, room = W - pad - x0;
    const f = shrink(fit(ctx, s.font, name, room * inset, (ih - (tag ? ih * 0.28 : 0)) * inset, 2, sp), s.tsz / 100);
    const shift = Math.max(0, (room - f.w) / 2);
    drawMark(ctx, s, pad + r + shift, H / 2, r);
    const tall = Math.min(ih, Math.max(r, (iw * 0.34) / 2) * 2.4);
    words(x0 + shift, H / 2 - tall / 2, room - shift, tall, "left");
  } else if (s.layout === "badge") {
    // a solid panel in the shape colour with a thin inner line: icon and name inside
    const m = pad * 0.45, rad = Math.min(W, H) * 0.12;
    ctx.fillStyle = s.sc; ctx.beginPath(); ctx.roundRect(m, m, W - m * 2, H - m * 2, rad); ctx.fill();
    ctx.strokeStyle = s.ic; ctx.lineWidth = Math.max(4, pad * 0.09); ctx.beginPath(); ctx.roundRect(m * 1.75, m * 1.75, W - m * 3.5, H - m * 3.5, rad * 0.78); ctx.stroke();
    const inner = { ...s, shape: "none", sc: s.ic };
    if (s.ratio === "sq") { const r = H * 0.17 * Math.min(1.25, big); drawMark(ctx, inner, W / 2, H * 0.34, r); words(W * 0.14, H * 0.55, W * 0.72, H * 0.3); }
    else { const r = H * 0.25 * Math.min(1.25, big); drawMark(ctx, inner, H * 0.25 + r, H / 2, r); words(H * 0.36 + r * 2, H * 0.2, W - H * 0.6 - r * 2, H * 0.6); }
  } else if (s.layout === "seal") {
    // a round stamp: the name over the top, the tagline along the bottom, the icon in the middle
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.465, edge = ["burst", "scallop", "octagon"].includes(s.shape) ? s.shape : "circle", D = edge === "circle" ? R : R * 0.88;
    ctx.fillStyle = s.sc; ctx.fill(shapePath(edge, cx, cy, R));
    ctx.strokeStyle = s.ic; ctx.lineWidth = R * 0.018; ctx.stroke(shapePath("circle", cx, cy, D * 0.94));
    ctx.fillStyle = s.ic; ctx.fill(shapePath("circle", cx, cy, D * 0.6));
    drawMark(ctx, { ...s, shape: "none" }, cx, cy, D * 0.4 * Math.min(1.15, big));
    const base = D * 0.685, size = D * 0.235 * (s.tsz / 100);
    const top = arcText(ctx, s.font, name, cx, cy, base, size, tag ? 3.5 : 4.4, s.ic, look);
    const low = tag ? arcText(ctx, plain, tag, cx, cy, base + D * 0.015, D * 0.125, 2.1, s.ic, { bottom: true, sp: 6 }) : { turn: 0 };
    // a star in the middle of each gap between the two
    const a = (top.turn / 2 + (Math.PI - low.turn / 2)) / 2, q = base + D * 0.075;
    ctx.fillStyle = s.ic;
    if (tag) { for (const d of [-1, 1]) ctx.fill(starPath(cx + d * q * Math.sin(a), cy - q * Math.cos(a), D * 0.05)); }
    else for (const d of [-0.28, 0, 0.28]) if (top.turn < 5) ctx.fill(starPath(cx + q * Math.sin(Math.PI + d), cy - q * Math.cos(Math.PI + d), D * 0.05));
  } else if (s.layout === "arch") {
    // the name bends over the icon; the tagline is straight underneath
    const sq = s.ratio === "sq", th = tag ? ih * 0.1 : 0, cx = W / 2, px = ih * (sq ? 0.2 : 0.27) * (s.tsz / 100);
    const R = sq ? iw * 0.42 : ih * 0.66, cy = pad * (sq ? 0.75 : 0.8) + px * 0.75 + R;
    arcText(ctx, s.font, name, cx, cy, R, px, 2.8, s.tc, look);
    const end = H - pad - th - (tag ? ih * 0.05 : 0), topY = cy - R + ih * 0.06, r = Math.min((end - topY) / 2, R * 0.72) * Math.min(1.1, big);
    drawMark(ctx, s, cx, topY + (end - topY) / 2, r);
    if (tag) { const g = fit(ctx, plain, tag, iw * (s.trim === "none" ? 0.9 : 0.62), th, 1); tagline(cx, H - pad - g.h, g, iw, s.tc, "center"); }
  } else if (s.layout === "ribbon") {
    const sq = s.ratio === "sq", rh = ih * (sq ? 0.25 : 0.36), r = ih * (sq ? 0.27 : 0.25) * Math.min(1.12, big), gap = ih * 0.05, th = tag ? ih * (sq ? 0.085 : 0.1) : 0;
    const all = r * 2 + gap + rh + (tag ? gap + th : 0), y0 = (H - all) / 2, y = y0 + r * 2 + gap;
    const f = shrink(fit(ctx, s.font, name, iw * 0.74 * inset, rh * 0.62 * inset, 1, sp), s.tsz / 100), half = Math.min(iw * 0.42, Math.max(iw * 0.26, f.w / 2 + rh * 0.3)), tail = Math.min(rh * 0.62, W / 2 - pad * 0.4 - half), dip = rh * 0.2;
    drawMark(ctx, s, W / 2, y0 + r, r);
    for (const d of [-1, 1]) {   // the folded ends, then the dark fold
      const x = W / 2 + d * half, inn = x - d * rh * 0.28, out = x + d * tail;
      ctx.fillStyle = mix(s.sc, "#000000", 0.22); ctx.beginPath(); ctx.moveTo(inn, y + dip); ctx.lineTo(out, y + dip); ctx.lineTo(out - d * rh * 0.26, y + dip + rh / 2); ctx.lineTo(out, y + rh + dip); ctx.lineTo(inn, y + rh + dip); ctx.fill();
      ctx.fillStyle = mix(s.sc, "#000000", 0.5); ctx.beginPath(); ctx.moveTo(inn, y + rh); ctx.lineTo(x, y + rh); ctx.lineTo(inn, y + rh + dip); ctx.fill();
    }
    ctx.fillStyle = s.sc; ctx.fillRect(W / 2 - half, y, half * 2, rh);
    drawText(ctx, s.font, f, W / 2, y + (rh - f.h) / 2, s.ic, "center", look);
    if (tag) { const g = fit(ctx, plain, tag, iw * (s.trim === "none" ? 0.9 : 0.62), th, 1); tagline(W / 2, y + rh + dip + gap * 0.8, g, iw, s.tc, "center"); }
  } else if (s.layout === "crest") {
    const R = H * 0.47, wide = s.ratio === "sq" ? 1 : 1.25;
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(wide, 1); ctx.fillStyle = s.sc; ctx.fill(shapePath("shield", 0, 0, R)); ctx.strokeStyle = s.ic; ctx.lineWidth = R * 0.022; ctx.stroke(shapePath("shield", 0, 0, R * 0.92)); ctx.restore();
    const inner = { ...s, shape: "none", sc: s.ic }, r = R * 0.29 * Math.min(1.2, big);
    drawMark(ctx, inner, W / 2, H / 2 - R * 0.36, r);
    words(W / 2 - R * 0.68 * wide, H / 2 - R * 0.02, R * 1.36 * wide, R * 0.5, "center", 2);
    ctx.fillStyle = s.ic; if (s.trim !== "none") for (const d of [-1, 0, 1]) ctx.fill(starPath(W / 2 + d * R * 0.15, H / 2 + R * 0.64, R * 0.05));
  } else if (s.layout === "split") {
    // the icon on a solid part, the name on the background
    const sq = s.ratio === "sq", part = (sq ? H * 0.5 : Math.min(H * 1.05, W * 0.42)) * (0.85 + 0.15 * big);
    ctx.fillStyle = s.sc; ctx.fillRect(0, 0, sq ? W : part, sq ? part : H);
    const flat = { ...s, sc: s.ic, ic: s.sc }, r = (sq ? part : Math.min(part, H)) * 0.36 * big;
    drawMark(ctx, flat, sq ? W / 2 : part / 2, sq ? part / 2 : H / 2, Math.min(r, (sq ? part : Math.min(part, H)) * 0.45));
    if (sq) words(pad, part + pad * 0.6, iw, H - part - pad * 1.4, "center", 2); else words(part + pad, pad * 1.4, W - part - pad * 2, H - pad * 2.8, "center", 2);
  } else {   // stack
    const r = ih * Math.min(s.ratio === "sq" ? 0.36 : 0.33, (s.ratio === "sq" ? 0.29 : 0.27) * big), gap = ih * 0.07;
    drawMark(ctx, s, W / 2, pad + r, r);
    words(pad, pad + r * 2 + gap, iw, ih - r * 2 - gap, "center", s.ratio === "sq" ? 2 : 1);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

// Is the name easy to read, and does the icon stand out? A sentence that says what's wrong, or "".
export function readable(spec) {
  const s = normSpec(spec), [c, on] = nameOn(s);
  const grounds = on === s.bg && s.bgs !== "solid" && !s.clear ? [on, secondBack(s)] : [on];
  if (s.layout !== "mark" && !(on === s.bg && s.clear) && grounds.some((g) => contrast(c, g) < 2.8)) return "The name is hard to read on these colors.";
  if (s.mark !== "pixels" && s.layout !== "word") {
    const flat = PANEL.has(s.layout) && s.layout !== "ribbon", bare = s.shape === "none" || s.shape === "ring";
    if (flat || s.layout === "split" || !bare ? contrast(s.ic, s.sc) < 2 : !s.clear && contrast(s.sc, s.bg) < 1.8) return "The icon is hard to see on these colors.";
  }
  return "";
}
// The same colors with the ones that can't be read swapped for a light or dark one
export function fixColors(spec) {
  const s = normSpec(spec), best = (on) => (contrast("#ffffff", on) > contrast("#14161f", on) ? "#ffffff" : "#14161f");
  if (contrast(s.tc, s.bg) < 2.8 || (s.bgs !== "solid" && contrast(s.tc, secondBack(s)) < 2.8)) { s.tc = best(s.bg); if (s.bg2 && contrast(s.tc, s.bg2) < 2.8) s.bg2 = ""; }
  if (contrast(s.ic, s.sc) < 2.8) s.ic = best(s.sc);
  if (contrast(s.sc, s.bg) < 1.8) { s.sc = best(s.bg); s.ic = best(s.sc); }
  return s;
}

// ---------- the PNG ----------
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}
async function deflate(bytes) {
  if (typeof CompressionStream === "undefined") throw new Error("Your browser is too old to save pictures here. Update it and try again.");
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}
export async function encodePng(rgba, w, h) {
  let solid = true;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { solid = false; break; }
  const n = solid ? 3 : 4, row = w * n, px = new Uint8Array(row * h);
  for (let i = 0, o = 0; i < rgba.length; i += 4) { px[o++] = rgba[i]; px[o++] = rgba[i + 1]; px[o++] = rgba[i + 2]; if (!solid) px[o++] = rgba[i + 3]; }
  let best = null;
  for (const filter of [0, 1, 2]) {
    const raw = new Uint8Array((row + 1) * h);
    for (let y = 0; y < h; y++) {
      const from = y * row, to = y * (row + 1);
      raw[to] = filter;
      for (let x = 0; x < row; x++) {
        const prev = filter === 1 ? (x >= n ? px[from + x - n] : 0) : filter === 2 ? (y ? px[from + x - row] : 0) : 0;
        raw[to + 1 + x] = px[from + x] - prev;
      }
    }
    const z = await deflate(raw);
    if (!best || z.length < best.length) best = z;
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = solid ? 2 : 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", best), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const MAX_BYTES = 880 * 1024;
// A picture (canvas or bitmap) as the { mime, data, width, height } the website saves, made smaller until it fits.
export async function toUpload(source, w, h, maxEdge = 1024) {
  let k = Math.min(1, maxEdge / Math.max(w, h));
  for (;;) {
    const cw = Math.max(16, Math.round(w * k)), ch = Math.max(16, Math.round(h * k));
    const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
    const c = cv.getContext("2d", { willReadFrequently: true }); c.imageSmoothingQuality = "high"; c.drawImage(source, 0, 0, cw, ch);
    const png = await encodePng(c.getImageData(0, 0, cw, ch).data, cw, ch);
    if (png.length <= MAX_BYTES) {
      let s = ""; for (let i = 0; i < png.length; i += 0x8000) s += String.fromCharCode(...png.subarray(i, i + 0x8000));
      return { mime: "image/png", data: btoa(s), width: cw, height: ch };
    }
    k *= 0.8;
  }
}
