// A company's workspace: one place to run it. Tabs depend on your job: Founders and Co-Founders see everything,
// employees see their own job. Each tab is a feature module loaded on demand.
import { h, getJson } from "/js/dialog.js";
import { manageDialog } from "/js/company-manage.js";
import { safeMount, loadCss, logoInto } from "/biz/kit.js";

const TABS = [
  ["overview", "Overview", null],
  ["money", "Money", "money"],
  ["team", "Team", "team"],
  ["tools", "Tools", "tools"],
  ["store", "Store", "commerce"],
  ["goods", "Goods", "industry"],
  ["locations", "Locations", "industry"],
  ["licenses", "Licenses", "industry"],
  ["chat", "Chat", "social"],
  ["report", "Weekly report", "social"],
  ["brand", "Brand", "trust"],
  ["rep", "Reputation", "rep"],
  ["insights", "Insights", "insights"],
  ["invest", "Investors", "invest"],
  ["settings", "Settings", null],
  ["posts", "Posts", "linked"],
];
// the tabs that are always in view; everything else is under "More"
const MAIN = ["overview", "posts", "team", "money", "store", "insights", "settings"];

export function workspacePage(page, { id, tab = "overview", toast, biz, me }) {
  let alive = true, cleanup = null;
  const root = h("div", { class: "biz-ws" });
  page.append(root);

  async function load() {
    let list;
    try { list = await getJson("/api/stocks"); } catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load this company." })); return; }
    const c = (list.companies || []).find((x) => Number(x.id) === id);
    if (!c || !["founder", "cofounder", "employee"].includes(c.role)) {
      root.replaceChildren(h("div", { class: "biz-empty" }, h("h2", { text: "This workspace is for the team" }), h("p", { text: "Open the company page to see what it offers." }),
        h("a", { class: "btn btn-primary", href: `#/c/${id}`, text: "Open company page" })));
      return;
    }
    if (alive) draw(c);
  }

  function draw(c) {
    cleanup?.(); cleanup = null;
    const lead = ["founder", "cofounder"].includes(c.role);
    const allowed = lead ? TABS : TABS.filter(([k]) => ["overview", "team", "tools", "chat", "goods", "posts"].includes(k));
    if (!allowed.some(([k]) => k === tab)) tab = "overview";
    const ctx = { company: c, me, biz, toast, reload: load, openSettings: () => manageDialog({ id, toast, onChange: load }) };
    const body = h("div", { class: "biz-ws-body" });
    root.replaceChildren(
      h("div", { class: "biz-ws-head" },
        h("a", { class: "bp-back", href: "#/companies" }, "← Companies"),
        h("div", { class: "biz-ws-title" }, logoInto(h("span", { class: "biz-ws-emoji" }), c, c.emoji || "🏢"),
          h("div", {}, h("h2", { text: c.name }), h("small", { text: `${c.ticker} · ${c.role === "founder" ? "Founder" : c.role === "cofounder" ? "Co-Founder" : "Employee"}${c.tier ? ` · ${c.tier}` : ""}` }))),
        h("a", { class: "btn btn-secondary", href: `#/c/${id}`, text: "Public page" })),
      h("nav", { class: "biz-subtabs", role: "tablist", "aria-label": "Workspace" }, ...allowed.filter(([k]) => MAIN.includes(k) || k === tab).map(([k, l]) =>
        h("a", { class: "biz-subtab", href: `#/m/${id}/${k}`, role: "tab", "aria-selected": String(k === tab), text: l })),
        allowed.some(([k]) => !MAIN.includes(k) && k !== tab) ? h("select", { class: "input biz-subtab-more", "aria-label": "More tools", onchange: (e) => { if (e.target.value) location.hash = `#/m/${id}/${e.target.value}`; } },
          h("option", { value: "", text: "More tools…" }), ...allowed.filter(([k]) => !MAIN.includes(k) && k !== tab).map(([k, l]) => h("option", { value: k, text: l }))) : null),
      body);
    const todo = c.todo;
    if (tab === "overview") overview(body, c, ctx, todo);
    else if (tab === "settings") settings(body, ctx);
    else if (tab === "posts") { loadCss("linked"); import("/biz/linked.js").then((m) => { cleanup = m.mountCompanyPosts(body, { companyId: id, canPost: lead, toast }); }).catch(() => body.append(h("p", { class: "biz-soft", text: "Posts couldn't load." }))); }
    else {
      const [, , mod] = TABS.find(([k]) => k === tab);
      const fn = { money: "mountMoney", team: "mountTeam", rep: "mountReputation", insights: "mountCompanyInsights", invest: "mountInvest", tools: "mountTools", store: "mountCommerceAdmin", goods: "mountGoods", locations: "mountLocations", licenses: "mountLicenses", brand: "mountBrandKit", chat: "mountTeamChat", report: "mountWeeklyReport" }[tab];
      loadCss(mod);
      safeMount(body, mod, fn, ctx).then((stop) => { cleanup = stop; });
    }
  }

  function overview(body, c, ctx, todo) {
    const items = [];
    if (todo?.applications) items.push([`${todo.applications} new job ${todo.applications === 1 ? "application" : "applications"}`, `#/m/${id}/team`]);
    if (todo?.payday) items.push(["Payday is ready", `#/m/${id}/team`]);
    body.append(
      h("div", { class: "biz-kpis" },
        kpi("Share price", `$${(c.price / 100).toFixed(2)}`, `${c.change24 >= 0 ? "+" : ""}${(c.change24 * 100).toFixed(1)}% today`),
        kpi("Market cap", `$${Math.round(c.marketCap / 100).toLocaleString()}`, c.industry || ""),
        kpi("Plan", c.tier || "BIZ", "from the founder's plan")),
      items.length ? h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Needs you" })),
        h("div", { class: "biz-list" }, ...items.map(([t, href]) => h("a", { class: "biz-row", href }, h("b", { text: t }), h("span", { text: "Open" }))))) : h("p", { class: "biz-soft", text: "Nothing needs you right now." }),
      h("div", { class: "biz-actions" },
        ["founder", "cofounder"].includes(c.role) ? h("button", { type: "button", class: "btn btn-primary", text: "Storefront, products and news", onclick: ctx.openSettings }) : null,
        ["founder", "cofounder"].includes(c.role) ? h("a", { class: "btn btn-secondary", href: `#/m/${id}/money`, text: "Open Money" }) : null));
    const slot = h("div", {});
    body.append(slot);
    const toolsBox = h("div", {}); body.append(toolsBox); loadCss("tools"); safeMount(toolsBox, "tools", "mountToolsSummary", ctx);
    if (["founder", "cofounder"].includes(c.role)) { loadCss("money"); safeMount(slot, "money", "mountOrdersInbox", ctx).then((s) => { cleanup = s; }); }
  }

  function settings(body, ctx) {
    body.append(h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Settings" })),
      h("p", { class: "text-2", text: "Name, public or private, industry, invites, storefront, products, news and closing the company." }),
      h("button", { type: "button", class: "btn btn-primary", text: "Open settings", onclick: ctx.openSettings })));
  }

  const kpi = (l, v, s) => h("div", { class: "biz-kpi" }, h("span", { text: l }), h("b", { text: v }), h("small", { text: s }));

  load();
  return () => { alive = false; cleanup?.(); };
}
