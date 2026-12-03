// Events > Month view: a calendar grid of everything planned (events, Bedwars nights, build contests, boss raids and stages).
// Tap a day to see its events below the grid, with the same cards (Remind me, Add to calendar) as the list.
// All names go in with textContent, never as HTML.
import { h, getJson } from "/js/dialog.js";

const KINDS = { event: "Event", bedwars: "Bedwars", build: "Build contest", party: "Party", update: "Server update", raid: "Boss raid", stage: "Stage" };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CHIPS = 3;

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthKey = (y, m) => `${y}-${pad(m + 1)}`;
const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
// "6p", "6:30p", "9a": short enough to fit in a calendar square
function shortTime(d) {
  const x = new Date(d);
  const h12 = x.getHours() % 12 || 12;
  const mm = x.getMinutes();
  return `${h12}${mm ? ":" + pad(mm) : ""}${x.getHours() < 12 ? "a" : "p"}`;
}

// A small chevron drawn as a line icon (fixed string, never user text).
function chevron(dir) {
  const s = h("span", { class: "ic", "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${dir < 0 ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}"/></svg>`;
  return s;
}

// mountMonth(root, { renderCard(event, canManage, reload), onChange })
// renderCard builds the same event card the list uses; onChange tells the page that something was edited.
export function mountMonth(root, { renderCard, onChange } = {}) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();
  let selected = dayKey(now);
  let data = { events: [], stages: [], canManage: false };
  let seq = 0;   // so a slow answer for an old month never overwrites a newer one

  const title = h("h3", { class: "mc-title", "aria-live": "polite" });
  const prev = h("button", { class: "btn btn-ghost btn-sm mc-nav", type: "button", "aria-label": "Previous month" }, chevron(-1));
  const next = h("button", { class: "btn btn-ghost btn-sm mc-nav", type: "button", "aria-label": "Next month" }, chevron(1));
  const today = h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Today" });
  const grid = h("div", { class: "mc-grid", role: "grid" });
  const detail = h("div", { class: "mc-detail stack", style: "gap:10px" });
  const legend = h("div", { class: "mc-legend", "aria-hidden": "true" },
    ...Object.entries(KINDS).map(([k, n]) => h("span", { class: "mc-key" }, h("i", { class: `mc-dot k-${k}` }), n)));
  root.append(h("section", { class: "panel mc" },
    h("div", { class: "mc-head" }, h("div", { class: "mc-nav-row" }, prev, next), title, today),
    h("div", { class: "mc-week", "aria-hidden": "true" }, ...WEEKDAYS.map((d) => h("span", { text: d }))),
    grid, legend), detail);

  // everything planned, grouped by the viewer's local day
  function byDay() {
    const map = new Map();
    const add = (when, item) => {
      const k = dayKey(new Date(when));
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    };
    for (const e of data.events) add(e.startsAt, { type: "event", kind: e.kind, at: e.startsAt, title: e.title, e });
    for (const s of data.stages) add(s.scheduledAt, { type: "stage", kind: "stage", at: s.scheduledAt, title: s.title, s });
    for (const list of map.values()) list.sort((a, b) => new Date(a.at) - new Date(b.at));
    return map;
  }

  function draw() {
    title.textContent = new Date(year, month, 1).toLocaleDateString([], { month: "long", year: "numeric" });
    const items = byDay();
    const first = new Date(year, month, 1);
    const start = new Date(year, month, 1 - first.getDay());
    const todayKey = dayKey(new Date());
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const inMonth = d.getMonth() === month;
      if (i >= 35 && !inMonth) break;   // five rows are enough when the sixth would be all next month
      const k = dayKey(d);
      const list = inMonth ? items.get(k) || [] : [];
      const label = d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
      const cell = h("button", {
        type: "button", role: "gridcell", disabled: !inMonth,
        class: `mc-day${inMonth ? "" : " mc-out"}${k === todayKey ? " mc-today" : ""}${k < todayKey ? " mc-past" : ""}${k === selected ? " mc-sel" : ""}`,
        "aria-pressed": inMonth ? String(k === selected) : null,
        "aria-label": inMonth ? `${label}: ${list.length ? `${list.length} planned` : "nothing planned"}` : null,
      }, h("span", { class: "mc-num", text: String(d.getDate()) }),
      h("span", { class: "mc-chips" },
        ...list.slice(0, MAX_CHIPS).map((x) => h("span", { class: `mc-chip k-${x.kind}`, title: x.title }, h("b", { text: shortTime(x.at) }), ` ${x.title}`)),
        list.length > MAX_CHIPS ? h("span", { class: "mc-more", text: `+${list.length - MAX_CHIPS} more` }) : null),
      list.length ? h("span", { class: "mc-dots", "aria-hidden": "true" }, ...list.slice(0, 4).map((x) => h("i", { class: `mc-dot k-${x.kind}` }))) : null);
      if (inMonth) cell.addEventListener("click", () => { selected = k; draw(); });
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
    drawDetail(items);
  }

  function drawDetail(items) {
    const [y, m, d] = selected.split("-").map(Number);
    const list = (items || byDay()).get(selected) || [];
    const heading = new Date(y, m - 1, d).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
    const reload = () => { load(); onChange?.(); };
    detail.replaceChildren(
      h("h3", { class: "cx-h", style: "margin:4px 0 0", text: heading }),
      ...(list.length ? list.map((x) => x.type === "event"
        ? (renderCard ? renderCard(x.e, data.canManage, reload) : h("p", { text: x.title }))
        : h("a", { class: "panel ev-card ev-stream", href: `/community#stages/${x.s.id}` },
          h("div", { class: "ev-main" }, h("h3", { class: "sg-title", text: x.s.title }),
            h("p", { class: "sg-foot", style: "margin:0", text: `${x.s.host.type === "team" ? `[${x.s.host.tag}] ${x.s.host.name}` : x.s.host.name} · Stage · ${timeOf(x.at)}` })),
          h("span", { class: "sg-status planned", text: "Open in #Stages" })))
        : [h("div", { class: "panel empty", text: "Nothing planned for this day." })]));
  }

  async function load() {
    const mine = ++seq;
    try {
      const d = await getJson(`/api/community/events/month?month=${monthKey(year, month)}`);
      if (mine !== seq) return;
      data = { events: d.events || [], stages: d.stages || [], canManage: Boolean(d.canManage) };
    } catch (e) {
      if (mine !== seq) return;
      data = { events: [], stages: [], canManage: false };
      detail.replaceChildren(h("p", { class: "text-3", text: e.message || "Couldn't load the calendar." }));
      grid.replaceChildren();
      return;
    }
    draw();
  }

  const go = (delta) => {
    const d = new Date(year, month + delta, 1);
    year = d.getFullYear(); month = d.getMonth();
    data = { events: [], stages: [], canManage: data.canManage };
    // keep a sensible selected day: today when it is in this month, else the 1st
    const t = new Date();
    selected = t.getFullYear() === year && t.getMonth() === month ? dayKey(t) : dayKey(new Date(year, month, 1));
    draw();   // shows the (empty) new month right away; the real data follows
    load();
  };
  prev.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
  today.addEventListener("click", () => {
    const t = new Date();
    year = t.getFullYear(); month = t.getMonth(); selected = dayKey(t);
    data = { events: [], stages: [], canManage: data.canManage };
    draw(); load();
  });

  draw();
  load();
  return { reload: load };
}
