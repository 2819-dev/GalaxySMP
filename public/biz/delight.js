// Small touches that make the app feel premium: confetti for big moments, counting numbers, phone haptics and soft sounds.
// Other modules can fire `dispatchEvent(new CustomEvent("biz:celebrate", { detail: { kind: "sale" } }))` or `biz:tap` / `biz:pay`.
const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
export const prefs = {
  get haptics() { return get("biz_haptics", "1") === "1"; }, set haptics(v) { set("biz_haptics", v ? "1" : "0"); },
  get sounds() { return get("biz_sounds", "0") === "1"; }, set sounds(v) { set("biz_sounds", v ? "1" : "0"); },
};
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function haptic(kind = "tap") {
  if (!prefs.haptics || !navigator.vibrate) return;
  try { navigator.vibrate(kind === "success" ? [12, 40, 18] : kind === "error" ? [30, 30, 30] : 8); } catch { /* ignore */ }
}

let ctx;
export function sound(kind = "tap") {
  if (!prefs.sounds) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === "success" ? [660, 880, 1175] : kind === "pay" ? [523, 784] : [880];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.09;
      o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.25);
    });
  } catch { /* ignore */ }
}

export function confetti(count = 90) {
  if (calm()) return;
  const c = document.createElement("canvas");
  c.setAttribute("aria-hidden", "true");
  c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.append(c);
  const dpr = Math.min(2, devicePixelRatio || 1); c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  const g = c.getContext("2d"); g.scale(dpr, dpr);
  const colors = ["#e5457a", "#f59e0b", "#7aa8ff", "#34d399", "#a78bfa", "#fff"];
  const ps = Array.from({ length: count }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 120, y: innerHeight * .6, vx: (Math.random() - .5) * 11, vy: -Math.random() * 13 - 5, s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colors[(Math.random() * colors.length) | 0] }));
  let t = 0;
  (function frame() {
    g.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach((p) => { p.vy += .34; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - t / 110); g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .6); g.restore(); });
    if (++t < 110) requestAnimationFrame(frame); else c.remove();
  })();
}

// numbers that count up to their value (use on big figures: revenue, share price, followers)
export function countUp(el, to, { ms = 700, format = (n) => Math.round(n).toLocaleString("en-US") } = {}) {
  if (calm() || !isFinite(to)) { el.textContent = format(to); return; }
  const t0 = performance.now();
  (function step(now) {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = format(to * e);
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}
export function countUpAll(root = document) {
  root.querySelectorAll("[data-countup]").forEach((el) => {
    if (el.dataset.counted) return; el.dataset.counted = "1";
    const to = Number(el.dataset.countup); const pre = el.dataset.prefix || "", dec = Number(el.dataset.decimals || 0);
    countUp(el, to, { format: (n) => pre + n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) });
  });
}

export function install() {
  addEventListener("biz:celebrate", (e) => { confetti(e.detail?.count || 110); haptic("success"); sound("success"); });
  addEventListener("biz:pay", () => { haptic("success"); sound("pay"); });
  addEventListener("biz:tap", () => { haptic("tap"); });
  // light feedback on every pill button press
  document.addEventListener("click", (e) => { if (e.target.closest?.(".btn-primary")) haptic("tap"); }, { passive: true });
  // count-up on any figure that appears
  new MutationObserver(() => countUpAll()).observe(document.body, { childList: true, subtree: true });
}
