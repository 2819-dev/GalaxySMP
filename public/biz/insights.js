// Galaxy Business insights: the bell and notifications page, push settings, the daily briefing, the watchlist with price alerts,
// the weekly digest, portfolio insights and company analytics. Every mount function is mountX(el, ctx) and returns a cleanup function.
// ctx = { company, me, biz, toast, reload }.
import { h, getJson, postJson, openDialog } from "/js/dialog.js";

// ---------- small helpers ----------
const NS = "http://www.w3.org/2000/svg";
const S = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  for (const c of kids.flat()) if (c) e.append(c);
  return e;
};
const money = (c) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v, plus = true) => `${v > 0 && plus ? "+" : v < 0 ? "-" : ""}${Math.abs(v * 100).toFixed(1)}%`;
const dir = (v) => (v > 0.0005 ? "up" : v < -0.0005 ? "down" : "flat");
const noop = () => {};
function ago(at) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 604800) return `${Math.round(s / 86400)} d ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const ICON = {
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = (name, size = 18) => { const s = S("svg", { viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }); s.innerHTML = ICON[name]; return s; };

const skeleton = (n = 3) => h("div", { class: "bi-skel", "aria-busy": "true", "aria-label": "Loading" }, Array.from({ length: n }, () => h("i")));
const empty = (title, text, action) => h("div", { class: "bi-empty" }, h("b", { text: title }), text ? h("p", { text }) : null, action || null);
const failure = (msg, retry) => h("div", { class: "bi-empty bi-err", role: "alert" }, h("b", { text: "Couldn't load this" }), h("p", { text: msg || "Check your connection and try again." }), retry ? h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: retry }) : null);
const card = (title, ...body) => h("section", { class: "bi-card" }, title ? h("h2", { class: "bi-h" }, title) : null, ...body);
const toggle = (label, hint, checked, onChange) => {
  const box = h("input", { type: "checkbox", role: "switch", checked: checked ? "" : null });
  box.checked = Boolean(checked);
  box.addEventListener("change", async () => { box.disabled = true; try { await onChange(box.checked); } catch (e) { box.checked = !box.checked; onChange.fail?.(e); } box.disabled = false; });
  return h("label", { class: "bi-switch" }, h("span", {}, h("b", { text: label }), hint ? h("small", { text: hint }) : null), box);
};
// Runs a loader into `el` with loading and error states; returns a reload function.
function panel(el, load, draw, loading = 3) {
  let dead = false;
  const run = async () => {
    el.replaceChildren(skeleton(loading));
    try { const data = await load(); if (!dead) el.replaceChildren(...[].concat(draw(data, run)).filter(Boolean)); }
    catch (e) { if (!dead) el.replaceChildren(failure(e.message, run)); }
  };
  run();
  return { reload: run, stop: () => { dead = true; } };
}
const go = (url) => { if (/^\/#\//.test(url)) location.hash = url.slice(2); else if (/^\/(?!\/)/.test(url)) location.assign(url); };

// ---------- charts (inline SVG) ----------
// points: [{ label, value }]. A line with a soft area, a hover read-out, and a text summary for screen readers.
function lineChart(points, { fmt = String, height = 170, label = "Chart" } = {}) {
  const W = 600, H = height, pad = { l: 8, r: 8, t: 12, b: 22 };
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const min = lo === hi ? lo - 1 : lo, max = hi === lo ? hi + 1 : hi;
  const x = (i) => pad.l + (points.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (points.length - 1));
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join("");
  const area = `${line}L${x(points.length - 1).toFixed(1)} ${H - pad.b}L${x(0).toFixed(1)} ${H - pad.b}Z`;
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  const read = h("div", { class: "bi-read" });
  const dot = S("circle", { r: 4.5, class: "bi-dot", cx: x(points.length - 1), cy: y(vals.at(-1)) });
  const cross = S("line", { class: "bi-cross", y1: pad.t, y2: H - pad.b, x1: 0, x2: 0, visibility: "hidden" });
  const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "bi-chart", role: "img", "aria-label": `${label}: from ${fmt(vals[0])} to ${fmt(vals.at(-1))}` },
    S("defs", {}, S("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 }, S("stop", { offset: "0", "stop-color": "var(--accent)", "stop-opacity": ".32" }), S("stop", { offset: "1", "stop-color": "var(--accent)", "stop-opacity": "0" }))),
    S("line", { class: "bi-grid", x1: pad.l, x2: W - pad.r, y1: H - pad.b, y2: H - pad.b }),
    S("path", { d: area, fill: `url(#${id})` }), S("path", { d: line, class: "bi-line", fill: "none" }), cross, dot);
  const show = (i) => { const p = points[i]; read.textContent = `${p.label}: ${fmt(p.value)}`; dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(p.value)); cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible"); };
  const at = (ev) => { const r = svg.getBoundingClientRect(); const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)); show(Math.round(f * (points.length - 1))); };
  svg.addEventListener("pointermove", at); svg.addEventListener("pointerdown", at);
  const reset = () => { show(points.length - 1); cross.setAttribute("visibility", "hidden"); };
  svg.addEventListener("pointerleave", reset);
  reset();
  return h("div", { class: "bi-chartbox" }, read, svg, h("div", { class: "bi-axis" }, h("span", { text: points[0].label }), h("span", { text: points.at(-1).label })));
}
function sparkline(values, up) {
  const W = 96, H = 32, v = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const d = v.map((n, i) => `${i ? "L" : "M"}${((i * W) / (v.length - 1)).toFixed(1)} ${(H - 3 - ((n - lo) / span) * (H - 6)).toFixed(1)}`).join("");
  return S("svg", { viewBox: `0 0 ${W} ${H}`, class: `bi-spark ${up}`, "aria-hidden": "true" }, S("path", { d, fill: "none" }));
}
const SLICE = ["#7c8cff", "#34d399", "#fbbf24", "#f472b6", "#38bdf8", "#c084fc", "#fb923c", "#94a3b8", "#a3e635"];
function donut(slices) {
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const svg = S("svg", { viewBox: "0 0 140 140", class: "bi-donut", role: "img", "aria-label": `Allocation: ${slices.map((s) => `${s.label} ${Math.round(s.pct * 100)}%`).join(", ")}` },
    S("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: "var(--surface-3)", "stroke-width": 16 }),
    ...slices.map((s, i) => { const len = Math.max(0, s.pct * C - (slices.length > 1 ? 2 : 0)); const c = S("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: SLICE[i % SLICE.length], "stroke-width": 16, "stroke-dasharray": `${len} ${C - len}`, "stroke-dashoffset": -off, transform: "rotate(-90 70 70)" }); off += s.pct * C; return c; }));
  return svg;
}
const bars = (rows, fmt = String) => {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return h("div", { class: "bi-bars" }, rows.map((r) => h("div", { class: "bi-bar" }, h("span", { class: "bi-bar-l", text: r.label, title: r.label }), h("span", { class: "bi-bar-t" }, h("i", { style: `width:${Math.max(2, (r.value / max) * 100)}%` })), h("span", { class: "bi-bar-v", text: fmt(r.value) }))));
};
const stat = (label, value, sub, tone) => h("div", { class: `bi-stat ${tone || ""}` }, h("span", { text: label }), h("b", { text: value }), sub ? h("small", { text: sub }) : null);

// ---------- notifications: the bell and the full page ----------
const fetchNotes = () => getJson("/api/biz/notifications");
function noteRow(n, onOpen) {
  return h("button", { type: "button", class: `bi-note${n.read ? "" : " unread"}`, onclick: () => onOpen(n) },
    h("i", { class: "bi-note-dot", "aria-hidden": "true" }), h("span", { class: "bi-note-t" }, h("b", { text: n.title }), n.body ? h("small", { text: n.body }) : null), h("time", { text: ago(n.at), datetime: n.at }));
}
async function openNote(n, after) {
  if (!n.read) { postJson("/api/biz/notifications", { action: "read", id: n.id }).catch(noop); n.read = true; }
  after?.(); go(n.url);
}

export function mountBell(el, ctx = {}) {
  let data = { unread: 0, items: [] }, open = false, timer = null;
  const badge = h("span", { class: "bi-badge", hidden: "" });
  const btn = h("button", { type: "button", class: "biz-icon-btn bi-bellbtn", "aria-label": "Notifications", "aria-haspopup": "dialog", "aria-expanded": "false" }, icon("bell", 20), badge);
  const pop = h("div", { class: "bi-pop", role: "dialog", "aria-label": "Business notifications", hidden: "" });
  const back = h("div", { class: "bi-backdrop", hidden: "" });
  const root = h("div", { class: "bi-bell" }, btn);
  document.body.append(back, pop);   // outside the header, so a blurred header can't trap the sheet
  const paintBadge = () => { badge.hidden = !data.unread; badge.textContent = data.unread > 9 ? "9+" : String(data.unread); btn.setAttribute("aria-label", data.unread ? `Notifications, ${data.unread} unread` : "Notifications"); };
  const drawList = () => {
    const list = h("div", { class: "bi-notelist" }, data.items.length ? data.items.slice(0, 12).map((n) => noteRow(n, (x) => openNote(x, () => { data.unread = data.items.filter((i) => !i.read).length; paintBadge(); close(); }))) : empty("You're all caught up", "Payments, invoices, price alerts and your weekly digest show up here."));
    pop.replaceChildren(h("div", { class: "bi-pop-head" }, h("b", { text: "Notifications" }),
      h("button", { type: "button", class: "bi-link", text: "Mark all read", disabled: data.unread ? null : "", onclick: async () => { try { await postJson("/api/biz/notifications", { action: "read" }); data.items.forEach((i) => { i.read = true; }); data.unread = 0; paintBadge(); drawList(); } catch (e) { ctx.toast?.(e.message); } } })),
      list, h("a", { class: "bi-pop-foot", href: "#/notifications", text: "See all", onclick: () => close() }));
  };
  const refresh = async () => { try { data = await fetchNotes(); paintBadge(); if (open) drawList(); } catch { /* signed out or offline: keep what we have */ } };
  function openPop() { open = true; pop.hidden = back.hidden = false;
    const r = btn.getBoundingClientRect(); pop.style.top = innerWidth > 640 ? `${r.bottom + 8}px` : ""; pop.style.right = innerWidth > 640 ? `${Math.max(12, innerWidth - r.right)}px` : ""; btn.setAttribute("aria-expanded", "true"); drawList(); refresh(); }
  function close() { open = false; pop.hidden = back.hidden = true; btn.setAttribute("aria-expanded", "false"); }
  btn.addEventListener("click", () => (open ? close() : openPop()));
  back.addEventListener("click", close);
  const onKey = (e) => { if (e.key === "Escape" && open) { close(); btn.focus(); } };
  const onOutside = (e) => { if (open && !root.contains(e.target) && !pop.contains(e.target)) close(); };
  const poll = () => { if (!document.hidden) refresh(); };   // only while the tab is visible
  const onVis = () => { if (!document.hidden) refresh(); };
  document.addEventListener("keydown", onKey); document.addEventListener("click", onOutside); document.addEventListener("visibilitychange", onVis);
  timer = setInterval(poll, 60_000);
  el.replaceChildren(root);
  refresh();
  return () => { pop.remove(); back.remove(); clearInterval(timer); document.removeEventListener("keydown", onKey); document.removeEventListener("click", onOutside); document.removeEventListener("visibilitychange", onVis); };
}

// The full list, for the Notifications page
export function mountInbox(el, ctx = {}) {
  const p = panel(el, fetchNotes, (d, reload) => {
    const act = async (body, msg) => { try { await postJson("/api/biz/notifications", body); if (msg) ctx.toast?.(msg); reload(); } catch (e) { ctx.toast?.(e.message); } };
    return [h("div", { class: "bi-inbox-head" }, h("div", {}, h("h2", { class: "bi-h", text: "Notifications" }), h("small", { class: "bi-sub", text: d.unread ? `${d.unread} unread` : "Everything is read" })),
      h("div", { class: "bi-actions" },
        h("button", { type: "button", class: "btn btn-secondary", text: "Mark all read", disabled: d.unread ? null : "", onclick: () => act({ action: "read" }) }),
        h("button", { type: "button", class: "btn btn-secondary", text: "Clear", disabled: d.items.length ? null : "", onclick: () => openDialog({ title: "Clear notifications?", body: h("p", { text: "This removes all your business notifications. Your game site notifications are not touched." }), actions: [{ label: "Cancel" }, { label: "Clear all", kind: "primary", onClick: () => act({ action: "clear" }, "Cleared.") }] }) }))),
    d.items.length ? h("div", { class: "bi-card bi-notelist full" }, d.items.map((n) => noteRow(n, (x) => openNote(x)))) : empty("Nothing here yet", "Payments, invoices, price alerts and your weekly digest will show up here.")];
  });
  return p.stop;
}

// ---------- push (installed app) ----------
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0));
const deviceName = () => { const ua = navigator.userAgent; return `${/iPad|iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Device"} Galaxy Business`; };
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
async function currentSub() { if (!pushSupported()) return null; const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }

// Must be called from a tap. Returns true when this device is subscribed.
export async function enablePush(ctx = {}) {
  const say = (m) => ctx.toast?.(m);
  if (!pushSupported()) { say(isIos() && !standalone() ? "On iPhone and iPad, add Galaxy Business to your Home Screen first, then turn notifications on." : "This browser can't show notifications."); return false; }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") { say(permission === "denied" ? "Notifications are blocked. Allow them for this site in your browser or device settings." : "Notifications weren't turned on."); return false; }
  const settings = await getJson("/api/notify");
  if (!settings.publicKey) { say("Notifications aren't set up on the server yet."); return false; }
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(settings.publicKey) }));
  await postJson("/api/notify/subscribe", { subscription: sub.toJSON(), device: deviceName(), app: "biz" });
  return true;
}
export async function disablePush() {
  const sub = await currentSub().catch(() => null);
  if (sub) { await postJson("/api/notify/unsubscribe", { endpoint: sub.endpoint }).catch(noop); await sub.unsubscribe().catch(noop); }
}

export function mountPushSettings(el, ctx = {}) {
  const say = (m) => ctx.toast?.(m);
  const p = panel(el, async () => {
    const [settings, prefs, sub] = await Promise.all([getJson("/api/notify"), getJson("/api/biz/prefs"), currentSub().catch(() => null)]);
    return { settings, prefs, on: Boolean(sub) && typeof Notification !== "undefined" && Notification.permission === "granted" };
  }, ({ settings, prefs, on }) => {
    let isOn = on;
    const status = h("p", { class: "bi-sub" });
    const btn = h("button", { type: "button", class: "btn btn-primary" });
    const paint = () => {
      status.textContent = isOn ? "Notifications are on for this device." : !pushSupported() && isIos() && !standalone() ? "On iPhone and iPad, add Galaxy Business to your Home Screen to get notifications." : "Notifications are off on this device.";
      btn.textContent = isOn ? "Turn off on this device" : "Turn on notifications"; btn.className = `btn ${isOn ? "btn-secondary" : "btn-primary"}`;
    };
    paint();
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try { if (isOn) { await disablePush(); isOn = false; } else { isOn = await enablePush(ctx); if (isOn) postJson("/api/notify/test", {}).catch(noop); } } catch (e) { say(e.message || "Couldn't change notifications."); }
      paint(); btn.disabled = false;
    });
    const bizKind = settings.kinds?.business;
    const bizOn = () => settings.prefs.business !== false;
    const t1 = bizKind ? toggle("Business notifications", "Payments, invoices, applicants and price alerts", bizOn(), async (v) => { settings.prefs.business = v; await postJson("/api/notify/prefs", { prefs: settings.prefs }); say(v ? "Business notifications on." : "Business notifications off."); }) : null;
    const t2 = toggle("Weekly digest", "A Monday summary of your week in business", prefs.digest, async (v) => { await postJson("/api/biz/prefs", { digest: v }); say(v ? "Weekly digest on." : "Weekly digest off."); });
    return card("Notifications", h("div", { class: "bi-row" }, h("div", {}, status), btn), t1, t2);
  }, 2);
  return p.stop;
}

// ---------- daily briefing ----------
const greet = () => { const hr = new Date().getHours(); return hr < 5 ? "Good evening" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening"; };
export function mountBriefing(el, ctx = {}) {
  const first = String(ctx.biz?.name || ctx.me?.username || "").split(" ")[0];
  const p = panel(el, () => getJson("/api/biz/briefing"), (d) => {
    const n = d.items.filter((i) => i.action).length;
    const head = h("div", { class: "bi-greet" }, h("h2", { text: `${greet()}${first ? `, ${first}` : ""}` }), h("p", { text: !d.linked ? "Link your Minecraft account to see your companies and holdings here." : n ? `${n} ${n === 1 ? "thing needs" : "things need"} you today.` : "You're all clear for today." }));
    if (!d.items.length) return [head, h("div", { class: "bi-clear" }, icon("check", 28), h("b", { text: "All clear" }), h("p", { text: "Nothing needs you right now. Payroll, invoices, applicants and price alerts will appear here." }))];
    return [head, d.allClear ? h("div", { class: "bi-clear slim" }, icon("check", 20), h("span", { text: "Nothing needs your action. Here's what happened." })) : null,
      h("div", { class: "bi-today" }, d.items.map((i) => h("article", { class: `bi-item ${i.severity}` },
        h("i", { class: "bi-sev", "aria-hidden": "true" }), h("div", { class: "bi-item-t" }, h("b", { text: i.title }), h("p", { text: i.detail }), i.company ? h("small", { text: i.company.ticker || i.company.name }) : null),
        i.cta ? h("a", { class: `btn ${i.severity === "urgent" || i.severity === "warn" ? "btn-primary" : "btn-secondary"}`, href: i.cta.href, text: i.cta.label }) : null)))];
  });
  return p.stop;
}

// ---------- watchlist and price alerts ----------
const KINDS = [["above", "Price rises above"], ["below", "Price falls below"], ["up_pct", "Gains in 24 hours"], ["down_pct", "Drops in 24 hours"]];
const alertLabel = (a) => `${KINDS.find(([k]) => k === a.kind)?.[1] || a.kind} ${a.kind === "above" || a.kind === "below" ? money(a.value) : `${a.value}%`}`;
export function mountWatchlist(el, ctx = {}) {
  const say = (m) => ctx.toast?.(m);
  let openId = null;
  const p = panel(el, () => getJson("/api/biz/watchlist"), (d, reload) => {
    const act = async (fn, msg) => { try { const r = await fn(); if (msg || r?.message) say(msg || r.message); await reload(); } catch (e) { say(e.message); } };
    const input = h("input", { class: "input", placeholder: "Add by ticker, e.g. GLXY", maxlength: "5", "aria-label": "Ticker", autocapitalize: "characters" });
    const add = h("form", { class: "bi-add", onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) act(() => postJson("/api/biz/watchlist", { ticker: input.value.trim(), on: true }), "Added to your watchlist."); } }, input, h("button", { class: "btn btn-primary", type: "submit" }, icon("plus", 16), "Add"));
    const rows = d.items.map((c) => {
      const up = dir(c.change24), live = c.alerts.filter((a) => !a.triggered).length, hit = c.alerts.filter((a) => a.triggered).length;
      const editor = openId === c.id ? alertEditor(c, d, act) : null;
      return h("div", { class: `bi-wrow${openId === c.id ? " open" : ""}` },
        h("div", { class: "bi-wmain" },
          h("a", { class: "bi-wname", href: `#/c/${c.id}` }, h("span", { class: "bi-tick", text: c.emoji || c.ticker.slice(0, 2) }), h("span", {}, h("b", { text: c.name }), h("small", { text: c.ticker }))),
          sparkline(c.spark, up), h("div", { class: "bi-wprice" }, h("b", { text: money(c.price) }), h("small", { class: up, text: pct(c.change24) })),
          h("button", { type: "button", class: `bi-alertbtn${live ? " on" : ""}${hit ? " hit" : ""}`, "aria-expanded": String(openId === c.id), "aria-label": `Price alerts for ${c.ticker}: ${live} on, ${hit} reached`, onclick: () => { openId = openId === c.id ? null : c.id; reload(); } }, icon("bell", 16), live || hit ? h("span", { text: String(live + hit) }) : null)),
        editor);
    });
    return [add, d.items.length ? h("div", { class: "bi-card bi-wlist" }, rows) : empty("Your watchlist is empty", "Add a company by its ticker to follow its price and set alerts. You can also tap Follow on any company page."),
      h("p", { class: "bi-foot", text: `${d.alerts.count} of ${d.alerts.max} alerts used. Alerts are checked every 5 minutes and tell you once.` })];
  }, 3);
  function alertEditor(c, d, act) {
    const kind = h("select", { class: "input", "aria-label": "When" }, KINDS.map(([k, l]) => h("option", { value: k, text: l })));
    const val = h("input", { class: "input", inputmode: "decimal", placeholder: "0.00", "aria-label": "Amount" });
    const unit = h("span", { class: "bi-unit", text: "$" });
    const sync = () => { unit.textContent = kind.value.endsWith("pct") ? "%" : "$"; val.placeholder = kind.value.endsWith("pct") ? "5" : (c.price / 100).toFixed(2); };
    kind.addEventListener("change", sync); sync();
    const create = () => {
      const pctKind = kind.value.endsWith("pct"), n = Number(val.value);
      if (!(n > 0)) { say("Enter an amount."); return; }
      act(() => postJson("/api/biz/alerts", { companyId: c.id, kind: kind.value, value: pctKind ? n : Math.round(n * 100) }));
    };
    return h("div", { class: "bi-editor" },
      c.alerts.length ? h("ul", { class: "bi-alerts" }, c.alerts.map((a) => h("li", { class: a.triggered ? "hit" : "" },
        h("span", {}, h("b", { text: alertLabel(a) }), h("small", { text: a.triggered ? `Reached at ${money(a.triggeredPrice)}, ${ago(a.triggeredAt)}` : "Waiting" })),
        a.triggered ? h("button", { type: "button", class: "bi-link", text: "Turn on again", onclick: () => act(() => postJson(`/api/biz/alerts/${a.id}/rearm`)) }) : null,
        h("button", { type: "button", class: "bi-icon", "aria-label": "Delete alert", onclick: () => act(() => postJson(`/api/biz/alerts/${a.id}/delete`)) }, icon("trash", 16))))) : h("p", { class: "bi-sub", text: "No alerts yet for this company." }),
      d.alerts.count >= d.alerts.max ? h("p", { class: "bi-sub", text: "You've used all your alerts. Delete one to add another." }) :
        h("div", { class: "bi-newalert" }, kind, h("div", { class: "bi-amt" }, unit, val), h("button", { type: "button", class: "btn btn-primary", text: "Add alert", onclick: create })),
      h("button", { type: "button", class: "bi-link bad", text: "Remove from watchlist", hidden: c.watched ? null : "", onclick: () => act(() => postJson("/api/biz/watchlist", { companyId: c.id, on: false }), "Removed.") }));
  }
  return p.stop;
}

// ---------- weekly digest ----------
const digestStats = (s) => h("div", { class: "bi-stats" },
  s.portfolio.positions ? stat("Portfolio", pct(s.portfolio.change), `${s.portfolio.delta >= 0 ? "+" : "-"}${money(Math.abs(s.portfolio.delta))}`, dir(s.portfolio.change)) : null,
  stat("Dividends", money(s.dividends)), stat("Invoices paid to you", String(s.invoicesReceived.n), s.invoicesReceived.n ? money(s.invoicesReceived.cents) : null),
  stat("Invoices you paid", String(s.invoicesPaid.n), s.invoicesPaid.n ? money(s.invoicesPaid.cents) : null), stat("New applicants", String(s.applicants)),
  s.top ? stat("Top company", s.top.ticker, `${s.top.name} ${pct(s.top.change)}`, dir(s.top.change)) : null);
export function mountDigest(el, ctx = {}) {
  const p = panel(el, () => getJson("/api/biz/digest"), (d) => {
    const s = d.digest?.summary || d.preview;
    const sw = toggle("Send me this every Monday", null, d.enabled, async (v) => { await postJson("/api/biz/prefs", { digest: v }); ctx.toast?.(v ? "Weekly digest on." : "Weekly digest off."); });
    if (!s) return card("Your week in business", empty("No digest yet", d.linked ? "Once you hold shares or run a company, your Monday summary appears here." : "Link your Minecraft account to get a weekly summary."), sw);
    return card("Your week in business", h("p", { class: "bi-sub", text: d.digest ? `Sent ${ago(d.digest.at)}` : "This week so far (your first digest arrives on Monday)" }), digestStats(s), sw);
  }, 2);
  return p.stop;
}

// ---------- portfolio insights ----------
export function mountPortfolioInsights(el, ctx = {}) {
  const p = panel(el, () => getJson("/api/biz/portfolio-insights"), (d) => {
    if (!d.linked) return empty("Link your Minecraft account", "Insights need your holdings, which come from your linked account.");
    if (!d.positions) return empty("No holdings yet", "Buy a few shares and your value, return and spread appear here.", h("a", { class: "btn btn-primary", href: "#/discover", text: "Discover companies" }));
    const t = d.totals, tone = dir(t.returnPct);
    const rowOf = (x, label) => x ? h("a", { class: "bi-pick", href: `#/c/${x.id}` }, h("small", { text: label }), h("b", { text: x.ticker }), h("span", { class: dir(x.returnPct), text: pct(x.returnPct) })) : null;
    return [
      h("div", { class: "bi-stats" }, stat("Portfolio value", money(t.value), `If sold now: ${money(t.sellValue)}`), stat("Return", pct(t.returnPct), `${t.pnl >= 0 ? "+" : "-"}${money(Math.abs(t.pnl))}`, tone), stat("Cost basis", money(t.cost)), stat("Dividends earned", money(d.dividends.total), `${money(d.dividends.last30)} in 30 days`)),
      d.risk.level === "high" ? h("div", { class: "bi-risk", role: "note" }, icon("alert", 18), h("p", { text: d.risk.note })) : null,
      card(h("span", {}, "Value over 30 days ", h("small", { class: "bi-tag", text: "estimate" })), lineChart(d.series.map((x) => ({ label: new Date(`${x.day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }), value: x.value })), { fmt: money, label: "Portfolio value" })),
      h("div", { class: "bi-two" },
        card("Allocation by industry", h("div", { class: "bi-alloc" }, donut(d.allocation), h("ul", { class: "bi-legend" }, d.allocation.map((a, i) => h("li", {}, h("i", { style: `background:${SLICE[i % SLICE.length]}` }), h("span", { text: a.label }), h("b", { text: `${Math.round(a.pct * 100)}%` })))))),
        card("Best and worst", h("div", { class: "bi-picks" }, rowOf(d.best, "Best"), rowOf(d.worst, "Worst")), d.risk.level === "ok" ? h("p", { class: "bi-sub", text: d.risk.note }) : null)),
      card("Holdings", h("div", { class: "bi-tablewrap" }, h("table", { class: "bi-table" }, h("thead", {}, h("tr", {}, ["Company", "Shares", "Price", "Value", "Return", "Share"].map((x, i) => h("th", { text: x, class: i ? "r" : "" })))),
        h("tbody", {}, d.holdings.map((x) => h("tr", {}, h("td", {}, h("a", { href: `#/c/${x.id}` }, h("b", { text: x.ticker }), " ", x.name)), h("td", { class: "r", text: String(x.shares) }), h("td", { class: "r", text: money(x.price) }), h("td", { class: "r", text: money(x.value) }), h("td", { class: `r ${dir(x.returnPct)}`, text: pct(x.returnPct) }), h("td", { class: "r", text: `${Math.round(x.weight * 100)}%` }))))))),
      h("p", { class: "bi-foot", text: d.notes.join(" ") })];
  }, 4);
  return p.stop;
}

// ---------- company analytics ----------
const upsell = (title, text, tier) => h("div", { class: "bi-lock" }, icon("lock", 22), h("div", {}, h("b", { text: title }), h("p", { text }), h("a", { class: "btn btn-secondary", href: "#/plans", text: `See ${tier}` })));
// Hours are stored in UTC: shift them to this device's time zone
const localHours = (utc) => { const off = -Math.round(new Date().getTimezoneOffset() / 60); const out = Array(24).fill(0); utc.forEach((n, hr) => { out[(((hr + off) % 24) + 24) % 24] += n; }); return out; };
const hourName = (hr) => `${hr % 12 || 12}${hr < 12 ? "am" : "pm"}`;
export function mountCompanyInsights(el, ctx = {}) {
  const id = ctx.company?.id;
  const p = panel(el, () => getJson(`/api/biz/${id}/insights`), (d) => {
    const dayLbl = (x) => new Date(`${x}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const out = [h("div", { class: "bi-stats" }, stat("Visitors, 30 days", String(d.totals.visitors30), "Counted once a day each"), stat("Page loads, all time", String(d.totals.pageLoads)), stat("Followers", String(d.totals.followers)), stat("Shareholders", String(d.totals.holders)))];
    if (d.locked.week) out.push(card("Last 7 days", upsell("Weekly summary with BIZ+", "See visitors per day, your top source and new followers.", "BIZ+")));
    else if (d.deep) { /* the 30 day chart below covers it */ }
    else out.push(card("Last 7 days", lineChart(d.week.days.map((x) => ({ label: dayLbl(x.day), value: x.n })), { fmt: (v) => `${v} visitors`, label: "Visitors per day", height: 150 }),
      h("div", { class: "bi-stats slim" }, stat("Visitors", String(d.week.views)), stat("Top source", d.week.topSource?.label || "No data yet"), stat("New followers", String(d.week.newFollowers)))));
    if (d.locked.deep) { out.push(card("Deep analytics", upsell("Full analytics with BIZ Pro+", "30-day trend, top products, where visitors come from, conversion and busiest hours.", "BIZ Pro+"))); return out; }
    const x = d.deep, hrs = localHours(x.peakHours), maxH = Math.max(1, ...hrs);
    out.push(card("Visitors, last 30 days", lineChart(x.trend.map((r) => ({ label: dayLbl(r.day), value: r.n })), { fmt: (v) => `${v} visitors`, label: "Visitors per day" })),
      h("div", { class: "bi-two" },
        card("Where visitors came from", x.sources.length ? bars(x.sources.map((s) => ({ label: s.label, value: s.n })), (v) => `${v} (${Math.round((v / Math.max(1, x.views)) * 100)}%)`) : h("p", { class: "bi-sub", text: "No visits recorded yet." })),
        card("Top products", x.products.length ? bars(x.products.map((r) => ({ label: r.name, value: r.views })), String) : h("p", { class: "bi-sub", text: "Add products to see which ones people look at." }))),
      card("Conversion, 30 days", h("div", { class: "bi-stats slim" }, stat("Visitors", String(x.conversion.views)), stat("New followers", String(x.conversion.followers), x.conversion.views ? `${(x.conversion.followRate * 100).toFixed(1)}% of visitors` : null),
        x.conversion.applications != null ? stat("Job applications", String(x.conversion.applications)) : null, x.conversion.invoices != null ? stat("Invoices", String(x.conversion.invoices)) : null)),
      card("Busiest hours", h("div", { class: "bi-hours", role: "img", "aria-label": "Visitors by hour of day" }, hrs.map((n, hr) => h("i", { style: `height:${Math.max(3, (n / maxH) * 100)}%`, title: `${hourName(hr)}: ${n}` }))),
        h("div", { class: "bi-axis" }, h("span", { text: "12am" }), h("span", { text: "6am" }), h("span", { text: "12pm" }), h("span", { text: "6pm" }), h("span", { text: "11pm" })), h("p", { class: "bi-sub", text: "Shown in your local time." })));
    return out;
  }, 4);
  return p.stop;
}

// ---------- visit tracking (called by the company page) ----------
// Remember where the visitor is coming from before opening a company: "discover", "search", "rankings", "followers". Anything else counts as a direct link.
export function setVisitSource(source) { try { sessionStorage.setItem("biz_src", source); } catch { /* private mode */ } }
const takeSource = () => { try { const s = sessionStorage.getItem("biz_src") || "direct"; sessionStorage.removeItem("biz_src"); return s; } catch { return "direct"; } };
const send = (id, body) => { try { fetch(`/api/biz/${id}/track`, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(noop); } catch { /* never block the page */ } };
export const trackVisit = (companyId, source) => send(companyId, { event: "view", source: source || takeSource() });
export const trackProduct = (companyId, productId, source) => send(companyId, { event: "product", productId, source: source || "direct" });
