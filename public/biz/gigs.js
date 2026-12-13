// Galaxy Business: projects and gigs (the freelance job board with safe payments).
//   mountProjects(el, ctx)    a top-level page. ctx = { me, biz, toast, arg, go }. arg: "" = the board, "<id>" = a project, "my" = My work,
//                             "g<id>" = a gig tracker, "i<id>" = a direct-hire invitation.
//   mountGigWidget(el, ctx)   a compact "needs your action" list for Home (leaves el empty when there is nothing to do).
//   mountGigsAdmin(el, ctx)   staff: the disputes queue.
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { moneyExact } from "/js/money.js";
import { pickImage } from "/biz/images.js";

if (!document.querySelector('link[href="/biz/gigs.css"]')) document.head.append(h("link", { rel: "stylesheet", href: "/biz/gigs.css" }));

const BASE = "#/projects";
const usd = (c) => moneyExact(c);
const cents = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "")) * 100);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ago = (iso) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
const left = (iso) => {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return "now";
  const d = Math.floor(ms / 864e5), hrs = Math.floor((ms % 864e5) / 36e5);
  return d >= 1 ? `${d}d ${hrs}h` : hrs >= 1 ? `${hrs}h` : "under an hour";
};
const dateText = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const budgetText = (b) => (b.fixed ? usd(b.min) : `${usd(b.min)} to ${usd(b.max)}`);
const CATEGORIES = ["Building", "Redstone", "Terraforming", "Pixel art", "Commands & plugins", "Design", "Writing", "Trading", "Management", "Other"];
const COVERS = { Building: ["#f97316", "#ec4899"], Redstone: ["#ef4444", "#7c3aed"], Terraforming: ["#10b981", "#0ea5e9"], "Pixel art": ["#8b5cf6", "#ec4899"], "Commands & plugins": ["#0ea5e9", "#6366f1"],
  Design: ["#f43f5e", "#f59e0b"], Writing: ["#14b8a6", "#6366f1"], Trading: ["#22c55e", "#0ea5e9"], Management: ["#64748b", "#0ea5e9"], Other: ["#a855f7", "#f97316"] };
const cover = (cat) => { const [a, b] = COVERS[cat] || COVERS.Other; return `background:linear-gradient(135deg, ${a}, ${b})`; };
const AVATARS = [["#f97316", "#ec4899"], ["#0ea5e9", "#6366f1"], ["#10b981", "#0ea5e9"], ["#f43f5e", "#f59e0b"], ["#8b5cf6", "#ec4899"], ["#14b8a6", "#6366f1"]];

// ---------- icons (our own, drawn as lines) ----------
const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5z"/>',
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>', pin: '<path d="M12 21s6.5-5.4 6.5-11A6.5 6.5 0 0 0 5.5 10C5.5 15.6 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
};
function icon(name, size = 16) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "gg-ic" })) s.setAttribute(k, v);
  s.innerHTML = ICONS[name] || "";
  return s;
}

// ---------- small building blocks ----------
const avatar = (name, size = 36) => {
  const [a, b] = AVATARS[[...String(name)].reduce((x, c) => x + c.charCodeAt(0), 0) % AVATARS.length];
  return h("span", { class: "gg-av", style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px;background:linear-gradient(135deg, ${a}, ${b})`, "aria-hidden": "true", text: String(name || "?").trim().charAt(0).toUpperCase() });
};
const pill = (text, tone = "") => h("span", { class: `gg-pill ${tone}`, text });
const verified = () => h("span", { class: "gg-ver", title: "Has paid a freelancer through Galaxy Business before", "aria-label": "Verified client" }, icon("check", 12));
const stars = (avg, n) => (n ? h("span", { class: "gg-rate", title: `${avg} out of 5 from ${plural(n, "review")}` }, icon("star", 13), h("b", { text: String(avg) }), h("span", { text: ` (${n})` })) : null);
const btn = (label, onclick, kind = "", extra = {}) => h("button", { type: "button", class: `gg-btn ${kind}`, onclick, ...extra }, typeof label === "string" ? label : label);
const note = (text, tone = "") => h("p", { class: `gg-note ${tone}`, text });
const skeleton = (n = 3, cls = "") => h("div", { class: `gg-skels ${cls}`, "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: "gg-skel" })));
const empty = (title, text, action) => h("div", { class: "gg-empty" }, h("b", { text: title }), text ? h("span", { text }) : null, action || null);
const failure = (message, retry) => h("div", { class: "gg-error", role: "alert" }, h("b", { text: "That didn't load" }), h("span", { text: message || "Please try again." }), retry ? btn("Try again", retry) : null);
const link = (href, ...kids) => h("a", { class: "gg-link", href }, ...kids);
let uid = 0;
const nid = () => `gg-f${++uid}`;
function fl(label, control, hint) {
  if (!control.id) control.id = nid();
  return h("div", { class: "gg-fl" }, h("label", { for: control.id, text: label }), control, hint ? h("small", { text: hint }) : null);
}
const input = (attrs = {}) => h("input", { class: "input", ...attrs });
const area = (attrs = {}, value = "") => { const t = h("textarea", { class: "input", rows: 5, ...attrs }); t.value = value; return t; };
const selectEl = (options, value) => { const s = h("select", { class: "input" }, ...options.map(([v, t]) => h("option", { value: v, text: t }))); if (value !== undefined) s.value = value; return s; };
function counter(control, max) {
  const c = h("small", { class: "gg-count", text: `0 / ${max}` });
  const upd = () => { c.textContent = `${control.value.length} / ${max}`; c.classList.toggle("over", control.value.length > max); };
  control.addEventListener("input", upd); upd();
  return c;
}
function summary(rows) { return h("dl", { class: "gg-sum" }, ...rows.flatMap(([k, v, strong]) => [h("dt", { text: k }), h("dd", { class: strong ? "strong" : "", text: v })])); }

// A dialog that says exactly what will happen before it happens.
function confirm({ title, text, rows = [], warn, label, kind = "primary", run, then }, cx) {
  const body = h("div", { class: "gg-confirm" }, text ? h("p", { class: "gg-sub", text }) : null, rows.length ? summary(rows) : null, warn ? note(warn, "warn") : null);
  openDialog({ title, body, actions: [{ label: "Cancel" }, { label, kind, onClick: async () => { const r = await run(); cx.toast?.(r?.message || "Done."); await then?.(r); } }] });
}
async function act(path, body, cx, then) {
  try { const r = await postJson(path, body || {}); cx.toast?.(r.message || "Done."); await then?.(r); return r; }
  catch (e) { cx.toast?.(e.message || "That didn't work."); return null; }
}
const goto = (cx, hash) => { if (cx.go) cx.go(hash); else location.hash = hash; };

// ---------- pictures ----------
function picturePicker(max = 3) {
  const list = [];
  const box = h("div", { class: "gg-pics" });
  const draw = () => {
    box.replaceChildren(...list.map((p, i) => h("div", { class: "gg-pic" }, h("img", { src: p.url, alt: "" }), h("button", { type: "button", class: "gg-pic-x", "aria-label": "Remove picture", onclick: () => { list.splice(i, 1); draw(); } }, "×"))),
      list.length < max ? h("button", { type: "button", class: "gg-pic add", onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { const p = await pickImage(); if (p) { list.push(p); draw(); } } catch (err) { alert(err.message || "That picture didn't work."); } finally { b.disabled = false; }
      } }, icon("plus", 18), h("span", { text: "Add" })) : null);
  };
  draw();
  return { el: box, ids: () => list.map((p) => p.id) };
}

// ---------- chat ----------
function chat(scope, ref, cx, { readOnly = false, onRead } = {}) {
  const feed = h("div", { class: "gg-feed", role: "log", "aria-live": "polite" });
  const box = h("textarea", { class: "input", rows: 2, maxlength: 500, placeholder: "Write a message", "aria-label": "Message" });
  const send = btn("Send", async () => {
    const text = box.value.trim(); if (!text) return;
    send.disabled = true;
    try { await postJson(`/api/biz/gig-threads/${scope}/${ref}`, { body: text }); box.value = ""; await load(); } catch (e) { cx.toast?.(e.message); } finally { send.disabled = false; }
  }, "primary");
  const wrap = h("div", { class: "gg-chat" }, feed, h("div", { class: "gg-chat-in" }, box, send));
  let alive = true, timer = null, first = true;
  async function load() {
    try {
      const d = await getJson(`/api/biz/gig-threads/${scope}/${ref}`);
      if (!alive) return;
      const stick = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 40 || first;
      feed.replaceChildren(...(d.messages.length ? d.messages.map((m) => h("div", { class: `gg-msg${m.mine ? " mine" : ""}` }, h("small", { text: `${m.mine ? "You" : m.by} · ${ago(m.at)}` }), h("p", { text: m.body }))) : [h("p", { class: "gg-sub center", text: `Say hello to ${d.with}. Messages here are only seen by the two of you.` })]));
      if (stick) feed.scrollTop = feed.scrollHeight;
      first = false;
      if (d.closed || d.readOnly || readOnly) { box.disabled = true; send.hidden = true; box.placeholder = d.readOnly ? "Staff can read this chat but not write in it" : "This chat is closed"; }
      onRead?.();
    } catch (e) { if (alive) feed.replaceChildren(h("p", { class: "gg-sub center", text: e.message || "Messages didn't load." })); }
  }
  load();
  timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
  return { el: wrap, stop: () => { alive = false; clearInterval(timer); } };
}
function chatDialog(title, scope, ref, cx, onClose) {
  const c = chat(scope, ref, cx);
  const d = openDialog({ title, body: c.el, actions: [{ label: "Close" }] });
  d.dialog.addEventListener("close", () => { c.stop(); onClose?.(); });
}

// =====================================================================================================================
// The page
// =====================================================================================================================
export function mountProjects(el, ctx) {
  el.classList.add("gg");
  const stops = [];
  const view = { alive: true };
  const cx = { ...ctx, view, stops, reload: () => route() };
  const arg = String(ctx.arg || "");
  function route() {
    stops.splice(0).forEach((s) => s?.());
    const root = h("div", { class: "gg-root" });
    el.replaceChildren(root);
    if (!arg) return board(root, cx);
    if (arg === "my" || arg.startsWith("my")) return myWork(root, cx, arg.split("/")[1]);
    if (/^g\d+$/.test(arg)) return gigPage(root, cx, Number(arg.slice(1)));
    if (/^i\d+$/.test(arg)) return invitePage(root, cx, Number(arg.slice(1)));
    if (/^\d+$/.test(arg)) return projectPage(root, cx, Number(arg));
    root.append(empty("We couldn't find that page", "", link(BASE, "Back to projects")));
  }
  route();
  return () => { view.alive = false; stops.splice(0).forEach((s) => s?.()); el.classList.remove("gg"); };
}

const topBar = () => h("nav", { class: "gg-top", "aria-label": "Projects" },
  link(BASE, "Find work"), link(`${BASE}/my`, "My work"));

// ---------- the board ----------
const filters = { cat: "", q: "", budget: "", soon: "", few: false, sort: "new" };
const BUDGETS = [["", "Any budget"], ["0-50", "Under $50"], ["50-200", "$50 to $200"], ["200-1000", "$200 to $1,000"], ["1000-", "$1,000 and up"]];
async function board(root, cx) {
  let meta = null, page = 0, timer = null;
  const grid = h("div", { class: "gg-grid" }), more = h("div", { class: "gg-more" });
  const chips = h("div", { class: "gg-chips", role: "group", "aria-label": "Category" }, ...[["", "All"], ...CATEGORIES.map((c) => [c, c])].map(([v, t]) => h("button", { type: "button", class: "gg-chip", "aria-pressed": String(filters.cat === v), onclick: (e) => { filters.cat = v; chips.querySelectorAll(".gg-chip").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); fetchPage(0); } }, t)));
  const search = input({ type: "search", placeholder: "Search projects and skills", "aria-label": "Search projects", value: filters.q });
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { filters.q = search.value.trim(); fetchPage(0); }, 300); });
  const bud = selectEl(BUDGETS, filters.budget), soon = selectEl([["", "Any deadline"], ["7", "Within a week"], ["30", "Within a month"]], filters.soon), sort = selectEl([["new", "Newest"], ["budget", "Highest budget"], ["few", "Fewest proposals"]], filters.sort);
  const few = h("button", { type: "button", class: "gg-chip", "aria-pressed": String(filters.few), onclick: () => { filters.few = !filters.few; few.setAttribute("aria-pressed", String(filters.few)); fetchPage(0); } }, "Few proposals");
  bud.setAttribute("aria-label", "Budget"); soon.setAttribute("aria-label", "Deadline"); sort.setAttribute("aria-label", "Sort");
  for (const [s, k] of [[bud, "budget"], [soon, "soon"], [sort, "sort"]]) s.addEventListener("change", () => { filters[k] = s.value; fetchPage(0); });
  const post = btn([icon("plus", 16), " Post a project"], () => postDialog(cx, meta), "primary lg");
  root.append(
    h("header", { class: "gg-hero" },
      h("div", {}, h("h1", { text: "Find work or hire talent" }), h("p", { text: "Post what you need or send a proposal. Payments are held safely and only released when the work is approved." })),
      h("div", { class: "gg-hero-actions" }, post, link(`${BASE}/my`, "My work"))),
    chips,
    h("div", { class: "gg-filters" }, search, bud, soon, sort, few),
    grid, more);
  getJson("/api/biz/gigs/meta").then((m) => { meta = m; }).catch(() => {});
  async function fetchPage(p) {
    page = p;
    if (p === 0) grid.replaceChildren(skeleton(6, "cards"));
    more.replaceChildren();
    const qs = new URLSearchParams();
    if (filters.cat) qs.set("cat", filters.cat); if (filters.q) qs.set("q", filters.q); if (filters.soon) qs.set("soon", filters.soon); if (filters.few) qs.set("few", "1"); if (filters.sort !== "new") qs.set("sort", filters.sort);
    if (filters.budget) { const [lo, hi] = filters.budget.split("-"); if (lo) qs.set("min", lo); if (hi) qs.set("max", hi); }
    qs.set("page", String(p));
    try {
      const d = await getJson(`/api/biz/projects?${qs}`);
      if (!cx.view.alive) return;
      if (p === 0) grid.replaceChildren();
      if (!d.projects.length && p === 0) {
        grid.replaceChildren(empty("No projects match yet", "Try another category or clear your filters, or post the first one yourself.", btn("Post a project", () => postDialog(cx, meta), "primary")));
        return;
      }
      grid.append(...d.projects.map((pr) => projectCard(pr)));
      if (d.more) more.append(btn("Show more", () => fetchPage(page + 1)));
    } catch (e) { grid.replaceChildren(failure(e.message, () => fetchPage(0))); }
  }
  fetchPage(0);
}

function clientLine(p) {
  return h("span", { class: "gg-client" }, avatar(p.client.name, 24), h("span", { class: "gg-client-name", text: p.client.name }), p.client.verified ? verified() : null,
    p.company ? h("span", { class: "gg-co", title: p.company.name, text: `${p.company.emoji ? p.company.emoji + " " : ""}${p.company.ticker}` }) : null);
}
function projectCard(p) {
  const img = p.images?.[0];
  return h("a", { class: "gg-card", href: `${BASE}/${p.id}` },
    h("div", { class: "gg-card-cover", style: img ? "" : cover(p.category) }, img ? h("img", { src: img.url, alt: "", loading: "lazy" }) : h("span", { text: p.category }),
      p.visibility === "invite" ? h("span", { class: "gg-card-lock", title: "Invite only" }, icon("lock", 14)) : null,
      p.myProposal ? h("span", { class: "gg-card-flag", text: "Proposal sent" }) : null),
    h("div", { class: "gg-card-body" },
      h("div", { class: "gg-card-meta" }, pill(p.category), h("span", { class: "gg-sub", text: ago(p.createdAt) })),
      h("h3", { text: p.title }),
      h("p", { class: "gg-card-desc", text: p.description }),
      p.skills.length ? h("div", { class: "gg-tags" }, ...p.skills.slice(0, 3).map((s) => h("span", { class: "gg-tag", text: s })), p.skills.length > 3 ? h("span", { class: "gg-tag", text: `+${p.skills.length - 3}` }) : null) : null,
      h("div", { class: "gg-card-foot" }, h("b", { class: "gg-budget", text: budgetText(p.budget) }), h("span", { class: "gg-sub", text: p.deadline ? `Due ${dateText(p.deadline)}` : plural(p.proposals, "proposal") })),
      h("div", { class: "gg-card-client" }, clientLine(p), p.deadline ? h("span", { class: "gg-sub", text: plural(p.proposals, "proposal") }) : null)));
}

// ---------- post a project ----------
function postDialog(cx, meta) {
  if (meta && !meta.linked) { cx.toast?.("Link your Minecraft account on galaxymc.us first, so we know who is posting."); return; }
  const title = input({ maxlength: 80, placeholder: "What do you need?" }), cat = selectEl(CATEGORIES.map((c) => [c, c]), "Building"), desc = area({ maxlength: 1500, placeholder: "Describe the work, the style you like and anything the freelancer should know." });
  const kind = selectEl([["fixed", "Fixed price"], ["range", "Price range"]], "fixed"), lo = input({ inputmode: "decimal", placeholder: "$100" }), hi = input({ inputmode: "decimal", placeholder: "$250" });
  const hiBox = fl("Up to", hi); hiBox.hidden = true;
  kind.addEventListener("change", () => { hiBox.hidden = kind.value !== "range"; loLabel.textContent = kind.value === "range" ? "From" : "Budget"; });
  const loBox = fl("Budget", lo, "From $5 to $20,000"), loLabel = loBox.querySelector("label");
  const due = input({ type: "date" }), skills = input({ placeholder: "Medieval, WorldEdit, Redstone", "aria-describedby": "gg-skill-hint" });
  const pics = picturePicker(3);
  const vis = selectEl([["public", "Anyone can see it"], ["invite", "Invite only"]], "public");
  const co = meta?.companies?.length ? selectEl([["", "Just me"], ...meta.companies.map((c) => [String(c.id), `${c.name} (${c.ticker})`])], "") : null;
  const used = meta ? `${meta.usage.openProjects} of ${meta.limits.openProjects} open projects used.` : "";
  const body = h("div", { class: "gg-form" },
    fl("Title", title), fl("Category", cat), h("div", {}, fl("Description", desc), counter(desc, 1500)),
    h("div", { class: "gg-grid2" }, fl("Pricing", kind), loBox), hiBox,
    h("div", { class: "gg-grid2" }, fl("Deadline (optional)", due), fl("Visible to", vis)),
    fl("Skills", skills, "Up to 8, separated by commas."), fl("Reference pictures (up to 3)", pics.el),
    co ? fl("Post as", co, "Shows the company's badge on your project.") : null, used ? h("p", { class: "gg-sub", text: used }) : null);
  openDialog({ title: "Post a project", body, actions: [{ label: "Cancel" }, { label: "Post project", kind: "primary", onClick: async () => {
    const lo$ = cents(lo.value), hi$ = kind.value === "range" ? cents(hi.value) : null;
    if (!(lo$ > 0)) throw new Error("Enter a budget.");
    const r = await postJson("/api/biz/projects", { title: title.value, category: cat.value, description: desc.value, budgetMinCents: lo$, budgetMaxCents: hi$, deadline: due.value || null,
      skills: skills.value.split(",").map((s) => s.trim()).filter(Boolean), images: pics.ids(), visibility: vis.value, companyId: co?.value ? Number(co.value) : null });
    cx.toast?.(r.message || "Project posted.");
    goto(cx, `${BASE}/${r.id}`);
  } }] });
}

// ---------- a project ----------
const PSTATUS = { open: ["Open", "ok"], hired: ["Filled", "accent"], closed: ["Closed", ""], expired: ["Expired", ""] };
const PROPSTATUS = { sent: ["Sent", ""], shortlisted: ["Shortlisted", "accent"], accepted: ["Hired", "ok"], declined: ["Declined", ""], withdrawn: ["Withdrawn", ""] };
async function projectPage(root, cx, id) {
  root.append(link(BASE, icon("back", 16), " All projects"), skeleton(3));
  let d;
  try { d = await getJson(`/api/biz/projects/${id}`); } catch (e) { root.replaceChildren(link(BASE, icon("back", 16), " All projects"), failure(e.message, () => cx.reload())); return; }
  if (!cx.view.alive) return;
  const p = d.project;
  const reload = () => cx.reload();
  const st = PSTATUS[p.status] || ["", ""];
  const main = h("article", { class: "gg-detail" },
    h("div", { class: "gg-detail-head" }, h("div", { class: "gg-card-meta" }, pill(p.category), pill(st[0], st[1]), p.visibility === "invite" ? pill("Invite only", "warn") : null),
      h("h1", { text: p.title }),
      h("p", { class: "gg-sub", text: `Posted ${ago(p.createdAt)}${p.status === "open" ? ` · closes in ${left(p.expiresAt)}` : ""}` })),
    p.images.length ? h("div", { class: `gg-gallery n${p.images.length}` }, ...p.images.map((i) => h("a", { href: i.url, target: "_blank", rel: "noopener" }, h("img", { src: i.url, alt: "Reference picture", loading: "lazy" })))) : null,
    h("div", { class: "gg-facts" },
      h("div", {}, h("small", { text: "Budget" }), h("b", { text: budgetText(p.budget) })),
      h("div", {}, h("small", { text: "Deadline" }), h("b", { text: p.deadline ? dateText(p.deadline) : "Flexible" })),
      h("div", {}, h("small", { text: "Proposals" }), h("b", { text: String(p.proposals) }))),
    p.skills.length ? h("div", { class: "gg-tags" }, ...p.skills.map((s) => h("span", { class: "gg-tag", text: s }))) : null,
    h("h2", { text: "About this project" }), h("p", { class: "gg-body", text: p.description }));
  const side = h("aside", { class: "gg-side" },
    h("div", { class: "gg-box" }, h("small", { class: "gg-sub", text: "Posted by" }),
      h("div", { class: "gg-who" }, avatar(p.client.name, 48), h("div", {}, h("b", { class: "gg-who-name" }, p.client.name, p.client.verified ? verified() : null),
        p.company ? h("span", { class: "gg-co", text: `${p.company.emoji ? p.company.emoji + " " : ""}${p.company.name}` }) : null, stars(p.clientRating.avg, p.clientRating.count),
        h("span", { class: "gg-sub", text: p.client.completed ? `${plural(p.client.completed, "completed gig")}` : "New client" }))),
      link(`#/talent/${p.client.xuid}`, "View profile")),
    h("div", { class: "gg-box gg-safe" }, icon("shield", 20), h("div", {}, h("b", { text: "Paid safely" }), h("p", { class: "gg-sub", text: "The client puts each milestone's money on hold first. It's released to the freelancer only when the work is approved." }))));
  root.replaceChildren(h("div", { class: "gg-crumbs" }, link(BASE, icon("back", 16), " All projects"), topBar(cx)), h("div", { class: "gg-cols" }, main, side));
  if (d.gigId) side.prepend(h("div", { class: "gg-box" }, h("b", { text: "This project is a gig now" }), link(`${BASE}/g${d.gigId}`, "Open the gig")));
  if (p.mine) clientArea(main, side, d, p, cx, reload);
  else freelancerArea(main, side, d, p, cx, reload);
}

function clientArea(main, side, d, p, cx, reload) {
  const box = h("div", { class: "gg-box" });
  if (p.status === "open") {
    box.append(h("b", { text: "Your project" }), h("div", { class: "gg-stack" },
      p.visibility === "invite" ? btn("Invite someone", () => inviteDialog(p, cx, reload)) : null,
      d.invited?.length ? h("p", { class: "gg-sub", text: `Invited: ${d.invited.map((i) => i.name).join(", ")}` }) : null,
      btn("Close project", () => confirm({ title: "Close this project?", text: "Freelancers who sent a proposal are told it's closed. You can post it again later.", label: "Close project", kind: "danger", run: () => postJson(`/api/biz/projects/${p.id}/close`, {}), then: reload }, cx), "ghost")));
    side.prepend(box);
  }
  const list = h("section", { class: "gg-props" }, h("h2", {}, "Proposals ", h("span", { class: "gg-sub", text: String(d.proposals.length) })));
  if (!d.proposals.length) list.append(empty(p.status === "open" ? "No proposals yet" : "No proposals", p.status === "open" ? "Freelancers can see your project on the board now. You'll get a notification when someone sends a proposal." : ""));
  for (const pr of d.proposals) list.append(proposalCard(pr, p, cx, reload));
  main.append(list);
}
function proposalCard(pr, p, cx, reload) {
  const st = PROPSTATUS[pr.status] || ["", ""];
  const open = p.status === "open" && ["sent", "shortlisted"].includes(pr.status);
  return h("div", { class: `gg-prop${pr.status === "shortlisted" ? " star" : ""}` },
    h("div", { class: "gg-prop-head" }, avatar(pr.freelancer.name, 44), h("div", { class: "gg-prop-who" }, h("b", { text: pr.freelancer.name }), h("span", { class: "gg-sub" }, stars(pr.rating, pr.reviews) || "No reviews yet", ` · ${plural(pr.done, "gig")} done`)),
      h("div", { class: "gg-prop-price" }, h("b", { text: usd(pr.price) }), h("span", { class: "gg-sub", text: `${plural(pr.days, "day")}` })), pill(st[0], st[1])),
    h("p", { class: "gg-body", text: pr.cover }),
    pr.milestones.length ? h("ol", { class: "gg-plan" }, ...pr.milestones.map((m) => h("li", {}, h("span", { text: m.title }), h("b", { text: usd(m.amountCents) }), h("small", { text: `day ${m.days}` })))) : null,
    pr.portfolio ? link(pr.portfolio, icon("link", 14), " View portfolio") : null,
    h("div", { class: "gg-actions" },
      open ? btn("Accept", () => acceptDialog(pr, p, cx, reload), "primary") : null,
      open ? btn(pr.status === "shortlisted" ? "Remove from shortlist" : "Shortlist", () => act(`/api/biz/proposals/${pr.id}/${pr.status === "shortlisted" ? "unshortlist" : "shortlist"}`, {}, cx, reload)) : null,
      ["sent", "shortlisted", "accepted"].includes(pr.status) ? btn([icon("chat", 15), pr.unread ? ` Message (${pr.unread})` : " Message"], () => chatDialog(`Chat with ${pr.freelancer.name}`, "proposal", pr.id, cx, reload)) : null,
      open ? btn("Decline", () => confirm({ title: "Decline this proposal?", text: `${pr.freelancer.name} will be told you're not going ahead with it.`, label: "Decline", kind: "danger", run: () => postJson(`/api/biz/proposals/${pr.id}/decline`, {}), then: reload }, cx), "ghost") : null));
}
function acceptDialog(pr, p, cx, reload) {
  const plan = pr.milestones.length ? pr.milestones : [{ title: p.title, amountCents: pr.price, days: pr.days }];
  const rows = [["Freelancer", pr.freelancer.name], ["Total price", usd(pr.price), true], ["Milestones", plural(plan.length, "milestone")], ...plan.map((m, i) => [`${i + 1}. ${m.title}`, `${usd(m.amountCents)} · day ${m.days}`])];
  confirm({ title: `Hire ${pr.freelancer.name}?`, text: "This starts a gig. Nothing is charged yet: you put each milestone's money on hold when you're ready, and only then does the work begin.",
    rows, warn: "Your other proposals will be declined and the project is marked as filled.", label: "Hire and start the gig", run: async () => { const r = await postJson(`/api/biz/proposals/${pr.id}/accept`, {}); return r; },
    then: (r) => goto(cx, `${BASE}/g${r.gigId}`) }, cx);
}
function inviteDialog(p, cx, reload) {
  const name = input({ placeholder: "Gamertag", maxlength: 40 });
  openDialog({ title: "Invite someone", body: h("div", { class: "gg-form" }, fl("Their gamertag", name, "They get a notification and can send you a proposal.")),
    actions: [{ label: "Cancel" }, { label: "Send invite", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/projects/${p.id}/invite`, { name: name.value }); cx.toast?.(r.message); reload(); } }] });
}

function freelancerArea(main, side, d, p, cx, reload) {
  const mine = d.myProposal;
  if (mine) {
    const st = PROPSTATUS[mine.status] || ["", ""];
    const card = h("div", { class: "gg-box" }, h("div", { class: "gg-row" }, h("b", { text: "Your proposal" }), pill(st[0], st[1])),
      summary([["Your price", usd(mine.price), true], ["Time", plural(mine.days, "day")]]), h("p", { class: "gg-sub", text: mine.cover }),
      h("div", { class: "gg-stack" },
        ["sent", "shortlisted", "accepted"].includes(mine.status) ? btn([icon("chat", 15), mine.unread ? ` Message (${mine.unread})` : " Message the client"], () => chatDialog(`Chat with ${p.client.name}`, "proposal", mine.id, cx, reload)) : null,
        ["sent", "shortlisted"].includes(mine.status) ? btn("Withdraw", () => confirm({ title: "Withdraw your proposal?", text: "You can't send another one for this project afterwards.", label: "Withdraw", kind: "danger", run: () => postJson(`/api/biz/proposals/${mine.id}/withdraw`, {}), then: reload }, cx), "ghost") : null,
        mine.status === "accepted" && d.gigId ? link(`${BASE}/g${d.gigId}`, "Open your gig") : null));
    side.prepend(card);
    return;
  }
  if (p.canPropose) {
    const box = h("div", { class: "gg-box" }, h("b", { text: "Interested?" }), h("p", { class: "gg-sub", text: "Send one proposal. The client can reply, shortlist or accept it." }),
      btn("Send a proposal", () => proposalDialog(p, cx, reload), "primary block"));
    side.prepend(box);
    getJson("/api/biz/gigs/meta").then((m) => { if (!m.linked) { box.replaceChildren(note("Link your Minecraft account on galaxymc.us to send proposals.")); } else { box.append(h("p", { class: "gg-sub", text: `${m.usage.proposalsToday} of ${m.limits.proposalsPerDay} proposals sent today. Fee on payments: ${m.limits.feePct}%.` })); } }).catch(() => {});
  } else if (p.status !== "open") side.prepend(h("div", { class: "gg-box" }, note(`This project is ${PSTATUS[p.status]?.[0].toLowerCase() || "closed"}.`)));
}
function proposalDialog(p, cx, reload) {
  const cover = area({ maxlength: 800, placeholder: "Why are you a good fit? Mention similar work you've done." }), price = input({ inputmode: "decimal", placeholder: "$100" }), days = input({ type: "number", min: 1, max: 365, value: 7 });
  const port = h("input", { type: "checkbox", id: "gg-port" });
  const rows = h("div", { class: "gg-ms-rows" }); const msList = [];
  const addRow = () => {
    if (msList.length >= 5) return;
    const row = { t: input({ placeholder: "Milestone name", maxlength: 60, "aria-label": "Milestone name" }), a: input({ inputmode: "decimal", placeholder: "$", "aria-label": "Milestone amount" }), d: input({ type: "number", min: 1, max: 365, placeholder: "Day", "aria-label": "Milestone day" }) };
    msList.push(row);
    rows.append(h("div", { class: "gg-ms-row" }, row.t, row.a, row.d, h("button", { type: "button", class: "gg-pic-x static", "aria-label": "Remove milestone", onclick: (e) => { msList.splice(msList.indexOf(row), 1); e.currentTarget.parentElement.remove(); } }, "×")));
  };
  const totals = h("p", { class: "gg-sub" });
  const addBtn = btn("Add a milestone", addRow, "ghost");
  const body = h("div", { class: "gg-form" }, h("p", { class: "gg-sub", text: `For: ${p.title} (budget ${budgetText(p.budget)})` }),
    h("div", {}, fl("Cover note", cover), counter(cover, 800)), h("div", { class: "gg-grid2" }, fl("Your price", price), fl("Days to finish", days)),
    h("div", { class: "gg-ms" }, h("b", { text: "Split into milestones (optional)" }), h("p", { class: "gg-sub", text: "Up to 5. They must add up to your price. Each is paid when the client approves it." }), rows, addBtn, totals),
    h("label", { class: "gg-check", for: "gg-port" }, port, "Attach my talent portfolio"));
  openDialog({ title: "Send a proposal", body, actions: [{ label: "Cancel" }, { label: "Send proposal", kind: "primary", onClick: async () => {
    const r = await postJson(`/api/biz/projects/${p.id}/propose`, { cover: cover.value, priceCents: cents(price.value), days: Number(days.value), portfolio: port.checked,
      milestones: msList.filter((m) => m.t.value || m.a.value).map((m) => ({ title: m.t.value, amountCents: cents(m.a.value), days: Number(m.d.value) || Number(days.value) })) });
    cx.toast?.(r.message); reload();
  } }] });
}

// ---------- My work ----------
const GSTATUS = { open: ["Waiting for funding", "warn"], active: ["In progress", "accent"], delivered: ["Needs review", "warn"], completed: ["Complete", "ok"], cancelled: ["Cancelled", ""], disputed: ["In dispute", "bad"] };
async function myWork(root, cx, tabArg) {
  const tabs = [["posted", "Posted projects"], ["proposals", "My proposals"], ["active", "Active gigs"], ["done", "Completed"]];
  let tab = tabs.some((t) => t[0] === tabArg) ? tabArg : "active";
  root.append(h("div", { class: "gg-crumbs" }, topBar(cx)), h("header", { class: "gg-hero small" }, h("div", {}, h("h1", { text: "My work" }), h("p", { text: "Your projects, proposals and gigs in one place." })), h("div", { class: "gg-hero-actions" }, btn([icon("plus", 16), " Post a project"], () => postDialog(cx, null), "primary"))));
  const bar = h("div", { class: "gg-tabs", role: "tablist" }), body = h("div", { class: "gg-pane", role: "tabpanel" });
  root.append(bar, body, skeleton(3));
  let d;
  try { d = await getJson("/api/biz/gigs/my"); } catch (e) { body.replaceChildren(failure(e.message, () => cx.reload())); root.querySelector(".gg-skels")?.remove(); return; }
  root.querySelector(".gg-skels")?.remove();
  if (!cx.view.alive) return;
  if (!d.linked) { body.replaceChildren(empty("Link your Minecraft account", "Projects and gigs are tied to your player. Link it on galaxymc.us, then come back.")); return; }
  const active = d.gigs.filter((g) => ["open", "active", "delivered", "disputed"].includes(g.status)), done = d.gigs.filter((g) => ["completed", "cancelled"].includes(g.status));
  const todo = (g) => (g.role === "client" ? g.milestones.review + g.milestones.unfunded > 0 && g.status !== "cancelled" : g.milestones.held > 0) + g.unread;
  const counts = { posted: d.projects.filter((p) => p.status === "open").length, proposals: d.proposals.filter((p) => ["sent", "shortlisted"].includes(p.status)).length, active: active.length + d.invites.incoming.length, done: done.length };
  const draw = () => {
    bar.replaceChildren(...tabs.map(([k, t]) => h("button", { type: "button", role: "tab", class: "gg-tab", "aria-selected": String(tab === k), onclick: () => { tab = k; history.replaceState(null, "", `${BASE}/my/${k}`); draw(); } }, t, counts[k] ? h("span", { class: "gg-badge", text: String(counts[k]) }) : null)));
    if (tab === "posted") body.replaceChildren(...(d.projects.length ? d.projects.map(myProjectRow) : [empty("No projects yet", "Post what you need and freelancers will send proposals.", btn("Post a project", () => postDialog(cx, null), "primary"))]));
    if (tab === "proposals") body.replaceChildren(...(d.proposals.length ? d.proposals.map(myProposalRow) : [empty("No proposals yet", "Find a project that fits you and send your first proposal.", link(BASE, "Browse projects"))]));
    if (tab === "active") body.replaceChildren(...[
      d.invites.incoming.length ? h("section", { class: "gg-sec" }, h("h2", { text: "Invitations for you" }), ...d.invites.incoming.map(inviteRow)) : null,
      d.invites.outgoing.length ? h("section", { class: "gg-sec" }, h("h2", { text: "Invitations you sent" }), ...d.invites.outgoing.map(outInviteRow)) : null,
      active.length ? h("section", { class: "gg-sec" }, ...(d.invites.incoming.length || d.invites.outgoing.length ? [h("h2", { text: "Active gigs" })] : []), ...active.sort((a, b) => todo(b) - todo(a)).map(gigRow)) : null,
      !active.length && !d.invites.incoming.length && !d.invites.outgoing.length ? empty("No active gigs", "When you hire someone or get hired, the gig shows up here with its payment steps.") : null].filter(Boolean));
    if (tab === "done") body.replaceChildren(...(done.length ? done.map(gigRow) : [empty("Nothing completed yet", "Finished gigs and their reviews appear here.")]));
  };
  draw();
}
const myProjectRow = (p) => h("a", { class: "gg-row-card", href: `${BASE}/${p.id}` }, h("div", { class: "gg-row-main" }, h("b", { text: p.title }), h("span", { class: "gg-sub", text: `${p.category} · ${budgetText({ fixed: p.budget.min === p.budget.max, ...p.budget })} · posted ${ago(p.at)}` })),
  p.fresh ? pill(`${p.fresh} new`, "accent") : null, pill(`${plural(p.proposals, "proposal")}`), pill((PSTATUS[p.status] || ["", ""])[0], (PSTATUS[p.status] || ["", ""])[1]));
const myProposalRow = (p) => h("a", { class: "gg-row-card", href: p.gigId ? `${BASE}/g${p.gigId}` : `${BASE}/${p.projectId}` }, h("div", { class: "gg-row-main" }, h("b", { text: p.title }), h("span", { class: "gg-sub", text: `${p.client} · ${usd(p.price)} in ${plural(p.days, "day")} · ${ago(p.at)}` })),
  pill((PROPSTATUS[p.status] || ["", ""])[0], (PROPSTATUS[p.status] || ["", ""])[1]));
function gigRow(g) {
  const need = g.role === "client" ? (g.milestones.review ? "Review the delivery" : g.milestones.unfunded && !g.milestones.held ? "Fund the next milestone" : "") : (g.milestones.held ? "Your turn to deliver" : "");
  const st = GSTATUS[g.status] || ["", ""];
  return h("a", { class: "gg-row-card", href: `${BASE}/g${g.id}` }, avatar(g.other, 40),
    h("div", { class: "gg-row-main" }, h("b", { text: g.title }), h("span", { class: "gg-sub", text: `${g.role === "client" ? "Freelancer" : "Client"}: ${g.other} · ${usd(g.budget)} · ${g.milestones.done}/${g.milestones.total} milestones` }),
      h("div", { class: "gg-meter", "aria-hidden": "true" }, h("i", { style: `width:${g.milestones.total ? Math.round((g.milestones.done / g.milestones.total) * 100) : 0}%` }))),
    need ? pill(need, "warn") : null, g.unread ? pill(plural(g.unread, "new message"), "accent") : null, pill(st[0], st[1]));
}
const inviteRow = (i) => h("a", { class: "gg-row-card", href: `${BASE}/i${i.id}` }, avatar(i.from, 40), h("div", { class: "gg-row-main" }, h("b", { text: i.title }), h("span", { class: "gg-sub", text: `${i.from} invited you · ${usd(i.budget)} · ${plural(i.days, "day")}` })), pill("Needs your answer", "warn"));
const outInviteRow = (i) => h("a", { class: "gg-row-card", href: `${BASE}/i${i.id}` }, avatar(i.to, 40), h("div", { class: "gg-row-main" }, h("b", { text: i.title }), h("span", { class: "gg-sub", text: `To ${i.to} · ${usd(i.budget)}` })), pill(i.status === "pending" ? "Waiting for an answer" : "Declined", i.status === "pending" ? "" : "bad"));

// ---------- a direct-hire invitation ----------
async function invitePage(root, cx, id) {
  root.append(link(`${BASE}/my`, icon("back", 16), " My work"), skeleton(2));
  let d;
  try { d = await getJson(`/api/biz/gig-invites/${id}`); } catch (e) { root.replaceChildren(link(`${BASE}/my`, icon("back", 16), " My work"), failure(e.message, () => cx.reload())); return; }
  if (!cx.view.alive) return;
  const i = d.invite, mineAsClient = d.role === "client";
  const reload = () => cx.reload();
  const plan = i.milestones?.length ? i.milestones : [{ title: i.title, amountCents: i.budget, days: i.days }];
  const net = (c) => c - Math.floor((c * d.feePct * 100 + 5000) / 10000);
  const actions = [];
  if (i.status === "pending" && !mineAsClient) actions.push(btn("Accept the job", () => confirm({ title: "Accept this job?", text: `${i.client.name} will fund the first milestone. You can start once the money is on hold.`,
    rows: [["Total", usd(i.budget), true], ["Platform fee", `${d.feePct}% of what you're paid`], ["You'd receive", usd(net(i.budget)), true]], label: "Accept", run: () => postJson(`/api/biz/gig-invites/${id}/accept`, {}), then: (r) => goto(cx, `${BASE}/g${r.gigId}`) }, cx), "primary"),
    btn("Decline", () => confirm({ title: "Decline this job?", text: `${i.client.name} will be told.`, label: "Decline", kind: "danger", run: () => postJson(`/api/biz/gig-invites/${id}/decline`, {}), then: reload }, cx), "ghost"));
  if (i.status === "pending" && mineAsClient) actions.push(btn("Cancel invitation", () => confirm({ title: "Cancel this invitation?", label: "Cancel invitation", kind: "danger", run: () => postJson(`/api/biz/gig-invites/${id}/cancel`, {}), then: reload }, cx), "ghost"));
  if (d.gigId) actions.push(link(`${BASE}/g${d.gigId}`, "Open the gig"));
  const chatBoxEl = chat("invite", id, cx); cx.stops.push(chatBoxEl.stop);
  root.replaceChildren(link(`${BASE}/my`, icon("back", 16), " My work"), h("div", { class: "gg-cols" },
    h("article", { class: "gg-detail" }, h("div", { class: "gg-card-meta" }, pill("Direct hire"), pill({ pending: "Waiting for an answer", accepted: "Accepted", declined: "Declined", cancelled: "Cancelled", expired: "Expired" }[i.status] || i.status, i.status === "accepted" ? "ok" : "")),
      h("h1", { text: i.title }), h("p", { class: "gg-sub", text: `${mineAsClient ? `To ${i.freelancer.name}` : `From ${i.client.name}`} · ${ago(i.at)}${i.status === "pending" ? ` · expires in ${left(i.expiresAt)}` : ""}` }),
      h("div", { class: "gg-facts" }, h("div", {}, h("small", { text: "Budget" }), h("b", { text: usd(i.budget) })), h("div", {}, h("small", { text: "Time" }), h("b", { text: plural(i.days, "day") })), h("div", {}, h("small", { text: "Milestones" }), h("b", { text: String(plan.length) }))),
      h("h2", { text: "The job" }), h("p", { class: "gg-body", text: i.description }),
      plan.length > 1 ? h("ol", { class: "gg-plan" }, ...plan.map((m) => h("li", {}, h("span", { text: m.title }), h("b", { text: usd(m.amountCents) }), h("small", { text: `day ${m.days}` })))) : null,
      h("div", { class: "gg-actions" }, ...actions)),
    h("aside", { class: "gg-side" }, h("div", { class: "gg-box" }, h("div", { class: "gg-row" }, h("b", { text: "Chat" }), icon("chat", 16)), chatBoxEl.el))));
}

// ---------- a gig ----------
const MSTATE = {
  pending: (r) => (r === "client" ? ["Not funded yet", "warn"] : ["Waiting for the client to fund", ""]), funding: () => ["Funding", ""],
  held: (r, m) => (m.revisionNote ? ["Changes requested", "warn"] : r === "client" ? ["Funded: work in progress", "accent"] : ["Funded: your turn", "accent"]),
  submitted: (r) => (r === "client" ? ["Delivered: needs your review", "warn"] : ["Delivered: waiting for approval", "accent"]), disputed: () => ["In dispute", "bad"],
  released: () => ["Paid", "ok"], refunded: () => ["Refunded", ""], split: () => ["Split", "ok"], cancelled: () => ["Cancelled", ""],
};
async function gigPage(root, cx, id) {
  root.append(link(`${BASE}/my`, icon("back", 16), " My work"), skeleton(3));
  let d;
  try { d = await getJson(`/api/biz/gigs/${id}`); } catch (e) { root.replaceChildren(link(`${BASE}/my`, icon("back", 16), " My work"), failure(e.message, () => cx.reload())); return; }
  if (!cx.view.alive) return;
  const g = d.gig, role = d.role, reload = () => cx.reload();
  const st = GSTATUS[g.status] || ["", ""];
  const other = role === "client" ? g.freelancer : g.client;
  const t = d.totals;
  const head = h("header", { class: "gg-gig-head" },
    h("div", { class: "gg-card-meta" }, pill(st[0], st[1]), pill(role === "client" ? "You're the client" : role === "freelancer" ? "You're the freelancer" : "Staff view", "accent")),
    h("h1", { text: g.title }),
    h("div", { class: "gg-people" }, h("span", { class: "gg-person" }, avatar(g.client.name, 32), h("span", {}, h("small", { text: "Client" }), link(`#/talent/${g.client.xuid}`, g.client.name))),
      h("span", { class: "gg-arrow", "aria-hidden": "true", text: "→" }), h("span", { class: "gg-person" }, avatar(g.freelancer.name, 32), h("span", {}, h("small", { text: "Freelancer" }), link(`#/talent/${g.freelancer.xuid}`, g.freelancer.name)))),
    h("div", { class: "gg-kpis" }, kpi("Total", usd(g.budget)), kpi("Held safely", usd(t.held)), kpi(role === "client" ? "Paid out" : "You've earned", usd(t.paid)), t.refunded ? kpi("Refunded", usd(t.refunded)) : null));
  const stepper = h("ol", { class: "gg-steps", "aria-label": "Milestones" }, ...d.milestones.map((m, i) => {
    const final = ["released", "refunded", "split", "cancelled"].includes(m.state), now = !final && d.milestones.findIndex((x) => !["released", "refunded", "split", "cancelled"].includes(x.state)) === i;
    return h("li", { class: `gg-step${final ? " done" : ""}${now ? " now" : ""}`, "aria-current": now ? "step" : null }, h("i", {}, final ? icon("check", 14) : String(i + 1)), h("span", { text: m.title }));
  }));
  const list = h("div", { class: "gg-ms-list" }, ...d.milestones.map((m, i) => milestoneCard(m, i, d, cx, reload)));
  const chatEl = chat("gig", id, cx, { readOnly: role === "staff" }); cx.stops.push(chatEl.stop);
  const timeline = d.events.length ? h("div", { class: "gg-box" }, h("b", { text: "Activity" }), h("ul", { class: "gg-events" }, ...d.events.map((e) => h("li", {}, h("span", { text: e.note ? `${e.actor}: ${e.note}` : `${e.actor}: ${e.kind}` }), h("small", { text: ago(e.at) }))))) : null;
  const side = h("aside", { class: "gg-side" },
    h("div", { class: "gg-box" }, h("div", { class: "gg-row" }, h("b", { text: `Chat with ${other.name}` }), icon("chat", 16)), chatEl.el),
    reviewBox(d, id, cx, reload), timeline,
    h("div", { class: "gg-box gg-safe" }, icon("shield", 20), h("div", {}, h("b", { text: "How payments work" }), h("p", { class: "gg-sub", text: `The client holds each milestone's money first. When it's approved, the freelancer is paid minus a ${d.feePct}% platform fee. If the client doesn't answer for 5 days after delivery, it's paid automatically. If nothing is delivered a week after the due date, it's refunded.` }))),
    d.canCancel ? btn("Cancel this gig", () => confirm({ title: "Cancel this gig?", text: "Only possible while no money is held. Unfunded milestones are cancelled.", label: "Cancel gig", kind: "danger", run: () => postJson(`/api/biz/gigs/${id}/cancel`, {}), then: reload }, cx), "ghost") : null,
    g.projectId ? link(`${BASE}/${g.projectId}`, "See the original project") : null);
  root.replaceChildren(link(`${BASE}/my`, icon("back", 16), " My work"), head, h("div", { class: "gg-cols" }, h("div", { class: "gg-main" }, stepper, g.description ? h("details", { class: "gg-box" }, h("summary", { text: "Project details" }), h("p", { class: "gg-body", text: g.description })) : null, list), side));
}
const kpi = (label, value) => h("div", { class: "gg-kpi" }, h("small", { text: label }), h("b", { text: value }));

function milestoneCard(m, i, d, cx, reload) {
  const role = d.role, st = MSTATE[m.state]?.(role, m) || [m.state, ""];
  const free = d.gig.freelancer.name, client = d.gig.client.name;
  const info = [];
  if (m.deliverable && (m.deliverable.text || m.deliverable.link || m.deliverable.images?.length)) {
    info.push(h("div", { class: "gg-deliv" }, h("small", { text: "Delivery" }), m.deliverable.text ? h("p", { class: "gg-body", text: m.deliverable.text }) : null,
      m.deliverable.link ? h("a", { class: "gg-link", href: m.deliverable.link, target: "_blank", rel: "noopener noreferrer nofollow", text: m.deliverable.link }) : null,
      m.deliverable.images?.length ? h("div", { class: "gg-gallery small" }, ...m.deliverable.images.map((im) => h("a", { href: im.url, target: "_blank", rel: "noopener" }, h("img", { src: im.url, alt: "Delivered picture", loading: "lazy" })))) : null));
  }
  if (m.revisionNote && m.state === "held") info.push(note(`Changes requested: ${m.revisionNote}`, "warn"));
  if (m.dispute) info.push(note(`Dispute opened by ${m.dispute.by}: ${m.dispute.reason} Staff will decide. The money stays held until then.`, "bad"));
  if (m.state === "submitted" && m.autoReleaseAt) info.push(note(role === "client" ? `Review it within ${left(m.autoReleaseAt)}, or it's paid to ${free} automatically.` : `If ${client} doesn't answer, you're paid automatically in ${left(m.autoReleaseAt)}.`));
  if (m.state === "held" && m.autoRefundAt && role !== "staff") info.push(h("p", { class: "gg-sub", text: role === "client" ? `If nothing is delivered by ${dateText(m.autoRefundAt)}, the money comes back to you.` : `Deliver by ${dateText(m.autoRefundAt)} or the money is refunded to the client.` }));
  if (["released", "split", "refunded"].includes(m.state)) info.push(h("p", { class: "gg-sub", text: m.state === "released" ? `${usd(m.net)} paid to ${free}${m.fee ? ` after a ${usd(m.fee)} fee` : ""}.` : m.state === "refunded" ? `${usd(m.amount)} returned to ${client}.` : `${usd(m.net)} to ${free} (fee ${usd(m.fee)}), ${usd(m.refunded)} back to ${client}.` }));
  const acts = [];
  if (m.can.fund) acts.push(btn([icon("lock", 15), ` Fund ${usd(m.amount)}`], () => fundDialog(m, d, cx, reload), "primary"));
  if (m.can.submit) acts.push(btn(m.revisionNote ? "Deliver the changes" : "Deliver the work", () => submitDialog(m, d, cx, reload), "primary"));
  if (m.can.approve) acts.push(btn("Approve and pay", () => approveDialog(m, d, cx, reload), "primary"));
  if (m.can.revision) acts.push(btn(`Ask for changes (${m.revisionsLeft} left)`, () => revisionDialog(m, cx, reload)));
  if (m.can.dispute) acts.push(btn("Open a dispute", () => disputeDialog(m, cx, reload), "ghost danger"));
  if (m.can.refund) acts.push(btn("Refund the client", () => confirm({ title: "Give the money back?", text: `This returns the full amount to ${client} and ends this milestone.`, rows: [["Back to the client", usd(m.amount), true], ["You receive", usd(0)]], label: "Refund", kind: "danger", run: () => postJson(`/api/biz/gig-milestones/${m.id}/refund`, {}), then: reload }, cx), "ghost"));
  return h("section", { class: `gg-ms-card ${m.state}` },
    h("div", { class: "gg-ms-top" }, h("span", { class: "gg-ms-n", text: String(i + 1) }), h("div", { class: "gg-ms-title" }, h("b", { text: m.title }), h("span", { class: "gg-sub", text: `Due ${dateText(m.due)}` })), h("b", { class: "gg-budget", text: usd(m.amount) }), pill(st[0], st[1])),
    ...info, acts.length ? h("div", { class: "gg-actions" }, ...acts) : null);
}
function fundDialog(m, d, cx, reload) {
  confirm({ title: `Fund "${m.title}"`, text: "The money leaves your in-game balance now and is held safely. It isn't paid to the freelancer until you approve their work.",
    rows: [["Taken from your balance now", usd(m.amount), true], ["Held until you approve", usd(m.amount)], [`${d.gig.freelancer.name} receives on approval`, usd(m.net)], [`Platform fee (${d.feePct}%, paid by the freelancer)`, usd(m.fee)], ["Refunded to you if nothing is delivered by", dateText(new Date(Math.max(Date.parse(`${m.due}T00:00:00Z`) + 7 * 864e5, Date.now() + 3 * 864e5)).toISOString())]],
    warn: "The Minecraft server must be online to take the money. If it isn't, nothing is taken and you can try again later.", label: `Hold ${usd(m.amount)}`, run: () => postJson(`/api/biz/gig-milestones/${m.id}/fund`, { expectCents: m.amount }), then: reload }, cx);
}
function submitDialog(m, d, cx, reload) {
  const text = area({ maxlength: 1000, rows: 4, placeholder: "What did you do? Anything the client should check?" }), lnk = input({ type: "url", placeholder: "https://… (optional)" }), pics = picturePicker(3);
  const body = h("div", { class: "gg-form" }, m.revisionNote ? note(`Requested changes: ${m.revisionNote}`, "warn") : null, h("div", {}, fl("Note", text), counter(text, 1000)), fl("Link to the work", lnk, "Must start with https://"), fl("Pictures (up to 3)", pics.el),
    summary([["If approved you receive", usd(m.net), true], ["Platform fee", `${usd(m.fee)} (${d.feePct}%)`], ["Paid automatically if no answer in", "5 days"]]));
  openDialog({ title: `Deliver "${m.title}"`, body, actions: [{ label: "Cancel" }, { label: "Deliver", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/gig-milestones/${m.id}/submit`, { text: text.value, link: lnk.value, images: pics.ids() }); cx.toast?.(r.message); reload(); } }] });
}
function approveDialog(m, d, cx, reload) {
  confirm({ title: `Approve "${m.title}"?`, text: "Only approve if you're happy with the work. This can't be undone.", rows: [["Released to the freelancer", usd(m.net), true], ["Platform fee", usd(m.fee)], ["Total from the held money", usd(m.amount)]], label: "Approve and pay", run: () => postJson(`/api/biz/gig-milestones/${m.id}/approve`, {}), then: reload }, cx);
}
function revisionDialog(m, cx, reload) {
  const t = area({ maxlength: 400, rows: 4, placeholder: "What should change?" });
  openDialog({ title: "Ask for changes", body: h("div", { class: "gg-form" }, h("p", { class: "gg-sub", text: `You can ask for changes ${plural(m.revisionsLeft, "more time")}. The money stays held.` }), h("div", {}, fl("What should change?", t), counter(t, 400))),
    actions: [{ label: "Cancel" }, { label: "Send back", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/gig-milestones/${m.id}/revision`, { note: t.value }); cx.toast?.(r.message); reload(); } }] });
}
function disputeDialog(m, cx, reload) {
  const t = area({ maxlength: 400, rows: 4, placeholder: "What went wrong?" });
  openDialog({ title: "Open a dispute", body: h("div", { class: "gg-form" }, note("Staff will read the chat and the delivery, then decide who gets the money. Until then the money stays held and nothing is paid out or refunded automatically.", "warn"), h("div", {}, fl("What went wrong?", t), counter(t, 400))),
    actions: [{ label: "Cancel" }, { label: "Open dispute", kind: "danger", onClick: async () => { const r = await postJson(`/api/biz/gig-milestones/${m.id}/dispute`, { reason: t.value }); cx.toast?.(r.message); reload(); } }] });
}

function reviewBox(d, id, cx, reload) {
  if (!d.canReview) return null;
  const mine = d.myReview, other = d.reviews.find((r) => r.side !== d.role);
  let rating = mine?.rating || 0;
  const row = h("div", { class: "gg-stars", role: "radiogroup", "aria-label": "Rating" });
  const text = area({ maxlength: 400, rows: 3, placeholder: d.role === "client" ? "How was working with them?" : "How was working with this client?" }, mine?.body || "");
  const paint = () => row.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h("button", { type: "button", role: "radio", "aria-checked": String(rating === n), "aria-label": `${n} star${n === 1 ? "" : "s"}`, class: `gg-starbtn${n <= rating ? " on" : ""}`, onclick: () => { rating = n; paint(); } }, icon("star", 24))));
  paint();
  const canEdit = !mine || mine.canEdit;
  return h("div", { class: "gg-box" }, h("b", { text: "Reviews" }),
    other ? h("div", { class: "gg-review" }, h("div", { class: "gg-row" }, h("span", { class: "gg-sub", text: `${other.by} wrote` }), stars(other.rating, 1)), other.body ? h("p", { class: "gg-body", text: other.body }) : null) : h("p", { class: "gg-sub", text: "The other side hasn't left a review yet." }),
    h("small", { class: "gg-sub", text: mine ? (canEdit ? "Your review (you can edit it for 7 days)" : "Your review") : "Leave a review" }), row, text,
    canEdit ? btn(mine ? "Save changes" : "Post review", async (e) => { if (!rating) { cx.toast?.("Pick a star rating first."); return; } e.currentTarget.disabled = true; await act(`/api/biz/gigs/${id}/review`, { rating, body: text.value }, cx, reload); e.currentTarget.disabled = false; }, "primary") : null);
}

// =====================================================================================================================
// Home widget
// =====================================================================================================================
export async function mountGigWidget(el, ctx) {
  let d;
  try { d = await getJson("/api/biz/gigs/widget"); } catch { return; }
  if (!d.items?.length) return;
  el.classList.add("gg");
  el.replaceChildren(h("ul", { class: "gg-widget" }, ...d.items.slice(0, 6).map((it) => h("li", {}, h("a", { href: it.href, class: `gg-w-${it.kind}` }, h("span", { class: "gg-w-dot", "aria-hidden": "true" }), h("span", { class: "gg-w-text" }, h("b", { text: it.title }), h("small", { text: it.sub }))))),
    h("li", {}, link(`${BASE}/my`, "Open My work"))));
}

// =====================================================================================================================
// Staff: disputes
// =====================================================================================================================
export async function mountGigsAdmin(el, ctx) {
  el.classList.add("gg");
  const root = h("div", { class: "gg-root" }); el.replaceChildren(root);
  const cx = { ...ctx, view: { alive: true } };
  const load = async () => {
    root.replaceChildren(skeleton(2));
    let d;
    try { d = await getJson("/api/biz/gigs/admin/disputes"); } catch (e) { root.replaceChildren(failure(e.message, load)); return; }
    root.replaceChildren(
      h("div", { class: "gg-row" }, h("h2", { text: `Disputes (${d.disputes.length})` }), btn("Refresh", load, "ghost")),
      ...(d.disputes.length ? d.disputes.map((x) => disputeCard(x, cx, load)) : [empty("No open disputes", "When someone disputes a milestone it shows up here. The money stays held until you decide.")]),
      d.stuck.length ? h("section", { class: "gg-sec" }, h("h2", { text: "Fundings that didn't finish" }), note("The server stopped in the middle of taking the money. Check the player's balance first: if the money was taken, mark it funded; if not, reset it.", "warn"),
        ...d.stuck.map((s) => h("div", { class: "gg-row-card" }, h("div", { class: "gg-row-main" }, h("b", { text: `${s.title} · ${usd(s.amount)}` }), h("span", { class: "gg-sub", text: `${s.client} to ${s.freelancer} · since ${ago(s.since)}` })),
          btn("Mark funded", () => confirm({ title: "Mark as funded?", text: "Only if the client's balance was really charged.", label: "Mark funded", run: () => postJson("/api/biz/gigs/admin/fix", { milestoneId: s.id, to: "held" }), then: load }, cx)),
          btn("Reset", () => confirm({ title: "Reset to unfunded?", text: "Only if the client's balance was NOT charged.", label: "Reset", kind: "danger", run: () => postJson("/api/biz/gigs/admin/fix", { milestoneId: s.id, to: "pending" }), then: load }, cx), "ghost")))) : null);
  };
  load();
  return () => { cx.view.alive = false; };
}
function disputeCard(x, cx, reload) {
  const more = h("div", { class: "gg-dispute-more", hidden: true });
  const toggle = btn("Show chat and history", async (e) => {
    if (!more.hidden) { more.hidden = true; e.currentTarget.textContent = "Show chat and history"; return; }
    more.hidden = false; e.currentTarget.textContent = "Hide chat and history"; more.replaceChildren(skeleton(2));
    try {
      const g = await getJson(`/api/biz/gigs/admin/gig/${x.gigId}`);
      more.replaceChildren(h("h4", { text: "Chat" }), ...(g.messages.length ? g.messages.map((m) => h("p", { class: "gg-sub" }, h("b", { text: `${m.by}: ` }), m.body)) : [h("p", { class: "gg-sub", text: "No messages." })]), h("h4", { text: "History" }), h("ul", { class: "gg-events" }, ...g.events.map((ev) => h("li", {}, h("span", { text: `${ev.actor}: ${ev.note || ev.kind}` }), h("small", { text: ago(ev.at) })))));
    } catch (err) { more.replaceChildren(failure(err.message)); }
  }, "ghost");
  const decide = (to) => {
    if (to === "split") {
      const pct = input({ type: "number", min: 1, max: 99, value: 50, "aria-label": "Freelancer's percent" }), prev = h("p", { class: "gg-sub" });
      const upd = () => { const p = Math.min(99, Math.max(1, Number(pct.value) || 0)); const f = Math.floor((x.amount * p) / 100); prev.textContent = `Freelancer share ${usd(f)} (before their plan's fee), back to the client ${usd(x.amount - f)}.`; };
      pct.addEventListener("input", upd); upd();
      openDialog({ title: "Split the money", body: h("div", { class: "gg-form" }, fl("Freelancer's share (percent)", pct), prev), actions: [{ label: "Cancel" }, { label: "Settle", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/gig-milestones/${x.id}/resolve`, { to: "split", percent: Number(pct.value) }); cx.toast?.(r.message); reload(); } }] });
      return;
    }
    confirm({ title: to === "freelancer" ? `Pay ${x.freelancer}?` : `Refund ${x.client}?`, text: `The full ${usd(x.amount)} ${to === "freelancer" ? `goes to ${x.freelancer} (minus their plan's fee)` : `goes back to ${x.client}`}. This is logged and can't be undone.`, label: to === "freelancer" ? "Pay the freelancer" : "Refund the client", run: () => postJson(`/api/biz/gig-milestones/${x.id}/resolve`, { to }), then: reload }, cx);
  };
  return h("article", { class: "gg-box gg-dispute" },
    h("div", { class: "gg-row" }, h("b", { text: `${x.gigTitle} · ${x.title}` }), h("b", { class: "gg-budget", text: usd(x.amount) })),
    h("p", { class: "gg-sub", text: `${x.client} (client) vs ${x.freelancer} (freelancer) · opened ${ago(x.at)} by ${x.by} · ${plural(x.revisions, "revision")} used` }),
    note(`Reason: ${x.reason}`, "bad"),
    x.deliverable.text || x.deliverable.link || x.deliverable.images.length ? h("div", { class: "gg-deliv" }, h("small", { text: "Delivery" }), x.deliverable.text ? h("p", { class: "gg-body", text: x.deliverable.text }) : null, x.deliverable.link ? h("a", { class: "gg-link", href: x.deliverable.link, target: "_blank", rel: "noopener noreferrer nofollow", text: x.deliverable.link }) : null) : h("p", { class: "gg-sub", text: "Nothing was delivered." }),
    more, h("div", { class: "gg-actions" }, btn("Pay freelancer", () => decide("freelancer"), "primary"), btn("Refund client", () => decide("client")), btn("Split", () => decide("split")), toggle));
}
