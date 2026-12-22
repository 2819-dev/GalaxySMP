// #Bank: the server's banks. Accounts, cards, loans and the credit score, company accounts, contracts and property tax.
// The rules (limits, rates, quotes) come from /js/bank-math.js, the same file the server uses.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { loanQuote, BANDS, SCORE_MIN, SCORE_MAX, CONTRACT_DAYS } from "/js/bank-math.js";
import { icon } from "/js/bank-icons.js";
import { governmentPage, governmentCard } from "/js/government.js";
import { networkMark, markRatio } from "/js/network-marks.js";
import { FINISHES, ACCENTS, METALS, TEXTURES, NUMBERS, FONTS, EDGES, STRENGTHS, ANGLES, GLOSSES, CARD_STARTS, STRIPES, BACK_DEFAULT, BACK_NOTE_MAX, PARTS, DESIGN_GROUPS, mergeGroups, renderCard, renderBack, cardStyle as cardStyleOf } from "/js/card-designs.js";

// [view, icon, label, group]: the app's sidebar puts them under their group
export const TABS = [["home", "bank", "Home", "Personal"], ["card", "card", "Cards", "Personal"], ["loans", "loans", "Credit", "Personal"],
  ["business", "business", "Business", "Business"], ["contracts", "contracts", "Contracts", "Business"], ["banks", "banks", "Banks", "Banks"]];
const TITLES = { home: "Bank", card: "Your cards", loans: "Credit and loans", business: "Business banking", banks: "Banks and networks", contracts: "Contracts", getcard: "Get a card", manage: "Manage", budget: "Government" };
const KIND_NAMES = {
  deposit: "Deposit", withdraw: "Withdrawal", transfer: "Move", sent: "Sent", received: "Received", card: "Card purchase", "card payment": "Card payment",
  loan: "Loan", "loan payment": "Loan payment", interest: "Interest", "property tax": "Property tax", sale: "Sale", invoice: "Invoice", payroll: "Payroll",
  "payroll refund": "Payroll refund", "owner draw": "To the Founder", contract: "Contract", "contract refund": "Contract refund", "profit share": "Profit share", closed: "Closed",
  cashback: "Cashback", "card fee": "Card fee", "card load": "Prepaid card", "atm fee": "ATM fee", "network fee": "Network fee", "loan out": "Loan given",
  "loan repaid": "Loan repaid", "interest paid": "Interest paid", "standing order": "Standing order",
  exchange: "Stock exchange", "exchange sale": "Shares sold", "exchange refund": "Stock exchange refund", "trading tax": "Trading tax", "agent license": "Agent license",
  budget: "Budget payment", government: "From the government", fee: "Fee", fine: "Fine", "sales tax": "Sales tax", agency: "Agency money", refund: "Refund", town: "Town payment",
};
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const fmtWhen = (d) => (d ? new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const dollarsIn = (v) => Math.round(Number(String(v).replace(/[$,\s]/g, "")) * 100);
const pctOf = (bp) => `${(bp / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

// Options: bare = no top bar or bottom tabs (the Galaxy Bank app has its own), tab = which view to open, onTab(tab) = told when the view changes.
export function mountBank(body, { toast, bare = false, tab: firstTab = "home", onTab = null } = {}) {
  body.querySelectorAll(".bk").forEach((e) => e.remove());
  const root = h("div", { class: `sx bk${bare ? " sx-bare" : ""}` });
  body.append(root);
  let tab = firstTab, data = null, contracts = null, companyId = null, company = null, alive = true, inst = null, cardId = null;

  async function load() {
    try { data = await getJson("/api/bank"); }
    catch (e) { root.replaceChildren(h("p", { class: "sx-empty", text: e.message || "Couldn't load the bank." })); return; }
    if (tab === "contracts") contracts = await getJson("/api/bank/contracts").catch(() => null);
    if (tab === "banks" || tab === "manage" || tab === "getcard" || (tab === "card" && inst)) inst = await getJson("/api/bank/institutions").catch(() => inst);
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
    const view = clean(h("div", { class: "sx-view" }));
    parts.push(view);
    if (!bare) parts.push(h("nav", { class: "sx-nav", "aria-label": "Bank" }, ...TABS.map(([k, ic, l]) => h("button", {
      type: "button", class: "sx-nav-btn", "aria-current": String(tab === k || (tab === "getcard" && k === "card") || (tab === "budget" && k === "banks")),
      onclick: () => go(k),
    }, h("span", { class: "sx-nav-ic" }, icon(ic, 20)), h("span", { text: l })))));
    root.replaceChildren(...parts);
    if (!data.linked) {
      view.append(h("p", { class: "sx-warn", text: "Link your Minecraft account first (Account > Link) to open your bank accounts." }));
      if (tab !== "contracts" && tab !== "budget") return;
    }
    ({ home: homeView, card: cardView, loans: loansView, business: businessView, banks: banksView, contracts: contractsView, manage: manageView, getcard: getCardView, budget: govPage.view })[tab](view);
  }
  // append() that skips empty parts (null, undefined, false), like h() does
  function clean(el) { const add = el.append.bind(el); el.append = (...kids) => add(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return el; }
  // open a view (the tabs, and the app's sidebar)
  async function go(k) {
    tab = k;
    onTab?.(k);
    if (k === "contracts" && !contracts) contracts = await getJson("/api/bank/contracts").catch(() => null);
    if (k !== "getcard") shopPick = null; else myReqs = null;
    if (k === "budget") { budget = null; govPage.reset(); govPage.open("home"); }
    if (k === "banks" || k === "manage" || k === "getcard") inst = await getJson("/api/bank/institutions").catch(() => inst);
    if (data) draw();
    root.closest("#channel-panel")?.scrollTo?.(0, 0);
    if (bare) window.scrollTo?.(0, 0);
  }
  function goBack() {
    if (document.body.classList.contains("cx-app")) document.getElementById("open-channels")?.click();
    else location.hash = "#chat";
  }
  const card = (label, value, sub, cls) => h("div", { class: "sx-card" }, h("span", { class: "sx-k", text: label }), h("b", { class: cls || "", text: value }), sub ? h("span", { class: "sx-sub", text: sub }) : null);
  const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind} btn-sm`, text, onclick });
  const section = (title, ...kids) => h("section", { class: "bk-sec" }, h("h3", { class: "sx-h", text: title }), ...kids);

  // ---------- Accounts ----------
  const goBanks = () => go("banks");
  const quick = (ic, label, onclick) => h("button", { type: "button", class: "bk-qa", onclick }, h("span", { class: "bk-qa-ic" }, icon(ic, 18)), h("span", { text: label }));
  const howItWorks = (...lines) => h("details", { class: "bk-how" }, h("summary", { text: "How it works" }), ...lines.filter(Boolean).map((t) => h("p", { text: t })));
  // three tiles under the balance: credit score, cards, and what's due. Each opens its page.
  function glance() {
    const s = data.score, list = data.cards || [], main = list[0];
    const due = [];
    for (const c of list) if (c.dueAt && c.statement - c.statementPaid > 0) due.push([c.statement - c.statementPaid, `${c.label} · ${fmtDate(c.dueAt)}`]);
    for (const b of data.taxes?.bills || []) if (b.status === "due" || b.status === "overdue") due.push([b.cents - b.paid, `Property tax · ${fmtDate(b.dueAt)}`]);
    const loanDaily = (data.loans || []).filter((l) => l.status === "active").reduce((n, l) => n + l.daily, 0);
    const tile = (ic, k, v, sub, to) => h("button", { type: "button", class: "bk-glance", onclick: () => go(to) }, h("span", { class: "bk-glance-ic" }, icon(ic, 18)),
      h("span", { class: "bk-glance-txt" }, h("span", { class: "sx-k", text: k }), h("b", { text: v }), h("span", { class: "sx-sub", text: sub })));
    return h("div", { class: "bk-glances" },
      tile("shield", "Credit score", String(s.score), `${s.band} · borrow up to ${money(data.offers.loan)}`, "loans"),
      tile("card", main ? "Main card" : "Cards", main ? `•••• ${main.last4}` : "No card yet", main ? `${main.label}${list.length > 1 ? ` · ${list.length} cards` : ""}` : "Get one: pay anywhere in game", main ? "card" : "getcard"),
      tile("check", "Due soon", due.length ? money(due.reduce((n, [c]) => n + c, 0)) : loanDaily ? `${money(loanDaily)}/day` : "Nothing due", due.length ? due.map(([, t]) => t).join(" · ") : loanDaily ? "Loan payments" : "You're all paid up", due.length && due[0][1].startsWith("Property") ? "home" : loanDaily && !due.length ? "loans" : "card"));
  }
  function homeView(view) {
    const a = data.accounts;
    const cash = data.settings.cashHere;
    const main = (data.cards || [])[0];
    view.append(
      h("section", { class: "bk-hero", style: `--cc:${data.bank.color}` },
        h("div", { class: "bk-hero-top" }, h("span", { class: "bk-hero-bank" }, ...(networkMark(data.bank.name) ? [bankEl(data.bank.name, "bk-herologo")] : [h("i", { "aria-hidden": "true" }), h("b", { text: data.bank.name })])),
          h("span", { class: "bk-hero-links" }, bare ? null : h("a", { class: "bk-link", href: "https://bank.galaxymc.us/", target: "_blank", rel: "noopener", text: "Open the app" }),
            h("button", { type: "button", class: "bk-link", text: "Change bank", onclick: goBanks }))),
        h("span", { class: "sx-k", text: "Total in the bank" }),
        h("b", { class: "bk-hero-num", title: moneyExact(a.checking.balance + a.savings.balance), text: money(a.checking.balance + a.savings.balance) }),
        h("div", { class: "bk-hero-split" },
          h("div", {}, h("span", { text: "Checking" }), h("b", { text: money(a.checking.balance) })),
          h("div", {}, h("span", { text: `Savings · ${pctOf(data.bank.savingsBp)}/wk` }), h("b", { text: money(a.savings.balance) })),
          h("div", {}, h("span", { text: "Cash in game" }), h("b", { text: data.wallet == null ? "–" : money(data.wallet) })))),
      h("div", { class: "bk-qas" },
        cash ? quick("deposit", "Deposit", () => moneyDialog("deposit")) : null,
        cash ? quick("withdraw", "Withdraw", () => moneyDialog("withdraw")) : null,
        quick("move", "Move", () => moneyDialog("move")),
        quick("send", "Send", sendDialog),
        quick("repeat", "Repeat", standingDialog),
        quick("card", main ? "Cards" : "Get a card", () => go(main ? "card" : "getcard"))),
      glance(),
      standingBox(),
      taxBox(),
      section("Recent activity", txList(data.activity, true)),
      howItWorks(
        cash ? "" : "Cash goes in and out of the bank at an ATM or a bank branch in game. Sending money, repeat payments and cards work anywhere.",
        "Your bank money is safe when you're offline and works even when the server is down. Cash is the money you carry in game; your cards pay from the bank.",
        `Your account number is ${a.checking.number}. In game, use /bank or any ATM.`));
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
      body: h("div", { class: "bk-form" }, field("Amount", amount, kind === "deposit" ? [data.wallet != null ? `You have ${money(data.wallet)} in game.` : "", data.settings.depositMax ? `Up to ${money(data.settings.depositMax)} at a time${data.settings.depositBy ? ` (${data.settings.depositBy})` : ""}.` : ""].filter(Boolean).join(" ") : null), field(label, acct), kind === "move" ? field("To", to) : null),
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
      h("p", { class: "sx-note", text: "Everyone starts at 600. Missed payments, defaults and overdue property tax lower it; old events fade over a year. A better score means bigger loans, lower interest and a higher card limit." }));
    const tips = h("div", { class: "bk-tips" }, h("b", { text: "Raise your score" }),
      ...[["Keep your account open", "+1 a day, up to +60"], ["Bank regularly", "+1 for each day you move money, up to +20"], ["Build savings", "+5 at $1K, up to +30 at $250K"],
        ["Pay your card in full", "+15 each statement"], ["Keep card use low", "+25 under 10% of your limit"], ["Pay off a loan", "+40 when it's paid on time"]]
        .map(([t, p]) => h("div", { class: "bk-tip" }, h("span", { text: t }), h("b", { class: "sx-up", text: p }))));
    return h("section", { class: "bk-score" },
      h("div", { class: "bk-score-top" },
        h("div", {}, h("span", { class: "sx-k", text: "Credit score" }), h("b", { class: "bk-score-num", text: String(s.score) }), h("span", { class: "bk-band", text: s.band })),
        h("div", { class: "bk-offer" }, h("span", { class: "sx-k", text: "You can borrow" }), h("b", { text: money(data.offers.loan) }), h("span", { class: "sx-sub", text: `Card limit ${money(data.offers.card)}` }))),
      h("div", { class: "bk-gauge", role: "img", "aria-label": `Score ${s.score} of ${SCORE_MAX}` }, h("i", { style: `left:${(pos * 100).toFixed(1)}%` })),
      h("div", { class: "bk-gauge-labels" }, ...[...BANDS].reverse().map((b) => h("span", { text: b.name }))),
      tips, details);
  }
  function taxBox() {
    const t = data.taxes;
    if (!data.settings.taxOn && !t.bills.some((b) => b.status === "due" || b.status === "overdue")) return null;
    const rule = `Plots bigger than ${data.settings.taxFreeArea.toLocaleString("en-US")} blocks (32 by 32) pay ${money(data.settings.taxRate)} a week for every block over that. It's taken from your checking (then savings) each Monday.`;
    const open = t.bills.filter((b) => b.status === "due" || b.status === "overdue");
    const taxed = t.plots.filter((p) => p.tax > 0);
    if (!open.length && !taxed.length && !t.bills.length) return null;
    return section("Property tax",
      ...open.map((b) => h("div", { class: `bk-bill ${b.status === "overdue" ? "bk-late" : ""}` },
        h("div", {}, h("b", { text: `Week of ${fmtDate(b.week)}: ${money(b.cents - b.paid)} ${b.status === "overdue" ? "overdue" : "due"}` }), h("span", { class: "sx-sub", text: `${b.plots.length} plot${b.plots.length === 1 ? "" : "s"}, due ${fmtDate(b.dueAt)}` })),
        btn("Pay", () => act(`/api/bank/taxes/${b.id}/pay`, {}), "primary"))),
      taxed.length ? h("div", { class: "bk-parts" }, ...taxed.map((p) => h("div", {}, h("span", { text: `${p.label || "Plot"} · ${p.area.toLocaleString("en-US")} blocks` }), h("b", { text: `${money(p.tax)} a week` })))) : null,
      h("div", { class: "sx-extra" }, btn("Where your tax goes", () => goGov("budget"))),
      howItWorks(rule + (t.startsAt && new Date(t.startsAt) > new Date() ? ` The first bills come on ${fmtDate(t.startsAt)}.` : "")));
  }

  function standingBox() {
    if (!data.standing?.length) return null;
    return section("Repeat payments", h("div", { class: "bk-tx" }, ...data.standing.map((o) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: `${money(o.cents)} to ${o.to}` }), h("span", { class: "sx-sub", text: [`every ${o.every === 1 ? "day" : `${o.every} days`}`, o.memo, `next ${fmtDate(o.nextAt)}`, o.fails ? `${o.fails} missed` : ""].filter(Boolean).join(" · ") })),
      btn("Cancel", () => confirmDo("Cancel this standing order?", `No more payments of ${money(o.cents)} to ${o.to}.`, () => act(`/api/bank/standing/${o.id}/cancel`, {})))))));
  }
  function standingDialog() {
    const to = h("input", { class: "input", id: "bk-soto", placeholder: "Gamertag, or $TICKER for a company", autocomplete: "off" });
    const amount = h("input", { class: "input", id: "bk-soamt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    const every = h("select", { class: "input", id: "bk-soevery" }, h("option", { value: "1", text: "Every day" }), h("option", { value: "7", text: "Every week" }), h("option", { value: "14", text: "Every 2 weeks" }), h("option", { value: "30", text: "Every 30 days" }));
    every.value = "7";
    const memo = h("input", { class: "input", id: "bk-somemo", maxlength: 60, placeholder: "Rent, wages… (optional)" });
    openDialog({
      title: "Repeat payment",
      body: h("div", { class: "bk-form" }, field("Pay", to), field("Amount", amount, "From your checking, starting today."), field("How often", every), field("Note", memo)),
      actions: [{ label: "Cancel" }, { label: "Set it up", kind: "primary", onClick: async () => {
        const cents = dollarsIn(amount.value);
        if (!(cents > 0)) throw new Error("Type an amount.");
        await act("/api/bank/standing", { to: to.value, amount: cents, every: Number(every.value), memo: memo.value });
      } }],
    });
  }

  // ---------- Cards ----------
  // A card: its bank's design for that card type (background, artwork, foil), or a plain gradient in the card's color.
  // the network's wordmark when it has one, otherwise its name
  const netEl = (network, fallback) => {
    const svg = networkMark(network);
    if (!svg) return h("span", { class: "bk-net", text: network || fallback || "" });
    const el = h("span", { class: "bk-net bk-netmark", title: network, role: "img", "aria-label": network, style: `--mr:${markRatio(network).toFixed(3)}` });
    el.innerHTML = svg; // our own fixed artwork
    return el;
  };
  // a bank's logo when it has one (sized by --mh, the height), otherwise its name in capitals
  const bankEl = (bank, cls = "bk-brand") => {
    const svg = networkMark(bank);
    if (!svg) return h("span", { class: cls, text: (bank || "Bank").toUpperCase() });
    const el = h("span", { class: `${cls} bk-bankmark`, title: bank, role: "img", "aria-label": bank, style: `--mr:${markRatio(bank).toFixed(3)}` });
    el.innerHTML = svg; // our own fixed artwork
    return el;
  };
  // classes for the layout choices that differ from the usual card (none at all for a usual card)
  const partClasses = (st) => PARTS.filter((p) => st[p.key] && st[p.key] !== p.def).map((p) => ` bk-p-${p.key}-${st[p.key]}`).join("");
  const cardArt = (c, small = false) => {
    const look = c.design ? renderCard(c.design, c.bank || "") : null;
    const st = look?.style || {};
    const parts = partClasses(st);
    const el = clean(h("div", { class: `bk-cardart ${small ? "bk-cardart-sm" : ""} ${c.frozen ? "bk-frozen" : ""} ${look ? "bk-designed" : ""} ${st.font ? `bk-font-${st.font}` : ""} ${st.edge && st.edge !== "none" ? `bk-edge-${st.edge}` : ""}${parts}`, style: `--cc:${c.color || "#2457eb"}` }));
    if (look) {
      el.style.background = look.bg;
      el.style.color = look.ink;
      el.style.setProperty("--chip", look.chip);
      el.style.setProperty("--tone", look.tone);
      if (look.svg) {
        const art = h("div", { class: "bk-cardsvg" });
        art.innerHTML = look.svg; // drawn from our own fixed parts list
        el.append(art);
      }
    }
    const num = st.number === "none" || st.numSide === "back" ? "" : st.number === "last4" || small ? `•••• ${c.last4}` : `•••• •••• •••• ${c.last4}`;
    el.append(
      h("span", { class: "bk-ctop" }, bankEl(c.bank),
        c.retired ? h("span", { class: "bk-flag", text: "Stopped" }) : c.frozen ? h("span", { class: "bk-flag", text: "Frozen" }) : c.primary && !small ? h("span", { class: "bk-flag", text: "Main card" }) : null),
      small || st.chip === false ? (small ? null : h("i", { class: "bk-chip bk-chip-off", "aria-hidden": "true" })) : h("span", { class: "bk-chiprow" }, h("i", { class: "bk-chip", "aria-hidden": "true" }),
        st.contactless === false ? null : h("i", { class: "bk-nfc", "aria-hidden": "true" })),
      h("span", { class: `bk-cnum${num ? "" : " bk-cnum-off"}`, text: num || "\u00a0" }),
      h("span", { class: "bk-cfoot" }, h("span", { class: "bk-cname", text: small ? c.label : `${data?.name || ""}`.toUpperCase() || c.label }),
        netEl(c.network, c.kindName)));
    return el;
  };
  // The back of a card: magnetic stripe, signature strip with the security code, the bank's words, and the marks.
  const cardBack = (c) => {
    const look = c.design ? renderBack(c.design, c.bank || "") : null;
    const b = look?.back || BACK_DEFAULT;
    const st = look?.style || {};
    const el = clean(h("div", { class: `bk-cardart bk-cardback ${look ? "bk-designed" : ""} ${st.font ? `bk-font-${st.font}` : ""}${partClasses(st)}`, style: `--cc:${c.color || "#2457eb"}`, "aria-hidden": "true" }));
    if (look) {
      el.style.background = look.bg;
      el.style.color = b.textColor || look.ink;
      el.style.setProperty("--tone", look.tone);
      if (look.svg) { const art = h("div", { class: "bk-cardsvg" }); art.innerHTML = look.svg; el.append(art); }   // drawn from our own fixed parts list
    }
    const stripe = look ? look.stripe : STRIPES[0].bg;
    if (stripe) { const st = h("i", { class: "bk-stripe" }); st.style.background = stripe; el.append(st); }
    const bank = c.bank || "the bank";
    el.append(
      b.sign ? h("span", { class: "bk-signrow" }, h("span", { class: "bk-sign" }, h("small", { text: "AUTHORIZED SIGNATURE" }), h("em", { text: data?.name || "" })), h("span", { class: "bk-cvv", text: "•••" })) : h("span", { class: "bk-signrow bk-signrow-off" }),
      st.numSide === "back" || st.numSide === "both" ? h("span", { class: "bk-cnum bk-backnum", text: st.number === "last4" ? `•••• ${c.last4}` : `•••• •••• •••• ${c.last4}` }) : null,
      h("span", { class: `bk-backnote${(b.note || "").length > 200 ? " bk-backnote-xl" : (b.note || "").length > 110 ? " bk-backnote-l" : ""}`, text: b.note || `This card is issued by ${bank} and stays its property. If found, please return it to any ${bank} branch or ATM.` }),
      h("span", { class: "bk-backfoot" }, bankEl(c.bank, "bk-brand bk-backbank"), h("i", { class: "bk-holo" }), netEl(c.network, c.kindName)));
    return el;
  };
  // A big card you can turn over: tap it (or the Flip button), or drag it sideways. At rest the front is drawn flat,
  // exactly as before; the 3D only switches on while it turns or shows its back.
  function flipCard(c, startBack = false) {
    const front = cardArt(c), back = cardBack(c);
    const inner = h("div", { class: "bk-flip-in" }, front, back);
    const box = h("div", { class: "bk-flip", role: "group", "aria-label": "Card, front and back" }, inner);
    let angle = 0, dragging = null;
    const rest = () => { if (((angle % 360) + 360) % 360 === 0) { box.classList.remove("is-3d"); inner.style.transform = ""; angle = 0; } };
    const turnTo = (a, animate = true) => { box.classList.add("is-3d"); inner.style.transition = animate ? "" : "none"; angle = a; requestAnimationFrame(() => { inner.style.transform = `rotateY(${angle}deg)`; }); if (!animate) rest(); };
    inner.addEventListener("transitionend", rest);
    if (startBack) { box.classList.add("is-3d"); angle = 180; inner.style.transform = "rotateY(180deg)"; }
    const flip = () => turnTo(Math.round(angle / 180) * 180 + 180);
    box.addEventListener("pointerdown", (e) => { dragging = { x: e.clientX, a: angle, moved: false }; box.setPointerCapture?.(e.pointerId); });
    box.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragging.x;
      if (!dragging.moved && Math.abs(dx) < 6) return;
      dragging.moved = true; box.classList.add("is-3d"); inner.style.transition = "none";
      angle = dragging.a + dx * 0.7; inner.style.transform = `rotateY(${angle}deg)`;
    });
    const end = () => { if (!dragging) return; const d = dragging; dragging = null; if (!d.moved) return flip(); inner.style.transition = ""; turnTo(Math.round(angle / 180) * 180); };
    box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    box.tabIndex = 0;
    const btnEl = h("button", { type: "button", class: "bk-flipbtn", onclick: flip }, h("span", { "aria-hidden": "true", text: "⟲ " }), "Flip card");
    const wrap = h("div", { class: "bk-flipwrap" }, box, btnEl);
    wrap.flip = flip;
    return wrap;
  }
  function cardView(view) {
    const list = data.cards || [];
    if (!list.length) {
      view.append(h("div", { class: "bk-empty-card" }, h("div", { class: "bk-cardart bk-cardart-empty", style: `--cc:${data.bank.color}` }, h("span", { class: "bk-brand", text: data.bank.name.toUpperCase() }), h("span", { class: "bk-cnum", text: "•••• •••• •••• ••••" }), h("span", { class: "bk-cname", text: data.name })),
        h("p", { class: "sx-desc", text: "Pay anywhere in game with a card: keep it in your inventory and buy as usual." }),
        data.settings.cardsOn ? btn("Get a card", () => go("getcard"), "primary") : h("p", { class: "sx-warn", text: "The bank isn't giving out new cards right now." })));
      return;
    }
    if (!cardId || !list.some((c) => c.id === cardId)) cardId = list[0].id;
    const c = list.find((x) => x.id === cardId);
    if (list.length > 1 || data.settings.cardsOn) view.append(h("div", { class: "bk-wallet" }, ...list.map((x) => h("button", { type: "button", class: "bk-walletbtn", "aria-pressed": String(x.id === cardId), "aria-label": `${x.label} ending ${x.last4}`, onclick: () => { cardId = x.id; draw(); } }, cardArt(x, true))),
      list.length < 6 && data.settings.cardsOn ? h("button", { type: "button", class: "bk-walletadd", onclick: () => go("getcard") }, h("span", { "aria-hidden": "true", text: "+" }), h("span", { text: "Get a card" })) : null));
    // one line under the card: what it is, and what it gives
    const about = [c.label, c.kindName, c.cashbackBp ? `${pctOf(c.cashbackBp)} back` : "", c.weeklyFee ? `${money(c.weeklyFee)}/wk` : ""].filter(Boolean).join(" · ");
    const credit = c.kind === "combo" || c.kind === "credit" || c.kind === "charge";
    const facts = [card("Can spend", money(c.available), c.dailyLimit != null ? `Daily limit ${money(c.dailyLimit)} · ${money(c.spentToday || 0)} used` : c.from)];
    if (credit) facts.push(card(c.kind === "charge" ? "Owed this week" : "Owed", money(c.owed), c.dueAt ? `${money(Math.max(0, c.statement - c.statementPaid))} due ${fmtDate(c.dueAt)}` : c.kind === "charge" ? "Paid in full weekly" : `Limit ${money(c.limit)}`));
    else if (c.kind === "prepaid") facts.push(card("On the card", money(c.balance), "Load it from checking"));
    else if (c.owed > 0) facts.push(card("Owed", money(c.owed), c.dueAt ? `Due ${fmtDate(c.dueAt)}` : "On the weekly statement"));
    const acts = cardActivityFor(c.id);
    const mode = h("select", { class: "input", id: "bk-mode" }, h("option", { value: "first", text: "Always, before my cash" }), h("option", { value: "backup", text: "Only when my cash runs short" }));
    mode.value = c.mode;
    mode.addEventListener("change", () => act("/api/bank/card", { action: "mode", card: c.id, mode: mode.value }));
    view.append(
      h("div", { class: "bk-stage" }, flipCard(c), h("p", { class: "bk-about", text: about })),
      c.retired ? h("p", { class: "bk-note bk-late", text: `${c.bank} stopped this card. It can't be used any more, and it closes by itself once the ${money(c.owed)} owed is paid off.` }) : null,
      c.retired ? h("div", { class: "bk-qas" }, c.owed > 0 ? quick("check", "Pay", () => payCardDialog(c)) : null) : h("div", { class: "bk-qas" },
        c.owed > 0 ? quick("check", "Pay", () => payCardDialog(c)) : null,
        c.kind === "prepaid" ? quick("plus", "Load", () => loadDialog(c, "load")) : null,
        quick(c.frozen ? "unfreeze" : "freeze", c.frozen ? "Unfreeze" : "Freeze", () => act("/api/bank/card", { action: c.frozen ? "unfreeze" : "freeze", card: c.id })),
        quick("settings", "Settings", () => cardSettings(c))),
      h("div", { class: "sx-cards bk-two" }, ...facts),
      c.perks ? h("p", { class: "bk-perks", text: c.perks }) : null,
      c.retired ? null : field("Pay with this card", mode),
      section("Card activity", acts.length ? h("div", { class: "bk-tx" }, ...acts.map((t) => h("div", { class: "bk-txrow" },
        h("div", { class: "bk-txmain" }, h("b", { text: t.kind === "payment" ? "Payment" : t.merchant }),
          h("span", { class: "sx-sub", text: [t.kind === "charge" && t.onCredit ? `${money(t.onCredit)} on credit` : "", fmtWhen(t.at)].filter(Boolean).join(" · ") })),
        h("b", { class: t.kind === "payment" || t.kind === "load" ? "sx-up" : "", text: `${t.kind === "payment" || t.kind === "load" ? "+" : "−"}${money(t.cents)}` })))) : h("p", { class: "sx-empty", text: "No purchases yet." })),
      howItWorks("In game, keep the card in your inventory and buy as usual (shops, shop chests and Cash Registers). Your main card pays first when you carry more than one.",
        "Every card gets a weekly statement for anything it owes, paid from your checking on the due date. Not paying it in full costs 3% interest on what's left; missing even the minimum adds a $15 fee and lowers your credit score. A charge card that isn't paid in full is frozen until it is."));
  }
  // The less used card actions, in one place
  function cardSettings(c) {
    const row = (title, sub, onClick, danger) => h("button", { type: "button", class: `bk-setrow${danger ? " bk-danger" : ""}`, onclick: onClick }, h("b", { text: title }), sub ? h("span", { class: "sx-sub", text: sub }) : null);
    const d = openDialog({
      title: `${c.label} ••${c.last4}`,
      body: h("div", { class: "bk-setlist" },
        !c.primary ? row("Make it my main card", "It pays first when you carry more than one", () => { d?.close?.(); act("/api/bank/card", { action: "primary", card: c.id }); }) : null,
        row(c.dailyLimit != null ? "Change daily limit" : "Set a daily limit", c.dailyLimit != null ? `Now ${money(c.dailyLimit)} a day` : "No limit now", () => { d?.close?.(); limitDialog(c); }),
        c.kind === "prepaid" && c.balance > 0 ? row("Move money back", `${money(c.balance)} on the card`, () => { d?.close?.(); loadDialog(c, "unload"); }) : null,
        row("Replace the card", "New number; the old card stops working", () => { d?.close?.(); confirmDo("Replace this card?", "You get a new card number and the old card stops working. Get the new one in game with /bank > Cards.", () => act("/api/bank/card", { action: "replace", card: c.id })); }),
        row("Close the card", c.owed > 0 ? `Pay the ${money(c.owed)} owed first` : "It stops working for good", () => { d?.close?.(); confirmDo(`Close ${c.label}?`, c.owed > 0 ? `Pay the ${money(c.owed)} owed first.` : c.balance > 0 ? `The ${money(c.balance)} on it goes back to your checking.` : "It stops working for good.", () => act("/api/bank/card", { action: "close", card: c.id })); }, true)),
      actions: [{ label: "Done" }],
    });
  }
  // The card designer, for a bank's card types (players don't design cards: every card of a type looks the same, like a real bank's).
  // The card designer: a ready-made look, or customize everything in tidy, folding sections. One live preview.
  function designDialog(c, { product, onSave }) {
    const style = { ...(cardStyleOf(c.design) || cardStyleOf(CARD_STARTS[0].style)) };
    const preview = h("div", { class: "bk-dpreview" });
    const paints = [];
    let showBack = false;
    const paint = () => { preview.replaceChildren(flipCard({ ...c, design: { ...style }, frozen: false, primary: false }, showBack)); paints.forEach((f) => f()); };
    const sideTabs = h("div", { class: "bk-dside", role: "tablist" }, ...[["front", "Front"], ["back", "Back"]].map(([k, l]) => h("button", { type: "button", role: "tab", class: "sx-chip", "data-side": k, text: l,
      onclick: () => { showBack = k === "back"; paint(); } })));
    paints.push(() => sideTabs.querySelectorAll("[data-side]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.side === "back") === showBack))));
    const setBack = (patch) => { showBack = true; set({ back: { ...BACK_DEFAULT, ...(style.back || {}), ...patch } }); };
    const backChoose = (key, items, render, cls = "") => {
      const el = h("div", { class: `bk-dopts ${cls}` }, ...items.map((it) => h("button", { type: "button", class: "bk-dopt", "data-id": it.id, title: it.name, "aria-label": it.name, onclick: () => setBack({ [key]: it.id }) }, render(it))));
      paints.push(() => el.querySelectorAll("[data-id]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === String((style.back || BACK_DEFAULT)[key])))));
      return el;
    };
    const set = (patch) => { Object.assign(style, patch); Object.assign(style, cardStyleOf(style)); paint(); };
    const nameOf = (list, id) => list.find((x) => x.id === id)?.name || "";
    const named = h("span", { class: "bk-dname" });
    paints.push(() => { named.textContent = [nameOf(FINISHES, style.finish), style.texture !== "none" ? nameOf(TEXTURES, style.texture) : "", style.accent !== "none" ? nameOf(ACCENTS, style.accent) : "", nameOf(METALS, style.metal)].filter(Boolean).join(" · "); });
    // a row of choices; render(item) draws each one
    const choose = (key, items, render, cls = "") => {
      const el = h("div", { class: `bk-dopts ${cls}` }, ...items.map((it) => h("button", { type: "button", class: "bk-dopt", "data-id": it.id, title: it.name, "aria-label": it.name, onclick: () => set({ [key]: it.id }) }, render(it))));
      paints.push(() => el.querySelectorAll("[data-id]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === String(style[key])))));
      return el;
    };
    const pills = (key, items) => choose(key, items, (it) => h("span", { class: "bk-dpill", text: it.name }), "bk-dopts-pills");
    const toggleRow = (key, label) => { const b = h("button", { type: "button", class: "bk-switch", role: "switch", "aria-label": label, onclick: () => set({ [key]: !style[key] }) }, h("i"));
      paints.push(() => b.setAttribute("aria-checked", String(style[key] !== false))); return h("div", { class: "bk-dtoggle" }, h("span", { text: label }), b); };
    const finishDot = (f) => { const x = h("span", { class: `bk-dsw${f.custom ? " bk-dsw-custom" : ""}` }); if (f.custom) x.append(icon("plus", 16)); else x.style.background = f.bg; return x; };
    const metalDot = (m) => { const x = h("span", { class: "bk-dsw bk-dsw-sm" }); x.style.background = m.chip; return h("span", { class: "bk-dmetal" }, x, h("small", { text: m.name })); };
    // small previews of a texture or accent on the current finish
    const mini = (patch, label) => { const holder = h("span", { class: "bk-dtile" }); const draw = () => { const r = renderCard({ ...style, ...patch, strength: "normal" }, c.bank || ""); holder.style.background = r.bg; holder.innerHTML = r.svg; }; draw(); paints.push(draw); return h("span", { class: "bk-dtilewrap" }, holder, h("small", { text: label })); };
    const sec = (title, open, ...kids) => { const d = h("details", { class: "bk-dsec" }, h("summary", {}, h("b", { text: title }), h("span", { class: "bk-dsum" })), h("div", { class: "bk-dsecbody" }, ...kids)); d.open = open; return d; };
    const c1 = h("input", { type: "color", class: "bk-dcolor", value: style.c1 || "#1b2a6b", "aria-label": "First colour" });
    const c2 = h("input", { type: "color", class: "bk-dcolor", value: style.c2 || "#2457eb", "aria-label": "Second colour" });
    const c3 = h("input", { type: "color", class: "bk-dcolor", value: style.c3 || "#7a3cf0", "aria-label": "Middle colour" });
    const withMid = () => (style.c3 ? { c3: c3.value } : {});
    c1.addEventListener("input", () => set({ finish: "custom", c1: c1.value, c2: c2.value, ...withMid() }));
    c2.addEventListener("input", () => set({ finish: "custom", c1: c1.value, c2: c2.value, ...withMid() }));
    c3.addEventListener("input", () => set({ finish: "custom", c1: c1.value, c2: c2.value, c3: c3.value }));
    const midLabel = h("label", {}, c3, h("small", { text: "Middle" }));
    const midBtn = h("button", { type: "button", class: "bk-dpill bk-dmid", onclick: () => { if (style.c3) { delete style.c3; set({}); } else set({ finish: "custom", c1: c1.value, c2: c2.value, c3: c3.value }); } });
    paints.push(() => { midLabel.hidden = !style.c3; midBtn.textContent = style.c3 ? "Remove middle colour" : "Add a middle colour"; });
    const customBox = h("div", { class: "bk-dcustombox" },
      h("div", { class: "bk-dcolors" }, h("label", {}, c1, h("small", { text: "Colour 1" })), midLabel, h("label", {}, c2, h("small", { text: "Colour 2" })), midBtn),
      h("div", { class: "bk-drow" }, h("b", { text: "Direction" }), pills("angle", ANGLES)),
      h("div", { class: "bk-drow" }, h("b", { text: "Text" }), pills("ink", [{ id: "light", name: "Light text" }, { id: "dark", name: "Dark text" }])));
    paints.push(() => { customBox.hidden = style.finish !== "custom"; });
    const looks = h("div", { class: "bk-dlooks" }, ...CARD_STARTS.map((t) => h("button", { type: "button", class: "bk-dlook", "data-look": t.id, onclick: () => set({ ...cardStyleOf(t.style) }) },
      cardArt({ bank: c.bank, last4: c.last4 || "0000", label: t.name, network: c.network || "", design: t.style }, true), h("span", { text: t.name }))));
    paints.push(() => looks.querySelectorAll("[data-look]").forEach((b) => { const t = cardStyleOf(CARD_STARTS.find((x) => x.id === b.dataset.look).style); b.setAttribute("aria-pressed", String(Object.keys(t).every((k) => t[k] === style[k]))); }));
    const random = () => { const r = (l) => l[Math.floor(Math.random() * l.length)].id; set({ finish: r(FINISHES.filter((f) => !f.custom)), texture: Math.random() < 0.5 ? "none" : r(TEXTURES), accent: r(ACCENTS), metal: r(METALS), font: r(FONTS), edge: Math.random() < 0.6 ? "none" : r(EDGES), gloss: Math.random() < 0.6 ? "none" : r(GLOSSES) }); };
    const backNote = h("textarea", { class: "input bk-dnotebox", maxlength: BACK_NOTE_MAX, rows: 3, placeholder: `This card is issued by ${c.bank || "the bank"}…` });
    backNote.value = style.back?.note || "";
    const noteCount = h("small", { class: "sx-sub" });
    paints.push(() => { noteCount.textContent = `${backNote.value.length} / ${BACK_NOTE_MAX}`; });
    backNote.addEventListener("input", () => { style.back = { ...BACK_DEFAULT, ...(style.back || {}), note: backNote.value }; showBack = true; paint(); });
    const signBtn = h("button", { type: "button", class: "bk-switch", role: "switch", "aria-label": "Signature strip", onclick: () => setBack({ sign: !(style.back || BACK_DEFAULT).sign }) }, h("i"));
    paints.push(() => signBtn.setAttribute("aria-checked", String((style.back || BACK_DEFAULT).sign !== false)));
    const backMini = (patch, label) => { const holder = h("span", { class: "bk-dtile" }); const draw = () => { const r = renderBack({ ...style, back: { ...BACK_DEFAULT, ...(style.back || {}), ...patch } }, c.bank || ""); holder.style.background = r.bg; holder.innerHTML = r.svg; }; draw(); paints.push(draw); return h("span", { class: "bk-dtilewrap" }, holder, h("small", { text: label })); };
    const backSec = sec("Back of the card", false,
      h("p", { class: "sx-sub", text: "Cards have two sides. Turn the preview over by tapping it, or with Front and Back above it." }),
      h("div", { class: "bk-drow" }, h("b", { text: "Colour" })),
      backChoose("finish", [{ id: "same", name: "Same as the front", custom: false, same: true }, ...FINISHES.filter((f) => !f.custom)], (f) => { if (f.same) return h("span", { class: "bk-dpill", text: "Same as front" }); const x = h("span", { class: "bk-dsw" }); x.style.background = f.bg; return x; }, "bk-dopts-dots"),
      h("div", { class: "bk-drow" }, h("b", { text: "Accent" })),
      backChoose("accent", ACCENTS, (a) => backMini({ accent: a.id }, a.name), "bk-dopts-tiles"),
      h("div", { class: "bk-drow" }, h("b", { text: "Magnetic stripe" })),
      backChoose("stripe", STRIPES, (t) => h("span", { class: "bk-dpill", text: t.name }), "bk-dopts-pills"),
      h("div", { class: "bk-dtoggle" }, h("span", { text: "Signature strip and security code" }), signBtn),
      h("label", { class: "bk-drow bk-dnote" }, h("b", { text: "Words on the back" }), backNote, noteCount));
    backSec.addEventListener("toggle", () => { if (backSec.open && !showBack) { showBack = true; paint(); } });
    // Layout: every part's place and size, from the PARTS list (the first choice of each is the usual card)
    const partRow = (p) => {
      const el = h("div", { class: "bk-dopts bk-dopts-pills" }, ...p.opts.map((o) => h("button", { type: "button", class: "bk-dopt", "data-id": o.id, onclick: () => { if (p.key === "numSide") showBack = o.id === "back"; if (o.id === p.def) { delete style[p.key]; set({}); } else set({ [p.key]: o.id }); } }, h("span", { class: "bk-dpill", text: o.name }))));
      paints.push(() => el.querySelectorAll("[data-id]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === (style[p.key] || p.def)))));
      return h("div", { class: "bk-drow bk-dpart" }, h("small", { text: p.label }), el);
    };
    const groups = [...new Set(PARTS.map((p) => p.group))];
    // a colour you can pick, or leave on Auto (the finish or metal decides)
    const colourPick = (label, get, put, fallback) => {
      const inp = h("input", { type: "color", class: "bk-dcolor", "aria-label": label });
      const auto = h("button", { type: "button", class: "bk-dpill bk-dauto", text: "Auto", onclick: () => put(null) });
      inp.addEventListener("input", () => put(inp.value));
      paints.push(() => { const v = get(); inp.value = v || fallback(); auto.setAttribute("aria-pressed", String(!v)); });
      return h("div", { class: "bk-dcolorpick" }, h("small", { text: label }), inp, auto);
    };
    const colourSet = (key) => (v) => { if (v) set({ [key]: v }); else { delete style[key]; set({}); } };
    const layoutSec = sec("Layout: move and resize parts", false,
      h("p", { class: "sx-sub", text: "Pick where each part goes and how big it is. The card number can go on the front, the back or both." }),
      ...groups.map((g) => h("div", { class: "bk-dgroup" }, h("b", { text: g }), ...PARTS.filter((p) => p.group === g).map(partRow))));
    const coloursSec = sec("Colours of the lettering and accent", false,
      colourPick("Lettering (front)", () => style.textColor, colourSet("textColor"), () => renderCard(style, c.bank || "").ink.slice(0, 7)),
      colourPick("Accent", () => style.accentColor, colourSet("accentColor"), () => renderCard(style, c.bank || "").tone),
      colourPick("Lettering (back)", () => style.back?.textColor, (v) => { const b = { ...BACK_DEFAULT, ...(style.back || {}) }; if (v) b.textColor = v; else delete b.textColor; showBack = true; style.back = b; set({}); }, () => renderCard(style, c.bank || "").ink.slice(0, 7)));
    const custom = h("div", { class: "bk-dcustom" },
      sec("Colour and finish", true, choose("finish", FINISHES, finishDot, "bk-dopts-dots"), customBox),
      sec("Texture", false, choose("texture", TEXTURES, (t) => mini({ texture: t.id, accent: "none" }, t.name), "bk-dopts-tiles")),
      sec("Accent", false, choose("accent", ACCENTS, (a) => mini({ accent: a.id, texture: "none" }, a.name), "bk-dopts-tiles"), h("div", { class: "bk-drow" }, h("b", { text: "Strength" }), pills("strength", STRENGTHS))),
      sec("Metal", false, choose("metal", METALS, metalDot, "bk-dopts-metals")),
      sec("Layout and lettering", false,
        h("div", { class: "bk-drow" }, h("b", { text: "Card number" }), pills("number", NUMBERS)),
        h("div", { class: "bk-drow" }, h("b", { text: "Lettering" }), pills("font", FONTS)),
        h("div", { class: "bk-drow" }, h("b", { text: "Edge" }), pills("edge", EDGES)),
        h("div", { class: "bk-drow" }, h("b", { text: "Shine" }), pills("gloss", GLOSSES)),
        toggleRow("chip", "Chip"), toggleRow("contactless", "Contactless mark")),
      layoutSec, coloursSec,
      backSec,
      h("div", { class: "sx-extra" }, btn("Surprise me", random), btn("Start over", () => set({ ...cardStyleOf(CARD_STARTS[0].style) }))));
    custom.hidden = true;
    const tabs = h("div", { class: "bk-dtabs", role: "tablist" });
    const panes = { looks, custom };
    [["looks", "Ready-made"], ["custom", "Customize"]].forEach(([k, l], i) => tabs.append(h("button", { type: "button", role: "tab", class: "bk-dtab", "aria-selected": String(i === 0), text: l,
      onclick: (e) => { tabs.querySelectorAll(".bk-dtab").forEach((t) => t.setAttribute("aria-selected", String(t === e.currentTarget))); Object.entries(panes).forEach(([pk, el]) => { el.hidden = pk !== k; }); } })));
    paint();
    openDialog({
      title: `Design ${product}`,
      body: h("div", { class: "bk-designer2" }, h("div", { class: "bk-dstage" }, sideTabs, preview, named), tabs, looks, custom,
        h("p", { class: "sx-note", text: "Every card of this type looks like this, new ones and ones already out. Save the card type to keep it." })),
      actions: [{ label: "Cancel" }, { label: "Use this design", kind: "primary", onClick: () => onSave(cardStyleOf(style)) }],
    });
  }
  const cardActivityFor = (id) => (data.cardActivity || []).filter((t) => t.card === id || (t.card == null && id === data.cards?.[0]?.id));
  function payCardDialog(c) {
    const amount = h("input", { class: "input", id: "bk-cpay", inputmode: "decimal", placeholder: money(c.owed), autocomplete: "off" });
    openDialog({
      title: `Pay ${c.label}`,
      body: h("div", { class: "bk-form" }, field("Amount", amount, `Leave it empty to pay everything (${money(c.owed)}). From your checking (${money(data.accounts.checking.balance)}).${c.dueAt ? ` Minimum due: ${money(c.minimum)}.` : ""}`)),
      actions: [{ label: "Cancel" }, { label: "Pay", kind: "primary", onClick: () => act("/api/bank/card/pay", amount.value.trim() ? { card: c.id, amount: dollarsIn(amount.value) } : { card: c.id }) }],
    });
  }
  function limitDialog(c) {
    const amount = h("input", { class: "input", id: "bk-dlim", inputmode: "decimal", placeholder: "No limit", value: c.dailyLimit != null ? String(c.dailyLimit / 100) : "", autocomplete: "off" });
    openDialog({
      title: `Daily limit for ${c.label}`,
      body: h("div", { class: "bk-form" }, field("Most it can spend in a day ($)", amount, "Leave it empty for no limit. Purchases over it are declined.")),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act("/api/bank/card", { action: "limit", card: c.id, amount: amount.value.trim() ? dollarsIn(amount.value) : null }) }],
    });
  }
  function loadDialog(c, action) {
    const amount = h("input", { class: "input", id: "bk-load", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    openDialog({
      title: action === "load" ? `Load ${c.label}` : "Move back to checking",
      body: h("div", { class: "bk-form" }, field("Amount", amount, action === "load" ? `From your checking (${money(data.accounts.checking.balance)}).` : `${money(c.balance)} is on the card.`)),
      actions: [{ label: "Cancel" }, { label: action === "load" ? "Load" : "Move", kind: "primary", onClick: () => act("/api/bank/card", { action, card: c.id, amount: dollarsIn(amount.value) }) }],
    });
  }
  // ---------- Get a card: a page of its own. 1 choose (filter by type), 2 check the details, 3 get it ----------
  let shopKind = "all", shopBank = "all", shopPick = null, myReqs = null;
  const KIND_HELP = {
    all: "Every card the banks offer. Tap one to see the details before you get it.",
    debit: "Spends the money in your checking. No bills and no debt. Needs your accounts at the same bank.",
    credit: "A credit line from the bank. Pay the weekly statement in full and it costs nothing extra.",
    charge: "A big spending line with no preset limit, paid in full every week.",
    prepaid: "Spend only what you load onto it from your checking. Good for a budget.",
    business: "Pays from the account of a company you run.",
    combo: "Spends your checking first, then a small credit line.",
  };
  // every card on offer, with whether you can get it and, if not, what to do about it
  function cardOffers() {
    const out = [];
    const held = data.cards || [];
    if (!data.bank.id && !held.some((c) => c.kind === "combo")) out.push({ value: "galaxy", name: "Bank Card", bank: data.bank.name, kind: "combo", kindName: "Bank Card", network: "", fee: 0, cashback: 0, color: "#2457eb", design: null,
      spend: `Credit line ${money(data.offers.card)}`, perks: "", minScore: 0 });
    for (const b of inst?.banks || []) for (const p of b.products.filter((x) => x.active)) {
      const mine = p.kind !== "business" && held.some((c) => c.productId === p.id);
      const o = { value: String(p.id), name: p.name, bank: b.name, bankId: b.id, kind: p.kind, kindName: p.kindName, network: p.network?.name || "", fee: p.weeklyFee, cashback: p.cashbackBp, color: p.color, design: p.design,
        perks: p.perks, minScore: p.minScore, invited: p.inviteOnly && p.invited, inviteOnly: p.inviteOnly,
        spend: p.kind === "credit" ? `Credit line ${money(Math.round((data.offers.card * p.limitPct) / 100))}` : p.kind === "charge" ? "No preset limit" : p.kind === "debit" ? "Spends your checking" : p.kind === "prepaid" ? "Spends what you load" : "Spends the company account" };
      if (mine) { o.blocked = "You have this card"; o.fix = "have"; }
      else if (p.inviteOnly && !p.invited) { o.fix = "request"; o.request = (myReqs || []).find((r) => r.productId === p.id) || null;
        o.blocked = p.requested === "pending" ? `Requested: waiting for ${b.name}` : p.requested === "declined" ? `${b.name} declined your request` : `Invite only: ask ${b.name} for one`; }
      else if (p.kind === "debit" && data.bank.id !== b.id) { o.blocked = `Needs your accounts at ${b.name}`; o.fix = "move"; }
      else if (!p.inviteOnly && data.score.score < p.minScore) { o.blocked = `Needs a credit score of ${p.minScore} (yours is ${data.score.score})`; o.fix = "score"; }
      else if (p.kind === "business" && !(data.companies || []).length) { o.blocked = "For Founders of a company"; o.fix = "company"; }
      out.push(o);
    }
    return out;
  }
  const previewCard = (o) => ({ design: o.design, color: o.color, bank: o.bank, label: o.name, last4: "0000", network: o.network, kindName: o.kindName });
  const offerFacts = (o) => [o.fee ? `${money(o.fee)}/wk` : "No fee", o.cashback ? `${pctOf(o.cashback)} back` : "", o.spend].filter(Boolean);
  function offerTile(o) {
    return h("button", { type: "button", class: `bk-shoptile${o.blocked ? " bk-shoptile-off" : ""}`, onclick: () => { shopPick = o.value; draw(); window.scrollTo?.(0, 0); } },
      cardArt(previewCard(o), true),
      h("span", { class: "bk-shopname" }, h("b", { text: o.name }), o.invited ? h("span", { class: "bk-flag bk-flag-in", text: "Invited" }) : null),
      h("span", { class: "sx-sub", text: [o.bank, o.kindName, o.network].filter(Boolean).join(" · ") }),
      o.blocked ? h("span", { class: "bk-shopwhy", text: o.blocked }) : h("span", { class: "bk-shopfacts" }, ...offerFacts(o).map((t) => h("span", { text: t }))));
  }
  function getCardView(view) {
    if (!inst || !myReqs) { view.append(h("p", { class: "sx-empty", text: "Loading the cards…" }));
      Promise.all([inst || getJson("/api/bank/institutions").catch(() => ({ banks: [] })), getJson("/api/bank/card/requests").then((r) => r.requests).catch(() => [])]).then(([i, q]) => { inst = i; myReqs = q; draw(); }); return; }
    const held = (data.cards || []).length;
    const back = h("button", { type: "button", class: "bk-link bk-backlink", onclick: () => { if (shopPick) { shopPick = null; draw(); } else go("card"); } }, h("span", { "aria-hidden": "true", text: "← " }), shopPick ? "All cards" : "Your cards");
    const steps = h("ol", { class: "bk-steps" }, ...["Choose a card", "Check the details", "Use it in game"].map((t, i) => h("li", { "aria-current": String(i === (shopPick ? 1 : 0)) }, h("span", { text: String(i + 1) }), h("b", { text: t }))));
    view.append(back, steps);
    if (!data.settings.cardsOn) { view.append(h("p", { class: "sx-warn", text: "The bank isn't giving out new cards right now." })); return; }
    if (held >= 6) { view.append(h("p", { class: "sx-warn", text: "You carry 6 cards, the most you can have. Close one in its Settings to get another." })); return; }
    const offers = cardOffers();
    const o = shopPick && offers.find((x) => x.value === shopPick);
    if (o) return reviewCard(view, o);
    shopPick = null;
    const kinds = ["all", ...["debit", "credit", "charge", "prepaid", "business", "combo"].filter((k) => offers.some((x) => x.kind === k))];
    if (!kinds.includes(shopKind)) shopKind = "all";
    // banks that offer cards, your own bank first, then by name
    const banks = [...new Set(offers.map((x) => x.bank))].sort((a, b) => (b === data.bank.name) - (a === data.bank.name) || a.localeCompare(b));
    if (!banks.includes(shopBank)) shopBank = "all";
    const shown = offers.filter((x) => (shopKind === "all" || x.kind === shopKind) && (shopBank === "all" || x.bank === shopBank));
    // with every bank shown, cards sit under their bank's name
    const grid = (list) => {
      const here = banks.filter((b) => list.some((x) => x.bank === b));
      if (shopBank !== "all" || here.length < 2) return h("div", { class: "bk-shopgrid" }, ...list.map(offerTile));
      return h("div", { class: "bk-bankgroups" }, ...here.map((b) => h("div", { class: "bk-bankgroup" },
        h("button", { type: "button", class: "bk-bankhead", title: `Only ${b}`, onclick: () => { shopBank = b; draw(); } }, bankEl(b, "bk-bankhead-name"),
          h("span", { class: "sx-sub", text: `${list.filter((x) => x.bank === b).length} card${list.filter((x) => x.bank === b).length === 1 ? "" : "s"}${b === data.bank.name ? " · your bank" : ""}` })),
        h("div", { class: "bk-shopgrid" }, ...list.filter((x) => x.bank === b).map(offerTile)))));
    };
    const ok = shown.filter((x) => !x.blocked), later = shown.filter((x) => x.blocked && x.fix !== "have"), mine = shown.filter((x) => x.fix === "have");
    view.append(
      h("div", { class: "sx-filters", role: "tablist" }, ...kinds.map((k) => h("button", { type: "button", class: "sx-chip", role: "tab", "aria-pressed": String(k === shopKind), text: k === "all" ? "All cards" : (k === "combo" ? "Bank Card" : `${k[0].toUpperCase()}${k.slice(1)}`),
        onclick: () => { shopKind = k; draw(); } }))),
      banks.length > 1 ? h("div", { class: "sx-filters bk-bankfilter", role: "tablist", "aria-label": "Bank" }, ...["all", ...banks].map((b) => h("button", { type: "button", class: "sx-chip", role: "tab", "aria-pressed": String(b === shopBank),
        text: b === "all" ? "All banks" : b, onclick: () => { shopBank = b; draw(); } }))) : null,
      h("p", { class: "sx-desc", text: KIND_HELP[shopKind] }),
      section(`You can get${ok.length ? ` (${ok.length})` : ""}`, ok.length ? grid(ok) : h("p", { class: "sx-empty", text: "None of these yet. See below for what they need." })),
      later.length ? section("Not yet", grid(later)) : null,
      mine.length ? section("Cards you already have", grid(mine)) : null,
      (myReqs || []).filter((r) => r.status === "pending").length ? section("Your card requests", h("div", { class: "bk-tx" }, ...myReqs.filter((r) => r.status === "pending").map((r) => {
        const last = r.messages[r.messages.length - 1];
        return h("button", { type: "button", class: "bk-txrow bk-reqrow", onclick: () => { shopPick = String(r.productId); draw(); } },
          h("div", { class: "bk-txmain" }, h("b", { text: `${r.product} · ${r.bank}` }), h("span", { class: "sx-sub", text: last ? `${last.from}: ${last.body}` : `Sent ${fmtDate(r.at)}` })),
          h("span", { class: last?.fromBank ? "bk-badge" : "sx-sub", text: last?.fromBank ? "New reply" : "Waiting" }));
      }))) : null,
      h("p", { class: "sx-note", text: `You carry ${held} of 6 cards. Banks set each card's fee, cashback and design; a better credit score unlocks more of them.` }));
  }
  // a short back-and-forth about a card request. The bank's messages always show the bank's name, never who wrote them.
  function chatThread(messages, mine) {
    return h("div", { class: "bk-chat" }, ...messages.map((x) => h("div", { class: `bk-msg ${x.fromBank === mine ? "bk-msg-me" : ""}` },
      h("span", { class: "bk-msg-from", text: `${x.from} · ${fmtWhen(x.at)}` }), h("p", { text: x.body }))),
      messages.length ? null : h("p", { class: "sx-sub", text: "No messages yet." }));
  }
  function chatBox(placeholder, label, send) {
    const box = h("textarea", { class: "input bk-chatin", rows: 2, maxlength: 300, placeholder });
    return h("div", { class: "bk-chatform" }, box, btn(label, async () => { if (!box.value.trim()) return toast?.("Type a message first."); await send(box.value.trim()); }, "primary"));
  }
  function requestCard(view, o, row) {
    const r = o.request;
    const pending = r?.status === "pending";
    const reloadReqs = async () => { myReqs = await getJson("/api/bank/card/requests").then((x) => x.requests).catch(() => myReqs); inst = await getJson("/api/bank/institutions").catch(() => inst); draw(); };
    view.append(h("div", { class: "bk-review" },
      h("div", { class: "bk-review-art" }, flipCard(previewCard(o))),
      h("div", { class: "bk-review-main" },
        h("h2", { text: o.name }), h("p", { class: "sx-sub", text: [o.bank, o.kindName, o.network, "invite only"].filter(Boolean).join(" · ") }),
        h("div", { class: "bk-parts bk-review-facts" },
          row("Weekly fee", o.fee ? money(o.fee) : "Free"), row("Cashback", o.cashback ? `${pctOf(o.cashback)} on purchases` : "None"), row("Spending", o.spend), o.network ? row("Card network", o.network) : null),
        o.perks ? h("p", { class: "bk-perks", text: o.perks }) : null,
        pending ? h("p", { class: "bk-band", text: `Request sent · ${o.bank} will answer here` })
          : h("p", { class: "sx-desc", text: r?.status === "declined" ? `${o.bank} declined your last request. You can ask again a week after.` : `${o.bank} chooses who gets this card. Ask for one and tell them why.` }))),
      pending || r?.messages?.length ? section(`Messages with ${o.bank}`, chatThread(r.messages, false),
        pending ? chatBox(`Reply to ${o.bank}…`, "Send", (t) => act(`/api/bank/card/requests/${r.id}/message`, { message: t }, reloadReqs)) : null) : null,
      pending ? null : section("Request this card", chatBox(`Why do you want the ${o.name}? (optional)`, "Send request", (t) => act("/api/bank/card/request", { product: o.value, note: t }, reloadReqs)),
        h("button", { type: "button", class: "bk-link", text: "Send without a message", onclick: () => act("/api/bank/card/request", { product: o.value, note: "" }, reloadReqs) })));
  }
  function reviewCard(view, o) {
    const row = (k, v) => h("div", {}, h("span", { text: k }), h("b", { text: v }));
    const company = h("select", { class: "input", id: "bk-cco" }, ...(data.companies || []).map((c) => h("option", { value: String(c.id), text: c.name })));
    if (o.fix === "request") return requestCard(view, o, row);
    const fix = { score: ["See how to raise your score", () => go("loans")], move: [`Move your accounts to ${o.bank}`, () => go("banks")], company: ["Start a company in #Business", null], invite: ["", null], have: ["Open it in Your cards", () => go("card")] }[o.fix];
    view.append(h("div", { class: "bk-review" },
      h("div", { class: "bk-review-art" }, flipCard(previewCard(o))),
      h("div", { class: "bk-review-main" },
        h("h2", { text: o.name }), h("p", { class: "sx-sub", text: [o.bank, o.kindName, o.network].filter(Boolean).join(" · ") }),
        h("p", { class: "sx-desc", text: KIND_HELP[o.kind] || "" }),
        h("div", { class: "bk-parts bk-review-facts" },
          row("Weekly fee", o.fee ? `${money(o.fee)} (first week today)` : "Free"),
          row("Cashback", o.cashback ? `${pctOf(o.cashback)} on purchases` : "None"),
          row("Spending", o.spend),
          o.inviteOnly ? row("Who can get it", o.invited ? "Invite only: you're invited" : "Invite only") : o.minScore ? row("Needs a score of", `${o.minScore} (yours: ${data.score.score})`) : null,
          o.network ? row("Card network", o.network) : null),
        o.perks ? h("p", { class: "bk-perks", text: o.perks }) : null,
        o.kind === "business" && !o.blocked ? field("Company it pays from", company) : null,
        o.blocked ? h("div", { class: "bk-needbank" }, h("b", { text: o.blocked }), fix?.[1] ? btn(fix[0], fix[1], "primary") : fix?.[0] ? h("p", { class: "sx-sub", text: fix[0] }) : null)
          : h("div", { class: "sx-extra" }, btn("Get this card", async () => {
            const r = await act("/api/bank/card", { action: "open", product: o.value, company: Number(company.value) || undefined });
            if (r.card) { cardId = r.card; shopPick = null; go("card"); }
          }, "primary"), btn("Back", () => { shopPick = null; draw(); })))),
      section("What happens next", h("ol", { class: "bk-next" },
        h("li", { text: o.fee ? `${money(o.fee)} comes out of your checking now, then every week.` : "No fee: nothing comes out of your checking." }),
        h("li", { text: (data.cards || []).length ? "The card goes into your wallet. You choose your main card in its Settings." : "It becomes your main card, the one that pays first." }),
        h("li", { text: "In game, get it with /bank > Cards (or at an ATM) and keep it in your inventory. Shops, shop chests and Cash Registers take it." }))));
  }

  // ---------- Manage (the Galaxy Bank app): the banks, card networks and government you run ----------
  let manageId = null, manage = null, mtab = "overview", overview = null, mFilter = "active", mSearch = "";
  const M_TABS = {
    bank: [["overview", "Overview"], ["cards", "Card types"], ["customers", "Customers"], ["loans", "Loans"], ["places", "ATMs and branches"], ["settings", "Settings"]],
    network: [["overview", "Overview"], ["banks", "Banks using it"], ["settings", "Settings"]],
    government: [["overview", "Overview"], ["budget", "Budget"], ["settings", "Settings"]],
  };
  const TYPE_NAMES = { bank: "Bank", network: "Card network", government: "Government" };
  const kpi = (label, value, sub, cls) => h("div", { class: `bk-kpi${cls ? ` ${cls}` : ""}` }, h("span", { text: label }), h("b", { text: value }), sub ? h("small", { text: sub }) : null);
  function manageView(view) {
    if (!overview) {
      view.append(h("p", { class: "sx-empty", text: "Loading…" }));
      Promise.all([getJson("/api/bank/institutions/overview"), inst ? inst : getJson("/api/bank/institutions")]).then(([o, i]) => { overview = o; inst = i; draw(); })
        .catch((e) => { overview = { list: [], error: e.message }; draw(); });
      return;
    }
    const list = overview.list || [];
    const refresh = async () => {
      [overview, inst] = await Promise.all([getJson("/api/bank/institutions/overview").catch(() => overview), getJson("/api/bank/institutions").catch(() => inst)]);
      manage = await getJson(`/api/bank/institutions/${manageId}/manage`).catch(() => manage);
      draw();
    };
    const foundBtns = () => overview.owner ? h("div", { class: "sx-extra" }, btn("Found a bank", () => foundDialog("bank", refresh), "primary"), btn("Found a card network", () => foundDialog("network", refresh)),
      list.some((x) => x.type === "government") ? null : btn("Set up the government", () => foundDialog("government", refresh))) : null;
    if (!list.length) {
      view.append(h("div", { class: "bk-empty-card" }, h("p", { class: "sx-desc", text: overview.error || (overview.owner ? "No banks, card networks or government yet. Found the first one:" : "You don't run a bank, card network or government. The server owner founds them and can hand one to you.") }), foundBtns()));
      return;
    }
    // everything you run, side by side
    const banks = list.filter((x) => x.type === "bank");
    if (list.length > 1) view.append(h("div", { class: "bk-kpis" },
      kpi("You run", String(list.length), [banks.length && `${banks.length} bank${banks.length === 1 ? "" : "s"}`, ((n) => n && `${n} network${n === 1 ? "" : "s"}`)(list.filter((x) => x.type === "network").length), list.some((x) => x.type === "government") && "government"].filter(Boolean).join(" · ")),
      kpi("In their accounts", money(list.reduce((n, x) => n + x.balance, 0)), "Money they can use"),
      banks.length ? kpi("Customers' deposits", money(banks.reduce((n, x) => n + x.held, 0)), `${banks.reduce((n, x) => n + x.customers, 0)} customers`) : null,
      banks.length ? kpi("Lent out", money(banks.reduce((n, x) => n + x.lent, 0)), "Still to be paid back") : null));
    if (!manageId || !list.some((x) => x.id === manageId)) manageId = list[0].id;
    view.append(h("div", { class: "bk-instpick" }, ...list.map((x) => h("button", { type: "button", class: "bk-instbtn", "aria-pressed": String(x.id === manageId), style: `--cc:${x.color}`,
      onclick: () => { if (x.id !== manageId) { manageId = x.id; manage = null; mtab = "overview"; draw(); } } },
      h("i", { "aria-hidden": "true" }), h("span", {}, h("b", { text: x.name }), h("small", { text: `${TYPE_NAMES[x.type]}${x.primary ? " · main bank" : ""}` })), h("b", { class: "bk-instbal", text: money(x.balance) })))));
    if (!manage || manage.id !== manageId) {
      if (!manage?.error) getJson(`/api/bank/institutions/${manageId}/manage`).then((r) => { manage = r; draw(); }).catch((e) => { manage = { id: manageId, error: e.message }; draw(); });
      view.append(h("p", { class: "sx-empty", text: manage?.error || "Loading…" }));
      return;
    }
    const m = manage, row = list.find((y) => y.id === manageId), x = { ...(inst?.[`${m.type === "bank" ? "banks" : m.type === "network" ? "networks" : "governments"}`] || []).find((y) => y.id === m.id), ...row, ...m.settings, id: m.id, name: m.name };
    const founder = Boolean(x.founder) || overview.owner;
    const moveDialog = (dir) => {
      const amount = h("input", { class: "input", id: "bk-mamt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
      openDialog({
        title: dir === "in" ? `Add money to ${m.name}` : `Take money out of ${m.name}`,
        body: h("div", { class: "bk-form" }, field("Amount", amount, dir === "in" ? `From your checking (${money(data.accounts.checking.balance)}).${m.type === "bank" ? " A bank lends and pays savings interest from this account." : ""}` : `To your checking. It has ${money(m.account.balance)}.`)),
        actions: [{ label: "Cancel" }, { label: dir === "in" ? "Add" : "Take out", kind: "primary", onClick: () => act(`/api/bank/company/${m.id}/move`, { amount: dollarsIn(amount.value), direction: dir }, refresh) }],
      });
    };
    view.append(
      h("section", { class: "bk-hero", style: `--cc:${x.color}` },
        h("div", { class: "bk-hero-top" }, h("span", { class: "bk-hero-bank" }, h("i", { "aria-hidden": "true" }), h("b", { text: m.name })), h("span", { class: "sx-sub", text: [TYPE_NAMES[m.type], x.primary ? "main bank" : "", `$${m.ticker}`, `run by ${m.owner}`].filter(Boolean).join(" · ") })),
        h("span", { class: "sx-k", text: `${TYPE_NAMES[m.type]} account` }),
        h("b", { class: "bk-hero-num", title: moneyExact(m.account.balance), text: money(m.account.balance) }),
        h("div", { class: "bk-hero-split" },
          h("div", {}, h("span", { text: "In, 30 days" }), h("b", { class: "sx-up", text: money(m.month.income) })),
          h("div", {}, h("span", { text: "Out, 30 days" }), h("b", { text: money(m.month.spent) })),
          h("div", {}, h("span", { text: "Account" }), h("b", { text: m.account.number || "–" })))),
      h("div", { class: "bk-qas" },
        quick("deposit", "Add money", () => moveDialog("in")),
        x.founder ? quick("withdraw", "Take out", () => moveDialog("out")) : null,
        m.type === "bank" ? quick("card", "New card type", () => productDialog(x, null, refresh)) : null,
        m.type === "government" ? quick("banks", "Run it", () => goGov("desk")) : null,
        quick("settings", "Settings", () => { mtab = "settings"; draw(); }),
        founder ? quick("send", "Hand over", () => transferDialog(x, refresh)) : null),
      h("div", { class: "bk-mtabs", role: "tablist" }, ...M_TABS[m.type].map(([k, l]) => h("button", { type: "button", role: "tab", class: "bk-mtab", "aria-selected": String(k === mtab), text: k === "cards" && (m.requests || []).some((r) => r.status === "pending") ? `${l} (${m.requests.filter((r) => r.status === "pending").length})` : l, onclick: () => { mtab = k; draw(); } }))));
    if (!M_TABS[m.type].some(([k]) => k === mtab)) mtab = "overview";
    ({ overview: mOverview, cards: mCards, customers: mCustomers, loans: mLoans, places: mPlaces, banks: mNetBanks, settings: mSettings, budget: mBudget })[mtab](view, m, x, refresh);
    if (overview.owner && mtab === "overview") view.append(section("Found another (server owner)", h("p", { class: "sx-desc", text: "Only you can found banks, card networks and the government. You name them, and you can hand any of them to a player later." }), foundBtns()));
  }
  const toggle = (label, sub, on, flip) => h("div", { class: "bk-toggle" }, h("div", {}, h("b", { text: label }), h("span", { class: "sx-sub", text: sub })),
    h("button", { type: "button", class: "bk-switch", role: "switch", "aria-checked": String(on), "aria-label": label, onclick: flip }, h("i")));
  function mOverview(view, m, x, refresh) {
    const st = m.stats, s = m.settings;
    if (m.type === "bank") {
      const canLend = s.lendingOn === false ? 0 : Math.max(0, Math.min(m.account.balance - (s.reserve || 0), s.maxLoan > 0 ? s.maxLoan : Infinity));
      const weeks = m.weeklyInterest > 0 ? Math.floor(m.account.balance / m.weeklyInterest) : null;
      const warn = [];
      if (m.account.balance <= 0) warn.push("The account is empty, so the bank can't lend or pay savings interest. Add money to it.");
      else if (weeks !== null && weeks < 4) warn.push(`The account covers only ${weeks} week${weeks === 1 ? "" : "s"} of savings interest. Add money or lower the savings rate.`);
      const waiting = (m.requests || []).filter((r) => r.status === "pending").length;
      if (waiting) warn.push(`${waiting} card request${waiting === 1 ? " is" : "s are"} waiting for an answer. See Card types.`);
      if (st.defaulted) warn.push(`${st.defaulted} loan${st.defaulted === 1 ? " is" : "s are"} in default. See Loans.`);
      if (!(inst?.banks || []).find((b) => b.id === m.id)?.products?.some((p) => p.active)) warn.push("The bank offers no cards. Add a card type so customers can pay with it.");
      view.append(
        ...warn.map((t) => h("p", { class: "sx-warn", text: t })),
        h("div", { class: "bk-kpis" },
          kpi("Customers", String(st.customers), st.businesses ? `${st.businesses} business${st.businesses === 1 ? "" : "es"}` : "Players"),
          kpi("Deposits held", money(st.held), `${money(m.savings)} in savings`),
          kpi("Lent out", money(st.lent), `${st.loanCount} loan${st.loanCount === 1 ? "" : "s"}${st.defaulted ? ` · ${st.defaulted} in default` : ""}`, st.defaulted ? "bk-kpi-bad" : ""),
          kpi("Cards out", String(st.cards), `${money(st.cardOwed)} owed of ${money(st.cardLimits)}`),
          kpi("Savings interest", `${money(m.weeklyInterest)}/wk`, weeks === null ? "Nothing to pay" : `The account covers ${weeks > 99 ? "99+" : weeks} weeks`, weeks !== null && weeks < 4 ? "bk-kpi-bad" : ""),
          kpi("ATMs and branches", `${st.atms} · ${st.branches}`, "In the world")),
        section("Controls",
          toggle("Lending", s.lendingOn === false ? "Paused: customers can't take new loans" : `On: up to ${money(canLend)} per loan right now`, s.lendingOn !== false,
            () => act(`/api/bank/institutions/${m.id}/settings`, { lendingOn: s.lendingOn === false }, refresh)),
          toggle("New cards", s.cardsOn === false ? "Paused: nobody can get a new card" : "On: customers can get this bank's cards", s.cardsOn !== false,
            () => act(`/api/bank/institutions/${m.id}/settings`, { cardsOn: s.cardsOn === false }, refresh)),
          h("div", { class: "bk-parts" },
            h("div", {}, h("span", { text: "Kept in reserve (never lent)" }), h("b", { text: s.reserve ? money(s.reserve) : "Nothing" })),
            h("div", {}, h("span", { text: "Biggest single loan" }), h("b", { text: s.maxLoan ? money(s.maxLoan) : "No cap" })),
            h("div", {}, h("span", { text: "Loan rates" }), h("b", { text: s.loanRatePct === 100 ? "Standard" : `${s.loanRatePct}% of standard` })),
            h("div", {}, h("span", { text: "Savings interest" }), h("b", { text: `${pctOf(s.savingsBp)} a week` })),
            h("div", {}, h("span", { text: "ATM fee (other banks' customers)" }), h("b", { text: s.atmFee ? money(s.atmFee) : "Free" }))),
          h("div", { class: "sx-extra" }, btn("Change settings", () => { mtab = "settings"; draw(); }),
            overview.owner && !x.primary ? btn("Make it the main bank", () => confirmDo(`Make ${m.name} the main bank?`, "Players who never picked a bank bank here, and new players start here.", () => act("/api/bank/primary", { bank: m.id }, refresh))) : null)));
    } else if (m.type === "network") {
      view.append(h("div", { class: "bk-kpis" },
        kpi("Purchases (30 days)", String(st.networkCharges), `${money(st.networkVolume)} spent`),
        kpi("Fee", pctOf(m.settings.feeBp || 0), "Of every purchase, paid by the card's bank"),
        kpi("Fees earned (30 days)", money(m.month.income), "Into the network's account"),
        kpi("Banks using it", String((m.banks || []).length), `${(m.banks || []).reduce((n, b) => n + b.cards, 0)} cards`)));
    } else {
      const t = m.tax || {};
      view.append(h("div", { class: "bk-kpis" },
        kpi("Tax collected (30 days)", money(t.paid30 || 0), "Property tax"),
        kpi("Tax still owed", money(t.open || 0), `${t.payers || 0} player${t.payers === 1 ? "" : "s"}`),
        kpi("Overdue bills", String(t.late || 0), "Staff can waive bills in the Control Panel", t.late ? "bk-kpi-bad" : "")));
    }
    view.append(section("Account activity", m.activity.length ? h("div", { class: "bk-tx" }, ...m.activity.slice(0, 15).map((t) => h("div", { class: "bk-txrow" },
      h("div", { class: "bk-txmain" }, h("b", { text: KIND_NAMES[t.kind] || t.kind }), h("span", { class: "sx-sub", text: [t.memo, fmtWhen(t.at)].filter(Boolean).join(" · ") })),
      h("b", { class: t.cents >= 0 ? "sx-up" : "", text: `${t.cents >= 0 ? "+" : "−"}${money(Math.abs(t.cents))}` })))) : h("p", { class: "sx-empty", text: "Nothing yet." })));
  }
  function mCards(view, m, x, refresh) {
    const prods = (inst?.banks?.find((b) => b.id === m.id)?.products) || [];
    if (m.settings.cardsOn === false) view.append(h("p", { class: "sx-warn", text: "New cards are paused, so nobody can get these right now. Turn them back on in Overview." }));
    const reqs = m.requests || [], open = reqs.filter((r) => r.status === "pending");
    if (reqs.length) view.append(section(`Card requests${open.length ? ` (${open.length} waiting)` : ""}`,
      h("p", { class: "sx-desc", text: `Players ask for your invite-only cards here. Your messages show as ${m.name}, never your own name. Approving sends them an invite.` }),
      h("div", { class: "sx-list" }, ...reqs.map((r) => h("div", { class: `bk-req ${r.status === "pending" ? "" : "bk-req-done"}` },
        h("div", { class: "bk-loan-top" }, h("div", {}, h("b", { text: `${r.name} wants the ${r.product}` }), h("span", { class: "sx-sub", text: `Asked ${fmtWhen(r.at)}` })),
          h("span", { class: "bk-band", text: r.status === "pending" ? "Waiting" : r.status === "approved" ? "Approved" : "Declined" })),
        chatThread(r.messages, true),
        r.status === "pending" ? chatBox(`Message as ${m.name}, e.g. "Why do you want this card?"`, `Send as ${m.name}`, (t) => act(`/api/bank/institutions/${m.id}/requests`, { request: r.id, message: t }, refresh)) : null,
        r.status === "pending" ? h("div", { class: "sx-extra" },
          btn("Approve", () => act(`/api/bank/institutions/${m.id}/requests`, { request: r.id, approve: true }, refresh), "primary"),
          btn("Decline", () => confirmDo(`Decline ${r.name}?`, "They're told no, and can ask again in a week.", () => act(`/api/bank/institutions/${m.id}/requests`, { request: r.id, approve: false }, refresh)))) : null)))));
    const undo = bulkUndo?.bank === m.id ? bulkUndo : null;
    if (undo) view.append(h("div", { class: "bk-bulkundo", role: "status" }, h("span", { text: undo.message }),
      btn("Undo", async () => { bulkUndo = null; await act(`/api/bank/institutions/${m.id}/products/bulk`, { restore: undo.list }, refresh); }),
      btn("Hide", () => { bulkUndo = null; draw(); })));
    view.append(h("div", { class: "bk-cardshead" }, h("p", { class: "sx-desc", text: "Each card type has one design, made by the bank. Tap one to change its name, design, fee, cashback, credit line, the score it needs, or to hide it." }),
        prods.length > 1 ? btn("Change many at once", () => bulkDialog(m, prods, refresh)) : null),
      h("div", { class: "bk-prodgrid" }, ...prods.map((p) => h("button", { type: "button", class: "bk-prodtile", onclick: () => productDialog(x, p, refresh) },
        cardArt({ bank: m.name, last4: "0000", label: p.name, kindName: p.kindName, network: p.network?.name || "", color: p.color, design: p.design }, true),
        h("b", { text: p.name }),
        h("span", { class: "sx-sub", text: [p.kindName, p.inviteOnly ? "invite only" : p.minScore ? `score ${p.minScore}+` : "anyone", p.active ? "" : "hidden"].filter(Boolean).join(" · ") }),
        h("span", { class: "bk-shopfacts" }, h("span", { text: `${m.products.find((q) => q.id === p.id)?.out || 0} out` }), h("span", { text: p.weeklyFee ? `${money(p.weeklyFee)}/wk` : "Free" }), p.cashbackBp ? h("span", { text: `${pctOf(p.cashbackBp)} back` }) : null))),
        h("button", { type: "button", class: "bk-prodtile bk-prodnew", onclick: () => productDialog(x, null, refresh) }, h("span", { class: "bk-glance-ic" }, icon("plus", 20)), h("b", { text: "New card type" }), h("span", { class: "sx-sub", text: "Debit, credit, charge, prepaid or business" }))),
      prods.some((p) => p.inviteOnly) ? section("Invites", h("p", { class: "sx-desc", text: "Invite-only cards go only to the players you invite." }),
        h("div", { class: "sx-extra" }, ...prods.filter((p) => p.inviteOnly).map((p) => btn(`${p.name}: ${(p.invites || []).length} invited`, () => inviteDialog(x, p, refresh))))) : null);
  }
  function mCustomers(view, m) {
    const q = h("input", { class: "input", id: "bk-msearch", placeholder: "Find a customer", value: mSearch, autocomplete: "off" });
    const listEl = h("div", { class: "bk-table" });
    const paint = () => {
      const rows = m.customers.filter((c) => !mSearch || c.name.toLowerCase().includes(mSearch.toLowerCase()));
      listEl.replaceChildren(h("div", { class: "bk-trow bk-thead" }, ...["Customer", "In the bank", "Savings", "Cards", "Owes on loans"].map((t) => h("span", { text: t }))),
        ...rows.map((c) => h("div", { class: "bk-trow" }, h("span", {}, h("b", { text: c.name }), h("small", { text: `since ${fmtDate(c.since)}` })), h("span", { text: money(c.held) }), h("span", { text: money(c.savings) }), h("span", { text: String(c.cards) }),
          h("span", { class: c.owes ? "sx-down" : "", text: c.owes ? money(c.owes) : "–" }))),
        rows.length ? null : h("p", { class: "sx-empty", text: mSearch ? "Nobody by that name." : "No customers yet." }));
    };
    q.addEventListener("input", () => { mSearch = q.value; paint(); });
    paint();
    view.append(section(`Players (${m.customers.length})`, q, listEl));
    if ((m.businesses || []).length) view.append(section(`Businesses (${m.businesses.length})`, h("div", { class: "bk-table" },
      h("div", { class: "bk-trow bk-thead bk-trow2" }, h("span", { text: "Business" }), h("span", { text: "Account" })),
      ...m.businesses.map((b) => h("div", { class: "bk-trow bk-trow2" }, h("span", {}, h("b", { text: b.name }), h("small", { text: `$${b.ticker}` })), h("span", { text: money(b.balance) }))))));
  }
  function mLoans(view, m) {
    const groups = { active: (l) => l.status === "active", defaulted: (l) => l.status === "defaulted", paid: (l) => l.status === "paid", all: () => true };
    const count = (k) => m.loans.filter(groups[k]).length;
    view.append(h("div", { class: "sx-filters" }, ...[["active", "Paying"], ["defaulted", "In default"], ["paid", "Paid off"], ["all", "All"]].map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(k === mFilter), text: `${l} (${count(k)})`, onclick: () => { mFilter = k; draw(); } }))));
    const rows = m.loans.filter(groups[mFilter]);
    view.append(rows.length ? h("div", { class: "sx-list" }, ...rows.map((l) => {
      const pct = l.total ? Math.min(100, (l.paid / l.total) * 100) : 0;
      return h("div", { class: `bk-loan ${l.status === "defaulted" ? "bk-late" : ""}` },
        h("div", { class: "bk-loan-top" }, h("div", {}, h("b", { text: `${l.name || "Customer"} · ${l.kind === "mortgage" ? `mortgage #${l.id}${l.plotLabel ? ` (${l.plotLabel})` : ""}` : `${l.kind === "business" ? "business" : "personal"} loan #${l.id}`}` }),
          h("span", { class: "sx-sub", text: l.status === "paid" ? `Paid off ${fmtDate(l.closedAt)}` : `${money(l.principal)} lent ${fmtDate(l.at)} · ends ${fmtDate(l.endsAt)} · ${pctOf(l.rateBp)}${l.missed ? ` · ${l.missed} missed` : ""}` })),
          h("b", { text: l.status === "paid" ? "Paid" : `${money(l.owed)} left` })),
        h("div", { class: "bk-bar" }, h("i", { style: `width:${pct.toFixed(1)}%` })));
    })) : h("p", { class: "sx-empty", text: "No loans here." }),
    h("p", { class: "sx-note", text: "Repayments go back into the bank's account. A loan in default takes any money that comes into that customer's accounts until it's paid." }));
  }
  function mPlaces(view, m) {
    view.append(h("p", { class: "sx-desc", text: "ATMs and Bank Counters can't be crafted: staff place them in game for a bank. Other banks' customers pay your ATM fee to use yours." }),
      m.places.length ? h("div", { class: "bk-table" }, h("div", { class: "bk-trow bk-thead bk-trow3" }, ...["Type", "Where", "Placed"].map((t) => h("span", { text: t }))),
        ...m.places.map((p) => h("div", { class: "bk-trow bk-trow3" }, h("span", {}, icon(p.kind === "atm" ? "card" : "bank", 16), h("b", { text: p.kind === "atm" ? " ATM" : " Bank Counter" })),
          h("span", { text: `${p.dim === "overworld" ? "Overworld" : p.dim === "nether" ? "Nether" : p.dim} · ${p.x}, ${p.y}, ${p.z}` }), h("span", { text: fmtDate(p.at) }))))
        : h("p", { class: "sx-empty", text: "No ATMs or branches yet. Ask staff to place some." }));
  }
  function mNetBanks(view, m) {
    view.append((m.banks || []).length ? h("div", { class: "bk-table" }, h("div", { class: "bk-trow bk-thead bk-trow3" }, ...["Bank", "Card types", "Cards out"].map((t) => h("span", { text: t }))),
      ...m.banks.map((b) => h("div", { class: "bk-trow bk-trow3" }, h("b", { text: b.name }), h("span", { text: String(b.types) }), h("span", { text: String(b.cards) }))))
      : h("p", { class: "sx-empty", text: "No bank's cards run on this network yet. A bank picks the network when it makes a card type." }));
  }
  function mSettings(view, m, x, refresh) {
    const s = m.settings, r = inst?.rules || {};
    const num = (id, v, min, max, step = 1) => h("input", { class: "input", id, type: "number", min, max, step, value: String(v) });
    const color = h("input", { class: "input", id: "bk-mcol", type: "color", value: s.color || "#2457eb" });
    const slogan = h("input", { class: "input", id: "bk-mslo", maxlength: 60, value: s.slogan || "", placeholder: "A short line under the name" });
    const f = { color, slogan };
    const parts = [section("Look", field("Colour", color), field("Slogan", slogan))];
    if (m.type === "bank") {
      f.loanRatePct = num("bk-mrate", s.loanRatePct ?? 100, r.loanRatePct?.[0] ?? 50, r.loanRatePct?.[1] ?? 200);
      f.reserve = num("bk-mres", (s.reserve || 0) / 100, 0, 1e9, 100);
      f.maxLoan = num("bk-mmax", (s.maxLoan || 0) / 100, 0, 1e9, 100);
      f.savingsBp = num("bk-msav", (s.savingsBp ?? 50) / 100, 0, (r.savingsBpMax ?? 150) / 100, 0.05);
      f.atmFee = num("bk-matm", (s.atmFee || 0) / 100, 0, (r.atmFeeMax ?? 500) / 100, 0.25);
      parts.push(section("Lending",
        field("Loan rates (% of the standard rate)", f.loanRatePct, `${r.loanRatePct?.[0] ?? 50}% to ${r.loanRatePct?.[1] ?? 200}%. Below 100 is cheaper than other banks.`),
        field("Keep in reserve ($)", f.reserve, "This much always stays in the bank's account and is never lent. 0 lends everything."),
        field("Biggest single loan ($)", f.maxLoan, "0 means no cap beyond the customer's credit score.")),
        section("Savings and ATMs",
          field("Savings interest (% a week)", f.savingsBp, `Up to ${(r.savingsBpMax ?? 150) / 100}%. Paid daily from the bank's account.`),
          field("ATM fee for other banks' customers ($)", f.atmFee, `Up to ${money(r.atmFeeMax ?? 500)}. Your own customers never pay it.`)));
    }
    if (m.type === "network") {
      f.feeBp = num("bk-mfee", (s.feeBp || 0) / 100, 0, (r.networkFeeMaxBp ?? 100) / 100, 0.05);
      parts.push(section("Fees", field("Fee on every purchase (%)", f.feeBp, `Up to ${(r.networkFeeMaxBp ?? 100) / 100}%. The bank that made the card pays it.`)));
    }
    const save = () => act(`/api/bank/institutions/${m.id}/settings`, {
      color: color.value, slogan: slogan.value,
      ...(m.type === "bank" ? { loanRatePct: Number(f.loanRatePct.value), reserve: dollarsIn(f.reserve.value || 0), maxLoan: dollarsIn(f.maxLoan.value || 0), savingsBp: Math.round(Number(f.savingsBp.value) * 100), atmFee: Math.round(Number(f.atmFee.value) * 100) } : {}),
      ...(m.type === "network" ? { feeBp: Math.round(Number(f.feeBp.value) * 100) } : {}),
    }, refresh);
    view.append(h("div", { class: "bk-form bk-settings" }, ...parts, h("div", { class: "sx-extra" }, btn("Save settings", save, "primary"), btn("Cancel", () => { mtab = "overview"; draw(); }))));
  }

  // ---------- Banks ----------
  function banksView(view) {
    if (!inst) { view.append(h("p", { class: "sx-empty", text: "Loading…" })); getJson("/api/bank/institutions").then((r) => { inst = r; draw(); }).catch(() => {}); return; }
    const reloadInst = async () => { inst = await getJson("/api/bank/institutions").catch(() => inst); await load(); };
    view.append(h("p", { class: "sx-desc", text: `Your accounts are at ${data.bank.name}. A bank lends to its customers from its own money, pays their savings interest, makes its own cards and runs ATMs; moving your accounts keeps your money and account numbers.` }));
    if (inst.governments.length) view.append(governmentCard(inst.governments[0].name, inst.governments[0].color, () => go("budget")));
    const bankCard = (b) => {
      const mine = data.bank.id === b.id;
      return h("div", { class: "bk-inst", style: `--cc:${b.color}` },
        h("div", { class: "bk-loan-top" }, h("div", {}, h("b", { text: b.name }), h("span", { class: "sx-sub", text: [b.primary ? "The server's main bank" : "", b.slogan, `${b.customers} customer${b.customers === 1 ? "" : "s"}`, b.atms ? `${b.atms} ATM${b.atms === 1 ? "" : "s"}` : "", b.branches ? `${b.branches} branch${b.branches === 1 ? "" : "es"}` : ""].filter(Boolean).join(" · ") })),
          mine ? h("span", { class: "bk-band", text: b.primary ? "Your bank · Main bank" : "Your bank" }) : btn("Move my accounts here", () => confirmDo(`Bank with ${b.name}?`, "Your checking and savings move there (same money, same numbers). Personal loans must be paid off first.", () => act("/api/bank/switch", { bank: b.id }, reloadInst)), "primary")),
        h("div", { class: "bk-parts" },
          h("div", {}, h("span", { text: "Savings interest" }), h("b", { text: `${pctOf(b.savingsBp)} a week` })),
          h("div", {}, h("span", { text: "Loan rates" }), h("b", { text: b.loanRatePct === 100 ? "Standard" : `${b.loanRatePct}% of standard` })),
          h("div", {}, h("span", { text: "ATM fee (other banks' customers)" }), h("b", { text: b.atmFee ? money(b.atmFee) : "Free" }))),
        b.products.length ? h("div", { class: "bk-prodlist" }, ...b.products.map((p) => h("span", { class: `bk-prod ${p.active ? "" : "bk-off"}`, style: `--cc:${p.color}`, text: `${p.name}${p.inviteOnly ? " (invite only)" : ""} · ${p.kindName}${p.network ? ` · ${p.network.name}` : ""}${p.weeklyFee ? ` · ${money(p.weeklyFee)}/wk` : ""}${p.cashbackBp ? ` · ${pctOf(p.cashbackBp)} back` : ""}` }))) : h("p", { class: "sx-sub", text: "No cards yet." }),
        b.runs || inst.owner ? h("div", { class: "sx-extra" }, btn("Bank settings", () => instDialog(b, "bank", reloadInst)), btn("New card type", () => productDialog(b, null, reloadInst)),
          ...b.products.map((p) => btn(`Edit ${p.name}`, () => productDialog(b, p, reloadInst))),
          ...b.products.filter((p) => p.inviteOnly).map((p) => btn(`Invites: ${p.name}`, () => inviteDialog(b, p, reloadInst))),
          inst.owner && !b.primary ? btn("Make main bank", () => confirmDo(`Make ${b.name} the main bank?`, "Players who never picked a bank bank here, and new players start here.", () => act("/api/bank/primary", { bank: b.id }, reloadInst))) : null,
          b.founder || inst.owner ? btn("Hand it over", () => transferDialog(b, reloadInst)) : null) : null);
    };
    const banks = [...inst.banks].sort((a, b) => Number(b.primary) - Number(a.primary));
    view.append(section("Banks", banks.length ? h("div", { class: "sx-list" }, ...banks.map(bankCard)) : h("p", { class: "sx-empty", text: "No banks are open yet." })));
    const simple = (x, kind, extra) => h("div", { class: "bk-inst", style: `--cc:${x.color}` },
      h("div", { class: "bk-loan-top" }, h("div", {}, h("b", { text: x.name }), h("span", { class: "sx-sub", text: [x.slogan, `Run by ${x.owner}`, extra].filter(Boolean).join(" · ") }))),
      x.runs || inst.owner ? h("div", { class: "sx-extra" }, btn("Settings", () => instDialog(x, kind, reloadInst)), x.founder || inst.owner ? btn("Hand it over", () => transferDialog(x, reloadInst)) : null) : null);
    if (inst.networks.length || inst.owner) view.append(section("Card networks", inst.networks.length ? h("div", { class: "sx-list" }, ...inst.networks.map((n) => simple(n, "network", `${pctOf(n.feeBp)} of every purchase, from the card's bank`)))
      : h("p", { class: "sx-empty", text: "No card networks yet." })));
    if (inst.governments.length || inst.owner) view.append(section("Government", inst.governments.length ? h("div", { class: "sx-list" }, ...inst.governments.map((g) => simple(g, "government", "Taxes go here")))
      : h("p", { class: "sx-empty", text: "No government yet." })));
    if (inst.owner) view.append(section("Found one (server owner)", h("p", { class: "sx-desc", text: "Only you can found banks, card networks and the government. You name them, and you can hand any of them to another player later. They're private companies off the stock market; their money is in their company account (Business tab)." }),
      h("div", { class: "sx-extra" }, btn("Found a bank", () => foundDialog("bank", reloadInst), "primary"), btn("Found a card network", () => foundDialog("network", reloadInst)), btn("Set up the government", () => foundDialog("government", reloadInst)))));
  }
  function foundDialog(type, after) {
    const name = h("input", { class: "input", id: "bk-iname", maxlength: 28, placeholder: { bank: "Bank name", network: "Network name", government: "Government name" }[type] });
    const ticker = h("input", { class: "input", id: "bk-itick", maxlength: 5, placeholder: "ABCD", autocomplete: "off" });
    const color = h("input", { class: "input", id: "bk-icol", type: "color", value: "#2457eb" });
    const about = h("input", { class: "input", id: "bk-iabout", maxlength: 200, placeholder: "One line about it (optional)" });
    openDialog({
      title: { bank: "Found a bank", network: "Found a card network", government: "Set up the government" }[type],
      body: h("div", { class: "bk-form" }, field("Name", name), field("Short code", ticker, "3 to 5 capital letters, like a ticker."), field("Colour", color, "Used on its cards and in #Bank."), field("About", about)),
      actions: [{ label: "Cancel" }, { label: "Found it", kind: "primary", onClick: () => act("/api/bank/institutions", { type, name: name.value, ticker: ticker.value.toUpperCase(), color: color.value, description: about.value }, after) }],
    });
  }
  function instDialog(x, kind, after) {
    const color = h("input", { class: "input", id: "bk-scol", type: "color", value: x.color || "#2457eb" });
    const slogan = h("input", { class: "input", id: "bk-sslo", maxlength: 60, value: x.slogan || "", placeholder: "A short line under the name" });
    const r = inst.rules;
    const num = (id, v, min, max, step = 1) => h("input", { class: "input", id, type: "number", min, max, step, value: String(v) });
    const atm = num("bk-satm", (x.atmFee || 0) / 100, 0, r.atmFeeMax / 100, 0.25);
    const rate = num("bk-srate", x.loanRatePct || 100, r.loanRatePct[0], r.loanRatePct[1]);
    const sav = num("bk-ssav", (x.savingsBp ?? 50) / 100, 0, r.savingsBpMax / 100, 0.05);
    const fee = num("bk-sfee", (x.feeBp || 0) / 100, 0, r.networkFeeMaxBp / 100, 0.05);
    const fields = [field("Colour", color), field("Slogan", slogan)];
    if (kind === "bank") fields.push(field("ATM fee for other banks' customers ($)", atm, `Up to ${money(r.atmFeeMax)}. Your own customers never pay it.`),
      field("Loan rates (% of the standard rate)", rate, `${r.loanRatePct[0]}% to ${r.loanRatePct[1]}%. Loans come out of the bank's account, and repayments go back in.`),
      field("Savings interest (% a week)", sav, `Up to ${r.savingsBpMax / 100}%. Paid daily from the bank's account.`));
    if (kind === "network") fields.push(field("Fee on every purchase (%)", fee, `Up to ${r.networkFeeMaxBp / 100}%. The bank that made the card pays it.`));
    openDialog({
      title: `${x.name} settings`,
      body: h("div", { class: "bk-form" }, ...fields),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act(`/api/bank/institutions/${x.id}/settings`, {
        color: color.value, slogan: slogan.value, atmFee: Math.round(Number(atm.value) * 100), loanRatePct: Number(rate.value), savingsBp: Math.round(Number(sav.value) * 100), feeBp: Math.round(Number(fee.value) * 100) }, after) }],
    });
  }
  function productDialog(b, p, after) {
    const r = inst.rules;
    const name = h("input", { class: "input", id: "bk-pname", maxlength: 28, value: p?.name || "", placeholder: "Platinum, Gold, Student…" });
    const kind = h("select", { class: "input", id: "bk-pkind", disabled: Boolean(p) }, ...["debit", "credit", "charge", "prepaid", "business"].map((k) => h("option", { value: k, text: `${r.kinds[k].name}: ${r.kinds[k].from.toLowerCase()}` })));
    kind.value = p?.kind || "credit";
    const net = h("select", { class: "input", id: "bk-pnet" }, h("option", { value: "", text: "No network" }), ...inst.networks.map((n) => h("option", { value: String(n.id), text: n.name })));
    net.value = p?.network ? String(p.network.id) : "";
    const color = h("input", { class: "input", id: "bk-pcol", type: "color", value: p?.color || b.color || "#2457eb" });
    const num = (id, v, min, max, step = 1) => h("input", { class: "input", id, type: "number", min, max, step, value: String(v) });
    const fee = num("bk-pfee", (p?.weeklyFee || 0) / 100, 0, r.feeMax / 100, 0.5);
    const cash = num("bk-pcash", (p?.cashbackBp || 0) / 100, 0, r.cashbackMaxBp / 100, 0.25);
    const lim = num("bk-plim", p?.limitPct || 100, r.limitPct[0], r.limitPct[1], 5);
    const min = num("bk-pmin", p?.minScore || 300, 300, 850);
    const active = h("select", { class: "input", id: "bk-pact" }, h("option", { value: "1", text: "Offered" }), h("option", { value: "0", text: "Hidden (cards already out keep working)" }));
    active.value = p && !p.active ? "0" : "1";
    const invite = h("select", { class: "input", id: "bk-pinv" }, h("option", { value: "0", text: "Anyone who qualifies" }), h("option", { value: "1", text: "Invite only" }));
    invite.value = p?.inviteOnly ? "1" : "0";
    const perks = h("input", { class: "input", id: "bk-pperks", maxlength: 120, value: p?.perks || "", placeholder: "Free ATMs, priority service… (optional)" });
    let design = p?.design || null;
    const look = h("div", { class: "bk-plook" });
    const paintLook = () => look.replaceChildren(cardArt({ bank: b.name, last4: "0000", label: name.value || "Card", kindName: "", network: inst.networks.find((n) => String(n.id) === net.value)?.name || "", color: color.value, design }, true),
      btn(design ? "Change design" : "Design it", () => designDialog({ bank: b.name, last4: "0000", label: name.value || "Card", network: inst.networks.find((n) => String(n.id) === net.value)?.name || "", color: color.value, design }, { product: name.value || "this card", onSave: (d) => { design = d; paintLook(); } })),
      design ? btn("Plain color", () => { design = null; paintLook(); }) : null);
    paintLook();
    net.addEventListener("change", paintLook);
    openDialog({
      title: p ? `Edit ${p.name}` : `New card type at ${b.name}`,
      body: h("div", { class: "bk-form" }, field("Card name", name), field("Type", kind, p ? "The type can't change." : "Debit cards are only for customers of this bank."), field("Network", net), field("Colour", color, "Used when the card has no design."), field("Card design", look),
        field("Weekly fee ($)", fee, "Paid to the bank from the holder's checking."), field("Cashback (%)", cash, "Paid by the bank on every purchase."),
        field("Credit limit (% of the usual for the holder's score)", lim, "Credit cards: the limit. Charge cards: spending power (no preset limit, paid in full every week)."), field("Lowest credit score", min), field("Offer it", active),
        field("Who can get it", invite, "Invite-only cards are hidden from everyone you haven't invited, like a black card."), field("Benefits", perks, "Shown on the card.")),
      actions: [...(p ? [{ label: "Delete for everyone", kind: "danger", onClick: () => setTimeout(() => deleteProduct(b, p, after), 0) }] : []),
        { label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act(`/api/bank/institutions/${b.id}/products`, {
        id: p?.id, name: name.value, kind: kind.value, network: net.value ? Number(net.value) : null, color: color.value, weeklyFee: Math.round(Number(fee.value) * 100),
        cashbackBp: Math.round(Number(cash.value) * 100), limitPct: Number(lim.value), minScore: Number(min.value), active: active.value === "1", inviteOnly: invite.value === "1", perks: perks.value, design }, after) }],
    });
  }
  // The bank stops a card type: every card of it closes. Money loaded on a card goes back to its holder; a card that still owes
  // money stops working and closes by itself once it's paid off.
  function deleteProduct(b, p, after) {
    openDialog({
      title: `Delete ${p.name} for everyone?`,
      body: h("div", { class: "bk-form" },
        h("p", { text: `Every ${p.name} card closes and nobody can get one again. This can't be undone.` }),
        h("ul", { class: "bk-list" },
          h("li", { text: "Money loaded on a card goes back to its holder's checking." }),
          h("li", { text: "A card that still owes money stops working right away, keeps its weekly bill, and closes once it's paid off. No debt is wiped." }),
          h("li", { text: "Holders get a message, and open requests and invites for it end." }))),
      actions: [{ label: "Cancel" }, { label: "Delete for everyone", kind: "danger", onClick: () => act(`/api/bank/institutions/${b.id}/products/${p.id}/delete`, {}, after) }],
    });
  }
  function inviteDialog(b, p, after) {
    const to = h("input", { class: "input", id: "bk-ito", placeholder: "Gamertag", autocomplete: "off" });
    const list = p.invites || [];
    openDialog({
      title: `Invites: ${p.name}`,
      body: h("div", { class: "bk-form" }, field("Invite a player", to, "Only invited players see this card, and each invite works once."),
        list.length ? h("div", { class: "sx-list" }, ...list.map((i) => h("div", { class: "bk-loan-top" }, h("span", { text: `${i.name}${i.used ? " · has the card" : " · invited"}` }),
          i.used ? null : btn("Cancel invite", () => act(`/api/bank/institutions/${b.id}/invites`, { product: p.id, to: i.name, remove: true }, after))))) : h("p", { class: "sx-sub", text: "Nobody is invited yet." })),
      actions: [{ label: "Close" }, { label: "Invite", kind: "primary", onClick: () => act(`/api/bank/institutions/${b.id}/invites`, { product: p.id, to: to.value }, after) }],
    });
  }
  function transferDialog(x, after) {
    const to = h("input", { class: "input", id: "bk-tto", placeholder: "Gamertag", autocomplete: "off" });
    openDialog({
      title: `Hand over ${x.name}`,
      body: h("div", { class: "bk-form" }, field("New owner", to, "They become its Founder, with its account and everything in it. The server owner can still manage it.")),
      actions: [{ label: "Cancel" }, { label: "Hand it over", kind: "primary", onClick: () => act(`/api/bank/institutions/${x.id}/transfer`, { to: to.value }, after) }],
    });
  }
  // ---------- Public budget: where the government's money comes from and where it goes ----------
  let budget = null;
  const loadBudget = async () => { try { budget = await getJson("/api/bank/budget"); } catch (e) { budget = { error: e.message }; } if (tab === "budget" || (tab === "manage" && mtab === "budget")) draw(); };
  const budgetAct = async (path, payload) => { const r = await postJson(path, payload); toast?.(r.message || "Done."); budget = null; await loadBudget(); return r; };
  const PROJECT_STATUS = { proposed: "Waiting for an answer", funded: "Funded, being built", declined: "Declined", done: "Built" };
  function shareRows(rows, total, cls) {
    if (!rows.length) return h("p", { class: "sx-empty", text: "Nothing in the last 30 days." });
    return h("div", { class: "bk-bud" }, ...rows.map((r) => h("div", { class: "bk-bud-row" },
      h("span", { class: "bk-bud-name", text: r.label }),
      h("span", { class: "bk-bud-bar", "aria-hidden": "true" }, h("i", { class: cls, style: `width:${total ? Math.max(2, Math.round((r.cents / total) * 100)) : 0}%` })),
      h("b", { text: money(r.cents) }))));
  }
  function projectRow(p, gov) {
    const b = budget;
    const btns = [];
    if (gov && p.status === "proposed") btns.push(btn(`Fund ${money(p.cents)}`, () => answerProject(p, "fund"), "primary"), btn("Decline", () => answerProject(p, "decline")));
    if (p.status === "funded" && (gov || (b.town?.mayor && b.town.id === p.townId))) btns.push(btn("Mark as built", () => confirmDo(`Is "${p.title}" built?`, "It shows as built on the public budget.", () => budgetAct(`/api/bank/budget/projects/${p.id}`, { action: "done" }))));
    return h("div", { class: "bk-inst" },
      h("div", { class: "bk-loan-top" }, h("div", {}, h("b", { text: `${p.title} · ${p.town}` }), h("span", { class: "sx-sub", text: `${money(p.cents)} · asked by ${p.by} · ${fmtDate(p.at)}` })),
        h("span", { class: "bk-band", text: PROJECT_STATUS[p.status] || p.status })),
      p.about ? h("p", { class: "sx-desc", text: p.about }) : null,
      p.answer ? h("p", { class: "sx-sub", text: `Government: ${p.answer}` }) : null,
      btns.length ? h("div", { class: "sx-extra" }, ...btns) : null);
  }
  function answerProject(p, action) {
    const answer = h("input", { class: "input", id: "bk-pans", maxlength: 200, placeholder: action === "fund" ? "Optional: a note for the town" : "Why not? The mayor and everyone can see it." });
    openDialog({
      title: action === "fund" ? `Fund "${p.title}"?` : `Decline "${p.title}"?`,
      body: h("div", { class: "bk-form" }, h("p", { class: "sx-desc", text: action === "fund" ? `${money(p.cents)} goes from the government's account to ${p.by}'s checking, for ${p.town}. It shows on the public budget.` : "The mayor is told, with your answer." }), field("Answer", answer)),
      actions: [{ label: "Cancel" }, { label: action === "fund" ? "Fund it" : "Decline", kind: "primary", onClick: () => budgetAct(`/api/bank/budget/projects/${p.id}`, { action, answer: answer.value }) }],
    });
  }
  function proposeDialog() {
    const title = h("input", { class: "input", id: "bk-ptitle", maxlength: 60, placeholder: "e.g. A park by the town hall" });
    const about = h("textarea", { class: "input", id: "bk-pabout", maxlength: 400, rows: 3, placeholder: "What you'll build and why it helps the town" });
    const amount = h("input", { class: "input", id: "bk-pamt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    openDialog({
      title: `Ask ${budget.government.name} for a project`,
      body: h("div", { class: "bk-form" }, field("Project", title), field("About it", about), field("How much it needs", amount, "If it's funded, the money goes to your checking, for the project. Everybody can see the request.")),
      actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: () => budgetAct("/api/bank/budget/projects", { title: title.value, about: about.value, amount: dollarsIn(amount.value) }) }],
    });
  }
  function spendDialog() {
    const cats = (budget.categories || []).filter(([k]) => k !== "projects");
    const cat = h("select", { class: "input", id: "bk-scat" }, ...cats.map(([k, l]) => h("option", { value: k, text: l })));
    const to = h("select", { class: "input", id: "bk-sto" }, h("option", { value: "player", text: "A player" }), h("option", { value: "company", text: "A company" }));
    const name = h("input", { class: "input", id: "bk-sname", maxlength: 32, placeholder: "Gamertag" });
    to.addEventListener("change", () => { name.placeholder = to.value === "company" ? "Company name or ticker" : "Gamertag"; });
    const amount = h("input", { class: "input", id: "bk-samt", inputmode: "decimal", placeholder: "$0.00", autocomplete: "off" });
    const purpose = h("input", { class: "input", id: "bk-spur", maxlength: 120, placeholder: "e.g. First prize, winter build contest" });
    openDialog({
      title: "Pay from the budget",
      body: h("div", { class: "bk-form" }, field("Category", cat), field("To", to), field("Who", name), field("Amount", amount, `The government has ${money(budget.government.balance)}.`),
        field("What it's for", purpose, "Shown to everybody on the public budget.")),
      actions: [{ label: "Cancel" }, { label: "Pay", kind: "primary", onClick: () => budgetAct("/api/bank/budget/spend", { category: cat.value, to: to.value, name: name.value, amount: dollarsIn(amount.value), purpose: purpose.value }) }],
    });
  }
  function budgetView(view) {
    if (!budget) { view.append(h("p", { class: "sx-empty", text: "Loading…" })); loadBudget(); return; }
    if (budget.error) { view.append(h("p", { class: "sx-empty", text: budget.error })); return; }
    const b = budget, g = b.government;
    if (!g) { view.append(h("p", { class: "sx-empty", text: "There's no government yet. When the server owner sets one up, its budget shows here." })); return; }
    const maxWk = Math.max(1, ...b.weeks.map((w) => Math.max(w.income, w.spent)));
    view.append(
      h("section", { class: "bk-hero" },
        h("div", { class: "bk-hero-top" }, h("span", { class: "bk-hero-bank" }, h("i", { "aria-hidden": "true" }), h("b", { text: g.name })), h("span", { class: "sx-sub", text: `Run by ${g.owner}` })),
        h("span", { class: "sx-k", text: "In the government's account" }),
        h("b", { class: "bk-hero-num", title: moneyExact(g.balance), text: money(g.balance) }),
        h("div", { class: "bk-hero-split" },
          h("div", {}, h("span", { text: "In, 30 days" }), h("b", { class: "sx-up", text: money(b.month.income) })),
          h("div", {}, h("span", { text: "Out, 30 days" }), h("b", { text: money(b.month.spent) })),
          h("div", {}, h("span", { text: "All time in / out" }), h("b", { text: `${money(b.allTime.income)} / ${money(b.allTime.spent)}` })))),
      section("The last 8 weeks",
        h("div", { class: "bk-weeks", role: "img", "aria-label": b.weeks.map((w) => `Week of ${fmtDate(w.week)}: ${money(w.income)} in, ${money(w.spent)} out`).join("; ") },
          ...b.weeks.map((w) => h("div", { class: "bk-week", title: `Week of ${fmtDate(w.week)}: ${money(w.income)} in, ${money(w.spent)} out` },
            h("div", { class: "bk-week-bars" }, h("i", { class: "bk-in", style: `height:${Math.round((w.income / maxWk) * 100)}%` }), h("i", { class: "bk-out", style: `height:${Math.round((w.spent / maxWk) * 100)}%` })),
            h("span", { text: fmtDate(w.week) })))),
        h("div", { class: "bk-legend" }, h("span", {}, h("i", { class: "bk-in" }), "Money in"), h("span", {}, h("i", { class: "bk-out" }), "Money out"))),
      section("Where the money comes from (30 days)", shareRows(b.income, b.month.income, "bk-in")),
      section("Where it goes (30 days)", shareRows(b.spending, b.month.spent, "bk-out")),
      section("Town projects",
        h("p", { class: "sx-desc", text: "Mayors ask the government to fund projects for their town. Every request and answer is public." }),
        b.town?.mayor ? h("div", { class: "sx-extra" }, btn(`Ask for a project for ${b.town.name}`, proposeDialog, "primary")) : null,
        b.projects.length ? h("div", { class: "sx-list" }, ...b.projects.map((p) => projectRow(p, b.canManage))) : h("p", { class: "sx-empty", text: "No project requests yet." })),
      section("Every payment",
        b.payments.length ? h("div", { class: "bk-tx" }, ...b.payments.map((p) => h("div", { class: "bk-txrow" },
          h("div", { class: "bk-txmain" }, h("b", { text: `${p.label}: ${p.purpose}` }), h("span", { class: "sx-sub", text: [`To ${p.to}`, p.by ? `by ${p.by}` : "", fmtWhen(p.at)].filter(Boolean).join(" · ") })),
          h("b", { text: `−${money(p.cents)}` })))) : h("p", { class: "sx-empty", text: "The government hasn't spent anything yet." })),
      b.canManage ? h("div", { class: "sx-extra" }, btn("Pay from the budget", spendDialog, "primary")) : null,
      howItWorks("Taxes, police fines, court fees and licenses go into the government's account. When an agency does that job, its fees go to the agency first.",
        "Whoever runs the government decides how to spend it. Every payment has a category and a reason, and shows here for everybody."));
  }
  const govPage = governmentPage({ toast, redraw: () => { if (tab === "budget") draw(); }, goBanks: () => go("banks"), budget: budgetView });
  const goGov = async (sub) => { await go("budget"); govPage.open(sub); draw(); };
  function mBudget(view) {
    if (!budget) { view.append(h("p", { class: "sx-empty", text: "Loading…" })); loadBudget(); return; }
    if (budget.error || !budget.government) { view.append(h("p", { class: "sx-empty", text: budget.error || "No government." })); return; }
    const open = budget.projects.filter((p) => p.status === "proposed");
    view.append(
      h("div", { class: "sx-extra" }, btn("Pay from the budget", spendDialog, "primary"), btn("Open the public budget", () => goGov("budget"))),
      section(`Project requests${open.length ? ` (${open.length} waiting)` : ""}`, open.length ? h("div", { class: "sx-list" }, ...open.map((p) => projectRow(p, true))) : h("p", { class: "sx-empty", text: "No requests waiting. Mayors ask from the public budget page." })),
      section("Where it goes (30 days)", shareRows(budget.spending, budget.month.spent, "bk-out")));
  }

  // Change many card types of one bank at once: pick what to change (only those parts change), where the new look comes
  // from, and which card types. Shows each card before and after, and the Manage page keeps an Undo.
  let bulkUndo = null;
  function bulkDialog(m, prods, after) {
    const art = (p, design, back) => { const c = { bank: m.name, last4: "0000", label: p.name, kindName: p.kindName, network: p.network?.name || "", color: p.color, design };
      // Drawn at full size and scaled down, so small previews look exactly like the real card.
      const inner = h("div", { class: "bk-bulkin" }, back ? cardBack(c) : cardArt(c)), box = h("div", { class: "bk-bulkcard" }, inner);
      new ResizeObserver(() => { const s = box.clientWidth / 360; inner.style.transform = `scale(${s})`; box.style.height = `${inner.offsetHeight * s}px`; }).observe(box);
      return box; };
    const groups = new Set(["back"]), picked = new Set(prods.map((p) => p.id));
    let from = cardStyleOf(prods[0].design || CARD_STARTS[0].style), fromName = prods[0].name, side = "back";
    const chips = (items, isOn, toggle) => h("div", { class: "sx-chips bk-bulkchips" }, ...items.map((it) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(isOn(it.id)), text: it.name,
      onclick: (e) => { toggle(it.id); e.currentTarget.setAttribute("aria-pressed", String(isOn(it.id))); paint(); } })));
    const groupChips = chips(DESIGN_GROUPS, (id) => groups.has(id), (id) => { groups.has(id) ? groups.delete(id) : groups.add(id); side = groups.has("back") && groups.size === 1 ? "back" : groups.has("back") ? side : "front"; });
    const typeChips = () => chips(prods, (id) => picked.has(id), (id) => { picked.has(id) ? picked.delete(id) : picked.add(id); });
    let typesEl = typeChips();
    const allNone = h("div", { class: "sx-extra" }, btn("All", () => { prods.forEach((p) => picked.add(p.id)); const n = typeChips(); typesEl.replaceWith(n); typesEl = n; paint(); }),
      btn("None", () => { picked.clear(); const n = typeChips(); typesEl.replaceWith(n); typesEl = n; paint(); }));
    const fromLabel = h("b"), fromPick = h("select", { class: "input", "aria-label": "Copy from" },
      ...prods.map((p) => h("option", { value: String(p.id), text: p.name })), h("option", { value: "new", text: "A new design (make it now)" }));
    fromPick.addEventListener("change", () => {
      if (fromPick.value === "new") return designDialog({ bank: m.name, last4: "0000", label: "Card", network: prods[0].network?.name || "", color: prods[0].color, design: from },
        { product: "the new look", onSave: (d) => { from = d; fromName = "your new design"; paint(); } });
      const p = prods.find((x) => String(x.id) === fromPick.value); from = cardStyleOf(p.design || CARD_STARTS[0].style); fromName = p.name; paint();
    });
    const sideTabs = h("div", { class: "bk-dside", role: "tablist" }, ...[["front", "Front"], ["back", "Back"]].map(([k, l]) => h("button", { type: "button", role: "tab", class: "sx-chip", "data-side": k, text: l, onclick: () => { side = k; paint(); } })));
    const grid = h("div", { class: "bk-bulkgrid" }), sum = h("p", { class: "sx-note" });
    const plan = () => prods.filter((p) => picked.has(p.id)).map((p) => ({ p, before: cardStyleOf(p.design), after: mergeGroups(p.design, from, [...groups]) }));
    function paint() {
      fromLabel.textContent = fromName;
      sideTabs.querySelectorAll("[data-side]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.side === side)));
      const list = plan(), changing = list.filter((x) => JSON.stringify(x.before) !== JSON.stringify(x.after));
      sum.textContent = !groups.size ? "Pick at least one thing to change." : !list.length ? "Pick at least one card type."
        : `${changing.length} of ${list.length} card type${list.length === 1 ? "" : "s"} will change${changing.length < list.length ? " (the rest already match)" : ""}. Everything you didn't pick stays as each card has it. Every card already out changes too.`;
      grid.replaceChildren(...list.map(({ p, before, after: aft }) => h("div", { class: "bk-bulkrow" }, h("b", { text: p.name }),
        h("div", { class: "bk-bulkpair" }, h("div", {}, h("small", { text: "Now" }), art(p, before, side === "back")), h("span", { class: "bk-bulkarrow", "aria-hidden": "true", text: "→" }), h("div", {}, h("small", { text: "After" }), art(p, aft, side === "back"))))));
    }
    paint();
    openDialog({
      title: `Change many ${m.name} card types`,
      body: h("div", { class: "bk-bulk" },
        h("div", { class: "bk-bulkstep" }, h("b", { text: "1. What to change" }), groupChips),
        h("div", { class: "bk-bulkstep" }, h("b", { text: "2. Copy it from" }), fromPick, h("span", { class: "sx-sub" }, "Taking the picked parts from ", fromLabel, ".")),
        h("div", { class: "bk-bulkstep" }, h("b", { text: "3. Which card types" }), typesEl, allNone),
        h("div", { class: "bk-bulkstep" }, h("div", { class: "bk-bulkprevhead" }, h("b", { text: "4. Check it" }), sideTabs), sum, grid)),
      actions: [{ label: "Cancel" }, { label: "Change them", kind: "primary", onClick: async () => {
        if (!groups.size) throw new Error("Pick at least one thing to change.");
        if (!picked.size) throw new Error("Pick at least one card type.");
        const r = await postJson(`/api/bank/institutions/${m.id}/products/bulk`, { products: [...picked], from, groups: [...groups] });
        bulkUndo = { bank: m.id, list: r.undo, message: `${r.message} Not what you wanted?` };
        toast?.(r.message); await after();
      } }],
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
        h("div", {}, h("b", { text: l.kind === "mortgage" ? `Mortgage #${l.id} · ${l.plotLabel || "Plot"}` : `${l.kind === "business" ? "Business" : "Personal"} loan #${l.id}` }),
          h("span", { class: "sx-sub", text: l.foreclosed ? `Taken back by the bank ${fmtDate(l.closedAt)}` : l.status === "paid" ? `Paid off ${fmtDate(l.closedAt)}`
            : l.status === "defaulted" ? (l.kind === "mortgage" ? "In default: the bank is taking the plot back. Pay it off to keep it." : "In default")
            : l.kind === "mortgage" ? `${money(l.weekly)} a week${l.nextDue ? ` · next ${fmtDate(l.nextDue)}` : ""} · ends ${fmtDate(l.endsAt)}` : `${money(l.daily)} a day · ends ${fmtDate(l.endsAt)}` })),
        h("b", { text: l.foreclosed ? "Closed" : l.status === "paid" ? "Paid" : `${money(l.owed)} left` })),
      h("div", { class: "bk-bar" }, h("i", { style: `width:${pct.toFixed(1)}%` })),
      h("span", { class: "sx-sub", text: `${l.kind === "mortgage" ? `Price ${money(l.price)} · ${money(l.down)} down · ` : ""}Borrowed ${money(l.principal)} at ${pctOf(l.rateBp)} · ${money(l.paid)} paid${l.fees ? ` · ${money(l.fees)} late fees` : ""}${l.behind > 0 && l.status === "active" ? ` · ${money(l.behind)} behind` : ""}` }),
      l.status !== "paid" ? h("div", { class: "sx-extra" }, btn(l.kind === "mortgage" ? "Pay it off" : "Pay it all", () => act(payPath, {}), "primary"), btn("Pay some", () => payLoanDialog(l, payPath))) : null);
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
  // Mortgages are taken out in game, when buying a plot or an apartment; here they're explained and paid.
  function mortgageSection() {
    const m = data.offers.mortgage, list = data.loans.filter((l) => l.kind === "mortgage");
    const offer = !m ? null : m.downBp == null
      ? h("p", { class: "sx-warn", text: `Mortgages need a Fair credit score or better. Yours is ${data.score.score} (${data.score.band}).` })
      : h("div", { class: "sx-cards" },
          card("Down payment", `${pctOf(m.downBp)}+`, `With your ${data.score.band} score`),
          card("Interest", `${pctOf(m.rateBp)} to ${pctOf(m.rateBp * 2)}`, `From ${m.lender}: 4, 8 or 12 weeks`),
          card("You can borrow", money(Math.max(0, m.limit - m.owed)), `For plots of ${money(m.min)} or more`));
    return section("Mortgages",
      h("p", { class: "sx-desc", text: "Buy a plot or an apartment now and pay for it over a few weeks. In game, when you buy a plot that's for sale or claim an apartment with a price, choose Buy with a mortgage: you pay the down payment, the bank pays the seller the rest, and you pay the bank back every week from your checking (then savings)." }),
      offer,
      list.length ? h("div", { class: "sx-list" }, ...list.map((l) => loanCard(l))) : h("p", { class: "sx-empty", text: "No mortgages." }),
      h("p", { class: "sx-note", text: `The plot is the bank's security: you can't sell it, rent it out or give it up until the mortgage is paid off. Miss a weekly payment and a late fee is added. Miss 3 (or run a week past the last one) and the bank takes the plot back and sells it. You can have up to ${m?.maxOpen ?? 3} mortgages at a time.` }));
  }
  function loansView(view) {
    const personal = data.loans.filter((l) => l.kind === "personal"), business = data.loans.filter((l) => l.kind === "business");
    const open = personal.filter((l) => l.status === "active").length, bad = personal.some((l) => l.status === "defaulted");
    view.append(scoreBox());
    if (!data.settings.loansOn) view.append(h("p", { class: "sx-warn", text: "The bank isn't lending right now." }));
    else if (bad) view.append(h("p", { class: "sx-warn", text: "You have a loan in default. Pay it off before you can borrow again." }));
    else if (open >= data.offers.maxLoans) view.append(h("p", { class: "sx-warn", text: `You have ${data.offers.maxLoans} loans. Pay one off to borrow again.` }));
    else if (data.offers.lenderPaused) view.append(h("p", { class: "sx-warn", text: `${data.offers.lender} isn't giving out loans right now. Try again later, or move your accounts to another bank.` }));
    else if (!data.offers.loan) view.append(h("p", { class: "sx-warn", text: `${data.offers.lender} has no money to lend right now. Try again later, or move your accounts to another bank.` }));
    else view.append(section(`Personal loan from ${data.offers.lender}: up to ${money(data.offers.loan)} at ${pctOf(data.offers.rateBp)} a week`,
      loanForm({ max: data.offers.loan, rateBp: data.offers.rateBp, terms: data.offers.terms, min: data.offers.min, path: "/api/bank/loans", note: "The money goes into your checking, and each day's payment is taken from your checking (then savings). A missed payment adds a late fee and lowers your score." })));
    view.append(section("Your loans", personal.length ? h("div", { class: "sx-list" }, ...personal.map((l) => loanCard(l))) : h("p", { class: "sx-empty", text: "No loans. Good for you." })));
    if (business.length) view.append(section("Business loans you took", h("div", { class: "sx-list" }, ...business.map((l) => loanCard(l)))));
    view.append(mortgageSection());
    view.append(h("p", { class: "sx-note", text: "A loan still unpaid a week after its last day goes into default: a big hit to your score, and money that comes into your accounts goes to it until it's paid. Business loans are in the Business tab." }));
  }

  // ---------- Business ----------
  function companyBankDialog(co, after) {
    if (!co.banks.length) return openDialog({ title: "No banks yet", body: h("p", { text: "No bank is open yet. Only the server owner can found one." }), actions: [{ label: "OK" }] });
    const pickBank = h("select", { class: "input", id: "bk-cobank" }, ...co.banks.map((b) => h("option", { value: String(b.id), text: `${b.name}${b.primary ? " (main bank)" : ""}` })));
    pickBank.value = String(co.bank?.id || co.banks.find((b) => b.primary)?.id || co.banks[0].id);
    openDialog({
      title: `${co.company.name}'s bank`,
      body: h("div", { class: "bk-form" }, field("Bank", pickBank, "The business account moves there with its money and number. Then the business can take payments.")),
      actions: [{ label: "Cancel" }, { label: "Open the account", kind: "primary", onClick: () => act(`/api/bank/company/${co.company.id}/bank`, { bank: Number(pickBank.value) }, after) }],
    });
  }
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
    const reloadCo = async () => { company = await getJson(`/api/bank/company/${companyId}`).catch(() => company); await load(); };
    // a business needs its account at a bank before it can take any money in
    if (!co.company.institution) view.append(co.banked
      ? h("div", { class: "bk-bankline" }, h("span", { class: "sx-sub", text: `Business account at ${co.bank.name}` }),
          co.company.founder ? h("button", { type: "button", class: "bk-link", text: "Change bank", onclick: () => companyBankDialog(co, reloadCo) }) : null)
      : h("div", { class: "bk-needbank" }, h("b", { text: "This business has no bank yet" }),
          h("p", { text: "It can't take any money until it opens a business account at a bank: no sales from Cash Registers or shop chests, no invoices, no payments." }),
          co.company.founder ? btn("Choose a bank", () => companyBankDialog(co, reloadCo), "primary") : h("p", { class: "sx-sub", text: "Ask the Founder to choose one." })));
    view.append(
      h("div", { class: "sx-cards" },
        card("Company account", money(acct.balance), acct.number),
        card("Sales (30 days)", money(co.income30), "Into this account"),
        card("Profit sharing", co.profitShare.pct ? `${co.profitShare.pct}%` : "Off", `${co.profitShare.shareholders} shareholder${co.profitShare.shareholders === 1 ? "" : "s"}`)),
      h("div", { class: "sx-extra" },
        co.banked ? btn("Add money", () => companyMoveDialog("in"), "primary") : null,
        co.company.founder ? btn("Take out", () => companyMoveDialog("out")) : null,
        co.company.founder ? btn("Profit sharing", profitDialog) : null),
      h("p", { class: "sx-note", text: "Sales from your Cash Registers and shop chests, and invoices other companies pay, go into this account. Payroll is paid from it when it has enough. Only the Founder can take money out." }));
    const loanBox = section("Business loan");
    if (loan) loanBox.append(loanCard(loan, `/api/bank/loans/${loan.id}/pay`));
    else if (!co.company.founder) loanBox.append(h("p", { class: "sx-note", text: "Only the Founder can take a business loan." }));
    else if (!co.offer.max) loanBox.append(h("p", { class: "sx-note", text: "The bank isn't lending right now." }));
    else loanBox.append(h("p", { class: "sx-desc", text: `Up to ${money(co.offer.max)} from ${co.offer.lender || "the bank"} at ${pctOf(co.offer.rateBp)} a week (from your credit score of ${co.offer.founderScore} and the company's sales).` }),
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
  const stop = () => { alive = false; clearInterval(timer); root.remove(); };
  stop.show = go;
  stop.reload = reload;
  return stop;
}

