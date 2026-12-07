// Home page: fade-in-on-scroll for sections. (The stars are part of the sky picture and stay still: nothing twinkles.)
// Everything here is decoration: the page works the same without it (and with reduced motion on).
const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.calm === "1";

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
