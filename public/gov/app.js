// Galaxy Government: the standalone government app (gov.galaxymc.us, also galaxymc.us/gov). Players see their ID, license,
// cars and fines, form and run companies, vote and sign; officials and agency teams answer everything from the Desk.
// Same shell as Galaxy Bank (/bank/app.css). Sign-in comes over from galaxymc.us with Galaxy ID (a one-time code).
import { h, getJson, postJson } from "/js/dialog.js";
import { toast } from "/js/site.js";
import { icon } from "/js/bank-icons.js";
import { governmentPage } from "/js/government.js";
import { mePage, recordsPage } from "/gov/me.js";
import { companiesPage } from "/gov/companies.js";
import { deskPage } from "/gov/desk.js";
import { budgetPage } from "/gov/budget.js";
import { seal } from "/gov/papers.js";
import { homePage } from "/gov/home.js";
import { glyph } from "/gov/art.js";
import { startPage } from "/gov/start.js";

const app = document.getElementById("app");
const MAIN = /(^|\.)galaxymc\.us$/.test(location.hostname) ? "https://galaxymc.us" : "";
const PAGES = {
  home: ["banks", "Home", "You", "Home", ""],
  companies: ["business", "Companies", "You", "Companies", "Start one, file its reports and taxes"],
  government: ["bank", "Government", "Public", "Government", "Who runs it, notices and what's going on"],
  agencies: ["contracts", "Agencies", "Public", "Agencies", "Ask for papers, find an office or a job"],
  laws: ["law", "Laws", "Public", "Laws", "What's in force, and votes on new ones"],
  petitions: ["petition", "Petitions", "Public", "Petitions", "Ask for something and collect signatures"],
  budget: ["manage", "Budget", "Public", "Public budget", "Where the money comes from and where it goes"],
  desk: ["inbox", "Desk", "Work", "Desk", "Answer what's waiting and run the government"],
  records: ["search", "Records", "Work", "Records", "Look a player up"],
};
const GOV_VIEWS = { government: "home", agencies: "agencies", laws: "laws", petitions: "petitions" };
let me = null, page = "home", arg = "", body = null, top = null, alerts = null, waiting = 0, access = { desk: false, records: false }, ready = false;

if ("serviceWorker" in navigator && location.hostname.startsWith("gov.")) navigator.serviceWorker.register("/sw.js").catch(() => {});

const go = (k) => { location.hash = `#/${k === "home" ? "government" : k}`; };   // (governmentPage calls its overview "home")
const redraw = () => draw();
const gov = governmentPage({ toast, redraw, go, startInto: (el, owner) => start.view(el, owner) });
const start = startPage({ toast, started: async () => { gov.reset(); desk.reset(); mine.reset(); front.reset(); await boot(); location.hash = "#/government"; } });
const budget = budgetPage({ toast, redraw, gov });
const mine = mePage({ toast, redraw, gov }), companies = companiesPage({ toast, redraw, go, gov }), records = recordsPage({ toast, redraw });
const front = homePage({ toast, redraw, gov, mine });
const desk = deskPage({ toast, redraw, gov, count: (n) => { waiting = n; mark(); }, canLookUp: () => access.records });

const title = () => gov.data()?.government?.name || "Galaxy Government";
const brand = (cls = "gb-brand") => h("a", { class: cls, href: "#/home", "aria-label": "Government home" }, seal(title(), 46, gov.data()?.government?.since), h("span", {}, h("b", { text: title() }), h("small", { text: "gov.galaxymc.us" })));
// the strip at the top of every official site, with "Here's how you know"
const banner = () => h("details", { class: "gban" }, h("summary", {}, h("span", { text: "An official website of the GalaxySMP government" }), h("b", { text: "Here's how you know" })),
  h("p", { text: "The address is gov.galaxymc.us, and you sign in with Galaxy ID. This is the government of a Minecraft server, not of a real country. It only knows your in-game details, and it never asks for your real name, address or documents." }));
const foot = () => h("footer", { class: "gfoot" }, seal(title(), 52, gov.data()?.government?.since), h("div", {}, h("b", { text: title() }), h("span", { text: "Official government of the GalaxySMP Minecraft server. Not a real-world government." })));

function signIn(msg = "") {
  app.replaceChildren(banner(), h("div", { class: "gb-auth gauth" }, h("div", { class: "gb-auth-card" },
    seal("Galaxy Government", 112), h("h1", { text: "Galaxy Government" }),
    h("p", { text: "Your ID, license and cars, your companies, laws and agencies, in one app." }),
    msg ? h("p", { class: "form-error", role: "alert", text: msg }) : null,
    h("a", { class: "btn btn-primary", href: `${MAIN}/id?to=gov`, text: "Sign in with Galaxy ID" }),
    h("p", { class: "text-3 small" }, "Already signed in on galaxymc.us? Tap the button and you're in. No account yet? Create one on ", h("a", { href: "https://galaxymc.us/community", text: "galaxymc.us" }), "."))));
}
async function signOut() {
  try { await postJson("/api/auth/logout", {}); } catch { /* ignore */ }
  location.hash = ""; location.reload();
}

// before there is a government, only the pages that work without one are in the menu
const NEEDS_GOV = ["agencies", "laws", "petitions", "budget"];
const items = () => Object.entries(PAGES).filter(([k]) => (ready || !NEEDS_GOV.includes(k)) && (k !== "desk" || access.desk) && (k !== "records" || access.records));
const phoneTabs = () => ["home", "companies", ...(!ready ? [...(access.desk ? ["desk"] : []), "government"] : access.desk ? ["desk", "agencies"] : ["agencies", "government"])];
const count = () => h("span", { class: "gv-count", "data-count": "1", hidden: true });

function shell() {
  const link = (k, cls, size) => h("a", { class: cls, href: `#/${k}`, "data-r": k }, icon(PAGES[k][0], size), h("span", { text: PAGES[k][1] }), k === "desk" ? count() : null);
  const all = items(), tabs = phoneTabs();
  const side = h("nav", { class: "gb-side", "aria-label": "Government" }, brand(),
    h("div", { class: "gb-links" }, ...[...new Set(all.map(([, p]) => p[2]))].map((g) => h("div", { class: "gb-group" }, h("span", { class: "gb-group-name", text: g }), ...all.filter(([, p]) => p[2] === g).map(([k]) => link(k, "gb-link", 19))))),
    h("div", { class: "gb-me" },
      h("div", { class: "gb-me-who" }, h("span", { class: "gb-avatar", text: (me.username || "?").replace(/^\./, "").slice(0, 1).toUpperCase() }), h("span", {}, h("b", { text: me.username }), h("small", { text: "Signed in" }))),
      h("a", { class: "gb-sidebtn", href: "https://galaxymc.us/community" }, icon("external", 16), h("span", { text: "Open galaxymc.us" })),
      h("button", { type: "button", class: "gb-sidebtn", onclick: signOut }, icon("logout", 16), h("span", { text: "Sign out" }))));
  const sheet = h("div", { class: "gb-sheet", hidden: true, onclick: (e) => { if (e.target === sheet || e.target.closest("a")) sheet.hidden = true; } },
    h("div", { class: "gb-sheet-card", role: "dialog", "aria-label": "More" }, ...all.filter(([k]) => !tabs.includes(k)).map(([k]) => link(k, "gb-link", 19)),
      h("a", { class: "gb-link", href: "https://galaxymc.us/community" }, icon("external", 19), h("span", { text: "Open galaxymc.us" })),
      h("button", { type: "button", class: "gb-link", onclick: signOut }, icon("logout", 19), h("span", { text: `Sign out (${me.username})` }))));
  const bar = h("nav", { class: "gb-tabs", "aria-label": "Government" }, ...tabs.map((k) => link(k, "gb-tab", 21)),
    h("button", { type: "button", class: "gb-tab", "data-more": "1", onclick: () => { sheet.hidden = !sheet.hidden; } }, icon("settings", 21), h("span", { text: "More" })));
  body = h("div", { class: "gb-body" }); top = h("div", { class: "gtop" }); alerts = h("div", { class: "galerts" });
  app.replaceChildren(banner(), brand("gmast"), h("div", { class: "gb-shell" }, side, alerts, top, h("main", { class: "gb-main", id: "main" }, h("header", { class: "gb-head" }, h("div", {}, h("h1", { id: "gb-title" }), h("p", { id: "gb-sub" }))), body), foot(), bar, sheet));
}
function mark() {
  const [, , , title, sub] = PAGES[page];
  document.getElementById("gb-title").textContent = title;
  document.getElementById("gb-sub").textContent = sub;
  document.title = `${title} · Galaxy Government`;
  document.querySelectorAll("[data-r]").forEach((a) => a.setAttribute("aria-current", a.dataset.r === page ? "page" : "false"));
  document.querySelector("[data-more]")?.setAttribute("aria-current", phoneTabs().includes(page) ? "false" : "page");
  document.querySelectorAll("[data-count]").forEach((c) => { c.hidden = !waiting; c.textContent = waiting > 99 ? "99+" : String(waiting); });
}
function draw() {
  if (!body) return;
  const view = h("div", { class: "sx-view" });
  const add = view.append.bind(view); view.append = (...kids) => add(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  if (GOV_VIEWS[page]) gov.view(view);
  else ({ home: front, companies, budget, desk, records })[page].view(view, arg);
  const typing = document.activeElement?.id === "gh-q";
  document.body.classList.toggle("ghome", page === "home");
  if (page === "home") { if (!typing) top.replaceChildren(front.hero()); } else top.replaceChildren();
  alerts.replaceChildren(...(gov.data()?.notices || []).filter((n) => n.level && new Date(n.until) > new Date()).map((n) => h("div", { class: `galert galert-${n.level}`, role: n.level === "emergency" ? "alert" : "status" }, glyph(n.level === "info" ? "notice" : "report", 26), h("div", {}, h("b", { text: n.title }), h("p", { text: n.body })))));
  body.replaceChildren(h("div", { class: "sx bk sx-bare" }, view));
}
function route() {
  const [, k, a] = /^#\/(\w+)(?:\/([\w%.-]+))?/.exec(location.hash) || [];
  const next = items().some(([x]) => x === k) ? k : "home", changed = next !== page;
  page = next; arg = a || "";
  if (changed) { if (page === "budget") budget.reset(); if (page === "home") { mine.reset(); front.reset(); } if (page === "companies") companies.reset(); if (page === "desk") desk.reset(); }
  if (GOV_VIEWS[page]) gov.open(GOV_VIEWS[page], arg);
  if (page === "records" && arg) records.find(decodeURIComponent(arg));
  mark(); draw();
  window.scrollTo(0, 0);
}

async function boot() {
  const back = /^#\/id\/([\w-]{20,100})$/.exec(location.hash);   // coming back from Galaxy ID with a one-time code
  if (back) {
    history.replaceState(null, "", location.pathname + location.search + "#/home");
    try { await postJson("/api/id/exchange", { code: decodeURIComponent(back[1]) }); } catch (e) { signIn(e.message || "Couldn't sign you in. Try again."); return; }
  }
  let info = null;
  try { info = await getJson("/api/me"); } catch { /* signed out */ }
  if (!info?.user) { signIn(); return; }
  me = info.user;
  const [rec, biz] = await Promise.all([getJson("/api/government/me").catch(() => null), getJson("/api/government/business").catch(() => null), gov.load()]);
  const g = gov.data();
  ready = Boolean(g?.government);
  access = { records: Boolean(rec?.canLookUp), desk: Boolean(biz?.desk) || Boolean(g?.me?.powers?.length) || Boolean(g?.agencies?.some((a) => a.role)) };
  shell();
  page = ""; route();
  if (access.desk) desk.load();
}
// keep the desk's list and its red number fresh while someone works on it (never under an open form)
let looked = Date.now();
const peek = () => { if (body && access.desk && !document.hidden && !document.querySelector("dialog[open]") && !document.activeElement?.matches("input, textarea, select") && Date.now() - looked > 60_000) { looked = Date.now(); gov.load().then(() => desk.load()); } };
setInterval(peek, 120_000);
document.addEventListener("visibilitychange", peek);
window.addEventListener("hashchange", () => { if (body) route(); });
boot();
