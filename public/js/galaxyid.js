// Galaxy ID: the one sign-in for GalaxySMP. It opens from the Galaxy Business app (/id?to=biz), confirms who you are
// on galaxymc.us, and sends you back with a one-time code. The app never sees your password.
import { h, getJson, postJson, field } from "/js/dialog.js";

const app = document.getElementById("app");
const onMain = /(^|\.)galaxymc\.us$/.test(location.hostname);
const BIZ = onMain ? "https://biz.galaxymc.us/" : "/biz/";

function card(...kids) {
  app.replaceChildren(h("div", { class: "biz-auth" }, h("div", { class: "biz-auth-card" },
    h("img", { class: "biz-logo", src: "/biz/icon-192.png", alt: "", width: 44, height: 44 }),
    h("h1", { text: "Galaxy ID" }), ...kids.filter(Boolean))));
}

async function finish() {
  if (!onMain) { location.replace(BIZ); return; }
  const r = await postJson("/api/id/grant", {});
  location.replace(`${BIZ}#/id/${encodeURIComponent(r.code)}`);
}

function confirmCard(user) {
  const err = h("p", { class: "form-error", role: "alert" });
  const go = h("button", { type: "button", class: "btn btn-primary", text: "Continue to Galaxy Business", onclick: async () => {
    go.disabled = true; err.textContent = "";
    try { await finish(); } catch (e) { err.textContent = e.message || "Couldn't continue."; go.disabled = false; }
  } });
  const other = h("button", { type: "button", class: "btn btn-secondary", text: "Use a different account", onclick: async () => {
    try { await postJson("/api/auth/logout", {}); } catch { /* ignore */ }
    signInCard();
  } });
  card(h("p", {}, "Continue to Galaxy Business as ", h("b", { text: user.username }), "?"), err, go, other,
    h("p", { class: "text-3 small", text: "Galaxy Business only gets a one-time sign-in. It never sees your password." }));
}

function signInCard(msg = "") {
  const user = h("input", { class: "input", autocomplete: "username", placeholder: "Minecraft username", "aria-label": "Username", autocapitalize: "off" });
  const pass = h("input", { class: "input", type: "password", autocomplete: "current-password", placeholder: "Password", "aria-label": "Password" });
  const err = h("p", { class: "form-error", role: "alert", text: msg });
  let challenge = null;
  const code = h("input", { class: "input", inputmode: "numeric", autocomplete: "one-time-code", placeholder: "6-digit code", "aria-label": "Code" });
  const form = h("form", {}, field("Username", user), field("Password", pass), h("button", { type: "submit", class: "btn btn-primary", text: "Sign in with Galaxy ID" }));
  const form2 = h("form", { hidden: true }, h("p", { text: "Enter the code from your authenticator app (or a backup code)." }), field("Code", code), h("button", { type: "submit", class: "btn btn-primary", text: "Verify" }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    try {
      const r = await postJson("/api/auth/login", { username: user.value, password: pass.value });
      if (r.twoStep) { challenge = r.challenge; form.hidden = true; form2.hidden = false; code.focus(); return; }
      await finish();
    } catch (ex) { err.textContent = ex.message || "Couldn't sign in."; }
  });
  form2.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    try { await postJson("/api/auth/login/2fa", { challenge, code: code.value.trim() }); await finish(); }
    catch (ex) { err.textContent = ex.message || "That code isn't right."; }
  });
  card(h("p", { text: "Sign in once with your GalaxySMP account to use Galaxy Business." }), form, form2, err,
    h("p", { class: "text-3 small" }, "New here? Create your account on ", h("a", { href: "/community", text: "galaxymc.us" }), "."));
  user.focus();
}

(async () => {
  let me = null;
  try { me = await getJson("/api/me"); } catch { /* signed out */ }
  if (me?.user) confirmCard(me.user); else signInCard();
})();
