// Galaxy Business: the workspace tools of one company. Tasks board, goals, notes, calendar, customers, books, announcements and the activity feed.
//   mountTools(el, { company, me, biz, toast, reload })         -> stop function   (the "Tools" tab)
//   mountToolsSummary(el, { company, toast })                    -> stop function   (small cards for the overview)
// The server decides who may do what (/api/biz/tools/...); this file only shows the right things.
// Everything is built with DOM nodes and textContent, so nothing a person types can ever become HTML.
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";

function ensureCss() {
  if (document.querySelector('link[data-bwt]')) return;
  document.head.append(h("link", { rel: "stylesheet", href: "/biz/tools.css", "data-bwt": "1" }));
}

// ---------- tiny helpers ----------
const ICONS = {
  plus: "M12 5v14M5 12h14", left: "M15 18l-6-6 6-6", right: "M9 18l6-6-6-6", pin: "M12 17v5M9 3h6l-1 7 3 3H7l3-3z", check: "M5 12l5 5L20 7", x: "M18 6L6 18M6 6l12 12",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", edit: "M4 20h4L19 9l-4-4L4 16z", clock: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0", chat: "M4 5h16v11H9l-5 4z",
  list: "M5 7h14M5 12h14M5 17h14", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0", download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", history: "M4 12a8 8 0 108-8M4 4v5h5M12 8v4l3 2",
};
function icon(name, size = 16) {
  const s = h("span", { class: "bwt-ico", "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ""}"/></svg>`;   // constant paths only
  return s;
}
const btn = (label, cls, onclick, extra = {}) => h("button", { type: "button", class: `btn ${cls}`, onclick, ...extra }, label);
const iconBtn = (name, label, onclick, cls = "") => h("button", { type: "button", class: `bwt-iconbtn ${cls}`.trim(), title: label, "aria-label": label, onclick }, icon(name));
const chip = (text, cls = "") => h("span", { class: `bwt-chip ${cls}`.trim(), text });
const empty = (title, sub, action) => h("div", { class: "bwt-empty" }, h("b", { text: title }), sub ? h("span", { text: sub }) : null, action || null);
const input = (id, value = "", attrs = {}) => h("input", { class: "input", id, value, ...attrs });
const area = (id, value = "", rows = 4, attrs = {}) => { const a = h("textarea", { class: "input", id, rows, ...attrs }); a.value = value; return a; };
const pad = (n) => String(n).padStart(2, "0");
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const todayStr = () => localDay(new Date());
const niceDay = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
const niceTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const longDay = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 43200 ? `${Math.floor(m / 1440)} d ago` : niceDay(new Date(iso).toISOString()); };
const initial = (n) => h("span", { class: "bwt-face", "aria-hidden": "true", text: String(n || "?").charAt(0).toUpperCase() });
const dollarsToCents = (v) => { const n = Number(String(v).replace(/[$,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const centsToInput = (c) => (Number(c) / 100).toFixed(2).replace(/\.00$/, "");
const moneyExact = (cents) => { const n = Number(cents) / 100; return "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }); };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };

// ---------- markdown-lite (safe) ----------
// Headings (#, ##, ###), bullets (- or *), numbered lists, **bold**, and [text](#/page) links to pages inside Galaxy Business. Nothing else.
const SAFE_LINK = /^(\/biz\/)?#\/[A-Za-z0-9/_\-.]{0,80}$/;
export const safeHref = (s) => (SAFE_LINK.test(String(s)) ? String(s) : null);
export function parseInline(text) {
  const out = [], re = /\*\*([^*\n]+?)\*\*|\[([^\]\n]{1,80})\]\(([^)\s]{1,120})\)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "bold", v: m[1] });
    else { const href = safeHref(m[3]); out.push(href ? { t: "link", v: m[2], href } : { t: "text", v: m[2] }); }   // not an internal page: just the words
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}
export function parseMarkdown(src) {
  const blocks = []; let list = null, para = null;
  for (const raw of String(src || "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { list = null; para = null; continue; }
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { list = para = null; blocks.push({ t: "h", level: m[1].length, inline: parseInline(m[2]) }); }
    else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) { para = null; if (!list || list.ordered) { list = { t: "ul", ordered: false, items: [] }; blocks.push(list); } list.items.push(parseInline(m[1])); }
    else if ((m = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line))) { para = null; if (!list || !list.ordered) { list = { t: "ul", ordered: true, items: [] }; blocks.push(list); } list.items.push(parseInline(m[1])); }
    else if (para) para.inline.push({ t: "text", v: " " }, ...parseInline(line.trim()));
    else { list = null; para = { t: "p", inline: parseInline(line.trim()) }; blocks.push(para); }
  }
  return blocks;
}
const inlineNodes = (inl) => inl.map((x) => (x.t === "bold" ? h("strong", { text: x.v }) : x.t === "link" ? h("a", { href: x.href, text: x.v }) : document.createTextNode(x.v)));
export function renderMarkdown(src) {
  const box = h("div", { class: "bwt-md" });
  for (const b of parseMarkdown(src)) {
    if (b.t === "h") box.append(h(`h${b.level + 2}`, {}, ...inlineNodes(b.inline)));
    else if (b.t === "ul") box.append(h(b.ordered ? "ol" : "ul", {}, ...b.items.map((i) => h("li", {}, ...inlineNodes(i)))));
    else box.append(h("p", {}, ...inlineNodes(b.inline)));
  }
  if (!box.children.length) box.append(h("p", { class: "bwt-muted", text: "Nothing written yet." }));
  return box;
}

// ---------- CSV (client side) ----------
const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

// =====================================================================================================================
const SECTIONS = [["tasks", "Tasks"], ["goals", "Goals"], ["notes", "Notes"], ["calendar", "Calendar"], ["crm", "Customers"], ["books", "Books"], ["news", "Announcements"], ["activity", "Activity"]];
const STATUS_NAMES = { todo: "To do", doing: "Doing", review: "Review", done: "Done" };
const STATUS_ORDER = ["todo", "doing", "review", "done"];
const PRIORITY_NAMES = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
const STAGE_NAMES = { lead: "Lead", talking: "Talking", quote: "Quote sent", won: "Won", lost: "Lost" };
const STAGE_ORDER = ["lead", "talking", "quote", "won", "lost"];

export function mountTools(el, ctx) {
  ensureCss();
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  const toast = ctx.toast || (() => {});
  const api = (p = "") => `/api/biz/tools/${cid}${p}`;
  const root = h("div", { class: "bwt" });
  el.append(root);
  let gone = false, section = lsGet(`biztools:${cid}`) || "tasks", boot = null, cleanup = null;

  const S = {
    cid, api, toast,
    get boot() { return boot; },
    get caps() { return boot.caps; },
    get me() { return boot.me; },
    get members() { return boot.members; },
    // run an action; on success show the server's message; failures become a toast (or throw, for dialogs)
    async act(path, body, { quiet = false, strict = false } = {}) {
      try { const r = await postJson(api(path), body); if (!quiet && r.message) toast(r.message); return r; }
      catch (e) { if (strict) throw e; toast(e.message || "That didn't work."); return null; }
    },
    get: (p) => getJson(api(p)),
    isMounted: () => !gone,
  };

  function nav() {
    const allowed = SECTIONS.filter(([k]) => (k === "crm" ? boot.caps.crm : k === "books" ? boot.caps.finance : true));
    if (!allowed.some(([k]) => k === section)) section = "tasks";
    return h("div", { class: "bwt-nav", role: "tablist", "aria-label": "Workspace tools" }, ...allowed.map(([k, label]) =>
      h("button", { type: "button", role: "tab", class: "bwt-pill", "aria-selected": String(k === section), text: label, onclick: () => { section = k; lsSet(`biztools:${cid}`, k); draw(); } })));
  }
  const views = { tasks: tasksView, goals: goalsView, notes: notesView, calendar: calendarView, crm: crmView, books: booksView, news: newsView, activity: activityView };
  function draw() {
    cleanup?.(); cleanup = null;
    const body = h("div", { class: "bwt-body" });
    root.replaceChildren(nav(), body);
    const r = views[section](body, S);
    if (typeof r === "function") cleanup = r;
    root.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }
  async function load() {
    root.replaceChildren(h("div", { class: "bwt-loading" }, h("span", { class: "bwt-spin", "aria-hidden": "true" }), h("span", { text: "Loading your tools…" })));
    try { boot = await getJson(api()); }
    catch (e) {
      if (gone) return;
      root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "The tools aren't available." }), h("span", { text: e.message || "Try again in a moment." }), btn("Try again", "btn-secondary", load)));
      return;
    }
    if (!gone) draw();
  }
  load();
  return () => { gone = true; cleanup?.(); };
}

// Small cards for the overview page.
export function mountToolsSummary(el, ctx) {
  ensureCss();
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  let gone = false;
  (async () => {
    let d;
    try { d = await getJson(`/api/biz/tools/${cid}/summary`); } catch { return; }   // the overview works fine without this
    if (gone) return;
    const href = `#/m/${cid}/tools`;
    const tile = (label, value, sub, warn = false) => h("a", { class: `bwt-sum-tile${warn ? " warn" : ""}`, href }, h("span", { text: label }), h("b", { text: value }), h("small", { text: sub }));
    const tiles = [
      tile("Your tasks", String(d.tasks.mine), d.tasks.overdue ? `${d.tasks.overdue} overdue` : `${d.tasks.open} open in the company`, d.tasks.overdue > 0),
    ];
    const ne = d.nextEvents?.[0];
    tiles.push(tile("Next up", ne ? ne.title : "Nothing planned", ne ? `${niceDay(ne.start)}${ne.allDay ? "" : ", " + niceTime(ne.start)}` : "Add an event in Calendar"));
    if (d.goals?.length) { const avg = d.goals.reduce((a, x) => a + x.pct, 0) / d.goals.length; tiles.push(tile("Goals", `${Math.round(avg * 100)}%`, `${d.goals.length} active`)); }
    if (d.announcements?.unread || d.announcements?.needAck) tiles.push(tile("Announcements", String(d.announcements.unread), d.announcements.needAck ? `${d.announcements.needAck} waiting for you to acknowledge` : "unread", d.announcements.needAck > 0));
    if (d.followUps) tiles.push(tile("Follow-ups", String(d.followUps), "customers to contact today", true));
    if (d.budgetWarnings) tiles.push(tile("Budgets", String(d.budgetWarnings), "near or over this month", true));
    el.replaceChildren(h("div", { class: "bwt-sum" }, ...tiles));
  })();
  return () => { gone = true; };
}

// ---------- a dialog that gets wide and keeps errors inside ----------
function dialog({ title, body, actions, wide = false }) {
  const d = openDialog({ title, body, actions });
  d.dialog.classList.add("bwt-dialog");
  if (wide) d.dialog.classList.add("wide");
  return d;
}
function confirmDialog({ title, lines, confirm, onConfirm, kind = "primary" }) {
  dialog({ title, body: h("div", { class: "form" }, ...lines.map((t) => h("p", { class: "bwt-muted", text: t }))), actions: [{ label: "Cancel" }, { label: confirm, kind, onClick: onConfirm }] });
}
const memberOptions = (S, { none = "Nobody" } = {}) => [["", none], ...S.members.map((m) => [m.xuid, m.name + (m.xuid === S.me.xuid ? " (you)" : "")])];

// =====================================================================================================================
// 1. Tasks
// =====================================================================================================================
function tasksView(box, S) {
  let tasks = [], mineOnly = false, col = "todo", dragId = null, openCap = 300;
  const board = h("div", { class: "bwt-board" });
  const bar = h("div", { class: "bwt-bar" });
  box.append(bar, board);

  async function load() {
    try { const r = await S.get("/tasks"); tasks = r.tasks; openCap = r.openCap; }
    catch (e) { board.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the tasks." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) draw();
  }
  const visible = () => tasks.filter((t) => !mineOnly || t.assignee?.xuid === S.me.xuid);
  const colTasks = (st) => visible().filter((t) => t.status === st).sort((a, b) => a.pos - b.pos);

  function drawBar() {
    const open = tasks.filter((t) => t.status !== "done").length;
    bar.replaceChildren(
      h("div", { class: "bwt-seg", role: "group", "aria-label": "Whose tasks" },
        ...[["Everyone", false], ["Mine", true]].map(([l, v]) => h("button", { type: "button", class: "bwt-segbtn", "aria-pressed": String(mineOnly === v), text: l, onclick: () => { mineOnly = v; draw(); } }))),
      h("span", { class: "bwt-count", text: `${open} of ${openCap} open tasks` }),
      h("span", { class: "bwt-grow" }),
      btn("New task", "btn-primary", () => editTask(null, "todo")));
  }
  function card(t) {
    const done = t.checklist.filter((c) => c.d).length;
    const c = h("article", { class: `bwt-card prio-${t.priority}`, draggable: "true", tabindex: "0", "data-id": String(t.id), role: "button", "aria-label": `${t.title}. ${STATUS_NAMES[t.status]}. Open task.` },
      h("div", { class: "bwt-card-top" }, t.priority === "high" || t.priority === "urgent" ? chip(PRIORITY_NAMES[t.priority], t.priority === "urgent" ? "bad" : "warn") : null, ...t.labels.slice(0, 3).map((l) => chip(l, "label"))),
      h("b", { class: "bwt-card-title", text: t.title }),
      h("div", { class: "bwt-card-meta" },
        t.due ? h("span", { class: `bwt-due${t.overdue ? " late" : ""}` }, icon("clock", 13), niceDay(t.due)) : null,
        t.checklist.length ? h("span", { class: "bwt-meta" }, icon("check", 13), `${done}/${t.checklist.length}`) : null,
        t.comments ? h("span", { class: "bwt-meta" }, icon("chat", 13), String(t.comments)) : null,
        h("span", { class: "bwt-grow" }),
        t.assignee ? h("span", { class: "bwt-assignee", title: t.assignee.name }, initial(t.assignee.name)) : null),
      h("div", { class: "bwt-movebar" },
        iconBtn("left", "Move to the previous column", (e) => { e.stopPropagation(); step(t, -1); }),
        h("span", { class: "bwt-movelabel", text: "Move" }),
        iconBtn("right", "Move to the next column", (e) => { e.stopPropagation(); step(t, 1); })));
    c.addEventListener("click", () => editTask(t));
    c.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === c) editTask(t); });
    c.addEventListener("dragstart", (e) => { dragId = t.id; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", String(t.id)); } catch { /* some browsers */ } });
    c.addEventListener("dragend", () => { dragId = null; c.classList.remove("dragging"); board.querySelectorAll(".drop-before,.drop-col").forEach((x) => x.classList.remove("drop-before", "drop-col")); });
    c.addEventListener("dragover", (e) => { if (dragId == null || dragId === t.id) return; e.preventDefault(); e.stopPropagation(); board.querySelectorAll(".drop-before").forEach((x) => x.classList.remove("drop-before")); c.classList.add("drop-before"); });
    c.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); if (dragId != null) move(dragId, t.status, t.id); });
    return c;
  }
  function draw() {
    drawBar();
    board.replaceChildren(
      h("div", { class: "bwt-colswitch", role: "tablist", "aria-label": "Column" }, ...STATUS_ORDER.map((s) =>
        h("button", { type: "button", role: "tab", class: "bwt-segbtn", "aria-selected": String(col === s), onclick: () => { col = s; draw(); } }, STATUS_NAMES[s], h("small", { text: String(colTasks(s).length) })))),
      h("div", { class: "bwt-cols" }, ...STATUS_ORDER.map((s) => {
        const list = colTasks(s);
        const c = h("section", { class: `bwt-col${col === s ? " on" : ""}`, "data-status": s, "aria-label": STATUS_NAMES[s] },
          h("header", {}, h("b", { text: STATUS_NAMES[s] }), h("span", { class: "bwt-count", text: String(list.length) }), h("span", { class: "bwt-grow" }),
            s === "done" ? null : iconBtn("plus", `Add a task to ${STATUS_NAMES[s]}`, () => editTask(null, s))),
          h("div", { class: "bwt-cards" }, ...(list.length ? list.map(card) : [h("p", { class: "bwt-colempty", text: s === "done" ? "Finished tasks show up here." : "Drop a task here" })])));
        c.addEventListener("dragover", (e) => { if (dragId == null) return; e.preventDefault(); c.classList.add("drop-col"); });
        c.addEventListener("dragleave", (e) => { if (!c.contains(e.relatedTarget)) c.classList.remove("drop-col"); });
        c.addEventListener("drop", (e) => { e.preventDefault(); if (dragId != null) move(dragId, s, null); });
        return c;
      })));
  }
  // moves a card (and saves the order). The screen changes at once; if the server says no, it goes back.
  async function move(id, status, beforeId) {
    const t = tasks.find((x) => x.id === id);
    if (!t || (beforeId === id)) return;
    const before = JSON.parse(JSON.stringify(tasks));
    const target = tasks.filter((x) => x.status === status && x.id !== id).sort((a, b) => a.pos - b.pos);
    const idx = beforeId ? target.findIndex((x) => x.id === beforeId) : -1;
    const at = idx < 0 ? target.length : idx;
    target.splice(at, 0, t); t.status = status;
    target.forEach((x, i) => { x.pos = (i + 1) * 1024; });
    col = status; draw();
    const r = await S.act(`/tasks/${id}/move`, { status, beforeId: beforeId || null }, { quiet: true });
    if (!r) { tasks = before; draw(); } else load();   // reload: the server may have renumbered
  }
  const step = (t, dir) => { const i = STATUS_ORDER.indexOf(t.status) + dir; if (i >= 0 && i < STATUS_ORDER.length) move(t.id, STATUS_ORDER[i], null); };

  // create / edit / discuss one task
  async function editTask(t, status = "todo") {
    let detail = null;
    if (t) { try { detail = await S.get(`/tasks/${t.id}`); } catch (e) { S.toast(e.message); return; } }
    const can = !t || detail.canEdit, lead = S.caps.lead;
    const task = detail?.task || { title: "", body: "", status, priority: "normal", due: null, assignee: null, labels: [], checklist: [] };
    const f = {
      title: input("bwt-t-title", task.title, { maxlength: "120", placeholder: "What needs doing?" }),
      body: area("bwt-t-body", task.body, 3, { maxlength: "2000", placeholder: "Details (optional)" }),
      assignee: select("bwt-t-who", lead ? memberOptions(S, { none: "Nobody yet" }) : [["", "Nobody yet"], [S.me.xuid, "Me"]], task.assignee?.xuid || ""),
      due: input("bwt-t-due", task.due || "", { type: "date" }),
      priority: select("bwt-t-prio", Object.entries(PRIORITY_NAMES), task.priority),
      status: select("bwt-t-status", STATUS_ORDER.map((s) => [s, STATUS_NAMES[s]]), task.status),
      labels: input("bwt-t-labels", task.labels.join(", "), { placeholder: "e.g. Menu, Urgent (up to 5)" }),
    };
    let checklist = task.checklist.map((c) => ({ ...c }));
    const checkBox = h("div", { class: "bwt-check" });
    const newItem = input("bwt-t-newitem", "", { maxlength: "120", placeholder: "Add a step" });
    const drawCheck = () => {
      checkBox.replaceChildren(...checklist.map((c, i) => h("label", { class: "bwt-checkrow" },
        h("input", { type: "checkbox", checked: c.d, disabled: !can, onchange: (e) => { c.d = e.target.checked; } }),
        h("span", { text: c.t }),
        can ? h("button", { type: "button", class: "bwt-x", "aria-label": `Remove ${c.t}`, onclick: (e) => { e.preventDefault(); checklist.splice(i, 1); drawCheck(); } }, icon("x", 14)) : null)));
      if (can && checklist.length < 10) checkBox.append(h("div", { class: "bwt-checkadd" }, newItem, btn("Add", "btn-secondary", addItem)));
      else if (can) checkBox.append(h("p", { class: "bwt-fine", text: "10 steps is the most a task can have." }));
    };
    const addItem = () => { const v = newItem.value.trim(); if (v && checklist.length < 10) { checklist.push({ t: v.slice(0, 120), d: false }); newItem.value = ""; drawCheck(); newItem.focus?.(); } };
    newItem.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addItem(); } });
    drawCheck();
    if (!can) Object.values(f).forEach((x) => { x.disabled = true; });

    const commentsBox = h("div", { class: "bwt-comments" });
    const cInput = input("bwt-t-comment", "", { maxlength: "600", placeholder: "Write a comment" });
    const drawComments = (list) => commentsBox.replaceChildren(...(list.length ? list.map((c) => h("div", { class: "bwt-comment" }, initial(c.name),
      h("div", {}, h("b", { text: c.name }), h("small", { text: ` ${ago(c.at)}` }), h("p", { text: c.body })),
      c.canDelete ? h("button", { type: "button", class: "bwt-x", "aria-label": "Delete comment", onclick: async () => { if (await S.act(`/tasks/${t.id}/comments/${c.id}/delete`, {}, { quiet: true })) refreshComments(); } }, icon("trash", 14)) : null))
      : [h("p", { class: "bwt-fine", text: "No comments yet." })]));
    const refreshComments = async () => { try { drawComments((await S.get(`/tasks/${t.id}`)).comments); } catch { /* keep what we have */ } };
    if (t) drawComments(detail.comments);
    const body = h("div", { class: "form bwt-form" },
      field("Title", f.title), field("Description", f.body),
      h("div", { class: "bwt-two" }, field("Assigned to", f.assignee), field("Due date", f.due)),
      h("div", { class: "bwt-two" }, field("Priority", f.priority), t ? field("Column", f.status) : null),
      field("Labels", f.labels), h("div", { class: "field" }, h("span", { class: "field-label", text: `Checklist (${checklist.length}/10)` }), checkBox),
      t ? h("div", { class: "field" }, h("span", { class: "field-label", text: "Comments" }), commentsBox,
        h("div", { class: "bwt-checkadd" }, cInput, btn("Send", "btn-secondary", async () => { const v = cInput.value.trim(); if (!v) return; if (await S.act(`/tasks/${t.id}/comments`, { body: v }, { quiet: true })) { cInput.value = ""; refreshComments(); } }))) : null,
      t ? h("details", { class: "bwt-trail" }, h("summary", { text: "Activity on this task" }), ...(detail.trail.length ? detail.trail.map((x) => h("p", {}, h("b", { text: x.who }), ` ${x.action}${x.detail ? ": " + x.detail : ""} `, h("small", { text: ago(x.at) }))) : [h("p", { class: "bwt-fine", text: "Nothing yet." })])) : null);
    const payload = () => ({ title: f.title.value, body: f.body.value, assignee: f.assignee.value || null, due: f.due.value || null, priority: f.priority.value, checklist, labels: f.labels.value.split(",").map((x) => x.trim()).filter(Boolean) });
    const actions = [{ label: "Close" }];
    if (t && detail.canDelete) actions.push({ label: "Delete", kind: "danger", onClick: () => { confirmDialog({ title: "Delete this task?", lines: [`"${task.title}" and its comments will be removed for everyone.`], confirm: "Delete task", kind: "danger", onConfirm: async () => { await S.act(`/tasks/${t.id}/delete`, {}, { strict: true }); S.toast("Task deleted."); load(); } }); } });
    if (can) actions.push({ label: t ? "Save" : "Add task", kind: "primary", onClick: async () => {
      if (t) { await S.act(`/tasks/${t.id}/update`, payload(), { strict: true, quiet: true }); if (f.status.value !== t.status) await S.act(`/tasks/${t.id}/move`, { status: f.status.value }, { strict: true, quiet: true }); S.toast("Saved."); }
      else await S.act("/tasks", { ...payload(), status: f.status.value || status }, { strict: true });
      load();
    } });
    dialog({ title: t ? "Task" : "New task", body, actions, wide: true });
  }
  load();
}

// =====================================================================================================================
// 2. Goals
// =====================================================================================================================
const fmtNum = (n, unit) => { const v = Number(n); const s = Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 1 }) : String(Math.round(v * 100) / 100); return unit === "$" ? `$${s}` : `${s}${unit && unit !== "stars" ? " " + unit : unit === "stars" ? " ★" : ""}`; };
const bar = (pct, cls = "") => h("div", { class: `bwt-progress ${cls}`.trim(), role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct * 100)) }, h("i", { style: `width:${Math.round(pct * 100)}%` }));
function quarterChoices() {
  const out = [["", "No quarter"]], d = new Date(), y = d.getFullYear(), q = Math.floor(d.getMonth() / 3) + 1;
  for (let i = 0; i < 5; i++) { const qq = ((q - 1 + i) % 4) + 1, yy = y + Math.floor((q - 1 + i) / 4); out.push([`${yy}-Q${qq}`, `Q${qq} ${yy}`]); }
  return out;
}
function goalsView(box, S) {
  let goals = [], metrics = {};
  const list = h("div", { class: "bwt-goals" });
  box.append(h("div", { class: "bwt-bar" }, h("span", { class: "bwt-count", text: "Objectives and key results" }), h("span", { class: "bwt-grow" }), S.caps.lead ? btn("New goal", "btn-primary", () => goalDialog(null)) : null), list);
  async function load() {
    try { const r = await S.get("/goals"); goals = r.goals; metrics = r.metrics; }
    catch (e) { list.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the goals." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) draw();
  }
  function krRow(g, k) {
    return h("div", { class: "bwt-kr" },
      h("div", { class: "bwt-kr-top" }, h("span", { class: "bwt-kr-name" }, k.title, k.metric ? chip(`Tracks ${metrics[k.metric]?.name?.toLowerCase() || k.metric}`, "accent") : null),
        h("span", { class: "bwt-kr-end" }, h("b", { text: `${fmtNum(k.value, k.unit)} / ${fmtNum(k.target, k.unit)}` }),
          g.canUpdate && !k.metric && g.status === "active" ? btn("Update", "btn-secondary btn-sm", () => progressDialog(g, k)) : null,
          g.canEdit ? iconBtn("edit", "Edit key result", () => krDialog(g, k)) : null)),
      bar(k.pct, k.pct >= 1 ? "full" : ""));
  }
  function draw() {
    if (!goals.length) { list.replaceChildren(empty("No goals yet", S.caps.lead ? "Set an objective and the numbers that show you're getting there." : "Goals your managers set will show up here.", S.caps.lead ? btn("Set the first goal", "btn-primary", () => goalDialog(null)) : null)); return; }
    list.replaceChildren(...goals.map((g) => h("article", { class: `bwt-goal${g.status !== "active" ? " off" : ""}` },
      h("header", {}, h("div", {}, h("h3", { text: g.title }), g.body ? h("p", { class: "bwt-muted", text: g.body }) : null,
        h("div", { class: "bwt-chips" }, g.quarter ? chip(g.quarter.replace("-", " ")) : null, g.due ? chip(`Due ${niceDay(g.due)}`, g.overdue ? "bad" : "") : null, g.owner ? chip(`Owner: ${g.owner.name}`) : null, g.status !== "active" ? chip(g.status === "done" ? "Done" : "Archived", "ok") : null)),
        h("div", { class: "bwt-goal-pct" }, h("b", { text: `${Math.round(g.pct * 100)}%` }), g.canEdit ? iconBtn("edit", "Edit goal", () => goalDialog(g)) : null)),
      bar(g.pct, g.pct >= 1 ? "full" : ""),
      g.keyResults.length ? h("div", { class: "bwt-krs" }, ...g.keyResults.map((k) => krRow(g, k))) : h("p", { class: "bwt-fine", text: "No key results yet." }),
      g.canEdit && g.keyResults.length < 5 ? btn("Add a key result", "btn-secondary btn-sm", () => krDialog(g, null)) : null)));
  }
  function goalDialog(g) {
    const f = { title: input("bwt-g-title", g?.title || "", { maxlength: "120", placeholder: "e.g. Become the favourite cafe in town" }), body: area("bwt-g-body", g?.body || "", 2, { maxlength: "600" }),
      owner: select("bwt-g-owner", memberOptions(S, { none: "No owner" }), g?.owner?.xuid || ""), quarter: select("bwt-g-q", quarterChoices(), g?.quarter || ""), due: input("bwt-g-due", g?.due || "", { type: "date" }),
      status: select("bwt-g-status", [["active", "Active"], ["done", "Done"], ["archived", "Archived"]], g?.status || "active") };
    const rows = []; const rowsBox = h("div", { class: "bwt-krform" });
    const addRow = () => {
      if (rows.length >= 5) return;
      const r = { title: input("", "", { placeholder: "Key result, e.g. 100 customers", maxlength: "100" }), target: input("", "", { type: "number", placeholder: "Target", step: "any", inputmode: "decimal" }), unit: input("", "", { placeholder: "Unit", maxlength: "12" }),
        metric: select("", [["", "I'll update it myself"], ...Object.entries(metrics).map(([k, v]) => [k, `Follows: ${v.name}`])], "") };
      r.metric.id = ""; rows.push(r);
      rowsBox.append(h("div", { class: "bwt-krrow" }, r.title, h("div", { class: "bwt-two" }, r.target, r.unit), r.metric));
    };
    if (!g) addRow();
    const body = h("div", { class: "form bwt-form" }, field("Objective", f.title), field("Details", f.body), h("div", { class: "bwt-two" }, field("Owner", f.owner), field("Quarter", f.quarter)), field("Due date", f.due), g ? field("Status", f.status) : null,
      !g ? h("div", { class: "field" }, h("span", { class: "field-label", text: "Key results (up to 5)" }), rowsBox, btn("Add another", "btn-secondary btn-sm", addRow)) : null);
    const actions = [{ label: "Cancel" }];
    if (g) actions.push({ label: "Delete", kind: "danger", onClick: () => confirmDialog({ title: "Delete this goal?", lines: [`"${g.title}" and its key results will be removed.`], confirm: "Delete goal", kind: "danger", onConfirm: async () => { await S.act(`/goals/${g.id}/delete`, {}, { strict: true }); load(); } }) });
    actions.push({ label: g ? "Save" : "Add goal", kind: "primary", onClick: async () => {
      const common = { title: f.title.value, body: f.body.value, owner: f.owner.value || null, quarter: f.quarter.value, due: f.due.value || null };
      if (g) await S.act(`/goals/${g.id}/update`, { ...common, status: f.status.value }, { strict: true });
      else await S.act("/goals", { ...common, keyResults: rows.filter((r) => r.title.value.trim()).map((r) => ({ title: r.title.value, target: r.target.value, unit: r.unit.value, metric: r.metric.value || null })) }, { strict: true });
      load();
    } });
    dialog({ title: g ? "Edit goal" : "New goal", body, actions, wide: true });
  }
  function krDialog(g, k) {
    const f = { title: input("bwt-k-title", k?.title || "", { maxlength: "100" }), target: input("bwt-k-target", k ? String(k.target) : "", { type: "number", step: "any", inputmode: "decimal" }), start: input("bwt-k-start", k ? String(k.start) : "", { type: "number", step: "any", inputmode: "decimal" }),
      value: input("bwt-k-value", k ? String(k.value) : "", { type: "number", step: "any", inputmode: "decimal" }), unit: input("bwt-k-unit", k?.unit || "", { maxlength: "12" }),
      metric: select("bwt-k-metric", [["", "I'll update it myself"], ...Object.entries(metrics).map(([m, v]) => [m, `Follows: ${v.name}`])], k?.metric || "") };
    const body = h("div", { class: "form bwt-form" }, field("Key result", f.title), h("div", { class: "bwt-two" }, field("Target", f.target), field("Unit", f.unit)), field("Where does the number come from?", f.metric, "Built-in numbers refresh by themselves every few minutes."),
      h("div", { class: "bwt-two" }, field("Starting at", f.start, "Leave empty to start from today's number."), field("Now", f.value)));
    const actions = [{ label: "Cancel" }];
    if (k) actions.push({ label: "Remove", kind: "danger", onClick: async () => { await S.act(`/goals/${g.id}/results/${k.id}/delete`, {}, { strict: true }); load(); } });
    actions.push({ label: k ? "Save" : "Add", kind: "primary", onClick: async () => {
      const p = { title: f.title.value, target: f.target.value, unit: f.unit.value, metric: f.metric.value || null, start: f.start.value, value: f.value.value };
      if (k) await S.act(`/goals/${g.id}/results/${k.id}/update`, p, { strict: true, quiet: true }); else await S.act(`/goals/${g.id}/results`, p, { strict: true, quiet: true });
      load();
    } });
    dialog({ title: k ? "Edit key result" : "New key result", body, actions });
  }
  function progressDialog(g, k) {
    const v = input("bwt-p-value", String(k.value), { type: "number", step: "any", inputmode: "decimal" });
    dialog({ title: "Update progress", body: h("div", { class: "form" }, h("p", { class: "bwt-muted", text: k.title }), field(`Where are you now? (target ${fmtNum(k.target, k.unit)})`, v)),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { await S.act(`/goals/${g.id}/results/${k.id}/progress`, { value: v.value }, { strict: true, quiet: true }); S.toast("Progress saved."); load(); } }] });
  }
  load();
}

// =====================================================================================================================
// 3. Notes
// =====================================================================================================================
const SHARE_NAMES = { everyone: "Whole team", managers: "Managers only", private: "Only me" };
function notesView(box, S) {
  let data = { notes: [], folders: [], limits: {} }, folder = "all", q = "";
  const root = h("div", { class: "bwt-notes" });
  box.append(root);
  async function load() {
    try { data = await S.get("/notes"); }
    catch (e) { root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the notes." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) list();
  }
  function list() {
    const shown = data.notes.filter((n) => (folder === "all" || (folder === "none" ? !n.folderId : n.folderId === folder)) && (!q || (n.title + " " + n.snippet).toLowerCase().includes(q.toLowerCase())));
    const search = h("input", { class: "input bwt-search", type: "search", placeholder: "Search notes", value: q, "aria-label": "Search notes", oninput: (e) => { q = e.target.value; const pos = e.target.selectionStart; list(); const s = root.querySelector(".bwt-search"); s?.focus(); s?.setSelectionRange(pos, pos); } });
    root.replaceChildren(
      h("div", { class: "bwt-bar" }, search, h("span", { class: "bwt-count", text: `${data.notes.length} of ${data.limits.notes} notes` }), h("span", { class: "bwt-grow" }), btn("New note", "btn-primary", () => edit(null))),
      h("div", { class: "bwt-chiprow", role: "group", "aria-label": "Folders" },
        ...[["all", "All notes"], ["none", "No folder"], ...data.folders.map((f) => [f.id, f.name])].map(([k, label]) => h("button", { type: "button", class: "bwt-fchip", "aria-pressed": String(folder === k), text: label, onclick: () => { folder = k; list(); } })),
        data.folders.length < data.limits.folders ? h("button", { type: "button", class: "bwt-fchip add", onclick: newFolder }, icon("plus", 13), "Folder") : null,
        typeof folder === "number" && S.caps.lead ? h("button", { type: "button", class: "bwt-fchip add", onclick: () => folderMenu(data.folders.find((f) => f.id === folder)) }, icon("edit", 13), "Manage folder") : null),
      shown.length ? h("div", { class: "bwt-notegrid" }, ...shown.map((n) => h("button", { type: "button", class: "bwt-notecard", onclick: () => read(n.id) },
        h("div", { class: "bwt-notehead" }, n.pinned ? icon("pin", 14) : null, h("b", { text: n.title })),
        h("p", { text: n.snippet || "Empty note" }), h("div", { class: "bwt-chips" }, chip(SHARE_NAMES[n.share], n.share === "everyone" ? "" : "accent"), h("small", { text: `${n.updatedBy || n.author}, ${ago(n.updatedAt)}` })))))
        : empty(q ? "Nothing matches" : "No notes here yet", "Write down procedures, meeting notes and plans for your team.", btn("Write a note", "btn-primary", () => edit(null))));
  }
  function newFolder() {
    const name = input("bwt-f-name", "", { maxlength: "40" });
    dialog({ title: "New folder", body: h("div", { class: "form" }, field("Folder name", name)), actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", onClick: async () => { await S.act("/folders", { name: name.value }, { strict: true, quiet: true }); load(); } }] });
  }
  function folderMenu(f) {
    if (!f) return;
    const name = input("bwt-f-name", f.name, { maxlength: "40" });
    dialog({ title: "Folder", body: h("div", { class: "form" }, field("Folder name", name), h("p", { class: "bwt-fine", text: "Deleting a folder keeps its notes. They move to \"No folder\"." })),
      actions: [{ label: "Cancel" }, { label: "Delete folder", kind: "danger", onClick: async () => { await S.act(`/folders/${f.id}/delete`, {}, { strict: true, quiet: true }); folder = "all"; load(); } },
        { label: "Rename", kind: "primary", onClick: async () => { await S.act(`/folders/${f.id}/rename`, { name: name.value }, { strict: true, quiet: true }); load(); } }] });
  }
  async function read(id) {
    let d;
    try { d = await S.get(`/notes/${id}`); } catch (e) { S.toast(e.message); load(); return; }
    const n = d.note;
    root.replaceChildren(
      h("div", { class: "bwt-bar" }, btn("Back to notes", "btn-secondary", load), h("span", { class: "bwt-grow" }),
        n.canEdit ? iconBtn(n.pinned ? "pin" : "pin", n.pinned ? "Unpin" : "Pin to the top", async () => { if (await S.act(`/notes/${id}/update`, { pinned: !n.pinned }, { quiet: true })) read(id); }, n.pinned ? "on" : "") : null,
        d.versions.length ? btn("History", "btn-secondary", () => history(n, d.versions)) : null,
        n.canEdit ? btn("Edit", "btn-primary", () => edit(n)) : null),
      h("article", { class: "bwt-doc" }, h("h2", { text: n.title }), h("div", { class: "bwt-chips" }, chip(SHARE_NAMES[n.share], n.share === "everyone" ? "" : "accent"), h("small", { text: `By ${n.author}. Edited ${ago(n.updatedAt)}${n.updatedBy && n.updatedBy !== n.author ? " by " + n.updatedBy : ""}` })), renderMarkdown(n.body)));
  }
  function history(n, versions) {
    const rows = versions.map((v) => h("div", { class: "bwt-hist" }, h("div", {}, h("b", { text: `${v.by}` }), h("small", { text: ` ${ago(v.at)}` }), h("p", { class: "bwt-muted", text: v.preview || "(empty)" })),
      n.canEdit ? btn("Restore", "btn-secondary btn-sm", () => confirmDialog({ title: "Restore this version?", lines: ["The current text is saved in the history first, so you can come back to it."], confirm: "Restore", onConfirm: async () => { await S.act(`/notes/${n.id}/restore`, { versionId: v.id }, { strict: true }); read(n.id); } })) : null));
    dialog({ title: "Older versions", body: h("div", { class: "bwt-histbox" }, ...rows, h("p", { class: "bwt-fine", text: "The last 10 versions are kept." })), actions: [{ label: "Close" }] });
  }
  async function edit(n) {
    let full = n;
    if (n && n.body === undefined) { try { full = (await S.get(`/notes/${n.id}`)).note; } catch (e) { S.toast(e.message); return; } }
    const f = { title: input("bwt-n-title", full?.title || "", { maxlength: "100", placeholder: "Title" }), body: area("bwt-n-body", full?.body || "", 14, { maxlength: String(data.limits.body), placeholder: "Write here. Use # for headings, - for bullets and **bold**." }),
      folder: select("bwt-n-folder", [["", "No folder"], ...data.folders.map((x) => [x.id, x.name])], full?.folderId || ""),
      share: select("bwt-n-share", [["everyone", "Whole team"], ...(S.caps.lead ? [["managers", "Managers only"]] : []), ...(!full || full.mine ? [["private", "Only me"]] : [])], full?.share || "everyone") };
    const preview = h("div", { class: "bwt-preview", hidden: true }); let showing = false;
    const tabs = h("div", { class: "bwt-seg" }, ...[["Write", false], ["Preview", true]].map(([l, v]) => h("button", { type: "button", class: "bwt-segbtn", "aria-pressed": String(showing === v), text: l, onclick: (e) => { showing = v; f.body.hidden = v; preview.hidden = !v; if (v) preview.replaceChildren(renderMarkdown(f.body.value)); tabs.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String((i === 1) === v))); } })));
    const msg = h("p", { class: "form-error", role: "alert" });
    root.replaceChildren(h("div", { class: "bwt-bar" }, btn("Cancel", "btn-secondary", () => (full ? read(full.id) : load())), h("span", { class: "bwt-grow" }),
      full ? btn("Delete", "btn-danger", () => confirmDialog({ title: "Delete this note?", lines: [`"${full.title}" and its history will be removed.`], confirm: "Delete note", kind: "danger", onConfirm: async () => { await S.act(`/notes/${full.id}/delete`, {}, { strict: true }); load(); } })) : null,
      btn("Save", "btn-primary", async (e) => {
        e.target.disabled = true; msg.textContent = "";
        try { const p = { title: f.title.value, body: f.body.value, folderId: f.folder.value || null, share: f.share.value }; const r = full ? await postJson(S.api(`/notes/${full.id}/update`), p) : await postJson(S.api("/notes"), p); S.toast("Note saved."); full ? read(full.id) : read(r.id); }
        catch (err) { msg.textContent = err.message; e.target.disabled = false; }
      })),
      h("div", { class: "bwt-editor" }, f.title, h("div", { class: "bwt-two" }, field("Folder", f.folder), field("Who can read it", f.share)), tabs, f.body, preview, msg,
        h("p", { class: "bwt-fine", text: "Links can only point to pages inside Galaxy Business, like [our shop](#/c/12). Anything else is shown as plain text." })));
  }
  load();
}

// =====================================================================================================================
// 4. Calendar
// =====================================================================================================================
const KIND_NAMES = { meeting: "Meeting", launch: "Launch", payday: "Payday", other: "Other" };
function calendarView(box, S) {
  let mode = "month", cursor = new Date(); cursor.setDate(1); cursor.setHours(0, 0, 0, 0);
  let sel = todayStr(), items = [];
  const root = h("div", { class: "bwt-cal" });
  box.append(root);
  const itemDay = (it) => (it.type === "event" ? (it.allDay ? it.start.slice(0, 10) : localDay(new Date(it.start))) : it.day);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  async function load() {
    let from, to;
    if (mode === "month") { const first = new Date(cursor); const off = (first.getDay() + 6) % 7; from = addDays(first, -off - 1); to = addDays(from, 44); }
    else { from = new Date(); from.setHours(0, 0, 0, 0); to = addDays(from, 60); from = addDays(from, -1); }
    try { items = (await S.get(`/calendar?from=${localDay(from)}&to=${localDay(to)}`)).items; }
    catch (e) { root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the calendar." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) draw();
  }
  const dayItems = (d) => items.filter((it) => itemDay(it) === d).sort((a, b) => (a.type === "event" ? a.start : "0") .localeCompare(b.type === "event" ? b.start : "0"));
  const label = (it) => it.type === "event" ? `${it.allDay ? "" : niceTime(it.start) + " "}${it.title}` : it.type === "task" ? `Due: ${it.title}` : it.type === "goal" ? `Goal due: ${it.title}` : it.title;
  const cls = (it) => it.type === "event" ? `ev ${it.kind}` : it.type === "payday" ? "ev payday" : it.type;
  const chipFor = (it) => h("button", { type: "button", class: `bwt-evchip ${cls(it)}`, onclick: (e) => { e.stopPropagation(); open(it); }, title: label(it) }, label(it));
  function open(it) { if (it.type === "event") eventDialog(it); else if (it.type === "task") S.toast(`Task due ${niceDay(it.day)}: ${it.title}. Find it on the Tasks board.`); else if (it.type === "goal") S.toast(`Goal due ${niceDay(it.day)}: ${it.title}.`); else S.toast(it.paid ? "Payroll was paid on this day." : "Payroll can be run again from this day."); }
  function head() {
    return h("div", { class: "bwt-bar" },
      h("div", { class: "bwt-seg", role: "group", "aria-label": "View" }, ...[["Month", "month"], ["Agenda", "agenda"]].map(([l, v]) => h("button", { type: "button", class: "bwt-segbtn", "aria-pressed": String(mode === v), text: l, onclick: () => { mode = v; load(); } }))),
      mode === "month" ? h("div", { class: "bwt-monthnav" }, iconBtn("left", "Previous month", () => { cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1); load(); }), h("b", { text: cursor.toLocaleDateString([], { month: "long", year: "numeric" }) }),
        iconBtn("right", "Next month", () => { cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1); load(); }), btn("Today", "btn-secondary btn-sm", () => { cursor = new Date(); cursor.setDate(1); sel = todayStr(); load(); })) : null,
      h("span", { class: "bwt-grow" }), btn("New event", "btn-primary", () => eventForm(null, sel)));
  }
  function draw() { root.replaceChildren(head(), mode === "month" ? month() : agenda()); }
  function month() {
    const first = new Date(cursor), off = (first.getDay() + 6) % 7, start = addDays(first, -off), today = todayStr();
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i), ds = localDay(d), its = dayItems(ds);
      cells.push(h("div", { class: `bwt-day${d.getMonth() !== first.getMonth() ? " out" : ""}${ds === today ? " today" : ""}${ds === sel ? " sel" : ""}`, role: "button", tabindex: "0", "aria-label": `${longDay(ds)}, ${its.length} items`, onclick: () => { sel = ds; draw(); },
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sel = ds; draw(); } } },
        h("span", { class: "bwt-daynum", text: String(d.getDate()) }),
        h("div", { class: "bwt-dayitems" }, ...its.slice(0, 3).map(chipFor), its.length > 3 ? h("small", { text: `+${its.length - 3} more` }) : null),
        h("div", { class: "bwt-dots" }, ...its.slice(0, 4).map((it) => h("i", { class: cls(it) })))));
    }
    const list = dayItems(sel);
    return h("div", {}, h("div", { class: "bwt-weekdays" }, ...["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => h("span", { text: x }))), h("div", { class: "bwt-grid" }, ...cells),
      h("section", { class: "bwt-agenda" }, h("h3", { text: longDay(sel) }), ...(list.length ? list.map(agendaRow) : [h("p", { class: "bwt-fine", text: "Nothing on this day." })])));
  }
  function agendaRow(it) {
    return h("button", { type: "button", class: "bwt-agrow", onclick: () => open(it) }, h("span", { class: `bwt-agdot ${cls(it)}`, "aria-hidden": "true" }),
      h("div", {}, h("b", { text: it.type === "event" ? it.title : label(it) }), h("small", { text: it.type === "event" ? `${it.allDay ? "All day" : niceTime(it.start) + (it.end ? " to " + niceTime(it.end) : "")}${it.recur !== "none" ? ", repeats " + it.recur : ""}` : it.type === "payday" ? (it.paid ? "Paid" : "Payroll can run") : it.who || "" })),
      it.type === "event" && it.rsvp.mine ? chip({ yes: "Going", maybe: "Maybe", no: "Can't go" }[it.rsvp.mine], it.rsvp.mine === "yes" ? "ok" : "") : null);
  }
  function agenda() {
    const byDay = new Map();
    for (const it of items.slice().sort((a, b) => itemDay(a).localeCompare(itemDay(b)))) { if (itemDay(it) < todayStr()) continue; (byDay.get(itemDay(it)) || byDay.set(itemDay(it), []).get(itemDay(it))).push(it); }
    if (!byDay.size) return empty("Nothing coming up", "Add a meeting, a launch or a payday.", btn("New event", "btn-primary", () => eventForm(null, todayStr())));
    return h("div", { class: "bwt-agendalist" }, ...[...byDay].map(([d, list]) => h("section", { class: "bwt-agenda" }, h("h3", { text: d === todayStr() ? `Today, ${longDay(d)}` : longDay(d) }), ...list.sort((a, b) => (a.start || "").localeCompare(b.start || "")).map(agendaRow))));
  }
  function eventDialog(it) {
    const counts = it.rsvp;
    const mark = async (answer) => { const r = await S.act(`/events/${it.id}/rsvp`, { answer, occ: it.occ }, { quiet: true }); if (r) { S.toast(answer === "none" ? "Answer removed." : "Thanks, noted."); d.close(); load(); } };
    const who = h("div", { class: "bwt-who" });
    const body = h("div", { class: "bwt-evbody" },
      h("div", { class: "bwt-chips" }, chip(KIND_NAMES[it.kind]), it.recur !== "none" ? chip(`Repeats ${it.recur}${it.until ? " until " + niceDay(it.until) : ""}`) : null),
      h("p", { class: "bwt-when", text: `${longDay(itemDay(it))}${it.allDay ? ", all day" : `, ${niceTime(it.start)}${it.end ? " to " + niceTime(it.end) : ""}`}` }),
      it.body ? h("p", { text: it.body }) : null, h("p", { class: "bwt-fine", text: `Added by ${it.by}` }),
      h("div", { class: "bwt-rsvp", role: "group", "aria-label": "Will you be there?" }, ...[["yes", "Going"], ["maybe", "Maybe"], ["no", "Can't go"]].map(([a, l]) => h("button", { type: "button", class: "bwt-segbtn", "aria-pressed": String(counts.mine === a), onclick: () => mark(counts.mine === a ? "none" : a) }, l, h("small", { text: String(counts[a]) })))), who,
      btn("See who answered", "btn-secondary btn-sm", async (e) => { try { const r = await S.get(`/events/${it.id}/who?occ=${it.occ}`); who.replaceChildren(...(r.answers.length ? r.answers.map((a) => h("p", {}, h("b", { text: a.name }), `: ${{ yes: "Going", maybe: "Maybe", no: "Can't go" }[a.answer]}`)) : [h("p", { class: "bwt-fine", text: "No answers yet." })])); e.target.remove(); } catch (err) { S.toast(err.message); } }));
    const actions = [{ label: "Close" }];
    if (it.canEdit) { actions.push({ label: "Delete", kind: "danger", onClick: () => confirmDialog({ title: "Delete this event?", lines: [it.recur !== "none" ? "Every repeat of this event will be removed." : `"${it.title}" will be removed for everyone.`], confirm: "Delete event", kind: "danger", onConfirm: async () => { await S.act(`/events/${it.id}/delete`, {}, { strict: true }); load(); } }) }); actions.push({ label: "Edit", kind: "primary", onClick: () => { setTimeout(() => eventForm(it, itemDay(it)), 0); } }); }
    const d = dialog({ title: it.title, body, actions });
  }
  function eventForm(ev, day) {
    const start = ev ? new Date(ev.start) : null;
    const f = { title: input("bwt-e-title", ev?.title || "", { maxlength: "100", placeholder: "e.g. Weekly team meeting" }), kind: select("bwt-e-kind", Object.entries(KIND_NAMES), ev?.kind || "meeting"),
      date: input("bwt-e-date", ev ? (ev.allDay ? ev.start.slice(0, 10) : localDay(start)) : day, { type: "date" }), from: input("bwt-e-from", ev && !ev.allDay ? localTime(start) : "09:00", { type: "time" }),
      to: input("bwt-e-to", ev?.end ? localTime(new Date(ev.end)) : "", { type: "time" }), all: h("input", { type: "checkbox", id: "bwt-e-all", checked: Boolean(ev?.allDay) }),
      recur: select("bwt-e-rec", [["none", "Doesn't repeat"], ["weekly", "Every week"], ["monthly", "Every month"]], ev?.recur || "none"), until: input("bwt-e-until", ev?.until || "", { type: "date" }), body: area("bwt-e-body", ev?.body || "", 2, { maxlength: "500" }) };
    const times = h("div", { class: "bwt-two" }, field("From", f.from), field("To (optional)", f.to));
    const sync = () => { times.hidden = f.all.checked; }; f.all.addEventListener("change", sync); sync();
    const body = h("div", { class: "form bwt-form" }, field("Title", f.title), h("div", { class: "bwt-two" }, field("Type", f.kind), field("Date", f.date)), h("label", { class: "bwt-checkrow" }, f.all, h("span", { text: "All day" })), times,
      h("div", { class: "bwt-two" }, field("Repeat", f.recur), field("Until (optional)", f.until)), field("Details", f.body));
    dialog({ title: ev ? "Edit event" : "New event", body, wide: true, actions: [{ label: "Cancel" }, { label: ev ? "Save" : "Add event", kind: "primary", onClick: async () => {
      const all = f.all.checked, base = f.date.value;
      if (!base) throw new Error("Pick a date.");
      const startsAt = all ? `${base}T00:00:00Z` : new Date(`${base}T${f.from.value || "09:00"}`).toISOString();
      const endsAt = !all && f.to.value ? new Date(`${base}T${f.to.value}`).toISOString() : null;
      const p = { title: f.title.value, kind: f.kind.value, startsAt, endsAt, allDay: all, recur: f.recur.value, until: f.until.value || null, body: f.body.value };
      if (ev) await S.act(`/events/${ev.id}/update`, p, { strict: true }); else await S.act("/events", p, { strict: true });
      sel = base; load();
    } }] });
  }
  load();
}

// =====================================================================================================================
// 5. Customers (CRM)
// =====================================================================================================================
function crmView(box, S) {
  let contacts = [], col = "lead", limit = 500;
  const root = h("div", { class: "bwt-crm" });
  box.append(root);
  async function load() {
    try { const r = await S.get("/crm"); contacts = r.contacts; limit = r.limit; }
    catch (e) { root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load customers." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) draw();
  }
  const inStage = (s) => contacts.filter((c) => c.stage === s);
  const sumV = (s) => inStage(s).reduce((a, c) => a + c.valueCents, 0);
  function card(c) {
    const i = STAGE_ORDER.indexOf(c.stage);
    return h("article", { class: "bwt-card", tabindex: "0", role: "button", onclick: () => contactDialog(c), onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) contactDialog(c); } },
      h("div", { class: "bwt-card-top" }, chip(c.kind === "company" ? "Company" : c.kind === "player" ? "Player" : "Other"), ...c.tags.slice(0, 2).map((t) => chip(t, "label"))),
      h("b", { class: "bwt-card-title", text: c.name }),
      h("div", { class: "bwt-card-meta" }, c.valueCents ? h("span", { class: "bwt-meta", text: moneyExact(c.valueCents) }) : null,
        c.nextFollowUp ? h("span", { class: `bwt-due${c.overdue ? " late" : ""}` }, icon("clock", 13), `Follow up ${niceDay(c.nextFollowUp)}`) : null, h("span", { class: "bwt-grow" }), c.owner ? h("span", { class: "bwt-assignee", title: c.owner.name }, initial(c.owner.name)) : null),
      h("div", { class: "bwt-movebar" }, i > 0 ? iconBtn("left", "Earlier stage", async (e) => { e.stopPropagation(); await S.act(`/crm/${c.id}/update`, { stage: STAGE_ORDER[i - 1] }, { quiet: true }); load(); }) : h("span", {}), h("span", { class: "bwt-movelabel", text: "Stage" }),
        i < STAGE_ORDER.length - 1 ? iconBtn("right", "Next stage", async (e) => { e.stopPropagation(); await S.act(`/crm/${c.id}/update`, { stage: STAGE_ORDER[i + 1] }, { quiet: true }); load(); }) : h("span", {})));
  }
  function draw() {
    const due = contacts.filter((c) => c.overdue || c.nextFollowUp === todayStr()).filter((c) => !["won", "lost"].includes(c.stage)).length;
    const open = ["lead", "talking", "quote"].reduce((a, s) => a + sumV(s), 0);
    root.replaceChildren(
      h("div", { class: "bwt-bar" }, h("span", { class: "bwt-count", text: `${contacts.length} of ${limit} contacts` }), h("span", { class: "bwt-count", text: `Open deals ${moneyExact(open)}` }), due ? chip(`${due} to follow up`, "warn") : null, h("span", { class: "bwt-grow" }), btn("Add contact", "btn-primary", () => addDialog())),
      contacts.length ? h("div", { class: "bwt-board" },
        h("div", { class: "bwt-colswitch", role: "tablist", "aria-label": "Stage" }, ...STAGE_ORDER.map((s) => h("button", { type: "button", role: "tab", class: "bwt-segbtn", "aria-selected": String(col === s), onclick: () => { col = s; draw(); } }, STAGE_NAMES[s], h("small", { text: String(inStage(s).length) })))),
        h("div", { class: "bwt-cols five" }, ...STAGE_ORDER.map((s) => h("section", { class: `bwt-col${col === s ? " on" : ""}`, "aria-label": STAGE_NAMES[s] },
          h("header", {}, h("b", { text: STAGE_NAMES[s] }), h("span", { class: "bwt-count", text: String(inStage(s).length) }), h("span", { class: "bwt-grow" }), sumV(s) ? h("small", { text: moneyExact(sumV(s)) }) : null),
          h("div", { class: "bwt-cards" }, ...(inStage(s).length ? inStage(s).map(card) : [h("p", { class: "bwt-colempty", text: "Empty" })])))))) :
        empty("No customers or leads yet", "Keep track of who you're talking to, what you've quoted and when to follow up.", btn("Add the first contact", "btn-primary", () => addDialog())));
  }
  function addDialog() {
    let kind = "company", chosen = null;
    const f = { name: input("bwt-c-name", "", { maxlength: "60", placeholder: "Name" }), search: input("bwt-c-search", "", { placeholder: "Search companies or players", autocomplete: "off" }), stage: select("bwt-c-stage", STAGE_ORDER.map((s) => [s, STAGE_NAMES[s]]), "lead"),
      value: input("bwt-c-value", "", { inputmode: "decimal", placeholder: "0" }), next: input("bwt-c-next", "", { type: "date" }), tags: input("bwt-c-tags", "", { placeholder: "e.g. wholesale, VIP" }), owner: select("bwt-c-owner", memberOptions(S), S.me.xuid) };
    const results = h("div", { class: "bwt-results" }), picked = h("p", { class: "bwt-picked", hidden: true });
    const kinds = h("div", { class: "bwt-seg" }, ...[["company", "A company"], ["player", "A player"], ["other", "Someone else"]].map(([k, l]) => h("button", { type: "button", class: "bwt-segbtn", "aria-pressed": String(kind === k), text: l, onclick: () => { kind = k; chosen = null; picked.hidden = true; results.replaceChildren(); sync(); } })));
    const sync = () => { kinds.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(["company", "player", "other"][i] === kind))); searchField.hidden = kind === "other"; nameField.hidden = kind !== "other"; f.search.placeholder = kind === "company" ? "Search companies" : "Gamertag"; };
    let timer = null;
    f.search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(async () => {
      const v = f.search.value.trim(); if (v.length < 2) { results.replaceChildren(); return; }
      try { const r = await S.get(`/crm/lookup?q=${encodeURIComponent(v)}`); const rows = kind === "company" ? r.companies.map((c) => ({ label: `${c.name} (${c.ticker})`, pick: { companyId: c.id, label: c.name } })) : r.players.map((p) => ({ label: p.name, pick: { name: p.name, label: p.name } }));
        results.replaceChildren(...(rows.length ? rows.map((x) => h("button", { type: "button", class: "bwt-result", text: x.label, onclick: () => { chosen = x.pick; picked.textContent = `Chosen: ${x.pick.label}`; picked.hidden = false; results.replaceChildren(); } })) : [h("p", { class: "bwt-fine", text: "No match." })])); } catch (e) { results.replaceChildren(h("p", { class: "bwt-fine", text: e.message })); } }, 250); });
    const searchField = h("div", {}, field("Find them", f.search), results, picked), nameField = field("Name", f.name);
    sync();
    dialog({ title: "Add a contact", wide: true, body: h("div", { class: "form bwt-form" }, kinds, searchField, nameField, h("div", { class: "bwt-two" }, field("Stage", f.stage), field("Estimated value ($)", f.value)), h("div", { class: "bwt-two" }, field("Follow up on", f.next), S.caps.lead ? field("Owner", f.owner) : null), field("Tags", f.tags)),
      actions: [{ label: "Cancel" }, { label: "Add", kind: "primary", onClick: async () => {
        const cents = f.value.value ? dollarsToCents(f.value.value) : 0; if (Number.isNaN(cents)) throw new Error("Estimated value: enter an amount like 250.");
        const p = { kind, stage: f.stage.value, valueCents: cents, nextFollowUp: f.next.value || null, tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean) };
        if (S.caps.lead) p.owner = f.owner.value || null;
        if (kind === "other") p.name = f.name.value; else { if (!chosen) throw new Error(kind === "company" ? "Search and pick a company first." : "Search and pick a player first."); if (kind === "company") p.companyId = chosen.companyId; else p.name = chosen.name; }
        await S.act("/crm", p, { strict: true }); load();
      } }] });
  }
  async function contactDialog(c) {
    let notes = [];
    try { notes = (await S.get(`/crm/${c.id}`)).notes; } catch (e) { S.toast(e.message); return; }
    const f = { stage: select("bwt-d-stage", STAGE_ORDER.map((s) => [s, STAGE_NAMES[s]]), c.stage), value: input("bwt-d-value", c.valueCents ? centsToInput(c.valueCents) : "", { inputmode: "decimal" }), next: input("bwt-d-next", c.nextFollowUp || "", { type: "date" }),
      tags: input("bwt-d-tags", c.tags.join(", ")), owner: select("bwt-d-owner", memberOptions(S), c.owner?.xuid || ""), note: input("bwt-d-note", "", { maxlength: "600", placeholder: "Add a note about this conversation" }) };
    const notesBox = h("div", { class: "bwt-comments" });
    const drawNotes = () => notesBox.replaceChildren(...(notes.length ? notes.map((n) => h("div", { class: "bwt-comment" }, initial(n.name), h("div", {}, h("b", { text: n.name }), h("small", { text: ` ${ago(n.at)}` }), h("p", { text: n.body })),
      n.canDelete ? h("button", { type: "button", class: "bwt-x", "aria-label": "Delete note", onclick: async () => { if (await S.act(`/crm/${c.id}/notes/${n.id}/delete`, {}, { quiet: true })) { notes = notes.filter((x) => x.id !== n.id); drawNotes(); } } }, icon("trash", 14)) : null)) : [h("p", { class: "bwt-fine", text: "No notes yet." })]));
    drawNotes();
    const body = h("div", { class: "form bwt-form" }, h("div", { class: "bwt-chips" }, chip(c.kind === "company" ? "Company" : c.kind === "player" ? "Player" : "Other"), c.companyId ? h("a", { class: "bwt-chip accent", href: `#/c/${c.companyId}`, text: "Open company page" }) : null),
      h("div", { class: "bwt-two" }, field("Stage", f.stage), field("Estimated value ($)", f.value)), h("div", { class: "bwt-two" }, field("Follow up on", f.next), S.caps.lead ? field("Owner", f.owner) : null), field("Tags", f.tags),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Notes" }), notesBox, h("div", { class: "bwt-checkadd" }, f.note, btn("Add", "btn-secondary", async () => { const v = f.note.value.trim(); if (!v) return; if (await S.act(`/crm/${c.id}/notes`, { body: v }, { quiet: true })) { f.note.value = ""; try { notes = (await S.get(`/crm/${c.id}`)).notes; drawNotes(); } catch { /* keep */ } } }))));
    dialog({ title: c.name, body, wide: true, actions: [{ label: "Close" },
      { label: "Delete", kind: "danger", onClick: () => confirmDialog({ title: "Delete this contact?", lines: [`"${c.name}" and its notes will be removed.`], confirm: "Delete contact", kind: "danger", onConfirm: async () => { await S.act(`/crm/${c.id}/delete`, {}, { strict: true }); load(); } }) },
      { label: "Save", kind: "primary", onClick: async () => {
        const cents = f.value.value ? dollarsToCents(f.value.value) : 0; if (Number.isNaN(cents)) throw new Error("Estimated value: enter an amount like 250.");
        const p = { stage: f.stage.value, valueCents: cents, nextFollowUp: f.next.value || null, tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean) };
        if (S.caps.lead) p.owner = f.owner.value || null;
        await S.act(`/crm/${c.id}/update`, p, { strict: true, quiet: true }); S.toast("Saved."); load();
      } }] });
  }
  load();
}

// =====================================================================================================================
// 6. Books (expenses and budgets): bookkeeping only
// =====================================================================================================================
function booksView(box, S) {
  let month = todayStr().slice(0, 7), d = null;
  const root = h("div", { class: "bwt-books" });
  box.append(root);
  const shiftMonth = (m, n) => { const [y, mo] = m.split("-").map(Number); const x = new Date(Date.UTC(y, mo - 1 + n, 1)); return x.toISOString().slice(0, 7); };
  const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString([], { month: "long", year: "numeric", timeZone: "UTC" });
  async function load() {
    try { d = await S.get(`/expenses?month=${month}`); }
    catch (e) { root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the books." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (S.isMounted()) draw();
  }
  function chart() {
    const max = Math.max(1, ...d.trend.flatMap((t) => [t.income, t.expense])), n = d.trend.length, W = 100 / n, NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "bwt-chart"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Income and expenses for the last six months: " + d.trend.map((t) => `${t.month}: income ${moneyExact(t.income)}, expenses ${moneyExact(t.expense)}`).join("; "));
    for (const f of [0.25, 0.5, 0.75]) { const l = document.createElementNS(NS, "line"); l.setAttribute("x1", "0"); l.setAttribute("x2", "100"); l.setAttribute("y1", String(100 - f * 100)); l.setAttribute("y2", String(100 - f * 100)); l.setAttribute("class", "grid"); svg.append(l); }
    d.trend.forEach((t, i) => [["income", t.income, 0.14], ["expense", t.expense, 0.5]].forEach(([k, v, off]) => {
      const hh = (v / max) * 98, r = document.createElementNS(NS, "rect");
      r.setAttribute("x", String(i * W + W * off)); r.setAttribute("y", String(100 - hh)); r.setAttribute("width", String(W * 0.34)); r.setAttribute("height", String(v ? Math.max(hh, 1) : 0)); r.setAttribute("class", `bar ${k}`);
      const tt = document.createElementNS(NS, "title"); tt.textContent = `${t.month} ${k}: ${moneyExact(v)}`; r.append(tt); svg.append(r);
    }));
    return h("div", { class: "bwt-chartbox" }, svg, h("div", { class: "bwt-chartlabels" }, ...d.trend.map((t) => h("span", { text: new Date(`${t.month}-01T00:00:00Z`).toLocaleDateString([], { month: "short", timeZone: "UTC" }) }))));
  }
  function draw() {
    const tot = d.totals;
    root.replaceChildren(
      h("div", { class: "bwt-bar" }, h("div", { class: "bwt-monthnav" }, iconBtn("left", "Previous month", () => { month = shiftMonth(month, -1); load(); }), h("b", { text: monthName(month) }), iconBtn("right", "Next month", () => { month = shiftMonth(month, 1); load(); })),
        h("span", { class: "bwt-grow" }), btn("Download CSV", "btn-secondary", exportCsv), btn("Add entry", "btn-primary", () => entryDialog(null))),
      h("p", { class: "bwt-note soft" }, "This is your company's bookkeeping. It keeps track of money you already moved somewhere else. Nothing here ever sends or takes money."),
      h("div", { class: "bwt-tiles" }, tile("Income", moneyExact(tot.income), "ok"), tile("Expenses", moneyExact(tot.expense), ""), tile("Net", (tot.net < 0 ? "-" : "") + moneyExact(Math.abs(tot.net)), tot.net < 0 ? "bad" : "ok")),
      h("section", { class: "bwt-panel" }, h("h3", { text: "Last six months" }), chart(), h("div", { class: "bwt-legend" }, h("span", {}, h("i", { class: "income" }), "Income"), h("span", {}, h("i", { class: "expense" }), "Expenses"))),
      h("section", { class: "bwt-panel" }, h("h3", { text: "Budgets this month" }), d.byCategory.length ? h("div", { class: "bwt-budgets" }, ...d.byCategory.map((c) => h("div", { class: `bwt-budget ${c.state}` },
        h("div", { class: "bwt-kr-top" }, h("span", { class: "bwt-kr-name" }, h("b", { text: c.category }), c.state === "over" ? chip("Over budget", "bad") : c.state === "near" ? chip("Almost at the limit", "warn") : null),
          h("span", { class: "bwt-kr-end" }, h("span", { text: c.limit ? `${moneyExact(c.spent)} of ${moneyExact(c.limit)}` : moneyExact(c.spent) }), btn(c.limit ? "Change" : "Set budget", "btn-secondary btn-sm", () => budgetDialog(c.category, c.limit)))),
        c.limit ? bar(Math.min(1, c.pct), c.state) : null))) : h("p", { class: "bwt-fine", text: "Add an expense or set a monthly budget for a category to see progress here." }),
        h("div", { class: "bwt-chiprow" }, ...d.categories.expense.filter((c) => !d.byCategory.some((x) => x.category === c && x.limit)).map((c) => h("button", { type: "button", class: "bwt-fchip add", onclick: () => budgetDialog(c, 0) }, icon("plus", 13), `Budget for ${c}`)))),
      h("section", { class: "bwt-panel" }, h("h3", { text: "Entries" }), d.entries.length ? h("div", { class: "bwt-entries" }, ...d.entries.map((e) => h("div", { class: "bwt-entry" },
        h("div", {}, h("b", { text: e.note || e.category }), h("small", { text: `${niceDay(e.day)}, ${e.category}, ${e.by}${e.repeat ? " · repeats monthly" : ""}` })),
        h("span", { class: `bwt-amount ${e.kind}`, text: `${e.kind === "income" ? "+" : "-"}${moneyExact(e.cents)}` }), iconBtn("edit", "Edit entry", () => entryDialog(e)), iconBtn("trash", "Delete entry", () => confirmDialog({ title: "Delete this entry?", lines: [`${e.category} ${moneyExact(e.cents)} on ${niceDay(e.day)} will be removed from your books.`, "No money is moved."], confirm: "Delete entry", kind: "danger", onConfirm: async () => { await S.act(`/expenses/${e.id}/delete`, {}, { strict: true, quiet: true }); load(); } }))))) : empty("No entries this month", "Log what you spend and earn to see where the money goes.", btn("Add the first entry", "btn-primary", () => entryDialog(null)))));
  }
  const tile = (l, v, c) => h("div", { class: `bwt-tile ${c}` }, h("span", { text: l }), h("b", { text: v }));
  function entryDialog(e) {
    let kind = e?.kind || "expense";
    const f = { amount: input("bwt-x-amount", e ? centsToInput(e.cents) : "", { inputmode: "decimal", placeholder: "0.00" }), category: select("bwt-x-cat", d.categories.expense.map((c) => [c, c]), e?.category || "Other"),
      day: input("bwt-x-day", e?.day || todayStr(), { type: "date", max: todayStr() }), note: input("bwt-x-note", e?.note || "", { maxlength: "120", placeholder: "What was it for? (optional)" }) };
    const repeat = h("input", { type: "checkbox", id: "bwt-x-repeat" }); repeat.checked = Boolean(e?.repeat);
    const kinds = h("div", { class: "bwt-seg" }, ...[["expense", "Expense"], ["income", "Income"]].map(([k, l]) => h("button", { type: "button", class: "bwt-segbtn", disabled: Boolean(e), "aria-pressed": String(kind === k), text: l, onclick: () => { kind = k; kinds.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0) === (k === "expense")))); f.category.replaceChildren(...d.categories[k].map((c) => h("option", { value: c, text: c }))); } })));
    if (kind === "income") f.category.replaceChildren(...d.categories.income.map((c) => h("option", { value: c, text: c, selected: c === e?.category })));
    dialog({ title: e ? "Edit entry" : "Add entry", body: h("div", { class: "form bwt-form" }, kinds, h("div", { class: "bwt-two" }, field("Amount ($)", f.amount), field("Category", f.category)), field("Date", f.day), field("Note", f.note), h("label", { class: "bwt-checkrow" }, repeat, h("span", { text: "Repeat every month (like rent): it's logged again on the same day each month" })), h("p", { class: "bwt-fine", text: "Bookkeeping only. Nothing is paid or taken." })),
      actions: [{ label: "Cancel" }, { label: e ? "Save" : "Add entry", kind: "primary", onClick: async () => {
        const cents = dollarsToCents(f.amount.value); if (!Number.isInteger(cents) || cents < 1) throw new Error("Amount: enter an amount like 12.50.");
        const p = { cents, category: f.category.value, day: f.day.value, note: f.note.value, repeat: repeat.checked };
        const r = e ? await S.act(`/expenses/${e.id}/update`, p, { strict: true, quiet: true }) : await S.act("/expenses", { ...p, kind }, { strict: true, quiet: true });
        S.toast(r.warning ? r.warning : e ? "Saved." : "Logged. Bookkeeping only, no money moved.");
        month = f.day.value.slice(0, 7); load();
      } }] });
  }
  function budgetDialog(category, limit) {
    const v = input("bwt-b-amount", limit ? centsToInput(limit) : "", { inputmode: "decimal", placeholder: "0.00" });
    dialog({ title: `Monthly budget: ${category}`, body: h("div", { class: "form" }, field("How much per month? ($)", v, "You'll see a warning at 80% and when you go over. Leave empty to remove it."), h("p", { class: "bwt-fine", text: "A budget is a reminder for you. It never stops or moves any money." })),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { const c = v.value.trim() ? dollarsToCents(v.value) : 0; if (Number.isNaN(c) || c < 0) throw new Error("Budget: enter an amount like 500."); await S.act("/budgets", { category, cents: c }, { strict: true }); load(); } }] });
  }
  async function exportCsv() {
    try {
      const r = await S.get("/expenses/export");
      const csv = toCsv([["Date", "Type", "Category", "Amount", "Note", "Added by"], ...r.entries.map((e) => [e.day, e.kind, e.category, (e.cents / 100).toFixed(2), e.note, e.by])]);
      const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
      const a = h("a", { href: url, download: `books-${todayStr()}.csv` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      S.toast(`Downloaded ${r.entries.length} entries.`);
    } catch (e) { S.toast(e.message || "The download didn't work."); }
  }
  load();
}

// =====================================================================================================================
// 7. Announcements
// =====================================================================================================================
function newsView(box, S) {
  let d = null;
  const root = h("div", { class: "bwt-news" });
  box.append(root);
  async function load() {
    try { d = await S.get("/announcements"); }
    catch (e) { root.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load announcements." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", load))); return; }
    if (!S.isMounted()) return;
    draw();
    const unread = d.announcements.filter((a) => !a.read).map((a) => a.id);
    if (unread.length) S.act("/announcements/read", { ids: unread }, { quiet: true });   // read receipts
  }
  function draw() {
    root.replaceChildren(h("div", { class: "bwt-bar" }, h("span", { class: "bwt-count", text: "Messages for the whole team" }), h("span", { class: "bwt-grow" }), d.canPost ? btn("New announcement", "btn-primary", compose) : null),
      d.announcements.length ? h("div", { class: "bwt-newslist" }, ...d.announcements.map((a) => {
        const seen = h("div", { class: "bwt-receipts", hidden: true }, ...(a.receipts || []).map((r) => h("span", { class: `bwt-chip${r.acked ? " ok" : r.read ? "" : " bad"}`, text: `${r.name}: ${r.acked ? "acknowledged" : r.read ? "read" : "not read"}` })));
        return h("article", { class: `bwt-ann${a.pinned ? " pinned" : ""}${!a.read ? " fresh" : ""}` },
          h("header", {}, a.pinned ? icon("pin", 15) : null, h("h3", { text: a.title }), !a.read ? chip("New", "accent") : null, h("span", { class: "bwt-grow" }),
            a.canManage && d.canPost ? iconBtn("pin", a.pinned ? "Unpin" : "Pin to the top", async () => { if (await S.act(`/announcements/${a.id}/pin`, { pinned: !a.pinned }, { quiet: true })) load(); }, a.pinned ? "on" : "") : null,
            a.canManage ? iconBtn("trash", "Delete announcement", () => confirmDialog({ title: "Delete this announcement?", lines: [`"${a.title}" will disappear for everyone.`], confirm: "Delete", kind: "danger", onConfirm: async () => { await S.act(`/announcements/${a.id}/delete`, {}, { strict: true }); load(); } })) : null),
          a.body ? h("p", { class: "bwt-annbody", text: a.body }) : null,
          h("footer", {}, h("small", { text: `${a.author}, ${ago(a.createdAt)}` }),
            a.needAck ? (a.acked ? chip("You acknowledged this", "ok") : btn("Acknowledge", "btn-primary btn-sm", async () => { if (await S.act(`/announcements/${a.id}/ack`, {}, {})) load(); })) : null,
            a.counts ? h("button", { type: "button", class: "bwt-link", onclick: () => { seen.hidden = !seen.hidden; } }, `${a.counts.read} of ${a.counts.total} read${a.needAck ? `, ${a.counts.acked} acknowledged` : ""}`) : null), seen);
      })) : empty("No announcements yet", d.canPost ? "Share news, rules or reminders with everyone who works here." : "Messages from your managers show up here.", d.canPost ? btn("Post the first one", "btn-primary", compose) : null));
  }
  function compose() {
    const f = { title: input("bwt-a-title", "", { maxlength: "100", placeholder: "e.g. New opening hours" }), body: area("bwt-a-body", "", 5, { maxlength: "1500" }), ack: h("input", { type: "checkbox", id: "bwt-a-ack" }) };
    dialog({ title: "New announcement", wide: true, body: h("div", { class: "form bwt-form" }, field("Title", f.title), field("Message", f.body), h("label", { class: "bwt-checkrow" }, f.ack, h("span", { text: "Ask everyone to acknowledge it" })), h("p", { class: "bwt-fine", text: "Everyone on the team gets a notification. You'll see who has read it." })),
      actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => { await S.act("/announcements", { title: f.title.value, body: f.body.value, needAck: f.ack.checked }, { strict: true }); load(); } }] });
  }
  load();
}

// =====================================================================================================================
// 8. Activity feed
// =====================================================================================================================
const SOURCE_NAMES = { task: "Task", goal: "Goal", note: "Note", event: "Calendar", announcement: "Announcement", crm: "Customer", expense: "Books", company: "Company" };
function activityView(box, S) {
  const list = h("div", { class: "bwt-feed" }), more = h("div", { class: "bwt-more" });
  box.append(h("div", { class: "bwt-bar" }, h("span", { class: "bwt-count", text: "Everything happening in your company" })), list, more);
  let last = null;
  async function load(append = false) {
    try {
      const r = await S.get(`/activity${append && last ? `?before=${encodeURIComponent(last)}` : ""}`);
      if (!append) list.replaceChildren();
      if (!r.items.length && !append) list.append(empty("Nothing has happened yet", "Tasks, goals, notes, events and announcements show up here as your team uses them."));
      for (const x of r.items) list.append(h("div", { class: "bwt-feeditem" }, h("span", { class: `bwt-tag ${x.source}`, text: SOURCE_NAMES[x.source] || x.source }), h("div", {}, h("p", {}, h("b", { text: x.who }), ` ${x.action}${x.detail ? ": " : ""}`, x.detail ? h("span", { text: x.detail }) : null), h("small", { text: ago(x.at) }))));
      last = r.items.length ? r.items[r.items.length - 1].at : last;
      more.replaceChildren(r.more ? btn("Show older", "btn-secondary", () => load(true)) : null);
    } catch (e) { list.replaceChildren(h("div", { class: "bwt-note bad" }, h("b", { text: "Couldn't load the activity." }), h("span", { text: e.message }), btn("Try again", "btn-secondary", () => load(false)))); }
  }
  load();
}
