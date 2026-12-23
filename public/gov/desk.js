// The desk, for officials and agency teams, in tabs: everything that waits for an answer in one list (companies, papers,
// licenses, permits, town projects and petitions), how the agencies are doing, the officials, companies, and what was done.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";
import { ENTITIES } from "/js/entity-math.js";
import { date, section, empty, badge, btn } from "/gov/me.js";
import { companyRow } from "/gov/companies.js";
import { detailsDialog, handOverDialog } from "/gov/start.js";

const TABS = [["todo", "To do"], ["agencies", "Agencies"], ["officials", "Officials"], ["companies", "Companies"], ["activity", "Activity"]];
// ready answers for a no
const WHY = { Companies: ["Tell us more about what it does.", "Pick another name."], Jobs: ["We picked someone else.", "Tell us more and apply again."], Papers: ["Tell us more and apply again.", "You need to do this in person."], Licenses: ["Tell us more about your plans."], Permits: ["That day is taken.", "Pick another place.", "Tell us more and apply again."],
  Projects: ["There isn't money for it right now.", "Ask for less and send it again."], Bills: ["It needs clearer wording.", "The penalty is too high."], Petitions: ["We can't do this one.", "Not right now, but thanks for asking."] };
const when = (d) => new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function deskPage({ toast, redraw, gov, count, canLookUp }) {
  let d = null, filter = "all";
  async function load() {
    const none = () => null, g = gov.data(), official = Boolean(g?.me?.powers?.length);
    const [biz, papers, ind, bud, over] = await Promise.all([getJson("/api/government/business").catch(none), getJson("/api/government/desk").catch(none), getJson("/api/industry/admin").catch(none),
      gov.has("budget") ? getJson("/api/government/budget").catch(none) : null, official ? getJson("/api/government/overview").catch(none) : null]);
    const items = [];
    for (const f of biz?.desk?.waiting || []) items.push({ group: "Companies", at: f.at, title: `${f.company} (${f.ticker})`, who: f.by, what: f.kind === "convert" ? `Change from ${ENTITIES[f.data.from]?.short || "company"} to ${ENTITIES[f.entity].name}` : `New ${ENTITIES[f.entity].name}`,
      note: f.data.description || "", money: f.fee + f.seed, sub: f.kind === "formation" ? `Industry: ${(INDUSTRIES.find(([k]) => k === f.data.industry) || [0, "Other"])[1]} · ${f.data.visibility === "private" ? "seen by invited people" : "seen by everyone"} · ${money(f.seed)} starting money` : "", locked: f.mine && !biz.desk.boss, path: `/api/government/filings/${f.id}`, key: "answer" });
    for (const r of papers?.requests || []) items.push({ group: "Papers", at: r.at, title: r.service, who: r.name, what: r.agency, note: r.note, money: r.fee, locked: r.locked, path: `/api/government/requests/${r.id}`, key: "answer" });
    for (const p of papers?.jobs || []) items.push({ group: "Jobs", at: p.at, title: `${p.name} wants to be ${p.job}`, who: "", what: `${p.agency}, ${p.wage ? `${money(p.wage)} a day` : "not paid"}`, note: [p.message, ...p.answers.map((x) => `${x.q} ${x.a}`)].filter(Boolean).join("\n"), path: `/api/government/applications/${p.id}`, key: "answer", yes: ["approve", "Hire"], no: ["deny", "Say no"] });
    if (ind?.owner) for (const l of ind.licenses.filter((x) => x.status === "pending" || x.renewing)) items.push({ group: "Licenses", at: l.renewing ? l.renewAt : l.at, title: l.company?.name || "A company", who: l.appliedBy || "", what: `${ind.kinds.licenses[l.kind]?.name || l.kind} license${l.renewing ? " renewal" : ""}`, note: l.note || "", money: l.fee, path: `/api/industry/admin/licenses/${l.id}`, key: "note" });
    for (const p of (ind?.permits || []).filter((x) => x.status === "pending")) items.push({ group: "Permits", at: p.at, title: p.title, who: p.by || "", what: `${ind.kinds.permits[p.kind]?.name || p.kind} permit${p.company ? ` for ${p.company.name}` : ""}`, sub: [p.startsOn && `${p.startsOn} to ${p.endsOn}`, p.place].filter(Boolean).join(" · "), note: p.details || "", money: p.fee, path: `/api/industry/admin/permits/${p.id}`, key: "note" });
    if (bud?.canManage) for (const p of bud.projects.filter((x) => x.status === "proposed")) items.push({ group: "Projects", at: p.at, title: p.title, who: p.by, what: `Town project for ${p.town}`, note: p.about, asks: p.cents, path: `/api/government/budget/projects/${p.id}`, key: "answer", yes: ["fund", `Fund ${money(p.cents)}`], no: ["decline", "Decline"] });
    if (gov.has("petitions")) for (const p of (g?.petitions || []).filter((x) => x.status === "open")) items.push({ group: "Petitions", at: p.at, title: p.title, who: p.by, what: `Petition with ${p.signs} ${p.signs === 1 ? "signature" : "signatures"}`, note: p.body, talk: true, path: `/api/government/petitions/${p.id}`, key: "answer", yes: ["accept", "Accept"], no: ["decline", "Decline"] });
    if (gov.leader()) for (const l of (g?.laws || []).filter((x) => x.status === "passed")) items.push({ group: "Bills", at: l.at, title: `Bill ${l.number}: ${l.title}`, who: l.by, what: `Passed ${l.yes} to ${l.no}`, sub: `Becomes law by itself on ${date(l.signBy)}${l.vetoProof ? ". Two thirds voted yes, so it can't be vetoed." : ""}`, note: l.body, talk: true, path: `/api/government/laws/${l.id}`, key: "note", yes: ["sign", "Sign"], no: l.vetoProof ? null : ["veto", "Veto"], only: l.vetoProof });
    items.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
    d = { items, late: biz?.desk?.late || [], reg: Boolean(biz?.desk), over };
    count(items.length);
    redraw();
  }
  // (the old list stays on screen while the new one loads, so the page doesn't jump)
  const again = async () => { await gov.load(); await load(); };
  const save = async (path, body) => { const r = await postJson(path, body); toast(r.message); again(); };
  const answer = (x, ok) => () => {
    const [action, label] = (ok ? x.yes : x.no) || (ok ? ["approve", "Approve"] : ["deny", "Deny"]), t = h("input", { class: "input", id: "dk-msg", maxlength: 200, autocomplete: "off" });
    const hint = x.talk ? "Everyone can read it." : ok ? "Optional." : "Tell them why.";
    const text = `${x.what}${x.who ? `, from ${x.who}` : ""}.${!ok && x.money ? ` ${money(x.money)} goes back to them.` : ok && x.asks ? ` ${money(x.asks)} goes from the budget to ${x.who}'s checking.` : ""}`;
    openDialog({ title: `${x.asks && ok ? "Fund" : label} ${x.title}?`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text }), x.group === "Bills" && ok ? null : field(x.talk ? "Your answer" : "Message to them", t, hint),
      ok ? null : h("div", { class: "gv-tabs" }, ...WHY[x.group].map((w) => h("button", { type: "button", class: "sx-chip", text: w, onclick: () => { t.value = w; t.focus(); } })))),
      actions: [{ label: "Cancel" }, { label, kind: "primary", onClick: async () => { await save(x.path, { action, [x.key]: t.value }); d.items = d.items.filter((i) => i !== x); count(d.items.length); redraw(); } }] });
  };

  const kpi = (label, value, sub, href, bad) => h(href ? "a" : "div", { class: `gdk-kpi${bad ? " gdk-bad" : ""}`, ...(href ? { href } : {}) }, h("span", { text: label }), h("b", { text: value }), h("small", { text: sub }));
  // what a new government still needs, until it's all done
  function steps(el, g) {
    const o = d.over;
    if (!o || !gov.leader()) return;
    const noHead = o.agencies.filter((a) => !a.head), done = [
      ["Open your agencies", "The DMV, the police and whatever else the server needs.", o.agencies.length > 0, () => { location.hash = "#/desk/agencies"; }, "Open one"],
      ["Pick a director for each agency", noHead.length ? `They answer papers and hire people, so you don't have to. Still open: ${noHead.map((a) => a.name).join(", ")}.` : "Done.", o.agencies.length > 0 && !noHead.length, () => { location.hash = "#/desk/agencies"; }, "Pick"],
      ["Appoint an official", "Give someone part of your work, like the budget or the laws.", g.officials.length > 0, () => gov.officialDialog(null), "Appoint"],
      ["Introduce the first bill", "Players vote on it, then you sign it into law.", g.laws.length > 0, gov.lawDialog, "Write it"],
      ["Put a DMV desk in the game", "Stand where you want it and use /shopnpc, then tick the DMV action. Players can't get an ID until there's a desk.", o.idDesk, null, ""],
    ];
    const left = done.filter((s) => !s[2]).length;
    if (!left) return;
    el.append(section(`Get set up (${done.length - left} of ${done.length} done)`, h("div", { class: "gdk-steps" }, ...done.map(([title, about, ok, go, label]) => h("div", { class: `gdk-step${ok ? " gdk-done" : ""}` }, h("i", { "aria-hidden": "true", text: ok ? "✓" : "" }),
      h("div", { class: "gv-main" }, h("b", { text: title }), ok ? null : h("span", { class: "gv-sub", text: about })), !ok && go ? btn(label, go) : null)))));
  }
  function todo(el, g) {
    const o = d.over;
    if (o) el.append(h("div", { class: "gdk-kpis" }, kpi("In the budget", money(o.balance), `${money(o.month.income)} in, ${money(o.month.spent)} out in 30 days`, "#/budget"), kpi("Waiting for you", String(d.items.length), d.items.length ? `oldest from ${date(d.items[0].at)}` : "all answered"),
      kpi("Companies", String(o.people.companies), o.people.late ? `${o.people.late} behind on filings` : "all up to date", "#/desk/companies", o.people.late > 0), kpi("Property tax owed", money(o.tax.open), o.tax.late ? `${o.tax.late} ${o.tax.late === 1 ? "player is" : "players are"} late` : "nobody is late", "", o.tax.late > 0)));
    if (g?.government && !d.items.length) steps(el, g);   // (what people wait for comes first)
    const groups = [...new Set(d.items.map((i) => i.group))];
    if (filter !== "all" && !groups.includes(filter)) filter = "all";
    const show = d.items.filter((i) => filter === "all" || i.group === filter);
    el.append(section(`Waiting for an answer${d.items.length ? ` (${d.items.length})` : ""}`,
      groups.length > 1 ? h("div", { class: "gv-tabs" }, ...["all", ...groups].map((k) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(filter === k), text: k === "all" ? "Everything" : `${k} (${d.items.filter((i) => i.group === k).length})`, onclick: () => { filter = k; redraw(); } }))) : null,
      show.length ? h("div", { class: "sx-list" }, ...show.map((x) => h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: x.title }), badge(x.group, "wait")),
        h("span", { class: "gv-sub", text: [x.what, x.who ? `from ${x.who}` : "", x.at ? date(x.at) : "", x.asks ? `asks for ${money(x.asks)}` : x.money ? `${money(x.money)} held` : ""].filter(Boolean).join(" · ") }), x.sub ? h("span", { class: "gv-sub", text: x.sub }) : null, x.note ? h("p", { class: "gv-text", text: `“${x.note}”` }) : null,
        x.locked ? h("span", { class: "gv-sub", text: "This one is yours, so someone else has to answer it." }) : h("div", { class: "sx-extra" }, btn(x.yes?.[1] || "Approve", answer(x, true), "primary"), x.only ? null : btn(x.no?.[1] || "Deny", answer(x, false)), x.who && canLookUp() ? h("a", { class: "btn btn-secondary btn-sm", href: `#/records/${encodeURIComponent(x.who)}`, text: `Look up ${x.who}` }) : null)))) : empty("Nothing is waiting. You're all caught up.")));
    if (g?.government) { if (d.items.length) steps(el, g); gov.toolsInto(el); }
  }
  function officials(el, g) {
    gov.officialsInto(el);
    if (gov.leader()) el.append(section("The government itself", h("div", { class: "gv-tools" },
      h("button", { type: "button", class: "gv-tool", onclick: () => detailsDialog(g.government, save) }, h("b", { text: "Name and look" }), h("span", { class: "gv-sub", text: "Its name, colour and the line under it" })),
      h("button", { type: "button", class: "gv-tool", onclick: () => handOverDialog(g.government, save) }, h("b", { text: "Make someone else President" }), h("span", { class: "gv-sub", text: "They get the government and its agencies" })))));
  }
  function activity(el) {
    const log = d.over?.activity || [];
    el.append(h("p", { class: "sx-desc", text: "What officials and agency teams did lately, newest first." }), log.length ? h("div", { class: "bk-tx" }, ...log.map((l) => h("div", { class: "bk-txrow" }, h("div", { class: "bk-txmain" }, h("b", { text: l.what[0].toUpperCase() + l.what.slice(1) }),
      h("span", { class: "sx-sub", text: [l.detail, l.agency !== l.detail && l.agency, `by ${l.by}`, when(l.at)].filter(Boolean).join(" · ") }))))) : empty("Nothing yet."));
  }
  const pages = { todo, officials, activity, agencies: (el) => gov.agenciesInto(el, d.over?.agencies),
    companies: (el) => { el.append(section(`Behind on filings${d.late.length ? ` (${d.late.length})` : ""}`, d.late.length ? h("div", { class: "gv-grid" }, ...d.late.map((c) => companyRow(c, `#/companies/${c.id}`))) : empty("Every company is up to date.")),
      h("div", { class: "sx-extra" }, h("a", { class: "btn btn-secondary btn-sm", href: "#/companies", text: "Look up any company" }))); } };
  function view(el, arg) {
    if (!d) { el.append(empty("Loading…")); load(); return; }
    const g = gov.data(), on = Boolean(g?.government), official = on && Boolean(g.me?.powers?.length);
    const tabs = TABS.filter(([k]) => k === "todo" || (k === "agencies" && on && (official || g.agencies.some((a) => a.role))) || (k === "companies" && d.reg) || (["officials", "activity"].includes(k) && official)), at = tabs.some(([k]) => k === arg) ? arg : "todo";
    if (tabs.length > 1) el.append(h("nav", { class: "gdk-tabs", "aria-label": "Desk" }, ...tabs.map(([k, l]) => h("a", { href: k === "todo" ? "#/desk" : `#/desk/${k}`, "aria-current": k === at ? "page" : "false", text: k === "companies" && d.late.length ? `${l} (${d.late.length})` : l }))));
    pages[at](el, g);
  }
  return { view, reset() { d = null; }, load };
}
