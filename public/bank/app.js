// Galaxy Bank: the standalone bank app (bank.galaxymc.us, also galaxymc.us/bank). Same accounts and data as #Bank,
// in an app layout: a sidebar on computers, a tab bar on phones, and a Manage page for the banks and card networks you
// run. Sign-in comes over from galaxymc.us with Galaxy ID (a one-time code, never a password).
import { h, getJson, postJson } from "/js/dialog.js";
import { toast } from "/js/site.js";
import { mountBank, TABS } from "/js/bank.js";
import { icon } from "/js/bank-icons.js";
import { networkMark } from "/js/network-marks.js";

const app = document.getElementById("app");
const MAIN = /(^|\.)galaxymc\.us$/.test(location.hostname) ? "https://galaxymc.us" : "";
const TITLES = {
  home: ["Home", "Your money and what's due"], card: ["Cards", "Pay in game with the cards in your wallet"], getcard: ["Get a card", "Choose a card, check the details, then get it"],
  loans: ["Credit and loans", "Your credit score, and loans to borrow and pay back"], business: ["Business banking", "The accounts of the companies you run"],
  banks: ["Banks", "Choose where you bank"], contracts: ["Contracts", "Paid jobs from companies"], manage: ["Manage", "The banks and card networks you run"],
};
let me = null, runs = false, bank = null, current = "home";

if ("serviceWorker" in navigator && location.hostname.startsWith("bank.")) navigator.serviceWorker.register("/sw.js").catch(() => {});

// the Galaxy Bank wordmark (white, takes the text colour)
function wordmark(cls) { const el = h("span", { class: cls, role: "img", "aria-label": "Galaxy Bank" }); el.innerHTML = networkMark("Galaxy Bank"); return el; }
const logoLink = () => h("a", { class: "gb-brand", href: "#/home", "aria-label": "Galaxy Bank home" }, h("img", { src: "/bank/icon-192.png", alt: "", width: 34, height: 34 }), wordmark("gb-brandlogo"));

function signIn(msg = "") {
  app.replaceChildren(h("div", { class: "gb-auth" }, h("div", { class: "gb-auth-card" },
    h("img", { class: "gb-logo", src: "/bank/icon-192.png", alt: "", width: 56, height: 56 }),
    wordmark("gb-authlogo"),
    h("p", { text: "Your accounts, cards, loans and credit score, and business banking, in one app." }),
    msg ? h("p", { class: "form-error", role: "alert", text: msg }) : null,
    h("a", { class: "btn btn-primary", href: `${MAIN}/id?to=bank`, text: "Sign in with Galaxy ID" }),
    h("p", { class: "text-3 small" }, "Already signed in on galaxymc.us? Tap the button and you're in. No account yet? Create one on ", h("a", { href: "https://galaxymc.us/community", text: "galaxymc.us" }), "."))));
}

async function signOut() {
  try { await postJson("/api/auth/logout", {}); } catch { /* ignore */ }
  location.hash = ""; location.reload();
}

function navItems() {
  const items = TABS.map(([k, ic, l, g]) => [k, ic, l, g]);
  if (runs) items.push(["manage", "manage", "Manage", "Banks"]);
  return items;
}
// pages that aren't in the menu, and the menu item they belong to
const SUBPAGES = { getcard: "card" };
const PHONE_TABS = ["home", "card", "loans", "business"];
const known = (k) => navItems().some(([x]) => x === k) || k in SUBPAGES;

function shell() {
  const side = h("nav", { class: "gb-side", "aria-label": "Galaxy Bank" },
    logoLink(),
    h("div", { class: "gb-links" }, ...[...new Set(navItems().map((x) => x[3]))].map((g) => h("div", { class: "gb-group" }, h("span", { class: "gb-group-name", text: g }),
      ...navItems().filter((x) => x[3] === g).map(([k, ic, l]) => h("a", { class: "gb-link", href: `#/${k}`, "data-r": k }, icon(ic, 19), h("span", { text: l })))))),
    h("div", { class: "gb-me" },
      h("div", { class: "gb-me-who" }, h("span", { class: "gb-avatar", text: (me.username || "?").slice(0, 1).toUpperCase() }), h("span", {}, h("b", { text: me.username }), h("small", { text: "Signed in" }))),
      h("a", { class: "gb-sidebtn", href: "https://galaxymc.us/community#bank" }, icon("external", 16), h("span", { text: "Open galaxymc.us" })),
      h("button", { type: "button", class: "gb-sidebtn", onclick: signOut }, icon("logout", 16), h("span", { text: "Sign out" }))));
  // phones: the four main pages in the tab bar, the rest under More
  const more = navItems().filter(([k]) => !PHONE_TABS.includes(k));
  const sheet = h("div", { class: "gb-sheet", hidden: true, onclick: (e) => { if (e.target === sheet || e.target.closest("a")) sheet.hidden = true; } },
    h("div", { class: "gb-sheet-card", role: "dialog", "aria-label": "More" },
      ...more.map(([k, ic, l]) => h("a", { class: "gb-link", href: `#/${k}`, "data-r": k }, icon(ic, 19), h("span", { text: l }))),
      h("a", { class: "gb-link", href: "https://galaxymc.us/community#bank" }, icon("external", 19), h("span", { text: "Open galaxymc.us" })),
      h("button", { type: "button", class: "gb-link", onclick: signOut }, icon("logout", 19), h("span", { text: `Sign out (${me.username})` }))));
  const tabs = h("nav", { class: "gb-tabs", "aria-label": "Galaxy Bank" },
    ...navItems().filter(([k]) => PHONE_TABS.includes(k)).map(([k, ic, l]) => h("a", { class: "gb-tab", href: `#/${k}`, "data-r": k }, icon(ic, 21), h("span", { text: l }))),
    h("button", { type: "button", class: "gb-tab", "data-more": "1", onclick: () => { sheet.hidden = !sheet.hidden; } }, icon("settings", 21), h("span", { text: "More" })));
  const head = h("header", { class: "gb-head" }, h("div", {}, h("h1", { id: "gb-title" }), h("p", { id: "gb-sub" })),
    h("span"));
  const body = h("div", { class: "gb-body" });
  const main = h("main", { class: "gb-main", id: "main" }, head, body);
  app.replaceChildren(h("div", { class: "gb-shell" }, side, main, tabs, sheet));
  bank = mountBank(body, { toast, bare: true, tab: current, onTab: (k) => { if (k !== current) { current = k; if (location.hash !== `#/${k}`) history.replaceState(null, "", `#/${k}`); } mark(); } });
  mark();
}

function mark() {
  const [t, s] = TITLES[current] || TITLES.home;
  document.getElementById("gb-title").textContent = t;
  document.getElementById("gb-sub").textContent = s;
  document.title = `${t} · Galaxy Bank`;
  const on = SUBPAGES[current] || current;
  document.querySelectorAll("[data-r]").forEach((a) => a.setAttribute("aria-current", a.dataset.r === on ? "page" : "false"));
  document.querySelector("[data-more]")?.setAttribute("aria-current", PHONE_TABS.includes(on) ? "false" : "page");
}

// the public budget moved to the Government app: old links still work
const GOV_BUDGET = `${location.hostname.startsWith("bank.") ? "https://gov.galaxymc.us/" : "/gov"}#/budget`;
const moved = () => { if (!/^#\/budget\b/.test(location.hash)) return false; location.replace(GOV_BUDGET); return true; };
function route() {
  if (moved()) return;
  const k = (/^#\/(\w+)/.exec(location.hash) || [])[1] || "home";
  const valid = known(k) ? k : "home";
  if (valid === current && bank) return mark();
  current = valid;
  if (bank) bank.show(valid);
  mark();
}

async function boot() {
  if (moved()) return;
  // Coming back from Galaxy ID: swap the one-time code in the address for this app's own sign-in
  const back = /^#\/id\/([\w-]{20,100})$/.exec(location.hash);
  if (back) {
    history.replaceState(null, "", location.pathname + location.search + "#/home");
    try { await postJson("/api/id/exchange", { code: decodeURIComponent(back[1]) }); }
    catch (e) { signIn(e.message || "Couldn't sign you in. Try again."); return; }
  }
  let info = null;
  try { info = await getJson("/api/me"); } catch { /* signed out */ }
  if (!info?.user) { signIn(); return; }
  me = info.user;
  try {
    const inst = await getJson("/api/bank/institutions");
    runs = Boolean(inst.owner) || [...(inst.banks || []), ...(inst.networks || [])].some((x) => x.runs);
  } catch { runs = false; }
  current = (/^#\/(\w+)/.exec(location.hash) || [])[1] || "home";
  if (!known(current)) current = "home";
  shell();
  window.addEventListener("hashchange", route);
}
boot();
