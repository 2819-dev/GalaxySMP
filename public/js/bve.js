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

// ===== round 2 =====
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // headline: letter by letter
  const h1 = document.querySelector(".hero h1");
  if (h1) { const txt = h1.textContent; h1.setAttribute("aria-label", txt); h1.textContent = ""; let c = 0;
    txt.split(" ").forEach((w, wi, a) => { const wd = document.createElement("span"); wd.style.cssText = "display:inline-block;white-space:nowrap"; wd.setAttribute("aria-hidden", "true");
      [...w].forEach((ch) => { const s = document.createElement("span"); s.className = "ch"; s.style.setProperty("--c", c++); s.textContent = ch; wd.append(s); });
      h1.append(wd); if (wi < a.length - 1) { const sp = document.createElement("span"); sp.className = "sp"; sp.textContent = " "; h1.append(sp); c++; } }); }
  // embers drifting up in the hero
  const cv = document.querySelector(".embers");
  if (cv && !still) {
    const g = cv.getContext("2d"); let W, H, ps = [];
    const size = () => { W = cv.width = cv.offsetWidth; H = cv.height = cv.offsetHeight; ps = Array.from({ length: Math.round(W / 22) }, () => mk(true)); };
    const mk = (any) => ({ x: Math.random() * W, y: any ? Math.random() * H : H + 10, r: .6 + Math.random() * 1.8, v: .15 + Math.random() * .6, sw: Math.random() * 6, a: .25 + Math.random() * .6 });
    size(); addEventListener("resize", size); let t = 0, vis = true;
    new IntersectionObserver((e) => { vis = e[0].isIntersecting; }).observe(cv);
    const loop = () => { requestAnimationFrame(loop); if (!vis) return; t += .016; g.clearRect(0, 0, W, H);
      ps.forEach((p, i) => { p.y += p.v * 1.4; p.x += Math.sin(t + p.sw) * .8; if (p.y > H + 10) { ps[i] = mk(false); ps[i].y = -10; }
        const k = p.y / H; g.globalAlpha = Math.min(.95, p.a + .3); g.fillStyle = ["#e68e30", "#df6827", "#f1c04a", "#c8402a"][p.sw | 0 % 4 ? (p.sw | 0) % 4 : 0]; g.shadowColor = "#ffd890"; g.shadowBlur = 6; const q = Math.max(4, Math.round(p.r * 4)); g.fillRect(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2, q, q); });
      g.globalAlpha = 1; };
    loop();
  }
  // magnetic buttons
  if (!still && matchMedia("(pointer:fine)").matches) document.querySelectorAll(".btn").forEach((b) => {
    b.classList.add("magnetic");
    b.addEventListener("pointermove", (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .22}px,${(e.clientY - r.top - r.height / 2) * .35 - 2}px)`; });
    b.addEventListener("pointerleave", () => { b.style.transform = ""; });
  });
  // the block turns as you scroll
  const st = document.getElementById("statement");
  if (st && !still) { const f = () => { const r = st.getBoundingClientRect(), k = (-r.top) / Math.max(1, r.height - innerHeight); st.style.setProperty("--rot", (k * 300).toFixed(1)); requestAnimationFrame(f); }; f(); }
})();

// ===== the walk (scroll-scrubbed frames) =====
(() => {
  const sec = document.getElementById("journey"); if (!sec) return;
  const cv = sec.querySelector(".jcanvas"), g = cv.getContext("2d"), caps = [...sec.querySelectorAll(".cap")], dots = [...sec.querySelectorAll(".jdots i")];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, N = 48, frames = new Array(N);
  let want = 0, shown = -1, cur = 0;
  const draw = (i) => { let k = i; while (k >= 0 && !(frames[k] && frames[k].complete && frames[k].naturalWidth)) k--; if (k < 0) return; if (k === shown) return; shown = k; g.drawImage(frames[k], 0, 0, cv.width, cv.height); };
  const load = (i) => { const im = new Image(); im.decoding = "async"; im.onload = () => { if (i === 0 || i === Math.round(want)) draw(Math.round(want)); }; im.src = `/img/bve/walk/${String(i).padStart(2, "0")}.jpg`; frames[i] = im; };
  const order = [0, 47, 24, 12, 36, 6, 18, 30, 42]; for (let i = 0; i < N; i++) if (!order.includes(i)) order.push(i);
  order.forEach(load);
  if (still) { frames[N - 1].onload = () => g.drawImage(frames[N - 1], 0, 0, cv.width, cv.height); caps.forEach((c) => c.classList.add("on")); return; }
  let tx = 0, ty = 0, px = 0, py = 0;
  addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth - .5) * -16; ty = (e.clientY / innerHeight - .5) * -10; }, { passive: true });
  const tick = () => {
    requestAnimationFrame(tick);
    const r = sec.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
    const p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight)));
    cur += (p - cur) * .12; want = cur * (N - 1); draw(Math.round(want));
    px += (tx - px) * .06; py += (ty - py) * .06; cv.style.transform = `translate3d(${px}px,${py}px,0) scale(${1 + cur * .04})`;
    caps.forEach((c) => c.classList.toggle("on", p >= +c.dataset.at && p < +c.dataset.to));
    dots.forEach((d, i) => d.classList.toggle("on", p >= +caps[i].dataset.at && p < +caps[i].dataset.to));
  };
  tick();
})();
