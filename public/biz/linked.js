// Galaxy Business, the professional network: a feed of posts, profiles for every player, My Network, Jobs and Companies.
// The server decides everything. People: src/routes/bizpeople.js. Posts, likes, comments and follows: src/routes/bizshowcase.js.
// Jobs: src/routes/industry.js (openings) and the company's own jobs. Pages:
//   mountHome(el, ctx)        #/home       profile card, start a post, the feed, what needs you, jobs and people to follow
//   mountNetwork(el, ctx)     #/network    people you may know, search, following, followers, companies you follow
//   mountJobs(el, ctx)        #/jobs       every open job (search), apply; My jobs
//   mountCompanies(el, ctx)   #/companies  your companies (manage), start one, find companies
//   mountProfile(el, ctx)     #/in/<xuid>  a person's profile (ctx.arg = xuid or "me")
//   mountPost(el, ctx)        #/post/<id>  one post with all its comments
//   mountCompanyPosts(el, { companyId, canPost })   the Posts tab on a company page
import { h, getJson, postJson, field, openDialog } from "/js/dialog.js";
import { loadCss, safeMount, logoInto } from "/biz/kit.js";

loadCss("linked");
const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now"; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`; return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const since = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "");
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString()} ${n === 1 ? one : many}`;
const card = (...children) => h("section", { class: "li-card" }, ...children.flat().filter(Boolean));
const cardHead = (title, aside) => h("header", { class: "li-card-head" }, h("h2", { text: title }), aside || null);
const empty = (text) => h("p", { class: "li-soft", text });
// a post action: the icon sits beside the label on a computer and above it on a phone (so all four always fit)
const act = (icon, label, onclick) => h("button", { type: "button", class: "li-act", onclick }, h("span", { class: "li-act-ic", "aria-hidden": "true", text: icon }), h("span", { text: label }));
const btn = (text, onclick, kind = "secondary", extra = {}) => h("button", { type: "button", class: `btn btn-${kind}`, text, onclick, ...extra });

// a round picture: their GalaxySMP profile picture (the same one as on galaxymc.us), else their first letter
export function face(p, size = 48) {
  const src = p?.avatar || p?.head;
  const letter = String(p?.name || "?").trim().charAt(0).toUpperCase();
  const el = h("span", { class: "li-face", style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`, "aria-hidden": "true", text: src ? "" : letter });
  if (src) { const img = h("img", { src, alt: "", loading: "lazy" }); img.addEventListener("error", () => { img.remove(); el.textContent = letter; }); el.append(img); }
  return el;
}
const SITE_PROFILE = "https://galaxymc.us/account#profile";   // where the picture and banner are changed (they are shared with GalaxySMP)
const coLogo = (c, size = 48) => logoInto(h("span", { class: "li-logo", style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.48)}px`, "aria-hidden": "true" }), c, c?.emoji || String(c?.name || "?").charAt(0).toUpperCase());

async function follow(kind, target, on, toast) {
  try { const r = await postJson("/api/biz/showcase/follow", { kind, target: String(target), on }); return r; }
  catch (e) { toast?.(e.message); return null; }
}
function followBtn(person, toast, { small = false } = {}) {
  if (person.me) return null;
  const b = h("button", { type: "button", class: `btn ${person.following ? "btn-secondary" : "btn-primary"} li-follow${small ? " small" : ""}` });
  const draw = () => { b.textContent = person.following ? "Following" : "+ Follow"; b.className = `btn ${person.following ? "btn-secondary" : "btn-primary"} li-follow${small ? " small" : ""}`; };
  b.addEventListener("click", async () => { b.disabled = true; const r = await follow("member", person.xuid, !person.following, toast); b.disabled = false; if (r) { person.following = r.following; draw(); } });
  draw();
  return b;
}

// ---------- people cards ----------
function personRow(p, toast) {
  return h("div", { class: "li-person" },
    h("a", { href: `#/in/${encodeURIComponent(p.xuid)}`, class: "li-person-link" }, face(p, 48),
      h("div", { class: "li-person-main" }, h("b", { text: p.name }), h("small", { text: p.headline }), p.why ? h("small", { class: "li-why", text: p.why }) : null)),
    followBtn(p, toast, { small: true }));
}
function personTile(p, toast) {
  return h("article", { class: "li-tile" },
    h("div", { class: "li-tile-cover" }),
    h("a", { href: `#/in/${encodeURIComponent(p.xuid)}`, class: "li-tile-link" }, face(p, 72),
      h("b", { text: p.name }), h("small", { text: p.headline }), p.openToWork ? h("span", { class: "li-otw", text: "Open to work" }) : null, p.why ? h("small", { class: "li-why", text: p.why }) : null),
    followBtn(p, toast));
}

// ---------- posts ----------
// Text posts are "update"s (a text card); a post with a photo is a "shot". The first line is the title the server needs.
export function composer({ toast, companies = [], companyId = null, onDone } = {}) {
  const text = h("textarea", { class: "input li-compose-text", rows: 6, maxlength: 500, placeholder: "What do you want to talk about? Share news, a milestone, a sale or something you built." });
  const pics = [];
  const strip = h("div", { class: "li-compose-pics" });
  const drawPics = () => strip.replaceChildren(...pics.map((p, i) => h("div", { class: "li-compose-pic" }, h("img", { src: p.url, alt: "" }),
    h("button", { type: "button", "aria-label": "Remove picture", text: "×", onclick: () => { pics.splice(i, 1); drawPics(); } }))));
  const addPic = btn("Add a photo", async () => {
    if (pics.length >= 6) return toast?.("Up to 6 photos.");
    try { const { pickImage } = await import("/biz/images.js"); const p = await pickImage(); if (p) { pics.push(p); drawPics(); } } catch (e) { toast?.(e.message || "That photo didn't upload."); }
  });
  const as = h("select", { class: "input" }, h("option", { value: "", text: "Just me" }), ...companies.map((c) => h("option", { value: String(c.id), text: c.name, selected: Number(c.id) === Number(companyId) })));
  openDialog({ title: "Create a post", body: h("div", { class: "form li-compose" }, text, strip, h("div", { class: "li-compose-tools" }, addPic),
    companies.length ? field("Post about a company", as, "It shows on the company's page and to its followers.") : null),
  actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => {
    const body = text.value.trim();
    if (!body && !pics.length) throw new Error("Write something or add a photo.");
    const first = (body.split("\n").find((l) => l.trim()) || "Photo").trim();
    const title = first.length > 80 ? `${first.slice(0, 77).trimEnd()}…` : first;
    const r = await postJson("/api/biz/showcase", { kind: pics.length ? "shot" : "update", title, caption: body, images: pics.map((p) => p.id), tags: [], companyId: as.value ? Number(as.value) : null });
    toast?.("Posted.");
    onDone?.(r.id);
  } }] });
  setTimeout(() => text.focus(), 50);
}

function postText(p) {
  const body = p.caption || "";
  if (p.kind === "case" || !body) return [p.title, body].filter(Boolean).join("\n\n");
  return body;
}
// reactions (one per person): the plain Like and five more, picked from a small bar like on other professional networks
export const REACTIONS = [["like", "👍", "Like"], ["celebrate", "👏", "Celebrate"], ["support", "🤝", "Support"], ["love", "❤️", "Love"], ["insightful", "💡", "Insightful"], ["funny", "😄", "Funny"]];
const R = Object.fromEntries(REACTIONS.map(([k, e, l]) => [k, { e, l }]));

export function postCard(p, ctx, { full = false } = {}) {
  // a plain repost (no words of their own) shows the original post with a "reposted this" line on top
  if (p.repostOf && !p.caption) {
    const strip = h("div", { class: "li-repost-strip" }, face({ name: p.author.name, head: `/api/head/${encodeURIComponent(p.author.xuid)}?g=1` }, 20),
      h("a", { href: `#/in/${encodeURIComponent(p.author.xuid)}`, text: p.author.name }), h("span", { text: ` reposted this · ${ago(p.createdAt)}` }),
      p.mine.own ? h("button", { type: "button", class: "li-link", text: "Undo", onclick: async () => { try { await postJson(`/api/biz/showcase/${p.id}/delete`, {}); wrap.remove(); toast?.("Repost removed."); } catch (e) { toast?.(e.message); } } }) : null);
    const toast = ctx.toast;
    const wrap = h("div", { class: "li-repost-wrap" }, strip, p.original ? postCard(p.original, ctx, { full }) : h("article", { class: "li-post" }, empty("This post is no longer available.")));
    return wrap;
  }
  const toast = ctx.toast;
  const author = { name: p.author.name, head: `/api/head/${encodeURIComponent(p.author.xuid)}?g=1` };
  const likeBtn = h("button", { type: "button", class: "li-act li-like" });
  const countLine = h("div", { class: "li-counts" });
  const drawCounts = () => {
    const mine = p.mine.hearted ? R[p.mine.reaction || "like"] || R.like : null;
    likeBtn.replaceChildren(h("span", { class: "li-act-ic", "aria-hidden": "true", text: mine ? mine.e : "👍" }), h("span", { text: mine ? mine.l : "Like" }));
    likeBtn.dataset.r = p.mine.hearted ? p.mine.reaction || "like" : "";
    likeBtn.setAttribute("aria-pressed", String(Boolean(p.mine.hearted)));
    const tops = (p.reactions && p.reactions.length ? p.reactions : p.hearts ? ["like"] : []).map((k) => R[k]?.e).filter(Boolean);
    const right = [p.comments ? plural(p.comments, "comment") : "", p.reposts ? plural(p.reposts, "repost") : ""].filter(Boolean).join(" · ");
    countLine.replaceChildren(
      p.hearts ? h("button", { type: "button", class: "li-react-sum", "aria-label": `${p.hearts} reactions. See who reacted`, onclick: () => reactionsDialog(p) },
        h("span", { class: "li-react-icons", "aria-hidden": "true" }, ...tops.map((e) => h("i", { text: e }))), h("span", { text: String(p.hearts) })) : h("span"),
      right ? h("button", { type: "button", class: "li-link", text: right, onclick: () => openComments() }) : null);
  };
  async function react(reaction, on = true) {
    const was = { h: p.mine.hearted, r: p.mine.reaction, n: p.hearts };
    if (on && !p.mine.hearted) p.hearts += 1; if (!on && p.mine.hearted) p.hearts -= 1;
    p.mine.hearted = on; p.mine.reaction = on ? reaction : null; drawCounts();
    try { const r = await postJson(`/api/biz/showcase/${p.id}/heart`, { on, reaction }); p.hearts = r.hearts; p.mine.hearted = r.hearted; p.mine.reaction = r.reaction; if (r.reactions) p.reactions = r.reactions; }
    catch (e) { p.mine.hearted = was.h; p.mine.reaction = was.r; p.hearts = was.n; toast?.(e.message); }
    drawCounts();
  }
  // the reaction bar: shows when you rest on Like (mouse), press and hold it (touch) or use the small arrow next to it
  const bar = h("div", { class: "li-react-bar", role: "menu", hidden: true }, ...REACTIONS.map(([k, e, l]) => h("button", { type: "button", role: "menuitem", title: l, "aria-label": l,
    onclick: (ev) => { ev.stopPropagation(); bar.hidden = true; react(k, true); } }, h("span", { text: e }), h("small", { text: l }))));
  let holdT = null, hideT = null, held = false;
  const show = () => { clearTimeout(hideT); bar.hidden = false; };
  const hide = () => { hideT = setTimeout(() => { bar.hidden = true; }, 350); };
  likeBtn.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { holdT = setTimeout(show, 450); } });
  likeBtn.addEventListener("pointerleave", () => { clearTimeout(holdT); hide(); });
  bar.addEventListener("pointerenter", () => clearTimeout(hideT));
  bar.addEventListener("pointerleave", hide);
  likeBtn.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") { held = false; holdT = setTimeout(() => { held = true; show(); }, 450); } });
  likeBtn.addEventListener("pointerup", () => clearTimeout(holdT));
  likeBtn.addEventListener("contextmenu", (e) => { if (held) e.preventDefault(); });
  likeBtn.addEventListener("click", () => { if (held) { held = false; return; } bar.hidden = true; react(p.mine.reaction || "like", !p.mine.hearted); });
  const more = h("button", { type: "button", class: "li-react-more", "aria-label": "Choose a reaction", "aria-haspopup": "menu", text: "▾", onclick: (e) => { e.stopPropagation(); bar.hidden ? show() : (bar.hidden = true); } });
  addEventListener("click", (e) => { if (!bar.hidden && !bar.contains(e.target) && e.target !== more) bar.hidden = true; });
  const likeBox = h("div", { class: "li-like-box" }, bar, likeBtn, more);
  const comments = h("div", { class: "li-comments", hidden: !full });
  let loaded = false;
  async function openComments() {
    comments.hidden = false;
    if (loaded) return; loaded = true;
    const list = h("div", { class: "li-comment-list" });
    const input = h("input", { class: "input", maxlength: 300, placeholder: "Add a comment…", "aria-label": "Add a comment" });
    const send = btn("Post", async () => {
      const v = input.value.trim(); if (!v) return;
      send.disabled = true;
      try { await postJson(`/api/biz/showcase/${p.id}/comments`, { body: v }); input.value = ""; p.comments += 1; drawCounts(); await fill(); } catch (e) { toast?.(e.message); }
      send.disabled = false;
    }, "primary");
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send.click(); } });
    const fill = async () => {
      try {
        const d = await getJson(`/api/biz/showcase/${p.id}/comments`);
        list.replaceChildren(...(d.items || []).map((c) => h("div", { class: "li-comment" }, face({ name: c.name, head: `/api/head/${encodeURIComponent(c.xuid)}?g=1` }, 32),
          h("div", { class: "li-bubble" }, h("a", { href: `#/in/${encodeURIComponent(c.xuid)}`, text: c.name }), h("small", { text: ago(c.createdAt) }), h("p", { text: c.body }),
            c.canDelete ? h("button", { type: "button", class: "li-link", text: "Delete", onclick: async () => { try { await postJson(`/api/biz/showcase/comments/${c.id}/delete`, {}); p.comments = Math.max(0, p.comments - 1); drawCounts(); await fill(); } catch (e) { toast?.(e.message); } } }) : null))));
      } catch { list.replaceChildren(empty("Comments couldn't load.")); }
    };
    comments.append(ctx.linked === false ? null : h("div", { class: "li-comment-new" }, input, send), list);
    await fill();
  }
  if (full) openComments();
  const text = postText(p);
  const long = !full && (text.length >= 220 || (p.caption || "").length >= 220);
  const menu = [];
  if (p.mine.own) menu.push(h("button", { type: "button", class: "li-link", text: "Delete", onclick: async () => {
    if (!confirm("Delete this post?")) return;
    try { await postJson(`/api/biz/showcase/${p.id}/delete`, {}); art.remove(); toast?.("Post deleted."); if (full) location.hash = "#/home"; } catch (e) { toast?.(e.message); }
  } }));
  else menu.push(h("button", { type: "button", class: "li-link", text: "Report", onclick: () => reportDialog(p, toast) }));
  const pics = full ? (p.images || []) : (p.cover ? [p.cover] : []);
  const embedded = p.repostOf ? (p.original ? h("a", { class: "li-embed", href: `#/post/${p.original.id}` },
      h("div", { class: "li-embed-head" }, face({ name: p.original.author.name, head: `/api/head/${encodeURIComponent(p.original.author.xuid)}?g=1` }, 28), h("b", { text: p.original.author.name }), h("small", { text: ago(p.original.createdAt) })),
      h("p", { text: postText(p.original).slice(0, 220) }), p.original.cover ? h("img", { src: p.original.cover.url, alt: "", loading: "lazy" }) : null)
    : h("div", { class: "li-embed" }, empty("This post is no longer available."))) : null;
  const art = h("article", { class: "li-post" },
    h("header", { class: "li-post-head" },
      h("a", { href: `#/in/${encodeURIComponent(p.author.xuid)}`, class: "li-person-link" }, face(author, 44),
        h("div", { class: "li-person-main" }, h("b", { text: p.author.name }),
          p.company ? h("small", {}, "about ", h("a", { href: `#/c/${p.company.id}`, text: p.company.name, onclick: (e) => e.stopPropagation() })) : null,
          h("small", { text: `${ago(p.createdAt)}${p.editedAt ? " · edited" : ""}` }))),
      h("div", { class: "li-post-menu" }, ...menu)),
    text ? h("p", { class: "li-post-text", text: long ? `${text.slice(0, 220).trimEnd()}…` : text }) : null,
    long ? h("a", { class: "li-more", href: `#/post/${p.id}`, text: "…see more" }) : null,
    pics.length ? h("div", { class: `li-post-pics n${Math.min(pics.length, 4)}` }, ...pics.slice(0, full ? 6 : 1).map((i) => h("a", { href: `#/post/${p.id}` }, h("img", { src: i.url, alt: "", loading: "lazy" })))) : null,
    !full && p.imageCount > 1 ? h("a", { class: "li-more", href: `#/post/${p.id}`, text: `+${p.imageCount - 1} more photos` }) : null,
    embedded,
    countLine,
    h("div", { class: "li-actions" }, likeBox,
      act("💬", "Comment", openComments),
      ctx.linked === false ? null : act("🔁", "Repost", () => repostDialog(p, toast)),
      act("↗", "Share", async () => {
        const url = `${location.origin}${location.pathname}#/post/${p.id}`;
        try { if (navigator.share) await navigator.share({ title: p.title, url }); else { await navigator.clipboard.writeText(url); toast?.("Link copied."); } } catch { /* cancelled */ }
      })),
    comments);
  drawCounts();
  return art;
}
// who reacted, with a tab for each reaction
async function reactionsDialog(p) {
  const list = h("div", { class: "li-people" }, empty("Loading…"));
  const tabs = h("div", { class: "li-feedtabs", role: "tablist" });
  let items = [];
  const draw = (k) => {
    const counts = Object.fromEntries(REACTIONS.map(([r]) => [r, items.filter((x) => x.reaction === r).length]));
    tabs.replaceChildren(h("button", { type: "button", role: "tab", "aria-selected": String(k === "all"), text: `All ${items.length}`, onclick: () => draw("all") }),
      ...REACTIONS.filter(([r]) => counts[r]).map(([r, e, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === r), "aria-label": `${l} ${counts[r]}`, text: `${e} ${counts[r]}`, onclick: () => draw(r) })));
    const shown = items.filter((x) => k === "all" || x.reaction === k);
    list.replaceChildren(...shown.map((x) => h("a", { class: "li-person-link li-react-person", href: `#/in/${encodeURIComponent(x.xuid)}` },
      h("span", { class: "li-react-face" }, face({ name: x.name, head: `/api/head/${encodeURIComponent(x.xuid)}?g=1` }, 40), h("i", { text: R[x.reaction]?.e || "👍" })), h("b", { text: x.name }))));
  };
  openDialog({ title: "Reactions", body: h("div", {}, tabs, list), actions: [{ label: "Close" }] });
  try { items = (await getJson(`/api/biz/showcase/${p.id}/reactions`)).items || []; draw("all"); } catch (e) { list.replaceChildren(empty(e.message)); }
}
function repostDialog(p, toast) {
  const src = p.original || p;
  const thoughts = h("textarea", { class: "input", rows: 3, maxlength: 500, placeholder: "Add your thoughts (optional)" });
  openDialog({ title: "Repost", body: h("div", { class: "form" }, thoughts,
    h("div", { class: "li-embed" }, h("div", { class: "li-embed-head" }, h("b", { text: src.author.name })), h("p", { text: postText(src).slice(0, 160) }))),
  actions: [{ label: "Cancel" }, { label: "Repost", kind: "primary", onClick: async () => {
    const r = await postJson(`/api/biz/showcase/${p.id}/repost`, { thoughts: thoughts.value.trim() });
    p.reposts = (p.reposts || 0) + 1;
    toast?.(thoughts.value.trim() ? "Reposted with your thoughts." : "Reposted to your followers.");
    return r;
  } }] });
}
function reportDialog(p, toast) {
  const reasons = ["Spam or advertising", "Inappropriate picture", "Stolen or copied work", "Personal information", "Other"];
  const sel = h("select", { class: "input" }, ...reasons.map((r) => h("option", { value: r, text: r })));
  openDialog({ title: "Report this post", body: h("div", { class: "form" }, field("Why?", sel)), actions: [{ label: "Cancel" }, { label: "Report", kind: "primary", onClick: async () => {
    await postJson(`/api/biz/showcase/${p.id}/report`, { reason: sel.value }); toast?.("Thanks. Staff will take a look.");
  } }] });
}

// an impression: a post that stayed at least half on screen for a second is counted once (the server counts each member once a day)
const counted = new Set();
const watcher = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    const id = Number(e.target.dataset.pid);
    if (!e.isIntersecting) { clearTimeout(e.target._t); continue; }
    e.target._t = setTimeout(() => { if (counted.has(id)) return; counted.add(id); watcher.unobserve(e.target); postJson(`/api/biz/showcase/${id}/view`, {}).catch(() => {}); }, 1000);
  }
}, { threshold: 0.5 }) : null;
function seen(el, p) {
  const id = p.repostOf && !p.caption ? p.original?.id : p.id;
  if (watcher && id && !p.mine?.own && !counted.has(id)) { el.dataset.pid = String(id); watcher.observe(el); }
  return el;
}

// a feed with "Load more". q = extra query (feed=..., company=..., by=...)
function feedList(host, q, ctx, { emptyText = "No posts yet." } = {}) {
  let next = null, busy = false, alive = true;
  const list = h("div", { class: "li-feed" });
  const more = btn("Show more posts", () => load(), "secondary", { hidden: true });
  host.replaceChildren(list, h("div", { class: "li-center" }, more));
  async function load(first = false) {
    if (busy) return; busy = true; more.disabled = true;
    try {
      const d = await getJson(`/api/biz/showcase/feed?${q}&limit=12${next ? `&cursor=${encodeURIComponent(next)}` : ""}`);
      if (!alive) return;
      if (first && !d.items.length) list.replaceChildren(empty(d.needsLink ? "Link your Minecraft account to follow people." : emptyText));
      list.append(...d.items.map((p) => seen(postCard(p, ctx), p)));
      next = d.next; more.hidden = !next;
    } catch (e) { if (first) list.replaceChildren(empty(e.message || "The feed couldn't load.")); }
    busy = false; more.disabled = false;
  }
  load(true);
  return () => { alive = false; };
}

// ---------- Home ----------
export function mountHome(el, ctx) {
  const { toast } = ctx;
  const stops = [];
  const left = h("aside", { class: "li-left" });
  const mid = h("div", { class: "li-mid" });
  const right = h("aside", { class: "li-right" });
  el.append(h("div", { class: "li-3col" }, left, mid, right));
  let my = null;
  const start = () => composer({ toast, companies: (my?.jobs || []).filter((j) => j.title === "Founder" || j.title === "Co-Founder").map((j) => j.company), onDone: () => draw("new") });

  // left: my card
  (async () => {
    try { my = await getJson("/api/biz/people/me"); } catch { my = null; }
    if (my?.linked) startFace.replaceChildren(face(my, 44));
    if (!my?.linked) { left.append(card(h("p", { class: "li-soft", text: "Link your Minecraft account on galaxymc.us to get your business profile." }))); return; }
    left.append(
      h("section", { class: "li-card li-me" },
        h("div", { class: "li-me-cover", style: my.banner ? `background-image:url('${my.banner}')` : "" }),
        h("a", { href: "#/in/me", class: "li-me-link" }, face(my, 72), h("b", { text: my.name }), h("small", { text: my.headline })),
        h("div", { class: "li-me-stats" },
          h("a", { href: "#/network/followers" }, h("span", { text: "Followers" }), h("b", { text: String(my.followers) })),
          h("a", { href: "#/network/following" }, h("span", { text: "Following" }), h("b", { text: String(my.following) })),
          h("a", { href: "#/in/me" }, h("span", { text: "Profile viewers (30 days)" }), h("b", { text: String(my.views || 0) }))),
        my.strength < 100 ? h("a", { class: "li-strength", href: "#/in/me" }, h("span", { text: `Profile strength: ${my.strength}%` }), h("i", { style: `--w:${my.strength}%` }), h("small", { text: `Next: ${my.nextStep}` })) : null),
      card(cardHead("My companies", h("a", { href: "#/companies", text: "All" })),
        my.jobs.length ? h("div", { class: "li-mini-list" }, ...my.jobs.map((j) => h("a", { href: `#/m/${j.company.id}`, class: "li-mini" }, coLogo(j.company, 32), h("div", {}, h("b", { text: j.company.name }), h("small", { text: j.title })))))
          : h("div", {}, empty("You're not in a company yet."), h("a", { class: "btn btn-secondary", href: "#/companies", text: "Start a company" }))));
  })();

  // middle: start a post + the feed
  const startFace = h("span", {}, face({ name: ctx.biz?.name || ctx.me?.username }, 44));
  let feed = "following";
  const tabs = h("div", { class: "li-feedtabs", role: "tablist" });
  const host = h("div", {});
  const draw = (k = feed) => {
    feed = k;
    tabs.replaceChildren(...[["following", "Following"], ["new", "Recent"], ["popular", "Top"]].map(([v, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(v === feed), text: l, onclick: () => draw(v) })));
    stops.forEach((s) => s()); stops.length = 0;
    stops.push(feedList(host, `feed=${feed}`, ctx, { emptyText: feed === "following" ? "Follow people and companies to see their posts here. Try Recent to see everyone." : "No posts yet. Be the first to share something." }));
  };
  mid.append(
    h("section", { class: "li-card li-start" },
      h("div", { class: "li-start-row" }, startFace,
        h("button", { type: "button", class: "li-start-btn", text: "Start a post", onclick: start })),
      h("div", { class: "li-start-tools" },
        h("button", { type: "button", class: "li-act", text: "🖼️ Photo", onclick: start }),
        h("a", { class: "li-act", href: "#/jobs", text: "💼 Jobs" }),
        h("a", { class: "li-act", href: "#/companies", text: "🏢 My companies" }))),
    tabs, host);
  draw();
  if (ctx.compose) setTimeout(start, 80);

  // right: what needs you, jobs, people
  const needs = h("div", { style: "display:contents" });
  right.append(needs);
  (async () => {
    const box = h("div", {});
    const stop = await safeMount(box, "money", "mountOrdersInbox", ctx);
    if (stop) stops.push(stop);
    if (box.textContent.trim()) { loadCss("money"); needs.append(card(cardHead("Needs your attention"), box)); }
  })();
  (async () => {
    try {
      const d = await getJson("/api/industry/openings");
      const jobs = (d.jobs || []).filter((j) => j.canApply).slice(0, 4);
      if (!jobs.length) return;
      right.append(card(cardHead("Jobs for you", h("a", { href: "#/jobs", text: "See all" })), h("div", { class: "li-mini-list" },
        ...jobs.map((j) => h("a", { href: "#/jobs", class: "li-mini" }, coLogo(j.company, 32), h("div", {}, h("b", { text: j.title }), h("small", { text: `${j.company.name}${j.wage ? ` · ${money(j.wage)} a payday` : ""}` })))))));
    } catch { /* no jobs card */ }
  })();
  (async () => {
    try {
      const d = await getJson("/api/biz/people/suggest");
      if (!d.people.length) return;
      right.append(card(cardHead("People you may know", h("a", { href: "#/network", text: "More" })), h("div", { class: "li-people" }, ...d.people.slice(0, 4).map((p) => personRow(p, toast)))));
    } catch { /* none */ }
  })();
  return () => stops.forEach((s) => s());
}

// ---------- My Network ----------
export function mountNetwork(el, ctx) {
  const { toast } = ctx;
  let tab = ["following", "followers", "companies"].includes(ctx.arg) ? ctx.arg : "grow";
  const side = h("aside", { class: "li-left" });
  const main = h("div", { class: "li-mid wide" });
  el.append(h("div", { class: "li-2col" }, side, main));
  let net = null;
  const drawSide = () => side.replaceChildren(card(cardHead("Manage my network"), h("nav", { class: "li-side-nav" },
    ...[["grow", "Grow", null], ["following", "Following", net?.following.length], ["followers", "Followers", net?.followers.length], ["companies", "Companies", net?.companies.length]]
      .map(([k, l, n]) => h("a", { href: `#/network/${k === "grow" ? "" : k}`, "aria-current": String(k === tab), onclick: (e) => { e.preventDefault(); tab = k; history.replaceState(null, "", `#/network${k === "grow" ? "" : `/${k}`}`); drawSide(); draw(); } },
        h("span", { text: l }), n != null ? h("b", { text: String(n) }) : null)))),
  card(cardHead("Business partners"), h("p", { class: "li-soft", text: "Company to company: suppliers, partners and deals between businesses." }), h("a", { class: "btn btn-secondary", href: "#/partners", text: "Open partners" })));
  async function draw() {
    if (tab === "grow") {
      const q = h("input", { class: "input", type: "search", placeholder: "Search people or skills", "aria-label": "Search people", maxlength: 40 });
      const results = h("div", {});
      const sugg = h("div", { class: "li-tiles" }, empty("Loading…"));
      let t = null;
      q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => {
        const v = q.value.trim();
        if (v.length < 2) { results.replaceChildren(); return; }
        try { const d = await getJson(`/api/biz/people?q=${encodeURIComponent(v)}`); results.replaceChildren(card(cardHead(`People matching “${v}”`), d.people.length ? h("div", { class: "li-people" }, ...d.people.map((p) => personRow(p, toast))) : empty("Nobody found."))); }
        catch (e) { results.replaceChildren(empty(e.message)); }
      }, 250); });
      main.replaceChildren(card(q), results, card(cardHead("People you may know"), sugg));
      try { const d = await getJson("/api/biz/people/suggest"); sugg.replaceChildren(...(d.people.length ? d.people.map((p) => personTile(p, toast)) : [empty("No suggestions right now.")])); }
      catch (e) { sugg.replaceChildren(empty(e.message)); }
      return;
    }
    if (!net) { main.replaceChildren(card(empty("Loading…"))); return; }
    if (tab === "companies") {
      main.replaceChildren(card(cardHead(`Companies you follow · ${net.companies.length}`), net.companies.length ? h("div", { class: "li-people" }, ...net.companies.map((c) => {
        const row = h("div", { class: "li-person" }, h("a", { href: `#/c/${c.id}`, class: "li-person-link" }, coLogo(c, 48), h("div", { class: "li-person-main" }, h("b", { text: c.name }), h("small", { text: c.tagline || c.industry || c.ticker }))),
          btn("Following", async () => { if (await follow("company", c.id, false, toast)) { row.remove(); net.companies = net.companies.filter((x) => x.id !== c.id); drawSide(); } }, "secondary", { class: "btn btn-secondary li-follow small" }));
        return row;
      })) : empty("Follow companies from their page to see their posts in your feed.")));
      return;
    }
    const list = net[tab];
    main.replaceChildren(card(cardHead(`${tab === "following" ? "People you follow" : "Your followers"} · ${list.length}`),
      list.length ? h("div", { class: "li-people" }, ...list.map((p) => personRow(p, toast))) : empty(tab === "following" ? "You're not following anyone yet. Try Grow." : "No followers yet. Share a post and fill in your profile.")));
  }
  draw(); drawSide();
  getJson("/api/biz/network").then((d) => { net = d; drawSide(); if (tab !== "grow") draw(); }).catch(() => { net = { following: [], followers: [], companies: [] }; drawSide(); });
}

// ---------- Jobs ----------
export function mountJobs(el, ctx) {
  const { toast } = ctx;
  // two kinds of work: jobs at a company, and build jobs for construction companies (#/jobs/build, #/jobs/build/<id>)
  const [kind, buildId] = String(ctx.arg || "").split("/"), builds = kind === "build";
  loadCss("construction");
  el.append(h("nav", { class: "li-switch", "aria-label": "Kind of job" }, h("a", { href: "#/jobs", "aria-current": builds ? null : "page", text: "Jobs" }), h("a", { href: "#/jobs/build", "aria-current": builds ? "page" : null, text: "Build jobs" })));
  if (builds) { const box = h("div", {}); el.append(box); let stop = null, gone = false; safeMount(box, "construction", "mountBuilds", { ...ctx, arg: buildId }).then((s) => { if (gone) s?.(); else stop = s; }); return () => { gone = true; stop?.(); }; }
  // the search bar, then the list on the left and the chosen job on the right (on a phone the job opens under the list)
  const q = h("input", { class: "input", type: "search", placeholder: "Search jobs", "aria-label": "Search jobs by title, company or industry", maxlength: 40 });
  const easy = h("input", { type: "checkbox" });
  const list = h("div", { class: "li-joblist", role: "list" }, empty("Loading jobs…"));
  const detail = h("section", { class: "li-card li-jobdetail", "aria-live": "polite" }, empty("Pick a job to see it here."));
  const count = h("small", { class: "li-soft" });
  const myJobs = h("div", {});
  el.append(
    h("section", { class: "li-card li-jobsearch" }, q, h("label", { class: "li-check" }, easy, h("span", { text: "Easy apply only" }))),
    h("div", { class: "li-jobs-split" }, h("section", { class: "li-card li-joblist-card" }, cardHead("Jobs on GalaxySMP", count), list), detail),
    h("div", { class: "li-jobs-more" }, card(cardHead("My jobs"), myJobs),
      card(cardHead("Hiring?"), h("p", { class: "li-soft", text: "Post a job from your company's HQ: Team > Jobs. Applicants show up there and in Needs you." }), h("a", { class: "btn btn-secondary", href: "#/companies", text: "My companies" }))));
  loadCss("team");
  safeMount(myJobs, "team", "mountMyJobs", ctx).then(() => { if (!myJobs.textContent.trim()) myJobs.replaceChildren(empty("You don't work at a company yet.")); });
  let jobs = [], picked = Number(ctx.arg) || null;   // #/jobs/<id> opens that job (links in invites)
  const when = (j) => (ago(j.at) === "now" ? "just now" : `${ago(j.at)} ago`);
  const applyBtn = (j) => j.applied ? h("span", { class: `li-chip ${j.applied === "accepted" ? "ok" : ""}`, text: j.applied === "accepted" ? "Hired" : j.applied === "declined" ? "Not this time" : "Applied" })
    : j.canApply ? btn(j.questions.length ? "Apply" : "⚡ Easy apply", async () => { const { applyDialog } = await import("/biz/industry.js"); applyDialog(j, j.company.id, async (r) => { toast?.(r.message || "Application sent."); j.applied = "pending"; draw(); }); }, "primary") : null;
  const show = (j) => {
    picked = j?.id ?? null;
    detail.classList.toggle("is-empty", !j);
    list.querySelectorAll(".li-jobrow").forEach((r) => r.setAttribute("aria-current", String(Number(r.dataset.id) === picked)));
    if (!j) { detail.replaceChildren(empty("Pick a job to see it here.")); return; }
    detail.replaceChildren(
      h("a", { class: "li-jobdetail-co", href: `#/c/${j.company.id}` }, coLogo(j.company, 32), h("span", { text: j.company.name })),
      h("h2", { class: "li-jobdetail-title", text: j.title }),
      h("p", { class: "li-soft", text: [j.company.industry, `posted ${when(j)}`].filter(Boolean).join(" · ") }),
      h("div", { class: "li-jobdetail-facts" },
        h("span", { class: "li-chip", text: j.wage ? `💰 ${money(j.wage)} per payday` : "💰 Wage not set" }),
        h("span", { class: "li-chip", text: "🎮 In game" }),
        h("span", { class: "li-chip", text: j.questions.length ? `📝 ${j.questions.length}-question form` : "⚡ Easy apply" })),
      h("div", { class: "li-profile-btns" }, applyBtn(j), h("a", { class: "btn btn-secondary", href: `#/c/${j.company.id}`, text: "View company" })),
      h("h3", { class: "li-sub", text: "About the job" }),
      h("p", { class: "li-about", text: j.description || "The company didn't add a description." }),
      j.questions.length ? h("div", {}, h("h3", { class: "li-sub", text: "They'll ask you" }), h("ol", { class: "li-qs" }, ...j.questions.map((x) => h("li", { text: typeof x === "string" ? x : x.q || x.text || "" })))) : null);
    if (matchMedia("(max-width: 860px)").matches) detail.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const draw = () => {
    const v = q.value.trim().toLowerCase();
    const shown = jobs.filter((j) => (!v || `${j.title} ${j.company.name} ${j.company.industry} ${j.description}`.toLowerCase().includes(v)) && (!easy.checked || !j.questions.length));
    count.textContent = plural(shown.length, "result");
    list.replaceChildren(...(shown.length ? shown.map((j) => h("button", { type: "button", role: "listitem", class: "li-jobrow", "data-id": String(j.id), "aria-current": String(j.id === picked), onclick: () => show(j) },
      coLogo(j.company, 48),
      h("div", { class: "li-job-main" }, h("b", { text: j.title }), h("span", { text: j.company.name }),
        h("small", { text: j.wage ? `${money(j.wage)} per payday` : "Wage not set" }),
        h("small", { class: "li-soft", text: [when(j), j.applied ? "Applied" : !j.questions.length ? "Easy apply" : ""].filter(Boolean).join(" · ") }))))
      : [empty(jobs.length ? "No jobs match that search." : "No companies are hiring right now. Check back soon.")]));
    const still = shown.find((j) => j.id === picked);
    show(still || (matchMedia("(max-width: 860px)").matches ? null : shown[0]) || null);
  };
  q.addEventListener("input", draw);
  easy.addEventListener("change", draw);
  getJson("/api/industry/openings").then((d) => { jobs = d.jobs || []; draw(); }).catch((e) => list.replaceChildren(empty(e.message || "Jobs couldn't load.")));
}

// ---------- Companies ----------
export function mountCompanies(el, ctx) {
  const { toast } = ctx;
  const mine = h("div", {}, empty("Loading…"));
  const find = h("div", {});
  const helperHost = h("div", { hidden: true });
  // "My business": all your companies together (money, team, and one list of everything that needs you)
  const overview = h("div", {});
  getJson("/api/biz/manage").then((m) => {
    const lead = (m.companies || []).filter((c) => c.numbers);
    if (!lead.length) return;
    const t = m.totals, all = [];
    for (const c of m.companies) for (const x of c.needs) all.push({ ...x, c });
    all.sort((a, b) => Number(b.urgent) - Number(a.urgent));
    const stat = (label, value, sub) => h("div", { class: "li-bizstat" }, h("span", { text: label }), h("b", { text: value }), sub ? h("small", { text: sub }) : null);
    overview.replaceChildren(h("section", { class: "li-card li-mybiz" },
      cardHead("My business", h("span", { class: "li-soft", text: plural(m.companies.length, "company", "companies") })),
      h("div", { class: "li-bizstats" },
        stat("Sales, 30 days", money(t.revenue30), lead.length > 1 ? `across ${lead.length} companies` : ""),
        stat("Owed to you", money(t.owed), "unpaid invoices"),
        stat("Payroll", money(t.payroll), "each payday"),
        stat("Team", String(t.team), `${m.companies.reduce((a, c) => a + (c.role === "employee" ? 0 : c.online), 0)} online now`)),
      all.length ? h("div", {}, h("h3", { class: "li-sub", text: `Needs you (${all.length})` }),
        h("div", { class: "li-needs" }, ...all.slice(0, 8).map((x) => h("a", { class: `li-need${x.urgent ? " urgent" : ""}`, href: x.href || `#/m/${x.c.id}/${x.tab}`, onclick: () => { if (x.section) try { localStorage.setItem(`biztools:${x.c.id}`, x.section); } catch { /* private window */ } } },
          coLogo(x.c, 28), h("div", {}, h("b", { text: x.text }), h("small", { text: x.c.name })), h("span", { "aria-hidden": "true", text: "›" })))),
        all.length > 8 ? h("small", { class: "li-soft", text: `+ ${all.length - 8} more in your companies' HQs` }) : null)
        : h("p", { class: "li-soft", text: "✓ Nothing needs you right now." })));
  }).catch(() => {});
  el.append(helperHost, h("div", { class: "li-companies" }, overview,
    card(cardHead("My companies", h("span", { class: "li-head-btns" }, h("a", { class: "btn btn-secondary", href: "#/portfolio", text: "My shares" }), h("a", { class: "btn btn-secondary", href: "#/partners", text: "Partners" }))), mine),
    card(cardHead("Find companies"), find)));
  let helper = null, alive = true;
  import("/js/stocks.js").then(({ mountStocks }) => { if (alive) helper = mountStocks(helperHost, { toast, bare: true, tab: "none", keep: true }); }).catch(() => {});
  (async () => {
    let data;
    try { data = await getJson("/api/stocks"); } catch (e) { mine.replaceChildren(empty(e.message)); return; }
    if (!alive) return;
    const list = (data.companies || []).filter((c) => ["founder", "cofounder", "employee"].includes(c.role));
    const r = data.rules || {};
    const role = { founder: "Founder", cofounder: "Co-Founder", employee: "Employee" };
    const startBtn = btn("+ Start a company", () => helper?.found?.(), "primary");
    mine.replaceChildren(
      list.length ? h("div", { class: "li-co-grid" }, ...list.map((c) => h("article", { class: "li-co" },
        h("div", { class: "li-co-top" }, coLogo(c, 56), h("span", { class: "li-co-needs", "data-cid": String(c.id) })),
        h("b", { text: c.name }), h("small", { text: `${role[c.role]} · ${c.ticker}` }),
        h("small", { class: c.change24 >= 0 ? "up" : "down", text: `Share ${money(c.price)} (${c.change24 >= 0 ? "+" : ""}${(c.change24 * 100).toFixed(1)}%)` }),
        h("div", { class: "li-co-btns" }, h("a", { class: "btn btn-primary", href: `#/m/${c.id}`, text: "Open HQ" }), h("a", { class: "btn btn-secondary", href: `#/c/${c.id}`, text: "Page" }))))) : empty("You don't run or work at a company yet. Start one, or find a job in Jobs."),
      h("div", { class: "li-co-foot" }, startBtn, h("small", { class: "li-soft", text: r.maxCompanies == null ? "Start as many as you like." : `${r.companies} of ${r.maxCompanies} company slots used. Galaxy+ has 3 and Galaxy Pro+ has 5.` })));
    // how many things need you in each company (from the company HQ)
    getJson("/api/biz/manage").then((m) => {
      for (const x of m.companies || []) {
        const slot = mine.querySelector(`.li-co-needs[data-cid="${x.id}"]`);
        if (slot && x.needs.length) { slot.className = "li-chip warn"; slot.textContent = `${x.needs.length} ${x.needs.length === 1 ? "thing needs" : "things need"} you`; slot.title = x.needs.map((n) => n.text).join("\n"); }
      }
    }).catch(() => {});
  })();
  loadCss("rep");
  safeMount(find, "rep", "mountSearchFilters", { ...ctx, onOpen: (id) => { location.hash = `#/c/${id}`; } });
  return () => { alive = false; helper?.(); };
}

// ---------- a profile ----------
export function mountProfile(el, ctx) {
  const { toast } = ctx;
  let alive = true;
  const root = h("div", { class: "li-2col profile" });
  el.append(root);
  async function load() {
    let xuid = ctx.arg;
    if (!xuid || xuid === "me") {
      const my = await getJson("/api/biz/people/me").catch(() => null);
      if (!my?.linked) { root.replaceChildren(card(empty("Link your Minecraft account on galaxymc.us to get your business profile."))); return; }
      xuid = my.xuid;
    }
    let d;
    try { d = await getJson(`/api/biz/people/${encodeURIComponent(xuid)}`); } catch (e) { root.replaceChildren(card(empty(e.message || "That profile isn't here."))); return; }
    if (!alive) return;
    const p = d.person;
    const person = { xuid: p.xuid, following: d.following, me: d.own };
    const top = h("section", { class: "li-card li-profile" },
      h("div", { class: "li-banner", style: p.banner ? `background-image:url('${p.banner}')` : "" }),
      h("div", { class: "li-profile-face" }, face(p, 132)),
      d.own ? h("button", { type: "button", class: "li-edit", "aria-label": "Edit intro", text: "✎ Edit", onclick: () => editIntro(toast, load) }) : null,
      h("div", { class: "li-profile-body" },
        h("h1", { text: p.name }),
        h("p", { class: "li-headline", text: p.headline }),
        h("p", { class: "li-soft" }, [p.location, `${plural(p.followers, "follower")}`, `${plural(p.following, "following", "following")}`, p.hours ? `${p.hours} hours on GalaxySMP` : null].filter(Boolean).join(" · ")),
        p.openToWork ? h("div", { class: "li-otw-box" }, h("b", { text: "Open to work" }), h("small", { text: p.status || "Looking for a job at a company." })) : null,
        p.hiring ? h("a", { class: "li-otw-box hiring", href: "#/jobs" }, h("b", { text: "#Hiring" }), h("small", { text: `${plural(p.hiring, "open job")} at ${p.name}'s companies. See jobs →` })) : null,
        h("div", { class: "li-profile-btns" },
          d.own ? btn("Create a post", () => composer({ toast, companies: d.experience.filter((j) => j.title === "Founder" || j.title === "Co-Founder").map((j) => j.company), onDone: (id) => { location.hash = `#/post/${id}`; } }), "primary") : followBtn(person, toast),
          !d.own && p.userId ? h("a", { class: "btn btn-secondary", href: `https://galaxymc.us/community#dm-${p.userId}`, target: "_blank", rel: "noopener", text: "Message" }) : null,
          !d.own && d.linked ? inviteBtn(p, toast) : null,
          d.own ? btn(p.hasIntro ? "Edit profile" : "Set up your profile", () => editIntro(toast, load)) : null,
          btn("Share profile", async () => { const url = `${location.origin}${location.pathname}#/in/${encodeURIComponent(p.xuid)}`; try { if (navigator.share) await navigator.share({ title: p.name, url }); else { await navigator.clipboard.writeText(url); toast?.("Link copied."); } } catch { /* cancelled */ } }))));
    if (d.own) top.append(h("p", { class: "li-soft li-synced" }, "Your picture and banner are your GalaxySMP ones. ", h("a", { href: SITE_PROFILE, target: "_blank", rel: "noopener", text: "Change them on galaxymc.us" })));
    const sections = [top];
    if (d.own) sections.push(viewsCard(toast));
    if (p.about || d.own) sections.push(card(cardHead("About"), p.about ? h("p", { class: "li-about", text: p.about }) : empty("Tell people what you do and what you're good at.")));
    sections.push(card(cardHead("Activity", h("span", { class: "li-soft", text: plural(p.posts, "post") })),
      d.activity.length ? h("div", { class: "li-activity" }, ...d.activity.map((a) => h("a", { class: "li-act-item", href: `#/post/${a.id}` },
        a.cover ? h("img", { src: a.cover, alt: "", loading: "lazy" }) : null,
        h("div", {}, h("small", { text: `${p.name} posted · ${ago(a.createdAt)}` }), h("p", { text: a.caption || a.title }), h("small", { text: `👍 ${a.hearts} · ${plural(a.comments, "comment")}` })))))
        : empty(d.own ? "You haven't posted yet." : `${p.name} hasn't posted yet.`),
      p.posts > d.activity.length ? h("a", { class: "li-more", href: `#/feed/${encodeURIComponent(p.xuid)}`, text: "Show all posts →" }) : null));
    sections.push(card(cardHead("Experience"), d.experience.length ? h("div", { class: "li-exp" }, ...d.experience.map((j) => h("a", { class: "li-exp-item", href: `#/c/${j.company.id}` },
      coLogo(j.company, 48), h("div", {}, h("b", { text: j.title }), h("span", { text: j.company.name }), h("small", { text: [since(j.since) ? `${since(j.since)} – Present` : "", j.company.industry].filter(Boolean).join(" · ") })))))
      : empty(d.own ? "Start a company or get a job, and it shows here by itself." : "No companies yet.")));
    if (p.skills.length || d.own) sections.push(card(cardHead("Skills", h("span", { class: "li-soft", text: d.own ? "People you work with can endorse these" : "Tap + to endorse" })),
      p.endorsements.length ? h("div", { class: "li-endorse" }, ...p.endorsements.map((e) => skillRow(e, p, d, toast))) : empty("Add skills in Edit profile.")));
    sections.push(recsCard(p, d, toast, load));
    const side = [];
    side.push(card(cardHead("Profile"), h("div", { class: "li-facts" },
      h("div", {}, h("span", { text: "Member since" }), h("b", { text: since(p.memberSince) || "—" })),
      p.languages ? h("div", {}, h("span", { text: "Languages" }), h("b", { text: p.languages })) : null,
      h("div", {}, h("span", { text: "Last seen" }), h("b", { text: p.lastSeen ? ago(p.lastSeen) : "—" })))));
    if (d.alsoViewed?.length) side.push(card(cardHead("People also viewed"), h("div", { class: "li-people" }, ...d.alsoViewed.map((x) => personRow(x, toast)))));
    if (d.coworkers.length) side.push(card(cardHead("Works with"), h("div", { class: "li-people" }, ...d.coworkers.map((x) => personRow(x, toast)))));
    root.replaceChildren(h("div", { class: "li-mid wide" }, ...sections), h("aside", { class: "li-right" }, ...side));
  }
  load();
  return () => { alive = false; };
}
// "Invite to apply": only shows when you run a company with an open job
function inviteBtn(p, toast) {
  const b = btn("💼 Invite to apply", async () => {
    let jobs = [];
    try { jobs = (await getJson("/api/biz/manage/jobs/open")).jobs; } catch (e) { toast?.(e.message); return; }
    if (!jobs.length) { toast?.("Post a job in your company's HQ (Team > Jobs) first."); return; }
    const sel = h("select", { class: "input" }, ...jobs.map((j) => h("option", { value: String(j.id), text: `${j.title} at ${j.company.name}${j.wage ? ` (${money(j.wage)} a payday)` : ""}` })));
    openDialog({ title: `Invite ${p.name} to apply`, body: h("div", { class: "form" }, field("Which job?", sel, `${p.name} gets a notification with a link to the job.`)),
      actions: [{ label: "Cancel" }, { label: "Send invite", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/jobs/${sel.value}/invite`, { xuid: p.xuid }); toast?.(r.message); } }] });
  });
  b.hidden = true;
  getJson("/api/biz/manage/jobs/open").then((d) => { b.hidden = !d.jobs?.length; }).catch(() => {});
  return b;
}

// one skill with its endorsements: others can tap + to endorse (or take it back)
function skillRow(e, p, d, toast) {
  const count = h("small", {});
  const b = d.own || !d.linked ? null : h("button", { type: "button", class: "li-endorse-btn" });
  const draw = () => {
    count.textContent = e.count ? plural(e.count, "endorsement") : d.own ? "No endorsements yet" : "";
    if (b) { b.textContent = e.mine ? "✓ Endorsed" : "+ Endorse"; b.setAttribute("aria-pressed", String(e.mine)); b.setAttribute("aria-label", `${e.mine ? "Remove endorsement for" : "Endorse"} ${e.skill}`); }
  };
  b?.addEventListener("click", async () => {
    b.disabled = true;
    try { const r = await postJson(`/api/biz/people/${encodeURIComponent(p.xuid)}/endorse`, { skill: e.skill, on: !e.mine }); e.count = r.count; e.mine = r.mine; draw(); if (e.mine) toast?.(`You endorsed ${p.name} for ${e.skill}.`); }
    catch (err) { toast?.(err.message); }
    b.disabled = false;
  });
  draw();
  return h("div", { class: "li-endorse-row" }, h("div", {}, h("b", { text: e.skill }), count), b);
}

// Recommendations: written by people who know their work. The person can hide any from their profile.
function recsCard(p, d, toast, reload) {
  const recs = d.recommendations || [];
  const mineAlready = recs.find((r) => r.mine);
  const write = d.canRecommend ? btn(mineAlready ? "Edit your recommendation" : `Recommend ${p.name}`, () => recommendDialog(p, mineAlready, toast, reload)) : null;
  const list = recs.length ? h("div", { class: "li-recs" }, ...recs.map((r) => h("article", { class: `li-rec${r.hidden ? " hidden" : ""}` },
    h("a", { class: "li-rec-who", href: `#/in/${encodeURIComponent(r.author.xuid)}` }, face(r.author, 40), h("div", {}, h("b", { text: r.author.name }), h("small", { text: `${r.relation} · ${since(r.at)}` }))),
    h("p", { text: r.body }),
    d.own ? h("button", { type: "button", class: "li-link", text: r.hidden ? "Show on my profile" : "Hide from my profile", onclick: async () => {
      try { await postJson(`/api/biz/recommendations/${r.id}`, { hidden: !r.hidden }); toast?.(r.hidden ? "It's on your profile again." : "Hidden from your profile."); reload(); } catch (e) { toast?.(e.message); }
    } }) : null,
    r.hidden ? h("small", { class: "li-soft", text: "Only you can see this one." }) : null)))
    : empty(d.own ? "No recommendations yet. Ask someone you've worked with to write one from your profile." : `No one has recommended ${p.name} yet.`);
  return card(cardHead("Recommendations", h("span", { class: "li-soft", text: recs.filter((r) => !r.hidden).length ? plural(recs.filter((r) => !r.hidden).length, "recommendation") : "" })), list, write ? h("div", { class: "li-card-foot" }, write) : null);
}
function recommendDialog(p, mine, toast, reload) {
  const REL = ["Worked together", "Managed them", "Was managed by them", "Customer", "Business partner", "Friend on the server"];
  const rel = h("select", { class: "input" }, ...REL.map((r) => h("option", { value: r, text: r, selected: mine?.relation === r })));
  const body = h("textarea", { class: "input", rows: 5, maxlength: 600, placeholder: `What is ${p.name} great at? What was it like working with them?` }); body.value = mine?.body || "";
  const actions = [{ label: "Cancel" }];
  if (mine) actions.push({ label: "Delete", onClick: async () => { await postJson(`/api/biz/people/${encodeURIComponent(p.xuid)}/recommend`, { remove: true }); toast?.("Recommendation deleted."); reload(); } });
  actions.push({ label: mine ? "Save" : "Post recommendation", kind: "primary", onClick: async () => {
    await postJson(`/api/biz/people/${encodeURIComponent(p.xuid)}/recommend`, { relation: rel.value, body: body.value });
    toast?.(`Recommendation ${mine ? "saved" : `posted on ${p.name}'s profile`}.`); reload();
  } });
  openDialog({ title: `Recommend ${p.name}`, body: h("div", { class: "form" }, field("How do you know them?", rel), field("Recommendation", body, "Shown on their profile with your name. They can hide it.")), actions });
}

// Who viewed your profile (only you see this). Private browsing hides your name when you look at others.
function viewsCard(toast) {
  const box = card(cardHead("Analytics"), empty("Loading…"));
  const draw = (v) => {
    const max = Math.max(1, ...v.chart.map((c) => c.n));
    const diff = v.views30 - v.prev30;
    const priv = h("input", { type: "checkbox", checked: v.privateViews });
    priv.addEventListener("change", async () => { try { draw(await postJson("/api/biz/people/me/views", { privateViews: priv.checked })); toast?.(priv.checked ? "You now browse privately." : "People can see when you view them."); } catch (e) { toast?.(e.message); } });
    box.replaceChildren(cardHead("Analytics", h("span", { class: "li-soft", text: "👁 Private to you" })),
      h("div", { class: "li-analytics" },
        h("div", {}, h("b", { text: String(v.views30) }), h("span", { text: "profile views" }),
          h("small", { class: diff >= 0 ? "up" : "down", text: v.prev30 || v.views30 ? `${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff)} vs the 30 days before` : "Last 30 days" })),
        h("div", {}, h("b", { text: String(v.impressions || 0) }), h("span", { text: "post impressions" }), h("small", { text: "Your posts from the last 30 days" }))),
      h("h3", { class: "li-sub", text: "Who viewed your profile" }),
      h("div", { class: "li-views-chart", role: "img", "aria-label": `Profile views, last 14 days: ${v.chart.map((c) => c.n).join(", ")}` },
        ...v.chart.map((c) => h("i", { style: `--h:${Math.round((c.n / max) * 100)}%`, title: `${c.day}: ${c.n}` }))),
      v.viewers.length ? h("div", { class: "li-people" }, ...v.viewers.slice(0, 8).map((x) => personRow({ ...x, why: `Viewed ${ago(x.at)}${/^\d/.test(ago(x.at)) ? " ago" : ""}` }, toast))) : empty("No one yet. Posting and following people brings visitors."),
      v.hidden ? h("small", { class: "li-soft", text: `+ ${plural(v.hidden, "person", "people")} browsing privately` }) : null,
      h("label", { class: "li-check" }, priv, h("span", { text: "Browse privately (people you view won't see your name)" })));
  };
  getJson("/api/biz/people/me/views").then(draw).catch((e) => box.replaceChildren(cardHead("Who viewed your profile"), empty(e.message)));
  return box;
}

async function editIntro(toast, done) {
  let t;
  try { t = await getJson("/api/biz/talent/me"); } catch (e) { toast?.(e.message); return; }
  if (!t.linked) { toast?.("Link your Minecraft account first."); return; }
  const p = t.profile || {};
  const lim = t.limits || { headline: 80, about: 1500 };
  const headline = h("input", { class: "input", maxlength: lim.headline, value: p.headline || "", placeholder: "Founder at Galaxy Burgers | Builder | Redstone engineer" });
  const about = h("textarea", { class: "input", rows: 5, maxlength: lim.about, placeholder: "What you do, what you're good at and what you're looking for." }); about.value = p.about || "";
  const skills = h("input", { class: "input", value: (p.skills || []).join(", "), placeholder: "Building, Redstone, Sales" });
  const location = h("input", { class: "input", maxlength: 60, value: p.location || "", placeholder: "Spawn town" });
  const open = h("input", { type: "checkbox", checked: Boolean(p.available) });
  const status = h("input", { class: "input", maxlength: 60, value: p.statusText || "", placeholder: "Looking for a builder job" });
  openDialog({ title: "Edit profile", body: h("div", { class: "form" },
    field("Headline", headline, "One line under your name."), field("About", about), field("Skills", skills, "Separate with commas."), field("Location", location),
    h("label", { class: "li-check" }, open, h("span", { text: "Open to work (companies see it on your profile)" })), field("Status", status),
    h("p", { class: "li-soft" }, "Your profile picture and banner are the same as on GalaxySMP. ", h("a", { href: SITE_PROFILE, target: "_blank", rel: "noopener", text: "Change them on galaxymc.us" }))),
  actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
    const body = { headline: headline.value, about: about.value, skills: skills.value.split(",").map((s) => s.trim()).filter(Boolean), categories: p.categories || [], location: location.value,
      languages: p.languages || "", statusText: status.value, available: open.checked, listed: p.listed !== false };
    await postJson("/api/biz/talent/me", body);
    toast?.("Profile saved."); done?.();
  } }] });
}

// ---------- one post ----------
export function mountPost(el, ctx) {
  const id = Number(ctx.arg);
  const box = h("div", { class: "li-single" });
  el.append(h("a", { class: "bp-back", href: "#/home", text: "← Back to feed" }), box);
  getJson(`/api/biz/showcase/${id}`).then((d) => box.replaceChildren(postCard(d.post || d.item || d, ctx, { full: true }))).catch((e) => box.replaceChildren(card(empty(e.message || "That post isn't here any more."))));
}
// all posts by one person (#/feed/<xuid>)
export function mountPersonFeed(el, ctx) {
  const host = h("div", {});
  el.append(h("div", { class: "li-single" }, h("a", { class: "bp-back", href: `#/in/${encodeURIComponent(ctx.arg)}`, text: "← Back to profile" }), host));
  return feedList(host, `feed=new&by=${encodeURIComponent(ctx.arg)}`, ctx);
}
// the Posts tab of a company page
export function mountCompanyPosts(el, { companyId, canPost, toast }) {
  const host = h("div", {});
  el.append(canPost ? h("div", { class: "li-center", style: "margin-bottom:12px" }, btn("Create a post", () => composer({ toast, companies: [{ id: companyId, name: "This company" }], companyId, onDone: () => feedList(host, `feed=new&company=${companyId}`, { toast }) }), "primary")) : null, host);
  return feedList(host, `feed=new&company=${companyId}`, { toast }, { emptyText: "This company hasn't posted yet." });
}
