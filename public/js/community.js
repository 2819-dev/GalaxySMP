import { toast, config, inviteRef } from "/js/site.js";
import { startChat, stopChat, clearDrafts } from "/js/chat.js";
import "/js/mod.js";
import "/js/chat-polls.js";
import "/js/chat-pictures.js";
import "/js/chat-commands.js";
import "/js/chat-threads.js";
import "/js/chat-voice.js";
import "/js/chat-engage.js";
import "/js/staff-todo.js";  // the to-do list in #Ideas & To-Do (staff)
import "/js/chat-more.js";   // keep last: its "..." button is the last one on a message
import { maybeAskForNotifications, refreshSubscription, openPreferences } from "/js/notify.js";

const $ = (id) => document.getElementById(id);
const views = ["loading", "auth", "code", "chat"];
function show(name) {
  for (const v of views) $("view-" + v).hidden = v !== name;
  $("auth-wrap").hidden = name === "chat";
  document.body.classList.toggle("app-mode", name === "chat");
  window.scrollTo(0, 0);
}

async function api(path, body) {
  const res = await fetch(path, body === undefined
    ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// ---------- Signed in: open the chat ----------
async function showChat() {
  show("chat");
  try {
    await startChat({ onSignedOut: () => show("auth") });
    refreshSubscription();
    setTimeout(maybeAskForNotifications, 2500);
  } catch (e) {
    show("auth");
    toast(e.message || "Couldn't open the chat. Please try again.");
  }
}

$("notify-prefs").addEventListener("click", () => openPreferences());

$("sign-out").addEventListener("click", async () => {
  stopChat();
  clearDrafts();   // unsent messages are not left behind on a shared computer
  const r = await api("/api/auth/logout", {}).catch(() => ({}));
  if (r?.backToOwner) { location.href = r.url; return; }  // acting as a member: back to the owner's account
  show("auth");
});

// ---------- Create account / sign in toggles ----------
let mode = "signup";
const platform = "bedrock";

document.querySelectorAll("[data-mode]").forEach((b) =>
  b.addEventListener("click", () => {
    mode = b.dataset.mode;
    document.querySelectorAll("[data-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("form-signup").hidden = mode !== "signup";
    $("form-signin").hidden = mode !== "signin";
    $("form-2fa").hidden = true;
  })
);

function busy(form, on) {
  form.querySelector('button[type="submit"]').disabled = on;
}

// ---------- Create account ----------
$("form-signup").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $("su-error");
  err.textContent = "";
  const username = $("su-name").value.trim();
  const password = $("su-pass").value;
  if (!username) return (err.textContent = "Please enter your Minecraft username.");
  if (password.length < 8) return (err.textContent = "Passwords must be at least 8 characters.");
  if (password !== $("su-pass2").value) return (err.textContent = "The passwords do not match.");
  busy(form, true);
  try {
    const data = await api("/api/auth/link/start", { username, password, platform, ref: inviteRef() });
    form.reset();
    startWaiting(data);
  } catch (ex) {
    err.textContent = ex.message;
  } finally {
    busy(form, false);
  }
});

// ---------- Sign in ----------
$("form-signin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $("si-error");
  err.textContent = "";
  busy(form, true);
  try {
    const r = await api("/api/auth/login", { username: $("si-name").value.trim(), password: $("si-pass").value });
    if (r?.twoStep) {  // two-step sign-in: ask for the code next
      twoStepChallenge = r.challenge;
      form.hidden = true;
      $("form-2fa").hidden = false;
      $("tf-code").focus();
      return;
    }
    form.reset();
    await loadMe();
  } catch (ex) {
    err.textContent = ex.message;
  } finally {
    busy(form, false);
  }
});

// ---------- Two-step sign-in code ----------
let twoStepChallenge = null;
$("form-2fa").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $("tf-error");
  err.textContent = "";
  busy(form, true);
  try {
    await api("/api/auth/login/2fa", { challenge: twoStepChallenge, code: $("tf-code").value.trim() });
    form.reset();
    form.hidden = true;
    $("form-signin").reset();
    await loadMe();
  } catch (ex) {
    err.textContent = ex.message;
    if (/password again/.test(ex.message)) setTimeout(() => $("tf-back").click(), 1500);
  } finally {
    busy(form, false);
  }
});
$("tf-back").addEventListener("click", () => {
  twoStepChallenge = null;
  $("form-2fa").reset();
  $("form-2fa").hidden = true;
  $("form-signin").hidden = false;
  $("si-pass").value = "";
  $("si-pass").focus();
});

// ---------- Waiting for /link ----------
let pollTimer = null;
let clockTimer = null;

function stopWaiting() {
  clearTimeout(pollTimer);
  clearInterval(clockTimer);
}

function setCodeStatus(text, cls) {
  const s = $("code-status");
  s.classList.remove("is-online", "is-offline");
  if (cls) s.classList.add(cls);
  s.querySelector("span:last-child").textContent = text;
}

function startWaiting({ code, username, expiresAt, pollToken }) {
  stopWaiting();
  const command = `/link ${code}`;
  $("code-name").textContent = username;
  $("code-command").textContent = command;
  $("code-copy").onclick = async () => {
    try { await navigator.clipboard.writeText(command); toast("Copied"); } catch { toast(command); }
  };
  setCodeStatus("Waiting for confirmation from the server");
  show("code");

  const end = new Date(expiresAt).getTime();
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    $("code-timer").textContent = left
      ? `Code expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
      : "This code has expired. Start over to generate a new one.";
  };
  tick();
  clockTimer = setInterval(tick, 1000);

  const poll = async () => {
    try {
      const data = await api("/api/auth/link/poll", { pollToken });
      if (data.status === "linked") {
        stopWaiting();
        setCodeStatus("Account linked", "is-online");
        toast("Account linked");
        return loadMe();
      }
      if (data.status === "expired") {
        stopWaiting();
        return setCodeStatus("Code expired", "is-offline");
      }
      if (data.status === "banned") {
        stopWaiting();
        return setCodeStatus("This account has been banned from the community", "is-offline");
      }
      if (data.status === "claimed") {
        stopWaiting();
        show("auth");
        return;
      }
    } catch { /* network blip: keep trying */ }
    if (document.visibilityState === "visible" || Date.now() < end) pollTimer = setTimeout(poll, 3000);
  };
  pollTimer = setTimeout(poll, 3000);
}

$("code-restart").addEventListener("click", () => {
  stopWaiting();
  show("auth");
});

// ---------- Linking from the game (Main Menu > Link Account shows a QR code to /community?game=CODE) ----------
async function gameLink() {
  const code = new URLSearchParams(location.search).get("game");
  if (!code) return false;
  history.replaceState(null, "", location.pathname);
  const { h, openDialog } = await import("/js/dialog.js");
  let info;
  try { info = await api(`/api/link/game?code=${encodeURIComponent(code)}`); } catch (e) { toast(e.message); return false; }
  const pass = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: "At least 8 characters" });
  const pass2 = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: "Type it again" });
  const err = h("p", { class: "text-3 small", style: "color:var(--danger,#ff6b6b);margin:0" });
  return new Promise((resolve) => {
    openDialog({
      title: `Finish linking ${info.name}`,
      body: h("div", { class: "stack", style: "gap:10px" },
        h("p", { class: "text-2", style: "margin:0", text: `Pick a password for your GalaxySMP account. Your username is ${info.name}, the same as in Minecraft.` }),
        h("label", { class: "small text-3" }, "Password", pass), h("label", { class: "small text-3" }, "Password again", pass2), err),
      actions: [{ label: "Cancel", onClick: () => resolve(false) }, {
        label: "Create my account", kind: "primary",
        onClick: async () => {
          err.textContent = "";
          if (pass.value.length < 8) { err.textContent = "Passwords must be at least 8 characters."; return false; }
          if (pass.value !== pass2.value) { err.textContent = "The passwords do not match."; return false; }
          try {
            await api("/api/link/game", { code, password: pass.value });
            toast("Your account is linked. Welcome to GalaxySMP!");
            resolve(true);
          } catch (e) { err.textContent = e.message; return false; }
        },
      }],
    });
  });
}

// ---------- Start ----------
async function loadMe() {
  try {
    const { user } = await api("/api/me");
    if (user) await showChat();
    else show("auth");
  } catch {
    show("auth");
  }
}

loadMe();
gameLink().then((ok) => { if (ok) location.reload(); }).catch(() => {});

// On a Realm there's no plugin to confirm /link codes, so sign-up waits for our own server.
if (config.hosting === "realm") {
  const form = $("form-signup");
  form.replaceChildren();
  const p = document.createElement("p");
  p.className = "text-2";
  p.style.margin = "0";
  p.textContent = "New accounts open when GalaxySMP moves from Minecraft Realms to our own server. Accounts are confirmed with an in-game command, which Realms don't support. Check back soon!";
  form.append(p);
}
