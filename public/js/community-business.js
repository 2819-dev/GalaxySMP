// Community > #Business: the Galaxy Business network inside the website, the same as the Biz app (biz.galaxymc.us).
// Tabs: Feed, People, Jobs, Companies and Market (the stock market). The pages come from /biz/linked.js; any app link inside
// them (a profile, a post, a company page) opens in the Galaxy Business app in a new tab.
import { h } from "/js/dialog.js";
import { mountTabs } from "/js/community-fun.js";

const BIZ = /(^|\.)galaxymc\.us$/.test(location.hostname) ? "https://biz.galaxymc.us/" : "/biz/";

// app links ("#/in/123") inside a tab open the Biz app instead of changing the channel's address
function appLinks(el) {
  el.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href^='#/']");
    if (!a || !el.contains(a)) return;
    e.preventDefault();
    window.open(`${BIZ}${a.getAttribute("href")}`, "_blank", "noopener");
  });
  return el;
}

function page(fn) {
  return (body, helpers) => {
    const host = appLinks(h("div", { class: "cb-page" }));
    body.append(host);
    import("/biz/linked.js").then((m) => {
      const stop = m[fn](host, { toast: helpers.toast, me: helpers.me, biz: { name: helpers.me?.username }, arg: "" });
      if (typeof stop === "function") helpers.setCleanup?.(stop);
    }).catch(() => host.append(h("p", { class: "text-3", text: "This part couldn't load. Try again in a moment." })));
  };
}

export function renderBusiness(p, helpers) {
  const link = document.querySelector("link[data-cb]") || Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/community-business.css" });
  link.dataset.cb = "1"; if (!link.isConnected) document.head.append(link);
  p.append(h("div", { class: "cp-wrap cb-head" },
    h("div", {}, h("h2", { text: "Business" }), h("p", { class: "text-3", text: "The GalaxySMP professional network: posts, people, jobs and companies." })),
    h("a", { class: "btn btn-primary btn-sm", href: BIZ, target: "_blank", rel: "noopener", text: "Open the Galaxy Business app" })));
  const sub = helpers.sub || (/^#business\/(\w+)/.exec(location.hash) || [])[1] || "feed";
  mountTabs(p, helpers, [
    { key: "feed", label: "Feed", icon: "home", render: page("mountHome") },
    { key: "people", label: "People", icon: "users", render: page("mountNetwork") },
    { key: "jobs", label: "Jobs", icon: "briefcase", render: page("mountJobs") },
    { key: "companies", label: "Companies", icon: "bank", render: page("mountCompanies") },
    { key: "market", label: "Market", icon: "activity", render: (body, hp) => import("/js/stocks.js").then((m) => {
      const box = h("div", { class: "sx-app" }); body.append(box);
      hp.setCleanup?.(m.mountStocks(box, { toast: hp.toast, channel: true }));
    }) },
  ], { current: sub, hashFor: (k) => (k === "feed" ? "#business" : `#business/${k}`) });
}
