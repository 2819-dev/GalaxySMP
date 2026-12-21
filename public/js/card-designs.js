// Bank card designs: clean, real-bank looks. A design is three choices: a finish (the card's material and colour),
// one quiet accent (or none) and a metal for the chip, logo and accent lines. Banks design each card type; every card
// of that type looks the same. Used by the website (#Bank, Galaxy Bank app) and the server (to check a design before saving it).

export const LABEL_MAX = 24;   // characters in a card's name

// Finishes: the card's base. ink = the text colour that reads on it; color = the colour that stands for it (in-game name).
export const FINISHES = [
  { id: "navy", name: "Midnight navy", bg: "linear-gradient(135deg, #0b1733 0%, #13295c 100%)", ink: "#f4f7ff", color: "#13295c" },
  { id: "blue", name: "Galaxy blue", bg: "linear-gradient(135deg, #163ca8 0%, #2457eb 60%, #3a73ff 100%)", ink: "#ffffff", color: "#2457eb" },
  { id: "black", name: "Matte black", bg: "linear-gradient(135deg, #0a0a0c 0%, #1d1e22 100%)", ink: "#f2f2f2", color: "#1d1e22" },
  { id: "graphite", name: "Graphite", bg: "linear-gradient(135deg, #24272d 0%, #444a54 100%)", ink: "#f3f4f6", color: "#444a54" },
  { id: "silver", name: "Brushed silver", bg: "linear-gradient(135deg, #a9afb8 0%, #e6e9ed 48%, #b4bac3 100%)", ink: "#1b1f26", color: "#c3c8cf" },
  { id: "gold", name: "Champagne gold", bg: "linear-gradient(135deg, #a8874c 0%, #e3cc96 50%, #b08f55 100%)", ink: "#2a2010", color: "#d4b26e" },
  { id: "rose", name: "Rose gold", bg: "linear-gradient(135deg, #a8726a 0%, #e6c1b7 50%, #b07c73 100%)", ink: "#2b1714", color: "#d3a094" },
  { id: "pearl", name: "Pearl white", bg: "linear-gradient(135deg, #f3f2ee 0%, #dde1e8 100%)", ink: "#1a1f2b", color: "#e6e7ea" },
  { id: "emerald", name: "Emerald", bg: "linear-gradient(135deg, #05382a 0%, #0d6a4b 100%)", ink: "#f1fbf6", color: "#0d6a4b" },
  { id: "ocean", name: "Deep teal", bg: "linear-gradient(135deg, #04323f 0%, #0a6678 100%)", ink: "#effbfd", color: "#0a6678" },
  { id: "burgundy", name: "Burgundy", bg: "linear-gradient(135deg, #36091a 0%, #761a33 100%)", ink: "#fff3f5", color: "#761a33" },
  { id: "plum", name: "Royal plum", bg: "linear-gradient(135deg, #1f0f38 0%, #48237c 100%)", ink: "#f7f1ff", color: "#48237c" },
];

// Metals: the chip, and the colour of the accent lines.
export const METALS = [
  { id: "silver", name: "Silver", tone: "#dfe3e8", chip: "linear-gradient(135deg, #f3f5f7, #aab1ba 55%, #e6e9ed)" },
  { id: "gold", name: "Gold", tone: "#e2c27a", chip: "linear-gradient(135deg, #f7e2a1, #c99a2e 55%, #f3d98b)" },
  { id: "rose", name: "Rose gold", tone: "#ecbcae", chip: "linear-gradient(135deg, #f6d6cd, #c08476 55%, #f0c9be)" },
  { id: "white", name: "White", tone: "#ffffff", chip: "linear-gradient(135deg, #ffffff, #cfd5dd 55%, #f4f6f8)" },
];

// Accents: one quiet detail, drawn on an 856 by 540 card. m = the metal colour.
export const ACCENTS = [
  { id: "none", name: "None", svg: () => "" },
  { id: "sheen", name: "Sheen", svg: (m, uid) => `<defs><linearGradient id="${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><polygon points="380,0 600,0 300,540 80,540" fill="url(#${uid})"/>` },
  { id: "lines", name: "Fine lines", svg: (m) => [0, 1, 2, 3].map((i) => `<path d="M ${500 + i * 34} 540 C ${560 + i * 34} 360, ${700 + i * 30} 260, 856 ${170 - i * 26}" fill="none" stroke="${m}" stroke-opacity=".32" stroke-width="2"/>`).join("") },
  { id: "rings", name: "Rings", svg: (m) => `<circle cx="760" cy="430" r="250" fill="none" stroke="${m}" stroke-opacity=".22" stroke-width="2"/><circle cx="760" cy="430" r="170" fill="none" stroke="${m}" stroke-opacity=".16" stroke-width="2"/>` },
  { id: "band", name: "Side band", svg: (m) => `<rect x="676" y="0" width="96" height="540" fill="${m}" fill-opacity=".10"/><rect x="676" y="0" width="2" height="540" fill="${m}" fill-opacity=".35"/>` },
  { id: "wave", name: "Soft wave", svg: (m) => `<path d="M0 420 C 220 340, 420 500, 856 380 L 856 540 L 0 540 Z" fill="${m}" fill-opacity=".10"/><path d="M0 420 C 220 340, 420 500, 856 380" fill="none" stroke="${m}" stroke-opacity=".3" stroke-width="2"/>` },
];

// Ready-made looks: the quickest way to a good card
export const CARD_STARTS = [
  { id: "classic", name: "Classic", style: { finish: "blue", accent: "sheen", metal: "silver" } },
  { id: "midnight", name: "Midnight", style: { finish: "navy", accent: "lines", metal: "silver" } },
  { id: "black", name: "Black", style: { finish: "black", accent: "none", metal: "silver" } },
  { id: "platinum", name: "Platinum", style: { finish: "silver", accent: "sheen", metal: "white" } },
  { id: "gold", name: "Gold", style: { finish: "gold", accent: "sheen", metal: "gold" } },
  { id: "pearl", name: "Pearl", style: { finish: "pearl", accent: "rings", metal: "gold" } },
  { id: "emerald", name: "Emerald", style: { finish: "emerald", accent: "lines", metal: "gold" } },
  { id: "reserve", name: "Reserve", style: { finish: "burgundy", accent: "band", metal: "gold" } },
  { id: "plum", name: "Plum", style: { finish: "plum", accent: "wave", metal: "silver" } },
  { id: "graphite", name: "Graphite", style: { finish: "graphite", accent: "rings", metal: "silver" } },
];

const pick = (list, id) => list.find((x) => x.id === id);
let drawn = 0;

// Older designs (built from gift card parts) map to the closest new look.
const OLD_BG = { royal: "blue", midnight: "navy", graphite: "black", gold: "gold", pearl: "pearl", ocean: "ocean", emerald: "emerald", rose: "rose", sunset: "burgundy", violet: "plum" };
const OLD_FOIL = { gold: "gold", rose: "rose", silver: "silver", holo: "silver", none: "white" };
function fromOld(v) {
  const accent = v.art === "waves" ? "wave" : ["arcs", "flow", "constellation"].includes(v.pattern) ? "lines" : v.pattern === "pinstripe" ? "band" : v.art === "orbit" ? "rings" : "sheen";
  return { finish: OLD_BG[v.bg] || "navy", accent, metal: OLD_FOIL[v.foil] || "silver" };
}

// A valid design from anything, or null (no design: the card uses its plain colour).
export function cardStyle(v) {
  if (!v || typeof v !== "object") return null;
  if (!v.finish && v.bg) v = fromOld(v);
  const finish = pick(FINISHES, v.finish);
  if (!finish) return null;
  return { finish: finish.id, accent: (pick(ACCENTS, v.accent) || ACCENTS[0]).id, metal: (pick(METALS, v.metal) || METALS[0]).id };
}

// What to draw: background, text colour, chip, and the accent as SVG.
export function renderCard(v) {
  const s = cardStyle(v);
  if (!s) return null;
  const f = pick(FINISHES, s.finish), m = pick(METALS, s.metal), a = pick(ACCENTS, s.accent);
  // every drawing gets its own gradient id: Safari can't use a gradient defined in a hidden part of the page
  const inner = a.svg(m.tone, `gbsh${++drawn}`);
  return { bg: f.bg, ink: f.ink, chip: m.chip, tone: m.tone, svg: inner ? `<svg viewBox="0 0 856 540" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${inner}</svg>` : "" };
}

// The colour that stands for a design (the in-game card's name colour).
export function styleColor(style) {
  const s = cardStyle(style);
  return s ? pick(FINISHES, s.finish).color : null;
}
