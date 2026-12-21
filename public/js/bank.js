// #Bank: Galaxy Bank. Accounts, the Galaxy Card, loans and the credit score, company accounts, contracts and property tax.
// The rules (limits, rates, quotes) come from /js/bank-math.js, the same file the server uses.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { loanQuote, BANDS, SCORE_MIN, SCORE_MAX, CONTRACT_DAYS } from "/js/bank-math.js";

const TABS = [["home", "🏦", "Accounts"], ["card", "💳", "Card"], ["loans", "📈", "Loans"], ["business", "🏢", "Business"], ["contracts", "📝", "Contracts"]];
const TITLES = { home: "Galaxy Bank", card: "Galaxy Card", loans: "Loans and credit", business: "Business banking", contracts: "Contracts" };
const KIND_NAMES = {
  deposit: "Deposit", withdraw: "Withdrawal", transfer: "Move", sent: "Sent", received: "Received", card: "Card purchase", "card payment": "Card payment",
  loan: "Loan", "loan payment": "Loan payment", interest: "Interest", "property tax": "Property tax", sale: "Sale", invoice: "Invoice", payroll: "Payroll",
  "payroll refund": "Payroll refund", "owner draw": "To the Founder", contract: "Contract", "contract refund": "Contract refund", "profit share": "Profit share", closed: "Closed",
};
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const fmtWhen = (d) => (d ? new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const dollarsIn = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "")) * 100);
const pctOf = (bp) => `${(bp / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export function mountBank(body, { toast, bare = false } = {}) {
  body.querySelectorAll(".bk").forEach((e) => e.remove());
  const root = h("div", { class: `sx bk${bare ? " sx-bare" : ""}` });
  body.append(root);
  let tab = "home", data = null, contracts = null, companyId = null, company = null, alive = true;

  async function load() {
    try { data = await getJson("/api/bank"); }
    catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load the bank." })); return; }
    if (tab === "contracts") contracts = await getJson("/api/bank/contracts").catch(() => null);
    if (tab === "business" && companyId) company = await getJson(`/api/bank/company/${companyId}`).catch(() => null);
    draw();
  }
  const reload = () => load();
  async function act(path, payload, after) {
    const r = await postJson(path, payload);
    toast?.(r.message || "Done.");
    await (after ? after(r) : load());
    return r;
  }

  function draw() {
    if (!alive) return;
    const parts = [];
    if (!bare) parts.push(h("header", { class: "sx-appbar" },
      h("button", { type: "button", class: "sx-back", "aria-label": "Back to channels", onclick: goBack }, h("span", { "aria-hidden": "true", text: "←" }), " Back"),
      h("h1", { text: TITLES[tab] }), h("span")));
    const view = h("div", { class: "sx-view" });
    parts.push(view);
    if (!bare) parts.push(h("nav", { class: "sx-nav", "aria-label": "Bank" }, ...TABS.map(([k, ic, l]) => h("button", {
      type: "button", class: "sx-nav-btn", "aria-current": String(tab === k),
      onclick: async () => { tab = k; if (k === "contracts" && !contracts) contracts = await getJson("/api/bank/contracts").catch(() => null); draw(); root.closest("#channel-panel")?.scrollTo?.(0, 0); },
    }, h("span", { class: "sx-nav-ic", "aria-hidden": "true", text: ic }), h("span", { text: l })))));
    root.replaceChildren(...parts);
    if (!data.linked) {
      view.append(h("p", { class: "sx-warn", text: "Link your Minecraft account first (Account > Link) to open your Galaxy Bank accounts." }));
      if (tab !== "contracts") return;
    }
    ({ home: homeView, card: cardView, loans: loansView, business: businessView, contracts: contractsView })[tab](view);
  }
  function goBack() {
    if (document.body.classList.contains("cx-app")) document.getElementById("open-channels")?.click();
    else location.hash = "#chat";
  }
  const card = (label, value, sub, cls) => h("div", { class: "sx-card" }, h("span", { class: "sx-k", text: label }), h("b", { class: cls || "", text: value }), sub ? h("span", { class: "sx-sub", text: sub }) : null);
  const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind} btn-sm`, text, onclick });
  const section = (title, ...kids) => h("section", { class: "bk-sec" }, h("h3", { class: "sx-h", text: title }), ...kids);

  // ---------- Accounts ----------
  function homeView(view) {
    const a = data.accounts;
    view.append(
      h("div", { class: "sx-cards" },
        card("Checking", money(a.checking.balance), a.checking.number),
        card("Savings", money(a.savings.balance), `${pctOf(data.settings.savingsBp)} a week`),
        card("In-game cash", data.wallet == null ? "–" : money(data.wallet), "Your balance on the server")),
      h("div", { class: "sx-extra" },
        btn("Deposit", () => moneyDialog("deposit"), "primary"), btn("Withdraw", () => moneyDialog("withdraw")),
        btn("Move", () => moneyDialog("move")), btn("Send money", sendDialog)),
      scoreBox(),
      taxBox(),
      section("Recent activity", txList(data.activity, true)),
      h("p", { class: "sx-note", text: "Your bank money is safe when you're offline and works even when the server is down. Deposits come from your in-game cash (the server must be online). Withdrawals arrive in game, right away if you're online. In game: /bank." }));
  }
  function txList(rows, showAcct = false) {
    if (!rows?.length) return h("p", { class: "sx-empty", text: "Nothing here yet." });
    const names = { [data.accounts?.checking?.id]: "Checking", [data.accounts?.savings?.id]: "Savings" };
    return h("div", { class: "bk-tx" }, ...rows.map((t) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: KIND_NAMES[t.kind] || t.kind }), h("span", { class: "sx-sub", text: [t.memo, showAcct ? names[t.account] : "", fmtWhen(t.at)].filter(Boolean).join(" · ") })),
      h("b", { class: t.cents >= 0 ? "sx-up" : "", title: moneyExact(Math.abs(t.cents)), text: `${t.cents >= 0 ? "+" : "−"}${money(Math.abs(t.cents))}` }))));
  }
  function moneyDialog(kind) {
    const amount = h("input", { class: "input", id: "bk-amt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    const acct = h("select", { class: "input", id: "bk-acct" }, h("option", { value: "checking", text: `Checking (${money(data.accounts.checking.balance)})` }), h("option", { value: "savings", text: `Savings (${money(data.accounts.savings.balance)})` }));
    const to = h("select", { class: "input", id: "bk-to" }, h("option", { value: "savings", text: "Savings" }), h("option", { value: "checking", text: "Checking" }));
    const titles = { deposit: "Deposit from your in-game cash", withdraw: "Withdraw to your in-game cash", move: "Move between your accounts" };
    const label = { deposit: "Into", withdraw: "From", move: "From" }[kind];
    openDialog({
      title: titles[kind],
      body: h("div", { class: "bk-form" }, field("Amount", amount, kind === "deposit" && data.wallet != null ? `You have ${money(data.wallet)} in game.` : null), field(label, acct), kind === "move" ? field("To", to) : null),
      actions: [{ label: "Cancel" }, { label: { deposit: "Deposit", withdraw: "Withdraw", move: "Move" }[kind], kind: "primary", onClick: async () => {
        const cents = dollarsIn(amount.value);
        if (!(cents > 0)) throw new Error("Type an amount.");
        const body = kind === "deposit" ? { amount: cents, to: acct.value } : kind === "withdraw" ? { amount: cents, from: acct.value } : { amount: cents, from: acct.value, to: to.value };
        await act(`/api/bank/${kind}`, body);
      } }],
    });
  }
  function sendDialog() {
    const to = h("input", { class: "input", id: "bk-sendto", placeholder: "Gamertag, or $TICKER for a company", autocomplete: "off" });
    const amount = h("input", { class: "input", id: "bk-sendamt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    const memo = h("input", { class: "input", id: "bk-memo", maxlength: 60, placeholder: "What it's for (optional)" });
    openDialog({
      title: "Send money",
      body: h("div", { class: "bk-form" }, field("To", to), field("Amount", amount, `From your checking (${money(data.accounts.checking.balance)}). It arrives instantly.`), field("Note", memo)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
        const cents = dollarsIn(amount.value);
        if (!(cents > 0)) throw new Error("Type an amount.");
        await act("/api/bank/send", { to: to.value, amount: cents, memo: memo.value });
      } }],
    });
  }
  function scoreBox() {
    const s = data.score;
    const pos = Math.max(0, Math.min(1, (s.score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)));
    const details = h("details", { class: "bk-why" }, h("summary", { text: "What makes up your score" }),
      h("div", { class: "bk-parts" }, ...s.parts.map((p) => h("div", {}, h("span", { text: p.label }), h("b", { class: p.points > 0 ? "sx-up" : p.points < 0 ? "sx-down" : "", text: `${p.points > 0 ? "+" : ""}${p.points}` })))),
      s.history.length ? h("div", { class: "bk-parts" }, ...s.history.map((e) => h("div", {}, h("span", { text: `${e.label}${e.memo ? ` (${e.memo})` : ""} · ${fmtDate(e.at)}` }), h("b", { class: e.points > 0 ? "sx-up" : "sx-down", text: `${e.points > 0 ? "+" : ""}${e.points}` })))) : null,
      h("p", { class: "sx-note", text: "Everyone starts at 600. Paying loans and your card on time raises it; missed payments, defaults and overdue property tax lower it (old events fade over a year). A better score means bigger loans, lower interest and a higher card limit." }));
    return h("section", { class: "bk-score" },
      h("div", { class: "bk-score-top" },
        h("div", {}, h("span", { class: "sx-k", text: "Credit score" }), h("b", { class: "bk-score-num", text: String(s.score) }), h("span", { class: "bk-band", text: s.band })),
        h("div", { class: "bk-offer" }, h("span", { class: "sx-k", text: "You can borrow" }), h("b", { text: money(data.offers.loan) }), h("span", { class: "sx-sub", text: `Card limit ${money(data.offers.card)}` }))),
      h("div", { class: "bk-gauge", role: "img", "aria-label": `Score ${s.score} of ${SCORE_MAX}` }, h("i", { style: `left:${(pos * 100).toFixed(1)}%` })),
      h("div", { class: "bk-gauge-labels" }, ...[...BANDS].reverse().map((b) => h("span", { text: b.name }))),
      details);
  }
  function taxBox() {
    const t = data.taxes;
    if (!data.settings.taxOn && !t.bills.some((b) => b.status === "due" || b.status === "overdue")) return null;
    const rule = `Plots bigger than ${data.settings.taxFreeArea.toLocaleString("en-US")} blocks (32 by 32) pay ${money(data.settings.taxRate)} a week for every block over that. It's taken from your checking (then savings) each Monday.`;
    const open = t.bills.filter((b) => b.status === "due" || b.status === "overdue");
    const taxed = t.plots.filter((p) => p.tax > 0);
    if (!open.length && !taxed.length && !t.bills.length) return section("Property tax", h("p", { class: "sx-note", text: `${rule} None of your plots are big enough to pay anything.` }));
    return section("Property tax",
      ...open.map((b) => h("div", { class: `bk-bill ${b.status === "overdue" ? "bk-late" : ""}` },
        h("div", {}, h("b", { text: `Week of ${fmtDate(b.week)}: ${money(b.cents - b.paid)} ${b.status === "overdue" ? "overdue" : "due"}` }), h("span", { class: "sx-sub", text: `${b.plots.length} plot${b.plots.length === 1 ? "" : "s"}, due ${fmtDate(b.dueAt)}` })),
        btn("Pay", () => act(`/api/bank/taxes/${b.id}/pay`, {}), "primary"))),
      taxed.length ? h("div", { class: "bk-parts" }, ...taxed.map((p) => h("div", {}, h("span", { text: `${p.label || "Plot"} · ${p.area.toLocaleString("en-US")} blocks` }), h("b", { text: `${money(p.tax)} a week` })))) : null,
      h("p", { class: "sx-note", text: rule + (t.startsAt && new Date(t.startsAt) > new Date() ? ` The first bills come on ${fmtDate(t.startsAt)}.` : "") }));
  }

  // ---------- Card ----------
  function cardView(view) {
    const c = data.card;
    if (!c) {
      view.append(h("div", { class: "bk-cardart bk-cardart-empty" }, h("span", { class: "bk-brand", text: "GALAXY BANK" }), h("span", { class: "bk-cnum", text: "•••• •••• •••• ••••" }), h("span", { class: "bk-cname", text: data.name })),
        h("p", { class: "sx-desc", text: `The Galaxy Card pays in game with your bank money: shops, shop chests and Cash Registers. It spends your checking first, then a ${money(data.offers.card)} credit line (from your credit score). You get a statement every week and it's paid from your checking on the due date.` }),
        data.settings.cardsOn ? btn("Get a Galaxy Card", () => act("/api/bank/card", { action: "open" }), "primary") : h("p", { class: "sx-warn", text: "The bank isn't giving out new cards right now." }));
      return;
    }
    const mode = h("select", { class: "input", id: "bk-mode" }, h("option", { value: "backup", text: "Only when my cash runs short" }), h("option", { value: "first", text: "Always, before my cash" }));
    mode.value = c.mode;
    mode.addEventListener("change", () => act("/api/bank/card", { action: "mode", mode: mode.value }));
    view.append(
      h("div", { class: `bk-cardart ${c.frozen ? "bk-frozen" : ""}` }, h("span", { class: "bk-brand", text: "GALAXY BANK" }), h("span", { class: "bk-cnum", text: `•••• •••• •••• ${c.last4}` }), h("span", { class: "bk-cname", text: data.name }), c.frozen ? h("span", { class: "bk-flag", text: "Frozen" }) : null),
      h("div", { class: "sx-cards" },
        card("Can spend", money(c.available), "Checking plus credit left"),
        card("Owed on credit", money(c.owed), `Limit ${money(c.limit)}`),
        c.dueAt ? card("Statement", money(Math.max(0, c.statement - c.statementPaid)), `Due ${fmtDate(c.dueAt)} · minimum ${money(c.minimum)}`) : card("Next statement", fmtDate(c.nextStatement), "Every week")),
      h("div", { class: "sx-extra" },
        c.owed > 0 ? btn("Pay card", payCardDialog, "primary") : null,
        btn(c.frozen ? "Unfreeze" : "Freeze card", () => act("/api/bank/card", { action: c.frozen ? "unfreeze" : "freeze" })),
        btn("Replace card", () => confirmDo("Replace your card?", "You get a new card number and the old card stops working. Get the new one in game with /bank.", () => act("/api/bank/card", { action: "replace" })))),
      field("Pay with the card", mode, "In game, hold the card in your inventory and buy as usual. When it pays, chat shows which card was used."),
      section("Card activity", data.cardActivity.length ? h("div", { class: "bk-tx" }, ...data.cardActivity.map((t) => h("div", { class: "bk-txrow" },
        h("div", { class: "bk-txmain" }, h("b", { text: t.kind === "charge" ? t.merchant : t.kind === "payment" ? "Payment" : t.merchant }),
          h("span", { class: "sx-sub", text: [t.kind === "charge" && t.onCredit ? `${money(t.onCredit)} on credit` : "", fmtWhen(t.at)].filter(Boolean).join(" · ") })),
        h("b", { class: t.kind === "payment" ? "sx-up" : "", text: `${t.kind === "payment" ? "+" : "−"}${money(t.cents)}` })))) : h("p", { class: "sx-empty", text: "No purchases yet." })),
      h("p", { class: "sx-note", text: `A statement that isn't paid in full by its due date costs 3% interest on what's left; missing even the minimum adds a $15 fee and lowers your credit score. Paying it in full raises your score.` }));
  }
  function payCardDialog() {
    const c = data.card;
    const amount = h("input", { class: "input", id: "bk-cpay", inputmode: "decimal", placeholder: money(c.owed), autocomplete: "off" });
    openDialog({
      title: "Pay your Galaxy Card",
      body: h("div", { class: "bk-form" }, field("Amount", amount, `Leave it empty to pay everything (${money(c.owed)}). From your checking (${money(data.accounts.checking.balance)}).${c.dueAt ? ` Minimum due: ${money(c.minimum)}.` : ""}`)),
      actions: [{ label: "Cancel" }, { label: "Pay", kind: "primary", onClick: () => act("/api/bank/card/pay", amount.value.trim() ? { amount: dollarsIn(amount.value) } : {}) }],
    });
  }
  function confirmDo(title, text, fn) {
    openDialog({ title, body: h("p", { text }), actions: [{ label: "Cancel" }, { label: "Yes", kind: "primary", onClick: fn }] });
  }

  // ---------- Loans ----------
  function loanCard(l, payPath = `/api/bank/loans/${l.id}/pay`) {
    const pct = l.total ? Math.min(100, (l.paid / (l.total + l.fees)) * 100) : 0;
    return h("div", { class: `bk-loan ${l.status === "defaulted" ? "bk-late" : ""}` },
      h("div", { class: "bk-loan-top" },
        h("div", {}, h("b", { text: `${l.kind === "business" ? "Business" : "Personal"} loan #${l.id}` }), h("span", { class: "sx-sub", text: l.status === "paid" ? `Paid off ${fmtDate(l.closedAt)}` : l.status === "defaulted" ? "In default" : `${money(l.daily)} a day · ends ${fmtDate(l.endsAt)}` })),
        h("b", { text: l.status === "paid" ? "Paid" : `${money(l.owed)} left` })),
      h("div", { class: "bk-bar" }, h("i", { style: `width:${pct.toFixed(1)}%` })),
      h("span", { class: "sx-sub", text: `Borrowed ${money(l.principal)} at ${pctOf(l.rateBp)} · ${money(l.paid)} paid${l.fees ? ` · ${money(l.fees)} late fees` : ""}${l.behind > 0 && l.status === "active" ? ` · ${money(l.behind)} behind` : ""}` }),
      l.status !== "paid" ? h("div", { class: "sx-extra" }, btn("Pay it all", () => act(payPath, {}), "primary"), btn("Pay some", () => payLoanDialog(l, payPath))) : null);
  }
  function payLoanDialog(l, path) {
    const amount = h("input", { class: "input", id: "bk-lpay", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    openDialog({ title: `Pay loan #${l.id}`, body: h("div", { class: "bk-form" }, field("Amount", amount, `${money(l.owed)} left.`)),
      actions: [{ label: "Cancel" }, { label: "Pay", kind: "primary", onClick: () => act(path, { amount: dollarsIn(amount.value) }) }] });
  }
  function loanForm({ max, rateBp, terms, min, path, note, after }) {
    const amount = h("input", { class: "input", id: `bk-loan-${path.length}`, inputmode: "decimal", placeholder: money(Math.min(max, 100_000)), autocomplete: "off" });
    let days = terms[0];
    const quote = h("p", { class: "sx-prev" });
    const paint = () => {
      const c = dollarsIn(amount.value);
      if (!(c > 0)) { quote.textContent = `Borrow ${money(min)} to ${money(max)}.`; return; }
      const q = loanQuote(c, days, rateBp);
      quote.textContent = `You get ${money(q.principal)} and pay back ${money(q.total)} (${money(q.interest)} interest, ${pctOf(q.rateBp)}): about ${money(q.daily)} a day for ${days} days.`;
    };
    const chips = h("div", { class: "sx-filters" }, ...terms.map((d) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(d === days), text: `${d} days`, onclick: (e) => { days = d; chips.querySelectorAll(".sx-chip").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); paint(); } })));
    amount.addEventListener("input", paint);
    paint();
    return h("div", { class: "bk-loanform" }, field("How much?", amount), chips, quote,
      btn("Take the loan", async () => {
        const c = dollarsIn(amount.value);
        if (!(c > 0)) return toast?.("Type an amount first.");
        const q = loanQuote(c, days, rateBp);
        confirmDo("Take this loan?", `You get ${money(q.principal)} now and pay back ${money(q.total)} over ${days} days. ${note}`, () => act(path, { amount: c, days }, after));
      }, "primary"));
  }
  function loansView(view) {
    const personal = data.loans.filter((l) => l.kind === "personal"), business = data.loans.filter((l) => l.kind === "business");
    const open = personal.filter((l) => l.status === "active").length, bad = personal.some((l) => l.status === "defaulted");
    view.append(scoreBox());
    if (!data.settings.loansOn) view.append(h("p", { class: "sx-warn", text: "The bank isn't lending right now." }));
    else if (bad) view.append(h("p", { class: "sx-warn", text: "You have a loan in default. Pay it off before you can borrow again." }));
    else if (open >= data.offers.maxLoans) view.append(h("p", { class: "sx-warn", text: `You have ${data.offers.maxLoans} loans. Pay one off to borrow again.` }));
    else view.append(section(`Personal loan: up to ${money(data.offers.loan)} at ${pctOf(data.offers.rateBp)} a week`,
      loanForm({ max: data.offers.loan, rateBp: data.offers.rateBp, terms: data.offers.terms, min: data.offers.min, path: "/api/bank/loans", note: "The money goes into your checking, and each day's payment is taken from your checking (then savings). A missed payment adds a late fee and lowers your score." })));
    view.append(section("Your loans", personal.length ? h("div", { class: "sx-list" }, ...personal.map((l) => loanCard(l))) : h("p", { class: "sx-empty", text: "No loans. Good for you." })));
    if (business.length) view.append(section("Business loans you took", h("div", { class: "sx-list" }, ...business.map((l) => loanCard(l)))));
    view.append(h("p", { class: "sx-note", text: "A loan still unpaid a week after its last day goes into default: a big hit to your score, and money that comes into your accounts goes to it until it's paid. Business loans are in the Business tab." }));
  }

  // ---------- Business ----------
  function businessView(view) {
    if (!data.companies.length) {
      view.append(h("p", { class: "sx-empty", text: "You don't run a company. Start one in #Business, and its sales go into its own bank account here." }));
      return;
    }
    if (!companyId || !data.companies.some((c) => c.id === companyId)) companyId = data.companies[0].id;
    const pick = h("div", { class: "sx-filters" }, ...data.companies.map((c) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(c.id === companyId), text: `${c.name} · ${money(c.balance)}`,
      onclick: async () => { companyId = c.id; company = null; draw(); company = await getJson(`/api/bank/company/${c.id}`).catch((e) => ({ error: e.message })); draw(); } })));
    view.append(pick);
    if (!company || company.company?.id !== companyId) {
      if (!company?.error) getJson(`/api/bank/company/${companyId}`).then((r) => { company = r; draw(); }).catch((e) => { company = { error: e.message }; draw(); });
      view.append(h("p", { class: "sx-empty", text: company?.error || "Loading…" }));
      return;
    }
    const co = company, acct = co.account, loan = co.loans.find((l) => l.status !== "paid");
    view.append(
      h("div", { class: "sx-cards" },
        card("Company account", money(acct.balance), acct.number),
        card("Sales (30 days)", money(co.income30), "Into this account"),
        card("Profit sharing", co.profitShare.pct ? `${co.profitShare.pct}%` : "Off", `${co.profitShare.shareholders} shareholder${co.profitShare.shareholders === 1 ? "" : "s"}`)),
      h("div", { class: "sx-extra" },
        btn("Add money", () => companyMoveDialog("in"), "primary"),
        co.company.founder ? btn("Take out", () => companyMoveDialog("out")) : null,
        co.company.founder ? btn("Profit sharing", profitDialog) : null),
      h("p", { class: "sx-note", text: "Sales from your Cash Registers and shop chests, and invoices other companies pay, go into this account. Payroll is paid from it when it has enough. Only the Founder can take money out." }));
    const loanBox = section("Business loan");
    if (loan) loanBox.append(loanCard(loan, `/api/bank/loans/${loan.id}/pay`));
    else if (!co.company.founder) loanBox.append(h("p", { class: "sx-note", text: "Only the Founder can take a business loan." }));
    else if (!co.offer.max) loanBox.append(h("p", { class: "sx-note", text: "The bank isn't lending right now." }));
    else loanBox.append(h("p", { class: "sx-desc", text: `Up to ${money(co.offer.max)} at ${pctOf(co.offer.rateBp)} a week (from your credit score of ${co.offer.founderScore} and the company's sales).` }),
      loanForm({ max: co.offer.max, rateBp: co.offer.rateBp, terms: co.offer.terms, min: co.offer.min, path: `/api/bank/company/${co.company.id}/loan`,
        note: `It goes into the company account. ${co.offer.salesShareBp / 100}% of every sale pays it back automatically, and anything behind schedule is taken from the account once a day.`,
        after: async () => { company = await getJson(`/api/bank/company/${co.company.id}`).catch(() => null); await load(); } }));
    view.append(loanBox, section("Activity", txList(co.activity)));
  }
  function companyMoveDialog(dir) {
    const amount = h("input", { class: "input", id: "bk-coamt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    openDialog({
      title: dir === "in" ? "Add money to the company" : "Take money out",
      body: h("div", { class: "bk-form" }, field("Amount", amount, dir === "in" ? `From your checking (${money(data.accounts.checking.balance)}).` : `To your checking. The company has ${money(company.account.balance)}.`)),
      actions: [{ label: "Cancel" }, { label: dir === "in" ? "Add" : "Take out", kind: "primary", onClick: () => act(`/api/bank/company/${company.company.id}/move`, { amount: dollarsIn(amount.value), direction: dir }, async () => { company = await getJson(`/api/bank/company/${company.company.id}`); await load(); }) }],
    });
  }
  function profitDialog() {
    const pct = h("input", { class: "input", id: "bk-pct", type: "number", min: 0, max: company.profitShare.maxPct, step: 1, value: String(company.profitShare.pct) });
    openDialog({
      title: "Profit sharing",
      body: h("div", { class: "bk-form" }, field("Share of weekly sales (%)", pct, `0 turns it off. Up to ${company.profitShare.maxPct}%. Every week, that part of the company's sales income is split between all shares; shareholders get theirs in their checking and your own part stays in the company.`)),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act(`/api/bank/company/${company.company.id}/profit-share`, { pct: Number(pct.value) }, async () => { company = await getJson(`/api/bank/company/${company.company.id}`); draw(); }) }],
    });
  }

  // ---------- Contracts ----------
  function contractsView(view) {
    if (!contracts) { view.append(h("p", { class: "sx-empty", text: "Couldn't load contracts." })); return; }
    const k = contracts;
    const refresh = async () => { contracts = await getJson("/api/bank/contracts").catch(() => contracts); await load(); };
    if (k.companies.length) view.append(h("div", { class: "sx-extra" }, btn("Post a contract", postDialog, "primary")));
    const row = (c, actions = []) => h("div", { class: "bk-contract" },
      h("div", { class: "bk-loan-top" },
        h("div", {}, h("b", { text: c.title }), h("span", { class: "sx-sub", text: `${c.company.name} ($${c.company.ticker}) · ${c.status === "open" ? `${c.days} day${c.days === 1 ? "" : "s"} to finish` : statusText(c)}` })),
        h("b", { class: "sx-up", text: money(c.pay) })),
      c.description ? h("p", { class: "sx-desc", text: c.description }) : null,
      c.note ? h("p", { class: "sx-sub", text: `Contractor: ${c.note}` }) : null,
      c.answer ? h("p", { class: "sx-sub", text: `Company: ${c.answer}` }) : null,
      actions.length ? h("div", { class: "sx-extra" }, ...actions) : null);
    const mine = k.mine.filter((c) => c.status !== "done" && c.status !== "cancelled");
    if (mine.length) view.append(section("Your work", h("div", { class: "sx-list" }, ...mine.map((c) => row(c, c.status === "accepted" ? [
      btn("Mark finished", () => submitDialog(c, refresh), "primary"), btn("Drop it", () => confirmDo("Drop this contract?", "It opens again for someone else.", () => act(`/api/bank/contracts/${c.id}/drop`, {}, refresh)))] : [])))));
    const posted = k.posted;
    if (posted.length) view.append(section("Posted by your companies", h("div", { class: "sx-list" }, ...posted.map((c) => row(c,
      c.status === "submitted" ? [btn("Approve and pay", () => act(`/api/bank/contracts/${c.id}/review`, { approve: true }, refresh), "primary"), btn("Needs more work", () => rejectDialog(c, refresh))]
        : c.status === "open" ? [btn("Cancel", () => confirmDo("Cancel this contract?", "The money goes back to the company account.", () => act(`/api/bank/contracts/${c.id}/cancel`, {}, refresh)))] : [])))));
    const open = k.open.filter((c) => !c.own);
    view.append(section("Open contracts", open.length ? h("div", { class: "sx-list" }, ...open.map((c) => row(c, k.linked ? [btn("Accept", () => confirmDo(`Accept "${c.title}"?`, `You have ${c.days} day${c.days === 1 ? "" : "s"} to finish it. ${money(c.pay)} is already held by the bank and goes to your checking when ${c.company.name} approves it.`, () => act(`/api/bank/contracts/${c.id}/accept`, {}, refresh)), "primary")] : [])))
      : h("p", { class: "sx-empty", text: "No open contracts right now." })));
    const done = k.mine.filter((c) => c.status === "done" || c.status === "cancelled");
    if (done.length) view.append(section("Finished", h("div", { class: "sx-list" }, ...done.map((c) => row(c)))));
    view.append(h("p", { class: "sx-note", text: `The pay is held by the bank from the moment a contract is posted, so it's always there. If a company doesn't answer a finished contract within ${k.rules.reviewDays} days, it pays automatically. After 3 rejections, staff decide.` }));
  }
  function statusText(c) {
    return { accepted: `${c.contractor || "Someone"} is on it · due ${fmtDate(c.deadlineAt)}`, submitted: `${c.contractor} finished it · waiting for approval`, disputed: "Staff are deciding",
      done: `Paid to ${c.contractor} ${fmtDate(c.closedAt)}`, cancelled: `Closed ${fmtDate(c.closedAt)}` }[c.status] || c.status;
  }
  function postDialog() {
    const co = h("select", { class: "input", id: "bk-kco" }, ...contracts.companies.map((c) => h("option", { value: String(c.id), text: `${c.name} (${money(c.balance)} in its account)` })));
    const title = h("input", { class: "input", id: "bk-kt", maxlength: 80, placeholder: "Build a 2-story house at our shop" });
    const desc = h("textarea", { class: "input", id: "bk-kd", maxlength: 1000, rows: 3, placeholder: "Where, what it should look like, materials you give…" });
    const pay = h("input", { class: "input", id: "bk-kp", inputmode: "decimal", placeholder: "$5,000", autocomplete: "off" });
    const days = h("select", { class: "input", id: "bk-kdays" }, ...CONTRACT_DAYS.map((d) => h("option", { value: String(d), text: `${d} day${d === 1 ? "" : "s"}` })));
    days.value = "7";
    openDialog({
      title: "Post a contract",
      body: h("div", { class: "bk-form" }, field("Company", co), field("What needs doing", title), field("Details", desc), field("Pay", pay, "Taken from the company account now and held until the contract is done."), field("Time to finish", days)),
      actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: () => act("/api/bank/contracts", { company: Number(co.value), title: title.value, description: desc.value, pay: dollarsIn(pay.value), days: Number(days.value) },
        async () => { contracts = await getJson("/api/bank/contracts"); await load(); }) }],
    });
  }
  function submitDialog(c, refresh) {
    const note = h("textarea", { class: "input", id: "bk-knote", maxlength: 300, rows: 3, placeholder: "Where it is, anything they should know (optional)" });
    openDialog({ title: "Mark it finished", body: h("div", { class: "bk-form" }, field("Note for the company", note)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: () => act(`/api/bank/contracts/${c.id}/submit`, { note: note.value }, refresh) }] });
  }
  function rejectDialog(c, refresh) {
    const reason = h("textarea", { class: "input", id: "bk-kreason", maxlength: 300, rows: 3, placeholder: "What still needs doing" });
    openDialog({ title: "Send it back", body: h("div", { class: "bk-form" }, field("What's missing", reason, c.rejections >= 2 ? "This is the third time, so staff will decide." : "The contractor gets your note and can finish it.")),
      actions: [{ label: "Cancel" }, { label: "Send back", kind: "primary", onClick: () => act(`/api/bank/contracts/${c.id}/review`, { approve: false, reason: reason.value }, refresh) }] });
  }

  load();
  const timer = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) reload(); }, 60_000);
  return () => { alive = false; clearInterval(timer); root.remove(); };
}

