// The public budget: where the government's money comes from and where it goes, town projects, and paying from it.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { section, empty, badge, btn } from "/gov/me.js";

const PROJECT = { proposed: ["Waiting for an answer", "wait"], funded: ["Funded, being built", "good"], declined: ["Declined", "bad"], done: ["Built", "good"] };
const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const when = (d) => (d ? new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const cents = (v) => Math.round(Number(String(v || 0).replace(/[$,\s]/g, "")) * 100) || 0;

export function budgetPage({ toast, redraw, gov }) {
  let d = null;
  const load = async () => { try { d = await getJson("/api/government/budget"); } catch (e) { d = { error: e.message }; } redraw(); };
  const act = async (path, body) => { const r = await postJson(path, body); toast(r.message || "Done."); d = null; gov.reset(); await gov.load(); return r; };
  const form = (title, kids, label, onClick) => openDialog({ title, body: h("div", { class: "bk-form" }, ...kids.filter(Boolean)), actions: [{ label: "Cancel" }, { label, kind: "primary", onClick }] });
  const amountField = (id) => h("input", { class: "input", id, inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });

  function shares(rows, total, cls) {
    if (!rows.length) return empty("Nothing in the last 30 days.");
    return h("div", { class: "bk-bud" }, ...rows.map((r) => h("div", { class: "bk-bud-row" }, h("span", { class: "bk-bud-name", text: r.label, title: r.label }),
      h("span", { class: "bk-bud-bar", "aria-hidden": "true" }, h("i", { class: cls, style: `width:${total ? Math.max(2, Math.round((r.cents / total) * 100)) : 0}%` })), h("b", { text: money(r.cents) }))));
  }
  function answer(p, action) {
    const t = h("input", { class: "input", id: "bu-ans", maxlength: 200, autocomplete: "off" }), fund = action === "fund";
    form(fund ? `Fund "${p.title}"?` : `Decline "${p.title}"?`, [h("p", { class: "gv-text", text: fund ? `${money(p.cents)} goes from the budget to ${p.by}'s checking, for ${p.town}. Everybody can see it here.` : "The mayor is told, with your answer." }), field("Message", t, fund ? "Optional." : "Tell them why. Everybody can read it.")],
      fund ? "Fund it" : "Decline", () => act(`/api/government/budget/projects/${p.id}`, { action, answer: t.value }));
  }
  function project(p) {
    const buttons = [];
    if (d.canManage && p.status === "proposed") buttons.push(btn(`Fund ${money(p.cents)}`, () => answer(p, "fund"), "primary"), btn("Decline", () => answer(p, "decline")));
    if (p.status === "funded" && (d.canManage || (d.town?.mayor && d.town.id === p.townId))) buttons.push(btn("Mark as built", () => openDialog({ title: `Is "${p.title}" built?`, body: h("p", { text: "It shows as built on the public budget." }),
      actions: [{ label: "Cancel" }, { label: "It's built", kind: "primary", onClick: () => act(`/api/government/budget/projects/${p.id}`, { action: "done" }) }] })));
    return h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: `${p.title} · ${p.town}` }), badge(...(PROJECT[p.status] || [p.status, "off"]))),
      h("span", { class: "gv-sub", text: `${money(p.cents)} · asked by ${p.by} · ${day(p.at)}` }), p.about ? h("p", { class: "gv-text", text: p.about }) : null,
      p.answer ? h("p", { class: "gv-answer", text: `Government: ${p.answer}` }) : null, buttons.length ? h("div", { class: "sx-extra" }, ...buttons) : null);
  }
  function ask() {
    const title = h("input", { class: "input", id: "bu-title", maxlength: 60, placeholder: "A park by the town hall" }), about = h("textarea", { class: "input", id: "bu-about", maxlength: 400, rows: 3, placeholder: "What you'll build and why it helps the town" }), amount = amountField("bu-need");
    form(`Ask ${d.government.name} for a project`, [field("Project", title), field("About it", about), field("How much it needs", amount, "If it's funded, the money goes to your checking, for the project. Everybody can see the request.")], "Send request",
      () => act("/api/government/budget/projects", { title: title.value, about: about.value, amount: cents(amount.value) }));
  }
  function pay() {
    const cat = h("select", { class: "input", id: "bu-cat" }, ...d.categories.filter(([k]) => k !== "projects").map(([k, l]) => h("option", { value: k, text: l })));
    const to = h("select", { class: "input", id: "bu-to" }, h("option", { value: "player", text: "A player" }), h("option", { value: "company", text: "A company" }));
    const name = h("input", { class: "input", id: "bu-name", maxlength: 32, placeholder: "Gamertag", autocomplete: "off" }), amount = amountField("bu-amt"), why = h("input", { class: "input", id: "bu-why", maxlength: 120, placeholder: "First prize, winter build contest" });
    to.addEventListener("change", () => { name.placeholder = to.value === "company" ? "Company name or code" : "Gamertag"; });
    form("Pay from the budget", [field("Category", cat), field("To", to), field("Who", name), field("Amount", amount, `The government has ${money(d.government.balance)}.`), field("What it's for", why, "Everybody can see it on the public budget.")], "Pay",
      () => act("/api/government/budget/spend", { category: cat.value, to: to.value, name: name.value, amount: cents(amount.value), purpose: why.value }));
  }
  function move(out) {
    const amount = amountField("bu-move");
    form(out ? "Take money out" : "Add money", [field("Amount", amount, out ? `To your checking. The government has ${money(d.government.balance)}.` : "From your checking.")], out ? "Take out" : "Add",
      () => act(`/api/bank/company/${d.government.id}/move`, { amount: cents(amount.value), direction: out ? "out" : "in" }));
  }

  function view(el) {
    if (!d) { el.append(empty("Loading…")); load(); return; }
    if (d.error) { el.append(empty(d.error)); return; }
    const b = d, g = b.government;
    if (!g) { el.append(empty("The budget shows here once there's a government.")); return; }
    const max = Math.max(1, ...b.weeks.map((w) => Math.max(w.income, w.spent))), founder = gov.data()?.me?.founder;
    const waiting = b.projects.filter((p) => p.status === "proposed"), rest = b.projects.filter((p) => p.status !== "proposed");
    el.append(
      h("section", { class: "bk-hero" }, h("span", { class: "sx-k", text: `${g.name}'s account` }), h("b", { class: "bk-hero-num", title: moneyExact(g.balance), text: money(g.balance) }),
        h("div", { class: "bk-hero-split" }, h("div", {}, h("span", { text: "In, 30 days" }), h("b", { class: "sx-up", text: money(b.month.income) })), h("div", {}, h("span", { text: "Out, 30 days" }), h("b", { text: money(b.month.spent) })),
          h("div", {}, h("span", { text: "All time in / out" }), h("b", { text: `${money(b.allTime.income)} / ${money(b.allTime.spent)}` })))),
      b.canManage || founder ? h("div", { class: "sx-extra" }, b.canManage ? btn("Pay from the budget", pay, "primary") : null, founder ? btn("Add money", () => move(false)) : null, founder ? btn("Take money out", () => move(true)) : null) : null,
      waiting.length ? section(`Town projects waiting (${waiting.length})`, h("div", { class: "sx-list" }, ...waiting.map(project))) : null,
      section("The last 8 weeks",
        h("div", { class: "bk-weeks", role: "img", "aria-label": b.weeks.map((w) => `Week of ${day(w.week)}: ${money(w.income)} in, ${money(w.spent)} out`).join("; ") }, ...b.weeks.map((w) => h("div", { class: "bk-week", title: `Week of ${day(w.week)}: ${money(w.income)} in, ${money(w.spent)} out` },
          h("div", { class: "bk-week-bars" }, h("i", { class: "bk-in", style: `height:${Math.round((w.income / max) * 100)}%` }), h("i", { class: "bk-out", style: `height:${Math.round((w.spent / max) * 100)}%` })), h("span", { text: day(w.week) })))),
        h("div", { class: "bk-legend" }, h("span", {}, h("i", { class: "bk-in" }), "Money in"), h("span", {}, h("i", { class: "bk-out" }), "Money out"))),
      section("Where the money comes from (30 days)", shares(b.income, b.month.income, "bk-in")), section("Where it goes (30 days)", shares(b.spending, b.month.spent, "bk-out")),
      section("Town projects", h("p", { class: "sx-desc", text: "Mayors ask the government to pay for projects in their town. Every request and answer is public." }), b.town?.mayor ? h("div", { class: "sx-extra" }, btn(`Ask for a project for ${b.town.name}`, ask, "primary")) : null,
        rest.length ? h("div", { class: "sx-list" }, ...rest.map(project)) : waiting.length ? null : empty("No project requests yet.")),
      section("Every payment", b.payments.length ? h("div", { class: "bk-tx" }, ...b.payments.map((p) => h("div", { class: "bk-txrow" }, h("div", { class: "bk-txmain" }, h("b", { text: `${p.label}: ${p.purpose}` }), h("span", { class: "sx-sub", text: [`To ${p.to}`, p.by ? `by ${p.by}` : "", when(p.at)].filter(Boolean).join(" · ") })),
        h("b", { text: `−${money(p.cents)}` })))) : empty("The government hasn't spent anything yet.")),
      h("p", { class: "gv-sub", text: "Taxes, fines, court fees and licenses go into this account. When an agency does that job, its fees go to the agency first." }));
  }
  return { view, reset() { d = null; } };
}
