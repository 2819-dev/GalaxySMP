// A company's workspace: one place to run it. Tabs depend on your job: Founders and Co-Founders see everything,
// employees see their own job. Each tab is a feature module loaded on demand.
import { h, getJson, postJson } from "/js/dialog.js";
import { INDUSTRY_TOOLS } from "/js/industry-math.js";
import { manageDialog, mountManage } from "/js/company-manage.js";
import { safeMount, loadCss, logoInto } from "/biz/kit.js";

const TABS = [
  ["overview", "HQ", null],
  ["mall", "Mall", "mall"],
  ["builds", "Build jobs", "construction"],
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
// every tool, grouped the way you'd look for it (the "All tools" card in the HQ)
const GROUPS = [
  ["Run the business", [["mall", "Mall", "Stores, rent, applications and requests"], ["builds", "Build jobs", "Plans, stages and payments"], ["store", "Store", "Products, orders and coupons"], ["goods", "Goods", "Warehouse, factories and wholesale"], ["locations", "Locations", "Branches, franchises and mall stores you rent"], ["licenses", "Licenses and permits", "Apply, renew and see answers"]]],
  ["People", [["team", "Team", "Hiring, roles, schedule and pay"], ["chat", "Chat", "Talk with your team"], ["tools", "Tools", "Tasks, books, budgets and announcements"]]],
  ["Money", [["money", "Money", "Invoices, orders and payments"], ["invest", "Investors", "Shares and dividends"], ["report", "Weekly report", "How the week went"]]],
  ["Growth", [["posts", "Posts", "Share updates"], ["brand", "Logo and brand", "Logo maker and pictures"], ["rep", "Reputation", "Reviews and verification"], ["insights", "Insights", "Views, sales and trends"]]],
];

// "Mall management", "Restaurant management" and so on: the tools for the company's industry, locked until its license is approved.
function industryCard(ind, card, go, ctx) {
  const T = INDUSTRY_TOOLS[ind.industry], lic = ind.license, cid = Number(ctx.company.id), box = h("div", {});
  const until = lic?.until ? new Date(lic.until).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
  if (ind.open) box.append(h("div", { class: "biz-list" }, ...T.tools.map(([name, sub, tab, count]) => h("a", { class: "biz-row", href: go(tab) }, h("div", {}, h("b", { text: name }), h("small", { text: sub })), h("span", { text: count && ind.counts[count] ? String(ind.counts[count]) : "›" })))));
  else {
    loadCss("industry");
    import("/biz/industry.js").then((m) => box.append(m.licenseGate({ cid, act: async (path, body) => { const r = await postJson(path, body); ctx.toast(r.message); ctx.reload(); return r; } }, lic.kind, lic.status, true)));
  }
  return card(T.title, lic && ind.open && lic.status === "active" ? h("a", { class: "biz-soft", href: go("licenses"), text: lic.renewing ? "Renewal waiting" : `Licensed until ${until}` }) : null, box);
}

// money in and out for the last 8 weeks, as paired bars, with this week compared to last week
function trendCard(weeks, card, usd, go) {
  const max = Math.max(1, ...weeks.flatMap((w) => [w.in, w.out]));
  const now = weeks[weeks.length - 1], last = weeks[weeks.length - 2] || { in: 0, out: 0 };
  const net = now.in - now.out, diff = now.in - last.in;
  const label = (w) => new Date(`${w.week}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  const empty = weeks.every((w) => !w.in && !w.out);
  return card("Money, last 8 weeks", h("a", { class: "biz-soft", href: go("money"), text: "Profit and loss →" }),
    empty ? h("p", { class: "biz-soft", text: "Nothing yet. Paid invoices, bills, paydays and Books entries show up here week by week." }) : h("div", {},
      h("div", { class: "biz-trend-top" },
        h("div", {}, h("small", { text: "This week in" }), h("b", { text: usd(now.in) }), h("small", { class: diff >= 0 ? "up" : "down", text: `${diff >= 0 ? "▲" : "▼"} ${usd(Math.abs(diff))} vs last week` })),
        h("div", {}, h("small", { text: "This week out" }), h("b", { text: usd(now.out) }), h("small", { text: "bills, payroll and costs" })),
        h("div", {}, h("small", { text: "Net" }), h("b", { class: net >= 0 ? "up" : "down", text: `${net < 0 ? "−" : ""}${usd(Math.abs(net))}` }))),
      h("div", { class: "biz-trend", role: "img", "aria-label": weeks.map((w) => `Week of ${label(w)}: in ${usd(w.in)}, out ${usd(w.out)}`).join(". ") },
        ...weeks.map((w) => h("div", { class: "biz-trend-wk", title: `Week of ${label(w)}\nIn: ${usd(w.in)}\nOut: ${usd(w.out)}` },
          h("div", { class: "biz-trend-bars" }, h("i", { class: "in", style: `height:${Math.max(2, Math.round((w.in / max) * 100))}%` }), h("i", { class: "out", style: `height:${Math.max(2, Math.round((w.out / max) * 100))}%` })),
          h("small", { text: label(w) })))),
      h("div", { class: "biz-trend-key" }, h("span", { class: "in", text: "Money in" }), h("span", { class: "out", text: "Money out" }))));
}

// Automations: things the company does by itself (src/routes/bizmanage.js automations). Founders and Co-Founders only.
function automationsCard(cid, card, go, toast) {
  const box = h("div", { class: "biz-autos" }, h("p", { class: "biz-soft", text: "Loading…" }));
  const sw = (label, hint, on, change, disabled) => {
    const input = h("input", { type: "checkbox", role: "switch", checked: on ? "" : null, disabled: disabled ? "" : null });
    input.checked = Boolean(on);
    input.addEventListener("change", async () => {
      input.disabled = true;
      try { await change(input.checked); } catch (e) { input.checked = !input.checked; toast?.(e.message || "Couldn't save that."); }
      input.disabled = Boolean(disabled);
    });
    return h("label", { class: "biz-auto" }, h("span", {}, h("b", { text: label }), h("small", { text: hint })), input);
  };
  const link = (label, hint, href, state) => h("a", { class: "biz-auto", href }, h("span", {}, h("b", { text: label }), h("small", { text: hint })), h("em", { text: state }));
  getJson(`/api/biz/manage/${cid}/automations`).then((a) => {
    let cur = a;
    const save = async (patch) => { const r = await postJson(`/api/biz/manage/${cid}/automations`, { invoiceReminders: cur.invoiceReminders, remindDays: cur.remindDays, ...patch }); cur = { ...cur, ...r }; toast?.(r.message); };
    const days = h("select", { "aria-label": "Remind every", onchange: () => save({ remindDays: Number(days.value) }).catch((e) => toast?.(e.message)) },
      ...[1, 2, 3, 5, 7].map((d) => h("option", { value: String(d), selected: d === a.remindDays ? "" : null, text: `every ${d} ${d === 1 ? "day" : "days"}` })));
    days.value = String(a.remindDays);
    const daysRow = h("div", { class: "biz-auto-sub", hidden: !a.invoiceReminders }, h("small", { text: "Remind them" }), days, h("small", { text: "(3 reminders at most)" }));
    box.replaceChildren(
      sw("Automatic payday", a.canPayroll ? "Pay the team's wages once a day by themselves" : "Only the Founder can switch this", a.autoPayroll,
        async (on) => { const r = await postJson(`/api/stocks/${cid}/autopay`, { on }); toast?.(r.message); }, !a.canPayroll),
      sw("Invoice reminders", "Companies that haven't paid your invoice get a reminder", a.invoiceReminders,
        async (on) => { await save({ invoiceReminders: on }); daysRow.hidden = !on; }),
      daysRow,
      link("Bills that pay themselves", "Repeat bills from other companies can pay automatically", go("money"), a.autoBills ? `${a.autoBills} on` : "Set up"),
      link("Low stock alerts", "You get an alert when a product runs low", go("store"), a.stockLow ? `${a.stockLow} low now` : a.stockTracked ? "Watching" : "Set stock"));
  }).catch((e) => box.replaceChildren(h("p", { class: "biz-soft", text: e.message || "Couldn't load automations." })));
  return card("Automations", null, box);
}

// open the Tools tab on one section (Books, Announcements...): the Tools tab remembers its section per company
const toolsSection = (cid, section) => { if (section) try { localStorage.setItem(`biztools:${cid}`, section); } catch { /* private window */ } };
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;   // as entered in Team > Schedule (24 hour clock)
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Team board: announcements (acknowledge right here), who works today and your next shift. Everyone on the team sees it.
function boardCard(cid, b, card, go, lead, toast, reload) {
  const open = (section) => () => toolsSection(cid, section);
  const anns = b.announcements.map((a) => h("div", { class: `biz-ann${a.pinned ? " pinned" : ""}${a.needAck && !a.acked ? " ack" : ""}` },
    h("div", { class: "biz-ann-top" }, h("b", { text: `${a.pinned ? "📌 " : ""}${a.title}` }), h("small", { text: `${a.author} · ${new Date(a.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` })),
    a.body ? h("p", { text: a.body }) : null,
    a.needAck ? (a.acked ? h("small", { class: "biz-ann-ok", text: lead ? `✓ You acknowledged · ${a.acks} of ${a.team} have` : "✓ You acknowledged this" })
      : h("button", { type: "button", class: "btn btn-primary btn-sm", text: "Acknowledge", onclick: async (ev) => {
          ev.currentTarget.disabled = true;
          try { const r = await postJson(`/api/biz/tools/${cid}/announcements/${a.id}/ack`, {}); toast?.(r.message || "Thanks, noted."); reload(); } catch (e) { toast?.(e.message); ev.currentTarget.disabled = false; }
        } })) : (lead && a.acks ? h("small", { class: "biz-soft", text: `${a.acks} acknowledged` }) : null)));
  const today = b.today.length ? h("div", { class: "biz-shifts" }, ...b.today.map((s) => h("a", { class: `biz-shift${s.online ? " now" : ""}`, href: `#/in/${encodeURIComponent(s.xuid)}` },
      h("b", { text: s.name }), h("small", { text: `${hhmm(s.start)} to ${hhmm(s.end)}${s.online ? " · online now" : ""}` }))))
    : h("p", { class: "biz-soft", text: b.shifts ? "Nobody has a shift today." : lead ? "No shifts planned yet. Set a weekly schedule in Team > Schedule." : "No shifts planned yet." });
  const mine = b.myNext ? h("p", { class: "biz-next", text: `Your next shift: ${b.myNext.today ? "today" : DAYS[b.myNext.day]}, ${hhmm(b.myNext.start)} to ${hhmm(b.myNext.end)}.` }) : null;
  return card("Team board", h("a", { class: "biz-soft", href: go("tools"), onclick: open("news"), text: lead ? "Post an announcement →" : "All announcements →" }),
    anns.length ? h("div", { class: "biz-anns" }, ...anns) : h("p", { class: "biz-soft", text: lead ? "No announcements yet. Share news, rules or reminders with the whole team." : "No announcements yet." }),
    h("h3", { class: "biz-sub", text: "Working today" }), today, mine);
}

export function workspacePage(page, { id, tab = "overview", toast, biz, me }) {
  let alive = true, cleanup = null;
  const root = h("div", { class: "biz-ws" });
  page.append(root);

  async function load() {
    let list;
    let access = null;
    try { [list, access] = await Promise.all([getJson("/api/stocks"), getJson(`/api/biz/manage/${id}/access`).catch(() => null)]); } catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load this company." })); return; }
    const c = (list.companies || []).find((x) => Number(x.id) === id);
    if (!c || !["founder", "cofounder", "employee"].includes(c.role)) {
      root.replaceChildren(h("div", { class: "biz-empty" }, h("h2", { text: "This workspace is for the team" }), h("p", { text: "Open the company page to see what it offers." }),
        h("a", { class: "btn btn-primary", href: `#/c/${id}`, text: "Open company page" })));
      return;
    }
    if (alive) draw(c, access || { perms: [], mall: false });
  }

  function draw(c, access) {
    cleanup?.(); cleanup = null;
    const lead = ["founder", "cofounder"].includes(c.role);
    const builder = c.industry === "building";   // a construction company
    const allowed = lead ? TABS.filter(([k]) => (k !== "mall" || access.mall) && (k !== "builds" || builder)) : TABS.filter(([k]) => ["overview", "team", "tools", "chat", "goods", "posts"].includes(k)
      || (k === "mall" && access.mall && (access.perms.includes("leasing") || access.perms.includes("mallops"))) || (k === "locations" && access.perms.includes("locations")));
    const main = access.mall ? [...MAIN, "mall"] : builder ? [...MAIN, "builds"] : MAIN;
    if (!allowed.some(([k]) => k === tab)) tab = "overview";
    const ctx = { company: c, access, me, biz, toast, reload: load, openSettings: () => manageDialog({ id, toast, onChange: load }) };
    const body = h("div", { class: "biz-ws-body" });
    root.replaceChildren(
      h("div", { class: "biz-ws-head" },
        h("a", { class: "bp-back", href: "#/companies" }, "← Companies"),
        h("div", { class: "biz-ws-title" }, logoInto(h("span", { class: "biz-ws-emoji" }), c, c.emoji || "🏢"),
          h("div", {}, h("h2", { text: c.name }), h("small", { text: `${c.ticker} · ${c.role === "founder" ? "Founder" : c.role === "cofounder" ? "Co-Founder" : "Employee"}${c.tier ? ` · ${c.tier}` : ""}` }))),
        h("a", { class: "btn btn-secondary", href: `#/c/${id}`, text: "Public page" })),
      h("nav", { class: "biz-subtabs", role: "tablist", "aria-label": "Workspace" }, ...allowed.filter(([k]) => main.includes(k) || k === tab).map(([k, l]) =>
        h("a", { class: "biz-subtab", href: `#/m/${id}/${k}`, role: "tab", "aria-selected": String(k === tab), text: l })),
        allowed.some(([k]) => !main.includes(k) && k !== tab) ? h("button", { type: "button", class: "biz-subtab biz-subtab-morebtn", "aria-haspopup": "dialog", text: "All tools ▾", onclick: () => allTools(allowed) }) : null),
      body);
    // the phone's top bar shows the company's name instead of "Manage", and the open tab scrolls into view
    const title = document.getElementById("biz-title"); if (title) title.textContent = c.name;
    root.querySelector('.biz-subtab[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "center" });
    if (tab === "overview") overview(body, c, ctx);
    else if (tab === "settings") settings(body, ctx);
    else if (tab === "posts") { loadCss("linked"); import("/biz/linked.js").then((m) => { cleanup = m.mountCompanyPosts(body, { companyId: id, canPost: lead, toast }); }).catch(() => body.append(h("p", { class: "biz-soft", text: "Posts couldn't load." }))); }
    else {
      const [, , mod] = TABS.find(([k]) => k === tab);
      const fn = { money: "mountMoney", team: "mountTeam", rep: "mountReputation", insights: "mountCompanyInsights", invest: "mountInvest", tools: "mountTools", store: "mountCommerceAdmin", goods: "mountGoods", locations: "mountLocations", mall: "mountMall", builds: "mountCompanyBuilds", licenses: "mountLicenses", brand: "mountBrand", chat: "mountTeamChat", report: "mountWeeklyReport" }[tab];
      loadCss(mod);
      safeMount(body, mod, fn, ctx).then((stop) => { cleanup = stop; });
      if (tab === "locations" && lead) { const more = h("div", { style: "margin-top:14px" }); body.after(more); safeMount(more, "mall", "mountMallStores", ctx); }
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
      const toSection = (sec) => toolsSection(id, sec);
      if (d.away && d.away.lines.length) {
        const ago = Math.round((Date.now() - new Date(d.away.since).getTime()) / 3600000);
        parts.push(card("While you were away", h("span", { class: "biz-soft", text: ago >= 48 ? `last ${Math.round(ago / 24)} days` : `last ${Math.max(1, ago)} hours` }),
          h("div", { class: "biz-list" }, ...d.away.lines.map((x) => h("a", { class: "biz-row", href: go(x.tab) }, h("b", {}, h("span", { class: "biz-away-ic", "aria-hidden": "true", text: x.icon }), x.text), h("span", { "aria-hidden": "true", text: "›" }))))));
      }
      parts.push(card("Needs you", d.needs.length ? h("span", { class: "biz-hq-count", text: String(d.needs.length) }) : null,
        d.needs.length ? h("div", { class: "biz-list" }, ...d.needs.map((x) => h("a", { class: `biz-row${x.urgent ? " urgent" : ""}`, href: x.href || go(x.tab), onclick: () => { if (!x.href) toSection(x.section); } }, h("b", { text: x.text }), h("span", { text: "Open →" }))))
          : h("p", { class: "biz-soft", text: "You're all caught up. Nothing needs you right now." })));
      if (d.board) parts.push(boardCard(id, d.board, card, go, lead, ctx.toast, load));
      if (d.trend) parts.push(trendCard(d.trend, card, usd, go));
      if (d.industry) parts.push(industryCard(d.industry, card, go, ctx));
      if (lead) parts.push(automationsCard(id, card, go, ctx.toast));
      if (lead) parts.push(card("Quick actions", null, h("div", { class: "biz-hq-actions" },
        ...[["👥", "Hire", "team"], ["💸", "Send an invoice", "money"], ["🛍️", "Add a product", "store"], ["✅", "Add a task", "tools"], ["📣", "Post an update", "posts"], ["🎨", "Logo maker", "brand"], ["📄", "Get a permit", "licenses"]]
          .map(([icon, label, tab]) => h("a", { class: "biz-hq-action", href: go(tab) }, h("span", { "aria-hidden": "true", text: icon }), h("b", { text: label }))),
        d.filings ? h("a", { class: "biz-hq-action", href: d.filings }, h("span", { "aria-hidden": "true", text: "🏛️" }), h("b", { text: "Reports and taxes" })) : null,
        h("button", { type: "button", class: "biz-hq-action", onclick: ctx.openSettings }, h("span", { "aria-hidden": "true", text: "⚙️" }), h("b", { text: "Storefront and settings" })))));
      if (lead) parts.push(card("All tools", null, h("div", { class: "biz-tools" }, ...GROUPS.map(([name, tools]) => [name, tools.filter(([k]) => (k !== "mall" || ctx.access.mall) && (k !== "builds" || c.industry === "building"))]).map(([name, tools]) => h("div", {}, h("h3", { text: name }),
        h("div", { class: "biz-list" }, ...tools.map(([k, label, sub]) => h("a", { class: "biz-row", href: go(k) }, h("div", {}, h("b", { text: label }), h("small", { text: sub })), h("span", { "aria-hidden": "true", text: "›" })))))))));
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

  // every tool you can open, grouped (a sheet on a phone, a dialog on a computer)
  function allTools(allowed) {
    const can = new Set(allowed.map(([k]) => k));
    const groups = [["Main", [["overview", "HQ", "Numbers, what needs you and quick actions"], ["settings", "Settings", "Name, storefront, invites and closing"]]], ...GROUPS]
      .map(([g, items]) => [g, items.filter(([k]) => can.has(k))]).filter(([, items]) => items.length);
    import("/js/dialog.js").then(({ openDialog }) => {
      let close = null;
      const go = (k) => { location.hash = `#/m/${id}/${k}`; close?.(); };
      const body = h("div", { class: "biz-tools-sheet" }, ...groups.map(([g, items]) => h("section", {}, h("h3", { text: g }),
        h("div", { class: "biz-list" }, ...items.map(([k, l, d]) => h("button", { type: "button", class: `biz-row${k === tab ? " here" : ""}`, onclick: () => go(k) },
          h("div", {}, h("b", { text: l }), h("small", { text: d })), h("span", { "aria-hidden": "true", text: "›" })))))));
      const dlg = openDialog({ title: "All tools", body, actions: [{ label: "Close" }] });
      close = () => (dlg?.close ? dlg.close() : document.querySelector("dialog[open]")?.close());
    });
  }

  function settings(body, ctx) {
    const box = h("div", {});
    body.append(h("div", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Settings" })), box));
    mountManage(box, { id, toast: ctx.toast, onChange: () => {}, close: ctx.reload, first: "store" });
  }

  const kpi = (l, v, s) => h("div", { class: "biz-kpi" }, h("span", { text: l }), h("b", { text: v }), h("small", { text: s }));

  load();
  return () => { alive = false; cleanup?.(); };
}
