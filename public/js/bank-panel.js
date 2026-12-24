// Control Panel > Economy > Bank: bank settings (property tax, savings interest, loans, cards), the totals,
// overdue property tax (waive a bill), loans that are behind, and contracts waiting for staff to decide.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money } from "/js/money.js";

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

export async function loadBankPanel(box, toast) {
  let d;
  try { d = await getJson("/api/bank/admin"); } catch (e) { box.replaceChildren(h("p", { class: "text-3 small", text: e.message })); return; }
  const s = d.settings;
  const check = (id, on) => { const c = h("input", { type: "checkbox", id }); c.checked = Boolean(on); return c; };
  const num = (id, v, step = 1) => h("input", { class: "input", id, type: "number", min: 0, step, value: String(v) });
  const taxOn = check("bk-a-tax", s.taxOn), loansOn = check("bk-a-loans", s.loansOn), cardsOn = check("bk-a-cards", s.cardsOn), cashAtm = check("bk-a-atm", s.cashAtAtm !== false);
  const free = num("bk-a-free", s.taxFreeArea), rate = num("bk-a-rate", s.taxRate / 100, 0.01), sav = num("bk-a-sav", s.savingsBp / 100, 0.1);
  // deposit limits: one amount per rank, Galaxy+, Pro+ and everyone else (empty = the default for its rank)
  const lim = s.depositLimits || {};
  const dep = (key, label, def) => { const i = h("input", { class: "input", id: `bk-a-dep-${key.replace(":", "-")}`, type: "number", min: 0, step: 1000, placeholder: String(def / 100), value: lim[key] ? String(lim[key] / 100) : "" }); i.dataset.key = key; return field(`${label} ($)`, i); };
  const depFields = [dep("base", "Everyone", d.depositDefaults.base), dep("plus", "Galaxy+", d.depositDefaults.plus), dep("pro", "Galaxy Pro+", d.depositDefaults.pro), ...d.ranks.map((r) => dep(`rank:${r.id}`, r.name, r.deposit))];
  const depositLimits = () => Object.fromEntries(depFields.map((f) => f.querySelector("input")).filter((i) => i.value.trim() && Number(i.value) > 0).map((i) => [i.dataset.key, Math.round(Number(i.value) * 100)]));
  const save = h("button", { type: "button", class: "btn btn-primary btn-sm", text: "Save bank settings", onclick: async () => {
    const r = await postJson("/api/bank/admin/settings", { taxOn: taxOn.checked, loansOn: loansOn.checked, cardsOn: cardsOn.checked, cashAtAtm: cashAtm.checked, taxFreeArea: Number(free.value), taxRate: Math.round(Number(rate.value) * 100), savingsBp: Math.round(Number(sav.value) * 100), depositLimits: depositLimits() });
    toast(r.message); loadBankPanel(box, toast);
  } });
  const t = d.totals;
  const decide = (k, pay) => openDialog({ title: pay ? "Pay the contractor?" : k.build ? "Refund the client? The rest of the build job ends too." : "Refund the company?", body: h("p", { text: pay ? `${k.contractor} gets ${money(k.pay)}.` : `${money(k.pay)} goes back to ${k.company}.` }),
    actions: [{ label: "Cancel" }, { label: pay ? "Pay" : "Refund", kind: "primary", onClick: async () => { toast((await postJson(`/api/bank/contracts/${k.id}/decide`, { pay })).message); loadBankPanel(box, toast); } }] });
  box.replaceChildren(
    h("p", { class: "small text-3", style: "margin:0 0 10px", text: `Players hold ${money(t.players)} in the bank and companies ${money(t.companies)}. Loans out: ${money(t.loans)}. Owed on ${t.cardCount} card${t.cardCount === 1 ? "" : "s"}: ${money(t.cards)}. ATMs and branch counters in the world: ${t.places || 0}.` }),
    h("div", { class: "bk-admin-grid" },
      h("label", { class: "check" }, taxOn, " Property tax"),
      field("Free area per plot (blocks)", free, "1,024 = 32 by 32."),
      field("Tax per block over that, each week ($)", rate),
      field("Savings interest per week (%)", sav),
      h("label", { class: "check" }, loansOn, " Loans"), h("label", { class: "check" }, cardsOn, " New cards"), h("label", { class: "check" }, cashAtm, " Cash only at ATMs and branches (once there is one)")),
    h("h3", { class: "sx-h", text: "Most a player can deposit at a time" }),
    h("p", { class: "small text-3", style: "margin:0 0 8px", text: "Players get the highest amount of any rank they have (or Galaxy+ / Pro+). Leave a box empty for its default, shown greyed out." }),
    h("div", { class: "bk-admin-grid" }, ...depFields),
    h("div", { class: "row-actions", style: "margin:10px 0" }, save),
    d.taxStartsAt ? h("p", { class: "small text-3", text: `Property tax bills started (or start) the week of ${fmtDate(d.taxStartsAt)}. Operators never pay.` }) : null,
    h("h3", { class: "sx-h", text: "Contracts waiting for staff" }),
    d.disputes.length ? h("div", { class: "bk-tx" }, ...d.disputes.map((k) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: `${k.title} · ${money(k.pay)}` }), h("span", { class: "sx-sub", text: `${k.build ? `Build job #${k.build}: ` : ""}${k.company}${k.ticker ? ` ($${k.ticker})` : ""} vs ${k.contractor}. Contractor: ${k.note || "no note"}. ${k.build ? "Client" : "Company"}: ${k.answer}` })),
      h("div", { class: "row-actions" }, h("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Pay contractor", onclick: () => decide(k, true) }), h("button", { type: "button", class: "btn btn-ghost btn-sm", text: k.build ? "Refund client" : "Refund company", onclick: () => decide(k, false) }))))) : h("p", { class: "small text-3", text: "None." }),
    h("h3", { class: "sx-h", text: "Unpaid property tax" }),
    d.taxes.length ? h("div", { class: "bk-tx" }, ...d.taxes.map((b) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: `${b.name} · ${money(b.cents - b.paid)} ${b.status}` }), h("span", { class: "sx-sub", text: `Week of ${fmtDate(b.week)}, ${b.area.toLocaleString("en-US")} blocks, due ${fmtDate(b.dueAt)}` })),
      h("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Waive", onclick: async () => { toast((await postJson(`/api/bank/admin/taxes/${b.id}/waive`, {})).message); loadBankPanel(box, toast); } })))) : h("p", { class: "small text-3", text: "None." }),
    h("h3", { class: "sx-h", text: "Loans" }),
    d.loans.length ? h("div", { class: "bk-tx" }, ...d.loans.map((l) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: `${l.name} · ${l.kind} loan #${l.id}` }), h("span", { class: "sx-sub", text: `${money(l.owed)} left of ${money(l.total + l.fees)} · ${l.status === "defaulted" ? "in default" : l.behind ? `${money(l.behind)} behind` : "on time"} · ends ${fmtDate(l.endsAt)}` }))))) : h("p", { class: "small text-3", text: "No loans out." }));
}
