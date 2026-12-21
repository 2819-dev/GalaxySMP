// Small helpers shared by the Galaxy Business pages: load a feature module safely and mount it into a card.
import { h } from "/js/dialog.js";

// Loads /biz/<name>.js and calls its export `fn(el, ctx)`. A feature that is missing or breaks never takes the page down.
export async function safeMount(el, mod, fn, ctx) {
  try {
    const m = await import(`/biz/${mod}.js`);
    if (typeof m[fn] !== "function") throw new Error("missing");
    const r = await m[fn](el, ctx);
    return typeof r === "function" ? r : null;
  } catch (e) {
    console.warn(`Galaxy Business: ${mod}.${fn} didn't load`, e);
    el.replaceChildren(h("p", { class: "biz-soft", text: "This part couldn't load right now. Try again in a moment." }));
    return null;
  }
}

export function loadCss(name) {
  if (document.querySelector(`link[data-biz="${name}"]`)) return;
  const l = h("link", { rel: "stylesheet", href: `/biz/${name}.css` });
  l.dataset.biz = name;
  document.head.append(l);
}

// A titled card whose body is filled by a feature module. `hideIfMissing` removes the card when the module can't load.
export function section(title, { sub = "", wide = false } = {}) {
  const body = h("div", { class: "biz-card-body" });
  const card = h("section", { class: `biz-card${wide ? " wide" : ""}` },
    h("header", { class: "biz-card-head" }, h("h2", { text: title }), sub ? h("span", { text: sub }) : null), body);
  return { card, body };
}

export async function mountInto(box, title, mod, fn, ctx, opts = {}) {
  const { card, body } = section(title, opts);
  box.append(card);
  loadCss(mod);
  const r = await safeMount(body, mod, fn, ctx);
  if (opts.hideIfEmpty && !body.children.length) card.remove();
  return r;
}

// the company's logo picture when it has one (only site paths), else its emoji or first letter
export function logoInto(el, c, fallback) {
  const src = typeof c?.logo === "string" && /^\/[\w\-./]+$/.test(c.logo) ? c.logo : "";
  if (!src) { el.textContent = fallback; return el; }
  el.textContent = ""; el.classList.add("has-logo");
  const made = src.startsWith("/api/biz/logos/");   // from the logo maker: keeps its own shape and background
  if (made) el.classList.add("made-logo");
  const img = h("img", { src, alt: "", loading: "lazy" });
  if (made) img.addEventListener("load", () => { el.style.aspectRatio = String(Math.max(1, Math.min(3, img.naturalWidth / img.naturalHeight || 1))); }); img.addEventListener("error", () => { img.remove(); el.classList.remove("has-logo"); el.textContent = fallback; });
  el.append(img); return el;
}
