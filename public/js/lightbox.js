// A picture viewer: tap a picture in chat and it opens large on the page (instead of a new tab).
// Esc or a tap outside closes it; the arrow keys, the side buttons or a swipe move between the pictures in the channel.
import { icon } from "/js/site.js";

let viewer = null;

// pictures: [{ src, alt }], start: which one to show first
export function openLightbox(pictures, start = 0) {
  viewer?.close();
  if (!pictures.length) return;
  const opener = document.activeElement;
  let i = Math.max(0, Math.min(start, pictures.length - 1));

  const root = document.createElement("div");
  root.className = "lb";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Picture viewer");
  const img = document.createElement("img");
  img.className = "lb-img";
  img.alt = "";
  const count = document.createElement("span");
  count.className = "lb-count";
  const btn = (cls, label, svg, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `lb-btn ${cls}`;
    b.setAttribute("aria-label", label);
    b.title = label;
    b.innerHTML = svg;   // fixed icon markup from site.js
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
    return b;
  };
  const closeBtn = btn("lb-close", "Close", icon("close"), () => close());
  const prev = btn("lb-prev", "Previous picture", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>', () => go(-1));
  const next = btn("lb-next", "Next picture", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>', () => go(1));
  const original = document.createElement("a");
  original.className = "lb-open";
  original.target = "_blank";
  original.rel = "noopener";
  original.textContent = "Open original";
  original.addEventListener("click", (e) => e.stopPropagation());
  img.addEventListener("click", (e) => e.stopPropagation());
  root.append(img, closeBtn, prev, next, count, original);

  function show() {
    const p = pictures[i];
    img.src = p.src;
    img.alt = p.alt || "Picture";
    original.href = p.src;
    count.textContent = pictures.length > 1 ? `${i + 1} of ${pictures.length}` : "";
    prev.hidden = next.hidden = pictures.length < 2;
    prev.disabled = i === 0;
    next.disabled = i === pictures.length - 1;
  }
  function go(step) {
    const n = i + step;
    if (n < 0 || n >= pictures.length) return;
    i = n;
    show();
  }
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "Tab") { e.preventDefault(); closeBtn.focus(); }   // nothing else on the page should take the focus
  };
  // a swipe left or right moves between pictures
  let x0 = null;
  root.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  root.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
  }, { passive: true });
  root.addEventListener("click", () => close());

  function close() {
    root.remove();
    document.removeEventListener("keydown", onKey, true);
    document.documentElement.classList.remove("lb-open-page");
    if (viewer?.root === root) viewer = null;
    try { opener?.focus?.(); } catch { /* gone */ }
  }
  show();
  document.body.append(root);
  document.documentElement.classList.add("lb-open-page");
  document.addEventListener("keydown", onKey, true);
  closeBtn.focus();
  viewer = { root, close };
}
