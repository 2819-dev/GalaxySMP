// The picture you can share at the end of Galaxy Wrapped (1080 x 1920): the same moving glass, frozen, with your numbers on it.
import { Glass, PALETTES } from "/js/wrapped-glass.js";

const W = 1080, H = 1920, HEAD = '"Unbounded Variable", "Arial Black", sans-serif', BODY = '"Inter Variable", system-ui, sans-serif';

// rows: [[label, value], ...]; big: { value, unit }; quiz: "4 of 6" or null
export function shareCanvas({ name, period, big, rows, type, quiz, palette = "cobalt" }) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d"), [a, b, , tint, ink] = PALETTES[palette];
  const back = g.createLinearGradient(0, 0, W, H);
  back.addColorStop(0, a); back.addColorStop(1, b); g.fillStyle = back; g.fillRect(0, 0, W, H);
  const card = { left: 70, top: 250, width: 940, height: 1420 };
  const cv = document.createElement("canvas");
  const glass = new Glass(cv, { still: true, scale: 1, seed: 11 });
  if (glass.ok) {
    glass.radius = 84; glass.resize(W, H); glass.colors(palette, true); glass.shape(card);
    g.drawImage(cv, 0, 0, W, H); glass.stop();
  } else {
    g.fillStyle = tint; g.globalAlpha = 0.8; g.beginPath(); g.roundRect?.(card.left, card.top, card.width, card.height, 84); g.fill(); g.globalAlpha = 1;
  }
  const text = (t, x, y, size, { font = BODY, weight = 600, alpha = 1, align = "left", max = 0, min = 30, col = ink } = {}) => {
    let s = size, str = String(t);
    const set = () => { g.font = `${weight} ${s}px ${font}`; };
    set();
    while (max && g.measureText(str).width > max && s > min) { s -= 2; set(); }
    while (max && g.measureText(str).width > max && str.length > 3) str = `${str.slice(0, -2)}…`;
    g.textAlign = align; g.fillStyle = col; g.globalAlpha = alpha; g.fillText(str, x, y); g.globalAlpha = 1;
  };
  const L = 140, R = W - 140, ROOM = R - L;
  g.fillStyle = "#fff"; g.strokeStyle = "#111"; g.lineWidth = 6; g.beginPath(); g.ellipse(W / 2, 138, 430, 82, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  text(`GALAXY WRAPPED ${period.toUpperCase()}`, W / 2, 158, 58, { weight: 900, align: "center", col: "#111", max: 700 });
  g.shadowColor = "rgba(0,0,0,.22)"; g.shadowBlur = 24;
  text("galaxymc.us/wrapped", W / 2, 1800, 44, { weight: 700, align: "center", col: "#ffffff" });
  g.shadowBlur = 0;
  text(name, L, 380, 62, { font: HEAD, weight: 700, max: ROOM });
  text(big.value, L - 8, 640, 230, { font: HEAD, weight: 700, max: ROOM, min: 90 });
  text(big.unit, L, 716, 46, { weight: 600, alpha: 0.86 });
  let y = 830;
  const step = Math.min(128, 500 / Math.max(1, rows.length));
  for (const [k, v] of rows) {
    g.globalAlpha = 0.24; g.fillStyle = ink; g.fillRect(L, y - 30, ROOM, 2); g.globalAlpha = 1;
    text(k, L, y + 50, 38, { weight: 500, alpha: 0.86 });
    text(v, R, y + 52, 46, { weight: 750, align: "right", max: 470 });
    y += step;
  }
  if (type) {
    // the player type (and the quiz score) sit on a lighter piece of glass at the bottom
    const top = 1376, ht = 230;
    g.fillStyle = ink; g.globalAlpha = 0.14; g.beginPath(); g.roundRect ? g.roundRect(110, top, 860, ht, 58) : g.rect(110, top, 860, ht); g.fill(); g.globalAlpha = 1;
    text("Player type", 160, top + 76, 36, { weight: 500, alpha: 0.86 });
    text(type, 160, top + 160, 64, { font: HEAD, weight: 700, max: quiz ? 540 : 760, min: 34 });
    if (quiz) {
      text("Quiz score", 920, top + 76, 36, { weight: 500, alpha: 0.86, align: "right" });
      text(quiz, 920, top + 160, 64, { font: HEAD, weight: 700, align: "right", max: 230 });
    }
  }
  return c;
}
