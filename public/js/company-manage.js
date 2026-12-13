// Manage a company: overview, team and payroll, invites, activity log and the danger zone.
// Founders can do everything; Co-Founders can invite people and read the log.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";

const when = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const industryName = (k) => (INDUSTRIES.find(([key]) => key === k) || [0, "Other"])[1];

export function manageDialog({ id, toast, onChange }) {
  let v = null;
  let tab = "overview";
  const box = h("div", { class: "form sx-manage" }, h("p", { class: "sx-empty", text: "Loading…" }));
  const nav = h("div", { class: "sx-filters sx-subtabs" });
  const dlg = openDialog({ title: "Manage company", body: h("div", { class: "form" }, nav, box), actions: [{ label: "Close" }] });

  const run = async (path, body, after) => {
    try { const r = await postJson(`/api/stocks/${id}/${path}`, body); if (r.message) toast(r.message); await load(); if (after) after(r); onChange?.(); } catch (e) { toast(e.message || "That didn't work."); }
  };
  async function load() {
    try { v = await getJson(`/api/stocks/${id}/manage`); } catch (e) { box.replaceChildren(h("p", { class: "sx-empty", text: e.message })); return; }
    draw();
  }

  function draw() {
    const c = v.company;
    const tabs = [["overview", "Overview"], ["team", `Team (${v.employees.length})`], ...(c.visibility === "private" ? [["invites", `Invites (${v.invites.length})`]] : []), ["log", "Log"], ...(v.isFounder ? [["danger", "Close company"]] : [])];
    if (!tabs.some(([k]) => k === tab)) tab = "overview";
    nav.replaceChildren(...tabs.map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(tab === k), text: l, onclick: () => { tab = k; draw(); } })));
    box.replaceChildren(tab === "overview" ? overview() : tab === "team" ? team() : tab === "invites" ? invites() : tab === "log" ? log() : danger());
  }

  const stat = (l, val) => h("div", {}, h("span", { text: l }), h("b", { text: String(val) }));
  const fee = (cents) => money(cents);

  function overview() {
    const c = v.company, t = v.treasury;
    const sel = h("select", { class: "input", "aria-label": "Industry", disabled: v.isFounder ? null : "" }, ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
    sel.value = c.industry;
    sel.addEventListener("change", () => run("industry", { value: sel.value }));
    return h("div", { class: "sx-pane" },
      h("div", { class: "mk-facts" }, stat("Company cash", money(t.cash)), stat("Shares for sale", `${t.pool} of ${t.total}`), stat("Filing fees paid", money(c.filingPaid)), stat("Started", new Date(c.createdAt).toLocaleDateString()),
        stat("Visibility", c.visibility === "private" ? "🔒 Private" : "Public"), stat("Industry", industryName(c.industry))),
      c.description ? h("p", { class: "sx-desc", text: c.description }) : null,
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
      body: h("p", { class: "text-2", style: "margin:0", text: toPrivate ? `Only shareholders, employees and people you invite will see it and be able to buy shares. A filing fee of ${fee(v.fees.visibility)} applies.` : `Everyone will be able to see and buy shares. A filing fee of ${fee(v.fees.visibility)} applies.` }),
      actions: [{ label: "Cancel" }, { label: "Confirm", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/visibility`, { value: toPrivate ? "private" : "public" }); toast(r.message); await load(); onChange?.(); } }] });
  }

  function team() {
    const name = h("input", { class: "input", placeholder: "Gamertag", maxlength: 24, "aria-label": "Gamertag" });
    const title = h("input", { class: "input", placeholder: "Job title, e.g. Miner", maxlength: 24, "aria-label": "Job title" });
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
        h("p", { class: "text-3 small", style: "margin:0", text: `Up to ${v.limits.employees} employees. Wages come from your own balance, once every 24 hours.` })) : null);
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
      v.canDissolve ? h("div", { class: "sx-formrow" }, t, h("button", { type: "button", class: "btn btn-secondary sx-danger", text: "Close company", onclick: () => run("dissolve", { confirm: t.value }, () => dlg.close?.()) }))
        : h("p", { class: "sx-prev bad", text: `You can close a company after its first days. Available from ${when(v.dissolveFrom)}.` }));
  }

  load();
}
