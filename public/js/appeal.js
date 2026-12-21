// Ban appeal: send an appeal without signing in, then follow it with a private link.
// This browser remembers the appeals it sent (their private tokens), so "Your appeals" lists them
// without the link. While an appeal is open, the player can add details and answer staff questions.
import { toast } from "/js/site.js";

const $ = (id) => document.getElementById(id);
const STATUS = { open: ["Waiting for staff", "planned"], accepted: ["Accepted", "done"], declined: ["Declined", "declined"] };
const WHICH = { game: "Minecraft server ban", website: "Community ban", both: "Minecraft server and community ban" };
const KEY = "gsmp-appeals";
const fmt = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function saved() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 20) : []; } catch { return []; }
}
function remember(token) {
  try { localStorage.setItem(KEY, JSON.stringify([token, ...saved().filter((t) => t !== token)].slice(0, 20))); } catch { /* private mode */ }
}

// "Your appeals": every appeal this browser sent, newest first
async function showMine() {
  const box = $("ap-mine-box");
  const tokens = saved();
  if (!tokens.length) { box.hidden = true; return; }
  let d;
  try {
    d = await fetch("/api/appeals/summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tokens }) }).then((r) => r.json());
  } catch { return; }
  if (!d.ok || !d.appeals.length) { box.hidden = true; return; }
  const list = el("div", "ap-mine");
  for (const a of d.appeals) {
    const [label, cls] = STATUS[a.status];
    const link = el("a");
    link.href = `/appeal?t=${encodeURIComponent(a.token)}`;
    const left = el("span");
    left.append(el("b", null, a.gamertag), el("small", null, `${WHICH[a.which]} · sent ${fmt(a.createdAt)}`));
    const right = el("span");
    if (a.status === "open" && a.staffMessageAt) right.append(el("span", "ap-new", "Staff asked you something"), " ");
    right.append(el("span", `sg-status ${cls}`, label));
    link.append(left, right);
    list.append(link);
  }
  box.replaceChildren(el("h2", "ap-h", "Your appeals"), list);
  box.hidden = false;
}

async function showStatus(token) {
  const box = $("ap-status");
  $("ap-form-box").hidden = true;
  $("ap-mine-box").hidden = true;
  box.hidden = false;
  box.replaceChildren(el("p", "text-3", "Loading your appeal…"));
  let d;
  try { d = await fetch(`/api/appeals/${encodeURIComponent(token)}`).then((r) => r.json()); } catch { d = { ok: false }; }
  if (!d.ok) { box.replaceChildren(el("p", null, d.error || "We couldn't find that appeal. Check the link.")); return; }
  remember(token);
  const a = d.appeal;
  const [label, cls] = STATUS[a.status];
  const link = `${location.origin}/appeal?t=${token}`;
  const copy = el("button", "btn btn-secondary btn-sm", "Copy link");
  copy.type = "button";
  copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(link); toast("Link copied."); } catch { /* not allowed */ } });
  const head = el("div", "ap-head");
  head.append(el("b", null, a.gamertag), el("span", `sg-status ${cls}`, label));
  const parts = [head, el("p", "text-3 small", `${WHICH[a.which]} · sent ${fmt(a.createdAt)}`), el("h2", "ap-h", "Your appeal"), el("p", "ap-msg", a.message)];
  if (a.messages.length) {
    const thread = el("div", "ap-thread");
    for (const m of a.messages) {
      const n = el("div", `ap-note${m.fromStaff ? " staff" : ""}`);
      n.append(el("div", "ap-note-head", `${m.fromStaff ? "Staff" : "You"} · ${fmt(m.at)}`), el("p", null, m.body));
      thread.append(n);
    }
    parts.push(thread);
  }
  if (a.canAdd) parts.push(addForm(token, a.messages.some((m) => m.fromStaff)));
  if (a.reply) {
    const r = el("div", `sg-reply ${a.status === "accepted" ? "done" : "declined"}`);
    r.append(el("div", "sg-reply-head", "Staff answer"), el("p", null, a.reply));
    parts.push(r);
    if (a.status === "accepted") parts.push(el("p", "text-2", "Your ban has been lifted. Welcome back, and please follow the rules."));
  } else {
    const keep = el("div", "note small");
    keep.append(el("p", null, "This browser remembers your appeal. Save this page's link too, so you can check for an answer on another device."), copy);
    parts.push(keep);
  }
  const back = el("a", "btn btn-ghost btn-sm", "All your appeals");
  back.href = "/appeal";
  back.style.marginTop = "12px";
  parts.push(back);
  box.replaceChildren(...parts);
}

// Add details (or answer a staff question) while the appeal is open
function addForm(token, staffAsked) {
  const form = el("form", "form");
  form.noValidate = true;
  const label = el("label", "field-label", staffAsked ? "Answer staff or add details" : "Add more details");
  label.htmlFor = "ap-more";
  const text = el("textarea", "input");
  text.id = "ap-more";
  text.rows = 3;
  text.maxLength = 1000;
  const err = el("p", "form-error");
  err.setAttribute("role", "alert");
  const btn = el("button", "btn btn-secondary btn-sm", "Send");
  btn.type = "submit";
  const field = el("div", "field");
  field.append(label, text);
  form.append(field, err, btn);
  form.style.margin = "0 0 14px";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    try {
      const res = await fetch(`/api/appeals/${encodeURIComponent(token)}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text.value }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || "That couldn't be sent. Please try again.");
      toast("Added to your appeal.");
      showStatus(token);
    } catch (x) {
      err.textContent = x.message;
      btn.disabled = false;
    }
  });
  return form;
}

const token = new URLSearchParams(location.search).get("t");
if (token) showStatus(token);
else showMine();

$("ap-message").addEventListener("input", () => { $("ap-count").textContent = String($("ap-message").value.length); });
$("ap-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("ap-error").textContent = "";
  const btn = $("ap-send");
  btn.disabled = true;
  try {
    const res = await fetch("/api/appeals", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gamertag: $("ap-gamertag").value, message: $("ap-message").value }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.ok) throw new Error(d.error || "Your appeal couldn't be sent. Please try again.");
    remember(d.token);
    history.replaceState(null, "", `/appeal?t=${d.token}`);
    showStatus(d.token);
  } catch (err) {
    $("ap-error").textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});
