// The desk: everything that waits for the government's answer in one list (new companies, papers from the agencies,
// business licenses and permits), then the tools to run it all (/js/government.js deskView).
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { ENTITIES } from "/js/entity-math.js";
import { date, section, empty, badge, btn } from "/gov/me.js";
import { companyRow } from "/gov/companies.js";

export function deskPage({ toast, redraw, gov, count }) {
  let d = null, filter = "all";
  async function load() {
    const none = () => null;
    const [biz, papers, ind] = await Promise.all([getJson("/api/government/business").catch(none), getJson("/api/government/desk").catch(none), getJson("/api/industry/admin").catch(none)]);
    const items = [];
    for (const f of biz?.desk?.waiting || []) items.push({ group: "Companies", at: f.at, title: `${f.company} (${f.ticker})`, who: f.by, what: f.kind === "convert" ? `Change from ${ENTITIES[f.data.from]?.short || "company"} to ${ENTITIES[f.entity].name}` : `New ${ENTITIES[f.entity].name}`,
      note: f.data.description || "", money: f.fee + f.seed, sub: f.kind === "formation" ? `Industry: ${(INDUSTRIES.find(([k]) => k === f.data.industry) || [0, "Other"])[1]} · ${f.data.visibility === "private" ? "seen by invited people" : "seen by everyone"} · ${money(f.seed)} starting money` : "", locked: f.mine && !biz.desk.boss, path: `/api/government/filings/${f.id}`, key: "answer" });
    for (const r of papers?.requests || []) items.push({ group: "Papers", at: r.at, title: r.service, who: r.name, what: r.agency, note: r.note, money: r.fee, locked: r.locked, path: `/api/government/requests/${r.id}`, key: "answer" });
    if (ind?.owner) for (const l of ind.licenses.filter((x) => x.status === "pending" || x.renewing)) items.push({ group: "Licenses", at: l.renewing ? l.renewAt : l.at, title: l.company?.name || "A company", who: l.appliedBy || "", what: `${ind.kinds.licenses[l.kind]?.name || l.kind} license${l.renewing ? " renewal" : ""}`, note: l.note || "", money: l.fee, path: `/api/industry/admin/licenses/${l.id}`, key: "note" });
    for (const p of (ind?.permits || []).filter((x) => x.status === "pending")) items.push({ group: "Permits", at: p.at, title: p.title, who: p.by || "", what: `${ind.kinds.permits[p.kind]?.name || p.kind} permit${p.company ? ` for ${p.company.name}` : ""}`, sub: [p.startsOn && `${p.startsOn} to ${p.endsOn}`, p.place].filter(Boolean).join(" · "), note: p.details || "", money: p.fee, path: `/api/industry/admin/permits/${p.id}`, key: "note" });
    items.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
    d = { items, late: biz?.desk?.late || [], reg: Boolean(biz?.desk) };
    count(items.length);
    redraw();
  }
  const answer = (x, action) => () => {
    const t = h("input", { class: "input", id: "dk-msg", maxlength: 200, autocomplete: "off" }), yes = action === "approve";
    openDialog({ title: `${yes ? "Approve" : "Deny"} ${x.title}?`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `${x.what}${x.who ? `, from ${x.who}` : ""}.${!yes && x.money ? ` ${money(x.money)} goes back to them.` : ""}` }), field("Message to them", t, yes ? "Optional." : "Tell them why.")),
      actions: [{ label: "Cancel" }, { label: yes ? "Approve" : "Deny", kind: "primary", onClick: async () => { const r = await postJson(x.path, { action, [x.key]: t.value }); toast(r.message); d = null; gov.reset(); redraw(); } }] });
  };
  function view(el) {
    if (!d) { el.append(empty("Loading…")); load(); return; }
    const groups = [...new Set(d.items.map((i) => i.group))];
    if (filter !== "all" && !groups.includes(filter)) filter = "all";
    const show = d.items.filter((i) => filter === "all" || i.group === filter);
    el.append(section(`Waiting for an answer${d.items.length ? ` (${d.items.length})` : ""}`,
      groups.length > 1 ? h("div", { class: "gv-tabs" }, ...["all", ...groups].map((g) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(filter === g), text: g === "all" ? "Everything" : `${g} (${d.items.filter((i) => i.group === g).length})`, onclick: () => { filter = g; redraw(); } }))) : null,
      show.length ? h("div", { class: "sx-list" }, ...show.map((x) => h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: x.title }), badge(x.group, "wait")),
        h("span", { class: "gv-sub", text: [x.what, x.who ? `from ${x.who}` : "", x.at ? date(x.at) : "", x.money ? `${money(x.money)} held` : "free"].filter(Boolean).join(" · ") }), x.sub ? h("span", { class: "gv-sub", text: x.sub }) : null, x.note ? h("p", { class: "gv-text", text: `“${x.note}”` }) : null,
        x.locked ? h("span", { class: "gv-sub", text: "This one is yours, so someone else has to answer it." }) : h("div", { class: "sx-extra" }, btn("Approve", answer(x, "approve"), "primary"), btn("Deny", answer(x, "deny")))))) : empty("Nothing is waiting. You're all caught up.")));
    gov.deskInto(el);
    if (d.reg) el.append(section("Companies behind on filings", d.late.length ? h("div", { class: "gv-grid" }, ...d.late.map((c) => companyRow(c, `#/companies/${c.id}`))) : empty("Every company is up to date.")));
  }
  return { view, reset() { d = null; }, load };
}
