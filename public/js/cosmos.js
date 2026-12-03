// Home page motion: a starfield behind the hero and fade-in-on-scroll for sections.
// Everything here is decoration: the page works the same without it (and with reduced motion on).
const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---------- Fade in on scroll ----------
(function reveal() {
  const items = [...document.querySelectorAll(".reveal")];
  if (!items.length || reduced || !("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("js-reveal");
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  items.forEach((el) => io.observe(el));
  // Safety net: never leave something hidden if the observer doesn't fire.
  setTimeout(() => items.forEach((el) => el.classList.add("in")), 3500);
})();

// ---------- Starfield ----------
(function stars() {
  const cv = document.querySelector("canvas.cosmos");
  const ctx = cv?.getContext?.("2d");
  if (!cv || !ctx) return;
  let w = 0, h = 0, dpr = 1, list = [], shooting = null, raf = 0, running = false, mx = 0, my = 0, tx = 0, ty = 0;
  const COLORS = ["255,255,255", "190,230,255", "216,204,255", "255,230,200"];

  function resize() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(240, Math.round((w * h) / 5200));
    list = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h, z: 0.25 + Math.random() * 0.75,
      r: 0.35 + Math.random() * 1.25, tw: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 1.6,
      c: COLORS[(Math.random() * COLORS.length) | 0],
    }));
    if (!running) frame(0);
  }

  function frame(t) {
    ctx.clearRect(0, 0, w, h);
    mx += (tx - mx) * 0.05; my += (ty - my) * 0.05;
    for (const s of list) {
      if (!reduced) { s.y -= 0.02 * s.z; s.x += 0.012 * s.z; if (s.y < -2) s.y = h + 2; if (s.x > w + 2) s.x = -2; }
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t / 1000 * s.sp + s.tw));
      const px = s.x + mx * 22 * s.z, py = s.y + my * 14 * s.z;
      ctx.fillStyle = `rgba(${s.c},${(a * s.z).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, s.r * (0.6 + s.z * 0.6), 0, 6.2832); ctx.fill();
    }
    if (!reduced) {
      if (!shooting && Math.random() < 0.0035) {
        shooting = { x: Math.random() * w * 0.7, y: Math.random() * h * 0.4, vx: 7 + Math.random() * 4, vy: 3 + Math.random() * 2, life: 1 };
      }
      if (shooting) {
        const s = shooting;
        const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 9, s.y - s.vy * 9);
        g.addColorStop(0, `rgba(255,255,255,${s.life})`); g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 9, s.y - s.vy * 9); ctx.stroke();
        s.x += s.vx; s.y += s.vy; s.life -= 0.022;
        if (s.life <= 0 || s.x > w + 40 || s.y > h + 40) shooting = null;
      }
    }
    if (running) raf = requestAnimationFrame(frame);
  }

  function start() { if (running || reduced) return; running = true; raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }

  resize();
  window.addEventListener("resize", resize, { passive: true });
  if (reduced) return;
  window.addEventListener("pointermove", (e) => { tx = e.clientX / window.innerWidth - 0.5; ty = e.clientY / window.innerHeight - 0.5; }, { passive: true });
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : visible && start()));
  let visible = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible && !document.hidden ? start() : stop(); }).observe(cv);
  } else start();
})();
