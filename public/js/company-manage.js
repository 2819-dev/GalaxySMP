// Manage a company: overview, team and payroll, invites, activity log and the danger zone.
// Founders can do everything; Co-Founders can invite people and read the log.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";
import { entityOf } from "/js/entity-math.js";

const when = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const industryName = (k) => (INDUSTRIES.find(([key]) => key === k) || [0, "Other"])[1];

export function manageDialog(opts) {
  const host = h("div", { class: "form" });
  const dlg = openDialog({ title: "Manage company", body: host, actions: [{ label: "Close" }] });
  mountManage(host, { ...opts, close: () => dlg.close() });
}

// The same page inside another page (the Settings tab of the Biz workspace). `first` is the tab to open.
export function mountManage(host, { id, toast, onChange, close = () => {}, first = "overview" }) {
  let v = null, bz = null;
  let tab = first;
  const box = h("div", { class: "form sx-manage" }, h("p", { class: "sx-empty", text: "Loading…" }));
  const nav = h("div", { class: "sx-filters sx-subtabs" });
  host.append(nav, box);

  const run = async (path, body, after) => {
    try { const r = await postJson(`/api/stocks/${id}/${path}`, body); if (r.message) toast(r.message); await load(); if (after) after(r); onChange?.(); } catch (e) { toast(e.message || "That didn't work."); }
  };
  async function load() {
    try { [v, bz] = await Promise.all([getJson(`/api/stocks/${id}/manage`), getJson(`/api/stocks/${id}/business`)]); } catch (e) { box.replaceChildren(h("p", { class: "sx-empty", text: e.message })); return; }
    draw();
  }

  function draw() {
    const apps = bz.applications.length;
    const tabs = [["overview", apps || ready() ? "Overview •" : "Overview"], ["team", `Team${apps ? ` (${apps} new)` : ` (${v.employees.length})`}`], ["store", "Storefront"], ["settings", "Settings"]];
    if (!tabs.some(([k]) => k === tab)) tab = "overview";
    nav.replaceChildren(...tabs.map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(tab === k), text: l, onclick: () => { tab = k; draw(); } })));
    box.replaceChildren(tab === "overview" ? dashboard() : tab === "team" ? h("div", { class: "sx-pane" }, team(), jobs()) : tab === "store" ? business() : settings());
  }
  const E = () => entityOf(v.company.entity);
  const ready = () => v.isFounder && v.payroll.total > 0 && !v.payroll.next;

  // The first page: numbers at a glance, what needs doing, and the latest activity.
  function dashboard() {
    const c = v.company, t = v.treasury;
    const todo = [];
    if (bz.applications.length) todo.push(["📨", `${bz.applications.length} job ${bz.applications.length === 1 ? "application is" : "applications are"} waiting`, "Review", () => { tab = "team"; draw(); }]);
    if (v.ledger.due) todo.push(["🧾", `${v.ledger.due} ${v.ledger.due === 1 ? "invoice is" : "invoices are"} waiting to be paid`, "Open B2B", () => { close(); toast("Open the B2B tab to pay or decline."); }]);
    if (ready()) todo.push(["💵", `Payday is ready (${money(v.payroll.total)})`, "Run payroll", () => run("payroll", {})]);
    if (!bz.profile.tagline && !bz.profile.emoji) todo.push(["✨", "Add an icon and tagline so people can find you", "Set up", () => { tab = "store"; draw(); }]);
    if (!bz.products.length) todo.push(["🛒", "List what you sell", "Add products", () => { tab = "store"; draw(); }]);
    if (v.isFounder && !v.employees.length && !bz.jobs.length) todo.push(["🧑‍🤝‍🧑", "Need help? Post a job", "Post a job", () => { tab = "team"; draw(); }]);
    return h("div", { class: "sx-pane" },
      h("div", { class: "sx-headline" }, h("b", { text: `${bz.profile.emoji ? `${bz.profile.emoji} ` : ""}${c.name}` }), h("span", { class: "text-3 small", text: bz.profile.tagline || `${c.ticker} · ${industryName(c.industry)}` })),
      h("div", { class: "mk-facts" }, stat("Company cash", money(t.cash)), stat("Share price", money(t.price)), stat("Employees", `${v.employees.length} of ${v.limits.employees}`), stat("Payroll / payday", money(v.payroll.total)),
        E() ? stat("Kind", E().name) : null, c.entityNumber ? stat("Number", c.entityNumber) : null, stat("Visibility", c.visibility === "private" ? "🔒 Private" : "Public"), stat("Open jobs", String(bz.jobs.length)),
        stat("Invoices paid to you (30d)", money(v.ledger.income)), stat("You paid (30d)", money(v.ledger.spent))),
      todo.length ? h("div", { class: "sx-todo" }, h("b", { text: "To do" }), ...todo.map(([i, text, label, fn]) => h("div", { class: "sx-todo-row" }, h("span", { text: `${i} ${text}` }), h("button", { type: "button", class: "btn btn-secondary", text: label, onclick: fn }))))
        : h("p", { class: "sx-prev", text: "✅ All caught up. Nothing needs your attention." }),
      h("div", { class: "sx-holders" }, h("b", { text: "Recent activity" }),
        ...(v.log.length ? v.log.slice(0, 6).map((l) => h("div", {}, h("span", { text: `${l.actor}: ${l.action}${l.detail ? ` · ${l.detail}` : ""}` }), h("span", { class: "text-3 small", text: when(l.at) }))) : [h("p", { class: "sx-empty", text: "Nothing yet." })])));
  }

  // Everything that changes how the company is set up, in one place.
  function settings() {
    return h("div", { class: "sx-pane" },
      h("b", { text: "Company settings" }), basics(),
      v.company.visibility === "private" && v.company.entity !== "sole" ? h("div", { class: "sx-pane" }, h("b", { text: `Invites (${v.invites.length})` }), invites()) : null,
      v.isFounder ? danger() : null);
  }

  const stat = (l, val) => h("div", {}, h("span", { text: l }), h("b", { text: String(val) }));
  const fee = (cents) => money(cents);

  function basics() {
    const c = v.company;
    const sel = h("select", { class: "input", "aria-label": "Industry", disabled: v.isFounder ? null : "" }, ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
    sel.value = c.industry;
    sel.addEventListener("change", () => run("industry", { value: sel.value }));
    return h("div", { class: "sx-pane" },
      v.isFounder ? h("div", { class: "sx-manage-actions" },
        field("Industry", sel),
        h("button", { type: "button", class: "btn btn-secondary", text: `Rename (${fee(v.fees.rename)} fee)`, onclick: rename }),
        h("button", { type: "button", class: "btn btn-secondary", text: c.visibility === "private" ? `Make public (${fee(v.fees.visibility)} fee)` : `Make private (${fee(v.fees.visibility)} fee)`, onclick: visibility }))
        : h("p", { class: "sx-prev", text: "Co-Founders can invite people and read the log. The Founder manages the team, name and settings." }),
      h("p", { class: "text-3 small", style: "margin:0", text: "Fees are paid from your in-game balance and need the game server to be online." }));
  }

  function rename() {
    const n = h("input", { class: "input", maxlength: 28, value: v.company.name });
    openDialog({ title: "Rename your company", body: h("div", { class: "form" }, field("New name", n), h("p", { class: "text-3 small", style: "margin:0", text: `A filing fee of ${fee(v.fees.rename)} is paid from your balance. The ticker stays ${v.company.ticker}.` })),
      actions: [{ label: "Cancel" }, { label: "Rename", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/rename`, { name: n.value }); toast(r.message); await load(); onChange?.(); } }] });
  }
  function visibility() {
    const toPrivate = v.company.visibility !== "private";
    openDialog({ title: toPrivate ? "Make this company private?" : "Make this company public?",
      body: h("p", { class: "text-2", style: "margin:0", text: toPrivate ? `Only shareholders, employees and people you invite will see it${v.company.entity === "sole" ? "" : " and be able to buy shares"}. A filing fee of ${fee(v.fees.visibility)} applies.` : `${!v.company.entity || v.company.entity === "corp" ? "Everyone will be able to see and buy shares." : "Everyone will be able to see it. To sell shares to everyone, turn it into a corporation in the Government app."} A filing fee of ${fee(v.fees.visibility)} applies.` }),
      actions: [{ label: "Cancel" }, { label: "Confirm", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/visibility`, { value: toPrivate ? "private" : "public" }); toast(r.message); await load(); onChange?.(); } }] });
  }

  function team() {
    const name = h("input", { class: "input", placeholder: "Gamertag", maxlength: 24, "aria-label": "Gamertag" });
    const title = h("input", { class: "input", placeholder: "Job title, e.g. Cashier", maxlength: 24, "aria-label": "Job title" });
    const wage = h("input", { class: "input", type: "number", min: 0, max: v.limits.wage / 100, step: 1, value: 0, inputmode: "numeric", "aria-label": "Wage per payday in dollars" });
    const next = v.payroll.next ? `Next payday: ${when(v.payroll.next)}` : "Payday is ready.";
    return h("div", { class: "sx-pane" },
      v.employees.length ? h("div", { class: "sx-holders" }, ...v.employees.map((e) => h("div", { class: "sx-person" },
        h("span", {}, h("b", { text: e.name }), " ", h("span", { class: "sx-role sx-role-employee", text: e.title })),
        h("span", { class: "text-3 small", text: `${money(e.wage)} / payday` }),
        v.isFounder ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Fire", onclick: () => run("employees/remove", { name: e.name }) }) : null)))
        : h("p", { class: "sx-empty", text: "No employees yet. Employees can use the company community and get paid on payday." }),
      v.isFounder ? h("div", { class: "sx-pane" },
        h("b", { text: "Hire or update someone" }),
        h("div", { class: "sx-formrow" }, name, title, wage),
        h("button", { type: "button", class: "btn btn-secondary", text: "Save employee", onclick: () => run("employees", { name: name.value, title: title.value, wage: Math.round(Number(wage.value) * 100) }, () => { name.value = ""; title.value = ""; }) }),
        h("div", { class: "sx-payroll" },
          h("span", { text: `Payroll: ${money(v.payroll.total)} per payday. ${next}` }),
          h("button", { type: "button", class: "btn btn-primary", text: "Run payroll", disabled: v.payroll.total > 0 && !v.payroll.next ? null : "", onclick: () => run("payroll", {}) })),
        h("label", { class: "sx-check", style: "display:flex;gap:8px;align-items:center" },
          h("input", { type: "checkbox", checked: v.payroll.auto ? "" : null, onchange: (e) => run("autopay", { on: e.target.checked }) }),
          h("span", { text: "Automatic payday: pay wages by themselves every day" })),
        h("p", { class: "text-3 small", style: "margin:0", text: `Up to ${v.limits.employees} employees. Wages come from your own balance, once every 24 hours. Shop job titles work in game: Cashier, Stocker, Security and Delivery.` })) : null);
  }

  const row2 = (...kids) => h("div", { class: "sx-formrow sx-formrow2" }, ...kids);
  const pair = (...kids) => h("div", { class: "sx-formrow sx-formpair" }, ...kids);
  function business() {
    const p = bz.profile;
    const emoji = h("input", { class: "input", maxlength: 4, value: p.emoji, placeholder: "🍞", "aria-label": "Icon (an emoji)" });
    const tag = h("input", { class: "input", maxlength: 60, value: p.tagline, placeholder: "Tagline, e.g. Fresh bread daily", "aria-label": "Tagline" });
    const loc = h("input", { class: "input", maxlength: 60, value: p.location, placeholder: "Where to find you in game", "aria-label": "Location" });
    const pn = h("input", { class: "input", maxlength: 40, placeholder: "Product", "aria-label": "Product name" });
    const pp = h("input", { class: "input", type: "number", min: 0, step: 0.01, placeholder: "Price $", inputmode: "decimal", "aria-label": "Price in dollars" });
    const pnote = h("input", { class: "input", maxlength: 80, placeholder: "Note (optional)", "aria-label": "Note" });
    const news = h("textarea", { class: "input", rows: 2, maxlength: 280, placeholder: "Share an update with everyone who can see your company", "aria-label": "News" });
    const pk = bz.perks || {}, br = bz.brand || {};
    const cover = h("select", { class: "input", "aria-label": "Cover colour", disabled: pk.brand ? null : "" }, h("option", { value: "", text: "Default cover" }), ...["slate", "indigo", "emerald", "rose", "amber", "sky", "violet", "graphite"].map((k) => h("option", { value: k, text: k.charAt(0).toUpperCase() + k.slice(1) })));
    cover.value = br.cover || "";
    const accent = h("input", { class: "input", maxlength: 7, value: br.accent || "", placeholder: "#3b82f6", "aria-label": "Accent colour", disabled: pk.analytics ? null : "" });
    const contact = h("input", { class: "input", maxlength: 60, value: br.contact || "", placeholder: "Contact line, e.g. Discord: name", "aria-label": "Contact line", disabled: pk.contact ? null : "" });
    return h("div", { class: "sx-pane" },
      h("b", { text: `Public profile · ${bz.tier || "BIZ"}` }),
      row2(emoji, tag), loc,
      h("b", { text: "Branding" }),
      field(`Cover colour${pk.brand ? "" : " (BIZ+)"}`, cover), field(`Accent colour${pk.analytics ? "" : " (BIZ Pro+)"}`, accent), field(`Contact line${pk.contact ? "" : " (BIZ+)"}`, contact),
      pk.brand ? null : h("p", { class: "sx-prev", text: "Galaxy+ unlocks BIZ+ (cover colours, a contact line, more room). Galaxy Pro+ unlocks BIZ Pro+ (accent colour, analytics, featured placement)." }),
      h("button", { type: "button", class: "btn btn-secondary", text: "Save profile", onclick: () => run("profile", { emoji: emoji.value, tagline: tag.value, location: loc.value, cover: pk.brand ? cover.value : "", accent: pk.analytics ? accent.value : "", contact: pk.contact ? contact.value : (br.contact || "") }) }),
      h("b", { text: `Products and services (${bz.products.length}/${bz.limits.products})` }),
      bz.products.length ? h("div", { class: "sx-holders" }, ...bz.products.map((x) => h("div", { class: "sx-person" }, h("span", {}, h("b", { text: x.name }), x.note ? h("span", { class: "text-3 small", text: ` · ${x.note}` }) : null), h("span", { class: "text-3 small", text: money(x.price) }),
        h("button", { type: "button", class: "sx-chip sx-mini", text: "Remove", onclick: () => run("products/remove", { id: x.id }) })))) : null,
      pair(pn, pp), pnote,
      h("button", { type: "button", class: "btn btn-secondary", text: "Add product", onclick: () => run("products", { name: pn.value, price: Math.round(Number(pp.value) * 100), note: pnote.value }) }),
      h("b", { text: "Company news" }), news,
      h("button", { type: "button", class: "btn btn-secondary", text: "Post news", onclick: () => run("news", { body: news.value }) }),
      bz.news.length ? h("div", { class: "sx-holders" }, ...bz.news.map((n) => h("div", { class: "sx-person" }, h("span", { text: n.body }), h("button", { type: "button", class: "sx-chip sx-mini", text: "Delete", onclick: () => run("news/remove", { id: n.id }) })))) : null);
  }

  function jobs() {
    const title = h("input", { class: "input", maxlength: 24, placeholder: "Job title", "aria-label": "Job title" });
    const wage = h("input", { class: "input", type: "number", min: 0, step: 1, value: 0, inputmode: "numeric", "aria-label": "Wage per payday in dollars" });
    const desc = h("input", { class: "input", maxlength: 120, placeholder: "What will they do?", "aria-label": "Description" });
    return h("div", { class: "sx-pane" },
      bz.applications.length ? h("div", { class: "sx-holders" }, h("b", { text: "Applications" }), ...bz.applications.map((a) => h("div", { class: "sx-app" },
        h("span", {}, h("b", { text: a.name }), ` applied for ${a.job}`, a.message ? h("span", { class: "text-3 small", text: `: “${a.message}”` }) : null,
          ...(a.answers || []).map((x) => h("span", { class: "text-3 small", style: "display:block", text: `${x.q} ${x.a}` }))),
        bz.isFounder ? h("span", { class: "sx-mine-actions" },
          h("button", { type: "button", class: "btn btn-primary", text: "Hire", onclick: () => run("applications/decide", { id: a.id, accept: true }) }),
          h("button", { type: "button", class: "btn btn-secondary", text: "Decline", onclick: () => run("applications/decide", { id: a.id, accept: false }) })) : null)))
        : h("p", { class: "sx-empty", text: "No applications waiting." }),
      h("b", { text: `Open jobs (${bz.jobs.length}/${bz.limits.jobs})` }),
      bz.jobs.length ? h("div", { class: "sx-holders" }, ...bz.jobs.map((j) => h("div", { class: "sx-person" }, h("span", {}, h("b", { text: j.title }), h("span", { class: "text-3 small", text: ` · ${money(j.wage)} / payday` })),
        bz.isFounder ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Close", onclick: () => run("jobs/close", { id: j.id }) }) : null))) : null,
      bz.isFounder ? h("div", { class: "sx-pane" }, pair(title, wage), desc,
        h("button", { type: "button", class: "btn btn-secondary", text: "Post job", onclick: () => run("jobs", { title: title.value, wage: Math.round(Number(wage.value) * 100), description: desc.value }) }),
        h("p", { class: "text-3 small", style: "margin:0", text: "Players who can see your company can apply. Hiring someone gives them the job's title and wage." }))
        : h("p", { class: "sx-prev", text: "Only the Founder can post jobs and hire." }));
  }

  function invites() {
    const name = h("input", { class: "input", placeholder: "Gamertag", maxlength: 24, "aria-label": "Gamertag to invite" });
    return h("div", { class: "sx-pane" },
      h("p", { class: "sx-prev", text: "This company is private. Invited people can see it and buy shares. Shareholders and employees can always see it." }),
      h("div", { class: "sx-formrow" }, name, h("button", { type: "button", class: "btn btn-primary", text: "Invite", onclick: () => run("invites", { name: name.value }, () => { name.value = ""; }) })),
      v.invites.length ? h("div", { class: "sx-holders" }, ...v.invites.map((i) => h("div", { class: "sx-person" }, h("b", { text: i.name }), h("span", { class: "text-3 small", text: when(i.at) }),
        h("button", { type: "button", class: "sx-chip sx-mini", text: "Remove", onclick: () => run("invites/remove", { name: i.name }) }))))
        : h("p", { class: "sx-empty", text: "Nobody invited yet." }));
  }

  function log() {
    return v.log.length ? h("div", { class: "sx-holders" }, ...v.log.map((l) => h("div", {}, h("span", { text: `${l.actor}: ${l.action}${l.detail ? ` · ${l.detail}` : ""}` }), h("span", { class: "text-3 small", text: when(l.at) }))))
      : h("p", { class: "sx-empty", text: "Nothing logged yet." });
  }

  function danger() {
    const t = h("input", { class: "input", placeholder: `Type ${v.company.ticker}`, autocapitalize: "characters", "aria-label": "Type the ticker to confirm" });
    return h("div", { class: "sx-pane sx-dangerzone" },
      h("b", { text: "Close this company" }),
      h("p", { class: "text-2", style: "margin:0", text: "Trading stops and every shareholder is paid their share of the company's cash. This can't be undone." }),
      v.canDissolve ? h("div", { class: "sx-formrow" }, t, h("button", { type: "button", class: "btn btn-secondary sx-danger", text: "Close company", onclick: () => run("dissolve", { confirm: t.value }, () => close()) }))
        : h("p", { class: "sx-prev bad", text: `You can close a company after its first days. Available from ${when(v.dissolveFrom)}.` }));
  }

  load();
}
