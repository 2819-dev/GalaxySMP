// Companies: the ones I run and what they have to file, starting one, and looking any company up.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { ENTITIES, ENTITY_KEYS, PERIOD_DAYS, EARLY_DAYS, LATE_DAYS, STOP_DAYS, TAX_FREE, TAX_RATE_BP } from "/js/entity-math.js";
import { startCompany, kindPicker } from "/js/company-form.js";
import { certificate } from "/gov/papers.js";
import { date, section, empty, badge, btn, fact } from "/gov/me.js";

const STANDING = { ok: ["In good standing", "good"], open: ["Filing open", "wait"], due: ["Filing due", "wait"], late: ["Late", "bad"], stopped: ["Sales stopped", "bad"] };
const KIND = { formation: "Formation", report: "Report", tax: "Income tax return", convert: "Change of type", amendment: "Change", dissolution: "Dissolved" };
const FSTATUS = { pending: ["Waiting", "wait"], approved: ["Approved", "good"], filed: ["Filed", "good"], denied: ["Denied", "bad"], withdrawn: ["Withdrawn", "off"] };
export const stand = (s) => badge(...(STANDING[s] || STANDING.ok));
const inDays = (d) => { const n = Math.ceil((new Date(d) - Date.now()) / 864e5); return n > 1 ? `in ${n} days` : n === 1 ? "tomorrow" : n === 0 ? "today" : `${-n} ${n === -1 ? "day" : "days"} ago`; };
const companyLogo = (c) => (c.logo ? h("img", { class: "gco-logo", src: c.logo, alt: "", width: 46, height: 46, loading: "lazy" }) : h("span", { class: "gv-tile", "aria-hidden": "true", text: c.ticker }));

export const companyRow = (c, href) => h(href ? "a" : "div", { class: "gv-agency", ...(href ? { href } : {}) }, companyLogo(c),
  h("span", { class: "gv-main" }, h("b", { text: c.name }), h("span", { class: "gv-sub", text: `${ENTITIES[c.entity]?.short || "Company"} · No. ${c.number}` }), h("span", { class: "gv-sub", text: `Founder: ${c.founder} · since ${date(c.since)}` }), h("span", { class: "gco-badge" }, stand(c.standing))));

export function companiesPage({ toast, redraw, go, gov }) {
  let d = null, one = null, openId = null, found = null, q = "";
  const load = async () => { try { d = await getJson("/api/government/business"); } catch (e) { d = { error: e.message }; } redraw(); };
  const loadOne = async () => { const id = openId; try { const r = await getJson(`/api/government/business/${id}`); if (id === openId) one = r; } catch (e) { if (id === openId) one = { error: e.message }; } redraw(); };
  const act = async (path, body) => { const r = await postJson(path, body); toast(r.message); d = null; if (openId) await loadOne(); else redraw(); return r; };
  const ask = (title, body, label, path, payload, kind = "primary") => openDialog({ title, body: h("div", { class: "form" }, ...[].concat(body).map((x) => (typeof x === "string" ? h("p", { class: "text-2", style: "margin:0", text: x }) : x))), actions: [{ label: "Cancel" }, { label, kind, onClick: async () => { await act(path, typeof payload === "function" ? payload() : payload); } }] });

  function view(el, id) {
    if (Number(id) !== openId) { openId = Number(id) || null; one = null; }
    if (openId) { oneView(el); return; }
    if (!d) { el.append(empty("Loading…")); load(); return; }
    if (d.error) { el.append(empty(d.error)); return; }
    el.append(h("div", { class: "gco-head" }, h("p", { class: "sx-desc", text: "Every company files a report and a tax return every 30 days." }),
      btn("Start a company", () => startCompany({ toast, after: async () => { d = null; redraw(); } }), "primary")));
    if (d.filings.length) el.append(section("My applications", h("div", { class: "sx-list" }, ...d.filings.map((f) => h("article", { class: "gv-card" },
      h("div", { class: "gv-top" }, h("b", { text: `${f.company} (${f.ticker})` }), badge(...FSTATUS[f.status])),
      h("span", { class: "gv-sub", text: `${f.kind === "convert" ? "Change to" : "New"} ${ENTITIES[f.entity].name} · sent ${date(f.at)} · ${f.status === "pending" ? `${money(f.fee + f.seed)} held` : "money returned"}` }),
      f.answer ? h("p", { class: "gv-text", text: f.answer }) : null,
      f.status === "pending" ? h("div", { class: "sx-extra" }, btn("Withdraw", () => ask("Withdraw it?", "All of your money comes back to your balance.", "Withdraw", `/api/government/filings/${f.id}`, { action: "withdraw" }))) : null)))));
    el.append(section("My companies", d.companies.length ? h("div", { class: "gv-grid" }, ...d.companies.map((c) => companyRow(c, `#/companies/${c.id}`))) : empty("You don't run a company yet.")));
    const input = h("input", { class: "input", placeholder: "Name, code, number or founder", "aria-label": "Look up a company", value: q, maxlength: 40, autocomplete: "off" });
    const list = found ? (found.error ? empty(found.error) : found.companies.length ? h("div", { class: "gv-grid" }, ...found.companies.map((c) => companyRow(c))) : empty("No company matches.")) : null;
    el.append(section("Look up a company", h("form", { class: "gv-check", onsubmit: async (e) => { e.preventDefault(); q = input.value.trim(); try { found = await getJson(`/api/government/registry?q=${encodeURIComponent(q)}`); } catch (err) { found = { error: err.message }; } redraw(); } },
      input, h("button", { type: "submit", class: "btn btn-secondary btn-sm", text: "Search" })), list));
    el.append(section("Kinds of companies", h("div", { class: "gco-kinds" }, ...ENTITY_KEYS.map((k) => { const E = ENTITIES[k]; return h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: E.name }), h("b", { class: "gv-price", text: money(E.form) })), h("p", { class: "gv-text", text: E.about }),
      h("ul", { class: "gco-list" }, ...E.can.map((t) => h("li", { text: t })), ...E.cant.map((t) => h("li", { class: "no", text: t }))), h("span", { class: "gv-sub", text: `Report every ${PERIOD_DAYS} days: ${money(E.report)}` })); }))));
  }

  function dueCard(title, x, about, button) {
    const open = x.state !== "ok";
    return h("article", { class: `gv-card gco-due${x.state === "late" || x.state === "stopped" ? " gco-late" : ""}` },
      h("div", { class: "gv-top" }, h("b", { text: title }), open ? h("b", { class: "gv-price", text: moneyExact(x.total) }) : badge("Up to date", "good")),
      h("span", { class: "gv-sub", text: `${new Date(x.due) < new Date() ? "Was due" : "Due"} ${date(x.due)} (${inDays(x.due)})${x.late ? ` · includes a ${moneyExact(x.late)} late fee` : ""}` }),
      h("p", { class: "gv-text", text: open ? about : `You can file the next one from ${date(new Date(new Date(x.due) - EARLY_DAYS * 864e5))}.` }),
      open && one.canFile ? h("div", { class: "sx-extra" }, button) : null);
  }
  function oneView(el) {
    el.append(h("div", { class: "sx-extra" }, h("a", { class: "btn btn-secondary btn-sm", href: "#/companies", text: "← Companies" })));
    if (!one) { el.append(empty("Loading…")); loadOne(); return; }
    if (one.error) { el.append(empty(one.error)); return; }
    const c = one.company, E = ENTITIES[c.entity], p = one.people, t = one.tax;
    el.append(h("section", { class: "bk-hero gco-cert" }, h("div", { class: "gv-head" }, companyLogo(c), h("div", { class: "gv-main" }, h("h2", { class: "gv-title", text: c.name }), h("span", { class: "gv-sub", text: `${E.name} · No. ${c.number}` }), h("span", { class: "gco-badge" }, stand(c.standing)))),
      c.description ? h("p", { class: "gv-text", text: c.description }) : null,
      h("div", { class: "gv-facts" }, fact("Founder", p.founder), fact("Formed", date(c.since)), p.cofounders.length ? fact("Co-Founders", p.cofounders.join(", ")) : null, fact("Employees", String(p.employees)), fact("Owners", String(p.holders)), fact("In its account", money(one.balance))),
      h("div", { class: "sx-extra gco-papers" }, btn("View the certificate", () => certificate(gov.data()?.government, { office: "Company Registry", title: { sole: "Certificate of Registration", llc: "Certificate of Formation", corp: "Certificate of Incorporation" }[c.entity] || "Certificate of Registration",
        name: c.name, text: `is on file as a ${E.name.toLowerCase()} and may do business on GalaxySMP under that name.`, stamp: c.standing === "stopped" ? "Suspended" : "", facts: [["Company number", c.number], ["Formed", date(c.since)], ["Founder", p.founder], ["Standing", (STANDING[c.standing] || STANDING.ok)[0]]] })))));
    if (c.standing === "stopped") el.append(h("p", { class: "sx-warn", text: "This company can't sell right now because a filing is overdue. It opens again as soon as you file." }));
    const line = (a, b, cls = "") => h("div", { class: cls }, h("span", { text: a }), h("b", { text: b }));
    el.append(section("What it files", h("div", { class: "gv-grid" },
      dueCard("Company report", one.report, "Confirms who runs the company and what it does. It's filled in already.", btn("File the report", () => {
        const desc = h("textarea", { class: "input", id: "rep-desc", rows: 2, maxlength: 200 }); desc.value = c.description || "";
        ask("Company report", [h("div", { class: "ent-bill" }, line("Company", c.name), line("Founder", p.founder), line("Employees", String(p.employees)), line("Owners", String(p.holders)), line("Report fee", moneyExact(one.report.fee)), one.report.late ? line("Late fee", moneyExact(one.report.late)) : null, line("To pay", moneyExact(one.report.total), "total")),
          field("What does it do?", desc, "Change it if it's out of date.")], "File and pay", `/api/government/business/${c.id}/report`, () => ({ description: desc.value }));
      }, "primary")),
      dueCard("Income tax", t, `Profit since ${date(t.from)}: ${moneyExact(t.profit)}. The return is filled in already.`, btn("Check and file", () => ask("Income tax return", [h("div", { class: "ent-bill" }, line("Sales and other income", moneyExact(t.income)), line("Wages, rent and other costs", `−${moneyExact(t.costs)}`), line("Profit", moneyExact(t.profit)),
        line("Tax free", moneyExact(Math.min(t.profit, TAX_FREE))), line(`Tax (${TAX_RATE_BP / 100}% of the rest)`, moneyExact(t.tax)), t.late ? line("Late fee", moneyExact(t.late)) : null, line("To pay", moneyExact(t.total), "total")),
        "Money owners put in or take out, and loans, aren't counted."], "File and pay", `/api/government/business/${c.id}/tax`, { expect: t.total }), "primary")))));
    if (one.isFounder) {
      const kinds = ENTITY_KEYS.filter((k) => k !== c.entity);
      el.append(section("Run the company", h("div", { class: "sx-extra" },
        h("a", { class: "btn btn-secondary btn-sm", href: `https://biz.galaxymc.us/#/m/${c.id}`, text: "Open it in Business" }),
        btn("Change what kind it is", () => { let to = kinds.includes("llc") ? "llc" : kinds[0]; ask("Change the kind of company", [kindPicker(to, (k) => { to = k; }, { only: kinds }), "The fee comes from the company's account. For an LLC or a corporation it's held until the government answers."], "Send it", `/api/government/business/${c.id}/convert`, () => ({ entity: to })); }))));
    }
    if (p.owners.length) el.append(section("Who owns it", h("div", { class: "gv-people" }, ...p.owners.map((o) => h("div", { class: "gv-person" }, h("b", { text: o.name }), h("span", { class: "gv-sub", text: `${o.percent}%` }))))));
    el.append(section("Every filing", one.filings.length ? h("div", { class: "sx-list" }, ...one.filings.map((f) => h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: KIND[f.kind] || f.kind }), badge(...(FSTATUS[f.status] || FSTATUS.filed))),
      h("span", { class: "gv-sub", text: [date(f.at), `by ${f.by}`, f.fee ? `${moneyExact(f.fee)} paid` : "", f.kind === "tax" ? `profit ${moneyExact(f.data.profit || 0)}` : "", f.data.what || "", f.decidedBy && f.decidedBy !== "Automatic" ? `answered by ${f.decidedBy}` : ""].filter(Boolean).join(" · ") })))) : empty("Nothing filed yet. Companies from before this system were registered for free.")));
    el.append(h("p", { class: "gv-sub", text: `A filing that's ${LATE_DAYS} days late costs a late fee. After ${STOP_DAYS} days the company can't sell until it files.` }));
  }
  return { view, reset() { d = null; one = null; } };
}
