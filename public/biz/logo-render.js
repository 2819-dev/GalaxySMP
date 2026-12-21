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
};
export const RATIOS = { sq: ["Square", 768, 768], wide: ["Wide", 1024, 512], xwide: ["Extra wide", 1024, 340] };
export const LAYOUTS = { stack: "Icon on top", side: "Icon beside", badge: "Badge", mark: "Icon only", word: "Name only" };
export const SHAPES = { none: "None", circle: "Circle", ring: "Ring", rounded: "Rounded", square: "Square", shield: "Shield", hexagon: "Hexagon", diamond: "Diamond" };
// [background, shape, icon, text]
export const PALETTES = [
  ["#0f1b3d", "#2457eb", "#ffffff", "#ffffff"], ["#ffffff", "#2457eb", "#ffffff", "#0f1b3d"], ["#111111", "#f5b800", "#111111", "#ffffff"], ["#ffffff", "#111111", "#ffffff", "#111111"],
  ["#0e3b2e", "#e9c46a", "#0e3b2e", "#fdf6e3"], ["#fdf6e3", "#1f6f54", "#fdf6e3", "#173f32"], ["#b3261e", "#ffffff", "#b3261e", "#ffffff"], ["#fff4ec", "#d9480f", "#ffffff", "#5c1f07"],
  ["#2b2118", "#c98a3d", "#2b2118", "#f4e3c8"], ["#eaf6fb", "#0b7fab", "#ffffff", "#083c52"], ["#3a1d5c", "#c9a7f5", "#3a1d5c", "#ffffff"], ["#fde8ef", "#c2255c", "#ffffff", "#5e1230"],
  ["#1f2933", "#9fb3c8", "#1f2933", "#f0f4f8"], ["#f5b800", "#111111", "#f5b800", "#111111"],
];
export const DEFAULT = { v: 1, ratio: "sq", layout: "stack", name: "", tag: "", mark: "icon", icon: "storefront", shape: "circle", font: "modern", caps: false, clear: false,
  bg: PALETTES[0][0], sc: PALETTES[0][1], ic: PALETTES[0][2], tc: PALETTES[0][3] };

const HEX = /^#[0-9a-f]{6}$/i;
export function normSpec(s) {
  const o = { ...DEFAULT, ...(s && typeof s === "object" ? s : {}) };
  const pick = (k, set) => { if (!Object.hasOwn(set, o[k])) o[k] = DEFAULT[k]; };
  pick("ratio", RATIOS); pick("layout", LAYOUTS); pick("shape", SHAPES); pick("font", FONTS); pick("icon", ICONS);
  for (const k of ["bg", "sc", "ic", "tc"]) if (!HEX.test(o[k])) o[k] = DEFAULT[k];
  if (!["icon", "letters"].includes(o.mark)) o.mark = "icon";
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
const fontCss = (id, px) => { const [, family, , w] = FONTS[id]; return `${w} ${px}px ${family}, "Inter", sans-serif`; };

export const initials = (name) => {
  const w = String(name || "").replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "G").slice(0, 1)).toUpperCase();
};

// every way to break a name into 1 to n lines (a name has few words, so this stays small)
function breaks(words, n) {
  if (n <= 1 || words.length < 2) return [[words.join(" ")]];
  const out = [[words.join(" ")]];
  for (let i = 1; i < words.length; i++) for (const rest of breaks(words.slice(i), n - 1)) out.push([words.slice(0, i).join(" "), ...rest]);
  return out;
}
// the biggest text that fits a box: { px, lines, h }. Real glyph bounds are used, so tall and script fonts are never cut off.
function fit(ctx, font, text, w, h, maxLines) {
  let best = { px: 0, lines: [], h: 0 };
  ctx.font = fontCss(font, 100);
  const lead = font === "script" ? 1.3 : font === "tall" || font === "pixel" ? 0.95 : 1.08;
  for (const lines of breaks(String(text).trim().split(/\s+/), maxLines)) {
    const ms = lines.map((l) => ctx.measureText(l));
    const wide = Math.max(...ms.map((m) => Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)), 1);
    const up = ms[0].actualBoundingBoxAscent, down = ms.at(-1).actualBoundingBoxDescent;
    const tall = up + down + (lines.length - 1) * 100 * lead;
    const px = Math.min(w / wide, h / tall) * 100;
    if (px > best.px) best = { px, lines, up: (up * px) / 100, lead: px * lead, h: (tall * px) / 100, w: (wide * px) / 100 };
  }
  return best;
}
function drawText(ctx, font, f, cx, top, colour, align = "center") {
  ctx.font = fontCss(font, f.px); ctx.fillStyle = colour; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  f.lines.forEach((l, i) => ctx.fillText(l, cx, top + f.up + i * f.lead));
}

function shapePath(kind, cx, cy, r) {
  const p = new Path2D();
  if (kind === "circle" || kind === "ring") p.arc(cx, cy, r, 0, Math.PI * 2);
  else if (kind === "rounded") p.roundRect(cx - r * 0.92, cy - r * 0.92, r * 1.84, r * 1.84, r * 0.42);
  else if (kind === "square") p.rect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
  else if (kind === "diamond") { p.moveTo(cx, cy - r); p.lineTo(cx + r, cy); p.lineTo(cx, cy + r); p.lineTo(cx - r, cy); p.closePath(); }
  else if (kind === "hexagon") { for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; p[i ? "lineTo" : "moveTo"](cx + r * Math.cos(a), cy + r * Math.sin(a)); } p.closePath(); }
  else if (kind === "shield") {
    p.moveTo(cx, cy - r); p.quadraticCurveTo(cx + r * 0.45, cy - r * 0.72, cx + r * 0.86, cy - r * 0.7);
    p.lineTo(cx + r * 0.86, cy); p.quadraticCurveTo(cx + r * 0.82, cy + r * 0.68, cx, cy + r);
    p.quadraticCurveTo(cx - r * 0.82, cy + r * 0.68, cx - r * 0.86, cy); p.lineTo(cx - r * 0.86, cy - r * 0.7);
    p.quadraticCurveTo(cx - r * 0.45, cy - r * 0.72, cx, cy - r); p.closePath();
  }
  return p;
}
const INNER = { none: 1, circle: 0.62, ring: 0.6, rounded: 0.66, square: 0.68, shield: 0.56, hexagon: 0.6, diamond: 0.5 };

function drawMark(ctx, s, cx, cy, r) {
  if (s.shape === "ring") { ctx.strokeStyle = s.sc; ctx.lineWidth = r * 0.1; ctx.stroke(shapePath("ring", cx, cy, r * 0.95)); }
  else if (s.shape !== "none") { ctx.fillStyle = s.sc; ctx.fill(shapePath(s.shape, cx, cy, r)); }
  // without a filled shape behind it the icon sits on the background, so it takes the shape's colour
  const colour = s.shape === "none" || s.shape === "ring" ? s.sc : s.ic;
  const half = r * INNER[s.shape];
  if (s.mark === "letters") {
    const t = initials(s.name), f = fit(ctx, s.font, t, half * 1.75, half * 1.45, 1);
    drawText(ctx, s.font, f, cx, cy - f.h / 2, colour);
  } else {
    ctx.save(); ctx.translate(cx - half, cy - half); ctx.scale((half * 2) / 256, (half * 2) / 256);
    ctx.fillStyle = colour; ctx.fill(new Path2D(ICONS[s.icon])); ctx.restore();
  }
}

export function drawLogo(canvas, spec) {
  const s = normSpec(spec), [, W, H] = RATIOS[s.ratio];
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, W, H);
  if (!s.clear) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H); }
  const up = (t) => (s.caps ? t.toUpperCase() : t);
  const name = up(s.name.trim() || "Your name"), tag = up(s.tag.trim());
  const pad = Math.min(W, H) * 0.1, iw = W - pad * 2, ih = H - pad * 2;

  // the name and tagline as one block, centred in a box (align "left" puts it against the left edge)
  const words = (x, y, w, h, align = "center", lines = 2) => {
    const th = tag ? h * 0.2 : 0, gap = tag ? h * 0.08 : 0;
    const f = fit(ctx, s.font, name, w, h - th - gap, lines);
    const g = tag ? fit(ctx, s.font === "script" ? "modern" : s.font, tag, Math.max(f.w, w * 0.7), Math.min(th, f.px * 0.42), 1) : null;
    let top = y + (h - f.h - (g ? gap + g.h : 0)) / 2;
    const ax = align === "left" ? x : x + w / 2;
    drawText(ctx, s.font, f, ax, top, s.tc, align);
    if (g) drawText(ctx, s.font === "script" ? "modern" : s.font, g, ax, top + f.h + gap, s.tc, align);
    return f;
  };

  if (s.layout === "mark") drawMark(ctx, s, W / 2, H / 2, Math.min(iw, ih) / 2);
  else if (s.layout === "word") words(pad, pad, iw, ih, "center", s.ratio === "sq" ? 3 : 2);
  else if (s.layout === "side") {
    const r = Math.min(ih, iw * 0.34) / 2;
    // measure first so the icon and the words are centred together
    const x0 = pad + r * 2 + pad * 0.7, room = W - pad - x0;
    const f = fit(ctx, s.font, name, room, (ih - (tag ? ih * 0.28 : 0)), 2);
    const shift = Math.max(0, (room - f.w) / 2);
    drawMark(ctx, s, pad + r + shift, H / 2, r);
    words(x0 + shift, H / 2 - Math.min(ih, r * 2.4) / 2, room - shift, Math.min(ih, r * 2.4), "left");
  } else if (s.layout === "badge") {
    // a solid panel in the shape colour with a thin inner line: icon and name inside
    const m = pad * 0.45, rad = Math.min(W, H) * 0.12;
    ctx.fillStyle = s.sc; ctx.beginPath(); ctx.roundRect(m, m, W - m * 2, H - m * 2, rad); ctx.fill();
    ctx.strokeStyle = s.ic; ctx.lineWidth = Math.max(4, pad * 0.09); ctx.beginPath(); ctx.roundRect(m * 1.75, m * 1.75, W - m * 3.5, H - m * 3.5, rad * 0.78); ctx.stroke();
    const inner = { ...s, shape: "none", sc: s.ic, tc: s.ic };
    const old = s.tc; s.tc = s.ic;
    if (s.ratio === "sq") { const r = H * 0.17; drawMark(ctx, inner, W / 2, H * 0.34, r); words(W * 0.14, H * 0.55, W * 0.72, H * 0.3); }
    else { const r = H * 0.25; drawMark(ctx, inner, H * 0.25 + r, H / 2, r); words(H * 0.36 + r * 2, H * 0.2, W - H * 0.6 - r * 2, H * 0.6); }
    s.tc = old;
  } else {   // stack
    const r = ih * (s.ratio === "sq" ? 0.29 : 0.27), gap = ih * 0.07;
    drawMark(ctx, s, W / 2, pad + r, r);
    words(pad, pad + r * 2 + gap, iw, ih - r * 2 - gap, "center", s.ratio === "sq" ? 2 : 1);
  }
  return canvas;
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
