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
const btn = (text, onclick, kind = "secondary", extra = {}) => h("button", { type: "button", class: `btn btn-${kind}`, text, onclick, ...extra });

// a round picture: their uploaded photo, else their Minecraft head, else their first letter
export function face(p, size = 48) {
  const src = p?.avatar || p?.head;
  const letter = String(p?.name || "?").trim().charAt(0).toUpperCase();
  const el = h("span", { class: "li-face", style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`, "aria-hidden": "true", text: src ? "" : letter });
  if (src) { const img = h("img", { src, alt: "", loading: "lazy" }); img.addEventListener("error", () => { img.remove(); el.textContent = letter; }); el.append(img); }
  return el;
}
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
export function postCard(p, ctx, { full = false } = {}) {
  const toast = ctx.toast;
  const author = { name: p.author.name, head: `/api/head/${encodeURIComponent(p.author.xuid)}?g=1` };
  const likeBtn = h("button", { type: "button", class: "li-act" });
  const countLine = h("div", { class: "li-counts" });
  const drawCounts = () => {
    likeBtn.textContent = p.mine.hearted ? "👍 Liked" : "👍 Like";
    likeBtn.setAttribute("aria-pressed", String(Boolean(p.mine.hearted)));
    countLine.replaceChildren(p.hearts ? h("span", { text: `👍 ${p.hearts}` }) : h("span"), p.comments ? h("span", { text: plural(p.comments, "comment") }) : null);
  };
  likeBtn.addEventListener("click", async () => {
    const on = !p.mine.hearted;
    p.mine.hearted = on; p.hearts += on ? 1 : -1; drawCounts();
    try { const r = await postJson(`/api/biz/showcase/${p.id}/heart`, { on }); p.hearts = r.hearts; p.mine.hearted = r.hearted; } catch (e) { p.mine.hearted = !on; p.hearts += on ? -1 : 1; toast?.(e.message); }
    drawCounts();
  });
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
    countLine,
    h("div", { class: "li-actions" }, likeBtn,
      h("button", { type: "button", class: "li-act", text: "💬 Comment", onclick: openComments }),
      h("button", { type: "button", class: "li-act", text: "↗ Share", onclick: async () => {
        const url = `${location.origin}${location.pathname}#/post/${p.id}`;
        try { if (navigator.share) await navigator.share({ title: p.title, url }); else { await navigator.clipboard.writeText(url); toast?.("Link copied."); } } catch { /* cancelled */ }
      } })),
    comments);
  drawCounts();
  return art;
}
function reportDialog(p, toast) {
  const reasons = ["Spam or advertising", "Inappropriate picture", "Stolen or copied work", "Personal information", "Other"];
  const sel = h("select", { class: "input" }, ...reasons.map((r) => h("option", { value: r, text: r })));
  openDialog({ title: "Report this post", body: h("div", { class: "form" }, field("Why?", sel)), actions: [{ label: "Cancel" }, { label: "Report", kind: "primary", onClick: async () => {
    await postJson(`/api/biz/showcase/${p.id}/report`, { reason: sel.value }); toast?.("Thanks. Staff will take a look.");
  } }] });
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
      list.append(...d.items.map((p) => postCard(p, ctx)));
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
          h("a", { href: "#/network/following" }, h("span", { text: "Following" }), h("b", { text: String(my.following) }))),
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
      const q = h("input", { class: "input", type: "search", placeholder: "Search people by name, headline or skill", "aria-label": "Search people", maxlength: 40 });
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
  const side = h("aside", { class: "li-left" });
  const main = h("div", { class: "li-mid wide" });
  el.append(h("div", { class: "li-2col" }, side, main));
  const myJobs = h("div", {});
  side.append(card(cardHead("My jobs"), myJobs),
    card(cardHead("Hiring?"), h("p", { class: "li-soft", text: "Post a job from your company: open it, then Team > Jobs. Applicants show up there." }), h("a", { class: "btn btn-secondary", href: "#/companies", text: "My companies" })));
  loadCss("team");
  safeMount(myJobs, "team", "mountMyJobs", ctx).then(() => { if (!myJobs.textContent.trim()) myJobs.replaceChildren(empty("You don't work at a company yet. Apply below.")); });
  const q = h("input", { class: "input", type: "search", placeholder: "Search jobs, companies or industries", "aria-label": "Search jobs", maxlength: 40 });
  const list = h("div", { class: "li-jobs" }, empty("Loading jobs…"));
  main.append(card(q), card(cardHead("Open jobs"), list));
  let jobs = [];
  const draw = () => {
    const v = q.value.trim().toLowerCase();
    const shown = jobs.filter((j) => !v || `${j.title} ${j.company.name} ${j.company.industry} ${j.description}`.toLowerCase().includes(v));
    list.replaceChildren(...(shown.length ? shown.map((j) => h("article", { class: "li-job" },
      h("a", { href: `#/c/${j.company.id}` }, coLogo(j.company, 52)),
      h("div", { class: "li-job-main" },
        h("b", { text: j.title }), h("a", { href: `#/c/${j.company.id}`, text: j.company.name }),
        h("small", { text: [j.wage ? `${money(j.wage)} per payday` : "Wage not set", j.questions.length ? `${j.questions.length}-question form` : "Easy apply", `posted ${ago(j.at)} ago`].join(" · ").replace("now ago", "just now") }),
        j.description ? h("p", { text: j.description }) : null),
      h("div", { class: "li-job-side" }, j.applied ? h("span", { class: `li-chip ${j.applied === "accepted" ? "ok" : ""}`, text: j.applied === "accepted" ? "Hired" : j.applied === "declined" ? "Not this time" : "Applied" })
        : j.canApply ? btn("Apply", async () => { const { applyDialog } = await import("/biz/industry.js"); applyDialog(j, j.company.id, async (r) => { toast?.(r.message || "Application sent."); j.applied = "pending"; draw(); }); }, "primary") : null)))
      : [empty(jobs.length ? "No jobs match that search." : "No companies are hiring right now. Check back soon.")]));
  };
  q.addEventListener("input", draw);
  getJson("/api/industry/openings").then((d) => { jobs = d.jobs || []; draw(); }).catch((e) => list.replaceChildren(empty(e.message || "Jobs couldn't load.")));
}

// ---------- Companies ----------
export function mountCompanies(el, ctx) {
  const { toast } = ctx;
  const mine = h("div", {}, empty("Loading…"));
  const find = h("div", {});
  const helperHost = h("div", { hidden: true });
  el.append(helperHost, h("div", { class: "li-companies" },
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
        h("div", { class: "li-co-top" }, coLogo(c, 56), c.todo ? h("span", { class: "li-chip warn", text: "Needs you" }) : null),
        h("b", { text: c.name }), h("small", { text: `${role[c.role]} · ${c.ticker}` }),
        h("small", { class: c.change24 >= 0 ? "up" : "down", text: `Share ${money(c.price)} (${c.change24 >= 0 ? "+" : ""}${(c.change24 * 100).toFixed(1)}%)` }),
        h("div", { class: "li-co-btns" }, h("a", { class: "btn btn-primary", href: `#/m/${c.id}`, text: c.role === "employee" ? "Open" : "Manage" }), h("a", { class: "btn btn-secondary", href: `#/c/${c.id}`, text: "Page" }))))) : empty("You don't run or work at a company yet. Start one, or find a job in Jobs."),
      h("div", { class: "li-co-foot" }, startBtn, h("small", { class: "li-soft", text: r.maxCompanies == null ? "Start as many as you like." : `${r.companies} of ${r.maxCompanies} company slots used. Galaxy+ has 3 and Galaxy Pro+ has 5.` })));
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
        h("div", { class: "li-profile-btns" },
          d.own ? btn("Create a post", () => composer({ toast, companies: d.experience.filter((j) => j.title === "Founder" || j.title === "Co-Founder").map((j) => j.company), onDone: (id) => { location.hash = `#/post/${id}`; } }), "primary") : followBtn(person, toast),
          d.own ? btn(p.hasIntro ? "Edit profile" : "Set up your profile", () => editIntro(toast, load)) : null,
          btn("Share profile", async () => { const url = `${location.origin}${location.pathname}#/in/${encodeURIComponent(p.xuid)}`; try { if (navigator.share) await navigator.share({ title: p.name, url }); else { await navigator.clipboard.writeText(url); toast?.("Link copied."); } } catch { /* cancelled */ } }))));
    const sections = [top];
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
    if (p.skills.length || d.own) sections.push(card(cardHead("Skills"), p.skills.length ? h("div", { class: "li-skills" }, ...p.skills.map((s) => h("span", { class: "li-chip", text: s }))) : empty("Add skills in Edit profile.")));
    const side = [];
    side.push(card(cardHead("Profile"), h("div", { class: "li-facts" },
      h("div", {}, h("span", { text: "Member since" }), h("b", { text: since(p.memberSince) || "—" })),
      p.languages ? h("div", {}, h("span", { text: "Languages" }), h("b", { text: p.languages })) : null,
      h("div", {}, h("span", { text: "Last seen" }), h("b", { text: p.lastSeen ? ago(p.lastSeen) : "—" })))));
    if (d.coworkers.length) side.push(card(cardHead("Works with"), h("div", { class: "li-people" }, ...d.coworkers.map((x) => personRow(x, toast)))));
    root.replaceChildren(h("div", { class: "li-mid wide" }, ...sections), h("aside", { class: "li-right" }, ...side));
  }
  load();
  return () => { alive = false; };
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
  let avatar, banner;
  const pic = (label, set) => btn(label, async () => { try { const { pickImage } = await import("/biz/images.js"); const x = await pickImage({ maxEdge: label.includes("banner") ? 1600 : 512 }); if (x) { set(x.id); toast?.("Photo ready. Save to use it."); } } catch (e) { toast?.(e.message); } });
  openDialog({ title: "Edit profile", body: h("div", { class: "form" },
    field("Headline", headline, "One line under your name."), field("About", about), field("Skills", skills, "Separate with commas."), field("Location", location),
    h("label", { class: "li-check" }, open, h("span", { text: "Open to work (companies see it on your profile)" })), field("Status", status),
    h("div", { class: "li-head-btns" }, pic("Change profile photo", (id) => { avatar = id; }), pic("Change banner", (id) => { banner = id; }))),
  actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
    const body = { headline: headline.value, about: about.value, skills: skills.value.split(",").map((s) => s.trim()).filter(Boolean), categories: p.categories || [], location: location.value,
      languages: p.languages || "", statusText: status.value, available: open.checked, listed: p.listed !== false };
    if (avatar) body.avatarImage = avatar;
    if (banner) body.bannerImage = banner;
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
