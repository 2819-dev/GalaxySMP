// Bank card designs: clean, real-bank looks. A design is a finish (the card's material and colour, or your own two
// colours), a texture, one accent, a metal for the chip and lines, and the layout (number, chip, contactless, lettering, edge). Banks design each card type; every card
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
  { id: "sky", name: "Sky blue", bg: "linear-gradient(135deg, #2a7fd4 0%, #6bb8f2 100%)", ink: "#ffffff", color: "#4a9be3" },
  { id: "mint", name: "Mint", bg: "linear-gradient(135deg, #7fd6b8 0%, #c4f0de 100%)", ink: "#0f2e24", color: "#9fe3c9" },
  { id: "forest", name: "Forest", bg: "linear-gradient(135deg, #12241a 0%, #2f4a33 100%)", ink: "#eef6ef", color: "#2f4a33" },
  { id: "crimson", name: "Crimson", bg: "linear-gradient(135deg, #8a0f1f 0%, #d1263b 100%)", ink: "#ffffff", color: "#b81c30" },
  { id: "coral", name: "Coral", bg: "linear-gradient(135deg, #e5604f 0%, #f7a38a 100%)", ink: "#2b0f0a", color: "#ee7f6a" },
  { id: "sunset", name: "Sunset", bg: "linear-gradient(135deg, #ff7a59 0%, #f2477a 50%, #7b3fe4 100%)", ink: "#ffffff", color: "#f2477a" },
  { id: "aurora", name: "Aurora", bg: "linear-gradient(135deg, #0b1d3a 0%, #126a73 45%, #57c48c 100%)", ink: "#f2fff8", color: "#126a73" },
  { id: "nebula", name: "Nebula", bg: "radial-gradient(120% 140% at 85% 10%, #6b3fd6 0%, #2a1660 45%, #0b0b26 100%)", ink: "#f6f1ff", color: "#4a2aa0" },
  { id: "lavender", name: "Lavender", bg: "linear-gradient(135deg, #b9a7e8 0%, #e3dbf7 100%)", ink: "#221a3a", color: "#c9bdf0" },
  { id: "sand", name: "Sand", bg: "linear-gradient(135deg, #cdb894 0%, #efe3cc 100%)", ink: "#2c2414", color: "#dccaa7" },
  { id: "copper", name: "Copper", bg: "linear-gradient(135deg, #8a4a28 0%, #d08a5c 50%, #96502c 100%)", ink: "#fff4ec", color: "#b56c41" },
  { id: "titanium", name: "Titanium", bg: "linear-gradient(135deg, #5d636b 0%, #9aa1aa 50%, #646a73 100%)", ink: "#ffffff", color: "#80868f" },
  { id: "holo", name: "Holographic", bg: "linear-gradient(120deg, #c9d8ff 0%, #f3c9f1 25%, #c9f5e9 50%, #fde9b8 75%, #c9d8ff 100%)", ink: "#1d1f33", color: "#e2d4f7" },
  { id: "sapphire", name: "Sapphire", bg: "linear-gradient(135deg, #0a1f5c 0%, #1747b8 55%, #0d2a78 100%)", ink: "#f2f6ff", color: "#1747b8" },
  { id: "ruby", name: "Ruby", bg: "linear-gradient(135deg, #4a0612 0%, #a3122f 55%, #5c0918 100%)", ink: "#fff2f4", color: "#a3122f" },
  { id: "amber", name: "Amber", bg: "linear-gradient(135deg, #8a4b05 0%, #e09a1c 55%, #a85d09 100%)", ink: "#1f1404", color: "#e09a1c" },
  { id: "slate", name: "Slate blue", bg: "linear-gradient(135deg, #2a3546 0%, #4b5d78 100%)", ink: "#f2f5fa", color: "#4b5d78" },
  { id: "ivory", name: "Ivory", bg: "linear-gradient(135deg, #f7f1e3 0%, #e8dcc2 100%)", ink: "#2a2417", color: "#efe5cf" },
  { id: "ice", name: "Ice", bg: "linear-gradient(135deg, #dff3ff 0%, #a9d8f2 55%, #e9f7ff 100%)", ink: "#0e2433", color: "#bfe3f7" },
  { id: "obsidian", name: "Obsidian", bg: "radial-gradient(130% 150% at 15% 0%, #2b2440 0%, #0d0b14 60%, #050408 100%)", ink: "#f1eefa", color: "#1b1628" },
  { id: "olive", name: "Olive", bg: "linear-gradient(135deg, #2e3214 0%, #5c6328 100%)", ink: "#f6f7ea", color: "#5c6328" },
  { id: "marble", name: "White marble", bg: "linear-gradient(125deg, #f4f4f2 0%, #e3e4e6 30%, #f7f7f5 45%, #d9dadd 70%, #f2f2f0 100%)", ink: "#1b1d22", color: "#e8e9ea" },
  { id: "custom", name: "Your colours", bg: "", ink: "#ffffff", color: "#2457eb", custom: true },
];

// Metals: the chip, and the colour of the accent lines.
export const METALS = [
  { id: "silver", name: "Silver", tone: "#dfe3e8", chip: "linear-gradient(135deg, #f3f5f7, #aab1ba 55%, #e6e9ed)" },
  { id: "gold", name: "Gold", tone: "#e2c27a", chip: "linear-gradient(135deg, #f7e2a1, #c99a2e 55%, #f3d98b)" },
  { id: "rose", name: "Rose gold", tone: "#ecbcae", chip: "linear-gradient(135deg, #f6d6cd, #c08476 55%, #f0c9be)" },
  { id: "white", name: "White", tone: "#ffffff", chip: "linear-gradient(135deg, #ffffff, #cfd5dd 55%, #f4f6f8)" },
  { id: "copper", name: "Copper", tone: "#e09a6b", chip: "linear-gradient(135deg, #f1c3a2, #a85d32 55%, #e8b08a)" },
  { id: "black", name: "Black", tone: "#16171a", chip: "linear-gradient(135deg, #3a3c41, #0d0e10 55%, #2d2f33)" },
  { id: "blue", name: "Blue steel", tone: "#9cc0ff", chip: "linear-gradient(135deg, #cfe0ff, #5b7fc4 55%, #b9d1ff)" },
  { id: "platinum", name: "Platinum", tone: "#eef1f5", chip: "linear-gradient(135deg, #ffffff, #c4cad3 40%, #8e97a3 70%, #eef1f5)" },
  { id: "bronze", name: "Bronze", tone: "#c99560", chip: "linear-gradient(135deg, #e7c49a, #8a5a2b 55%, #d6aa78)" },
  { id: "jade", name: "Jade", tone: "#8fe0b8", chip: "linear-gradient(135deg, #c9f4de, #3f9b70 55%, #a8e8c8)" },
];
// Textures: the feel of the card's surface, under the accent. t = a light or dark line colour that reads on the finish.
export const TEXTURES = [
  { id: "none", name: "Smooth", svg: () => "" },
  { id: "brushed", name: "Brushed metal", svg: (t, uid) => `<defs><pattern id="${uid}" width="856" height="6" patternUnits="userSpaceOnUse"><rect width="856" height="1" fill="${t}" fill-opacity=".07"/><rect y="3" width="856" height="1" fill="${t}" fill-opacity=".04"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "carbon", name: "Carbon fibre", svg: (t, uid) => `<defs><pattern id="${uid}" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${t}" fill-opacity=".07"/><rect x="8" y="8" width="8" height="8" fill="${t}" fill-opacity=".07"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "dots", name: "Dot grid", svg: (t, uid) => `<defs><pattern id="${uid}" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="1.6" fill="${t}" fill-opacity=".14"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "linen", name: "Linen", svg: (t, uid) => `<defs><pattern id="${uid}" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8 L8 0" stroke="${t}" stroke-opacity=".07" stroke-width="1"/><path d="M0 0 L8 8" stroke="${t}" stroke-opacity=".05" stroke-width="1"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "hex", name: "Hexagons", svg: (t, uid) => `<defs><pattern id="${uid}" width="42" height="72.7" patternUnits="userSpaceOnUse"><path d="M21 0 L42 12.1 L42 36.4 L21 48.5 L0 36.4 L0 12.1 Z M21 48.5 L21 72.7" fill="none" stroke="${t}" stroke-opacity=".08" stroke-width="1.5"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "stripes", name: "Pinstripes", svg: (t, uid) => `<defs><pattern id="${uid}" width="18" height="540" patternUnits="userSpaceOnUse"><rect width="1.5" height="540" fill="${t}" fill-opacity=".08"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "marble", name: "Marble veins", svg: (t) => [[0, 120, 300, 60, 520, 200, 856, 90], [0, 360, 260, 300, 480, 420, 856, 330], [120, 540, 260, 380, 520, 300, 700, 0]].map(([a, b, c, d, e, f, g, i], n) => `<path d="M${a} ${b} C ${c} ${d}, ${e} ${f}, ${g} ${i}" fill="none" stroke="${t}" stroke-opacity="${[0.1, 0.07, 0.05][n]}" stroke-width="${[2.5, 1.5, 1][n]}"/>`).join("") },
  { id: "guilloche", name: "Engraved", svg: (t) => Array.from({ length: 14 }, (_, i) => `<path d="M0 ${60 + i * 34} C 214 ${20 + i * 34}, 428 ${100 + i * 34}, 642 ${60 + i * 34} S 856 ${20 + i * 34}, 1070 ${60 + i * 34}" fill="none" stroke="${t}" stroke-opacity=".06" stroke-width="1"/>`).join("") },
  { id: "diamonds", name: "Diamonds", svg: (t, uid) => `<defs><pattern id="${uid}" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M14 0 L28 14 L14 28 L0 14 Z" fill="none" stroke="${t}" stroke-opacity=".08" stroke-width="1"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "crosshatch", name: "Crosshatch", svg: (t, uid) => `<defs><pattern id="${uid}" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 0 L12 12 M12 0 L0 12" stroke="${t}" stroke-opacity=".06" stroke-width="1"/></pattern></defs><rect width="856" height="540" fill="url(#${uid})"/>` },
  { id: "grain", name: "Matte grain", svg: (t, uid) => `<defs><filter id="${uid}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .18 0"/></filter></defs><rect width="856" height="540" filter="url(#${uid})"/>` },
];
// The rest of the look: card number, chip, contactless mark, lettering, edge and how strong the accent is.
export const NUMBERS = [{ id: "full", name: "Full number" }, { id: "last4", name: "Last 4 only" }, { id: "none", name: "Numberless" }];
export const FONTS = [{ id: "sans", name: "Modern" }, { id: "serif", name: "Classic serif" }, { id: "mono", name: "Typewriter" }, { id: "wide", name: "Wide" }, { id: "round", name: "Rounded" }, { id: "tall", name: "Condensed" }];
export const EDGES = [{ id: "none", name: "No edge" }, { id: "metal", name: "Metal edge" }, { id: "glow", name: "Soft glow" }, { id: "line", name: "Inner line" }, { id: "double", name: "Double line" }];
// A finish over everything: a glossy shine or a frosted, matte look. "none" leaves the card as it is.
export const GLOSSES = [{ id: "none", name: "None" }, { id: "gloss", name: "Gloss" }, { id: "frost", name: "Frosted" }, { id: "vignette", name: "Dark corners" }];
export const STRENGTHS = [{ id: "soft", name: "Subtle" }, { id: "normal", name: "Normal" }, { id: "bold", name: "Bold" }];
export const ANGLES = [{ id: "135", name: "Diagonal" }, { id: "90", name: "Left to right" }, { id: "180", name: "Top to bottom" }, { id: "radial", name: "Glow" }];

// Drawing helpers for the accents below
const R = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);   // fixed pseudo-random, same every time
const fadeR = (uid, cx, cy, r, a = 0.55) => `<radialGradient id="${uid}" cx="${cx}" cy="${cy}" r="${r}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="M" stop-opacity="${a}"/><stop offset="1" stop-color="M" stop-opacity="0"/></radialGradient>`;
const fadeL = (uid, x1, y1, x2, y2, a = 0.5, b = 0) => `<linearGradient id="${uid}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="M" stop-opacity="${b}"/><stop offset="1" stop-color="M" stop-opacity="${a}"/></linearGradient>`;
const defs = (m, s) => `<defs>${s.replaceAll('"M"', `"${m}"`)}</defs>`;
const pts = (arr) => arr.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");

// Newer drawings: accents that no saved card used when they were redrawn (2026-12-22), and the accents added then.
// Never redraw an accent a saved card uses (sheen, lines, band, wave, monogram): add a new one instead.
const REDRAWN = {
  rings: (m, uid) => defs(m, fadeR(uid, 790, 470, 420, 0.75)) + [60, 110, 160, 210, 260, 310, 360].map((r, i) => `<circle cx="790" cy="470" r="${r}" fill="none" stroke="url(#${uid})" stroke-width="${i % 2 ? 1.2 : 2.4}"/>`).join("") + `<circle cx="790" cy="470" r="22" fill="${m}" fill-opacity=".3"/>`,
  orbit: (m, uid) => defs(m, fadeL(uid, 330, 0, 856, 0, 0.55, 0.05)) + `<ellipse cx="650" cy="250" rx="320" ry="96" transform="rotate(-16 650 250)" fill="none" stroke="url(#${uid})" stroke-width="2"/><ellipse cx="650" cy="250" rx="250" ry="70" transform="rotate(-16 650 250)" fill="none" stroke="url(#${uid})" stroke-width="1" stroke-dasharray="3 7"/>`
    + `<circle cx="650" cy="250" r="46" fill="${m}" fill-opacity=".14"/><circle cx="650" cy="250" r="46" fill="none" stroke="${m}" stroke-opacity=".35" stroke-width="1.5"/><circle cx="352" cy="324" r="8" fill="${m}" fill-opacity=".75"/><circle cx="352" cy="324" r="16" fill="${m}" fill-opacity=".15"/>`,
  stars: (m) => { const r = R(7); let s = ""; for (let i = 0; i < 70; i++) { const x = 430 + r() * 420, y = 15 + r() * 510, z = r(); s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(0.6 + z * z * 2.6).toFixed(1)}" fill="${m}" fill-opacity="${(0.25 + z * 0.6).toFixed(2)}"/>`; }
    const spark = (x, y, k) => `<path d="M${x} ${y - 22 * k} Q${x + 3 * k} ${y - 3 * k} ${x + 22 * k} ${y} Q${x + 3 * k} ${y + 3 * k} ${x} ${y + 22 * k} Q${x - 3 * k} ${y + 3 * k} ${x - 22 * k} ${y} Q${x - 3 * k} ${y - 3 * k} ${x} ${y - 22 * k}Z" fill="${m}" fill-opacity=".85"/>`;
    return s + spark(720, 120, 1) + spark(560, 330, 0.55) + spark(810, 400, 0.4); },
  chevron: (m, uid) => defs(m, fadeL(uid, 520, 0, 856, 0, 0.45, 0)) + [0, 1, 2, 3, 4, 5].map((i) => `<path d="M ${540 + i * 46} -10 L ${700 + i * 46} 270 L ${540 + i * 46} 550" fill="none" stroke="url(#${uid})" stroke-width="${i % 2 ? 2 : 10}" stroke-linejoin="round"/>`).join(""),
  topo: (m, uid) => defs(m, fadeR(uid, 720, 260, 420, 0.5)) + Array.from({ length: 9 }, (_, i) => { const r = 40 + i * 38; const p = []; for (let a = 0; a <= 360; a += 10) { const t = (a * Math.PI) / 180, w = 1 + 0.16 * Math.sin(3 * t + i * 0.5) + 0.08 * Math.cos(5 * t); p.push([720 + Math.cos(t) * r * w * 1.25, 260 + Math.sin(t) * r * w]); } return `<path d="${pts(p)}Z" fill="none" stroke="url(#${uid})" stroke-width="1.4"/>`; }).join(""),
  split: (m, uid) => defs(m, fadeL(uid, 400, 0, 856, 540, 0.2, 0.06)) + `<polygon points="540,0 856,0 856,540 380,540" fill="url(#${uid})"/><path d="M540 0 L380 540" stroke="${m}" stroke-opacity=".55" stroke-width="2"/><path d="M556 0 L396 540" stroke="${m}" stroke-opacity=".2" stroke-width="1"/>`,
  corner: (m, uid) => defs(m, fadeR(uid, 856, 540, 420, 0.7)) + [160, 230, 300, 370].map((r, i) => `<path d="M 856 ${540 - r} A ${r} ${r} 0 0 0 ${856 - r} 540" fill="none" stroke="url(#${uid})" stroke-width="${[3, 1.5, 3, 1][i]}"/>`).join("") + `<circle cx="${856 - 230 * 0.7071}" cy="${540 - 230 * 0.7071}" r="6" fill="${m}" fill-opacity=".7"/>`,
  diagonal: (m, uid) => defs(m, fadeL(uid, 450, 0, 856, 0, 0.3, 0)) + Array.from({ length: 9 }, (_, i) => `<rect x="${520 + i * 34}" y="-220" width="${i % 3 ? 4 : 14}" height="1000" transform="rotate(30 ${520 + i * 34} 270)" fill="url(#${uid})"/>`).join(""),
  rosette: (m) => { const p = []; const R1 = 150, r1 = 45, d = 110; for (let t = 0; t <= Math.PI * 6 + 0.02; t += 0.02) { p.push([700 + (R1 - r1) * Math.cos(t) + d * Math.cos(((R1 - r1) / r1) * t), 290 + (R1 - r1) * Math.sin(t) - d * Math.sin(((R1 - r1) / r1) * t)]); }
    return `<path d="${pts(p)}" fill="none" stroke="${m}" stroke-opacity=".22" stroke-width=".9"/><circle cx="700" cy="290" r="232" fill="none" stroke="${m}" stroke-opacity=".25" stroke-width="1.2"/><circle cx="700" cy="290" r="240" fill="none" stroke="${m}" stroke-opacity=".12" stroke-width="1"/>`; },
  globe: (m, uid) => { const cx = 700, cy = 280, r = 180; let s = defs(m, fadeR(uid, cx - 60, cy - 70, 300, 0.55)) + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${m}" fill-opacity=".06"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#${uid})" stroke-width="2"/>`;
    for (const k of [0.25, 0.55, 0.85]) s += `<ellipse cx="${cx}" cy="${cy}" rx="${r * k}" ry="${r}" fill="none" stroke="url(#${uid})" stroke-width="1.2"/>`;
    for (const y of [-120, -60, 0, 60, 120]) { const w = Math.sqrt(r * r - y * y); s += `<ellipse cx="${cx}" cy="${cy + y}" rx="${w}" ry="${(w * 0.12).toFixed(1)}" fill="none" stroke="url(#${uid})" stroke-width="1.2"/>`; }
    return s + `<ellipse cx="${cx}" cy="${cy}" rx="${r + 40}" ry="34" transform="rotate(-20 ${cx} ${cy})" fill="none" stroke="${m}" stroke-opacity=".3" stroke-width="1.5"/>`; },
  circuit: (m, uid) => { const r = R(11); let s = defs(m, fadeL(uid, 420, 0, 856, 0, 0.55, 0.05));
    for (let i = 0; i < 11; i++) { const y = 30 + i * 46, x = 440 + r() * 160, bend = 40 + r() * 60, up = r() < 0.5 ? -1 : 1;
      s += `<path d="M${x.toFixed(0)} ${y} H${(x + 90).toFixed(0)} l${bend.toFixed(0)} ${(up * bend).toFixed(0)} H856" fill="none" stroke="url(#${uid})" stroke-width="1.6"/><circle cx="${x.toFixed(0)}" cy="${y}" r="4.5" fill="none" stroke="${m}" stroke-opacity=".5" stroke-width="1.6"/>`;
      if (r() < 0.5) s += `<rect x="${(x + 150 + bend).toFixed(0)}" y="${(y + up * bend - 5).toFixed(0)}" width="10" height="10" fill="${m}" fill-opacity=".35"/>`; }
    return s; },
  peaks: (m, uid) => defs(m, fadeL(uid, 0, 200, 0, 540, 0.16, 0.02)) + `<circle cx="720" cy="190" r="54" fill="${m}" fill-opacity=".16"/><circle cx="720" cy="190" r="54" fill="none" stroke="${m}" stroke-opacity=".3" stroke-width="1.5"/>`
    + `<path d="M300 540 L470 360 L540 420 L650 290 L760 400 L856 330 L856 540Z" fill="url(#${uid})"/><path d="M300 540 L470 360 L540 420 L650 290 L760 400 L856 330" fill="none" stroke="${m}" stroke-opacity=".4" stroke-width="1.6"/>`
    + `<path d="M420 540 L580 410 L660 470 L760 380 L856 450 L856 540Z" fill="${m}" fill-opacity=".1"/><path d="M640 300 L650 290 L662 302" fill="none" stroke="${m}" stroke-opacity=".7" stroke-width="2"/>`,
  prism: (m, uid) => defs(m, fadeL(uid, 856, 0, 480, 400, 0, 0.3)) + [[300, 0.9], [230, 0.7], [160, 0.5], [90, 0.35]].map(([w, o], i) => `<polygon points="${856 - w * 1.6},0 856,0 856,${w * 1.8}" fill="url(#${uid})" opacity="${o}"/>`).join("") + `<path d="M${856 - 480} 0 L856 540" stroke="${m}" stroke-opacity=".18" stroke-width="1"/>`,
  fade: (m) => { let s = ""; for (let c = 0; c < 18; c++) for (let r = 0; r < 12; r++) { const x = 460 + c * 22 + (r % 2) * 11, y = 22 + r * 46, k = (c / 17) * (1 - Math.abs(r - 5.5) / 9); if (k > 0.05) s += `<circle cx="${x}" cy="${y}" r="${(k * 7).toFixed(2)}" fill="${m}" fill-opacity=".35"/>`; } return s; },
  ribbon: (m, uid) => defs(m, fadeL(uid, 0, 0, 856, 0, 0.3, 0.02)) + `<path d="M0 360 C 220 250, 480 500, 856 280 L 856 330 C 480 560, 220 310, 0 410 Z" fill="url(#${uid})"/><path d="M0 300 C 260 210, 520 420, 856 230 L 856 250 C 520 450, 260 240, 0 320 Z" fill="url(#${uid})" opacity=".7"/><path d="M0 360 C 220 250, 480 500, 856 280" fill="none" stroke="${m}" stroke-opacity=".4" stroke-width="1.4"/>`,
  frame: (m) => { const o = (x, y, sx, sy) => `<path d="M${x} ${y + 60 * sy} V${y} H${x + 60 * sx}" fill="none" stroke="${m}" stroke-opacity=".55" stroke-width="2.5"/><path d="M${x + 12 * sx} ${y + 44 * sy} V${y + 12 * sy} H${x + 44 * sx}" fill="none" stroke="${m}" stroke-opacity=".35" stroke-width="1.2"/><circle cx="${x + 12 * sx}" cy="${y + 12 * sy}" r="3" fill="${m}" fill-opacity=".6"/>`;
    return `<rect x="22" y="22" width="812" height="496" rx="24" fill="none" stroke="${m}" stroke-opacity=".22" stroke-width="1.2"/>` + o(30, 30, 1, 1) + o(826, 30, -1, 1) + o(30, 510, 1, -1) + o(826, 510, -1, -1); },
};

const ADDED = [
  { id: "beam", name: "Light beam", svg: (m, uid) => `<defs><linearGradient id="${uid}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><filter id="${uid}b"><feGaussianBlur stdDeviation="14"/></filter></defs><polygon points="430,0 640,0 340,540 130,540" fill="url(#${uid})" filter="url(#${uid}b)"/><polygon points="660,0 700,0 400,540 360,540" fill="url(#${uid})"/>` },
  { id: "silk", name: "Silk", svg: (m, uid) => defs(m, fadeL(uid, 300, 0, 856, 0, 0.45, 0)) + Array.from({ length: 16 }, (_, i) => `<path d="M 300 ${560 - i * 6} C 480 ${420 - i * 14}, 600 ${120 + i * 16}, 856 ${60 + i * 12}" fill="none" stroke="url(#${uid})" stroke-width="1"/>`).join("") },
  { id: "deco", name: "Art deco", svg: (m) => Array.from({ length: 13 }, (_, i) => { const a = (Math.PI * (i + 0.5)) / 13; return `<path d="M856 540 L${(856 - Math.cos(a) * 520).toFixed(1)} ${(540 - Math.sin(a) * 520).toFixed(1)}" stroke="${m}" stroke-opacity=".18" stroke-width="1.4"/>`; }).join("") + [180, 260, 340].map((r, i) => `<path d="M ${856 - r} 540 A ${r} ${r} 0 0 1 856 ${540 - r}" fill="none" stroke="${m}" stroke-opacity="${[0.45, 0.3, 0.2][i]}" stroke-width="${[3, 1.5, 1][i]}"/>`).join("") },
  { id: "bubbles", name: "Bubbles", svg: (m) => { const r = R(5); let s = ""; for (let i = 0; i < 16; i++) { const x = 470 + r() * 380, y = 20 + r() * 500, z = 10 + r() * r() * 90; s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${z.toFixed(0)}" fill="${m}" fill-opacity=".06" stroke="${m}" stroke-opacity=".28" stroke-width="1.2"/>`; } return s; } },
  { id: "sea", name: "Ocean waves", svg: (m) => [0, 1, 2, 3].map((i) => `<path d="M0 ${380 + i * 40} C 140 ${340 + i * 40}, 280 ${420 + i * 40}, 428 ${380 + i * 40} S 716 ${340 + i * 40}, 856 ${380 + i * 40} L856 540 L0 540Z" fill="${m}" fill-opacity="${0.05 + i * 0.03}"/>`).join("") + `<path d="M0 380 C 140 340, 280 420, 428 380 S 716 340, 856 380" fill="none" stroke="${m}" stroke-opacity=".4" stroke-width="1.5"/>` },
  { id: "grid", name: "Horizon grid", svg: (m, uid) => defs(m, fadeL(uid, 0, 300, 0, 540, 0.45, 0)) + Array.from({ length: 15 }, (_, i) => `<path d="M${428 + (i - 7) * 26} 300 L${428 + (i - 7) * 150} 540" stroke="url(#${uid})" stroke-width="1"/>`).join("") + [310, 330, 360, 400, 455, 525].map((y) => `<path d="M0 ${y} H856" stroke="url(#${uid})" stroke-width="1"/>`).join("") + `<circle cx="428" cy="250" r="70" fill="${m}" fill-opacity=".12"/>` },
  { id: "comet", name: "Comet", svg: (m, uid) => `<defs><linearGradient id="${uid}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${m}" stop-opacity="0"/><stop offset="1" stop-color="${m}" stop-opacity=".6"/></linearGradient></defs><path d="M360 470 Q 560 330 760 150" fill="none" stroke="url(#${uid})" stroke-width="9" stroke-linecap="round"/><path d="M400 480 Q 580 360 760 150" fill="none" stroke="url(#${uid})" stroke-width="2"/><circle cx="762" cy="148" r="11" fill="${m}" fill-opacity=".9"/><circle cx="762" cy="148" r="26" fill="${m}" fill-opacity=".15"/>` },
  { id: "spark", name: "Big sparkle", svg: (m, uid) => `<defs><radialGradient id="${uid}"><stop offset="0" stop-color="${m}" stop-opacity=".35"/><stop offset="1" stop-color="${m}" stop-opacity="0"/></radialGradient></defs><circle cx="700" cy="230" r="170" fill="url(#${uid})"/><path d="M700 80 Q712 218 850 230 Q712 242 700 380 Q688 242 550 230 Q688 218 700 80Z" fill="${m}" fill-opacity=".55"/><path d="M700 150 Q706 224 780 230 Q706 236 700 310 Q694 236 620 230 Q694 224 700 150Z" fill="#fff" fill-opacity=".35"/>` },
  { id: "glow", name: "Soft glow", svg: (m, uid) => `<defs><filter id="${uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter></defs><g filter="url(#${uid})"><circle cx="720" cy="120" r="130" fill="${m}" fill-opacity=".38"/><circle cx="560" cy="430" r="110" fill="${m}" fill-opacity=".22"/><circle cx="830" cy="420" r="90" fill="#fff" fill-opacity=".14"/></g>` },
  { id: "petals", name: "Petals", svg: (m) => Array.from({ length: 12 }, (_, i) => `<ellipse cx="700" cy="170" rx="38" ry="100" transform="rotate(${i * 30} 700 270)" fill="${m}" fill-opacity=".06" stroke="${m}" stroke-opacity=".3" stroke-width="1.2"/>`).join("") + `<circle cx="700" cy="270" r="22" fill="${m}" fill-opacity=".35"/><circle cx="700" cy="270" r="210" fill="none" stroke="${m}" stroke-opacity=".14" stroke-width="1"/>` },
  { id: "ripple", name: "Ripple", svg: (m, uid) => defs(m, fadeR(uid, 640, 270, 420, 0.5)) + Array.from({ length: 10 }, (_, i) => `<ellipse cx="640" cy="270" rx="${40 + i * 42}" ry="${(40 + i * 42) * 0.42}" fill="none" stroke="url(#${uid})" stroke-width="${i % 3 ? 1 : 2}"/>`).join("") },
  { id: "bars", name: "Sound bars", svg: (m) => { const r = R(3); let s = ""; for (let i = 0; i < 26; i++) { const hgt = 20 + (Math.sin(i / 3) + 1) * 55 + r() * 40; s += `<rect x="${470 + i * 14}" y="${(540 - 40 - hgt).toFixed(0)}" width="6" height="${hgt.toFixed(0)}" rx="3" fill="${m}" fill-opacity="${(0.12 + (i / 26) * 0.25).toFixed(2)}"/>`; } return s; } },
];

// Accents: one quiet detail, drawn on an 856 by 540 card. m = the metal colour.
export const ACCENTS = [
  { id: "none", name: "None", svg: () => "" },
  { id: "sheen", name: "Sheen", svg: (m, uid) => `<defs><linearGradient id="${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><polygon points="380,0 600,0 300,540 80,540" fill="url(#${uid})"/>` },
  { id: "lines", name: "Fine lines", svg: (m) => [0, 1, 2, 3].map((i) => `<path d="M ${500 + i * 34} 540 C ${560 + i * 34} 360, ${700 + i * 30} 260, 856 ${170 - i * 26}" fill="none" stroke="${m}" stroke-opacity=".32" stroke-width="2"/>`).join("") },
  { id: "rings", name: "Rings", svg: REDRAWN.rings },
  { id: "band", name: "Side band", svg: (m) => `<rect x="676" y="0" width="96" height="540" fill="${m}" fill-opacity=".10"/><rect x="676" y="0" width="2" height="540" fill="${m}" fill-opacity=".35"/>` },
  { id: "orbit", name: "Orbit", svg: REDRAWN.orbit },
  { id: "stars", name: "Stars", svg: REDRAWN.stars },
  { id: "chevron", name: "Chevrons", svg: REDRAWN.chevron },
  { id: "topo", name: "Contours", svg: REDRAWN.topo },
  { id: "split", name: "Two-tone", svg: REDRAWN.split },
  { id: "corner", name: "Corner arc", svg: REDRAWN.corner },
  { id: "diagonal", name: "Diagonal stripes", svg: REDRAWN.diagonal },
  { id: "monogram", name: "Big initial", svg: (m, uid, letter) => `<text x="830" y="500" text-anchor="end" font-family="Georgia, serif" font-weight="700" font-size="460" fill="${m}" fill-opacity=".12">${letter || "G"}</text>` },
  { id: "rosette", name: "Rosette", svg: REDRAWN.rosette },
  { id: "globe", name: "Globe", svg: REDRAWN.globe },
  { id: "circuit", name: "Circuit", svg: REDRAWN.circuit },
  { id: "peaks", name: "Mountains", svg: REDRAWN.peaks },
  { id: "prism", name: "Prism", svg: REDRAWN.prism },
  { id: "fade", name: "Dot fade", svg: REDRAWN.fade },
  { id: "ribbon", name: "Ribbon", svg: REDRAWN.ribbon },
  { id: "frame", name: "Crest frame", svg: REDRAWN.frame },
  { id: "wave", name: "Soft wave", svg: (m) => `<path d="M0 420 C 220 340, 420 500, 856 380 L 856 540 L 0 540 Z" fill="${m}" fill-opacity=".10"/><path d="M0 420 C 220 340, 420 500, 856 380" fill="none" stroke="${m}" stroke-opacity=".3" stroke-width="2"/>` },
  ...ADDED,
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
  { id: "titanium", name: "Titanium", style: { finish: "titanium", texture: "brushed", accent: "none", metal: "black", font: "wide", number: "none" } },
  { id: "carbon", name: "Carbon", style: { finish: "black", texture: "carbon", accent: "corner", metal: "silver", edge: "metal" } },
  { id: "nebula", name: "Nebula", style: { finish: "nebula", accent: "stars", metal: "silver", number: "last4" } },
  { id: "aurora", name: "Aurora", style: { finish: "aurora", accent: "topo", metal: "white" } },
  { id: "sunset", name: "Sunset", style: { finish: "sunset", accent: "wave", metal: "white", font: "wide" } },
  { id: "holo", name: "Holo", style: { finish: "holo", texture: "linen", accent: "none", metal: "silver", number: "none" } },
  { id: "heritage", name: "Heritage", style: { finish: "forest", texture: "linen", accent: "monogram", metal: "gold", font: "serif" } },
  { id: "copper", name: "Copper", style: { finish: "copper", texture: "brushed", accent: "sheen", metal: "copper", edge: "metal" } },
  { id: "sapphire", name: "Sapphire", style: { finish: "sapphire", texture: "guilloche", accent: "rosette", metal: "platinum", gloss: "gloss" } },
  { id: "ruby", name: "Ruby", style: { finish: "ruby", accent: "frame", metal: "gold", font: "serif", gloss: "gloss" } },
  { id: "obsidian", name: "Obsidian", style: { finish: "obsidian", texture: "diamonds", accent: "none", metal: "platinum", number: "none", edge: "line" } },
  { id: "marble", name: "Marble", style: { finish: "marble", texture: "marble", accent: "none", metal: "gold", font: "serif", number: "last4" } },
  { id: "explorer", name: "Explorer", style: { finish: "olive", accent: "peaks", metal: "bronze", font: "tall" } },
  { id: "global", name: "Global", style: { finish: "slate", accent: "globe", metal: "silver", edge: "double" } },
  { id: "tech", name: "Tech", style: { finish: "black", accent: "circuit", metal: "jade", font: "mono", gloss: "vignette" } },
  { id: "frost", name: "Frost", style: { finish: "ice", accent: "fade", metal: "white", font: "round", gloss: "frost" } },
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

const HEX = /^#[0-9a-f]{6}$/i;
const one = (list, id, d) => (pick(list, id) || pick(list, d) || list[0]).id;
// A valid design from anything, or null (no design: the card uses its plain colour).
export function cardStyle(v) {
  if (!v || typeof v !== "object") return null;
  if (!v.finish && v.bg) v = fromOld(v);
  const finish = pick(FINISHES, v.finish);
  if (!finish) return null;
  const out = { finish: finish.id, accent: one(ACCENTS, v.accent, "none"), metal: one(METALS, v.metal, "silver"), texture: one(TEXTURES, v.texture, "none"),
    strength: one(STRENGTHS, v.strength, "normal"), number: one(NUMBERS, v.number, "full"), font: one(FONTS, v.font, "sans"), edge: one(EDGES, v.edge, "none"),
    chip: v.chip !== false, contactless: v.contactless !== false, gloss: one(GLOSSES, v.gloss, "none") };
  if (finish.custom) {
    out.c1 = HEX.test(String(v.c1 || "")) ? String(v.c1).toLowerCase() : "#1b2a6b";
    out.c2 = HEX.test(String(v.c2 || "")) ? String(v.c2).toLowerCase() : "#2457eb";
    if (HEX.test(String(v.c3 || ""))) out.c3 = String(v.c3).toLowerCase();   // optional third colour, in the middle
    out.angle = one(ANGLES, v.angle, "135");
    out.ink = v.ink === "dark" ? "dark" : "light";
  }
  return out;
}

// light or dark lines for textures, from the text colour
const isLight = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };
const STRENGTH = { soft: 0.55, normal: 1, bold: 1.8 };
const GLOSS_SVG = {
  gloss: (id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".45" stop-color="#fff" stop-opacity=".04"/><stop offset=".46" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="856" height="540" fill="url(#${id})"/>`,
  frost: (id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity=".06"/></linearGradient></defs><rect width="856" height="540" fill="url(#${id})"/>`,
  vignette: (id) => `<defs><radialGradient id="${id}" cx=".5" cy=".5" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></radialGradient></defs><rect width="856" height="540" fill="url(#${id})"/>`,
};

// What to draw: background, text colour, chip, and the texture and accent as SVG. letter = the bank's initial (Big initial accent).
export function renderCard(v, letter = "") {
  const s = cardStyle(v);
  if (!s) return null;
  const f = pick(FINISHES, s.finish), m = pick(METALS, s.metal), a = pick(ACCENTS, s.accent), t = pick(TEXTURES, s.texture);
  let bg = f.bg, ink = f.ink;
  if (f.custom) {
    bg = s.c3
      ? (s.angle === "radial" ? `radial-gradient(120% 140% at 85% 10%, ${s.c2} 0%, ${s.c3} 40%, ${s.c1} 80%)` : `linear-gradient(${s.angle}deg, ${s.c1} 0%, ${s.c3} 50%, ${s.c2} 100%)`)
      : (s.angle === "radial" ? `radial-gradient(120% 140% at 85% 10%, ${s.c2} 0%, ${s.c1} 70%)` : `linear-gradient(${s.angle}deg, ${s.c1} 0%, ${s.c2} 100%)`);
    ink = s.ink === "dark" ? "#14182a" : "#ffffff";
  }
  // every drawing gets its own ids: Safari can't use a gradient or pattern defined in a hidden part of the page
  const uid = `gbsh${++drawn}`;
  const lines = isLight(ink) ? "#ffffff" : "#000000";
  const tex = t.svg(lines, `${uid}t`), acc = a.svg(m.tone, uid, String(letter || "").slice(0, 1).toUpperCase().replace(/[^A-Z0-9]/, ""));
  const inner = (tex ? `<g>${tex}</g>` : "") + (acc ? `<g opacity="${Math.min(1, STRENGTH[s.strength])}">${s.strength === "bold" ? acc + acc : acc}</g>` : "") + (GLOSS_SVG[s.gloss]?.(`${uid}g`) || "");
  return { style: s, bg, ink, chip: m.chip, tone: m.tone,
    svg: inner ? `<svg viewBox="0 0 856 540" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${inner}</svg>` : "" };
}

// The colour that stands for a design (the in-game card's name colour).
export function styleColor(style) {
  const s = cardStyle(style);
  if (!s) return null;
  return pick(FINISHES, s.finish).custom ? s.c2 : pick(FINISHES, s.finish).color;
}
