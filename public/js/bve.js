// bve.galaxymc.us: the join request form and chat. Self-contained (talks to the same /api/join-requests as galaxymc.us/join).
window.addEventListener("error", (e) => { const b = document.getElementById("box"); if (b && !b.children.length) b.textContent = "Something broke on this page: " + e.message; });
const KEY = "gx_join_request_bve";
const box = document.getElementById("box");
const STATUS = { open: ["Waiting for an answer", ""], approved: ["You're approved!", "done"], declined: ["Closed", "no"] };
const STEPS = { open: ["on", "on", ""], approved: ["ok", "ok", "ok"], declined: ["on", "no", ""] };
const store = {
  get() { try { return localStorage.getItem(KEY); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } },
};
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === "text") n.textContent = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); } n.append(...kids.filter((x) => x != null)); return n; };

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  } catch (e) {
    throw Object.assign(new Error("Couldn't reach the server. Check your connection and try again."), { status: 0 });
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.ok) throw Object.assign(new Error(d.error || `Something went wrong (error ${res.status}). Please try again.`), { status: res.status });
  return d;
}

function showForm() {
  const tag = el("input", { id: "gt", maxlength: "16", autocomplete: "nickname", placeholder: "e.g. Steve1234", required: "" });
  const msg = el("textarea", { id: "msg", rows: "3", maxlength: "500", placeholder: "Tell us a little about you (optional)" });
  const err = el("div", { class: "err", role: "alert" });
  const send = el("button", { class: "btn", type: "submit", text: "Send request" });
  const form = el("form", { class: "form" },
    el("div", {}, el("label", { for: "gt", text: "Xbox gamertag" }), tag, el("small", { text: "Exactly as it shows in Minecraft, including spaces." })),
    el("div", {}, el("label", { for: "msg", text: "Message" }), msg), err, send);
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = ""; send.disabled = true; send.textContent = "Sending…";
    if (!tag.value.trim()) { err.textContent = "Enter your gamertag first."; send.disabled = false; send.textContent = "Send request"; return; }
    try {
      const d = await api("/api/join-requests", { gamertag: tag.value, message: msg.value.trim() || undefined, server: "bve" });
      store.set(d.token); history.replaceState(null, "", `/?r=${d.token}#join`); openChat(d.token);
    } catch (x) { err.textContent = x.message; } finally { send.disabled = false; send.textContent = "Send request"; }
  });
  box.replaceChildren(form);
}

let timer = null;
async function openChat(token) {
  const log = el("div", { class: "log", "aria-live": "polite" });
  const head = el("div", { class: "chat-head" });
  const prog = el("ol", { class: "progress", "aria-label": "Request progress" }, el("li", { text: "Sent" }), el("li", { text: "Under review" }), el("li", { text: "Approved" }));
  const input = el("input", { maxlength: "500", placeholder: "Message the team", "aria-label": "Message the team" });
  const err = el("div", { class: "err", role: "alert" });
  const form = el("form", { class: "send" }, input, el("button", { class: "btn", type: "submit", text: "Send" }));
  const link = `${location.origin}/?r=${token}#join`;
  const save = el("p", { class: "hint", style: "margin:14px 0 0" }, "Save your private link to come back from another device: ",
    el("a", { href: link, text: "your link" }), " ", el("button", { class: "btn ghost sm", type: "button", text: "Copy", onclick: async () => { try { await navigator.clipboard.writeText(link); err.textContent = "Link copied."; } catch { prompt("Your private link:", link); } } }));
  box.replaceChildren(el("div", { class: "chat" }, head, prog, log, form, err, save));
  let data = null;
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); const text = input.value.trim(); if (!text) return; err.textContent = "";
    try { await api(`/api/join-requests/${token}/messages`, { body: text }); input.value = ""; await load(); } catch (x) { err.textContent = x.message; }
  });
  async function load() {
    try { data = await api(`/api/join-requests/${token}`); } catch (x) {
      if (x.status === 404) { store.set(null); clearInterval(timer); showForm(); }
      return;
    }
    const [label, cls] = STATUS[data.request.status] || STATUS.open;
    head.replaceChildren(el("b", { text: data.request.gamertag }), el("span", { class: `tag ${cls}`, text: label }));
    const st = STEPS[data.request.status] || STEPS.open; [...prog.children].forEach((li, i) => { li.className = st[i]; if (i === 1 && data.request.status === "declined") li.textContent = "Closed"; });
    form.hidden = data.request.status === "declined";
    log.replaceChildren(...data.messages.map((m) => el("div", { class: `msg${m.fromOwner ? "" : " me"}`, text: m.body })));
    log.scrollTop = log.scrollHeight;
  }
  await load();
  clearInterval(timer);
  timer = setInterval(() => { if (!document.hidden) load(); }, 8000);
}

const fromLink = new URLSearchParams(location.search).get("r");
if (fromLink) store.set(fromLink);
const saved = fromLink || store.get();
if (saved) openChat(saved); else showForm();

// mobile menu
const menu = document.querySelector(".menu"), drawer = document.getElementById("drawer");
if (menu && drawer) {
  menu.addEventListener("click", () => { const open = menu.getAttribute("aria-expanded") !== "true"; menu.setAttribute("aria-expanded", String(open)); drawer.hidden = !open; });
  drawer.addEventListener("click", (e) => { if (e.target.closest("a")) { menu.setAttribute("aria-expanded", "false"); drawer.hidden = true; } });
}
// gentle reveal on scroll (skipped for reduced motion or no IntersectionObserver)
if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const targets = document.querySelectorAll(".block .in");
  document.documentElement.classList.add("reveal-ready");
  targets.forEach((n) => n.classList.add("reveal"));
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in-view"); io.unobserve(e.target); } }), { threshold: .08 });
  targets.forEach((n) => io.observe(n));
}

// ===== scroll animation =====
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nav = document.querySelector(".nav"), bar = document.querySelector(".scrollbar i");
  const layers = [...document.querySelectorAll(".scene [data-speed]")], copy = document.querySelector(".hero-copy"), hero = document.querySelector(".hero");
  const steps = [...document.querySelectorAll(".steps li")];
  // split section headings into words that slide up
  document.querySelectorAll(".block h2").forEach((h) => {
    const words = h.textContent.trim().split(/\s+/); h.textContent = "";
    words.forEach((w, i) => { const o = document.createElement("span"); o.className = "word"; o.style.setProperty("--w", i); const n = document.createElement("span"); n.textContent = w; o.append(n); h.append(o, i < words.length - 1 ? " " : ""); });
  });
  document.querySelectorAll(".stagger").forEach((g) => [...g.children].forEach((c, i) => c.style.setProperty("--i", i)));
  const count = (el) => {
    const target = +el.dataset.count, suf = el.dataset.suffix || "";
    if (el.dataset.text) { el.textContent = el.dataset.text; return; }
    if (still) { el.textContent = target + suf; return; }
    const t0 = performance.now(), dur = 1400;
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(target * e).toLocaleString() + suf; if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return; e.target.classList.add("in-view");
      e.target.querySelectorAll("[data-count]").forEach(count); io.unobserve(e.target);
    }), { threshold: .15 });
    document.querySelectorAll(".stagger, .block .in, .stats .in").forEach((n) => io.observe(n));
  } else { document.querySelectorAll(".stagger").forEach((n) => n.classList.add("in-view")); document.querySelectorAll("[data-count]").forEach(count); }
  // card tilt that follows the pointer
  if (!still) document.querySelectorAll(".tilt").forEach((c) => {
    c.addEventListener("pointermove", (e) => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; c.style.transform = `perspective(700px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateY(-4px)`; });
    c.addEventListener("pointerleave", () => { c.style.transform = ""; });
  });
  const spot = document.querySelector(".spot");
  if (spot && !still && matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { spot.style.opacity = 1; spot.style.transform = `translate3d(${e.clientX}px,${e.clientY}px,0)`; }, { passive: true });
  let ticking = false;
  const frame = () => {
    ticking = false;
    const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    if (bar) bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    if (nav) nav.classList.toggle("scrolled", y > 8);
    if (!still && hero && y < hero.offsetHeight + 100) {
      layers.forEach((l) => { l.style.transform = `translate3d(0,${y * parseFloat(l.dataset.speed)}px,0)`; });
      if (copy) { const k = Math.min(1, y / (hero.offsetHeight * .7)); copy.style.transform = `translateY(${y * .25}px)`; copy.style.opacity = String(1 - k); }
    }
    const st = document.getElementById("statement");
    if (st && !still) { const r = st.getBoundingClientRect(), k = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight) + .15)), e = Math.sin(Math.min(1, k * 1.6) * Math.PI / 2); st.style.setProperty("--s", (.78 + .3 * e).toFixed(3)); st.style.setProperty("--o", (.15 + .85 * e).toFixed(3)); }
    steps.forEach((s) => { const r = s.getBoundingClientRect(); s.style.setProperty("--p", Math.max(0, Math.min(1, (innerHeight * .85 - r.top) / (innerHeight * .35)))); });
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
  addEventListener("resize", frame); frame();
})();
