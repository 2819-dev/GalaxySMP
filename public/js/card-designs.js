// Bank card designs. A design uses the same parts as gift cards (giftcard-designs.js): background, artwork,
// foil color and foil pattern. Players design their own debit and credit cards; banks design the default look
// of each card type. Used by the website (#Bank) and the server (to check a design before saving it).
import { BACKGROUNDS, ARTWORK, FOILS, PATTERNS } from "./giftcard-designs.js";

export { BACKGROUNDS, ARTWORK, FOILS, PATTERNS };
export const LABEL_MAX = 24;   // characters in a card's name

// Quick starts for a bank card
export const CARD_STARTS = [
  { id: "classic", name: "Classic", style: { bg: "royal", art: "glow", foil: "silver", pattern: "frame" } },
  { id: "midnight", name: "Midnight", style: { bg: "midnight", art: "orbit", foil: "silver", pattern: "constellation" } },
  { id: "black", name: "Black", style: { bg: "graphite", art: "none", foil: "silver", pattern: "pinstripe" } },
  { id: "gold", name: "Gold", style: { bg: "gold", art: "glow", foil: "gold", pattern: "deco" } },
  { id: "platinum", name: "Platinum", style: { bg: "pearl", art: "glow", foil: "silver", pattern: "arcs" } },
  { id: "ocean", name: "Ocean", style: { bg: "ocean", art: "waves", foil: "none", pattern: "frame" } },
  { id: "emerald", name: "Emerald", style: { bg: "emerald", art: "stars", foil: "gold", pattern: "flow" } },
  { id: "rose", name: "Rose", style: { bg: "rose", art: "bubbles", foil: "rose", pattern: "flow" } },
  { id: "sunset", name: "Sunset", style: { bg: "sunset", art: "rays", foil: "none", pattern: "frame" } },
  { id: "violet", name: "Holo", style: { bg: "violet", art: "glow", foil: "holo", pattern: "arcs" } },
];

const pick = (list, id) => list.find((x) => x.id === id);

// A valid design from anything, or null (no design: the card uses its plain color).
export function cardStyle(v) {
  if (!v || typeof v !== "object") return null;
  const bg = pick(BACKGROUNDS, v.bg);
  if (!bg) return null;
  const foil = pick(FOILS, v.foil) || FOILS[0];
  return {
    bg: bg.id,
    art: (pick(ARTWORK, v.art) || ARTWORK[0]).id,
    foil: foil.id,
    pattern: (pick(PATTERNS, v.pattern) || PATTERNS[0]).id,
  };
}

// The color that stands for a design (the in-game card's name color).
export function styleColor(style) {
  const bg = pick(BACKGROUNDS, style?.bg);
  if (!bg) return null;
  return (bg.bg.match(/#[0-9a-f]{6}/gi) || [])[1] || (bg.bg.match(/#[0-9a-f]{6}/gi) || [])[0] || null;
}
