// Galaxy Business investor tools.
//   mountInvest(el, ctx)         the Founder's workspace: Dividends | Splits & buybacks | Votes
//   mountInvestorPanel(el, ctx)  read-only panel for a public company page: dividends, splits, buybacks, open votes (holders can vote)
//   mountMyDividends(el, ctx)    "Dividends I received" with the yield on what I hold (for the Portfolio page)
// ctx = { company, me, biz, toast, reload }. Every money or share action shows what will happen first, then asks to confirm.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money } from "/js/money.js";

let cssDone = false;
function css() {
  if (cssDone || document.querySelector('link[href="/biz/invest.css"]')) { cssDone = true; return; }
  cssDone = true;
  document.head.append(h("link", { rel: "stylesheet", href: "/biz/invest.css" }));
}

const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((x) => x != null && x !== false));
const usd = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const px = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Number(c) < 100 ? 4 : 2 })}`;
const pct = (v, d = 1) => `${Number(v || 0).toFixed(d)}%`;
const num = (v) => Number(v || 0).toLocaleString("en-US");
const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "–");
const when = (t) => {
  const ms = new Date(t).getTime() - Date.now(), a = Math.abs(ms);
  const d = Math.floor(a / 864e5), hh = Math.floor((a % 864e5) / 36e5), m = Math.floor((a % 36e5) / 6e4);
  const s = d ? `${d} day${d === 1 ? "" : "s"}` : hh ? `${hh} hour${hh === 1 ? "" : "s"}` : `${Math.max(1, m)} min`;
  return ms >= 0 ? `in ${s}` : `${s} ago`;
};
const toCents = (text) => { const v = Number(String(text).replace(/[$,\s]/g, "")); return Number.isFinite(v) ? Math.round(v * 100) : NaN; };
const row = (k, v, cls) => h("div", { class: `iv-row${cls ? ` ${cls}` : ""}` }, h("span", { text: k }), h("b", { text: v }));
const card = (title, sub, ...kids) => h("section", { class: "iv-card" }, h("header", {}, h("h3", { text: title }), sub ? h("p", { text: sub }) : null), ...kids);
const skeleton = () => h("div", { class: "iv-skel", "aria-busy": "true", "aria-label": "Loading" }, h("i"), h("i"), h("i"));
const errorBox = (msg, retry) => h("div", { class: "iv-error", role: "alert" }, h("p", { text: msg || "This didn't load." }), retry ? h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: retry }) : null);
const empty = (text) => h("p", { class: "iv-empty", text });
const notice = (text, kind = "info") => h("p", { class: `iv-note ${kind}`, text });

// ---- one vote: live results, and (for holders) buttons to vote ----
function voteCard(v, { onVote, readOnly }) {
  const open = v.status === "open";
  const best = Math.max(...v.options.map((o) => o.weight), 0);
  const body = h("article", { class: `iv-vote${open ? "" : " done"}` },
    h("header", {},
      h("div", {}, h("h4", { text: v.title }), h("small", { text: `${open ? `Closes ${when(v.closesAt)}` : v.status === "closing" ? "Closing now" : `Closed ${day(v.closedAt || v.closesAt)}`} · opened by ${v.by}` })),
      h("span", { class: `iv-pill ${open ? "live" : ""}`, text: open ? "Open" : v.status === "closing" ? "Counting" : "Closed" })),
    v.description ? h("p", { class: "iv-desc", text: v.description }) : null,
    h("div", { class: "iv-opts" }, ...v.options.map((o, i) => {
      const lead = best > 0 && o.weight === best;
      const bar = h("div", { class: `iv-opt${lead ? " lead" : ""}${v.winner === i ? " won" : ""}` },
        h("div", { class: "iv-opt-top" }, h("span", { text: o.label }), h("b", { text: `${pct(o.pct, 0)}` })),
        h("div", { class: "iv-bar", role: "img", "aria-label": `${o.label}: ${pct(o.pct, 0)}` }, h("i", { style: `width:${Math.max(0, Math.min(100, o.pct))}%` })),
        h("small", { text: `${num(o.weight)} ${o.weight === 1 ? "share" : "shares"} · ${o.voters} ${o.voters === 1 ? "voter" : "voters"}` }));
      if (!readOnly && v.canVote) {
        return h("div", { class: "iv-opt-wrap" }, bar, h("button", { type: "button", class: "btn btn-secondary iv-vote-btn", text: "Vote", "aria-label": `Vote for ${o.label}`, onclick: () => onVote(v, i) }));
      }
      return bar;
    })),
    h("footer", {},
      h("span", { text: `${pct(v.participationPct, 0)} of shares voted · ${v.voters} of ${v.eligible} holders` }),
      v.mine ? h("span", { class: "iv-you", text: v.mine.choice != null ? `You voted: ${v.options[v.mine.choice]?.label} (${num(v.mine.weight)} shares)` : open ? `Your vote counts ${num(v.mine.weight)} shares` : "You didn't vote" }) : (open ? h("span", { text: "Only people who owned shares when it opened can vote." }) : null)),
    !open && v.outcome ? h("p", { class: "iv-outcome", text: v.outcome }) : null,
    h("p", { class: "iv-hint", text: "Advice only: the company decides what to do with the result." }));
  return body;
}

function confirmVote(v, i, done) {
  openDialog({
    title: "Cast your vote",
    body: h("div", { class: "iv-confirm" },
      h("p", {}, "You are voting ", h("b", { text: v.options[i].label }), " on “", v.title, "”."),
      row("Your weight", `${num(v.mine?.weight)} shares`),
      notice("Your vote counts the shares you held when the vote opened. A vote can't be changed once it is sent.")),
    actions: [{ label: "Cancel" }, { label: "Send my vote", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/${v.companyId}/proposals/${v.id}/vote`, { option: i }); done(r.message); } }],
  });
}

function openVoteDialog(companyId, done) {
  const title = h("input", { class: "input", id: "iv-vt", maxlength: 80, placeholder: "e.g. Should we open a second shop?" });
  const desc = h("textarea", { class: "input", id: "iv-vd", maxlength: 500, rows: 3, placeholder: "Optional: give shareholders the details." });
  const list = h("div", { class: "iv-optlist" });
  const addRow = (val = "") => {
    if (list.children.length >= 5) return;
    const inp = h("input", { class: "input", maxlength: 60, placeholder: `Option ${list.children.length + 1}`, "aria-label": `Option ${list.children.length + 1}`, value: val });
    const rm = h("button", { type: "button", class: "btn btn-ghost iv-rm", "aria-label": "Remove option", text: "Remove", onclick: () => { if (list.children.length > 2) { rowEl.remove(); sync(); } } });
    const rowEl = h("div", { class: "iv-optrow" }, inp, rm);
    list.append(rowEl); sync();
  };
  const addBtn = h("button", { type: "button", class: "btn btn-secondary", text: "Add an option", onclick: () => addRow() });
  const sync = () => { addBtn.hidden = list.children.length >= 5; list.querySelectorAll(".iv-rm").forEach((b) => { b.hidden = list.children.length <= 2; }); list.querySelectorAll("input").forEach((inp, k) => { inp.placeholder = `Option ${k + 1}`; inp.setAttribute("aria-label", `Option ${k + 1}`); }); };
  addRow("Yes"); addRow("No");
  const days = h("select", { class: "input", id: "iv-vdays" }, ...[1, 2, 3, 5, 7, 10, 14].map((n) => h("option", { value: n, text: `${n} ${n === 1 ? "day" : "days"}`, selected: n === 7 })));
  openDialog({
    title: "Open a shareholder vote",
    body: h("div", { class: "form" },
      field("Question", title), field("Details", desc),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Options (2 to 5)" }), list, addBtn),
      field("Open for", days, "Every shareholder votes once. Each vote counts the shares they hold right now."),
      notice("The result is advice for the company. It is posted to the company news and every shareholder is told when the vote closes.")),
    actions: [{ label: "Cancel" }, { label: "Open vote", kind: "primary", onClick: async () => {
      const options = [...list.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
      const r = await postJson(`/api/biz/${companyId}/proposals`, { title: title.value, description: desc.value, options, days: Number(days.value) });
      done(r.message);
    } }],
  });
}

// =====================================================================================================
export function mountInvest(el, ctx) {
  css();
  const id = ctx.company.id;
  let tab = "dividends", d = null, alive = true, dv = null, splitFactor = null, splitPv = null, bbPv = null, timer = null;
  const root = h("div", { class: "iv" });
  fill(el, root);
  root.append(skeleton());

  async function load() {
    try { d = await getJson(`/api/biz/${id}/invest`); }
    catch (e) { if (alive) fill(root, errorBox(e.message, () => { fill(root, skeleton()); load(); })); return; }
    if (alive) draw();
  }
  const say = (m) => ctx.toast?.(m);
  const afterMoney = async (m) => { say(m); if (ctx.reload) ctx.reload(); else await load(); };

  function draw() {
    const tabs = [["dividends", "Dividends"], ["splits", "Splits & buybacks"], ["votes", `Votes${d.votes.open.length ? ` · ${d.votes.open.length}` : ""}`]];
    const c = d.company;
    fill(root, 
      h("div", { class: "iv-kpis" },
        h("div", {}, h("span", { text: "Share price" }), h("b", { text: px(c.price) })),
        h("div", {}, h("span", { text: "Shares in total" }), h("b", { text: num(c.total) })),
        h("div", {}, h("span", { text: "Your shares" }), h("b", { text: num(c.mine) })),
        h("div", {}, h("span", { text: "Your balance" }), h("b", { text: d.balance == null ? "–" : money(d.balance) }))),
      h("div", { class: "iv-tabs", role: "tablist", "aria-label": "Investor tools" }, ...tabs.map(([k, l]) => h("button", { type: "button", role: "tab", class: "iv-tab", "aria-selected": String(tab === k), text: l, onclick: () => { tab = k; draw(); } }))),
      tab === "dividends" ? dividendsTab() : tab === "splits" ? splitsTab() : votesTab());
  }

  // ---------------- dividends ----------------
  function dividendsTab() {
    const dd = d.dividends, c = d.company;
    const per = h("input", { class: "input", id: "iv-per", inputmode: "decimal", placeholder: "0.50", "aria-label": "Dividend per share in dollars", autocomplete: "off" });
    const prev = h("div", { class: "iv-preview", "aria-live": "polite" }, h("p", { class: "iv-hint", text: "Type an amount per share to see what it will cost." }));
    const payBtn = h("button", { type: "button", class: "btn btn-primary", text: "Pay dividend…", disabled: true });
    let seq = 0;
    const refresh = async () => {
      const cents = toCents(per.value), mySeq = ++seq;
      payBtn.disabled = true; dv = null;
      if (!(cents >= 1)) { fill(prev, h("p", { class: "iv-hint", text: "Type an amount per share to see what it will cost." })); return; }
      fill(prev, skeleton());
      try {
        const r = await getJson(`/api/biz/${id}/dividend-preview?per=${cents}`);
        if (mySeq !== seq || !alive) return;
        dv = { ...r, cents };
        fill(prev, 
          row("Shares that get paid", num(r.eligibleShares)), row("Total cost to you", usd(r.total), "big"), row("Yield on today's price", pct(r.yieldPct, 2)),
          row("Your balance", r.balance == null ? "–" : usd(r.balance)),
          r.eligibleShares === 0 ? notice("Nobody else owns shares yet.", "warn") : null,
          !r.capOk ? notice(`A dividend can be at most ${usd(r.cap)} in total. The most you can pay is ${px(r.maxPerShare)} per share.`, "warn") : null,
          r.enough === false ? notice("Your balance is lower than this. Add money in the game first.", "warn") : null,
          r.nextAllowedAt ? notice(`One dividend a day. You can pay again ${when(r.nextAllowedAt)}.`, "warn") : null);
        payBtn.disabled = !r.canPayNow;
      } catch (e) { if (mySeq === seq) fill(prev, notice(e.message, "warn")); }
    };
    per.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    payBtn.addEventListener("click", () => {
      if (!dv) return;
      const x = dv;
      openDialog({
        title: "Pay a dividend",
        body: h("div", { class: "iv-confirm" },
          h("p", {}, `${num(x.eligibleShares)} shares will each get `, h("b", { text: px(x.cents) }), "."),
          row("Taken from your balance", usd(x.total), "big"), row("Yield", pct(x.yieldPct, 2)),
          notice("The money leaves your balance now and goes straight to your shareholders. You can pay one dividend a day. This can't be undone.")),
        actions: [{ label: "Cancel" }, { label: `Pay ${usd(x.total)}`, kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/dividend`, { perShare: x.cents }); await afterMoney(r.message); } }],
      });
    });

    // standing dividend
    const p = dd.policy;
    const pper = h("input", { class: "input", id: "iv-pper", inputmode: "decimal", placeholder: "0.25", "aria-label": "Standing dividend per share in dollars", value: p ? (p.perShare / 100).toFixed(2) : "", autocomplete: "off" });
    const now = h("input", { type: "checkbox", id: "iv-pnow" });
    const policyBox = card("Standing dividend", `Pay the same amount per share automatically every ${dd.policyDays} days.`,
      p ? h("div", { class: "iv-policy" },
        h("span", { class: `iv-pill ${p.enabled ? "live" : "warn"}`, text: p.enabled ? "Active" : "Paused" }),
        row("Amount", `${px(p.perShare)} per share`), p.enabled ? row("Next payment", `${day(p.nextRunAt)} (${when(p.nextRunAt)})`) : null, p.lastRunAt ? row("Last paid", day(p.lastRunAt)) : null,
        p.lastResult ? h("p", { class: "iv-hint", text: p.lastResult }) : null) : empty("No standing dividend yet."),
      h("div", { class: "iv-inline" }, field(p ? "Change amount per share ($)" : "Amount per share ($)", pper),
        h("label", { class: "iv-check", for: "iv-pnow" }, now, "Pay the first one within a few minutes")),
      h("div", { class: "iv-actions" },
        h("button", { type: "button", class: "btn btn-primary", text: p ? (p.enabled ? "Update" : "Save and switch on") : "Start standing dividend", onclick: () => {
          const cents = toCents(pper.value);
          if (!(cents >= 1)) { say("Enter an amount of at least $0.01 per share."); return; }
          const total = cents * dd.eligibleShares;
          openDialog({
            title: "Standing dividend",
            body: h("div", { class: "iv-confirm" },
              h("p", {}, "From now on, every ", h("b", { text: `${dd.policyDays} days` }), ", each share gets ", h("b", { text: px(cents) }), "."),
              row("Costs you today", usd(total)), row("First payment", now.checked ? "Within a few minutes" : `In ${dd.policyDays} days`),
              notice("It is paid only when the game server is online, and never more than one dividend a day or more than the dividend limit. If your balance is too low it switches itself off and tells you. You can remove it any time.")),
            actions: [{ label: "Cancel" }, { label: "Confirm", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/${id}/dividend-policy`, { perShare: cents, startNow: now.checked }); say(r.message); await load(); } }],
          });
        } }),
        p ? h("button", { type: "button", class: "btn btn-secondary", text: "Remove", onclick: () => openDialog({
          title: "Remove standing dividend", body: h("p", { text: "Automatic dividends stop. You can still pay one yourself any time." }),
          actions: [{ label: "Keep it" }, { label: "Remove", kind: "danger", onClick: async () => { const r = await postJson(`/api/biz/${id}/dividend-policy/remove`, {}); say(r.message); await load(); } }] }) }) : null));

    const hist = card("Dividend history", "Who was paid and when.", dd.events.length
      ? h("div", { class: "iv-hist" }, ...dd.events.map((e) => h("details", { class: "iv-ev" },
        h("summary", {}, h("span", { text: day(e.at) }), h("b", { text: usd(e.total) }), h("small", { text: `${px(e.perShare)} per share · ${e.holders} ${e.holders === 1 ? "holder" : "holders"}` })),
        h("div", { class: "iv-to" }, ...(e.to.length ? e.to.map((t) => h("div", {}, h("span", { text: t.name }), h("b", { text: usd(t.cents) }))) : [empty("No details kept.")])))))
      : empty("No dividends yet. Your first one will show up here."));

    return h("div", { class: "iv-grid" },
      card("Pay a dividend", `Share some profit with your shareholders. Limit ${usd(dd.cap)} per dividend, one a day.`,
        h("div", { class: "iv-inline" }, field("Amount per share ($)", per, `Shares you don't own: ${num(dd.eligibleShares)}. Share price ${px(c.price)}.`)),
        prev, h("div", { class: "iv-actions" }, payBtn),
        dd.nextAllowedAt ? notice(`Next dividend possible ${when(dd.nextAllowedAt)}.`) : null),
      policyBox, hist);
  }

  // ---------------- splits & buybacks ----------------
  function splitsTab() {
    const s = d.split, b = d.buyback, c = d.company;
    const out = h("div", { class: "iv-preview", "aria-live": "polite" });
    const goBtn = h("button", { type: "button", class: "btn btn-primary", text: "Split shares…", disabled: true });
    const pick = async (f) => {
      splitFactor = f; splitPv = null; goBtn.disabled = true;
      chips.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(Number(x.dataset.f) === f)));
      fill(out, skeleton());
      try {
        const r = await getJson(`/api/biz/${id}/split-preview?factor=${f}`);
        if (splitFactor !== f || !alive) return;
        splitPv = r;
        fill(out, 
          h("div", { class: "iv-compare" },
            h("div", {}, h("span", { text: "Share price" }), h("b", { text: px(r.priceBefore) }), h("i", { text: "now" })), h("div", { class: "iv-arrow", "aria-hidden": "true", text: "→" }), h("div", { class: "up" }, h("span", { text: "Share price" }), h("b", { text: px(r.price) }), h("i", { text: "after" }))),
          h("div", { class: "iv-compare" },
            h("div", {}, h("span", { text: "Total shares" }), h("b", { text: num(c.total) })), h("div", { class: "iv-arrow", "aria-hidden": "true", text: "→" }), h("div", { class: "up" }, h("span", { text: "Total shares" }), h("b", { text: num(r.total) }))),
          row("Your shares", `${num(r.mineBefore)} → ${num(r.mineAfter)}`), row("Your stake's value", `${usd(r.value)} → ${usd(r.valueAfter)} (same)`), row("Holders affected", num(r.holders)),
          r.eligible ? notice("Every holder's value stays exactly the same. Waiting price orders are adjusted, and your standing dividend is divided to match.") : h("div", {}, ...r.reasons.map((x) => notice(x, "warn"))));
        goBtn.disabled = !r.eligible;
      } catch (e) { fill(out, notice(e.message, "warn")); }
    };
    const chips = h("div", { class: "iv-chips", role: "group", "aria-label": "Split ratio" }, ...(s.factors.length ? s.factors : []).map((f) => h("button", { type: "button", class: "iv-chip", "data-f": f, "aria-pressed": String(splitFactor === f), text: `${f}-for-1`, onclick: () => pick(f) })));
    goBtn.addEventListener("click", () => {
      const r = splitPv; if (!r) return;
      openDialog({
        title: `Split ${c.ticker} ${r.factor}-for-1`,
        body: h("div", { class: "iv-confirm" },
          h("p", {}, `Every shareholder gets ${r.factor} times as many shares. The price goes from ${px(r.priceBefore)} to ${px(r.price)}.`),
          row("Total shares", `${num(c.total)} → ${num(r.total)}`), row("Your stake's value", "Unchanged"), row("Next split possible", `in ${s.cooldownDays} days`),
          notice("This happens right away for everyone and can't be undone. Nobody gains or loses value.")),
        actions: [{ label: "Cancel" }, { label: `Split ${r.factor}-for-1`, kind: "primary", onClick: async () => { const x = await postJson(`/api/biz/${id}/split`, { factor: r.factor }); splitFactor = null; splitPv = null; await afterMoney(x.message); } }],
      });
    });
    if (splitFactor && s.factors.includes(splitFactor)) pick(splitFactor);

    // buyback
    const sh = h("input", { class: "input", id: "iv-bb", inputmode: "numeric", placeholder: "10", "aria-label": "Shares to buy back", autocomplete: "off" });
    const bout = h("div", { class: "iv-preview", "aria-live": "polite" }, h("p", { class: "iv-hint", text: "Type how many shares to buy back and retire." }));
    const bbBtn = h("button", { type: "button", class: "btn btn-primary", text: "Buy back…", disabled: true });
    let seq = 0;
    const prevBB = async () => {
      const k = Math.floor(Number(sh.value)), mySeq = ++seq; bbBtn.disabled = true; bbPv = null;
      if (!(k >= 1)) { fill(bout, h("p", { class: "iv-hint", text: "Type how many shares to buy back and retire." })); return; }
      fill(bout, skeleton());
      try {
        const r = await getJson(`/api/biz/${id}/buyback-preview?shares=${k}`);
        if (mySeq !== seq || !alive) return;
        bbPv = { ...r, k };
        if (r.cost == null) { fill(bout, notice(r.error || "That isn't possible.", "warn")); return; }
        fill(bout, 
          row("You pay", usd(r.pay), "big"), row("Fee that comes back to you", usd(r.refund)), row("Price", `${px(r.price)} → ${px(r.priceAfter)}`),
          row("Total shares", `${num(c.total)} → ${num(r.totalAfter)}`), row("Your stake", `${pct(r.mineStakePct, 2)} → ${pct(r.mineStakeAfterPct, 2)}`),
          r.error ? notice(r.error, "warn") : null, r.enough === false ? notice("Your balance is lower than this.", "warn") : null);
        bbBtn.disabled = !r.valid;
      } catch (e) { if (mySeq === seq) fill(bout, notice(e.message, "warn")); }
    };
    sh.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(prevBB, 250); });
    bbBtn.addEventListener("click", () => {
      const r = bbPv; if (!r) return;
      openDialog({
        title: "Buy back and retire shares",
        body: h("div", { class: "iv-confirm" },
          h("p", {}, `You buy ${num(r.k)} shares from the market at today's price. They are then retired for good, so everyone who stays owns a slightly bigger part of the company.`),
          row("Taken from your balance", usd(r.pay), "big"), row("Fee that comes back", usd(r.refund)), row("New price", px(r.priceAfter)),
          notice("The game server must be online. If anything fails you are refunded. Retired shares can't be sold again.")),
        actions: [{ label: "Cancel" }, { label: `Retire ${num(r.k)} shares`, kind: "primary", onClick: async () => { const x = await postJson(`/api/biz/${id}/buyback`, { shares: r.k, maxTotal: Math.ceil(r.pay * 1.02) }); await afterMoney(x.message); } }],
      });
    });

    return h("div", { class: "iv-grid" },
      card("Share split", `Lower the price per share by giving every holder more shares. Once every ${s.cooldownDays} days, from ${px(s.minPrice)} a share.`,
        s.factors.length ? chips : notice("This company has split as much as it can.", "warn"),
        !s.eligible ? h("div", {}, ...s.reasons.map((x) => notice(x, "warn"))) : null,
        s.factors.length ? out : null, h("div", { class: "iv-actions" }, s.factors.length ? goBtn : null),
        s.lastAt ? h("p", { class: "iv-hint", text: `Last split ${day(s.lastAt)}.` }) : null),
      card("Share buyback", `Spend your own money to retire shares. Up to 5% of all shares every 7 days: ${num(b.allowance)} left now.`,
        h("div", { class: "iv-inline" }, field("Shares to buy back", sh, `At most ${num(b.perTradeMax)} at a time.`)), bout, h("div", { class: "iv-actions" }, bbBtn)));
  }

  // ---------------- votes ----------------
  function votesTab() {
    const onVote = (v, i) => confirmVote({ ...v, companyId: id }, i, async (m) => { say(m); await load(); });
    const withId = (v) => ({ ...v, companyId: id });
    return h("div", { class: "iv-stack" },
      card("Shareholder votes", "Ask your shareholders what they think. Results are advice, not automatic.",
        h("div", { class: "iv-actions" }, h("button", { type: "button", class: "btn btn-primary", text: "Open a vote", disabled: d.votes.open.length >= d.votes.maxOpen ? "" : null, onclick: () => openVoteDialog(id, async (m) => { say(m); await load(); }) }),
          d.votes.open.length >= d.votes.maxOpen ? h("span", { class: "iv-hint", text: `You can have ${d.votes.maxOpen} open at once.` }) : null)),
      d.votes.open.length ? h("div", { class: "iv-list" }, ...d.votes.open.map((v) => voteCard(withId(v), { onVote }))) : empty("No open votes."),
      d.votes.closed.length ? h("h3", { class: "iv-sub", text: "Closed" }) : null,
      d.votes.closed.length ? h("div", { class: "iv-list" }, ...d.votes.closed.map((v) => voteCard(withId(v), { onVote, readOnly: true }))) : null);
  }

  load();
  return () => { alive = false; clearTimeout(timer); };
}

// =====================================================================================================
export function mountInvestorPanel(el, ctx) {
  css();
  const id = ctx.company.id;
  let alive = true;
  const root = h("div", { class: "iv iv-panel" });
  fill(el, root);
  root.append(skeleton());
  async function load() {
    let d;
    try { d = await getJson(`/api/biz/${id}/investor`); }
    catch (e) { if (alive) fill(root, errorBox(e.message, () => { fill(root, skeleton()); load(); })); return; }
    if (!alive) return;
    const say = (m) => ctx.toast?.(m);
    const onVote = (v, i) => confirmVote({ ...v, companyId: id }, i, async (m) => { say(m); await load(); });
    const dv = d.dividends;
    fill(root, 
      h("div", { class: "iv-kpis" },
        h("div", {}, h("span", { text: "Dividend yield (12 months)" }), h("b", { text: dv.count12m ? pct(dv.yield12mPct, 2) : "–" })),
        h("div", {}, h("span", { text: "Paid per share (12 months)" }), h("b", { text: dv.count12m ? px(dv.perShare12m) : "–" })),
        h("div", {}, h("span", { text: "Shares retired" }), h("b", { text: num(d.buybacks.retired) })),
        h("div", {}, h("span", { text: "Share splits" }), h("b", { text: num(d.splits.length) }))),
      d.votes.open.length ? h("section", { class: "iv-card" }, h("header", {}, h("h3", { text: "Open votes" }), h("p", { text: d.me.shares ? "You hold shares in this company, so your vote counts." : "Only shareholders can vote." })),
        h("div", { class: "iv-list" }, ...d.votes.open.map((v) => voteCard({ ...v, companyId: id }, { onVote })))) : null,
      h("div", { class: "iv-grid" },
        card("Dividends", "What this company paid its shareholders.", dv.recent.length
          ? h("div", { class: "iv-table" }, ...dv.recent.map((e) => h("div", {}, h("span", { text: day(e.at) }), h("b", { text: `${px(e.perShare)} / share` }), h("small", { text: `${e.holders} ${e.holders === 1 ? "holder" : "holders"}` })))) : empty("No dividends paid yet.")),
        card("Splits and buybacks", "Changes to the number of shares.",
          d.splits.length ? h("div", { class: "iv-table" }, ...d.splits.map((s) => h("div", {}, h("span", { text: day(s.at) }), h("b", { text: `${s.factor}-for-1 split` }), h("small", { text: `${px(s.priceBefore)} → ${px(s.priceAfter)}` })))) : null,
          d.buybacks.recent.length ? h("div", { class: "iv-table" }, ...d.buybacks.recent.map((b) => h("div", {}, h("span", { text: day(b.at) }), h("b", { text: `${num(b.shares)} shares retired` }), h("small", { text: usd(b.cents) })))) : null,
          !d.splits.length && !d.buybacks.recent.length ? empty("No splits or buybacks yet.") : null)),
      d.votes.closed.length ? h("section", { class: "iv-card" }, h("header", {}, h("h3", { text: "Past votes" })), h("div", { class: "iv-list" }, ...d.votes.closed.map((v) => voteCard({ ...v, companyId: id }, { onVote, readOnly: true })))) : null,
      d.me.canOpenVote && !d.me.founder ? h("div", { class: "iv-actions" }, h("button", { type: "button", class: "btn btn-secondary", text: "Open a vote", onclick: () => openVoteDialog(id, async (m) => { say(m); await load(); }) })) : null);
  }
  load();
  return () => { alive = false; };
}

// =====================================================================================================
export function mountMyDividends(el, ctx = {}) {
  css();
  let alive = true;
  const root = h("div", { class: "iv iv-panel" });
  fill(el, root);
  root.append(skeleton());
  async function load() {
    let d;
    try { d = await getJson("/api/biz/me/dividends-received"); }
    catch (e) { if (alive) fill(root, errorBox(e.message, () => { fill(root, skeleton()); load(); })); return; }
    if (!alive) return;
    fill(root, 
      h("div", { class: "iv-kpis" },
        h("div", {}, h("span", { text: "Received, all time" }), h("b", { text: usd(d.total) })),
        h("div", {}, h("span", { text: "Received, last 30 days" }), h("b", { text: usd(d.last30) })),
        h("div", {}, h("span", { text: "Yield on what I hold" }), h("b", { text: d.value ? pct(d.yieldPct, 2) : "–" }))),
      d.companies.length
        ? h("section", { class: "iv-card" }, h("header", {}, h("h3", { text: "Dividends I received" }), h("p", { text: "Yield = what you got in the last 12 months compared with what those shares are worth now." })),
          h("div", { class: "iv-table" }, ...d.companies.map((c) => h("div", {},
            c.id ? h("a", { href: `#/c/${c.id}`, text: c.name }) : h("span", { text: c.name }), h("b", { text: usd(c.total) }),
            h("small", { text: `${c.count} ${c.count === 1 ? "payment" : "payments"}${c.yieldPct != null ? ` · ${pct(c.yieldPct, 2)} yield` : c.shares ? "" : " · no longer held"}` })))))
        : empty("No dividends yet. Companies you hold shares in will show up here when they pay."),
      d.recent.length ? h("section", { class: "iv-card" }, h("header", {}, h("h3", { text: "Latest payments" })),
        h("div", { class: "iv-table" }, ...d.recent.slice(0, 12).map((r) => h("div", {}, h("span", { text: day(r.at) }), h("b", { text: usd(r.cents) }), h("small", { text: r.ticker }))))) : null);
  }
  load();
  return () => { alive = false; };
}
