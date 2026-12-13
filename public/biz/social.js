// Galaxy Business social tools (the server is the only authority; this file only shows things and asks).
//   mountCollections(el, ctx)              followable lists of talent, companies and showcase posts
//   saveToCollection(item, ctx), collectButton(item, ctx)   "save to a collection" for any card
//   mountSimilar(el, { kind, id, ...ctx })  a horizontal "Similar to this" row
//   installQuickSwitch(ctx), openQuickSwitch(ctx)   Cmd/Ctrl+K palette (and a magnifier on phones)
//   mountTemplates(el, ctx), templatePicker(textarea, { kind, vars })   saved replies
//   mountContract(el, { gigId, ...ctx }), mountMyContracts(el, ctx)
//   mountTeamChat(el, { company, ...ctx })
//   mountWeeklyReport(el, { company, ...ctx })
//   mountExports(el, ctx), mountStreaks(el, ctx)
// ctx = { me, biz, toast, go(hash), company, reload }. Every mount returns an optional stop function.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { pickImage } from "/biz/images.js";

function ensureCss() {
  if (document.querySelector("link[data-so]")) return;
  document.head.append(h("link", { rel: "stylesheet", href: "/biz/social.css", "data-so": "1" }));
}
// replaceChildren that skips null / false (the plain one would write the word "null")
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const toastOf = (ctx) => ctx?.toast || (() => {});
const go = (ctx, href) => { if (!href) return; if (ctx?.go) ctx.go(href); else location.hash = href; };

// ---------- small helpers ----------
const ICONS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4",
  plus: "M12 5v14M5 12h14",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  bookmark: "M7 4h10v16l-5-4-5 4z",
  send: "M4 12 20 4l-6 16-3-7z",
  pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v7",
  reply: "M10 8 4 13l6 5M4 13h10a6 6 0 0 1 6 6",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
  copy: "M9 9h10v11H9zM5 15V4h10",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6 6 18",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4",
  flame: "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z",
  print: "M7 9V4h10v5M7 17H5v-6h14v6h-2M7 14h10v6H7z",
};
function icon(name, size = 18) {
  const s = h("span", { class: "so-ic", "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ""}"/></svg>`;
  return s;
}
const btn = (label, onclick, kind = "secondary", extra = {}) => h("button", { type: "button", class: `btn btn-${kind}`, onclick, ...extra }, label);
const iconBtn = (name, label, onclick, cls = "") => h("button", { type: "button", class: `so-iconbtn ${cls}`.trim(), "aria-label": label, title: label, onclick }, icon(name));
const empty = (text, ...kids) => h("div", { class: "so-empty" }, h("p", { text }), ...kids);
const failBox = (e, retry) => h("div", { class: "so-note bad" }, h("b", { text: "That didn't load." }), h("span", { text: e?.message || "Try again in a moment." }), retry ? btn("Try again", retry) : null);
const loading = (n = 3) => h("div", { class: "so-skel-wrap", "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: "so-skel" })));
const dollars = (cents) => (cents == null ? "n/a" : "$" + (Number(cents) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }));
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };
const niceDate = (iso) => { const d = new Date(String(iso).length <= 10 ? `${iso}T00:00:00Z` : iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: String(iso).length <= 10 ? "UTC" : undefined }); };
const initial = (n) => h("span", { class: "so-face", "aria-hidden": "true", text: String(n || "?").charAt(0).toUpperCase() });
const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: fine */ } };
const hue = (s) => { let x = 7; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
const gradient = (s) => `linear-gradient(135deg, hsl(${hue(s)} 78% 62%), hsl(${(hue(s) + 48) % 360} 80% 56%))`;
const KIND_LABEL = { talent: "Freelancer", company: "Company", post: "Showcase", project: "Project", gig: "Gig", list: "Collection" };
function img(url, alt = "") { return url ? h("img", { src: url, alt, loading: "lazy", decoding: "async" }) : null; }
// a picture-first card for a collected / similar / searched thing
function thumb(item, onclick) {
  const media = h("div", { class: "so-thumb-media", style: item.image ? "" : `background:${item.accent || gradient(item.title)}` },
    img(item.image, item.title), item.image ? null : h("span", { class: "so-thumb-letter", text: item.emoji || String(item.title || "?").charAt(0).toUpperCase() }));
  const card = h("a", { class: `so-thumb${item.unavailable ? " off" : ""}`, href: item.href || "#", onclick: (e) => { e.preventDefault(); onclick?.(item); } },
    media, h("div", { class: "so-thumb-body" }, h("b", { text: item.title }), h("small", { text: item.sub || KIND_LABEL[item.kind] || "" })));
  if (item.why?.length) card.querySelector(".so-thumb-body").append(h("span", { class: "so-why", text: item.why.slice(0, 2).join(" · ") }));
  return card;
}
function confirmDialog({ title, lines, confirm, kind = "primary", onConfirm }) {
  openDialog({ title, body: h("div", { class: "form" }, ...lines.map((t) => h("p", { class: "so-p", text: t }))), actions: [{ label: "Cancel" }, { label: confirm, kind, onClick: onConfirm }] });
}
function shell(el, cls) {
  ensureCss();
  const root = h("div", { class: `so ${cls}` });
  el.append(root);
  return root;
}

// =====================================================================================================================
// 1. COLLECTIONS
// =====================================================================================================================
function listCover(l) {
  if (l.cover) return h("div", { class: "so-cover" }, img(l.cover, ""));
  const pics = (l.previews || []).filter((p) => p.image).slice(0, 3);
  if (pics.length >= 2) return h("div", { class: "so-cover mosaic" }, ...pics.map((p) => img(p.image, "")));
  if (pics.length === 1) return h("div", { class: "so-cover" }, img(pics[0].image, ""));
  return h("div", { class: "so-cover gen", style: `background:${gradient(l.name)}` }, h("span", { text: String(l.name).slice(0, 2).toUpperCase() }));
}
function listCard(l, open) {
  return h("a", { class: "so-list", href: `#/collections/${l.id}`, onclick: (e) => { e.preventDefault(); open(l); } },
    listCover(l),
    h("div", { class: "so-list-body" },
      h("b", { text: l.name }),
      h("small", {}, l.isPublic ? `${l.itemCount} item${l.itemCount === 1 ? "" : "s"}` : [icon("lock", 13), ` Private · ${l.itemCount} item${l.itemCount === 1 ? "" : "s"}`]),
      l.owner && !l.mine ? h("small", { text: `by ${l.owner} · ${l.followers} follower${l.followers === 1 ? "" : "s"}` }) : l.isPublic ? h("small", { text: `${l.followers} follower${l.followers === 1 ? "" : "s"}` }) : null));
}
function listFormDialog(ctx, existing, done) {
  const name = h("input", { class: "input", id: "so-ln", maxlength: "60", value: existing?.name || "", placeholder: "Best builders", autocomplete: "off" });
  const desc = h("textarea", { class: "input", id: "so-ld", rows: "2", maxlength: "240", placeholder: "What belongs here? (optional)" }, existing?.description || "");
  const pub = h("input", { type: "checkbox", id: "so-lp" }); pub.checked = Boolean(existing?.isPublic);
  let cover = existing?.cover ? { url: existing.cover } : null, clear = false;
  const coverLine = h("div", { class: "so-coverpick" });
  const drawCover = () => fill(coverLine, cover ? h("img", { src: cover.url, alt: "" }) : h("span", { class: "so-coverempty", text: "Generated cover" }),
    btn(cover ? "Change picture" : "Use a picture", async () => { try { const p = await pickImage({ maxEdge: 1000 }); if (p) { cover = p; clear = false; drawCover(); } } catch (e) { toastOf(ctx)(e.message); } }),
    cover ? btn("Use generated", () => { cover = null; clear = true; drawCover(); }, "ghost") : null);
  drawCover();
  openDialog({
    title: existing ? "Edit collection" : "New collection",
    body: h("div", { class: "form" }, field("Name", name), field("Description", desc),
      h("label", { class: "so-check" }, pub, h("span", {}, h("b", { text: "Public" }), h("small", { text: "Anyone on Galaxy Business can see it and follow it. Private ones are only for you." }))),
      field("Cover", coverLine)),
    actions: [{ label: "Cancel" }, { label: existing ? "Save" : "Create", kind: "primary", onClick: async () => {
      const body = { name: name.value, description: desc.value, isPublic: pub.checked };
      if (cover?.id) body.coverImage = cover.id; else if (clear) body.coverImage = null;
      const r = await postJson(existing ? `/api/biz/lists/${existing.id}` : "/api/biz/lists", body);
      toastOf(ctx)(r.message || "Saved."); done?.(r.list);
    } }],
  });
}

export function mountCollections(el, ctx = {}) {
  const root = shell(el, "so-collections");
  let tab = "mine", data = null, feed = null, dead = false;
  const body = h("div", { class: "so-body" });
  const tabs = h("div", { class: "so-chips", role: "tablist" });
  root.append(h("header", { class: "so-head" }, h("div", {}, h("h2", { class: "so-title", text: "Collections" }), h("p", { class: "so-sub", text: "Save people, companies and showcase posts into lists. Share the good ones." })),
    btn([icon("plus", 16), " New collection"], () => listFormDialog(ctx, null, (l) => openList(l.id)), "primary")), tabs, body);
  async function load() {
    fill(body, loading());
    try { [data, feed] = await Promise.all([getJson("/api/biz/lists"), getJson("/api/biz/lists/feed").catch(() => null)]); } catch (e) { if (!dead) fill(body, failBox(e, load)); return; }
    if (!dead) draw();
  }
  function draw() {
    fill(tabs, ...[["mine", `Mine (${data.mine.length})`], ["following", `Following (${data.following.length})`], ["discover", "Discover"]].map(([k, label]) =>
      h("button", { type: "button", role: "tab", class: `so-chip${tab === k ? " on" : ""}`, "aria-selected": String(tab === k), onclick: () => { tab = k; draw(); } }, label)));
    const rows = data[tab];
    const feedBox = tab === "following" && feed?.items?.length ? h("section", { class: "so-feed" },
      h("h3", { class: "so-h3" }, "New in collections you follow", feed.unread ? h("span", { class: "so-badge", text: String(feed.unread) }) : null),
      h("div", { class: "so-row" }, ...feed.items.slice(0, 12).map((i) => h("div", { class: "so-feed-item" }, thumb(i, (x) => go(ctx, x.href)), h("small", { class: "so-feed-from", text: `in ${i.listName}` })))),
      feed.unread ? btn("Mark as seen", async () => { await postJson("/api/biz/lists/feed/seen").catch(() => {}); load(); }, "ghost") : null) : null;
    const emptyText = tab === "mine" ? "You haven't made a collection yet." : tab === "following" ? "You aren't following any collections yet. Find some under Discover." : "No public collections to show yet.";
    fill(body, feedBox, rows.length ? h("div", { class: "so-lists" }, ...rows.map((l) => listCard({ ...l, mine: tab === "mine" }, (x) => openList(x.id)))) : empty(emptyText, tab === "mine" ? btn("Make your first collection", () => listFormDialog(ctx, null, (l) => openList(l.id)), "primary") : null));
  }
  async function openList(id) {
    fill(body, loading());
    tabs.hidden = true;
    let d;
    try { d = await getJson(`/api/biz/lists/${id}`); } catch (e) { tabs.hidden = false; fill(body, failBox(e, load)); return; }
    drawList(d);
  }
  function drawList(d) {
    const l = d.list;
    const act = async (path, payload, msg) => { try { const r = await postJson(path, payload); toastOf(ctx)(r.message || msg || "Done."); return r; } catch (e) { toastOf(ctx)(e.message); return null; } };
    const follow = l.mine ? null : btn(l.following ? "Following" : "Follow", async () => { const r = await act(`/api/biz/lists/${l.id}/follow`, { on: !l.following }); if (r) openList(l.id); }, l.following ? "secondary" : "primary");
    const manage = l.mine ? h("div", { class: "so-actions" },
      btn("Edit", () => listFormDialog(ctx, l, () => openList(l.id))),
      btn("Delete", () => confirmDialog({ title: "Delete this collection?", lines: [`"${l.name}" and its ${l.itemCount} item${l.itemCount === 1 ? "" : "s"} will be removed for good.`, l.followers ? `${l.followers} follower${l.followers === 1 ? "" : "s"} will lose it.` : "Nothing you collected is deleted, only this list."], confirm: "Delete", kind: "danger", onClick: async () => { await postJson(`/api/biz/lists/${l.id}/delete`); toastOf(ctx)("Collection deleted."); tabs.hidden = false; load(); } }), "ghost")) : null;
    fill(body, 
      h("button", { type: "button", class: "so-back", onclick: () => { tabs.hidden = false; load(); } }, icon("back", 16), " All collections"),
      h("header", { class: "so-listhead" }, listCover({ ...l, previews: d.items.slice(0, 3) }),
        h("div", { class: "so-listhead-body" }, h("h2", { class: "so-title", text: l.name }), l.description ? h("p", { class: "so-sub", text: l.description }) : null,
          h("p", { class: "so-meta" }, l.isPublic ? "Public" : [icon("lock", 13), " Private"], ` · ${l.itemCount} items · ${l.followers} follower${l.followers === 1 ? "" : "s"} · by ${l.owner}`), h("div", { class: "so-actions" }, follow, manage))),
      d.items.length ? h("div", { class: "so-grid" }, ...d.items.map((it) => h("div", { class: "so-griditem" }, thumb(it, (x) => !x.unavailable && go(ctx, x.href)),
        it.note ? h("small", { class: "so-note-text", text: it.note }) : null,
        l.mine ? iconBtn("close", "Remove from collection", async () => { const r = await act(`/api/biz/lists/${l.id}/items/remove`, { kind: it.kind, ref: it.ref }); if (r) openList(l.id); }, "so-remove") : null)))
        : empty(l.mine ? "Nothing here yet. Use the save button on a company, freelancer or showcase post to add it." : "This collection is empty."));
  }
  load();
  return () => { dead = true; };
}

// "Save to a collection" for anything with a kind (talent / company / post) and a ref (xuid / id)
export async function saveToCollection(item, ctx = {}) {
  ensureCss();
  const box = h("div", { class: "so-saveto" }, loading(2));
  const make = h("div", { class: "so-saveto-new" });
  const dlg = openDialog({ title: "Save to a collection", body: h("div", { class: "form" }, box, make), actions: [{ label: "Done" }] });
  async function draw() {
    let r;
    try { r = await getJson(`/api/biz/lists/containing?kind=${encodeURIComponent(item.kind)}&ref=${encodeURIComponent(item.ref)}`); } catch (e) { fill(box, failBox(e, draw)); return; }
    fill(box, ...(r.lists.length ? r.lists.map((l) => h("label", { class: "so-check row" },
      (() => { const c = h("input", { type: "checkbox" }); c.checked = l.has; c.addEventListener("change", async () => {
        c.disabled = true;
        try { await postJson(`/api/biz/lists/${l.id}/${c.checked ? "items" : "items/remove"}`, { kind: item.kind, ref: String(item.ref) }); toastOf(ctx)(c.checked ? `Saved to ${l.name}.` : `Removed from ${l.name}.`); }
        catch (e) { c.checked = !c.checked; toastOf(ctx)(e.message); } finally { c.disabled = false; } }); return c; })(),
      h("span", {}, h("b", { text: l.name }), h("small", { text: `${l.itemCount} items` })))) : [h("p", { class: "so-p", text: "You don't have a collection yet. Make one below." })]));
    const name = h("input", { class: "input", maxlength: "60", placeholder: "New collection name", "aria-label": "New collection name" });
    fill(make, h("div", { class: "so-inline" }, name, btn("Create and save", async () => {
      try { const c = await postJson("/api/biz/lists", { name: name.value, isPublic: false }); await postJson(`/api/biz/lists/${c.list.id}/items`, { kind: item.kind, ref: String(item.ref) }); toastOf(ctx)(`Saved to ${c.list.name}.`); draw(); }
      catch (e) { toastOf(ctx)(e.message); } }, "primary")));
  }
  draw();
  return dlg;
}
export function collectButton(item, ctx = {}) {
  ensureCss();
  return iconBtn("bookmark", "Save to a collection", (e) => { e.preventDefault(); e.stopPropagation(); saveToCollection(item, ctx); }, "so-collect");
}

// =====================================================================================================================
// 2. SIMILAR TO THIS
// =====================================================================================================================
export function mountSimilar(el, ctx = {}) {
  ensureCss();
  const root = h("section", { class: "so so-similar" });
  el.append(root);
  let dead = false;
  const title = ctx.title || "Similar to this";
  root.append(h("h3", { class: "so-h3", text: title }), loading(1));
  (async () => {
    let r;
    try { r = await getJson(`/api/biz/similar?kind=${encodeURIComponent(ctx.kind)}&id=${encodeURIComponent(ctx.id)}`); }
    catch (e) { if (!dead) { if (ctx.hideWhenEmpty) root.remove(); else fill(root, h("h3", { class: "so-h3", text: title }), h("p", { class: "so-soft", text: "We couldn't load suggestions right now." })); } return; }
    if (dead) return;
    if (!r.items.length) {
      if (ctx.hideWhenEmpty) { root.remove(); return; }
      const why = { not_found: "We can't find this one any more.", no_details: "Add a few skills, tags or a category and we'll find matches.", unavailable: "Suggestions aren't ready yet.", no_matches: "Nothing similar yet. Check back as more people join." }[r.reason] || "Nothing similar yet.";
      fill(root, h("h3", { class: "so-h3", text: title }), h("p", { class: "so-soft", text: why }));
      return;
    }
    fill(root, h("h3", { class: "so-h3", text: title }), h("div", { class: "so-row", role: "list" }, ...r.items.map((i) => h("div", { class: "so-rowitem", role: "listitem" }, thumb(i, (x) => go(ctx, x.href))))));
  })();
  return () => { dead = true; };
}

// =====================================================================================================================
// 3. QUICK SWITCH
// =====================================================================================================================
const DEFAULT_PAGES = [["Home", "#/"], ["Companies", "#/companies"], ["Talent", "#/talent"], ["Projects", "#/projects"], ["Showcase", "#/showcase"], ["Collections", "#/collections"], ["Contracts", "#/contracts"], ["Inbox", "#/inbox"]];
const RECENT_KEY = "biz.quick.recent";
const recents = () => { try { const v = JSON.parse(safeGet(RECENT_KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 6) : []; } catch { return []; } };
const rememberQuery = (q) => { const t = String(q || "").trim(); if (t.length < 2) return; safeSet(RECENT_KEY, JSON.stringify([t, ...recents().filter((x) => x !== t)].slice(0, 6))); };
function marked(text, q) {
  const s = String(text ?? ""), i = q ? s.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return [document.createTextNode(s)];
  return [document.createTextNode(s.slice(0, i)), h("mark", { text: s.slice(i, i + q.length) }), document.createTextNode(s.slice(i + q.length))];
}
let quick = null;   // the open palette, if any
export function openQuickSwitch(ctx = {}) {
  ensureCss();
  if (quick) { quick.input.focus(); return; }
  const pages = (ctx.pages || DEFAULT_PAGES.map(([title, href]) => ({ title, href })));
  const input = h("input", { class: "so-q-input", type: "search", placeholder: "Search companies, people, projects and pages", "aria-label": "Search", autocomplete: "off", spellcheck: "false", role: "combobox", "aria-expanded": "true", "aria-controls": "so-q-list" });
  const list = h("div", { class: "so-q-list", id: "so-q-list", role: "listbox" });
  const overlay = h("div", { class: "so-q", role: "dialog", "aria-modal": "true", "aria-label": "Quick switch" },
    h("div", { class: "so-q-box" }, h("div", { class: "so-q-bar" }, icon("search", 18), input, h("kbd", { class: "so-kbd", text: "Esc" })), list,
      h("div", { class: "so-q-foot" }, h("span", {}, h("kbd", { class: "so-kbd", text: "↑" }), h("kbd", { class: "so-kbd", text: "↓" }), " move"), h("span", {}, h("kbd", { class: "so-kbd", text: "Enter" }), " open"))));
  const opener = document.activeElement;
  let items = [], idx = 0, timer = null, seq = 0, serverData = null;
  const close = () => { clearTimeout(timer); overlay.remove(); document.removeEventListener("keydown", onKey, true); quick = null; try { opener?.focus?.(); } catch { /* gone */ } };
  const choose = (it) => { if (!it) return; rememberQuery(input.value); close(); if (it.run) it.run(); else go(ctx, it.href); };
  const select = (n) => { idx = Math.max(0, Math.min(items.length - 1, n)); list.querySelectorAll(".so-q-item").forEach((x, i) => { x.classList.toggle("on", i === idx); x.setAttribute("aria-selected", String(i === idx)); if (i === idx) x.scrollIntoView({ block: "nearest" }); }); };
  function render(q) {
    const ql = q.toLowerCase();
    const pageHits = pages.filter((p) => !ql || p.title.toLowerCase().includes(ql)).slice(0, 6).map((p) => ({ title: p.title, sub: "Page", href: p.href, kind: "page" }));
    const sections = [];
    if (!q) {
      const rs = recents();
      if (rs.length) sections.push(["Recent searches", rs.map((t) => ({ title: t, sub: "Search again", kind: "recent", run: () => { openQuickSwitch(ctx); const x = quick; x.input.value = t; x.input.dispatchEvent(new Event("input")); } }))]);
      if (serverData?.mine?.length) sections.push(["Your recent", serverData.mine]);
      sections.push(["Pages", pageHits]);
    } else {
      if (serverData && serverData.q === q) {
        if (serverData.mine.length) sections.push(["Yours", serverData.mine]);
        if (serverData.companies.length) sections.push(["Companies", serverData.companies]);
        if (serverData.talent.length) sections.push(["People", serverData.talent]);
        if (serverData.projects.length) sections.push(["Projects", serverData.projects]);
      }
      if (pageHits.length) sections.push(["Pages", pageHits]);
    }
    items = []; fill(list, );
    for (const [name, rows] of sections) {
      if (!rows.length) continue;
      list.append(h("div", { class: "so-q-sec", text: name }));
      for (const r of rows) {
        const i = items.length; items.push(r);
        list.append(h("div", { class: "so-q-item", role: "option", "aria-selected": "false", onclick: () => choose(r), onmousemove: () => select(i) },
          r.image ? h("span", { class: "so-q-thumb" }, img(r.image, "")) : h("span", { class: "so-q-thumb gen", style: `background:${gradient(r.title)}`, text: r.emoji || String(r.title).charAt(0).toUpperCase() }),
          h("span", { class: "so-q-text" }, h("b", {}, ...marked(r.title, q)), h("small", { text: r.sub || KIND_LABEL[r.kind] || "" }))));
      }
    }
    if (!items.length) list.append(h("div", { class: "so-q-none", text: q.length < 2 ? "Type at least two letters." : serverData && serverData.q === q ? `Nothing matches "${q}".` : "Searching…" }));
    select(0);
  }
  async function search() {
    const q = input.value.replace(/\s+/g, " ").trim().slice(0, 60), mine = ++seq;
    render(q);
    try {
      const r = await getJson(`/api/biz/quick?q=${encodeURIComponent(q)}`);
      if (mine !== seq || !quick) return;
      serverData = r; render(q);
    } catch (e) { if (mine === seq && quick) { list.querySelector(".so-q-none")?.replaceWith(h("div", { class: "so-q-none", text: e.message || "Search isn't available right now." })); } }
  }
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); select(idx + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); select(idx - 1); }
    else if (e.key === "Enter") { e.preventDefault(); choose(items[idx]); }
    else if (e.key === "Tab") { e.preventDefault(); input.focus(); }
  }
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, input.value.trim() ? 180 : 0); render(input.value.replace(/\s+/g, " ").trim()); });
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", onKey, true);
  document.body.append(overlay);
  quick = { input, close };
  render(""); search(); input.focus();
}
// attaches Cmd/Ctrl+K and (on phones) a magnifier button. Returns a function that removes both.
export function installQuickSwitch(ctx = {}) {
  ensureCss();
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === "k") { e.preventDefault(); quick ? quick.close() : openQuickSwitch(ctx); } };
  document.addEventListener("keydown", onKey);
  const fab = h("button", { type: "button", class: "so-fab", "aria-label": "Search", onclick: () => openQuickSwitch(ctx) }, icon("search", 22));
  document.body.append(fab);
  return () => { document.removeEventListener("keydown", onKey); fab.remove(); quick?.close(); };
}

// =====================================================================================================================
// 4. SAVED REPLIES & TEMPLATES
// =====================================================================================================================
const T_KINDS = [["proposal", "Proposal"], ["message", "Message"], ["quote", "Quote"], ["invoice", "Invoice"]];
const T_VARS = ["name", "company", "budget", "me", "date", "title", "price", "deadline"];
const renderTpl = (body, vars = {}) => String(body ?? "").replace(/\{([a-z]{2,12})\}/g, (m, k) => (T_VARS.includes(k) && vars[k] !== undefined && vars[k] !== null && String(vars[k]) !== "" ? String(vars[k]) : m));
function insertAtCursor(ta, text) {
  const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
  const p = s + text.length; ta.setSelectionRange?.(p, p); ta.focus();
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
function templateDialog(ctx, existing, kind, done, seedText = "") {
  const name = h("input", { class: "input", id: "so-tn", maxlength: "40", value: existing?.name || "", placeholder: "Friendly intro" });
  const k = h("select", { class: "input", id: "so-tk" }, ...T_KINDS.map(([v, l]) => h("option", { value: v, text: l, selected: v === (existing?.kind || kind || "message") })));
  const body = h("textarea", { class: "input", id: "so-tb", rows: "6", maxlength: "1000", placeholder: "Hi {name}, thanks for reaching out about {company}…" }, existing?.body || seedText);
  const count = h("small", { class: "so-count" });
  const upd = () => { count.textContent = `${body.value.length} / 1000`; }; body.addEventListener("input", upd); upd();
  const chips = h("div", { class: "so-chips small" }, ...T_VARS.map((v) => h("button", { type: "button", class: "so-chip", onclick: () => insertAtCursor(body, `{${v}}`), text: `{${v}}` })));
  openDialog({
    title: existing ? "Edit saved reply" : "New saved reply",
    body: h("div", { class: "form" }, field("Name", name), field("For", k), field("Text", body), count, h("p", { class: "so-fine", text: "Tap a variable to add it. {name} and the rest are filled in when you use the reply; any left over stay as they are so you can type them in." }), chips),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { const r = await postJson("/api/biz/templates", { id: existing?.id, kind: k.value, name: name.value, body: body.value }); toastOf(ctx)(r.message || "Saved."); done?.(r.template); } }],
  });
}
export function mountTemplates(el, ctx = {}) {
  const root = shell(el, "so-templates");
  let filter = "all", rows = [], dead = false;
  const chips = h("div", { class: "so-chips" }), box = h("div", { class: "so-body" });
  root.append(h("header", { class: "so-head" }, h("div", {}, h("h2", { class: "so-title", text: "Saved replies" }), h("p", { class: "so-sub", text: "Reusable text for proposals, messages, quotes and invoices. Up to 50, 1,000 characters each." })), btn([icon("plus", 16), " New reply"], () => templateDialog(ctx, null, filter === "all" ? null : filter, load), "primary")), chips, box);
  async function load() {
    fill(box, loading(2));
    try { rows = (await getJson("/api/biz/templates")).templates; } catch (e) { if (!dead) fill(box, failBox(e, load)); return; }
    if (!dead) draw();
  }
  function draw() {
    fill(chips, ...[["all", "All"], ...T_KINDS].map(([v, l]) => h("button", { type: "button", class: `so-chip${filter === v ? " on" : ""}`, onclick: () => { filter = v; draw(); } }, l)));
    const shown = rows.filter((r) => filter === "all" || r.kind === filter);
    fill(box, shown.length ? h("div", { class: "so-tpls" }, ...shown.map((t) => h("article", { class: "so-tpl" },
      h("div", { class: "so-tpl-head" }, h("b", { text: t.name }), h("span", { class: "so-tag", text: T_KINDS.find((x) => x[0] === t.kind)?.[1] || t.kind })),
      h("p", { class: "so-tpl-body", text: t.body }),
      h("div", { class: "so-actions" }, btn("Edit", () => templateDialog(ctx, t, null, load)), btn("Delete", () => confirmDialog({ title: "Delete this reply?", lines: [`"${t.name}" will be removed.`], confirm: "Delete", kind: "danger", onClick: async () => { await postJson(`/api/biz/templates/${t.id}/delete`); toastOf(ctx)("Deleted."); load(); } }), "ghost")))))
      : empty(filter === "all" ? "No saved replies yet. Save the messages you type often." : "No saved replies for this yet."));
  }
  load();
  return () => { dead = true; };
}
// A small "Saved replies" button other screens put next to a text box. Choosing a reply fills in the variables and drops it in at the cursor.
export function templatePicker(textarea, { kind = "message", vars = {}, toast } = {}) {
  ensureCss();
  const say = toast || (() => {});
  return h("button", { type: "button", class: "so-picker", onclick: async () => {
    const box = h("div", { class: "so-picklist" }, loading(2));
    const dlg = openDialog({ title: "Saved replies", body: box, actions: [{ label: "Close" }] });
    let rows;
    try { rows = (await getJson(`/api/biz/templates?kind=${encodeURIComponent(kind)}`)).templates; } catch (e) { fill(box, failBox(e)); return; }
    const saveCurrent = textarea.value.trim() ? btn("Save what I typed as a reply", () => { dlg.close(); templateDialog({ toast: say }, null, kind, null, textarea.value.slice(0, 1000)); }) : null;
    fill(box, ...(rows.length ? rows.map((t) => h("button", { type: "button", class: "so-pick", onclick: () => { insertAtCursor(textarea, renderTpl(t.body, vars)); dlg.close(); } }, h("b", { text: t.name }), h("small", { text: renderTpl(t.body, vars).slice(0, 120) }))) : [h("p", { class: "so-soft", text: `You don't have a ${kind} reply yet.` })]), saveCurrent);
  } }, icon("bookmark", 16), " Saved replies");
}

// =====================================================================================================================
// 5. CONTRACTS
// =====================================================================================================================
const toCents = (v) => { const n = Number(String(v).replace(/[$,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
function contractForm(ctx, gigId, base, version, done) {
  const scope = h("textarea", { class: "input", id: "so-cs", rows: "3", maxlength: "800", placeholder: "What exactly will be done?" }, base?.scope || "");
  const deliv = h("textarea", { class: "input", id: "so-cd", rows: "3", maxlength: "800", placeholder: "What will be handed over, and in what form?" }, base?.deliverables || "");
  const price = h("input", { class: "input", id: "so-cp", inputmode: "decimal", value: base ? String(base.priceCents / 100) : "", placeholder: "50" });
  const dead = h("input", { class: "input", id: "so-cdl", type: "date", value: base?.deadline || "" });
  const rev = h("input", { class: "input", id: "so-cr", type: "number", min: "0", max: "20", value: String(base?.revisions ?? 1) });
  const terms = h("textarea", { class: "input", id: "so-ct", rows: "4", maxlength: "1500", placeholder: "Anything else you agree on (optional)" }, base?.terms || "");
  const count = h("small", { class: "so-count" }); const upd = () => { count.textContent = `${terms.value.length} / 1,500`; }; terms.addEventListener("input", upd); upd();
  openDialog({
    title: version ? `Propose changes (version ${version + 1})` : "Write the contract",
    body: h("div", { class: "form" },
      h("p", { class: "so-fine", text: version ? "This makes a new version. The old one stays as it was, and you both sign the new one." : "Keep it short and clear. Both of you must sign before work starts." }),
      field("Scope of work", scope), field("Deliverables", deliv), field("Price ($)", price), field("Deadline", dead), field("Revisions included", rev), field("Extra terms", terms), count),
    actions: [{ label: "Cancel" }, { label: version ? "Send new version" : "Create contract", kind: "primary", onClick: async () => {
      const cents = toCents(price.value);
      if (!Number.isFinite(cents)) throw new Error("Price: enter a number like 50 or 49.99.");
      const r = await postJson(`/api/biz/contracts/gig/${gigId}`, { scope: scope.value, deliverables: deliv.value, priceCents: cents, deadline: dead.value || null, revisions: Number(rev.value), terms: terms.value, basedOn: version || undefined });
      toastOf(ctx)(r.message || "Sent."); done?.();
    } }],
  });
}
function signDialog(ctx, c, done) {
  const typed = h("input", { class: "input", id: "so-sn", autocomplete: "off", placeholder: ctx.me?.username || "Your name", "aria-label": "Type your name to sign" });
  const v = c.current;
  openDialog({
    title: `Sign version ${c.currentVersion}`,
    body: h("div", { class: "form" },
      h("p", { class: "so-p", text: `You agree to this work agreement with ${c.side === "client" ? c.freelancer.name : c.client.name}: ${dollars(v.priceCents)}${v.deadline ? `, due ${niceDate(v.deadline)}` : ""}, ${v.revisions} revision${v.revisions === 1 ? "" : "s"}.` }),
      h("p", { class: "so-fine", text: "Once you both sign, this version can't be changed. A change needs a new version that you both sign again. Signing doesn't move any money." }),
      field("Type your name to sign", typed)),
    actions: [{ label: "Cancel" }, { label: "Sign", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/contracts/${c.id}/accept`, { version: c.currentVersion, typedName: typed.value }); toastOf(ctx)(r.message); done?.(); } }],
  });
}
function contractDoc(c) {
  const v = c.current;
  const row = (k, val) => h("div", { class: "so-doc-row" }, h("small", { text: k }), h("div", { class: "so-doc-val", text: val }));
  return h("div", { class: "so-doc" }, row("Scope of work", v.scope), row("Deliverables", v.deliverables), h("div", { class: "so-doc-grid" }, row("Price", dollars(v.priceCents)), row("Deadline", v.deadline ? niceDate(v.deadline) : "Not set"), row("Revisions", String(v.revisions))), v.terms ? row("Extra terms", v.terms) : null);
}
function signatures(c) {
  const cur = c.accepts.filter((a) => a.version === c.currentVersion);
  const who = (p) => cur.find((a) => a.name === p.name);
  const line = (p, role) => { const a = who(p); return h("div", { class: "so-sign" }, initial(p.name), h("div", {}, h("b", { text: `${p.name} (${role})` }), h("small", { text: a ? `Signed ${niceDate(a.at)} as "${a.typedName}"` : "Hasn't signed yet" })), h("span", { class: `so-chip-s${a ? " ok" : ""}`, text: a ? "Signed" : "Waiting" })); };
  return h("div", { class: "so-signs" }, line(c.client, "client"), line(c.freelancer, "freelancer"));
}
export function mountContract(el, ctx = {}) {
  const root = shell(el, "so-contract");
  let dead = false;
  const gigId = Number(ctx.gigId);
  async function load() {
    fill(root, loading(2));
    let r;
    try { r = await getJson(`/api/biz/contracts/gig/${gigId}`); } catch (e) { if (!dead) fill(root, failBox(e, load)); return; }
    if (dead) return;
    const c = r.contract;
    if (!c) {
      fill(root, h("div", { class: "so-note" }, h("b", { text: "No written agreement yet" }), h("span", { text: "A short contract keeps scope, price, deadline and revisions clear for both of you." }),
        r.canPropose ? btn("Write a contract", () => contractForm(ctx, gigId, null, 0, load), "primary") : h("small", { text: "This gig has already moved on, so a contract can't be started." })));
      return;
    }
    const signed = c.status === "signed";
    fill(root, 
      h("header", { class: "so-head" }, h("div", {}, h("h3", { class: "so-h3", text: `Contract · version ${c.currentVersion}` }), h("p", { class: "so-sub", text: signed ? `Signed by both on ${niceDate(c.signedAt)}. It can't be edited.` : c.iAccepted ? "You signed. Waiting for the other person." : c.otherAccepted ? "The other person signed. It's your turn." : "Read it, then sign if you agree." })),
        h("span", { class: `so-status ${signed ? "ok" : "wait"}`, text: signed ? "Signed" : "Waiting for signatures" })),
      contractDoc(c), signatures(c),
      h("div", { class: "so-actions" },
        !c.iAccepted ? btn("Read and sign", () => signDialog({ ...ctx }, c, load), "primary") : null,
        r.canPropose ? btn(signed ? "Propose a change" : "Change the terms", () => contractForm(ctx, gigId, c.current, c.currentVersion, load)) : null,
        h("a", { class: "btn btn-ghost", href: `/api/biz/contracts/${c.id}/print`, target: "_blank", rel: "noopener" }, icon("print", 16), " Print"),
        c.versions.length > 1 ? btn(`History (${c.versions.length})`, () => historyDialog(c), "ghost") : null),
      h("p", { class: "so-fine", text: "Signing doesn't move money. Payments follow the gig's own milestones." }));
  }
  load();
  return () => { dead = true; };
}
function historyDialog(c) {
  openDialog({ title: "Contract history", body: h("div", { class: "so-history" }, ...c.versions.map((v) => {
    const sigs = c.accepts.filter((a) => a.version === v.version);
    return h("div", { class: "so-hist" }, h("b", { text: `Version ${v.version}${v.version === c.currentVersion ? " (current)" : ""}` }), h("small", { text: `Written by ${v.by} on ${niceDate(v.at)}` }),
      h("p", { class: "so-p", text: `${dollars(v.priceCents)} · ${v.deadline ? `due ${niceDate(v.deadline)}` : "no deadline"} · ${v.revisions} revision${v.revisions === 1 ? "" : "s"}` }), h("p", { class: "so-fine", text: v.scope }),
      h("small", { text: sigs.length ? `Signed by ${sigs.map((s) => s.name).join(" and ")}` : "Not signed" }));
  })), actions: [{ label: "Close" }] });
}
export function mountMyContracts(el, ctx = {}) {
  const root = shell(el, "so-contracts");
  let dead = false;
  root.append(h("header", { class: "so-head" }, h("div", {}, h("h2", { class: "so-title", text: "Contracts" }), h("p", { class: "so-sub", text: "Agreements for your gigs." }))));
  const body = h("div", { class: "so-body" }); root.append(body);
  (async function load() {
    fill(body, loading(2));
    let r;
    try { r = await getJson("/api/biz/contracts"); } catch (e) { if (!dead) fill(body, failBox(e, load)); return; }
    if (dead) return;
    fill(body, r.contracts.length ? h("div", { class: "so-clist" }, ...r.contracts.map((c) => {
      const slot = h("div", { class: "so-cslot", hidden: true });
      let stop = null, shown = false;
      const head = h("button", { type: "button", class: "so-crow", "aria-expanded": "false", onclick: () => { shown = !shown; slot.hidden = !shown; head.setAttribute("aria-expanded", String(shown)); if (shown && !slot.firstChild) mountContract(slot, { ...ctx, gigId: c.gigId }); } },
        h("span", { class: "so-crow-main" }, h("b", { text: c.gigTitle }), h("small", { text: `with ${c.other} · ${dollars(c.priceCents)}${c.deadline ? ` · due ${niceDate(c.deadline)}` : ""}` })),
        h("span", { class: `so-status ${c.status === "signed" ? "ok" : "wait"}`, text: c.status === "signed" ? "Signed" : `Version ${c.version}: ${c.accepted}/2 signed` }));
      return h("article", { class: "so-ccard" }, head, slot);
    })) : empty("No contracts yet. Open a gig and tap \"Write a contract\"."));
  })();
  return () => { dead = true; };
}

// =====================================================================================================================
// 6. COMPANY TEAM CHAT
// =====================================================================================================================
const EMOJI = ["👍", "❤️", "😂", "🎉", "👀", "✅"];
function withMentions(text, names) {
  const out = [], lower = text.toLowerCase(), pool = [...new Set(names)].sort((a, b) => b.length - a.length);
  let i = 0, last = 0;
  while (i < text.length) {
    if (text[i] === "@" && (i === 0 || !/[\p{L}\p{N}_]/u.test(text[i - 1]))) {
      const hit = pool.find((n) => lower.startsWith(`@${n.toLowerCase()}`, i) && !/[\p{L}\p{N}_]/u.test(text[i + n.length + 1] || " "));
      if (hit) { if (i > last) out.push(document.createTextNode(text.slice(last, i))); out.push(h("span", { class: "so-mention", text: text.slice(i, i + hit.length + 1) })); i += hit.length + 1; last = i; continue; }
    }
    i++;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}
export function mountTeamChat(el, ctx = {}) {
  const root = shell(el, "so-chat");
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  const api = (p) => `/api/biz/chat/${cid}${p}`;
  let home = null, chan = null, thread = null, msgs = [], dead = false, timer = null, busy = false, lastRead = 0, sig = "", comp = null, compKey = "";
  const names = () => (home?.team || []).map((t) => t.name);
  const side = h("nav", { class: "so-chat-side", "aria-label": "Channels" }), main = h("div", { class: "so-chat-main" });
  main.append(loading(3));
  root.append(side, main);

  async function loadHome() {
    try { home = await getJson(api("")); } catch (e) { if (!dead) { fill(root, failBox(e, () => { fill(root, side, main); loadHome(); })); } return; }
    if (dead) return;
    if (!chan || !home.channels.some((c) => c.id === chan.id)) chan = home.channels[0];
    drawSide(); if (!thread) await loadMessages(true);
  }
  function drawSide() {
    fill(side, h("div", { class: "so-side-head" }, h("b", { text: "Channels" }), home.me.canManage ? iconBtn("plus", "New channel", newChannel) : null),
      ...home.channels.map((c) => h("button", { type: "button", class: `so-chan${chan?.id === c.id ? " on" : ""}`, onclick: () => { chan = c; thread = null; drawSide(); loadMessages(true); } },
        h("span", { class: "so-chan-name", text: `# ${c.name}` }), c.muted ? h("span", { class: "so-muted", title: "Muted", text: "muted" }) : c.unread ? h("span", { class: "so-badge", text: String(Math.min(99, c.unread)) }) : null)));
  }
  async function loadMessages(scroll) {
    if (!chan || busy) return;
    busy = true;
    let r;
    try { r = await getJson(api(`/channels/${chan.id}/messages${thread ? `?thread=${thread.id}` : ""}`)); } catch (e) { busy = false; if (!dead && !msgs.length) fill(main, failBox(e, () => loadMessages(true))); return; }
    busy = false;
    if (dead) return;
    const next = JSON.stringify([r.messages, r.muted, thread?.id || 0, chan.id]);
    msgs = r.messages; lastRead = r.lastRead; chan = { ...chan, muted: r.muted };
    if (scroll || next !== sig) { sig = next; drawMain(scroll); }
    if (!thread && r.last > (r.lastRead || 0)) { postJson(api(`/channels/${chan.id}/read`), { lastId: r.last }).then(() => { const c = home.channels.find((x) => x.id === chan.id); if (c && c.unread) { c.unread = 0; drawSide(); } }).catch(() => {}); }
  }
  function drawMain(scroll) {
    const listEl = h("div", { class: "so-msgs", role: "log", "aria-live": "polite" });
    const prevScroll = main.querySelector(".so-msgs");
    const atBottom = !prevScroll || prevScroll.scrollHeight - prevScroll.scrollTop - prevScroll.clientHeight < 80;
    const pinned = msgs.filter((m) => m.pinned && !m.deleted);
    listEl.append(...(msgs.length ? msgs.map((m, i) => msgView(m, msgs[i - 1])) : [empty(thread ? "No replies yet." : "No messages yet. Say hello to your team.")]));
    const head = thread
      ? h("header", { class: "so-chat-head" }, h("button", { type: "button", class: "so-back", onclick: () => { thread = null; loadMessages(true); } }, icon("back", 16), " Back"), h("b", { text: "Thread" }))
      : h("header", { class: "so-chat-head" }, h("div", {}, h("b", { text: `# ${chan.name}` }), h("small", { text: `${(home.team || []).length} on the team · messages are kept ${home.keepDays} days` })),
        h("div", { class: "so-actions" }, btn(chan.muted ? "Unmute" : "Mute", async () => { try { const r = await postJson(api(`/channels/${chan.id}/mute`), { on: !chan.muted }); toastOf(ctx)(r.message); chan = { ...chan, muted: r.muted }; await loadHome(); } catch (e) { toastOf(ctx)(e.message); } }, "ghost"),
          home.me.canManage && !home.channels.find((c) => c.id === chan.id)?.general ? btn("Archive", () => confirmDialog({ title: `Archive #${chan.name}?`, lines: ["The channel is hidden for everyone. You can bring it back by creating a channel with the same name."], confirm: "Archive", kind: "danger", onClick: async () => { await postJson(api(`/channels/${chan.id}/archive`)); toastOf(ctx)("Archived."); chan = null; await loadHome(); } }), "ghost") : null));
    const pinBar = !thread && pinned.length ? h("div", { class: "so-pins" }, icon("pin", 14), h("span", { text: pinned.length === 1 ? `Pinned: ${pinned[0].body.slice(0, 90)}` : `${pinned.length} pinned messages` }), btn("View", () => openDialog({ title: "Pinned messages", body: h("div", { class: "so-history" }, ...pinned.map((p) => h("div", { class: "so-hist" }, h("b", { text: p.name }), h("p", { class: "so-p" }, ...withMentions(p.body, names()))))), actions: [{ label: "Close" }] }), "ghost")) : null;
    const key = `${chan.id}:${thread?.id || 0}`;
    if (compKey !== key) { comp = composer(); compKey = key; }   // the same box is kept between refreshes, so a half-written message is never lost
    fill(main, head, pinBar, listEl, comp);
    if (scroll || atBottom) listEl.scrollTop = listEl.scrollHeight; else if (prevScroll) listEl.scrollTop = prevScroll.scrollTop;
  }
  function msgView(m, prev) {
    const same = prev && prev.xuid === m.xuid && !m.deleted && !prev.deleted && new Date(m.createdAt) - new Date(prev.createdAt) < 300000;
    const body = m.deleted ? h("p", { class: "so-msg-body gone", text: "This message was deleted." }) : h("p", { class: "so-msg-body" }, ...withMentions(m.body, names()));
    const re = m.reactions.length ? h("div", { class: "so-reacts" }, ...m.reactions.map((x) => h("button", { type: "button", class: `so-react${x.mine ? " on" : ""}`, "aria-pressed": String(x.mine), onclick: () => react(m, x.emoji) }, `${x.emoji} ${x.n}`))) : null;
    const tools = m.deleted ? null : h("div", { class: "so-msg-tools" }, iconBtn("more", "Message actions", () => msgMenu(m)));
    const open = !thread && m.replyCount ? h("button", { type: "button", class: "so-thread-link", onclick: () => { thread = m; loadMessages(true); } }, icon("reply", 14), ` ${m.replyCount} repl${m.replyCount === 1 ? "y" : "ies"}`) : null;
    return h("article", { class: `so-msg${same ? " same" : ""}${m.mine ? " mine" : ""}${m.pinned ? " pinned" : ""}` }, same ? h("span", { class: "so-face ghost" }) : initial(m.name),
      h("div", { class: "so-msg-main" }, same ? null : h("div", { class: "so-msg-meta" }, h("b", { text: m.name }), h("small", { text: ago(m.createdAt) }), m.pinned ? h("small", { class: "so-pintag", text: "pinned" }) : null), body, re, open), tools);
  }
  async function react(m, emoji) { try { await postJson(api(`/messages/${m.id}/react`), { emoji }); await loadMessages(false); } catch (e) { toastOf(ctx)(e.message); } }
  function msgMenu(m) {
    const items = [h("div", { class: "so-emojis" }, ...EMOJI.map((e) => h("button", { type: "button", class: "so-emoji", "aria-label": `React ${e}`, onclick: () => { dlg.close(); react(m, e); } }, e)))];
    if (!thread && !m.parentId) items.push(btn([icon("reply", 16), " Reply in thread"], () => { dlg.close(); thread = m; loadMessages(true); }, "ghost"));
    if (home.me.canManage && !m.parentId) items.push(btn([icon("pin", 16), m.pinned ? " Unpin" : " Pin to channel"], async () => { dlg.close(); try { const r = await postJson(api(`/messages/${m.id}/pin`), { on: !m.pinned }); toastOf(ctx)(r.message); loadMessages(false); } catch (e) { toastOf(ctx)(e.message); } }, "ghost"));
    if (m.mine || home.me.canManage) items.push(btn("Delete", () => { dlg.close(); confirmDialog({ title: "Delete this message?", lines: ["It disappears for everyone on the team."], confirm: "Delete", kind: "danger", onClick: async () => { await postJson(api(`/messages/${m.id}/delete`)); loadMessages(false); } }); }, "ghost"));
    const dlg = openDialog({ title: "Message", body: h("div", { class: "so-menu" }, ...items), actions: [{ label: "Close" }] });
  }
  function composer() {
    const ta = h("textarea", { class: "so-input", rows: "1", maxlength: "1000", placeholder: thread ? "Reply in thread" : `Message #${chan.name}. Use @ to mention`, "aria-label": "Message" });
    const sug = h("div", { class: "so-sug", hidden: true });
    const send = async () => {
      const body = ta.value.trim(); if (!body) return;
      ta.disabled = true;
      try { await postJson(api(`/channels/${chan.id}/messages`), { body, parentId: thread?.id }); ta.value = ""; autosize(); sug.hidden = true; await loadMessages(true); }
      catch (e) { toastOf(ctx)(e.message || "That didn't send."); }
      finally { ta.disabled = false; ta.focus(); }
    };
    const autosize = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; };
    const suggest = () => {
      const before = ta.value.slice(0, ta.selectionStart), m = /(?:^|\s)@([^\s@]{0,20})$/.exec(before);
      if (!m) { sug.hidden = true; return; }
      const q = m[1].toLowerCase(), hits = names().filter((n) => n.toLowerCase().includes(q)).slice(0, 5);
      fill(sug, ...hits.map((n) => h("button", { type: "button", class: "so-sug-item", onclick: () => { ta.value = before.slice(0, before.length - m[1].length) + n + " " + ta.value.slice(ta.selectionStart); sug.hidden = true; ta.focus(); }, text: n })));
      sug.hidden = !hits.length;
    };
    ta.addEventListener("input", () => { autosize(); suggest(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    return h("div", { class: "so-composer" }, sug, ta, h("button", { type: "button", class: "so-send", "aria-label": "Send", onclick: send }, icon("send", 20)));
  }
  function newChannel() {
    const name = h("input", { class: "input", maxlength: "24", placeholder: "kitchen", autocomplete: "off" });
    openDialog({ title: "New channel", body: h("div", { class: "form" }, field("Name", name), h("p", { class: "so-fine", text: `Everyone on the team can see it. A company can have #general and ${home.extraAllowed} more.` })),
      actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", onClick: async () => { const r = await postJson(api("/channels"), { name: name.value }); toastOf(ctx)(r.message); chan = { id: r.id }; await loadHome(); } }] });
  }
  loadHome();
  timer = setInterval(() => { if (document.hidden || dead) return; loadMessages(false); loadHomeQuiet(); }, 6000);
  async function loadHomeQuiet() { try { const h2 = await getJson(api("")); if (dead) return; home = h2; drawSide(); } catch { /* keep what we have */ } }
  return () => { dead = true; clearInterval(timer); };
}

// =====================================================================================================================
// 7. WEEKLY COMPANY REPORT CARD
// =====================================================================================================================
const pctText = (p) => (p === null || p === undefined ? "" : `${p > 0 ? "+" : ""}${p}%`);
export function mountWeeklyReport(el, ctx = {}) {
  const root = shell(el, "so-report");
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  let dead = false;
  async function load() {
    fill(root, loading(2));
    let r;
    try { r = await getJson(`/api/biz/report/${cid}/latest`); } catch (e) { if (!dead) fill(root, /can see the company's money/.test(e.message) ? h("p", { class: "so-soft", text: "The weekly report card is shown to the Founder and the people who can see the company's money." }) : failBox(e, load)); return; }
    if (dead) return;
    const d = r.card.data, tile = (label, value, sub, tone) => h("div", { class: "so-tile" }, h("small", { text: label }), h("b", { text: value }), sub ? h("span", { class: `so-delta${tone ? ` ${tone}` : ""}`, text: sub }) : null);
    const revPct = d.prevRevenueCents > 0 ? Math.round(((d.revenueCents - d.prevRevenueCents) / d.prevRevenueCents) * 1000) / 10 : null;
    const card = h("div", { class: "so-rc", style: `--rc:${gradient(r.card.company.name)}` },
      h("div", { class: "so-rc-top" }, h("div", {}, h("small", { text: "Weekly report card" }), h("h3", { text: `${r.card.company.emoji ? r.card.company.emoji + " " : ""}${r.card.company.name}` })), h("span", { class: "so-rc-week", text: `${niceDate(d.from || r.card.week)} to ${niceDate(d.to || r.card.week)}` })),
      h("div", { class: "so-tiles" },
        tile("Revenue", d.revenueCents == null ? "n/a" : dollars(d.revenueCents), pctText(revPct) ? `${pctText(revPct)} vs last week` : "", revPct > 0 ? "up" : revPct < 0 ? "down" : ""),
        tile("New customers", d.newCustomers == null ? "n/a" : String(d.newCustomers)),
        tile("Tasks done", d.tasksDone == null ? "n/a" : String(d.tasksDone)),
        tile("Share price", d.pricePct == null ? "n/a" : pctText(d.pricePct), d.priceEnd != null ? `now ${dollars(d.priceEnd)}` : "", d.pricePct > 0 ? "up" : d.pricePct < 0 ? "down" : ""),
        tile("Rating", d.rating ? `${d.rating} / 5` : "n/a", d.ratingCount ? `${d.ratingCount} review${d.ratingCount === 1 ? "" : "s"}${d.newReviews ? `, ${d.newReviews} new` : ""}` : ""),
        tile("Top product", d.topProduct?.name || "n/a", d.topProduct ? dollars(d.topProduct.cents) : "")));
    const maxRev = Math.max(1, ...r.history.map((x) => x.revenueCents || 0), d.revenueCents || 0);
    const hist = r.history.length ? h("div", { class: "so-hist-bars", "aria-label": "Revenue, last weeks" }, ...[...r.history].reverse().map((x) => h("div", { class: "so-bar", title: `${niceDate(x.week)}: ${dollars(x.revenueCents)}` }, h("i", { style: `height:${Math.max(4, Math.round(((x.revenueCents || 0) / maxRev) * 100))}%` }), h("small", { text: niceDate(x.week).replace(/ \d{4}$/, "") }))), h("div", { class: "so-bar now", title: "This card" }, h("i", { style: `height:${Math.max(4, Math.round(((d.revenueCents || 0) / maxRev) * 100))}%` }), h("small", { text: "Last week" }))) : null;
    const link = r.card.link ? location.origin + r.card.link : "";
    const share = r.canShare ? h("div", { class: "so-share" }, h("div", {}, h("b", { text: "Share this card" }), h("small", { text: r.card.shared ? "Anyone with the link can see this card. Turn it off any time." : "Off. Only your team can see it." })),
      h("div", { class: "so-actions" },
        btn(r.card.shared ? "Turn off" : "Create share link", async () => { try { const x = await postJson(`/api/biz/report/${cid}/share`, { on: !r.card.shared }); toastOf(ctx)(x.message); load(); } catch (e) { toastOf(ctx)(e.message); } }, r.card.shared ? "secondary" : "primary"),
        r.card.shared ? btn([icon("copy", 16), " Copy link"], async () => { try { await navigator.clipboard.writeText(link); toastOf(ctx)("Link copied."); } catch { prompt("Copy this link", link); } }) : null,
        r.card.shared ? btn("New link", () => confirmDialog({ title: "Make a new link?", lines: ["The old link stops working right away."], confirm: "New link", onClick: async () => { await postJson(`/api/biz/report/${cid}/share`, { on: true, renew: true }); toastOf(ctx)("New link ready."); load(); } }), "ghost") : null)) : null;
    fill(root, card, hist, share, h("p", { class: "so-fine", text: "Made every Monday from last week's sales, invoices, tasks, share price and reviews." }));
  }
  load();
  return () => { dead = true; };
}

// =====================================================================================================================
// 8. EXPORT EVERYTHING
// =====================================================================================================================
async function download(kind, format) {
  const res = await fetch(`/api/biz/export/${kind}?format=${format}`, { credentials: "same-origin" });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "The export didn't work."); }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || `galaxy-business-${kind}.${format}`;
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return { rows: Number(res.headers.get("x-export-rows") || 0), truncated: res.headers.get("x-export-truncated") === "yes" };
}
export function mountExports(el, ctx = {}) {
  const root = shell(el, "so-exports");
  let dead = false, info = null;
  const body = h("div", { class: "so-body" });
  root.append(h("header", { class: "so-head" }, h("div", {}, h("h2", { class: "so-title", text: "Export your data" }), h("p", { class: "so-sub", text: "Download your own records as a spreadsheet (CSV) or as JSON. Only your data is included." }))), body);
  async function load() {
    fill(body, loading(2));
    try { info = await getJson("/api/biz/export"); } catch (e) { if (!dead) fill(body, failBox(e, load)); return; }
    if (!dead) draw();
  }
  const blurbs = { sales: "Sales of your companies", purchases: "What you bought", gigs: "Gigs you gave or took", invoices: "Invoices of your companies", expenses: "Your companies' expenses", tips: "Tips you gave and got", trades: "Your share trades" };
  function draw() {
    const rowsEl = info.kinds.map((k) => {
      const status = h("small", { class: "so-export-status" });
      const go2 = async (fmt, b) => {
        b.disabled = true; status.textContent = "Preparing…";
        try { const r = await download(k.kind, fmt); status.textContent = r.rows ? `${r.rows.toLocaleString()} row${r.rows === 1 ? "" : "s"}${r.truncated ? ` (the first ${info.cap.toLocaleString()} only)` : ""} downloaded.` : "Nothing to export yet."; info.left = Math.max(0, info.left - 1); counter.textContent = counterText(); }
        catch (e) { status.textContent = e.message; } finally { b.disabled = false; }
      };
      const c = btn([icon("download", 16), " CSV"], (e) => go2("csv", e.currentTarget)), j = btn([icon("download", 16), " JSON"], (e) => go2("json", e.currentTarget), "ghost");
      return h("div", { class: "so-export" }, h("div", { class: "so-export-main" }, h("b", { text: k.label }), h("small", { text: blurbs[k.kind] || "" }), status), h("div", { class: "so-actions" }, c, j));
    });
    const counterText = () => `${info.left} of ${info.perHour} downloads left this hour. Large exports stop at ${info.cap.toLocaleString()} rows.`;
    const counter = h("p", { class: "so-fine", text: counterText() });
    fill(body, h("div", { class: "so-exports-list" }, ...rowsEl), counter);
  }
  load();
  return () => { dead = true; };
}

// =====================================================================================================================
// 9. GOAL STREAKS
// =====================================================================================================================
export function mountStreaks(el, ctx = {}) {
  const root = shell(el, "so-streaks");
  let dead = false;
  const body = h("div", { class: "so-body" });
  root.append(h("header", { class: "so-head" }, h("div", {}, h("h2", { class: "so-title", text: "Goal streaks" }), h("p", { class: "so-sub", text: "Small weekly habits that build a business. Keep the flame going." }))), body);
  async function load() {
    fill(body, loading(2));
    let r;
    try { r = await getJson("/api/biz/streaks"); } catch (e) { if (!dead) fill(body, failBox(e, load)); return; }
    if (dead) return;
    fill(body, h("div", { class: "so-streaklist" }, ...r.habits.map((s) => {
      const toggle = h("input", { type: "checkbox", role: "switch", "aria-label": `Track: ${s.label}` }); toggle.checked = s.enabled;
      toggle.addEventListener("change", async () => { toggle.disabled = true; try { await postJson(`/api/biz/streaks/${s.habit}`, { enabled: toggle.checked }); load(); } catch (e) { toggle.checked = !toggle.checked; toastOf(ctx)(e.message); toggle.disabled = false; } });
      return h("article", { class: `so-streak${s.enabled ? "" : " off"}${s.current > 0 ? " lit" : ""}` },
        h("div", { class: "so-flame" }, icon("flame", 30), h("b", { text: String(s.current) })),
        h("div", { class: "so-streak-main" }, h("b", { text: s.label }), h("small", { text: s.hint }),
          h("div", { class: "so-streak-meta" }, h("span", { class: "so-tag", text: `Best ${s.best}` }),
            s.enabled ? (s.doneThisWeek ? h("span", { class: "so-tag ok", text: "Done this week" }) : s.doneThisWeek === null ? h("span", { class: "so-tag", text: "Not available yet" }) : h("span", { class: `so-tag${s.atRisk ? " warn" : ""}`, text: s.atRisk ? "About to break" : "Still to do this week" })) : h("span", { class: "so-tag", text: "Not tracking" }))),
        h("label", { class: "so-switch" }, toggle, h("span", { class: "so-switch-ui" })));
    })), h("p", { class: "so-fine", text: "Weeks run Monday to Sunday (UTC). If a streak is about to break on Sunday, we'll send one gentle reminder." }));
  }
  load();
  return () => { dead = true; };
}
