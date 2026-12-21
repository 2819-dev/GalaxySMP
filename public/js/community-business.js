// Community > #Business: points people to the Galaxy Business app (biz.galaxymc.us), where business on GalaxySMP happens.
// In a browser it says "Business is better in the app" (Take me there). In the installed GalaxySMP app (added to the home
// screen) it says "Business needs the Biz app" (Get it), because the Biz app is a separate app you add to your home screen.
import { h } from "/js/dialog.js";
import { isInstalled } from "/js/site.js";

const BIZ = /(^|\.)galaxymc\.us$/.test(location.hostname) ? "https://biz.galaxymc.us/" : "/biz/";

export function renderBusiness(p) {
  const link = document.querySelector("link[data-cb]") || Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/community-business.css" });
  link.dataset.cb = "1"; if (!link.isConnected) document.head.append(link);
  const installed = isInstalled();
  p.append(h("div", { class: "cb-gate" },
    h("div", { class: "cb-card" },
      h("img", { class: "cb-icon", src: "/biz/icon-192.png?v=2", alt: "", width: 88, height: 88 }),
      installed
        ? h("h2", {}, "Business needs the ", h("b", { text: "Biz" }), " app.")
        : h("h2", { text: "Business is better in the app" }),
      h("p", { class: "text-3", text: installed
        ? "Posts, people, jobs and your companies live in Galaxy Business. Open it, then add it to your home screen from your browser's menu."
        : "Posts, people, jobs, the stock market and running your companies all live in Galaxy Business. Same account, nothing to set up." }),
      h("a", { class: "btn btn-primary cb-go", href: BIZ, target: "_blank", rel: "noopener", text: installed ? "Get it" : "Take me there" }))));
}
