// Drawings for the Government app: line icons, the round emblem of each kind of agency, and the "I voted" sticker.
const NS = "http://www.w3.org/2000/svg";
const GLYPH = {
  dmv: "M5 11l2-5h10l2 5M3 11h18v6H3zM6 17v2.5M18 17v2.5M6.5 14h1.5M16 14h1.5",
  police: "M12 2.5 20 5.5v5.5c0 5-3.4 8.6-8 10.5-4.6-1.9-8-5.5-8-10.5V5.5zM12 8l1.2 2.5 2.8.4-2 1.9.5 2.7-2.5-1.3-2.5 1.3.5-2.7-2-1.9 2.8-.4z",
  fire: "M12 2.5c.6 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.4 1.2-3.8 2.2-4.8.2 1.6 1 2.4 1.8 2.6C9.8 8 10.4 5 12 2.5zM12 19a2.2 2.2 0 0 0 2.2-2.2c0-1.4-1-2-2.2-3.4-1.2 1.4-2.2 2-2.2 3.4A2.2 2.2 0 0 0 12 19z",
  courts: "M12 3v18M7.5 21h9M5 7h14M5 7l-3 7a3.2 3.2 0 0 0 6 0zM19 7l-3 7a3.2 3.2 0 0 0 6 0z",
  school: "M2 9.5 12 5l10 4.5L12 14zM6 11.5V16c3 2.7 9 2.7 12 0v-4.5M22 9.5V15",
  airport: "M12 2.5c-1 0-1.5 1-1.5 2V9L3 13.5v2l7.5-2.3V18L8 20v1.5l4-1 4 1V20l-2.5-2v-4.8L21 15.5v-2L13.5 9V4.5c0-1-.5-2-1.5-2z",
  licensing: "M3 8h18v12H3zM9 8V5h6v3M3 13h18M12 12v2.5",
  utilities: "M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z",
  housing: "M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6",
  works: "M10.5 3h3L18 19H6zM3.5 20.5h17M9 9h6M7.5 14h9",
  parks: "M12 2.5 17 9h-2.5l4 5H15v0h-6v0H5.5l4-5H7zM12 14v7.5",
  custom: "M3 21h18M5.5 18v-7M10 18v-7M14 18v-7M18.5 18v-7M12 3l8 5H4z",
  id: "M3 5h18v14H3zM7 15.5c.4-2 3.6-2 4 0M9 12.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2M14.5 10H18M14.5 13.5H18",
  company: "M4 21V5h9v16M13 10h7v11M2.5 21h19M7 9h3M7 13h3M7 17h3M16 14h1.5M16 17.5h1.5",
  fine: "M6 2.5h12v19l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  tax: "M6 2.5h9l4 4V21.5H6zM15 2.5V7h4M12.5 9.5v8M14.5 11.5c-1-1-4-.8-4 .7s4 1 4 2.5-3 1.7-4 .5",
  vote: "M4 12h16v9H4zM7 12V4h10v8M9.5 8l2 2 3.5-4M8 15.5h8",
  petition: "M4 20.5h16M5 16.5 15.5 6l3 3L8 19.5H5z",
  permit: "M6 2.5h9l4 4V21.5H6zM15 2.5V7h4M9 11h7M9 14.5h7M9 18h4",
  job: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 21c.5-8 14.5-8 15 0",
  report: "M12 3.5 22 20.5H2zM12 10v5M12 17.8v.2",
  verify: "M12 2.5 20 5.5v5.5c0 5-3.4 8.6-8 10.5-4.6-1.9-8-5.5-8-10.5V5.5zM8.5 12l2.5 2.5 4.5-5",
  notice: "M4 10v4h3l7 5V5L7 10zM17.5 9c1.5 1.5 1.5 4.5 0 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M16 16l5 5",
};
const make = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent?.append(e); return e; };
export function glyph(name, size = 24, cls = "") {
  const s = make("svg", { viewBox: "0 0 24 24", width: size, height: size, class: `gglyph ${cls}`, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  make("path", { d: GLYPH[name] || GLYPH.custom }, s);
  return s;
}
// An agency's round emblem, in its colour with a gold ring
export function emblem(kind, color, size = 48) {
  const s = make("svg", { viewBox: "0 0 48 48", width: size, height: size, class: "gemblem", "aria-hidden": "true" });
  make("circle", { cx: 24, cy: 24, r: 23.5, fill: "#c9a24b" }, s); make("circle", { cx: 24, cy: 24, r: 22, fill: color || "#1a4480" }, s);
  make("circle", { cx: 24, cy: 24, r: 18.8, fill: "none", stroke: "#fff", "stroke-opacity": .75, "stroke-width": 1, "stroke-dasharray": "1.6 1.35" }, s);
  make("path", { d: GLYPH[kind] || GLYPH.custom, transform: "translate(11.4 11.4) scale(1.05)", fill: "none", stroke: "#fff", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round" }, s);
  return s;
}
export function votedSticker() {
  const s = make("svg", { viewBox: "0 0 120 78", width: 92, height: 60, class: "gvoted", role: "img", "aria-label": "I voted" });
  make("ellipse", { cx: 60, cy: 39, rx: 58, ry: 37, fill: "#fff", stroke: "#a9aeb1" }, s); make("ellipse", { cx: 60, cy: 39, rx: 53, ry: 32, fill: "none", stroke: "#1a4480", "stroke-width": 2 }, s);
  [0, 1, 2].forEach((i) => make("path", { d: `M${22 + i * 2} ${50 + i * 5} q18 -7 38 0 t${34 - i * 4} -1`, fill: "none", stroke: i % 2 ? "#1a4480" : "#d83933", "stroke-width": 3 }, s));
  const t = make("text", { x: 60, y: 41, "text-anchor": "middle", "font-family": "Merriweather, Georgia, serif", "font-weight": 700, "font-size": 23, fill: "#162e51" }, s); t.textContent = "I Voted";
  return s;
}
