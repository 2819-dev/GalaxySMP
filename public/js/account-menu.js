// Your profile picture in the top right of every page. Tapping it opens a small profile card with
// View full profile, Account (settings), quick links and Sign out. Signed out: a "Sign in" button.
import { icon, setSkin, setTheme, themePref } from "/js/site.js";
import { faceSvg } from "/js/face.js";

const make = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export async function renderAccountButton(slot) {
  if (!slot) return;
  let me = null;
  try { me = (await (await fetch("/api/me/header", { credentials: "same-origin" })).json()).user; } catch { /* offline */ }
  if (me?.acting) actingBanner(me);
  setSkin(me?.skin || null);
  // came to sign in from a page that wants you back (e.g. a gift card): return there once
  if (me) {
    try {
      const back = JSON.parse(localStorage.getItem("gx_return") || "null");
      if (back) {
        localStorage.removeItem("gx_return");
        if (Date.now() - back.at < 30 * 60e3 && back.url?.startsWith("/") && location.pathname !== back.url.split("?")[0]) { location.replace(back.url); return; }
      }
    } catch { /* storage blocked */ }
  }
  // New members finish the welcome steps first (the rules and privacy pages stay readable)
  if (me?.onboarding && !["/welcome", "/rules", "/privacy"].includes(location.pathname)) {
    location.replace("/welcome");
    return;
  }
  if (!me) {
    const a = make("a", "btn btn-ghost btn-sm acct-signin");
    a.href = "/community";
    a.innerHTML = icon("user"); // fixed icon only
    a.append(make("span", null, "Sign in"));
    slot.replaceChildren(a);
    return;
  }
  const face = (cls) => {
    const img = make("img", cls);
    img.alt = "";
    img.src = me.head || faceSvg(me.username);
    img.addEventListener("error", () => { img.src = faceSvg(me.username); }, { once: true });
    return img;
  };
  const btn = make("button", "acct-btn");
  btn.type = "button";
  btn.setAttribute("aria-label", `Your account (${me.username})`);
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.append(face("acct-face"));
  if (me.inGame) {
    const dot = make("span", "acct-dot");
    dot.title = "Playing now";
    btn.append(dot);
  }
  slot.replaceChildren(inboxBell(me.inbox || 0), btn);

  let card = null;
  const outside = (e) => { if (card && !card.contains(e.target) && !btn.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === "Escape") { close(); btn.focus(); } };
  const place = () => {
    if (!card) return;
    const r = btn.getBoundingClientRect();
    card.style.top = `${r.bottom + 8}px`;
    card.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  };
  function close() {
    card?.remove();
    card = null;
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", outside, true);
    document.removeEventListener("keydown", esc);
    window.removeEventListener("resize", place);
  }

  btn.addEventListener("click", async () => {
    if (card) return close();
    card = make("div", "acct-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Your profile");

    const who = make("div", "acct-who");
    who.append(make("b", null, me.username));
    try {
      const { rankTag } = await import("/js/rank-paint.js");
      if (me.rank) who.append(rankTag(me.rank));
    } catch { /* the rank tag is optional */ }
    const bits = [me.inGame ? "Playing now" : null,
      me.money != null ? `$${Number(me.money).toLocaleString("en-US", { maximumFractionDigits: 0 })}` : null];
    if (bits.some(Boolean)) who.append(make("span", "acct-sub", bits.filter(Boolean).join(" · ")));
    const head = make("div", "acct-card-head");
    head.append(face("acct-card-face"), who);

    const view = make("a", "btn btn-secondary btn-sm", "View full profile");
    view.href = `/player/${encodeURIComponent(me.username)}`;
    const acct = make("a", "btn btn-primary btn-sm", "Account");
    acct.href = "/account";
    const actions = make("div", "acct-actions");
    actions.append(view, acct);

    const links = make("div", "acct-links");
    const item = (href, ic, label) => {
      const a = make("a", "acct-link");
      a.href = href;
      a.innerHTML = icon(ic); // fixed icon only
      a.append(make("span", null, label));
      return a;
    };
    links.append(item("/community", "users", "Community"), item("/community#messages", "chat", "Messages"), item("/community#marketplace", "handshake", "Marketplace"), item("/account#notifications", "bell", "Notifications"),
      item("/account#subscription", "star", "Subscription"));
    if (me.staff) links.append(item("/staff", "tools", me.panel || "Staff Panel"));
    const out = make("button", "acct-link acct-signout");
    out.type = "button";
    out.innerHTML = icon("logout"); // fixed icon only
    out.append(make("span", null, "Sign out"));
    out.addEventListener("click", async () => {
      const r = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).then((x) => x.json()).catch(() => ({}));
      location.href = r.backToOwner ? r.url : "/";  // acting as a member: back to the owner's account
    });
    links.append(out);

    // Light / Dark / Auto, right here (also in Account settings > Looks)
    const modes = make("div", "acct-theme");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "Light or dark mode");
    for (const [key, label, ic] of [["light", "Light", "sun"], ["dark", "Dark", "moon"], ["auto", "Auto", "contrast"]]) {
      const b = make("button", "acct-theme-b");
      b.type = "button";
      b.dataset.mode = key;
      b.innerHTML = icon(ic); // fixed icon only
      b.append(make("span", null, label));
      b.setAttribute("aria-pressed", String(themePref() === key));
      b.addEventListener("click", () => {
        setTheme(key);
        modes.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.mode === key)));
      });
      modes.append(b);
    }
    card.append(head, actions, modes, links);
    document.body.append(card);
    place();
    btn.setAttribute("aria-expanded", "true");
    window.addEventListener("resize", place);
    setTimeout(() => { document.addEventListener("click", outside, true); document.addEventListener("keydown", esc); }, 0);
    acct.focus();
  });
}

// "Act as Member": a bar on every page so it's always clear whose account this is, with the way back.
function actingBanner(me) {
  if (document.getElementById("acting-bar")) return;
  const bar = document.createElement("div");
  bar.id = "acting-bar";
  bar.className = "acting-bar";
  const text = document.createElement("span");
  text.textContent = me.acting.full
    ? `You're using the site as ${me.username}. Everything you post or change is done by ${me.username}.`
    : `You're seeing GalaxySMP as ${me.username}. Look only: nothing you do changes their account.`;
  if (me.acting.full) bar.classList.add("full");
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn btn-sm";
  back.textContent = "Back to my account";
  back.addEventListener("click", async () => {
    back.disabled = true;
    const r = await fetch("/api/act-as/stop", { method: "POST", credentials: "same-origin" }).then((x) => x.json()).catch(() => ({}));
    location.href = r.backToOwner ? r.url : "/";
  });
  bar.append(text, back);
  document.body.prepend(bar);
}

// ---------- the notification inbox (bell) ----------
const KIND_ICON = { dms: "chat", mentions: "at", friends: "users", jobs: "briefcase", trades: "handshake", wishlist: "heart", auction: "bell",
  community: "sparkles", events: "calendar", news: "megaphone", updates: "megaphone", announcements: "megaphone",
  mail: "message", bank: "bank", permits: "scroll", court: "gavel", towns: "castle", business: "briefcase", newspaper: "book",
  leagues: "trophy", clubs: "users", streams: "mic", calls: "phone", giveaways: "gift" };
// The filters along the top of the bell: one place for mail, bank alerts, permits, court and mentions.
// A filter only shows when something of that kind is in the list.
const FILTERS = [
  { key: "mentions", label: "Mentions", kinds: ["mentions", "dms"] },
  { key: "mail", label: "Mail", kinds: ["mail"] },
  { key: "bank", label: "Bank", kinds: ["bank"] },
  { key: "permits", label: "Permits", kinds: ["permits"] },
  { key: "court", label: "Court", kinds: ["court"] },
  { key: "towns", label: "Towns", kinds: ["towns"] },
  { key: "business", label: "Business", kinds: ["business", "jobs", "trades", "auction", "wishlist"] },
  { key: "social", label: "Friends", kinds: ["friends", "calls", "clubs"] },
  { key: "events", label: "Events", kinds: ["events", "leagues", "streams", "giveaways"] },
];
const agoText = (d) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
};

function inboxBell(initial) {
  const bell = make("button", "inbox-btn");
  bell.type = "button";
  bell.setAttribute("aria-haspopup", "dialog");
  bell.setAttribute("aria-expanded", "false");
  bell.innerHTML = icon("bell"); // fixed icon only
  const count = make("span", "inbox-count");
  bell.append(count);
  let unread = initial;
  const setCount = (n) => {
    unread = n;
    count.textContent = n > 99 ? "99+" : String(n);
    count.hidden = !n;
    bell.setAttribute("aria-label", n ? `Notifications, ${n} unread` : "Notifications");
  };
  setCount(initial);
  const refresh = async () => {
    try { setCount((await (await fetch("/api/inbox?count=1", { credentials: "same-origin" })).json()).unread || 0); } catch { /* offline */ }
  };
  setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });

  let panel = null;
  const outside = (e) => { if (panel && !panel.contains(e.target) && !bell.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === "Escape") { close(); bell.focus(); } };
  const place = () => {
    if (!panel) return;
    const r = bell.getBoundingClientRect();
    panel.style.top = `${r.bottom + 8}px`;
    // under the bell, but never past the left edge of a phone screen
    panel.style.right = `${Math.max(8, Math.min(window.innerWidth - r.right - 46, window.innerWidth - panel.offsetWidth - 8))}px`;
  };
  function close() {
    panel?.remove();
    panel = null;
    bell.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", outside, true);
    document.removeEventListener("keydown", esc);
    window.removeEventListener("resize", place);
  }
  const post = (body) => fetch("/api/inbox", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});

  bell.addEventListener("click", async () => {
    if (panel) return close();
    panel = make("div", "inbox-card");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Notifications");
    const head = make("div", "inbox-head");
    head.append(make("b", null, "Notifications"));
    const readAll = make("button", "inbox-link", "Mark all as read");
    readAll.type = "button";
    head.append(readAll);
    const list = make("div", "inbox-list");
    list.append(make("p", "inbox-empty", "Loading…"));
    const foot = make("a", "inbox-foot", "Notification settings");
    foot.href = "/account#notifications";
    panel.append(head, list, foot);
    document.body.append(panel);
    place();
    bell.setAttribute("aria-expanded", "true");
    window.addEventListener("resize", place);
    setTimeout(() => { document.addEventListener("click", outside, true); document.addEventListener("keydown", esc); }, 0);
    let d;
    try { d = await (await fetch("/api/inbox", { credentials: "same-origin" })).json(); } catch { d = { items: [] }; }
    if (!panel) return;
    setCount(d.unread || 0);
    readAll.hidden = !d.unread;
    readAll.addEventListener("click", () => {
      post({ action: "read" });
      list.querySelectorAll(".inbox-item.unread").forEach((x) => x.classList.remove("unread"));
      setCount(0);
      readAll.hidden = true;
      panel?.querySelectorAll(".inbox-chip-n").forEach((x) => x.remove());
    });
    if (!d.items?.length) {
      list.replaceChildren(make("p", "inbox-empty", "You're all caught up. Mentions, mail, bank alerts, permits, court news, friend requests and jobs show up here."));
      return;
    }
    // filters: All, Unread, then one per kind of thing in the list
    let filter = "all";
    const shown = FILTERS.filter((f) => d.items.some((n) => f.kinds.includes(n.kind)));
    const chips = make("div", "inbox-filters");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Show");
    const chip = (key, label, n) => {
      const b = make("button", "inbox-chip", label);
      b.type = "button";
      b.dataset.key = key;
      if (n) b.append(make("span", "inbox-chip-n", String(n)));
      b.setAttribute("aria-pressed", String(key === filter));
      b.addEventListener("click", () => { filter = key; chips.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.key === key))); draw(); });
      return b;
    };
    const unreadOf = (kinds) => d.items.filter((n) => !n.read && (!kinds || kinds.includes(n.kind))).length;
    chips.append(chip("all", "All"), chip("unread", "Unread", unreadOf()), ...shown.map((f) => chip(f.key, f.label, unreadOf(f.kinds))));
    if (shown.length || d.unread) list.before(chips);
    const rows = d.items.map((n) => {
      const a = make("a", `inbox-item${n.read ? "" : " unread"}`);
      a.href = n.url || "/";
      const ic = make("span", "inbox-ic");
      ic.innerHTML = icon(KIND_ICON[n.kind] || "bell"); // fixed icon only
      const text = make("span", "inbox-text");
      text.append(make("b", null, n.title));
      if (n.body) text.append(make("span", null, n.body));
      a.append(ic, text, make("time", "inbox-time", agoText(n.at)));
      a.addEventListener("click", () => { if (!n.read) post({ action: "read", id: n.id }); });
      return { n, a };
    });
    function draw() {
      const f = FILTERS.find((x) => x.key === filter);
      const pick = rows.filter(({ n, a }) => (filter === "all" || (filter === "unread" ? a.classList.contains("unread") : f.kinds.includes(n.kind))));
      list.replaceChildren(...(pick.length ? pick.map((r) => r.a) : [make("p", "inbox-empty", filter === "unread" ? "No unread notifications." : "Nothing here yet.")]));
    }
    draw();
  });
  return bell;
}
