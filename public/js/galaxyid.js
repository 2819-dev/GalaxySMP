// Galaxy ID: checks whether you're already signed in on galaxymc.us and, if so, signs you in to the Galaxy Business app
// straight away (a one-time code, no password). Nothing to type or confirm.
import { h, getJson, postJson } from "/js/dialog.js";

const app = document.getElementById("app");
const onMain = /(^|\.)galaxymc\.us$/.test(location.hostname);
const BIZ = onMain ? "https://biz.galaxymc.us/" : "/biz/";

function card(...kids) {
  app.replaceChildren(h("div", { class: "biz-auth" }, h("div", { class: "biz-auth-card" },
    h("img", { class: "biz-logo", src: "/biz/icon-192.png", alt: "", width: 44, height: 44 }),
    h("h1", { text: "Galaxy ID" }), ...kids.filter(Boolean))));
}

(async () => {
  card(h("p", { text: "Signing you in…" }));
  let me = null;
  try { me = await getJson("/api/me"); } catch { /* signed out */ }
  if (!me?.user) {
    card(h("p", { text: "You're not signed in on galaxymc.us yet. Sign in there once, then open Galaxy Business again and you're in." }),
      h("a", { class: "btn btn-primary", href: "/community", text: "Sign in on galaxymc.us" }),
      h("a", { class: "btn btn-secondary", href: BIZ, text: "Back to Galaxy Business" }));
    return;
  }
  try {
    if (!onMain) { location.replace(BIZ); return; }
    const r = await postJson("/api/id/grant", {});
    location.replace(`${BIZ}#/id/${encodeURIComponent(r.code)}`);
  } catch (e) {
    card(h("p", { class: "form-error", role: "alert", text: e.message || "Couldn't sign you in." }), h("a", { class: "btn btn-secondary", href: BIZ, text: "Back to Galaxy Business" }));
  }
})();
