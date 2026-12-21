// Quick actions: big buttons to the parts of the site that people who stay in Community often miss (the map, Wrapped,
// the Store, Biz...). Shown at the top of Community > #Home, and from the lightning button in every channel's top bar.
import { icon } from "/js/site.js";

export const ACTIONS = [
  { href: "/map", label: "Live Map", sub: "See the world and who's online", ic: "map" },
  { href: "/wrapped", label: "Wrapped", sub: "Your year on GalaxySMP", ic: "sparkles" },
  { href: "/community#bank", label: "Bank", sub: "Money, card and loans", ic: "bank" },
  { href: "/biz/", label: "Biz", sub: "Your companies and shops", ic: "briefcase" },
  { href: "/store", label: "Store", sub: "Ranks, Galaxy+ and more", ic: "cart" },
  { href: "/season", label: "Season Pass", sub: "Rewards this season", ic: "trophy" },
  { href: "/leaderboard", label: "Leaderboards", sub: "Top players", ic: "medal" },
  { href: "/community#events", label: "Events", sub: "What's on and when", ic: "calendar" },
  { href: "/community#builds/gallery", label: "Gallery", sub: "Photos and builds", ic: "camera" },
  { href: "/voice", label: "Voice Chat", sub: "Talk while you play", ic: "headphones" },
  { href: "/status", label: "Server Status", sub: "Online now and live chat", ic: "activity" },
  { href: "/community#support", label: "Help & Guides", sub: "How everything works", ic: "help" },
];

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// a grid of action tiles; `compact` leaves out the second line (for the small popover)
export function quickActionsGrid(compact = false) {
  const grid = el("nav", `qa-grid${compact ? " compact" : ""}`);
  grid.setAttribute("aria-label", "Quick actions");
  for (const a of ACTIONS) {
    const t = el("a", "qa-tile");
    t.href = a.href;
    const ic = el("span", "qa-ic");
    ic.innerHTML = icon(a.ic); // fixed icon only
    const txt = el("span", "qa-txt");
    txt.append(el("b", null, a.label));
    if (!compact) txt.append(el("small", null, a.sub));
    t.append(ic, txt);
    grid.append(t);
  }
  return grid;
}

// the section at the top of #Home
export function quickActionsSection() {
  const s = el("section", "qa");
  s.append(el("h3", "qa-title", "Quick actions"), quickActionsGrid());
  return s;
}

// popover from the lightning button in the channel top bar
let pop = null;
function close() {
  if (!pop) return;
  pop.remove();
  pop = null;
  document.removeEventListener("click", outside, true);
  document.removeEventListener("keydown", onKey);
}
function outside(e) { if (pop && !pop.contains(e.target) && !e.target.closest("#open-quick")) close(); }
function onKey(e) { if (e.key === "Escape") close(); }

export function toggleQuickActions(btn) {
  if (pop) { close(); return; }
  pop = el("div", "qa-pop");
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Quick actions");
  pop.append(el("div", "qa-pop-title", "Quick actions"), quickActionsGrid(true));
  pop.addEventListener("click", (e) => { if (e.target.closest("a")) close(); });
  document.body.append(pop);
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth;
  pop.style.top = `${Math.round(r.bottom + 8)}px`;
  pop.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)))}px`;
  setTimeout(() => { document.addEventListener("click", outside, true); document.addEventListener("keydown", onKey); });
}
