// A company's workspace: one place to run it. Tabs depend on your job: Founders and Co-Founders see everything,
// employees see their own job. Each tab is a feature module loaded on demand.
import { h, getJson } from "/js/dialog.js";
import { manageDialog } from "/js/company-manage.js";
import { safeMount, loadCss, logoInto } from "/biz/kit.js";

const TABS = [
  ["overview", "HQ", null],
  ["money", "Money", "money"],
  ["team", "Team", "team"],
  ["tools", "Tools", "tools"],
  ["store", "Store", "commerce"],
  ["goods", "Goods", "industry"],
  ["locations", "Locations", "industry"],
  ["licenses", "Licenses", "industry"],
  ["chat", "Chat", "social"],
  ["report", "Weekly report", "social"],
  ["brand", "Logo and brand", "logos"],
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
    if (tab === "overview") overview(body, c, ctx);
    else if (tab === "settings") settings(body, ctx);
    else if (tab === "posts") { loadCss("linked"); import("/biz/linked.js").then((m) => { cleanup = m.mountCompanyPosts(body, { companyId: id, canPost: lead, toast }); }).catch(() => body.append(h("p", { class: "biz-soft", text: "Posts couldn't load." }))); }
    else {
      const [, , mod] = TABS.find(([k]) => k === tab);
      const fn = { money: "mountMoney", team: "mountTeam", rep: "mountReputation", insights: "mountCompanyInsights", invest: "mountInvest", tools: "mountTools", store: "mountCommerceAdmin", goods: "mountGoods", locations: "mountLocations", licenses: "mountLicenses", brand: "mountBrand", chat: "mountTeamChat", report: "mountWeeklyReport" }[tab];
      loadCss(mod);
      safeMount(body, mod, fn, ctx).then((stop) => { cleanup = stop; });
    }
  }

  // the company HQ: key numbers, what needs you, a setup checklist, the team and recent activity (src/routes/bizmanage.js)
  function overview(body, c, ctx) {
    const lead = ["founder", "cofounder"].includes(c.role);
    const usd = (cents) => `$${Math.round(Number(cents || 0) / 100).toLocaleString("en-US")}`;
    const go = (tab) => `#/m/${id}/${tab}`;
    const top = h("div", { class: "biz-kpis" },
      kpi("Share price", `$${(c.price / 100).toFixed(2)}`, `${c.change24 >= 0 ? "+" : ""}${(c.change24 * 100).toFixed(1)}% today`),
      kpi("Market cap", `$${Math.round(c.marketCap / 100).toLocaleString()}`, c.industry || ""));
    const hqBox = h("div", { class: "biz-hq" }, h("p", { class: "biz-soft", text: "Loading your HQ…" }));
    body.append(top, hqBox);
    getJson(`/api/biz/manage/${id}`).then((d) => {
      if (!alive) return;
      const k = d.numbers;
      if (lead) {
        const diff = k.revenue30 - k.revenuePrev;
        top.append(
          kpi("Sales (30 days)", usd(k.revenue30), k.revenuePrev || k.revenue30 ? `${diff >= 0 ? "▲" : "▼"} ${usd(Math.abs(diff))} vs last 30 days` : "Paid invoices"),
          kpi("Owed to you", usd(k.owed), `${k.owedCount} unpaid ${k.owedCount === 1 ? "invoice" : "invoices"}`),
          kpi("Payroll", usd(k.payroll), k.autoPayroll ? "per payday · automatic" : "per payday"));
      }
      top.append(
        kpi("Team", String(k.team), k.jobs ? `${k.jobs} open ${k.jobs === 1 ? "job" : "jobs"}` : "No open jobs"),
        kpi("Followers", String(k.followers), k.stars != null ? `★ ${k.stars} from ${k.reviews} ${k.reviews === 1 ? "review" : "reviews"}` : "No reviews yet"));
      const card = (title, aside, ...kids) => h("section", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: title }), aside || null), ...kids);
      const parts = [];
      parts.push(card("Needs you", d.needs.length ? h("span", { class: "biz-hq-count", text: String(d.needs.length) }) : null,
        d.needs.length ? h("div", { class: "biz-list" }, ...d.needs.map((x) => h("a", { class: `biz-row${x.urgent ? " urgent" : ""}`, href: go(x.tab) }, h("b", { text: x.text }), h("span", { text: "Open →" }))))
          : h("p", { class: "biz-soft", text: "You're all caught up. Nothing needs you right now." })));
      if (lead) parts.push(card("Quick actions", null, h("div", { class: "biz-hq-actions" },
        ...[["👥", "Hire", "team"], ["💸", "Send an invoice", "money"], ["🛍️", "Add a product", "store"], ["✅", "Add a task", "tools"], ["📣", "Post an update", "posts"], ["🎨", "Logo maker", "brand"], ["📄", "Licenses", "licenses"], ["🏭", "Goods and factories", "goods"], ["📈", "Insights", "insights"]]
          .map(([icon, label, tab]) => h("a", { class: "biz-hq-action", href: go(tab) }, h("span", { "aria-hidden": "true", text: icon }), h("b", { text: label }))),
        h("button", { type: "button", class: "biz-hq-action", onclick: ctx.openSettings }, h("span", { "aria-hidden": "true", text: "⚙️" }), h("b", { text: "Storefront and settings" })))));
      if (d.setup && d.setup.done < d.setup.total) parts.push(card("Set up your company", h("span", { class: "biz-soft", text: `${d.setup.done} of ${d.setup.total} done` }),
        h("div", { class: "biz-hq-bar" }, h("i", { style: `width:${Math.round((d.setup.done / d.setup.total) * 100)}%` })),
        h("div", { class: "biz-list" }, ...d.setup.steps.map((s) => s.done ? h("div", { class: "biz-row done" }, h("b", { text: `✓ ${s.text}` }))
          : s.tab === "settings" ? h("button", { type: "button", class: "biz-row", onclick: ctx.openSettings }, h("b", { text: s.text }), h("span", { text: "Do it →" }))
          : h("a", { class: "biz-row", href: go(s.tab) }, h("b", { text: s.text }), h("span", { text: "Do it →" }))))));
      parts.push(card("Team", h("a", { class: "biz-soft", href: go("team"), text: lead ? "Manage team →" : "Open team →" }),
        d.team.length ? h("div", { class: "biz-hq-team" }, ...d.team.map((e) => h("a", { class: "biz-hq-person", href: `#/in/${encodeURIComponent(e.xuid)}` },
          h("span", { class: `biz-hq-face${e.online ? " online" : ""}` }, e.head ? h("img", { src: e.head, alt: "", loading: "lazy" }) : String(e.name || "?").charAt(0)),
          h("div", {}, h("b", { text: e.name }), h("small", { text: [e.title, e.wage != null && e.wage ? `${usd(e.wage)} a payday` : "", e.online ? "Online now" : ""].filter(Boolean).join(" · ") })))))
          : h("p", { class: "biz-soft", text: lead ? "No employees yet. Post a job in Team to hire your first." : "You're the only one here so far." })));
      if (d.activity.length) parts.push(card("Recent activity", null, h("div", { class: "biz-list" }, ...d.activity.map((a) => h("div", { class: "biz-row" },
        h("b", { text: `${a.actor}: ${a.action}${a.detail ? ` (${a.detail})` : ""}` }), h("span", { text: new Date(a.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) }))))));
      hqBox.replaceChildren(h("div", { class: "biz-hq-grid" }, ...parts));
    }).catch((e) => hqBox.replaceChildren(h("p", { class: "biz-soft", text: e.message || "Couldn't load your HQ." })));
    const slot = h("div", {});
    body.append(slot);
    const toolsBox = h("div", {}); body.append(toolsBox); loadCss("tools"); safeMount(toolsBox, "tools", "mountToolsSummary", ctx);
    if (lead) { loadCss("money"); safeMount(slot, "money", "mountOrdersInbox", ctx).then((s) => { cleanup = s; }); }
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
