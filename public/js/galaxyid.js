// Galaxy ID: checks whether you're already signed in on galaxymc.us and, if so, signs you in to the Galaxy Business app
// (or Galaxy Bank with ?to=bank, the Government app with ?to=gov)
// straight away (a one-time code, no password). Nothing to type or confirm.
import { h, getJson, postJson } from "/js/dialog.js";

const app = document.getElementById("app");
const onMain = /(^|\.)galaxymc\.us$/.test(location.hostname);
const APPS = { bank: "Galaxy Bank", gov: "Galaxy Government", biz: "Galaxy Business" };
const TO = new URLSearchParams(location.search).get("to"), KEY = Object.hasOwn(APPS, TO || "") ? TO : "biz";
const BIZ = onMain ? `https://${KEY}.galaxymc.us/` : `/${KEY}/`;
const APP = APPS[KEY];

function card(...kids) {
  app.replaceChildren(h("div", { class: "biz-auth" }, h("div", { class: "biz-auth-card" },
    h("img", { class: "biz-logo", src: `/${KEY}/icon-192.png`, alt: "", width: 44, height: 44 }),
    h("h1", { text: "Galaxy ID" }), ...kids.filter(Boolean))));
}

(async () => {
  card(h("p", { text: "Signing you in…" }));
  let me = null;
  try { me = await getJson("/api/me"); } catch { /* signed out */ }
  if (!me?.user) {
    card(h("p", { text: `You're not signed in on galaxymc.us yet. Sign in there once, then open ${APP} again and you're in.` }),
      h("a", { class: "btn btn-primary", href: "/community", text: "Sign in on galaxymc.us" }),
      h("a", { class: "btn btn-secondary", href: BIZ, text: `Back to ${APP}` }));
    return;
  }
  try {
    if (!onMain) { location.replace(BIZ); return; }
    const r = await postJson("/api/id/grant", {});
    location.replace(`${BIZ}#/id/${encodeURIComponent(r.code)}`);
  } catch (e) {
    card(h("p", { class: "form-error", role: "alert", text: e.message || "Couldn't sign you in." }), h("a", { class: "btn btn-secondary", href: BIZ, text: `Back to ${APP}` }));
  }
})();
