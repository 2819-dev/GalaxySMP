// Community > #Home: your dashboard. Money, notifications and messages, today's events, town, work and the newest photos.
import { icon } from "/js/site.js";
import { quickActionsSection } from "/js/quick-actions.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const link = (href, cls, text) => { const a = el("a", cls, text); a.href = href; return a; };
const money = (cents) => `$${(Number(cents || 0) / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0, minimumFractionDigits: 0 })}`;
const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const ago = (d) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

function card(title, ic, href, linkText, cls = "") {
  const c = el("article", `dash-card ${cls}`.trim());
  const head = el("div", "dash-card-head");
  const tile = el("span", "dash-ic");
  tile.innerHTML = icon(ic); // fixed icon only
  head.append(tile, el("h3", null, title));
  if (href) {
    const a = link(href, "dash-more", linkText || "Open");
    a.insertAdjacentHTML("beforeend", icon("arrow")); // fixed icon only
    head.append(a);
  }
  const body = el("div", "dash-body");
  c.append(head, body);
  return { c, body };
}
const row = (k, v, strong) => { const r = el("div", "dash-row"); r.append(el("span", null, k), el(strong ? "b" : "span", null, v)); return r; };
const empty = (text, href, label) => {
  const box = el("div", "dash-empty");
  box.append(el("p", null, text));
  if (href) box.append(link(href, "btn btn-secondary btn-sm", label));
  return box;
};

export async function renderDashboard(slot) {
  if (!slot) return;
  let d;
  try {
    const r = await fetch("/api/dashboard", { credentials: "same-origin" });
    d = await r.json();
  } catch { d = null; }
  if (!d?.ok) {
    const w = el("div", "cp-wrap");
    w.append(quickActionsSection(), el("p", "text-3 dash-note", d?.error || "Your dashboard couldn't be loaded. Try again in a moment."));
    slot.replaceChildren(w);
    return;
  }

  const wrap = el("div", "cp-wrap");
  const head = el("div", "dash-head");
  const hello = el("div");
  const hour = new Date().getHours();
  hello.append(el("span", "eyebrow", "Your dashboard"), el("h2", null, `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, ${d.name}`));
  const live = link("/status", "dash-live");
  live.append(el("span", "dot"), el("span", "dash-live-t", "Checking the server"));
  head.append(hello, live);

  const grid = el("div", "dash-grid");

  // Plan your day: bills, offers and votes waiting, today's tickets, the daily reward and the next milestone
  if (d.plan?.length) {
    const pl = card("Plan your day", "sunrise", null, null, "dash-plan");
    const list = el("div", "dash-list");
    for (const x of d.plan) {
      const a = x.url ? link(x.url, `dash-item${x.urgent ? " urgent" : ""}`) : el("div", "dash-item");
      const ic = el("span", "dash-plan-ic");
      ic.innerHTML = icon(x.icon || "check"); // fixed icon names from the server
      const txt = el("span", "dash-item-t");
      txt.append(el("b", null, x.text));
      if (x.sub) txt.append(el("span", null, x.sub));
      a.append(ic, txt);
      list.append(a);
    }
    pl.body.append(list);
    grid.append(pl.c);
  }

  // Money
  const m = card("Money", "wallet", "/community#bank", "Bank");
  if (!d.linked) {
    m.body.append(empty("Link your Minecraft account to see your money, town and work here.", "/account", "Link account"));
  } else {
    const big = el("div", "dash-big");
    big.append(el("b", null, money(d.money.wallet)), el("span", null, "cash in game"));
    m.body.append(big);
    if (d.money.hasBank) {
      m.body.append(row("Checking", money(d.money.checking), true));
      if (d.money.savings != null) m.body.append(row("Savings", money(d.money.savings)));
    } else m.body.append(row("Bank account", "None yet"));
    if (d.streak) m.body.append(row("Daily streak", `${d.streak.days} day${d.streak.days === 1 ? "" : "s"}${d.streak.claimedToday ? " ✓" : ""}`));
  }
  grid.append(m.c);

  // Notifications and messages
  const n = card("Inbox", "bell");
  const counts = el("div", "dash-counts");
  const bellBtn = el("button", "dash-count");
  bellBtn.type = "button";
  bellBtn.append(el("b", null, String(d.inbox.unread)), el("span", null, d.inbox.unread === 1 ? "notification" : "notifications"));
  bellBtn.addEventListener("click", () => { document.querySelector(".inbox-btn")?.click(); });
  const msgs = link("/community#messages", "dash-count");
  msgs.append(el("b", null, String(d.messages)), el("span", null, d.messages === 1 ? "unread message" : "unread messages"));
  counts.append(bellBtn, msgs);
  n.body.append(counts);
  if (d.inbox.latest.length) {
    const list = el("div", "dash-list");
    for (const x of d.inbox.latest.slice(0, 3)) {
      const a = link(x.url || "/", "dash-item");
      a.append(el("span", "dash-item-t", x.title), el("time", "dash-item-when", ago(x.at)));
      list.append(a);
    }
    n.body.append(list);
  } else n.body.append(el("p", "dash-note", "You're all caught up."));
  grid.append(n.c);

  // Today
  const t = card("Today", "calendar", "/community#events", "Events");
  if (d.today.length) {
    const list = el("div", "dash-list");
    for (const e of d.today) {
      const a = link(e.url, "dash-item");
      const now = new Date(e.startsAt) <= new Date();
      const when = el("span", `dash-when${now ? " on" : ""}`, now ? "Now" : timeOf(e.startsAt));
      const txt = el("span", "dash-item-t");
      txt.append(el("b", null, e.title), el("span", null, [e.by !== "GalaxySMP" ? `by ${e.by}` : null, e.where, e.ticket ? "You have a ticket" : null].filter(Boolean).join(" · ")));
      a.append(when, txt);
      list.append(a);
    }
    t.body.append(list);
  } else t.body.append(empty("Nothing on today. Host your own event or check what's coming up.", "/community#events/player", "Player events"));
  grid.append(t.c);

  // Town
  const tw = card("Town", "castle", d.town ? `/community#town-chat/${d.town.id}` : "/community#town-chat", d.town ? "Open" : "Browse towns");
  if (d.town) {
    const name = el("div", "dash-town");
    const dot = el("span", "dash-town-dot");
    dot.style.background = /^#[0-9a-f]{6}$/i.test(d.town.color) ? d.town.color : "";
    name.append(dot, el("b", null, d.town.name));
    tw.body.append(name, row("You are", d.town.role === "mayor" ? "Mayor" : d.town.role === "official" ? "Official" : "Citizen", true),
      row("People", String(d.town.people)), row("Level", String(d.town.level)), row("Treasury", money(d.town.treasury)));
  } else tw.body.append(empty(d.linked ? "You're not in a town yet. Find one to join, or start your own." : "Towns show here once your account is linked."));
  grid.append(tw.c);

  // Work
  const w = card("Work", "briefcase", "/biz/", "Galaxy Business");
  if (d.work.length || d.jobs.length) {
    const list = el("div", "dash-list");
    for (const j of d.work) {
      const a = link(`/biz/#/c/${j.companyId}`, "dash-item");
      const txt = el("span", "dash-item-t");
      txt.append(el("b", null, j.company), el("span", null, j.wage ? `${j.title} · ${money(j.wage)} a day` : j.title));
      a.append(txt);
      list.append(a);
    }
    const STATUS = { open: "Open", taken: "In progress", submitted: "Waiting for approval" };
    for (const j of d.jobs) {
      const a = link("/community#marketplace/jobs", "dash-item");
      const txt = el("span", "dash-item-t");
      txt.append(el("b", null, j.title), el("span", null, `${j.mine ? "Your job" : "You're doing it"} · ${STATUS[j.status] || j.status} · ${money(j.reward)}`));
      a.append(txt);
      list.append(a);
    }
    w.body.append(list);
  } else w.body.append(empty("No job yet. Companies are hiring in Galaxy Business.", "/biz/", "Find a job"));
  grid.append(w.c);

  // Photos (filled in after, so the rest shows right away)
  const ph = card("Gallery", "image", "/community#builds/gallery", "All photos", "dash-photos-card");
  const strip = el("div", "dash-photos");
  ph.body.append(strip);
  grid.append(ph.c);

  wrap.append(head, quickActionsSection(), grid);
  slot.replaceChildren(wrap);
  slot.hidden = false;

  fetch("/api/gallery?album=all", { credentials: "same-origin" }).then((r) => r.json()).then((g) => {
    const items = (g.items || []).slice(0, 6);
    if (!items.length) { strip.replaceWith(empty("No photos yet. Share a screenshot, or take one with the Camera app on a phone in game.", "/community#builds/screenshots", "Share a screenshot")); return; }
    for (const it of items) {
      const a = link("/community#builds/gallery", "dash-photo");
      const img = el("img");
      img.src = it.src; img.alt = it.caption || `Photo by ${it.by}`; img.loading = "lazy"; img.decoding = "async";
      a.append(img);
      strip.append(a);
    }
  }).catch(() => ph.c.remove());

  // the live pill: online, players, how smooth the server runs
  Promise.all([
    fetch("/api/status").then((r) => r.json()).catch(() => null),
    fetch("/api/status/live", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null),
  ]).then(([s, l]) => {
    const on = Boolean(s?.online);
    live.classList.toggle("on", on);
    const players = s?.players?.online;
    live.querySelector(".dash-live-t").textContent = !s ? "Server status" : s.maintenance ? "Maintenance"
      : on ? [`Online`, Number.isFinite(players) ? `${players} playing` : null, l?.health?.word].filter(Boolean).join(" · ") : "Offline";
  });
}
