// /partner: apply to partner with GalaxySMP or to run a Network Server, then chat with our staff.
// No account needed. You can send more than one application (another server, or both a Partner and a Network Server).
// The private token of each application is kept in this browser (and in a link you can save).
// Everything the owner writes shows up here as just "Staff".
import { toast } from "/js/site.js";
import { h, field } from "/js/dialog.js";
import { renderThread, composer } from "/js/jr-chat.js";

const OLD_KEY = "gx_partner_request";    // before: one application per browser (still read, so nobody loses theirs)
const KEY = "gx_partner_requests";       // now: a list
const MAX_LIST = 20;
const TOKEN_RE = /^[A-Za-z0-9_-]{24,48}$/;
const box = document.getElementById("pt-box");
const intro = document.getElementById("pt-intro");
const STATUS = { open: ["Waiting for an answer", "planned"], accepted: ["Accepted", "done"], declined: ["Closed", "declined"] };
const KINDS = { partner: "Partner", network: "Network Server" };
const INTRO_FORM = "Tell us about your server or community. You'll get a private chat with our staff, no account needed.";

// The applications this browser knows about, newest first. If the browser won't store anything (private mode),
// the list still works until the page is closed, and each private link keeps working.
const store = {
  list: null,
  all() {
    if (this.list) return this.list;
    let list = [];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
      if (Array.isArray(saved)) list = saved;
      const old = localStorage.getItem(OLD_KEY);
      if (old) { list.push(old); localStorage.removeItem(OLD_KEY); }
    } catch { /* nothing stored */ }
    this.list = [...new Set(list.filter((t) => typeof t === "string" && TOKEN_RE.test(t)))].slice(0, MAX_LIST);
    this.write();
    return this.list;
  },
  write() { try { localStorage.setItem(KEY, JSON.stringify(this.list)); } catch { /* private mode */ } },
  add(token) { this.all(); this.list = [token, ...this.list.filter((t) => t !== token)].slice(0, MAX_LIST); this.write(); },
  remove(tokens) { this.all(); this.list = this.list.filter((t) => !tokens.includes(t)); this.write(); },
};

async function api(path, body) {
  const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.ok) throw Object.assign(new Error(d.error || "Something went wrong. Please try again."), { status: res.status });
  return d;
}

let kind = new URLSearchParams(location.search).get("type") === "network" ? "network" : "partner";
let timer = null;
let reload = null;      // refreshes whatever chat is open
const stopChat = () => { clearInterval(timer); timer = null; reload = null; };
const setUrl = (token) => history.replaceState(null, "", token ? `/partner?r=${token}#apply` : "/partner#apply");

// ---------- the form ----------
function showForm(preset) {
  stopChat();
  setUrl(null);
  if (preset) kind = preset;
  intro.textContent = INTRO_FORM;
  const seg = h("div", { class: "seg", role: "group", "aria-label": "I want to" },
    ...Object.entries(KINDS).map(([k, label]) => h("button", { type: "button", "aria-pressed": String(k === kind), text: label, onclick: () => { kind = k; refresh(); } })));
  const name = h("input", { class: "input", id: "pt-name", maxlength: 40, autocomplete: "organization", placeholder: "e.g. Retro Realm" });
  const contact = h("input", { class: "input", id: "pt-contact", maxlength: 40, autocomplete: "name", placeholder: "Your name" });
  const about = h("textarea", { class: "input", id: "pt-about", rows: 4, maxlength: 400 });
  const link = h("input", { class: "input", id: "pt-link", maxlength: 200, type: "url", inputmode: "url", placeholder: "https://" });
  const msg = h("textarea", { class: "input", id: "pt-message", rows: 3, maxlength: 500, placeholder: "Optional" });
  const send = h("button", { class: "btn btn-primary", type: "submit" });
  const aboutField = h("div", {});
  const form = h("form", { class: "form pt-form", style: "max-width:560px" },
    field("I want to", seg),
    field("Server or community name", name),
    field("Your name", contact, "Who should we talk to?"),
    aboutField,
    field("Website or Discord (optional)", link, "A link that starts with https://"),
    field("Anything else? (optional)", msg),
    h("div", {}, send));
  function refresh() {
    seg.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(Object.keys(KINDS)[i] === kind)));
    aboutField.replaceChildren(field(kind === "network" ? "What's your server about?" : "What's your community about?", about,
      kind === "network" ? "Tell us the theme, like retro games, survival or roleplay. We use it to design your network logo." : "A sentence or two is plenty."));
    about.placeholder = kind === "network" ? "e.g. A retro games server with arcade minigames and pixel-art builds." : "e.g. A friendly Discord community for Minecraft builders.";
    send.textContent = kind === "network" ? "Apply for a Network Server" : "Apply as a partner";
  }
  refresh();
  // if you've applied before, the previous applications are one click away; a second application never replaces the first
  const earlier = store.all().length
    ? [h("div", { class: "pt-bar" }, h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "← Your applications", onclick: () => showList() }))]
    : [];
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      const d = await api("/api/partner-requests", { kind, name: name.value, contact: contact.value, about: about.value, link: link.value.trim() || undefined, message: msg.value.trim() || undefined });
      store.add(d.token);
      openChat(d.token);
    } catch (err) { toast(err.message); } finally { send.disabled = false; }
  });
  box.replaceChildren(...earlier, form);
}

// ---------- your applications ----------
async function showList() {
  stopChat();
  setUrl(null);
  const tokens = store.all();
  if (!tokens.length) return showForm();
  intro.textContent = "Here are the applications you've sent from this browser. Open one to read our answer or write to us.";
  box.replaceChildren(h("p", { class: "text-3", text: "Loading your applications..." }));
  let data = null;
  try { data = await api("/api/partner-requests/summary", { tokens }); } catch (e) {
    box.replaceChildren(h("p", { class: "text-2", text: e.message }), h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Try again", onclick: () => showList() }));
    return;
  }
  if (data.missing?.length) store.remove(data.missing);       // deleted on our side: forget them
  const apps = [...data.requests].sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  if (!apps.length) return showForm();
  const rows = apps.map((r) => {
    const [label, cls] = STATUS[r.status] || STATUS.open;
    return h("li", {}, h("button", { class: "pt-app", type: "button", onclick: () => openChat(r.token), "aria-label": `${r.name}, ${r.kindName}, ${label}${r.newReply ? ", new reply" : ""}` },
      h("b", { text: r.name }),
      h("span", { class: "text-3 small", text: r.kindName }),
      r.newReply ? h("span", { class: "pt-new", text: "New reply" }) : null,
      h("span", { class: `sg-status ${cls}`, text: label })));
  });
  box.replaceChildren(
    h("ul", { class: "pt-apps" }, ...rows),
    h("div", { class: "pt-bar" }, h("button", { class: "btn btn-primary", type: "button", text: "Start another application", onclick: () => showForm() })));
}

// ---------- one application: the private chat ----------
async function openChat(token) {
  stopChat();
  store.add(token);
  setUrl(token);
  intro.textContent = "Our staff will answer you here. Save the private link below to come back from another device.";
  const log = h("div", { class: "dm-log jr-log", "aria-live": "polite" });
  const head = h("div", { class: "jr-head" });
  const link = `${location.origin}/partner?r=${token}`;
  const bar = h("div", { class: "pt-bar" },
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "← Your applications", onclick: () => showList() }),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Start another application", onclick: () => showForm() }));
  const save = h("p", { class: "text-3 small", style: "margin:10px 0 0" }, "Save this private link: ",
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Copy link", onclick: async () => { try { await navigator.clipboard.writeText(link); toast("Link copied."); } catch { prompt("Your private link:", link); } } }));
  let data = null;
  const form = composer(async (text) => { await api(`/api/partner-requests/${token}/messages`, { body: text }); await load(); }, "Message our staff");
  box.replaceChildren(bar, head, h("div", { class: "jr-chat" }, log, form), save);

  async function load() {
    try { data = await api(`/api/partner-requests/${token}`); } catch (e) {
      if (e.status === 404) {
        store.remove([token]); stopChat();
        box.replaceChildren(h("p", { class: "text-2", text: "That application couldn't be found." }),
          h("button", { class: "btn btn-primary", type: "button", text: store.all().length ? "Back to your applications" : "Start a new application", onclick: () => (store.all().length ? showList() : showForm()) }));
      }
      return;
    }
    const r = data.request;
    const [label, cls] = STATUS[r.status];
    head.replaceChildren(h("b", { text: r.name }), h("span", { class: "text-3 small", text: r.kindName }), h("span", { class: `sg-status ${cls}`, text: label }));
    form.hidden = r.status === "declined";
    renderThread(log, data.messages, false, { ownerName: "Staff", otherName: "You" });
  }
  reload = load;
  await load();
  if (reload !== load) return;      // you moved to another screen while it was loading
  timer = setInterval(() => { if (!document.hidden) load(); }, 8000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && reload) reload(); });

// the two big buttons at the top: pick that option and go to the form (your earlier applications stay in your list)
document.querySelectorAll("[data-apply]").forEach((b) => b.addEventListener("click", () => {
  showForm(b.dataset.apply);
  document.getElementById("apply")?.scrollIntoView({ behavior: "smooth" });
}));

// a private link opens that application (and adds it to this browser's list); otherwise show what you've sent so far
const fromLink = new URLSearchParams(location.search).get("r");
if (fromLink && TOKEN_RE.test(fromLink)) openChat(fromLink);
else if (store.all().length) showList();
else showForm();

// the servers on the network (name and a short description), only when there are any
(async () => {
  try {
    const res = await fetch("/api/network-servers");
    const d = await res.json();
    if (!d.ok || !d.servers.length) return;
    document.getElementById("on-network-list").replaceChildren(...d.servers.map((s) => h("article", { class: "panel" }, h("h3", { style: "margin:0 0 6px", text: s.name }), h("p", { class: "text-2", style: "margin:0", text: s.description }))));
    document.getElementById("on-network").hidden = false;
  } catch { /* the list is optional */ }
})();
