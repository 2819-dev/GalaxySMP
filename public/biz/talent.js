// Galaxy Business: the talent marketplace ("hire a player"). Backend: src/routes/biztalent.js (/api/biz/talent...).
//
// Exports
//   talentCard(t, opts)        one directory card (cover, avatar, name, headline, rating, starting price, heart). `t` is an item of GET /api/biz/talent.
//                              opts: { onSaved(t, saved) } called after the heart (shortlist) changes; { preview: true } makes it a plain, non-clickable card.
//   mountTalent(el, ctx)       the page: ctx.arg empty = browse, an xuid = that profile, "me" = my editor, "shortlist" = my shortlist
//   mountMyTalent(el, ctx)     the editor for the signed-in member's own profile
// ctx = { me, biz, toast, arg, go(hash) }. Each mount returns a cleanup function.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { pickImage } from "/biz/images.js";

if (!document.querySelector("link[data-tal-css]")) document.head.append(h("link", { rel: "stylesheet", href: "/biz/talent.css", "data-tal-css": "1" }));

// ---------- small helpers ----------
const ICONS = {
  heart: '<path d="M12 20.5s-7.5-4.6-9.5-9.6A5.3 5.3 0 0 1 12 6.4a5.3 5.3 0 0 1 9.5 4.5c-2 5-9.5 9.6-9.5 9.6z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pin: '<path d="M9 3h6l-1 6 3 3H7l3-3zM12 12v9"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  map: '<path d="M12 21s7-5.6 7-11a7 7 0 0 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  building: '<path d="M4 21V9l8-5 8 5v12"/><path d="M9 21v-6h6v6"/>',
};
function ic(name, cls = "") {
  const s = h("span", { class: `tal-ic ${cls}`.trim(), "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`;
  return s;
}
const usd = (cents) => { const d = Number(cents) / 100; return `$${d.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(d) ? 0 : 2, maximumFractionDigits: 2 })}`; };
const initials = (name) => { const p = String(name || "?").replace(/[^\p{L}\p{N} _.-]/gu, "").split(/[ _.-]+/).filter(Boolean); return ((p[0]?.[0] || "?") + (p.length > 1 ? p[1][0] : "")).toUpperCase(); };
const hue = (s) => { let n = 0; for (const ch of String(s)) n = (n * 31 + ch.charCodeAt(0)) % 360; return n; };
const grad = (seed) => { const a = hue(seed); return `linear-gradient(135deg, hsl(${a} 72% 58%), hsl(${(a + 55) % 360} 70% 46%))`; };
const sinceText = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "");
const dateText = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const msg = (e) => (e && e.message) || "That didn't work. Please try again.";
const say = (ctx, m) => { try { ctx?.toast?.(m); } catch { /* ignore */ } };
const qsOf = (o) => Object.entries(o).filter(([, v]) => v !== "" && v !== false && v != null && v !== 0).map(([k, v]) => `${k}=${encodeURIComponent(v === true ? 1 : v)}`).join("&");
const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.cancel = () => clearTimeout(t); return d; };
const errorBox = (e, retry) => h("div", { class: "tal-state" }, h("p", { class: "tal-err", role: "alert", text: msg(e) }), retry ? h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: retry }) : null);
const emptyBox = (title, text, action) => h("div", { class: "tal-state" }, h("b", { text: title }), h("p", { text }), action || null);

// A face: the member's picture, or their initials on a colour made from their name.
function face(name, url, size = "md") {
  const el = h("span", { class: `tal-face ${size}`, style: `background:${grad(name)}`, "aria-hidden": "true" }, h("span", { text: initials(name) }));
  if (url) { const img = h("img", { src: url, alt: "", loading: "lazy", decoding: "async" }); img.addEventListener("error", () => img.remove()); el.append(img); }
  return el;
}
function stars(avg, count) {
  return h("span", { class: "tal-rate", title: `${avg} out of 5` }, ic("star"), h("b", { text: Number(avg).toFixed(1) }), count != null ? h("span", { text: `(${count})` }) : null);
}
// like/save button: a round icon button that fills when on
function toggleBtn(name, { on, label, onLabel, count }) {
  const b = h("button", { type: "button", class: `tal-toggle${on ? " on" : ""}`, "aria-pressed": String(Boolean(on)), "aria-label": on ? onLabel : label }, ic(name));
  if (count !== undefined) b.append(h("span", { class: "tal-count", text: String(count) }));
  return b;
}

// ---------- the directory card ----------
export function talentCard(t, opts = {}) {
  const cover = h("div", { class: "tal-cover", style: `background:${grad(t.xuid || t.name)}` });
  if (t.cover) { const img = h("img", { src: t.cover, alt: "", loading: "lazy", decoding: "async" }); img.addEventListener("error", () => img.remove()); cover.append(img); }
  else cover.append(h("span", { class: "tal-cover-initials", text: initials(t.name) }));
  const link = opts.preview ? h("div", { class: "tal-card-link" }, cover) : h("a", { class: "tal-card-link", href: `#/talent/${t.xuid}`, "aria-label": `${t.name}: ${t.headline}` }, cover);
  const card = h("article", { class: "tal-card" }, link);
  if (!opts.preview && t.xuid) {
    const heartBtn = toggleBtn("heart", { on: t.saved, label: `Save ${t.name} to my shortlist`, onLabel: `Remove ${t.name} from my shortlist` });
    heartBtn.classList.add("tal-card-heart");
    heartBtn.addEventListener("click", async () => {
      heartBtn.disabled = true;
      const want = !t.saved;
      try {
        await postJson(`/api/biz/talent/${t.xuid}/save`, { on: want });
        t.saved = want; heartBtn.classList.toggle("on", want); heartBtn.setAttribute("aria-pressed", String(want));
        heartBtn.setAttribute("aria-label", want ? `Remove ${t.name} from my shortlist` : `Save ${t.name} to my shortlist`);
        opts.onSaved?.(t, want);
      } catch (e) { opts.onError?.(e) ?? alertSoft(heartBtn, msg(e)); }
      finally { heartBtn.disabled = false; }
    });
    card.append(heartBtn);
  }
  const meta = h("div", { class: "tal-meta" },
    t.rating ? stars(t.rating.avg, t.rating.count) : h("span", { class: "tal-new", text: "New" }),
    h("span", { class: "tal-from" }, t.startingCents != null ? [h("small", { text: "From " }), h("b", { text: usd(t.startingCents) })] : h("small", { text: "No packages yet" })));
  card.append(h("div", { class: "tal-card-body" },
    h("div", { class: "tal-who" }, face(t.name, t.avatar, "sm"),
      h("div", { class: "tal-who-text" }, h("b", { text: t.name }), h("span", { class: "tal-head", text: t.headline })),
      t.available ? h("span", { class: "tal-dot", title: "Available for work", "aria-label": "Available for work" }) : null),
    meta));
  return card;
}
// a short message that doesn't need the page's toast (used when a card is reused by someone else)
function alertSoft(near, text) {
  const tip = h("span", { class: "tal-tip", role: "status", text });
  near.parentElement?.append(tip); setTimeout(() => tip.remove(), 3500);
}

// ---------- hiring (direct invitation through the gigs module) ----------
export function hireDialog(t, ctx, preset = {}) {
  const title = h("input", { class: "input", id: "tal-h-title", maxlength: 80, placeholder: "e.g. Build a medieval spawn" });
  title.value = preset.title || "";
  const about = h("textarea", { class: "input", id: "tal-h-about", rows: 4, maxlength: 1000, placeholder: "What do you need? Size, style, where it goes, anything they should know." });
  const budget = h("input", { class: "input", id: "tal-h-budget", type: "number", min: 5, max: 5000, step: "1", inputmode: "decimal" });
  budget.value = preset.cents ? String(preset.cents / 100) : "";
  const days = h("input", { class: "input", id: "tal-h-days", type: "number", min: 1, max: 60, step: "1", inputmode: "numeric" });
  days.value = preset.days ? String(preset.days) : "";
  openDialog({
    title: `Hire ${t.name}`,
    body: h("div", { class: "form" },
      h("p", { class: "tal-soft", text: `This sends ${t.name} a private invitation with your project. Nothing is charged by sending it.` }),
      field("Project title", title), field("Details", about),
      h("div", { class: "tal-two" }, field("Budget ($)", budget, "Between $5 and $5,000."), field("Delivery (days)", days, "1 to 60 days."))),
    actions: [
      { label: "Cancel" },
      { label: "Send invitation", kind: "primary", onClick: async () => {
        const cents = Math.round(Number(budget.value) * 100), d = Math.floor(Number(days.value));
        if (!title.value.trim()) throw new Error("Give your project a title.");
        if (about.value.trim().length < 10) throw new Error("Describe what you need in a sentence or two.");
        if (!(cents >= 500 && cents <= 500000)) throw new Error("The budget must be between $5 and $5,000.");
        if (!(d >= 1 && d <= 60)) throw new Error("Delivery must be between 1 and 60 days.");
        const res = await fetch("/api/biz/gigs/direct", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ freelancerXuid: t.xuid, title: title.value.trim(), description: about.value.trim(), budgetCents: cents, days: d }) }).catch(() => null);
        if (!res) throw new Error("You seem to be offline. Check your connection and try again.");
        const data = await res.json().catch(() => ({}));
        if (res.status === 404 || res.status === 405) throw new Error("Hiring isn't open just yet. Please check back soon. You can invite them to talk in the meantime.");
        if (!res.ok || data.ok === false) throw new Error(data.error || "Something went wrong. Please try again.");
        say(ctx, `Invitation sent to ${t.name}.`);
      } },
    ],
  });
}
function inviteDialog(t, ctx) {
  const text = h("textarea", { class: "input", id: "tal-i-msg", rows: 3, maxlength: 200, placeholder: "A short hello. What are you working on?" });
  openDialog({
    title: `Invite ${t.name}`,
    body: h("div", { class: "form" }, h("p", { class: "tal-soft", text: `${t.name} gets a notification that you'd like to talk about a project. You can invite each person once a day.` }), field("Message (optional)", text)),
    actions: [{ label: "Cancel" }, { label: "Send invite", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/talent/${t.xuid}/invite`, { message: text.value }); say(ctx, r.message); } }],
  });
}
function hideDialog(t, ctx, done) {
  const reason = h("input", { class: "input", id: "tal-hide-reason", maxlength: 200, placeholder: "e.g. Pictures that break the rules" });
  openDialog({
    title: `Hide ${t.name}'s profile`,
    body: h("div", { class: "form" }, h("p", { class: "tal-soft", text: "Nobody else can see a hidden profile or its work. The member is told why." }), field("Reason", reason)),
    actions: [{ label: "Cancel" }, { label: "Hide profile", kind: "danger", onClick: async () => { await postJson(`/api/biz/talent/${t.xuid}/hide`, { hidden: true, reason: reason.value }); say(ctx, "Profile hidden."); done(); } }],
  });
}
function removeItemDialog(item, ctx, done) {
  const reason = h("input", { class: "input", id: "tal-rm-reason", maxlength: 200, placeholder: "e.g. Not allowed on the site" });
  openDialog({
    title: "Remove this work",
    body: h("div", { class: "form" }, h("p", { class: "tal-soft", text: `"${item.title}" and its pictures are deleted for good. The member is told why.` }), field("Reason", reason)),
    actions: [{ label: "Cancel" }, { label: "Remove", kind: "danger", onClick: async () => { await postJson(`/api/biz/talent/items/${item.id}/remove`, { reason: reason.value }); say(ctx, "Removed."); done(); } }],
  });
}

// ---------- the page ----------
export function mountTalent(el, ctx = {}) {
  el.replaceChildren();
  el.classList.add("tal");
  const arg = String(ctx.arg || "").trim();
  if (arg === "me") return mountMyTalent(el, ctx);
  if (arg === "shortlist") return shortlistPage(el, ctx);
  if (arg) return profilePage(el, ctx, arg);
  return browsePage(el, ctx);
}

// ----- browse -----
function browsePage(el, ctx) {
  let dead = false, token = 0, next = null, loading = false, io = null;
  const f = { q: "", category: "", skill: "", available: false, minRating: 0, minPrice: "", maxPrice: "", sort: "popular" };
  const grid = h("div", { class: "tal-grid", "aria-live": "polite" });
  const foot = h("div", { class: "tal-foot" });
  const count = h("span", { class: "tal-resultcount" });

  const search = h("input", { class: "tal-search-input", type: "search", placeholder: "Try “castle builder”, “redstone” or a player name", "aria-label": "Search talent", maxlength: 60, autocomplete: "off" });
  const hero = h("section", { class: "tal-hero" },
    h("div", {}, h("h1", { text: "Hire a Minecraft pro" }), h("p", { text: "Builders, redstone engineers, designers and more. Look through real work, then hire the player directly." })),
    h("form", { class: "tal-search", role: "search", onsubmit: (e) => { e.preventDefault(); f.q = search.value.trim(); reload(); } }, ic("search"), search, h("button", { type: "submit", class: "btn btn-primary", text: "Search" })),
    h("div", { class: "tal-hero-links" },
      h("a", { class: "tal-pill-link", href: "#/talent/me" }, ic("user"), "My talent profile"),
      h("a", { class: "tal-pill-link", href: "#/talent/shortlist" }, ic("heart"), "My shortlist")));

  const catRow = h("div", { class: "tal-chips", role: "group", "aria-label": "Categories" });
  const chip = (label, value) => {
    const b = h("button", { type: "button", class: "tal-chip", "aria-pressed": String(f.category === value), text: label });
    b.addEventListener("click", () => { f.category = f.category === value ? "" : value; syncChips(); reload(); });
    b.dataset.v = value; return b;
  };
  const CATS = ["Building", "Redstone", "Terraforming", "Pixel art", "Commands & plugins", "Design", "Writing", "Trading", "Management", "Other"];
  catRow.append(chip("All", ""), ...CATS.map((c) => chip(c, c)));
  const syncChips = () => catRow.querySelectorAll(".tal-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === f.category)));

  const availBtn = h("button", { type: "button", class: "tal-chip", "aria-pressed": "false" }, h("span", { class: "tal-dot" }), "Available now");
  availBtn.addEventListener("click", () => { f.available = !f.available; availBtn.setAttribute("aria-pressed", String(f.available)); reload(); });
  const sort = h("select", { class: "input tal-select", "aria-label": "Sort by" }, ...[["popular", "Popular"], ["new", "New"], ["top", "Top rated"], ["price", "Price: low to high"]].map(([v, l]) => h("option", { value: v, text: l })));
  sort.addEventListener("change", () => { f.sort = sort.value; reload(); });
  const rating = h("select", { class: "input", id: "tal-f-rating", "aria-label": "Minimum rating" }, ...[["0", "Any rating"], ["4", "4.0 and up"], ["4.5", "4.5 and up"]].map(([v, l]) => h("option", { value: v, text: l })));
  const minP = h("input", { class: "input", id: "tal-f-min", type: "number", min: 0, step: "1", inputmode: "numeric", placeholder: "Min $", "aria-label": "Lowest starting price in dollars" });
  const maxP = h("input", { class: "input", id: "tal-f-max", type: "number", min: 0, step: "1", inputmode: "numeric", placeholder: "Max $", "aria-label": "Highest starting price in dollars" });
  const skill = h("input", { class: "input", id: "tal-f-skill", maxlength: 24, placeholder: "e.g. WorldEdit", "aria-label": "Skill" });
  const apply = () => { f.minRating = Number(rating.value) || 0; f.minPrice = minP.value ? Math.round(Number(minP.value) * 100) : ""; f.maxPrice = maxP.value ? Math.round(Number(maxP.value) * 100) : ""; f.skill = skill.value.trim(); reload(); };
  const more = h("div", { class: "tal-more", hidden: true },
    h("label", {}, "Rating", rating), h("label", {}, "Starting price", h("div", { class: "tal-two" }, minP, maxP)), h("label", {}, "Skill", skill),
    h("div", { class: "tal-more-actions" },
      h("button", { type: "button", class: "btn btn-primary", text: "Apply", onclick: apply }),
      h("button", { type: "button", class: "btn btn-secondary", text: "Clear", onclick: () => { rating.value = "0"; minP.value = ""; maxP.value = ""; skill.value = ""; apply(); } })));
  const moreBtn = h("button", { type: "button", class: "tal-chip", "aria-expanded": "false" }, ic("sliders"), "Filters");
  moreBtn.addEventListener("click", () => { more.hidden = !more.hidden; moreBtn.setAttribute("aria-expanded", String(!more.hidden)); });
  const bar = h("div", { class: "tal-bar" }, availBtn, moreBtn, h("span", { class: "tal-grow" }), count, sort);

  el.append(hero, catRow, bar, more, grid, foot);

  const skeleton = (n = 8) => Array.from({ length: n }, () => h("div", { class: "tal-card skel", "aria-hidden": "true" }, h("div", { class: "tal-cover" }), h("div", { class: "tal-card-body" }, h("div", { class: "tal-sk-line" }), h("div", { class: "tal-sk-line short" }))));
  const clearAll = () => { Object.assign(f, { q: "", category: "", skill: "", available: false, minRating: 0, minPrice: "", maxPrice: "", sort: "popular" }); search.value = ""; rating.value = "0"; minP.value = ""; maxP.value = ""; skill.value = ""; sort.value = "popular"; availBtn.setAttribute("aria-pressed", "false"); syncChips(); reload(); };

  async function load(reset) {
    if (loading && !reset) return;
    const mine = ++token; loading = true;
    if (reset) { grid.replaceChildren(...skeleton()); foot.replaceChildren(); count.textContent = ""; next = null; }
    else foot.replaceChildren(h("span", { class: "tal-spin", role: "status", "aria-label": "Loading more" }));
    try {
      const r = await getJson(`/api/biz/talent?${qsOf({ q: f.q, category: f.category, skill: f.skill, available: f.available, minRating: f.minRating, minPrice: f.minPrice, maxPrice: f.maxPrice, sort: f.sort, cursor: reset ? "" : next })}`);
      if (dead || mine !== token) return;
      if (reset) grid.replaceChildren();
      for (const t of r.items) grid.append(talentCard(t, { onError: (e) => { say(ctx, msg(e)); return true; } }));
      next = r.next; loading = false;
      const total = grid.querySelectorAll(".tal-card").length;
      count.textContent = total ? `${total}${next ? "+" : ""} ${total === 1 ? "person" : "people"}` : "";
      if (!total) { grid.replaceChildren(); foot.replaceChildren(emptyBox("No one matches yet", "Try fewer filters or a different word.", h("button", { type: "button", class: "btn btn-secondary", text: "Clear filters", onclick: clearAll }))); }
      else if (next) foot.replaceChildren(h("button", { type: "button", class: "btn btn-secondary tal-loadmore", text: "Load more", onclick: () => load(false) }));
      else foot.replaceChildren();
      if (io && next) { io.unobserve(foot); io.observe(foot); }   // asks again: if the end of the list is still on screen, the next page loads too
    } catch (e) {
      if (dead || mine !== token) return;
      loading = false;
      if (reset) grid.replaceChildren();
      foot.replaceChildren(errorBox(e, () => load(reset)));
    }
  }
  const reload = () => { loading = false; load(true); };
  // keep loading as the page is scrolled to the end
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting) && next && !loading) load(false); }, { rootMargin: "400px" });
    io.observe(foot);
  }
  search.addEventListener("input", debounce(() => { const v = search.value.trim(); if (v !== f.q) { f.q = v; reload(); } }, 350));
  load(true);
  return () => { dead = true; io?.disconnect(); };
}

// ----- shortlist -----
function shortlistPage(el, ctx) {
  let dead = false;
  const grid = h("div", { class: "tal-grid" });
  el.append(h("a", { class: "tal-back", href: "#/talent" }, ic("left"), "All talent"), h("h1", { class: "tal-h1", text: "My shortlist" }),
    h("p", { class: "tal-soft", text: "Only you can see this list. It holds up to 100 people." }), grid);
  grid.append(...Array.from({ length: 4 }, () => h("div", { class: "tal-card skel" }, h("div", { class: "tal-cover" }), h("div", { class: "tal-card-body" }, h("div", { class: "tal-sk-line" })))));
  const draw = (items) => {
    grid.replaceChildren();
    if (!items.length) { grid.replaceChildren(emptyBox("Nobody saved yet", "Tap the heart on a card to keep someone here for later.", h("a", { class: "btn btn-primary", href: "#/talent", text: "Browse talent" }))); return; }
    for (const t of items) grid.append(talentCard(t, { onSaved: (x, on) => { if (!on) { items = items.filter((i) => i.xuid !== x.xuid); setTimeout(() => !dead && draw(items), 250); } } }));
  };
  const load = () => getJson("/api/biz/talent/me/shortlist").then((r) => { if (!dead) draw(r.items); }).catch((e) => { if (!dead) grid.replaceChildren(errorBox(e, load)); });
  load();
  return () => { dead = true; };
}

// ----- one profile -----
function profilePage(el, ctx, xuid) {
  let dead = false, data = null, tab = "work";
  const root = h("div", { class: "tal-profile" });
  el.append(h("a", { class: "tal-back", href: "#/talent" }, ic("left"), "All talent"), root);
  root.append(h("div", { class: "tal-skel-banner" }), h("div", { class: "tal-skel-block" }));

  async function load() {
    try { data = await getJson(`/api/biz/talent/${encodeURIComponent(xuid)}`); if (!dead) draw(); }
    catch (e) { if (!dead) root.replaceChildren(errorBox(e, load)); }
  }

  function draw() {
    const p = data.profile, v = data.viewer;
    const banner = h("div", { class: "tal-banner", style: `background:${grad(p.xuid + "b")}` });
    if (p.banner) { const img = h("img", { src: p.banner, alt: "", decoding: "async" }); img.addEventListener("error", () => img.remove()); banner.append(img); }
    const followBtn = h("button", { type: "button", class: "btn btn-secondary", text: v.following ? "Following" : "Follow", "aria-pressed": String(v.following) });
    followBtn.addEventListener("click", () => act(followBtn, async () => { const r = await postJson(`/api/biz/talent/${p.xuid}/follow`, { on: !v.following }); v.following = r.following; p.followers = r.followers; draw(); }));
    const saveBtn = h("button", { type: "button", class: "btn btn-secondary", "aria-pressed": String(v.saved) }, ic("heart", v.saved ? "fill" : ""), v.saved ? "Saved" : "Save");
    saveBtn.addEventListener("click", () => act(saveBtn, async () => { await postJson(`/api/biz/talent/${p.xuid}/save`, { on: !v.saved }); v.saved = !v.saved; draw(); }));
    const actions = v.own
      ? [h("a", { class: "btn btn-primary", href: "#/talent/me", text: "Edit my profile" })]
      : [h("button", { type: "button", class: "btn btn-primary", text: "Hire", onclick: () => openHire() }),
         h("button", { type: "button", class: "btn btn-secondary", text: "Invite", onclick: () => inviteDialog(p, ctx) }), followBtn, saveBtn];
    const verified = [p.completed != null ? `${p.completed} ${p.completed === 1 ? "project" : "projects"} completed` : null, p.rating ? `${p.rating.avg.toFixed(1)} rating from ${p.rating.count} ${p.rating.count === 1 ? "review" : "reviews"}` : null].filter(Boolean);

    const head = h("header", { class: "tal-head-card" },
      face(p.name, p.avatar, "xl"),
      h("div", { class: "tal-head-text" },
        h("h1", { text: p.name }), h("p", { class: "tal-headline", text: p.headline }),
        h("div", { class: "tal-badges" },
          p.available ? h("span", { class: "tal-status on" }, h("span", { class: "tal-dot" }), `Available for work${p.statusText ? ` · ${p.statusText}` : ""}`) : h("span", { class: "tal-status", text: p.statusText || "Not taking work right now" }),
          p.location ? h("span", { class: "tal-fact" }, ic("map"), p.location) : null,
          p.languages ? h("span", { class: "tal-fact" }, ic("globe"), p.languages) : null,
          p.responseTime ? h("span", { class: "tal-fact" }, ic("clock"), `Replies in ${p.responseTime}`) : null,
          h("span", { class: "tal-fact", text: `Member since ${sinceText(p.memberSince)}` }))),
      h("div", { class: "tal-actions" }, ...actions));
    const statStrip = h("div", { class: "tal-stats" },
      stat(p.rating ? p.rating.avg.toFixed(1) : "–", p.rating ? `${p.rating.count} ${p.rating.count === 1 ? "review" : "reviews"}` : "No reviews yet"),
      stat(p.completed != null ? String(p.completed) : "–", "Projects completed"), stat(String(p.followers), p.followers === 1 ? "Follower" : "Followers"), stat(String(p.heartsTotal), "Hearts on work"));

    const notices = [];
    if (p.hidden) notices.push(h("div", { class: "tal-notice bad", role: "status" }, h("b", { text: "This profile is hidden." }), ` Staff hid it${p.hiddenReason ? `: ${p.hiddenReason}` : "."} Only you and staff can see it.`));
    else if (v.own && !p.listed) notices.push(h("div", { class: "tal-notice", role: "status" }, h("b", { text: "Only you can see this." }), " You turned off \"Show me in the directory\"."));
    if (v.staff && !v.own) notices.push(h("div", { class: "tal-staff" }, h("b", { text: "Staff" }),
      p.hidden ? h("button", { type: "button", class: "btn btn-secondary", text: "Show profile again", onclick: () => act(null, async () => { await postJson(`/api/biz/talent/${p.xuid}/hide`, { hidden: false }); say(ctx, "Profile visible again."); await load(); }) })
               : h("button", { type: "button", class: "btn btn-secondary", text: "Hide profile", onclick: () => hideDialog(p, ctx, load) })));

    const TABS = [["work", `Work${data.items.length ? ` (${data.items.length})` : ""}`], ["services", "Services"], ["reviews", `Reviews${p.rating ? ` (${p.rating.count})` : ""}`], ["about", "About"]];
    const tabBar = h("div", { class: "tal-tabs", role: "tablist", "aria-label": "Profile sections" });
    const panel = h("div", { class: "tal-panel", role: "tabpanel", tabindex: "0" });
    const showTab = (k) => {
      tab = k;
      tabBar.querySelectorAll("[role=tab]").forEach((b) => { const on = b.dataset.k === k; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
      panel.replaceChildren(k === "work" ? workTab() : k === "services" ? servicesTab() : k === "reviews" ? reviewsTab() : aboutTab());
    };
    for (const [k, l] of TABS) {
      const b = h("button", { type: "button", role: "tab", class: "tal-tab", text: l, "aria-selected": "false" }); b.dataset.k = k;
      b.addEventListener("click", () => showTab(k));
      b.addEventListener("keydown", (e) => { if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return; const i = TABS.findIndex(([x]) => x === k); const n = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0]; showTab(n); tabBar.querySelector(`[data-k=${n}]`).focus(); });
      tabBar.append(b);
    }

    function workTab() {
      if (!data.items.length) return emptyBox(v.own ? "Show your best work" : "No work shown yet", v.own ? "Add pictures of what you've built. It's the first thing people look at." : `${p.name} hasn't added any work yet.`, v.own ? h("a", { class: "btn btn-primary", href: "#/talent/me", text: "Add work" }) : null);
      const g = h("div", { class: "tal-work" });
      data.items.forEach((it, i) => g.append(workCard(it, i, () => openLightbox(data.items, i, { ctx, own: v.own, staff: v.staff, owner: p, onChange: () => draw(), onRemoved: load }))));
      return g;
    }
    function servicesTab() {
      if (!data.packages.length) return emptyBox("No packages yet", v.own ? "Add up to three packages with a clear price." : `${p.name} hasn't listed prices. Send an invitation to ask.`, v.own ? h("a", { class: "btn btn-primary", href: "#/talent/me", text: "Add packages" }) : null);
      return h("div", { class: "tal-pkgs" }, ...data.packages.map((k, i) => h("article", { class: `tal-pkg${data.packages.length > 1 && i === 1 ? " mid" : ""}` },
        h("h3", { text: k.name }), h("div", { class: "tal-price" }, h("b", { text: usd(k.priceCents) })),
        h("p", { class: "tal-days" }, ic("clock"), `${k.days} ${k.days === 1 ? "day" : "days"} delivery`),
        k.included.length ? h("ul", {}, ...k.included.map((x) => h("li", {}, ic("check"), x))) : null,
        v.own ? null : h("button", { type: "button", class: "btn btn-primary", text: `Hire for ${usd(k.priceCents)}`, onclick: () => openHire({ title: `${k.name} package`, cents: k.priceCents, days: k.days }) }))));
    }
    function reviewsTab() {
      if (!data.reviews.length) return emptyBox("No reviews yet", v.own ? "Reviews appear after you finish projects." : `${p.name} hasn't been reviewed yet.`);
      return h("div", { class: "tal-reviews" }, ...data.reviews.map((r) => h("article", { class: "tal-review" },
        h("div", { class: "tal-review-top" }, face(r.name, null, "sm"), h("b", { text: r.name }), h("span", { class: "tal-stars", "aria-label": `${r.rating} out of 5` }, ...[1, 2, 3, 4, 5].map((n) => ic("star", n <= r.rating ? "fill" : ""))), h("small", { text: dateText(r.at) })),
        r.body ? h("p", { text: r.body }) : null)));
    }
    function aboutTab() {
      return h("div", { class: "tal-about" },
        p.about ? h("p", { class: "tal-about-text", text: p.about }) : h("p", { class: "tal-soft", text: "No description yet." }),
        p.skills.length ? h("div", {}, h("h3", { text: "Skills" }), h("div", { class: "tal-tags" }, ...p.skills.map((s) => h("span", { class: "tal-tag plain", text: s })))) : null,
        p.categories.length ? h("div", {}, h("h3", { text: "Categories" }), h("div", { class: "tal-tags" }, ...p.categories.map((c) => h("span", { class: "tal-tag plain", text: c })))) : null);
    }
    function openHire(preset) { if (!v.linked) { say(ctx, "Link your Minecraft account on galaxymc.us to hire people."); return; } hireDialog(p, ctx, preset); }

    const similar = data.similar.length ? h("section", { class: "tal-similar" }, h("h2", { text: "Similar talent" }), h("div", { class: "tal-grid" }, ...data.similar.map((t) => talentCard(t)))) : null;
    root.replaceChildren(...notices, banner, head, statStrip,
      verified.length ? h("p", { class: "tal-verified" }, ic("check"), h("span", {}, h("b", { text: "Verified by activity: " }), verified.join(" · "))) : null, tabBar, panel, similar);
    showTab(tab);
  }

  async function act(btn, fn) {
    if (btn) btn.disabled = true;
    try { await fn(); } catch (e) { say(ctx, msg(e)); } finally { if (btn && btn.isConnected) btn.disabled = false; }
  }
  load();
  return () => { dead = true; document.querySelectorAll("dialog.tal-lightbox").forEach((d) => { try { d.close(); } catch { /* ignore */ } d.remove(); }); };
}
const stat = (value, label) => h("div", { class: "tal-stat" }, h("b", { text: value }), h("span", { text: label }));

function workCard(it, i, open) {
  const first = it.pics[0];
  const card = h("button", { type: "button", class: `tal-work-card${it.pinned ? " hero" : ""}`, "aria-label": `Open ${it.title}` });
  const cover = h("span", { class: "tal-work-img", style: `background:${grad(it.title)}` });
  if (first) { const img = h("img", { src: first.url, alt: "", loading: "lazy", decoding: "async" }); img.addEventListener("error", () => img.remove()); cover.append(img); }
  card.append(...[cover,
    it.pinned ? h("span", { class: "tal-featured", text: "Featured" }) : null,
    it.pics.length > 1 ? h("span", { class: "tal-picn" }, ic("image"), String(it.pics.length)) : null,
    h("span", { class: "tal-work-info" }, h("b", { text: it.title }), h("span", { class: "tal-work-stats" }, h("span", {}, ic("heart", "fill"), String(it.hearts)), h("span", {}, ic("eye"), String(it.views))))].filter(Boolean));
  card.addEventListener("click", open);
  return card;
}

// ----- lightbox -----
function openLightbox(items, start, o) {
  let i = start, pic = 0;
  const dlg = h("dialog", { class: "tal-lightbox", "aria-label": "Portfolio viewer" });
  const body = h("div", { class: "tal-lb" });
  const close = () => { try { dlg.close(); } catch { /* ignore */ } dlg.remove(); document.removeEventListener("keydown", keys); };
  const keys = (e) => { if (!dlg.isConnected) { document.removeEventListener("keydown", keys); return; } if (!dlg.open) return; if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
  document.addEventListener("keydown", keys);
  dlg.append(h("button", { type: "button", class: "tal-lb-close", "aria-label": "Close", onclick: close }, ic("x")), body);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  const seen = new Set();
  const step = (d) => { i = (i + d + items.length) % items.length; pic = 0; draw(); };

  function draw() {
    const it = items[i];
    if (!seen.has(it.id) && !o.own) { seen.add(it.id); postJson(`/api/biz/talent/items/${it.id}/view`, {}).then((r) => { if (r.counted) it.views = r.views; }).catch(() => {}); }
    const big = h("div", { class: "tal-lb-stage", style: `background:${grad(it.title)}` });
    const p = it.pics[pic];
    if (p) { const img = h("img", { src: p.url, alt: `${it.title}, picture ${pic + 1} of ${it.pics.length}`, decoding: "async" }); img.addEventListener("error", () => img.remove()); big.append(img); }
    if (it.pics.length > 1) {
      big.append(h("button", { type: "button", class: "tal-lb-nav l", "aria-label": "Previous picture", onclick: () => { pic = (pic + it.pics.length - 1) % it.pics.length; draw(); } }, ic("left")),
        h("button", { type: "button", class: "tal-lb-nav r", "aria-label": "Next picture", onclick: () => { pic = (pic + 1) % it.pics.length; draw(); } }, ic("right")));
    }
    const thumbs = it.pics.length > 1 ? h("div", { class: "tal-thumbs" }, ...it.pics.map((x, n) => { const b = h("button", { type: "button", class: "tal-thumb", "aria-label": `Picture ${n + 1}`, "aria-current": String(n === pic) }, h("img", { src: x.url, alt: "", loading: "lazy" })); b.addEventListener("click", () => { pic = n; draw(); }); return b; })) : null;
    const heartBtn = toggleBtn("heart", { on: it.hearted, label: "Heart this work", onLabel: "Remove your heart", count: it.hearts });
    if (o.own) { heartBtn.disabled = true; heartBtn.title = "You can't heart your own work"; }
    heartBtn.addEventListener("click", async () => {
      heartBtn.disabled = true;
      try { const r = await postJson(`/api/biz/talent/items/${it.id}/heart`, { on: !it.hearted }); it.hearted = r.hearted; it.hearts = r.hearts; draw(); o.onChange?.(false); }
      catch (e) { say(o.ctx, msg(e)); heartBtn.disabled = false; }
    });
    const side = h("div", { class: "tal-lb-side" },
      h("div", { class: "tal-lb-owner" }, face(o.owner.name, o.owner.avatar, "sm"), h("div", {}, h("b", { text: o.owner.name }), h("span", { text: o.owner.headline }))),
      h("h2", { text: it.title }),
      it.description ? h("p", { text: it.description }) : null,
      it.tags.length ? h("div", { class: "tal-tags" }, ...it.tags.map((t) => h("span", { class: "tal-tag plain", text: t }))) : null,
      it.company ? h("a", { class: "tal-company", href: `#/c/${it.company.id}`, onclick: close }, ic("building"), `Built for ${it.company.name}`) : null,
      h("div", { class: "tal-lb-row" }, heartBtn, h("span", { class: "tal-views" }, ic("eye"), `${it.views} ${it.views === 1 ? "view" : "views"}`)),
      o.staff && !o.own ? h("button", { type: "button", class: "btn btn-secondary tal-danger", text: "Remove (staff)", onclick: () => removeItemDialog(it, o.ctx, () => { close(); o.onRemoved?.(); }) }) : null,
      items.length > 1 ? h("div", { class: "tal-lb-pager" },
        h("button", { type: "button", class: "btn btn-secondary", onclick: () => step(-1) }, ic("left"), "Previous"), h("span", { text: `${i + 1} of ${items.length}` }),
        h("button", { type: "button", class: "btn btn-secondary", onclick: () => step(1) }, "Next", ic("right"))) : null);
    body.replaceChildren(h("div", { class: "tal-lb-main" }, big, thumbs), side);
  }
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

// ---------- the editor ----------
export function mountMyTalent(el, ctx = {}) {
  el.replaceChildren();
  el.classList.add("tal");
  let dead = false, data = null;
  const root = h("div", { class: "tal-editor" });
  el.append(h("a", { class: "tal-back", href: "#/talent" }, ic("left"), "All talent"), root);
  root.append(h("div", { class: "tal-skel-block" }));
  let draft = null;      // the profile form, kept while editing
  let previewBox = null, meterBox = null;

  async function load() {
    try {
      data = await getJson("/api/biz/talent/me");
      if (dead) return;
      if (!data.linked) { root.replaceChildren(emptyBox("Link your Minecraft account first", "Talent profiles belong to players. Link your account on galaxymc.us (Account, then Link) and come back.", h("a", { class: "btn btn-primary", href: "#/talent", text: "Browse talent" }))); return; }
      const p = data.profile;
      draft = { headline: p?.headline || "", about: p?.about || "", skills: [...(p?.skills || [])], categories: [...(p?.categories || [])], location: p?.location || "", languages: p?.languages || "",
        available: Boolean(p?.available), statusText: p?.statusText || "", listed: p ? p.listed : true, avatar: p?.avatar || null, banner: p?.banner || null, avatarId: undefined, bannerId: undefined };
      build();
    } catch (e) { if (!dead) root.replaceChildren(errorBox(e, load)); }
  }
  const idOf = (url) => { const m = /\/(\d+)$/.exec(url || ""); return m ? Number(m[1]) : null; };

  function completeness() {
    const items = data.items || [], pk = data.packages || [];
    const list = [[draft.headline.trim(), 10, "Write a headline that says what you do."], [draft.about.trim().length >= 80, 15, "Tell people about yourself in a few sentences."],
      [draft.skills.length >= 3, 10, "Add at least 3 skills."], [draft.categories.length >= 1, 10, "Pick a category."], [draft.avatar, 10, "Add a profile picture."],
      [items.length >= 1, 15, "Add your first portfolio item."], [items.length >= 3, 10, "Show at least 3 pieces of work."], [items.some((i) => i.pics.length), 5, "Add pictures to your work."], [pk.length >= 1, 15, "Add a service package with a price."]];
    return { score: list.filter((x) => x[0]).reduce((a, x) => a + x[1], 0), tips: list.filter((x) => !x[0]).map((x) => x[2]) };
  }
  function drawMeter() {
    if (!meterBox) return;
    const c = completeness();
    meterBox.replaceChildren(
      h("div", { class: "tal-meter-top" }, h("b", { text: "Profile strength" }), h("span", { text: `${c.score}%` })),
      h("div", { class: "tal-meter", role: "progressbar", "aria-valuenow": String(c.score), "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "Profile strength" }, h("i", { style: `width:${c.score}%` })),
      c.tips.length ? h("ul", { class: "tal-tips" }, ...c.tips.slice(0, 4).map((t) => h("li", { text: t }))) : h("p", { class: "tal-soft", text: "Your profile is complete. Nice work." }));
  }
  function drawPreview() {
    if (!previewBox) return;
    const items = data.items || [];
    const cover = items.find((i) => i.pics.length)?.pics[0]?.url || null;
    const startC = (data.packages || []).length ? Math.min(...data.packages.map((k) => k.priceCents)) : null;
    previewBox.replaceChildren(talentCard({ xuid: data.profile?.xuid || "", name: data.name, headline: draft.headline.trim() || "Your headline appears here", available: draft.available, cover, avatar: draft.avatar,
      rating: data.profile?.rating || null, startingCents: startC, categories: draft.categories, skills: draft.skills }, { preview: true }));
  }
  const refreshSide = () => { drawMeter(); drawPreview(); };

  function build() {
    const has = Boolean(data.profile);
    const pub = has ? h("a", { class: "btn btn-secondary", href: `#/talent/${data.profile.xuid}`, text: "View public profile" }) : null;
    previewBox = h("div", { class: "tal-preview" }); meterBox = h("div", { class: "tal-meter-box" });
    const side = h("aside", { class: "tal-side" }, h("h2", { text: "Live preview" }), previewBox, meterBox, pub, has && data.profile.hidden ? h("p", { class: "tal-err", text: `Staff hid your profile${data.profile.hiddenReason ? `: ${data.profile.hiddenReason}` : "."}` }) : null);
    const main = h("div", { class: "tal-edit-main" }, h("h1", { class: "tal-h1", text: has ? "My talent profile" : "Create your talent profile" }),
      h("p", { class: "tal-soft", text: has ? "Everything here shows on your public page. Changes are live as soon as you save." : "Tell people what you do. You can add work and prices after you save the basics." }),
      profileForm(has), packagesCard(has), portfolioCard(has));
    root.replaceChildren(h("div", { class: "tal-edit-grid" }, main, side));
    refreshSide();
  }

  // --- profile form ---
  function profileForm(has) {
    const err = h("p", { class: "tal-err", role: "alert" });
    const counter = (input, max) => { const c = h("small", { class: "tal-counter", text: `${input.value.length}/${max}` }); input.addEventListener("input", () => { c.textContent = `${input.value.length}/${max}`; }); return c; };
    const headline = h("input", { class: "input", id: "tal-e-head", maxlength: 60, placeholder: "e.g. Medieval castle and town builder" }); headline.value = draft.headline;
    const about = h("textarea", { class: "input", id: "tal-e-about", rows: 5, maxlength: 600, placeholder: "What do you build or do? What are you proud of? How do you work?" }); about.value = draft.about;
    const location = h("input", { class: "input", id: "tal-e-loc", maxlength: 60, placeholder: "e.g. Berlin (UTC+1)" }); location.value = draft.location;
    const languages = h("input", { class: "input", id: "tal-e-lang", maxlength: 60, placeholder: "e.g. English, German" }); languages.value = draft.languages;
    const status = h("input", { class: "input", id: "tal-e-status", maxlength: 60, placeholder: "e.g. Taking 2 projects this month" }); status.value = draft.statusText;
    headline.addEventListener("input", () => { draft.headline = headline.value; refreshSide(); });
    about.addEventListener("input", () => { draft.about = about.value; refreshSide(); });
    location.addEventListener("input", () => { draft.location = location.value; }); languages.addEventListener("input", () => { draft.languages = languages.value; }); status.addEventListener("input", () => { draft.statusText = status.value; });

    const cats = h("div", { class: "tal-chips wrap", role: "group", "aria-label": "Categories (up to 3)" });
    for (const c of data.categories) {
      const b = h("button", { type: "button", class: "tal-chip", "aria-pressed": String(draft.categories.includes(c)), text: c });
      b.addEventListener("click", () => {
        if (draft.categories.includes(c)) draft.categories = draft.categories.filter((x) => x !== c);
        else if (draft.categories.length >= 3) { err.textContent = "Pick up to 3 categories."; return; }
        else draft.categories.push(c);
        err.textContent = ""; b.setAttribute("aria-pressed", String(draft.categories.includes(c))); refreshSide();
      });
      cats.append(b);
    }
    // skills as tags
    const tagBox = h("div", { class: "tal-tags edit" });
    const skillIn = h("input", { class: "input", id: "tal-e-skill", maxlength: 24, placeholder: "Type a skill and press Enter" });
    const drawSkills = () => tagBox.replaceChildren(...draft.skills.map((s) => h("span", { class: "tal-tag" }, s, h("button", { type: "button", "aria-label": `Remove ${s}`, onclick: () => { draft.skills = draft.skills.filter((x) => x !== s); drawSkills(); refreshSide(); } }, ic("x")))));
    const addSkill = () => {
      const v = skillIn.value.replace(/,/g, " ").replace(/\s+/g, " ").trim();
      if (!v) return;
      if (draft.skills.some((x) => x.toLowerCase() === v.toLowerCase())) { skillIn.value = ""; return; }
      if (draft.skills.length >= 12) { err.textContent = "You can add up to 12 skills."; return; }
      err.textContent = ""; draft.skills.push(v); skillIn.value = ""; drawSkills(); refreshSide();
    };
    skillIn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addSkill(); } });
    skillIn.addEventListener("blur", addSkill);
    drawSkills();

    const availability = h("label", { class: "tal-switch" }, h("input", { type: "checkbox", id: "tal-e-avail" }), h("span", { class: "tal-switch-ui" }), h("span", {}, h("b", { text: "Available for work" }), h("small", { text: "Shows a green dot and puts you in \"Available now\" searches." })));
    const availIn = availability.querySelector("input"); availIn.checked = draft.available;
    availIn.addEventListener("change", () => { draft.available = availIn.checked; refreshSide(); });
    const listed = h("label", { class: "tal-switch" }, h("input", { type: "checkbox", id: "tal-e-listed" }), h("span", { class: "tal-switch-ui" }), h("span", {}, h("b", { text: "Show me in the directory" }), h("small", { text: "Turn off to hide your profile from everyone but you." })));
    const listedIn = listed.querySelector("input"); listedIn.checked = draft.listed; listedIn.addEventListener("change", () => { draft.listed = listedIn.checked; });

    const pickers = h("div", { class: "tal-pickers" });
    const pic = (label, key, idKey, shape) => {
      const prev = h("div", { class: `tal-pick-prev ${shape}`, style: `background:${grad(data.name + key)}` });
      const draw = () => { prev.replaceChildren(draft[key] ? h("img", { src: draft[key], alt: "" }) : h("span", { text: shape === "round" ? initials(data.name) : "" })); };
      draw();
      const btn = h("button", { type: "button", class: "btn btn-secondary", text: draft[key] ? "Change" : "Upload" });
      btn.addEventListener("click", async () => {
        btn.disabled = true; err.textContent = "";
        try { const r = await pickImage({ maxEdge: shape === "round" ? 480 : 1400 }); if (r) { draft[key] = r.url; draft[idKey] = r.id; draw(); btn.textContent = "Change"; refreshSide(); } }
        catch (e) { err.textContent = msg(e); } finally { btn.disabled = false; }
      });
      const rm = h("button", { type: "button", class: "btn btn-secondary", text: "Remove", onclick: () => { draft[key] = null; draft[idKey] = 0; draw(); btn.textContent = "Upload"; refreshSide(); } });
      return h("div", { class: "tal-pick" }, prev, h("div", {}, h("b", { text: label }), h("div", { class: "tal-row" }, btn, rm)));
    };
    pickers.append(pic("Profile picture", "avatar", "avatarId", "round"), pic("Banner (wide picture)", "banner", "bannerId", "wide"));

    const save = h("button", { type: "button", class: "btn btn-primary", text: has ? "Save profile" : "Create my profile" });
    save.addEventListener("click", async () => {
      err.textContent = ""; save.disabled = true;
      try {
        if (!draft.headline.trim()) throw new Error("Write a headline first.");
        addSkill();
        const body = { headline: draft.headline, about: draft.about, skills: draft.skills, categories: draft.categories, location: draft.location, languages: draft.languages, available: draft.available, statusText: draft.statusText, listed: draft.listed };
        if (draft.avatarId !== undefined) body.avatarImage = draft.avatarId || null;
        if (draft.bannerId !== undefined) body.bannerImage = draft.bannerId || null;
        const r = await postJson("/api/biz/talent/me", body);
        say(ctx, r.message);
        await load();
      } catch (e) { err.textContent = msg(e); save.disabled = false; }
    });
    return h("section", { class: "tal-card-box" }, h("h2", { text: "About you" }),
      field("Headline", headline, "One line, up to 60 characters. This is what shows on your card."), counter(headline, 60),
      field("About", about, "Up to 600 characters. Links and email addresses aren't allowed."), counter(about, 600),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Categories (up to 3)" }), cats),
      h("div", { class: "field" }, h("label", { class: "field-label", for: "tal-e-skill", text: "Skills (up to 12)" }), skillIn, tagBox),
      h("div", { class: "tal-two" }, field("Where / time zone", location), field("Languages", languages)),
      availability, field("Status (optional)", status, "A short note next to your availability."), listed, pickers, err, h("div", { class: "tal-save" }, save));
  }

  // --- packages ---
  function packagesCard(has) {
    const err = h("p", { class: "tal-err", role: "alert" });
    const list = h("div", { class: "tal-pk-edit" });
    let pk = (data.packages || []).map((k) => ({ name: k.name, price: String(k.priceCents / 100), days: String(k.days), included: k.included.join("\n") }));
    const draw = () => {
      list.replaceChildren(...pk.map((k, i) => {
        const name = h("input", { class: "input", maxlength: 30, "aria-label": `Package ${i + 1} name`, placeholder: ["Basic", "Standard", "Premium"][i] || "Package" }); name.value = k.name;
        const price = h("input", { class: "input", type: "number", min: 5, max: 5000, step: "1", inputmode: "decimal", "aria-label": `Package ${i + 1} price in dollars` }); price.value = k.price;
        const days = h("input", { class: "input", type: "number", min: 1, max: 60, step: "1", inputmode: "numeric", "aria-label": `Package ${i + 1} delivery days` }); days.value = k.days;
        const inc = h("textarea", { class: "input", rows: 4, "aria-label": `Package ${i + 1}: what's included, one per line`, placeholder: "One thing per line, up to 6\nExample: 1 custom build\nExample: 2 revisions" }); inc.value = k.included;
        name.addEventListener("input", () => { k.name = name.value; }); price.addEventListener("input", () => { k.price = price.value; });
        days.addEventListener("input", () => { k.days = days.value; }); inc.addEventListener("input", () => { k.included = inc.value; });
        return h("div", { class: "tal-pk-row" }, h("div", { class: "tal-pk-head" }, h("b", { text: `Package ${i + 1}` }), h("button", { type: "button", class: "tal-icon-btn", "aria-label": `Remove package ${i + 1}`, onclick: () => { pk.splice(i, 1); draw(); } }, ic("trash"))),
          h("div", { class: "tal-three" }, h("label", {}, "Name", name), h("label", {}, "Price ($)", price), h("label", {}, "Days", days)), h("label", {}, "What's included", inc));
      }));
      add.hidden = pk.length >= 3;
    };
    const add = h("button", { type: "button", class: "btn btn-secondary", onclick: () => { pk.push({ name: ["Basic", "Standard", "Premium"][pk.length] || "", price: "", days: "", included: "" }); draw(); } }, ic("plus"), "Add a package");
    const save = h("button", { type: "button", class: "btn btn-primary", text: "Save packages" });
    save.addEventListener("click", async () => {
      err.textContent = ""; save.disabled = true;
      try {
        const out = pk.map((k, i) => ({ name: k.name, priceCents: Math.round(Number(k.price) * 100), days: Math.floor(Number(k.days)), included: k.included.split("\n").map((x) => x.trim()).filter(Boolean) }));
        for (const [i, k] of out.entries()) { if (!k.name.trim()) throw new Error(`Give package ${i + 1} a name.`); if (!(k.priceCents >= 500 && k.priceCents <= 500000)) throw new Error(`Package ${i + 1}: the price must be between $5 and $5,000.`); if (!(k.days >= 1 && k.days <= 60)) throw new Error(`Package ${i + 1}: delivery must be 1 to 60 days.`); if (k.included.length > 6) throw new Error(`Package ${i + 1}: list up to 6 things.`); }
        const r = await postJson("/api/biz/talent/me/packages", { packages: out });
        data.packages = r.packages; say(ctx, r.message); refreshSide();
      } catch (e) { err.textContent = msg(e); } finally { save.disabled = false; }
    });
    draw();
    return h("section", { class: "tal-card-box" }, h("h2", { text: "Services" }), h("p", { class: "tal-soft", text: "Up to three packages, like Basic, Standard and Premium. Your lowest price shows on your card as \"From\"." }),
      has ? [list, add, err, h("div", { class: "tal-save" }, save)] : h("p", { class: "tal-lockmsg", text: "Create your profile first, then you can add packages." }));
  }

  // --- portfolio ---
  function portfolioCard(has) {
    const list = h("div", { class: "tal-port" });
    const err = h("p", { class: "tal-err", role: "alert" });
    const draw = () => {
      const items = data.items;
      list.replaceChildren(...(items.length ? items.map((it, i) => {
        const thumb = h("span", { class: "tal-port-thumb", style: `background:${grad(it.title)}` }); if (it.pics[0]) thumb.append(h("img", { src: it.pics[0].url, alt: "" }));
        return h("div", { class: "tal-port-row" }, thumb,
          h("div", { class: "tal-port-text" }, h("b", { text: it.title }), h("span", {}, `${it.pics.length} ${it.pics.length === 1 ? "picture" : "pictures"} · ${it.hearts} hearts · ${it.views} views`), it.pinned ? h("span", { class: "tal-featured inline", text: "Featured" }) : null),
          h("div", { class: "tal-port-actions" },
            h("button", { type: "button", class: `tal-icon-btn${it.pinned ? " on" : ""}`, "aria-label": it.pinned ? "Remove featured" : "Make featured", "aria-pressed": String(it.pinned), onclick: () => order(items.map((x) => x.id), it.pinned ? null : it.id) }, ic("pin")),
            h("button", { type: "button", class: "tal-icon-btn", "aria-label": "Move up", disabled: i === 0, onclick: () => move(i, -1) }, ic("up")),
            h("button", { type: "button", class: "tal-icon-btn", "aria-label": "Move down", disabled: i === items.length - 1, onclick: () => move(i, 1) }, ic("down")),
            h("button", { type: "button", class: "tal-icon-btn", "aria-label": `Edit ${it.title}`, onclick: () => itemDialog(it) }, ic("edit")),
            h("button", { type: "button", class: "tal-icon-btn danger", "aria-label": `Delete ${it.title}`, onclick: () => del(it) }, ic("trash"))));
      }) : [h("p", { class: "tal-soft", text: "No work yet. Add pictures of your best builds, designs or projects." })]));
      addBtn.hidden = items.length >= 12; full.hidden = items.length < 12;
    };
    async function order(ids, pinned) {
      err.textContent = "";
      try { const r = await postJson("/api/biz/talent/me/order", { ids, pinned }); data.items = r.items; draw(); refreshSide(); } catch (e) { err.textContent = msg(e); }
    }
    const move = (i, d) => { const ids = data.items.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; order(ids); };
    const del = (it) => openDialog({ title: "Delete this work?", body: h("p", { class: "tal-soft", text: `"${it.title}" and its hearts and views will be removed for good.` }),
      actions: [{ label: "Keep it" }, { label: "Delete", kind: "danger", onClick: async () => { await postJson(`/api/biz/talent/me/items/${it.id}/delete`, {}); await refreshItems(); } }] });
    async function refreshItems() { const r = await getJson("/api/biz/talent/me"); data.items = r.items; data.completeness = r.completeness; draw(); refreshSide(); }
    const addBtn = h("button", { type: "button", class: "btn btn-primary", onclick: () => itemDialog(null) }, ic("plus"), "Add work");
    const full = h("p", { class: "tal-soft", text: "Your portfolio is full (12 items). Delete one to add another.", hidden: true });
    draw();
    return h("section", { class: "tal-card-box" }, h("h2", { text: "Portfolio" }), h("p", { class: "tal-soft", text: "Up to 12 items with up to 4 pictures each. Feature one to show it first." }),
      has ? [list, err, addBtn, full] : h("p", { class: "tal-lockmsg", text: "Create your profile first, then you can add your work." }));

    function itemDialog(it) {
      const title = h("input", { class: "input", id: "tal-it-title", maxlength: 60, placeholder: "e.g. Medieval castle spawn" }); title.value = it?.title || "";
      const desc = h("textarea", { class: "input", id: "tal-it-desc", rows: 4, maxlength: 400, placeholder: "What is it? How did you make it?" }); desc.value = it?.description || "";
      const tags = h("input", { class: "input", id: "tal-it-tags", maxlength: 120, placeholder: "castle, medieval, survival" }); tags.value = (it?.tags || []).join(", ");
      const company = h("input", { class: "input", id: "tal-it-co", maxlength: 60, placeholder: "Company page link or number (optional)" }); company.value = it?.company ? String(it.company.id) : "";
      let pics = (it?.pics || []).map((p) => ({ id: p.id, url: p.url }));
      const strip = h("div", { class: "tal-pics" });
      const addPic = h("button", { type: "button", class: "btn btn-secondary" }, ic("image"), "Add a picture");
      const drawPics = () => {
        strip.replaceChildren(...pics.map((p, n) => h("div", { class: "tal-pic" }, h("img", { src: p.url, alt: `Picture ${n + 1}` }),
          h("div", { class: "tal-pic-actions" },
            h("button", { type: "button", "aria-label": "Move left", disabled: n === 0, onclick: () => { [pics[n - 1], pics[n]] = [pics[n], pics[n - 1]]; drawPics(); } }, ic("left")),
            h("button", { type: "button", "aria-label": "Move right", disabled: n === pics.length - 1, onclick: () => { [pics[n + 1], pics[n]] = [pics[n], pics[n + 1]]; drawPics(); } }, ic("right")),
            h("button", { type: "button", "aria-label": "Remove picture", onclick: () => { pics.splice(n, 1); drawPics(); } }, ic("x"))))));
        addPic.hidden = pics.length >= 4;
      };
      addPic.addEventListener("click", async () => {
        addPic.disabled = true;
        try { const r = await pickImage(); if (r) { pics.push({ id: r.id, url: r.url }); drawPics(); } } catch (e) { say(ctx, msg(e)); } finally { addPic.disabled = false; }
      });
      drawPics();
      openDialog({
        title: it ? "Edit work" : "Add work",
        body: h("div", { class: "form" }, field("Title", title), h("div", { class: "field" }, h("span", { class: "field-label", text: "Pictures (1 to 4)" }), strip, addPic, h("p", { class: "hint", text: "The first picture is the cover." })),
          field("Description", desc), field("Tags (up to 5, separated by commas)", tags), field("Built for a company?", company, "Paste the company's page link or its number.")),
        actions: [{ label: "Cancel" }, { label: it ? "Save" : "Add to portfolio", kind: "primary", onClick: async () => {
          if (!pics.length) throw new Error("Add at least one picture.");
          const m = /(?:\/c\/)?(\d{1,12})\s*$/.exec(company.value.trim());
          if (company.value.trim() && !m) throw new Error("That doesn't look like a company page link or number.");
          const body = { title: title.value, description: desc.value, pics: pics.map((p) => p.id), tags: tags.value, companyId: m ? Number(m[1]) : null };
          const r = await postJson(it ? `/api/biz/talent/me/items/${it.id}` : "/api/biz/talent/me/items", body);
          say(ctx, r.message); await refreshItems();
        } }],
      });
    }
  }

  load();
  return () => { dead = true; };
}
