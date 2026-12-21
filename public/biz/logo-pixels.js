// Draw a small icon square by square, for the logo maker. openPixels({ start, colors, trace, onDone })
//   start   { n, c, d } to change, or null for an empty one     trace(n)  the icon now, as pixels ({ n, c, d })
import { h, openDialog } from "/js/dialog.js";
import { PIXEL_KEYS, normPixels } from "/biz/logo-render.js";

const BASE = ["#14161f", "#ffffff", "#8a94a6", "#d93025", "#f28c28", "#f5c400", "#2d8a4e", "#2457eb", "#7b4fd0", "#8b5a2b"];

export function openPixels({ start, colors = [], trace, onDone }) {
  const pal = [...new Set([...(start?.c || []), ...colors, ...BASE].map((c) => c.toLowerCase()))].slice(0, PIXEL_KEYS.length);
  let p = start ? { n: start.n, c: pal, d: start.d } : { n: 16, c: pal, d: ".".repeat(256) };
  if (start) p.d = start.d.replace(/[^.]/g, (k) => PIXEL_KEYS[pal.indexOf(start.c[PIXEL_KEYS.indexOf(k)].toLowerCase())]);
  let ink = 0, tool = "pen", mirror = false, undo = [], redo = [];
  const cv = h("canvas", { class: "lp-canvas", width: 512, height: 512, tabindex: "0", role: "application", "aria-label": "Drawing area. Arrow keys move, Space draws." });
  let cur = null;   // the square the keyboard is on

  const draw = () => {
    const c = cv.getContext("2d"), b = 512 / p.n;
    for (let y = 0; y < p.n; y++) for (let x = 0; x < p.n; x++) {
      const k = p.d[y * p.n + x];
      c.fillStyle = k === "." ? ((x + y) % 2 ? "#c6cbd9" : "#d6dae5") : p.c[PIXEL_KEYS.indexOf(k)]; c.fillRect(x * b, y * b, b, b);
    }
    c.strokeStyle = "rgba(20,22,31,.10)"; c.lineWidth = 1; c.beginPath();
    for (let i = 1; i < p.n; i++) { c.moveTo(i * b, 0); c.lineTo(i * b, 512); c.moveTo(0, i * b); c.lineTo(512, i * b); } c.stroke();
    if (mirror) { c.strokeStyle = "#2457eb"; c.lineWidth = 2; c.beginPath(); c.moveTo(256, 0); c.lineTo(256, 512); c.stroke(); }
    if (cur) { c.strokeStyle = "#2457eb"; c.lineWidth = 4; c.strokeRect(cur[0] * b + 2, cur[1] * b + 2, b - 4, b - 4); }
  };
  const keep = () => { undo.push(p); if (undo.length > 60) undo.shift(); redo = []; };
  const put = (cells, k) => { const d = p.d.split(""); for (const [x, y] of cells) if (x >= 0 && y >= 0 && x < p.n && y < p.n) { d[y * p.n + x] = k; if (mirror) d[y * p.n + (p.n - 1 - x)] = k; } p = { ...p, d: d.join("") }; };
  const fill = (x, y) => {
    const d = p.d.split(""), from = d[y * p.n + x], to = PIXEL_KEYS[ink]; if (from === to) return;
    const todo = [[x, y]]; if (mirror) todo.push([p.n - 1 - x, y]);
    while (todo.length) { const [a, b] = todo.pop(); if (a < 0 || b < 0 || a >= p.n || b >= p.n || d[b * p.n + a] !== from) continue; d[b * p.n + a] = to; todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); }
    p = { ...p, d: d.join("") };
  };
  const line = ([x0, y0], [x1, y1]) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); return Array.from({ length: n + 1 }, (_, i) => [Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n)]); };
  const spot = (e) => { const r = cv.getBoundingClientRect(); return [Math.floor(((e.clientX - r.left) / r.width) * p.n), Math.floor(((e.clientY - r.top) / r.height) * p.n)]; };
  let last = null;
  cv.addEventListener("pointerdown", (e) => { e.preventDefault(); cur = null; const at = spot(e); if (at.some((v) => v < 0 || v >= p.n)) return; keep(); if (tool === "fill") fill(...at); else { cv.setPointerCapture(e.pointerId); last = at; put([at], tool === "erase" ? "." : PIXEL_KEYS[ink]); } draw(); paint(); });
  cv.addEventListener("pointermove", (e) => { if (!last) return; const at = spot(e); if (at[0] === last[0] && at[1] === last[1]) return; put(line(last, at), tool === "erase" ? "." : PIXEL_KEYS[ink]); last = at; draw(); });
  for (const t of ["pointerup", "pointercancel"]) cv.addEventListener(t, () => { last = null; });
  cv.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (by) { cur = cur ? [Math.min(p.n - 1, Math.max(0, cur[0] + by[0])), Math.min(p.n - 1, Math.max(0, cur[1] + by[1]))] : [0, 0]; }
    else if (e.key === " " && cur) { keep(); if (tool === "fill") fill(...cur); else put([cur], tool === "erase" ? "." : PIXEL_KEYS[ink]); }
    else return;
    e.preventDefault(); draw(); paint();
  });

  const tools = h("div", { class: "lm-chips" }), swatches = h("div", { class: "lp-inks" }), more = h("div", { class: "lm-chips" });
  const chip = (text, on, go, off = false) => h("button", { type: "button", class: "lm-chip", "aria-pressed": on === null ? null : String(on), disabled: off, onclick: () => { go(); draw(); paint(); }, text });
  const edit = h("input", { type: "color", "aria-label": "Change this color" });
  edit.addEventListener("input", () => { p = { ...p, c: p.c.map((c, i) => (i === ink ? edit.value : c)) }; draw(); paint(false); });
  // to the other size: 16 to 32 doubles every square, 32 to 16 keeps the corner square of each four
  const resize = (n) => { if (n === p.n) return; keep(); const d = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.push(p.d[Math.floor((y * p.n) / n) * p.n + Math.floor((x * p.n) / n)]); cur = null; p = { ...p, n, d: d.join("") }; };
  const paint = (all = true) => {
    tools.replaceChildren(chip("Pen", tool === "pen", () => (tool = "pen")), chip("Fill", tool === "fill", () => (tool = "fill")), chip("Eraser", tool === "erase", () => (tool = "erase")), chip("Mirror", mirror, () => (mirror = !mirror)),
      chip("Undo", null, () => { redo.push(p); p = undo.pop(); }, !undo.length), chip("Redo", null, () => { undo.push(p); p = redo.pop(); }, !redo.length));
    swatches.replaceChildren(...p.c.map((c, i) => h("button", { type: "button", class: "lp-ink", style: `background:${c}`, "aria-label": `Color ${i + 1}`, "aria-pressed": String(i === ink), onclick: () => { ink = i; if (tool === "erase") tool = "pen"; paint(); } })), h("label", { class: "lp-edit" }, edit, h("span", { text: "Change color" })));
    if (all) edit.value = p.c[ink];
    more.replaceChildren(chip("16 x 16", p.n === 16, () => resize(16)), chip("32 x 32", p.n === 32, () => resize(32)), chip("Start from the icon", null, () => { const t = trace(p.n); keep(); p = { ...p, d: t.replace(/#/g, PIXEL_KEYS[ink]) }; }), chip("Clear", null, () => { keep(); p = { ...p, d: ".".repeat(p.n * p.n) }; }, !/[^.]/.test(p.d)));
  };
  draw(); paint();
  openDialog({ title: "Draw your own icon", body: h("div", { class: "lp" }, cv, tools, swatches, more),
    actions: [{ label: "Cancel" }, { label: "Use it", kind: "primary", onClick: () => { if (!/[^.]/.test(p.d)) throw new Error("Draw something first."); onDone(normPixels(p)); } }] });
}
