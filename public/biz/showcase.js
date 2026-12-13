// Galaxy Business: Showcase. An image-first feed where members and companies share their best work ("shots").
// Backend: src/routes/bizshowcase.js (/api/biz/showcase/...).
//
// Exports
//   mountShowcase(el, ctx)       the page. ctx = { me, biz, toast, arg, go(hash) }. Addresses: #/showcase, #/showcase/<id>,
//                                #/showcase/tag/<tag>, #/showcase/by/<xuid>, #/showcase/co/<companyId>, #/showcase/collections
//   mountComposer(el, ctx, opts) the "Share your work" form, reusable anywhere. opts = { post?, onDone(id), onCancel() }
//   showcaseStrip(el, ctx)       a small row of popular shots for the Home screen (leaves `el` empty when there is nothing to show)
//   mountShowcaseAdmin(el, ctx)  staff: the reports queue
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { uploadFile } from "/biz/images.js";

if (!document.querySelector("link[data-shw-css]")) document.head.append(h("link", { rel: "stylesheet", href: "/biz/showcase.css", "data-shw-css": "1" }));

const api = (path) => getJson(`/api/biz/showcase${path}`);
const send = (path, body) => postJson(`/api/biz/showcase${path}`, body);
const msg = (e) => (e && e.message) || "That didn't work. Please try again.";
const GRADS = 8;
const grad = (n) => `var(--g${Math.abs(Number(n) || 0) % GRADS})`;
const hashOf = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
const KIND_NAME = { shot: "Shot", update: "Update", case: "Case study" };

// ---------- icons (our own, line style) ----------
const IC = {
  heart: '<path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 5 6.7 5c1.9 0 3.6 1 5.3 3 1.7-2 3.4-3 5.3-3 3.1 0 5 3 3.9 6.2-1.7 4.7-9.2 9.3-9.2 9.3z"/>',
  mark: '<path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1z"/>',
  chat: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};
const icon = (name) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true"); s.innerHTML = IC[name]; return s; };

// ---------- small helpers ----------
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
const num = (n) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, "")}k` : String(n));
const avatar = (name, cls = "") => h("span", { class: `shw-av ${cls}`, style: `background:${grad(hashOf(name))}`, "aria-hidden": "true", text: (String(name).trim()[0] || "?").toUpperCase() });
const photo = (img, alt = "", cls = "") => h("img", { src: img.url, alt, loading: "lazy", decoding: "async", width: img.w || null, height: img.h || null, class: cls || null });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const shareUrl = (id) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}#/showcase/${id}`;
const skeleton = () => h("div", { class: "shw-skel", "aria-busy": "true", "aria-label": "Loading" }, ...[0, 1, 2].map((c) => h("div", {}, ...[200, 150, 240].map((px, i) => h("i", { style: `height:${px + ((c + i) % 3) * 30}px` })))));
const empty = (title, text, action) => h("div", { class: "shw-empty" }, h("h2", { text: title }), h("p", { text }), action || null);
const errorBox = (e, retry) => h("div", { class: "shw-empty" }, h("p", { class: "shw-err", role: "alert", text: msg(e) }), retry ? h("button", { type: "button", class: "shw-btn", text: "Try again", onclick: retry }) : null);
const ibtn = (name, label, extra = {}) => { const b = h("button", { type: "button", class: `shw-ib ${extra.class || ""}`, "aria-label": label, title: label, onclick: extra.onclick }, icon(name), extra.text !== undefined ? h("span", { text: extra.text }) : null); return b; };

// the address -> what to show
function parseRoute(ctx) {
  const raw = (location.hash || "").replace(/^#\/?showcase\/?/, "") || String(ctx?.arg || "");
  const parts = raw.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (!parts.length) return { view: "feed" };
  if (/^\d+$/.test(parts[0])) return { view: "feed", open: Number(parts[0]) };
  if (parts[0] === "tag" && parts[1]) return { view: "tag", tag: parts[1].toLowerCase() };
  if (parts[0] === "by" && parts[1]) return { view: "by", xuid: parts[1] };
  if (parts[0] === "co" && /^\d+$/.test(parts[1] || "")) return { view: "co", id: Number(parts[1]) };
  if (parts[0] === "collections") return { view: "feed", tab: "collections", board: /^\d+$/.test(parts[1] || "") ? Number(parts[1]) : null };
  return { view: "feed" };
}

// ---------- shared engagement state (hearts and saves update everywhere at once, optimistically) ----------
function makeStore(toast) {
  const state = new Map(), subs = new Map();
  const tell = (id) => (subs.get(id) || []).forEach((f) => f(state.get(id)));
  const store = {
    of(p) {   // the live numbers for a post (created from the server's copy the first time)
      let s = state.get(p.id);
      if (!s) { s = { id: p.id, hearts: p.hearts, saves: p.saves, comments: p.comments, views: p.views, hearted: p.mine.hearted, saved: p.mine.saved, busy: false }; state.set(p.id, s); }
      return s;
    },
    refresh(p) { const s = store.of(p); if (!s.busy) Object.assign(s, { hearts: p.hearts, saves: p.saves, comments: p.comments, views: p.views, hearted: p.mine.hearted, saved: p.mine.saved }); tell(p.id); return s; },
    sub(id, f) { const l = subs.get(id) || []; l.push(f); subs.set(id, l); },
    patch(id, change) { const s = state.get(id); if (s) { Object.assign(s, change); tell(id); } },
    async heart(p) {
      const s = store.of(p); if (s.busy) return;
      const on = !s.hearted, was = { hearted: s.hearted, hearts: s.hearts };
      s.busy = true; store.patch(p.id, { hearted: on, hearts: Math.max(0, s.hearts + (on ? 1 : -1)) });
      try { const r = await send(`/${p.id}/heart`, { on }); s.busy = false; store.patch(p.id, { hearted: r.hearted, hearts: r.hearts }); }
      catch (e) { s.busy = false; store.patch(p.id, was); toast(msg(e)); }
    },
    async save(p, afterSaved) {
      const s = store.of(p); if (s.busy) return;
      if (s.saved) return boardsDialog(p, store, toast);   // already saved: manage which collections it is in
      s.busy = true; store.patch(p.id, { saved: true, saves: s.saves + 1 });
      try { const r = await send(`/${p.id}/save`, {}); s.busy = false; store.patch(p.id, { saved: true, saves: r.saves }); toast(`Saved to "${r.collection.name}".`); afterSaved?.(); }
      catch (e) { s.busy = false; store.patch(p.id, { saved: false, saves: Math.max(0, s.saves - 1) }); toast(msg(e)); }
    },
  };
  return store;
}

// the dialog that lists my collections with a tick for each one the post is in
async function boardsDialog(p, store, toast) {
  const list = h("div", { class: "shw-boardlist", role: "group", "aria-label": "Collections" });
  const name = h("input", { type: "text", class: "input", maxlength: "40", placeholder: "New collection name", "aria-label": "New collection name" });
  const pub = h("input", { type: "checkbox", id: "shw-newpub" });
  const draw = (boards) => list.replaceChildren(...(boards.length ? boards.map((b) => {
    const row = h("button", { type: "button", class: "shw-boardrow", "aria-pressed": String(b.has) }, h("span", { class: "box" }, icon("check")), h("span", { text: b.name }), b.public ? null : h("small", { text: "Private" }));
    row.addEventListener("click", async () => {
      const want = !b.has; b.has = want; row.setAttribute("aria-pressed", String(want));
      try { const r = await send(`/collections/${b.id}/${want ? "add" : "remove"}`, { postId: p.id }); store.patch(p.id, { saves: r.saves, saved: boards.some((x) => x.has) }); }
      catch (e) { b.has = !want; row.setAttribute("aria-pressed", String(!want)); toast(msg(e)); }
    });
    return row;
  }) : [h("p", { class: "hint", style: "color:var(--text-3);margin:6px 2px", text: "You don't have any collections yet. Make your first one below." })]));
  let boards = [];
  const load = async () => { try { boards = (await api(`/collections?scope=mine&post=${p.id}`)).items; draw(boards); } catch (e) { list.replaceChildren(h("p", { class: "shw-err", text: msg(e) })); } };
  const dlg = openDialog({
    title: "Save to a collection",
    body: h("div", { class: "shw-form" }, list, h("div", { class: "shw-f" }, h("label", { text: "Make a new collection" }), name,
      h("label", { class: "shw-check" }, pub, h("span", { text: "Anyone can see this collection" })))),
    actions: [
      { label: "Done" },
      { label: "Create and save", kind: "primary", onClick: async () => {
        if (!name.value.trim()) { name.focus(); return false; }
        const c = (await send("/collections", { name: name.value, public: pub.checked })).collection;
        const r = await send(`/collections/${c.id}/add`, { postId: p.id });
        store.patch(p.id, { saves: r.saves, saved: true }); toast(`Saved to "${c.name}".`);
      } },
    ],
  });
  dlg.dialog.classList.add("shw-boards-dlg");
  await load();
}

// ---------- masonry: cards go to the shortest column, so reading order stays left to right ----------
function makeMasonry() {
  const root = h("div", { class: "shw-grid" });
  let cols = [], items = [], count = 0;
  const want = () => { const w = root.clientWidth || window.innerWidth; return w < 520 ? 2 : w < 820 ? 3 : 4; };
  const build = () => {
    count = want(); cols = Array.from({ length: count }, () => ({ el: h("div", { class: "shw-col" }), height: 0 }));
    root.replaceChildren(...cols.map((c) => c.el));
    for (const it of items) place(it);
  };
  const place = (it) => { const c = cols.reduce((a, b) => (b.height < a.height ? b : a)); c.el.append(it.el); c.height += it.ratio + 0.28; };
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (want() !== count && items.length) build(); }) : null;
  return {
    el: root,
    start() { build(); ro?.observe(root); },
    add(list) { for (const it of list) { items.push(it); place(it); } },
    clear() { items = []; build(); },
    stop() { ro?.disconnect(); },
  };
}

// ---------- a card in the feed ----------
const mediaRatio = (p) => (p.cover && p.cover.w && p.cover.h ? clamp(p.cover.h / p.cover.w, 0.66, 1.34) : 0.8);
function card(p, { store, open, go, toast }) {
  const s = store.of(p);
  const ratio = mediaRatio(p);
  const link = `#/showcase/${p.id}`;
  let inner;
  if (p.cover) inner = [photo(p.cover, p.title), p.kind === "case" ? h("span", { class: "shw-badge", text: "Case study" }) : null, p.imageCount > 1 ? h("span", { class: "shw-badge shw-count", text: `${p.imageCount} pictures` }) : null];
  else inner = [h("div", { class: "shw-text", style: `background:${grad(p.id)};aspect-ratio:4/3` }, h("b", { text: p.title }), h("span", { text: p.caption }), h("span", { class: "shw-badge", text: "Update" }))];
  const media = h("a", { class: "shw-media", href: link, "aria-label": `Open ${p.title}`, style: p.cover ? `aspect-ratio:${(1 / ratio).toFixed(3)}` : null, onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(p.id); } },
    ...inner, p.cover ? h("span", { class: "shw-over", text: p.title }) : null);
  const hb = ibtn("heart", "Heart"), sb = ibtn("mark", "Save");
  hb.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); store.heart(p); });
  sb.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); store.save(p); });
  const hearts = h("span", { text: "" }), views = h("span", { class: "v" });
  const paint = (st) => {
    hb.classList.toggle("on", st.hearted); hb.setAttribute("aria-pressed", String(st.hearted)); sb.classList.toggle("on", st.saved); sb.setAttribute("aria-pressed", String(st.saved)); sb.setAttribute("aria-label", st.saved ? "Saved. Change collections" : "Save");
    hearts.replaceChildren(icon("heart"), document.createTextNode(num(st.hearts)));
  };
  views.append(icon("eye"), document.createTextNode(num(p.views)));
  store.sub(p.id, paint); paint(s);
  const by = h("a", { class: "by", href: `#/showcase/by/${encodeURIComponent(p.author.xuid)}`, text: p.company ? `${p.author.name} · ${p.company.name}` : p.author.name, onclick: (e) => { e.preventDefault(); go(`#/showcase/by/${encodeURIComponent(p.author.xuid)}`); } });
  const el = h("article", { class: "shw-card" }, h("div", { style: "position:relative" }, media, h("div", { class: "shw-quick" }, hb, sb)),
    h("div", { class: "shw-foot" }, h("a", { href: `#/showcase/by/${encodeURIComponent(p.author.xuid)}`, onclick: (e) => { e.preventDefault(); go(`#/showcase/by/${encodeURIComponent(p.author.xuid)}`); }, tabindex: "-1" }, avatar(p.author.name)),
      h("div", { class: "t" }, h("b", { text: p.title }), by), h("span", { class: "shw-stats" }, hearts, views)));
  return { el, ratio: p.cover ? ratio : 0.75 };
}

// ---------- the feed (a grid with "load more") ----------
function feedGrid({ fetchPage, store, ctxx, emptyView }) {
  const root = h("div", {});
  const masonry = makeMasonry();
  const more = h("div", { class: "shw-more" });
  const status = h("div", {});
  const list = [];   // posts in the order shown (for the lightbox's previous / next)
  let next = null, busy = false, dead = false, io = null;
  const ids = () => list.map((p) => p.id);
  const loadMore = async (first) => {
    if (busy || dead) return; busy = true;
    const btn = more.querySelector("button"); if (btn) { btn.disabled = true; btn.textContent = "Loading…"; }
    if (first) status.replaceChildren(skeleton());
    try {
      const r = await fetchPage(first ? null : next);
      if (dead) return;
      status.replaceChildren();
      if (r.needsLink) { status.replaceChildren(empty("Link your Minecraft account", "Following is tied to your player. Link your account to follow people and companies.")); more.replaceChildren(); return; }
      next = r.next; r.items.forEach((p) => { store.of(p); store.refresh(p); list.push(p); });
      masonry.add(r.items.map((p) => card(p, ctxx)));
      if (first && !r.items.length) status.replaceChildren(emptyView());
      more.replaceChildren(next ? h("button", { type: "button", class: "shw-btn", text: "Show more" , onclick: () => loadMore(false) }) : null);
      if (next && "IntersectionObserver" in window) { io?.disconnect(); io = new IntersectionObserver((en) => { if (en[0].isIntersecting) loadMore(false); }, { rootMargin: "600px" }); io.observe(more); }
    } catch (e) {
      if (dead) return;
      status.replaceChildren(first ? errorBox(e, () => loadMore(true)) : h("p", { class: "shw-err", role: "alert", text: msg(e) }));
      if (!first) more.replaceChildren(h("button", { type: "button", class: "shw-btn", text: "Try again", onclick: () => loadMore(false) }));
    } finally { busy = false; }
  };
  root.append(masonry.el, status, more);
  masonry.start(); loadMore(true);
  return { el: root, ids, list, stop() { dead = true; io?.disconnect(); masonry.stop(); }, remove(id) { const i = list.findIndex((p) => p.id === id); if (i >= 0) list.splice(i, 1); } };
}

// ---------- the lightbox ----------
function openLightbox(id, env) {
  const { store, toast, go, getIds, onClose, onChanged } = env;
  const dlg = h("dialog", { class: "shw-lb", "aria-label": "Showcase post" });
  const sheet = h("div", { class: "shw-lb-sheet" });
  const scroll = h("div", { class: "shw-lb-scroll" }, sheet);
  const closeBtn = ibtn("x", "Close", { class: "flat shw-lb-x", onclick: () => close() });
  const prev = ibtn("left", "Previous post", { class: "shw-lb-nav prev", onclick: () => step(-1) }), nextB = ibtn("right", "Next post", { class: "shw-lb-nav next", onclick: () => step(1) });
  dlg.append(scroll, prev, nextB);
  let current = id, token = 0, closed = false;
  const close = () => { if (closed) return; closed = true; try { dlg.close(); } catch {} dlg.remove(); onClose?.(); };
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target === scroll) close(); });
  dlg.addEventListener("keydown", (e) => { if (e.target.closest("textarea,input,select")) return; if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); });
  const step = (d) => { const ids = getIds(); const i = ids.indexOf(current); const to = ids[i + d]; if (to) show(to); };
  const setHash = (pid) => { try { history.replaceState(null, "", `#/showcase/${pid}`); } catch { /* ignore */ } };

  async function show(pid) {
    current = pid; const mine = ++token; setHash(pid);
    sheet.replaceChildren(closeBtn, h("div", { class: "shw-skel", style: "display:block" }, h("i", { style: "height:60vh;display:block" })));
    scroll.scrollTop = 0;
    const ids = getIds(), i = ids.indexOf(pid); prev.hidden = i <= 0; nextB.hidden = i < 0 || i >= ids.length - 1;
    let d;
    try { d = await api(`/${pid}`); } catch (e) { if (mine !== token) return; sheet.replaceChildren(closeBtn, errorBox(e, () => show(pid))); return; }
    if (mine !== token) return;
    draw(d);
    send(`/${pid}/view`, {}).then((r) => { if (r.counted && mine === token) store.patch(pid, { views: (store.of(d.post).views || 0) + 1 }); }).catch(() => {});
  }

  function draw(d) {
    const p = d.post; const st = store.refresh(p);
    const follow = (kind, target, label, on) => {
      const b = h("button", { type: "button", class: "shw-btn small" });
      let state = on; const paint = () => { b.textContent = state ? "Following" : `Follow ${label}`; b.setAttribute("aria-pressed", String(state)); };
      paint();
      b.addEventListener("click", async () => { const was = state; state = !state; paint(); try { await send("/follow", { kind, target, on: state }); } catch (e) { state = was; paint(); toast(msg(e)); } });
      return b;
    };
    const mineP = p.mine.own;
    const by = h("div", { class: "shw-lb-by" }, avatar(p.author.name, "mid"),
      h("div", { class: "t" }, h("a", { href: `#/showcase/by/${encodeURIComponent(p.author.xuid)}`, text: p.author.name, onclick: (e) => { e.preventDefault(); close(); go(`#/showcase/by/${encodeURIComponent(p.author.xuid)}`); } }),
        h("span", { text: `${KIND_NAME[p.kind]} · ${ago(p.createdAt)}${p.editedAt ? " · edited" : ""}` })),
      mineP ? null : follow("member", p.author.xuid, p.author.name, d.following.member),
      p.company && !mineP ? follow("company", String(p.company.id), p.company.name, d.following.company) : null);
    // content by kind
    const body = [];
    if (p.kind === "update") body.push(h("div", { class: "shw-note", style: `background:${grad(p.id)}` }, h("p", { text: p.caption })));
    else {
      body.push(h("div", { class: "shw-pics" }, ...p.images.map((im) => photo(im, p.title))));
      if (p.caption) body.push(h("p", { class: "shw-caption", text: p.caption }));
      if (p.kind === "case") body.push(h("div", { class: "shw-case" }, ...[["The problem", p.problem], ["The solution", p.solution], ["The result", p.result]].map(([t, v]) => h("div", {}, h("h3", { text: t }), h("p", { text: v })))));
    }
    const links = [
      ...p.tags.map((t) => h("a", { class: "shw-chip", href: `#/showcase/tag/${encodeURIComponent(t)}`, text: `#${t}`, onclick: (e) => { e.preventDefault(); close(); go(`#/showcase/tag/${encodeURIComponent(t)}`); } })),
      p.company ? h("a", { class: "shw-chip on", href: `#/c/${p.company.id}`, text: p.company.name, onclick: (e) => { e.preventDefault(); close(); go(`#/c/${p.company.id}`); } }) : null,
      p.product ? h("span", { class: "shw-chip", text: `Product: ${p.product.name}` }) : null,
      p.talent ? h("a", { class: "shw-chip on", href: `#/talent/${encodeURIComponent(p.author.xuid)}`, text: "Talent profile", onclick: (e) => { e.preventDefault(); close(); go(`#/talent/${encodeURIComponent(p.author.xuid)}`); } }) : null,
    ].filter(Boolean);
    // actions
    const hb = ibtn("heart", "Heart", { class: "flat", text: "" }), sb = ibtn("mark", "Save", { class: "flat", text: "" });
    hb.addEventListener("click", () => store.heart(p)); sb.addEventListener("click", () => store.save(p));
    const meta = h("span", { class: "meta" });
    const paint = (s) => {
      hb.classList.toggle("on", s.hearted); hb.setAttribute("aria-pressed", String(s.hearted)); hb.lastChild.textContent = num(s.hearts);
      sb.classList.toggle("on", s.saved); sb.setAttribute("aria-pressed", String(s.saved)); sb.lastChild.textContent = s.saved ? "Saved" : "Save";
      meta.replaceChildren(icon("eye"), document.createTextNode(`${num(s.views)} views`));
    };
    store.sub(p.id, paint);
    const share = h("button", { type: "button", class: "shw-ib flat", "aria-label": "Copy link" }, icon("link"), h("span", { text: "Share" }));
    share.addEventListener("click", async () => { try { await navigator.clipboard.writeText(shareUrl(p.id)); toast("Link copied."); } catch { toast(shareUrl(p.id)); } });
    const actions = h("div", { class: "shw-actions" }, hb, sb, share, h("span", { class: "sp" }), meta,
      mineP ? null : h("button", { type: "button", class: "shw-ib flat", "aria-label": "Report", onclick: () => reportDialog(p, toast) }, icon("flag")),
      mineP && p.mine.canEdit ? h("button", { type: "button", class: "shw-btn small", text: "Edit", onclick: () => openComposerDialog(env.ctx, { post: p, onDone: () => { toast("Saved."); show(p.id); onChanged?.(); } }) }) : null,
      mineP ? h("button", { type: "button", class: "shw-btn small danger", text: "Delete", onclick: () => deleteDialog(p, async () => { close(); onChanged?.(); toast("Post deleted."); }) }) : null,
      !mineP && d.staff ? h("button", { type: "button", class: "shw-btn small danger", text: "Remove (staff)", onclick: () => removeDialog(p, async () => { close(); onChanged?.(); toast("Post removed."); }) }) : null);
    paint(st);
    // comments
    const cList = h("div", { class: "shw-comments" });
    const cCount = h("small", { text: `${d.comments.items.length}` });
    let cursor = d.comments.next;
    const comment = (c) => {
      const del = c.canDelete ? h("button", { type: "button", class: "x", "aria-label": "Delete comment" }, icon("trash")) : null;
      const row = h("div", { class: "shw-cm" }, avatar(c.name), h("div", { class: "b" }, h("b", {}, c.name, h("small", { text: ago(c.createdAt) })), h("p", { text: c.body })), del);
      del?.addEventListener("click", async () => { try { const r = await send(`/comments/${c.id}/delete`, {}); row.remove(); store.patch(p.id, { comments: r.comments }); cCount.textContent = String(r.comments); } catch (e) { toast(msg(e)); } });
      return row;
    };
    cList.append(...d.comments.items.map(comment));
    const moreC = cursor ? h("button", { type: "button", class: "shw-btn small", text: "Show more comments" }) : null;
    moreC?.addEventListener("click", async () => { try { const r = await api(`/${p.id}/comments?cursor=${cursor}`); cList.append(...r.items.map(comment)); cursor = r.next; if (!cursor) moreC.remove(); } catch (e) { toast(msg(e)); } });
    cCount.textContent = String(st.comments);
    const ta = h("textarea", { rows: "2", maxlength: "300", placeholder: "Add a comment", "aria-label": "Add a comment" });
    const left = h("span", { text: "300" }), cErr = h("p", { class: "shw-err", role: "alert", hidden: true });
    const post = h("button", { type: "button", class: "shw-btn small primary", text: "Post comment" });
    ta.addEventListener("input", () => { left.textContent = String(300 - ta.value.length); });
    post.addEventListener("click", async () => {
      if (!ta.value.trim()) return; post.disabled = true; cErr.hidden = true;
      try { const r = await send(`/${p.id}/comments`, { body: ta.value }); cList.append(comment(r.comment)); ta.value = ""; left.textContent = "300"; store.patch(p.id, { comments: r.comments }); cCount.textContent = String(r.comments); }
      catch (e) { cErr.textContent = msg(e); cErr.hidden = false; }
      finally { post.disabled = false; }
    });
    const cEmpty = h("p", { style: "margin:0;color:var(--text-3)", text: "No comments yet. Say something kind." });
    cList.hidden = !d.comments.items.length; cEmpty.hidden = Boolean(d.comments.items.length);
    new MutationObserver(() => { cList.hidden = !cList.children.length; cEmpty.hidden = Boolean(cList.children.length); }).observe(cList, { childList: true });
    // more from this poster
    const moreRow = d.more.length ? h("div", {}, h("h3", { class: "sec", text: `More from ${p.author.name}` }), h("div", { class: "shw-moreRow", style: "margin-top:12px" }, ...d.more.map((m) => {
      store.of(m);
      const b = h("button", { type: "button", class: "shw-mini", "aria-label": m.title }, h("div", { class: "pic", style: m.cover ? null : `background:${grad(m.id)}` }, m.cover ? photo(m.cover, "") : h("span", { text: m.title })), h("span", { text: m.title }));
      b.addEventListener("click", () => { show(m.id); }); return b;
    }))) : null;
    sheet.replaceChildren(closeBtn, by, h("h2", { text: p.title }), ...body, links.length ? h("div", { class: "shw-links" }, ...links) : null, actions,
      h("div", { class: "shw-comments-wrap", style: "display:grid;gap:14px" }, h("h3", { class: "sec" }, "Comments ", cCount), cEmpty, cList, moreC,
        h("div", { class: "shw-write" }, ta, h("div", { class: "row" }, left, post), cErr)), moreRow);
  }
  document.body.append(dlg);
  dlg.showModal();
  show(id);
  return { close, dialog: dlg };
}

function reportDialog(p, toast) {
  const reasons = ["Not my kind of work", "Stolen or copied work", "Inappropriate picture", "Spam or advertising", "Personal information", "Other"];
  const sel = h("select", { class: "input", "aria-label": "Reason" }, ...reasons.map((r) => h("option", { value: r, text: r })));
  const note = h("textarea", { class: "input", rows: "3", maxlength: "300", placeholder: "Anything staff should know (optional)" });
  openDialog({ title: "Report this post", body: h("div", { class: "shw-form" }, h("p", { style: "margin:0;color:var(--text-2)", text: "Tell staff what's wrong. Only staff see your report." }), sel, note),
    actions: [{ label: "Cancel" }, { label: "Send report", kind: "primary", onClick: async () => { await send(`/${p.id}/report`, { reason: sel.value, note: note.value }); toast("Thanks. Staff will take a look."); } }] });
}
function deleteDialog(p, done) {
  openDialog({ title: "Delete this post?", body: h("p", { style: "margin:0;color:var(--text-2)", text: "Its pictures, hearts and comments are removed for good. This can't be undone." }),
    actions: [{ label: "Keep it" }, { label: "Delete post", kind: "primary", onClick: async () => { await send(`/${p.id}/delete`, {}); await done(); } }] });
}
function removeDialog(p, done) {
  const why = h("input", { type: "text", class: "input", maxlength: "200", placeholder: "Reason (shown to the poster)" });
  openDialog({ title: "Remove this post?", body: h("div", { class: "shw-form" }, h("p", { style: "margin:0;color:var(--text-2)", text: "The post and its pictures are removed and the poster is told." }), why),
    actions: [{ label: "Cancel" }, { label: "Remove post", kind: "primary", onClick: async () => { await send(`/${p.id}/remove`, { reason: why.value }); await done(); } }] });
}

// ---------- the composer ----------
export function mountComposer(el, ctx, opts = {}) {
  const edit = opts.post || null;
  const S = { kind: edit?.kind || "shot", images: edit ? edit.images.map((i) => ({ ...i })) : [], fresh: new Set(), tags: edit ? [...edit.tags] : [], busy: 0, published: false };
  const root = h("div", { class: "shw-form" });
  el.replaceChildren(root);
  const toast = ctx?.toast || (() => {});
  root.append(h("div", { class: "shw-skel", "aria-busy": "true" }, h("i", { style: "height:240px;display:block;flex:1" })));
  const input = (maxlength, value = "", ph = "") => h("input", { type: "text", maxlength: String(maxlength), value, placeholder: ph, autocomplete: "off" });
  const area = (maxlength, value = "", ph = "", rows = 4) => h("textarea", { maxlength: String(maxlength), rows: String(rows), placeholder: ph }, value);
  const counter = (field, max) => { const s = h("small", { text: `${max - field.value.length}` }); field.addEventListener("input", () => { s.textContent = String(max - field.value.length); }); return s; };
  let stopped = false;

  (async () => {
    let info;
    try { info = await api("/me"); } catch (e) { root.replaceChildren(errorBox(e)); return; }
    if (stopped) return;
    if (!info.linked) { root.replaceChildren(empty("Link your Minecraft account", "Showcase posts belong to your player. Link your account (Account > Link) and come back.")); return; }
    const title = input(80, edit?.title || "", "Give it a clear name"), caption = area(500, edit?.caption || "", "", 3);
    const problem = area(1200, edit?.problem || "", "What was the challenge?"), solution = area(1200, edit?.solution || "", "What did you do?"), result = area(1200, edit?.result || "", "What changed because of it?");
    const err = h("p", { class: "shw-err", role: "alert", hidden: true });
    const field = (label, control, { count, hint, id } = {}) => { if (id) control.id = id; return h("div", { class: "shw-f" }, h("label", { for: id || null }, label, count || null), control, hint ? h("p", { class: "hint", text: hint }) : null); };

    // kind
    const kinds = h("div", { class: "shw-kinds", role: "tablist", "aria-label": "Type of post" });
    const sectionsBox = h("div", { class: "shw-form" });
    const picsBox = h("div", { class: "shw-f" });
    const capField = h("div", {});
    const drawKinds = () => {
      kinds.replaceChildren(...Object.entries(KIND_NAME).map(([k, name]) => h("button", { type: "button", role: "tab", class: "shw-pill", "aria-selected": String(S.kind === k), disabled: edit && edit.kind !== k ? "" : null, text: name,
        onclick: () => { S.kind = k; drawKinds(); drawBody(); } })));
    };
    const drawBody = () => {
      const upd = S.kind === "update";
      capField.replaceChildren(field(upd ? "What's new?" : S.kind === "case" ? "Summary" : "Caption", caption, { count: counter(caption, 500), hint: upd ? "A short note shown on a coloured card." : "Optional." }));
      sectionsBox.replaceChildren(...(S.kind === "case" ? [field("The problem", problem, { count: counter(problem, 1200) }), field("The solution", solution, { count: counter(solution, 1200) }), field("The result", result, { count: counter(result, 1200) })] : []));
      picsBox.replaceChildren(...(upd ? [] : [drawPics()]));
    };

    // pictures: previews, reorder (arrows or drag), remove, add (several at once, or drop files)
    const picGrid = h("div", { class: "shw-picgrid" });
    const fileIn = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", multiple: "", hidden: "" });
    const addTile = h("button", { type: "button", class: "shw-add", "aria-label": "Add pictures" }, icon("plus"), h("span", { text: "Add pictures" }));
    let dragFrom = -1;
    const addFiles = async (files) => {
      const list = [...files].filter((f) => /^image\//.test(f.type)).slice(0, 6 - S.images.length - S.busy);
      if (!list.length) { toast("Pictures must be JPEG, WebP or PNG (up to 6)."); return; }
      for (const f of list) {
        S.busy++; paintPics();
        try { const r = await uploadFile(f); S.images.push({ id: r.id, url: r.url, w: r.w, h: r.h }); S.fresh.add(r.id); }
        catch (e) { toast(msg(e)); }
        finally { S.busy--; paintPics(); }
      }
    };
    fileIn.addEventListener("change", () => { addFiles(fileIn.files); fileIn.value = ""; });
    addTile.addEventListener("click", () => fileIn.click());
    addTile.addEventListener("dragover", (e) => { e.preventDefault(); addTile.classList.add("over"); });
    addTile.addEventListener("dragleave", () => addTile.classList.remove("over"));
    addTile.addEventListener("drop", (e) => { e.preventDefault(); addTile.classList.remove("over"); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= S.images.length) return; [S.images[i], S.images[j]] = [S.images[j], S.images[i]]; paintPics(); };
    const drop = (i) => { const [im] = S.images.splice(i, 1); if (S.fresh.has(im.id)) { S.fresh.delete(im.id); postJson(`/api/biz/images/${im.id}/delete`, {}).catch(() => {}); } paintPics(); };
    function paintPics() {
      picGrid.replaceChildren(...S.images.map((im, i) => {
        const t = h("div", { class: "shw-tile", draggable: "true" }, photo(im, `Picture ${i + 1}`), i === 0 ? h("span", { class: "cv", text: "Cover" }) : null,
          h("div", { class: "ctl" }, h("button", { type: "button", "aria-label": "Move earlier", disabled: i === 0 ? "" : null, onclick: () => move(i, -1) }, icon("left")),
            h("button", { type: "button", "aria-label": "Remove picture", onclick: () => drop(i) }, icon("x")),
            h("button", { type: "button", "aria-label": "Move later", disabled: i === S.images.length - 1 ? "" : null, onclick: () => move(i, 1) }, icon("right"))));
        t.addEventListener("dragstart", (e) => { dragFrom = i; t.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", String(i)); } catch { /* ignore */ } });
        t.addEventListener("dragend", () => { t.classList.remove("drag"); dragFrom = -1; });
        t.addEventListener("dragover", (e) => { if (dragFrom >= 0) e.preventDefault(); });
        t.addEventListener("drop", (e) => { if (dragFrom < 0) return; e.preventDefault(); const [im] = S.images.splice(dragFrom, 1); S.images.splice(i, 0, im); dragFrom = -1; paintPics(); });
        return t;
      }), ...Array.from({ length: S.busy }, () => h("div", { class: "shw-tile" }, h("span", { class: "shw-spin", role: "status", "aria-label": "Uploading" }))),
      S.images.length + S.busy < 6 ? addTile : null);
      publish.disabled = S.busy > 0;
    }
    const drawPics = () => { paintPics(); return h("div", { class: "shw-f" }, h("div", { class: "lbl" }, "Pictures", h("small", { text: "1 to 6. The first one is the cover. Drag to reorder." })), picGrid, fileIn); };

    // tags
    const tagBox = h("div", { class: "shw-tagbox" });
    const tagIn = h("input", { type: "text", maxlength: "24", placeholder: "Add a tag and press Enter", "aria-label": "Add a tag" });
    const paintTags = () => { tagBox.replaceChildren(...S.tags.map((t) => h("span", { class: "shw-chip on" }, `#${t}`, h("button", { type: "button", "aria-label": `Remove tag ${t}`, onclick: () => { S.tags = S.tags.filter((x) => x !== t); paintTags(); } }, icon("x")))), tagIn); };
    const addTag = () => {
      const t = tagIn.value.toLowerCase().replace(/^#+/, "").replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+|-+$/g, "");
      tagIn.value = ""; if (!t) return;
      if (t.length < 2) { toast("Tags need at least 2 letters."); return; }
      if (S.tags.length >= 6) { toast("You can use up to 6 tags."); return; }
      if (!S.tags.includes(t)) S.tags.push(t);
      paintTags(); tagIn.focus();
    };
    tagIn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } else if (e.key === "Backspace" && !tagIn.value && S.tags.length) { S.tags.pop(); paintTags(); tagIn.focus(); } });
    tagIn.addEventListener("blur", addTag);
    paintTags();
    const sugg = h("div", { class: "shw-sugg" });
    api("/tags").then((r) => { sugg.replaceChildren(...r.tags.slice(0, 8).map((t) => h("button", { type: "button", class: "shw-chip", text: `#${t.tag}`, onclick: () => { tagIn.value = t.tag; addTag(); } }))); }).catch(() => {});

    // links
    const coSel = h("select", { "aria-label": "Company" }, h("option", { value: "", text: "No company" }), ...info.companies.map((c) => h("option", { value: String(c.id), text: `${c.name} (${c.ticker})` })));
    const prSel = h("select", { "aria-label": "Product" });
    const talent = h("input", { type: "checkbox", id: "shw-talent" });
    if (edit?.talent) talent.checked = true;
    const drawProducts = () => {
      const co = info.companies.find((c) => String(c.id) === coSel.value);
      prSel.replaceChildren(h("option", { value: "", text: co ? (co.products.length ? "No product" : "No products yet") : "Choose a company first" }), ...(co ? co.products.map((p) => h("option", { value: String(p.id), text: p.name })) : []));
      prSel.disabled = !co || !co.products.length;
      if (edit?.product && co?.products.some((p) => p.id === edit.product.id) && prSel.dataset.init !== "1") prSel.value = String(edit.product.id);
      prSel.dataset.init = "1";
    };
    if (edit?.company) coSel.value = String(edit.company.id);
    coSel.addEventListener("change", () => { prSel.dataset.init = "1"; drawProducts(); });
    drawProducts();

    const publish = h("button", { type: "button", class: "shw-btn primary", text: edit ? "Save changes" : "Publish" });
    const body = () => ({ kind: S.kind, title: title.value, caption: caption.value, problem: problem.value, solution: solution.value, result: result.value, images: S.kind === "update" ? [] : S.images.map((i) => i.id),
      tags: S.tags, companyId: coSel.value ? Number(coSel.value) : null, productId: prSel.value ? Number(prSel.value) : null, talent: talent.checked });
    publish.addEventListener("click", async () => {
      if (S.busy) return;
      err.hidden = true; publish.disabled = true; publish.textContent = edit ? "Saving…" : "Publishing…";
      try {
        const r = edit ? await send(`/${edit.id}/edit`, body()) : await send("", body());
        S.published = true; S.fresh.clear();
        opts.onDone?.(edit ? edit.id : r.id);
      } catch (e) { err.textContent = msg(e); err.hidden = false; err.scrollIntoView?.({ block: "nearest" }); }
      finally { publish.disabled = S.busy > 0; publish.textContent = edit ? "Save changes" : "Publish"; }
    });
    const cancel = opts.onCancel ? h("button", { type: "button", class: "shw-btn", text: "Cancel", onclick: () => opts.onCancel() }) : null;

    root.replaceChildren(
      edit ? null : h("div", { class: "shw-f" }, h("div", { class: "lbl", text: "What are you sharing?" }), kinds),
      field("Title", title, { count: counter(title, 80), id: "shw-title" }), picsBox, capField, sectionsBox,
      h("div", { class: "shw-f" }, h("div", { class: "lbl" }, "Tags", h("small", { text: "Up to 6" })), tagBox, sugg),
      (info.companies.length || info.hasTalent) ? h("div", { class: "shw-f" }, h("div", { class: "lbl", text: "Link it to" }),
        info.companies.length ? h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px" }, coSel, prSel) : null,
        info.hasTalent ? h("label", { class: "shw-check" }, talent, h("span", { text: "My talent profile" })) : null,
        h("p", { class: "hint", text: "Only companies you run or work at can be linked." })) : null,
      err,
      h("div", { class: "shw-dlg-foot", style: "padding:0;border:0;background:none" }, h("span", { class: "note", text: edit ? "You can edit a post for 24 hours." : `${info.postsLeft} post${info.postsLeft === 1 ? "" : "s"} left today` }), h("span", { class: "rp-row", style: "display:flex;gap:8px" }, cancel, publish)));
    drawKinds(); drawBody();
    if (!edit && info.postsLeft <= 0) { publish.disabled = true; err.textContent = "You've shared 10 posts in the last 24 hours. Come back tomorrow."; err.hidden = false; }
  })();

  return () => {   // leaving without publishing: pictures uploaded for it are removed again
    stopped = true;
    if (!S.published) for (const id of S.fresh) postJson(`/api/biz/images/${id}/delete`, {}).catch(() => {});
  };
}

// The composer in its own dialog (used by "Share your work" and "Edit")
function openComposerDialog(ctx, { post = null, onDone } = {}) {
  const body = h("div", { class: "shw-dlg-body" });
  const dlg = h("dialog", { class: "shw-dlg", "aria-label": post ? "Edit post" : "Share your work" });
  let cleanup = null;
  const close = () => { cleanup?.(); try { dlg.close(); } catch {} dlg.remove(); };
  dlg.append(h("div", { class: "shw-dlg-head" }, h("h2", { text: post ? "Edit your post" : "Share your work" }), ibtn("x", "Close", { class: "flat", onclick: close })), body);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  document.body.append(dlg); dlg.showModal();
  cleanup = mountComposer(body, ctx, { post, onDone: (id) => { cleanup = null; close(); onDone?.(id); }, onCancel: close });
  return { close };
}

// ---------- awards ----------
function awardCard(a, { go, open }) {
  const isShot = a.kind === "shot";
  const pic = h("span", { class: "pic", style: isShot && a.cover ? null : `background:${grad(hashOf(a.title))}` }, isShot && a.cover ? photo(a.cover, "") : h("span", { text: (a.title[0] || "?").toUpperCase() }));
  const el = h(isShot && a.postId || !isShot && a.companyId ? "button" : "div", { type: "button", class: "shw-aw" }, pic,
    h("div", { style: "min-width:0" }, h("small", { text: isShot ? "Shot of the week" : "Company of the week" }), h("b", { text: a.title }), h("span", { text: isShot ? `by ${a.name}` : `Founder ${a.name}` })));
  if (isShot && a.postId) el.addEventListener("click", () => open(a.postId));
  else if (!isShot && a.companyId) el.addEventListener("click", () => go(`#/c/${a.companyId}`));
  return el;
}
const weekLabel = (iso) => `Week ending ${new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`;
async function awardsStrip(env) {
  let r; try { r = await api("/awards"); } catch { return null; }
  if (!r.items.length) return null;
  const latest = r.items[0].week;
  const cur = r.items.filter((a) => a.week === latest);
  return h("section", { "aria-label": "Awards" }, h("h2", { class: "shw-h2" }, "Winners this week", h("small", { text: weekLabel(latest) })), h("div", { class: "shw-awards", style: "margin-top:10px" }, ...cur.map((a) => awardCard(a, env))));
}
async function awardsView(env) {
  const r = await api("/awards");
  if (!r.items.length) return empty("No winners yet", "Each Sunday we pick the Shot of the week and the Company of the week. Share your best work to be in with a chance.");
  const weeks = [...new Set(r.items.map((a) => a.week))];
  return h("div", { class: "shw-weeks" }, ...weeks.map((w) => h("div", { class: "shw-week" }, h("h3", { text: weekLabel(w) }), h("div", { class: "row" }, ...r.items.filter((a) => a.week === w).map((a) => awardCard(a, env))))));
}

// ---------- collections ----------
async function boardCards(items, { onOpen, withNew, onNew }) {
  const mosaic = (b) => h("div", { class: `shw-mosaic${b.covers.length ? "" : " empty"}` }, ...(b.covers.length ? b.covers.slice(0, 4).map((c) => photo(c, "")) : [h("span", { text: "Nothing saved yet" })]));
  return h("div", { class: "shw-boards" }, withNew ? h("button", { type: "button", class: "shw-board new", onclick: onNew }, h("div", { class: "shw-mosaic" }, h("span", {}, "+ New collection"))) : null,
    ...items.map((b) => h("button", { type: "button", class: "shw-board", onclick: () => onOpen(b) }, mosaic(b), h("div", {}, h("b", {}, b.public ? null : icon("lock"), h("span", { text: b.name })), h("small", { text: `${b.count} ${b.count === 1 ? "post" : "posts"}${b.mine ? "" : ` · by ${b.owner.name}`}` })))));
}
async function collectionsView(env, root) {
  const { toast, store, ctxx } = env;
  const box = h("div", { class: "shw", style: "gap:22px" });
  const draw = async () => {
    box.replaceChildren(skeleton());
    let mine, pub;
    try { [mine, pub] = await Promise.all([api("/collections?scope=mine"), api("/collections?scope=public")]); } catch (e) { box.replaceChildren(errorBox(e, draw)); return; }
    const newBoard = () => openDialog({ title: "New collection", body: (() => { const n = h("input", { type: "text", class: "input", maxlength: "40", placeholder: "e.g. Logo ideas", "aria-label": "Name", id: "shw-bn" }); const c = h("input", { type: "checkbox", id: "shw-bp" });
      newBoard.n = n; newBoard.c = c; return h("div", { class: "shw-form" }, n, h("label", { class: "shw-check" }, c, h("span", { text: "Anyone can see this collection" }))); })(),
      actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", onClick: async () => { await send("/collections", { name: newBoard.n.value, public: newBoard.c.checked }); draw(); } }] });
    const open = (b) => openBoard(b.id);
    const wrap = h("div", { class: "shw", style: "gap:22px" },
      h("h2", { class: "shw-h2" }, "My collections", h("small", { text: `${mine.items.length} of ${mine.max}` })),
      await boardCards(mine.items, { onOpen: open, withNew: mine.items.length < mine.max, onNew: newBoard }),
      pub.items.length ? h("h2", { class: "shw-h2" }, "Explore collections", h("small", { text: "Shared by other members" })) : null,
      pub.items.length ? await boardCards(pub.items, { onOpen: open }) : null);
    box.replaceChildren(wrap);
  };
  const openBoard = async (id) => {
    box.replaceChildren(skeleton());
    let first;
    try { first = await api(`/collections/${id}`); } catch (e) { box.replaceChildren(errorBox(e, draw)); return; }
    const c = first.collection;
    const back = h("button", { type: "button", class: "shw-back", onclick: draw }, icon("left"), "Collections");
    const head = h("div", { class: "shw-bhead" }, h("h2", {}, c.public ? null : icon("lock"), h("span", { text: c.name })),
      c.mine ? h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
        h("button", { type: "button", class: "shw-btn small", text: c.public ? "Make private" : "Make public", onclick: async () => { try { await send(`/collections/${c.id}/edit`, { public: !c.public }); openBoard(c.id); } catch (e) { toast(msg(e)); } } }),
        h("button", { type: "button", class: "shw-btn small", text: "Rename", onclick: () => { const n = h("input", { type: "text", class: "input", maxlength: "40", value: c.name, "aria-label": "Name" });
          openDialog({ title: "Rename collection", body: n, actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { await send(`/collections/${c.id}/edit`, { name: n.value }); openBoard(c.id); } }] }); } }),
        h("button", { type: "button", class: "shw-btn small danger", text: "Delete", onclick: () => openDialog({ title: "Delete this collection?", body: h("p", { style: "margin:0;color:var(--text-2)", text: "The posts stay where they are. Only the collection goes away." }),
          actions: [{ label: "Keep it" }, { label: "Delete", kind: "primary", onClick: async () => { await send(`/collections/${c.id}/delete`, {}); draw(); } }] }) })) : h("span", { style: "color:var(--text-3)", text: `by ${c.owner.name}` }));
    const grid = feedGrid({ store, ctxx, emptyView: () => empty("Nothing here yet", c.mine ? "Tap the bookmark on any shot to save it here." : "This collection is empty."),
      fetchPage: async (cursor) => (cursor ? api(`/collections/${id}?cursor=${cursor}`) : first) });
    env.track(grid);
    box.replaceChildren(h("div", { class: "shw", style: "gap:16px" }, back, head, grid.el));
    env.setList(grid);
  };
  root.append(box);
  if (env.board) openBoard(env.board); else draw();
}

// ---------- the page ----------
export function mountShowcase(el, ctx) {
  const route = parseRoute(ctx);
  const toast = ctx.toast || (() => {});
  const go = (hash) => (ctx.go ? ctx.go(hash) : (location.hash = hash));
  const store = makeStore(toast);
  const TABS = [["popular", "Popular"], ["new", "New"], ["following", "Following"], ["collections", "Collections"], ["awards", "Awards"]];
  let tab = route.tab || (() => { try { return sessionStorage.getItem("shw-tab") || "popular"; } catch { return "popular"; } })();
  if (!TABS.some(([k]) => k === tab)) tab = "popular";
  const base = route.view === "feed" ? "#/showcase" : location.hash || "#/showcase";
  let grid = null, lightbox = null, composer = null, alive = true;
  const stops = [];
  let currentList = null;
  const root = h("div", { class: "shw" });
  const content = h("div", { class: "shw", "aria-live": "polite" });
  const ctxx = { store, toast, go, open: (id) => openPost(id) };
  const reloadFeed = () => { if (alive) draw(); };

  function openPost(id) {
    lightbox?.close();
    lightbox = openLightbox(id, { store, toast, go, me: ctx.me, ctx, getIds: () => (currentList ? currentList.ids() : []),
      onClose: () => { lightbox = null; try { history.replaceState(null, "", base); } catch { /* ignore */ } },
      onChanged: reloadFeed });
  }
  const share = () => openComposerDialog(ctx, { onDone: (id) => { toast("Posted. Nice work!"); draw(); openPost(id); } });
  const shareBtn = h("button", { type: "button", class: "shw-btn primary", onclick: share }, icon("plus"), "Share your work");

  const clear = () => { stops.splice(0).forEach((g) => g.stop?.()); grid = null; currentList = null; };
  const track = (g) => { stops.push(g); grid = g; currentList = g; };
  const makeGrid = (fetchPage, emptyView) => { const g = feedGrid({ fetchPage, store, ctxx, emptyView }); track(g); return g; };

  // a profile / tag / company page
  async function drawSpecial() {
    content.replaceChildren(skeleton());
    const back = h("a", { class: "shw-back", href: "#/showcase", onclick: (e) => { e.preventDefault(); go("#/showcase"); } }, icon("left"), "All shots");
    let header;
    try {
      if (route.view === "tag") header = h("div", { class: "shw-who" }, h("div", { class: "t" }, h("h1", { text: `#${route.tag}` }), h("span", { text: "Shots, updates and case studies with this tag." })));
      else {
        const w = route.view === "by" ? await api(`/who/member/${encodeURIComponent(route.xuid)}`) : await api(`/who/company/${route.id}`);
        let following = w.following, followers = w.followers;
        const fb = h("button", { type: "button", class: "shw-btn small" }); const fc = h("span", {});
        const paint = () => { fb.textContent = following ? "Following" : "Follow"; fb.setAttribute("aria-pressed", String(following)); fc.textContent = `${num(followers)} follower${followers === 1 ? "" : "s"}`; }; paint();
        fb.addEventListener("click", async () => { const was = following; following = !following; followers += following ? 1 : -1; paint();
          try { const r = await send("/follow", { kind: w.kind, target: w.kind === "company" ? String(w.id) : w.xuid, on: following }); followers = r.followers; paint(); } catch (e) { following = was; followers += following ? 1 : -1; paint(); toast(msg(e)); } });
        header = h("div", { class: "shw-who" }, avatar(w.name, "big"), h("div", { class: "t" }, h("h1", { text: w.name }), h("span", {}, `${w.posts} ${w.posts === 1 ? "post" : "posts"} · ${num(w.hearts)} hearts · `, fc), w.tagline ? h("span", { text: w.tagline }) : null),
          h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, w.me ? shareBtn : fb,
            w.kind === "company" ? h("a", { class: "shw-btn small", href: `#/c/${w.id}`, text: "View company" }) : w.talent ? h("a", { class: "shw-btn small", href: `#/talent/${encodeURIComponent(w.xuid)}`, text: "Talent profile" }) : null));
      }
    } catch (e) { content.replaceChildren(back, errorBox(e, drawSpecial)); return; }
    const q = route.view === "tag" ? `tag=${encodeURIComponent(route.tag)}` : route.view === "by" ? `by=${encodeURIComponent(route.xuid)}` : `company=${route.id}`;
    clear();
    const g = makeGrid((cursor) => api(`/feed?feed=new&${q}${cursor ? `&cursor=${cursor}` : ""}`), () => empty("Nothing here yet", route.view === "tag" ? "Be the first to share something with this tag." : "No posts yet."));
    content.replaceChildren(back, header, g.el);
  }

  async function draw() {
    if (!alive) return;
    clear();
    if (route.view !== "feed") return drawSpecial();
    if (tab === "awards") { content.replaceChildren(skeleton()); try { content.replaceChildren(await awardsView({ go, open: openPost })); } catch (e) { content.replaceChildren(errorBox(e, draw)); } return; }
    if (tab === "collections") { content.replaceChildren(); await collectionsView({ toast, store, ctxx, track, setList: (g) => { currentList = g; }, board: route.board }, content); return; }
    const feedEmpty = () => tab === "following"
      ? empty("Your feed is empty", "Follow people and companies whose work you like. Their new posts will show up here.", h("button", { type: "button", class: "shw-btn", text: "Find work to follow", onclick: () => select("popular") }))
      : tab === "popular" ? empty("Nothing popular yet this week", "Heart and save what you like and the best work rises to the top. See what's new in the meantime.", h("button", { type: "button", class: "shw-btn", text: "See new work", onclick: () => select("new") }))
      : empty("No posts yet", "Be the first to share something.", h("button", { type: "button", class: "shw-btn primary", text: "Share your work", onclick: share }));
    const g = makeGrid((cursor) => api(`/feed?feed=${tab}${cursor ? `&cursor=${cursor}` : ""}`), feedEmpty);
    content.replaceChildren(g.el);
    if (tab === "popular" || tab === "new") { const strip = await awardsStrip({ go, open: openPost }); if (strip && alive && grid === g) content.prepend(strip); }
  }

  const pills = h("div", { class: "shw-pills", role: "tablist", "aria-label": "Showcase" });
  const paintPills = () => pills.replaceChildren(...TABS.map(([k, name]) => h("button", { type: "button", role: "tab", class: "shw-pill", "aria-selected": String(tab === k), text: name, onclick: () => select(k) })));
  function select(k) { tab = k; try { sessionStorage.setItem("shw-tab", k); } catch { /* ignore */ } paintPills(); draw(); }

  if (route.view === "feed") {
    root.append(h("div", { class: "shw-head" }, h("div", {}, h("h1", { text: "Showcase" }), h("p", { text: "Great work from people and companies on GalaxySMP. Get inspired, save what you love, share your own." })), shareBtn), pills, content);
    paintPills();
  } else root.append(content);
  el.replaceChildren(root);
  draw().then(() => { if (alive && route.open) openPost(route.open); });

  return () => { alive = false; lightbox?.close(); clear(); composer?.(); document.querySelectorAll("dialog.shw-dlg").forEach((d) => d.remove()); };
}

// ---------- the Home strip ----------
export async function showcaseStrip(el, ctx) {
  const go = (hash) => (ctx?.go ? ctx.go(hash) : (location.hash = hash));
  let r;
  try { r = await api("/feed?feed=popular&limit=10"); if (!r.items.length) r = await api("/feed?feed=new&limit=10"); }
  catch { el.replaceChildren(); return; }
  if (!r.items.length) { el.replaceChildren(); return; }
  el.replaceChildren(h("div", { class: "shw" },
    h("div", { class: "shw-strip-head" }, h("a", { href: "#/showcase", text: "See all", onclick: (e) => { e.preventDefault(); go("#/showcase"); } })),
    h("div", { class: "shw-strip" }, ...r.items.map((p) => h("a", { class: "shw-mini", href: `#/showcase/${p.id}`, "aria-label": p.title, onclick: (e) => { e.preventDefault(); go(`#/showcase/${p.id}`); } },
      h("div", { class: "pic", style: p.cover ? null : `background:${grad(p.id)}` }, p.cover ? photo(p.cover, "") : h("span", { text: p.title })), h("span", { text: p.title }))))));
}

// ---------- staff: the reports queue ----------
export async function mountShowcaseAdmin(el, ctx) {
  const toast = ctx?.toast || (() => {});
  const box = h("div", { class: "shw", style: "gap:12px" });
  el.replaceChildren(box);
  const load = async () => {
    box.replaceChildren(skeleton());
    let r; try { r = await api("/admin/reports"); } catch (e) { box.replaceChildren(errorBox(e, load)); return; }
    if (!r.items.length) { box.replaceChildren(h("p", { class: "shw-empty", style: "margin:0", text: "No open reports. Nice and quiet." })); return; }
    box.replaceChildren(...r.items.map((it) => {
      const row = h("div", { class: "shw-rep" },
        h("div", { class: "pic", style: it.cover ? null : `background:${grad(it.id)}` }, it.cover ? photo(it.cover, "") : null),
        h("div", { class: "t" }, h("b", { text: it.title }), h("span", { style: "color:var(--text-3);font-size:.84rem", text: `${KIND_NAME[it.kind]} by ${it.author.name} · ${it.count} report${it.count === 1 ? "" : "s"}` }),
          it.caption ? h("span", { style: "font-size:.88rem;color:var(--text-2)", text: it.caption }) : null,
          h("ul", {}, ...it.reports.map((x) => h("li", {}, `${x.reason} (${x.by})${x.note ? `: ${x.note}` : ""}`)))),
        h("div", { class: "btns" },
          h("a", { class: "shw-btn small", href: `#/showcase/${it.id}`, text: "Open" }),
          h("button", { type: "button", class: "shw-btn small", text: "Keep", onclick: async () => { try { await send(`/admin/reports/${it.id}`, { action: "dismiss" }); toast("Reports cleared."); load(); } catch (e) { toast(msg(e)); } } }),
          h("button", { type: "button", class: "shw-btn small danger", text: "Remove post", onclick: () => removeDialog({ id: it.id }, async () => { toast("Post removed."); load(); }) })));
      return row;
    }));
  };
  await load();
}
