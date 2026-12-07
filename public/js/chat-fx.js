// A little surprise for #Chat. Everything is drawn on one temporary canvas that removes itself.
const WORD = String.fromCharCode(119, 111, 111, 106, 119, 97, 106);
let last = 0;

const reduced = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) || document.documentElement.dataset.calm === "1";
const rnd = (a, b) => a + Math.random() * (b - a);
const sprite = (color, alpha = 1) => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, color); rg.addColorStop(0.45, color); rg.addColorStop(1, "rgba(0,0,0,0)");
  g.globalAlpha = alpha; g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  return c;
};

// Called for every message that arrives live in the channel being looked at (never for history).
export function surprise(m) {
  if (!m || typeof m.content !== "string" || m.bot || m.kind) return;
  if (!m.content.toLowerCase().includes(WORD)) return;
  if (reduced() || document.hidden || Date.now() - last < 4000) return;
  last = Date.now();
  const el = document.querySelector(`.msg[data-id="${String(m.id).replace(/[^0-9a-z_-]/gi, "")}"]`);
  const r = el?.getBoundingClientRect();
  const onScreen = r && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  const x = onScreen ? Math.min(innerWidth - 24, Math.max(24, r.left + Math.min(r.width, 460) / 2)) : innerWidth / 2;
  const y = onScreen ? r.top + r.height / 2 : innerHeight * 0.45;
  if (el) { el.classList.add("fx-pop"); setTimeout(() => el.classList.remove("fx-pop"), 1100); }
  boom(x, y);
}

function boom(x, y) {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  const cv = document.createElement("canvas");
  cv.setAttribute("aria-hidden", "true");
  cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000";
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  document.body.append(cv);
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);

  // the whole page shakes for a moment
  const main = document.getElementById("main");
  main?.animate?.([{ transform: "translate(0,0)" }, { transform: "translate(-10px,6px)" }, { transform: "translate(8px,-7px)" }, { transform: "translate(-6px,4px)" },
    { transform: "translate(4px,-3px)" }, { transform: "translate(-2px,1px)" }, { transform: "translate(0,0)" }], { duration: 560, easing: "ease-out" });

  const ramp = ["#ffffff", "#fff3b0", "#ffc83d", "#ff7a1a", "#d82c0d", "#5c1409"].map((c) => sprite(c));
  const smokeS = sprite("#46464e", 0.9);
  const fire = Array.from({ length: 120 }, () => { const a = rnd(0, 6.283), s = rnd(60, 760) * Math.random() ** 0.5; return { vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.55, 1.35), r: rnd(12, 38), x, y }; });
  const sparks = Array.from({ length: 70 }, () => { const a = rnd(0, 6.283), s = rnd(300, 1100); return { vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.5, 1.3), x, y }; });
  const smoke = Array.from({ length: 20 }, () => { const a = rnd(0, 6.283), s = rnd(20, 240); return { vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: rnd(1.3, 2.1), r: rnd(30, 70), x, y, d: rnd(0, 0.25) }; });
  const debris = Array.from({ length: 28 }, () => { const a = rnd(-3.6, 0.45), s = rnd(250, 900); return { vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.9, 1.7), x, y, rot: rnd(0, 6), vr: rnd(-12, 12), s: rnd(4, 10) }; });
  const flashR = Math.hypot(W, H) * 0.6;

  const start = performance.now();
  let raf = 0;
  const END = 2.4;
  function frame(now) {
    const t = Math.max(0, (now - start) / 1000);
    g.clearRect(0, 0, W, H);
    // the flash
    if (t < 0.5) {
      const k = t / 0.5, a = (1 - k) ** 1.6, rad = flashR * (0.15 + k * 0.85);
      const rg = g.createRadialGradient(x, y, 0, x, y, rad);
      rg.addColorStop(0, `rgba(255,255,255,${a})`); rg.addColorStop(0.25, `rgba(255,214,120,${a * 0.85})`); rg.addColorStop(0.6, `rgba(255,110,30,${a * 0.4})`); rg.addColorStop(1, "rgba(255,60,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    // smoke drifts up and fades
    g.globalCompositeOperation = "source-over";
    for (const p of smoke) {
      const age = t - p.d; if (age <= 0 || age > p.life) continue;
      const k = age / p.life, drag = Math.exp(-2 * age);
      const px = p.x + p.vx * (1 - drag) / 2, py = p.y + p.vy * (1 - drag) / 2 - age * 36, r = p.r * (0.6 + k * 1.8);
      g.globalAlpha = 0.5 * Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (1 - k);
      g.drawImage(smokeS, px - r, py - r, r * 2, r * 2);
    }
    // fire
    g.globalCompositeOperation = "lighter";
    for (const p of fire) {
      if (t > p.life) continue;
      const k = t / p.life, drag = Math.exp(-3.2 * t);
      const px = p.x + p.vx * (1 - drag) / 3.2, py = p.y + p.vy * (1 - drag) / 3.2 - t * 40 * k, r = p.r * (1.1 - k * 0.5 + 0.4);
      g.globalAlpha = Math.min(1, (1 - k) * 1.5);
      g.drawImage(ramp[Math.min(5, Math.floor(k * 6))], px - r, py - r, r * 2, r * 2);
    }
    // sparks
    g.lineCap = "round";
    for (const p of sparks) {
      if (t > p.life) continue;
      const k = t / p.life, drag = Math.exp(-2.2 * t);
      const px = p.x + p.vx * (1 - drag) / 2.2, py = p.y + p.vy * (1 - drag) / 2.2 + 420 * t * t * 0.5;
      const vx = p.vx * drag, vy = p.vy * drag + 420 * t;
      g.strokeStyle = `rgba(255,${Math.round(235 - k * 120)},${Math.round(150 - k * 120)},${1 - k})`;
      g.lineWidth = 2.2 * (1 - k) + 0.6;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px - vx * 0.035, py - vy * 0.035); g.stroke();
    }
    // two rings of shockwave
    for (const [delay, width] of [[0, 7], [0.1, 4]]) {
      const age = t - delay; if (age <= 0 || age > 0.9) continue;
      const k = age / 0.9;
      g.strokeStyle = `rgba(255,226,170,${(1 - k) * 0.85})`; g.lineWidth = width * (1 - k) + 1;
      g.beginPath(); g.arc(x, y, 30 + k * Math.hypot(W, H) * 0.55, 0, 6.283); g.stroke();
    }
    // chunks fly out and fall
    g.globalCompositeOperation = "source-over";
    for (const p of debris) {
      if (t > p.life) continue;
      const k = t / p.life, px = p.x + p.vx * t * (1 - k * 0.3), py = p.y + p.vy * t + 900 * t * t * 0.5;
      g.globalAlpha = 1 - k * k; g.fillStyle = k < 0.35 ? "#ffb347" : "#2b2b33";
      g.save(); g.translate(px, py); g.rotate(p.rot + p.vr * t); g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s); g.restore();
    }
    g.globalAlpha = 1;
    if (t < END) raf = requestAnimationFrame(frame); else cv.remove();
  }
  raf = requestAnimationFrame(frame);
  setTimeout(() => { cancelAnimationFrame(raf); cv.remove(); }, (END + 0.5) * 1000);   // never leaves anything behind
}
