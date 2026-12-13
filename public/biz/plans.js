// Galaxy Business plans: a pricing page, a small "what you use" bar, upgrade nudges and a staff panel.
//   mountPlans(el, { me, biz, toast, go })            -> stop function   the pricing page (#/plans)
//   mountEntitlementsBar(el, { me, biz, toast, go })  -> stop function   small usage meters (companies 1/1, proposals today 3/5 ...)
//   upgradeNudge(featureKey, { go, text })            -> element         a calm "this comes with BIZ+" line for any page
//   mountPlansAdmin(el, { toast })                    -> stop function   staff: look up a member, grant, revoke, edit numbers
// The server decides everything (price, limits, who may buy); this file only shows it and asks before money moves.
import { h, getJson, postJson, openDialog, field, select } from "/js/dialog.js";
import { moneyExact } from "/js/money.js";

function ensureCss() {
  if (document.querySelector("link[data-pl]")) return;
  document.head.append(h("link", { rel: "stylesheet", href: "/biz/plans.css", "data-pl": "1" }));
}
const niceDate = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5));
const PRIORITY = ["Normal", "Boosted", "High", "Top"];
const BADGES = { "": "None", silver: "Silver", creator: "Creator", gold: "Gold", studio: "Studio" };
const ICON = { check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' };
const icon = (name) => { const s = h("span", { class: "pl-ic", "aria-hidden": "true" }); s.innerHTML = ICON[name]; return s; };

// What unlocks a feature (same wording as the server's errors).
const UNLOCKED_BY = {
  companies: "BIZ+", services: "BIZ+", portfolio: "BIZ+", proposalsPerDay: "BIZ+", openProjects: "BIZ+", analytics: "BIZ Pro+", exports: "BIZ Pro+", teamChat: "BIZ Pro+",
  profileThemes: "BIZ Creator or BIZ Pro+", sponsoredCredits: "BIZ Pro+", brandKit: "BIZ Studio", verifiedCheck: "BIZ Studio", rolesApprovals: "BIZ Studio", companyReport: "BIZ Studio", seats: "BIZ Studio",
};
const FEATURE_WORDS = { companies: "more companies", services: "more services", portfolio: "a bigger portfolio", proposalsPerDay: "more proposals a day", openProjects: "more open projects", analytics: "analytics", exports: "exports",
  teamChat: "team chat", profileThemes: "profile themes", sponsoredCredits: "sponsored credits", brandKit: "a shared brand kit", verifiedCheck: "the verified-company check", rolesApprovals: "roles and approvals", companyReport: "the company-wide report", seats: "more team seats" };

export function upgradeNudge(featureKey, { go, text } = {}) {
  ensureCss();
  const by = UNLOCKED_BY[featureKey];
  const msg = text || (by ? `Want ${FEATURE_WORDS[featureKey] || "more"}? It comes with ${by}.` : "Want more? See what each plan includes.");
  const a = h("a", { class: "pl-link", href: "#/plans", text: "See plans" });
  if (go) a.addEventListener("click", (e) => { e.preventDefault(); go("#/plans"); });
  return h("p", { class: "pl-nudge" }, h("span", { text: msg }), a);
}

// ---- value formatting ----
const num = (v, fee) => (fee ? `${v}%` : v === -1 ? "Unlimited" : Number(v).toLocaleString("en-US"));
function show(key, v, spec) {
  if (spec[key].rule === "or") return v ? icon("check") : h("span", { class: "pl-dash", text: "–", "aria-label": "Not included" });
  if (key === "searchPriority") return PRIORITY[v] || "Normal";
  if (key === "supportLevel") return ["Standard", "Priority", "Dedicated"][v] || "Standard";
  return num(v, spec[key].fee);
}
const ROWS = [
  ["Your business", ["companies", "employees", "seats", "rolesApprovals", "brandKit", "verifiedCheck", "companyReport"]],
  ["Work and talent", ["services", "portfolio", "proposalsPerDay", "openProjects", "profileThemes", "accentColour", "searchPriority"]],
  ["Fees", ["gigFeePct", "tipFeePct", "storeFeePct"]],
  ["Growth and tools", ["sponsoredCredits", "analytics", "teamChat", "exports", "supportLevel"]],
];
const priceOf = (c, term) => (c.price ? (term === "year" ? c.price.year : c.price.month) : null);
const highlights = (c) => {
  const L = c.limits;
  return [`${num(L.companies)} ${L.companies === 1 ? "company" : "companies"}`, `${num(L.services)} services`, `${L.portfolio === -1 ? "Unlimited" : L.portfolio} portfolio items`, `${L.gigFeePct}% fee on gigs`, `${L.proposalsPerDay} proposals a day`,
    L.badge ? `${BADGES[L.badge]} badge` : null, L.analytics ? "Analytics and exports" : null, L.sponsoredCredits ? `${L.sponsoredCredits} sponsored credits a month` : null, L.seats > 1 ? `${L.seats} team seats, roles and approvals` : null, L.verifiedCheck ? "Verified-company check" : null]
    .filter(Boolean).slice(0, 7);
};

// =====================================================================================================================
export function mountPlans(el, ctx = {}) {
  ensureCss();
  const toast = ctx.toast || (() => {});
  let data = null, term = "month", gone = false;
  const root = h("div", { class: "pl" });
  el.append(root);
  root.append(h("p", { class: "pl-soft", text: "Loading plans…" }));

  async function load() {
    try { data = await getJson("/api/biz/plans"); }
    catch (e) { if (!gone) root.replaceChildren(h("div", { class: "pl-note bad" }, h("b", { text: "Plans aren't available right now." }), h("span", { text: e.message || "Try again in a moment." }), h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: load }))); return; }
    if (!gone) draw();
  }

  function startTrial() {
    openDialog({ title: "Try BIZ Pro+ free for 7 days",
      body: h("div", { class: "pl-dlg" }, h("p", { text: "You get the BIZ Pro+ features for 7 days: 0% fees, analytics, exports, team chat, profile themes and sponsored credits." }), h("p", { text: "It is free, nothing is charged and it never renews. You can only use it once." })),
      actions: [{ label: "Not now" }, { label: "Start my free trial", kind: "primary", onClick: async () => { const r = await postJson("/api/biz/plans/trial", {}); toast(r.message); await load(); ctx.reload?.(); } }] });
  }
  function buy(c) {
    const cents = priceOf(c, term), days = term === "year" ? 365 : 30;
    const after = data.balance == null ? null : data.balance - cents;
    const mine = data.passes.find((p) => p.plan === c.key);
    openDialog({ title: `Get ${c.name}`,
      body: h("div", { class: "pl-dlg" },
        h("dl", { class: "pl-sum" },
          h("div", {}, h("dt", { text: "Plan" }), h("dd", { text: `${c.name}, ${term === "year" ? "1 year" : "30 days"}` })),
          h("div", {}, h("dt", { text: "Price" }), h("dd", { text: moneyExact(cents) })),
          h("div", {}, h("dt", { text: mine ? "Extends to" : "Runs until" }), h("dd", { text: niceDate(new Date((mine ? new Date(mine.expiresAt).getTime() : Date.now()) + days * 864e5)) })),
          after != null ? h("div", {}, h("dt", { text: "Your balance after" }), h("dd", { class: after < 0 ? "bad" : "", text: moneyExact(Math.max(after, 0)) })) : null),
        h("p", { class: "pl-soft", text: "The money is taken from your in-game balance. It does not renew by itself unless you switch auto-renew on later, and we remind you before." }),
        after != null && after < 0 ? h("p", { class: "form-error", text: `You need ${moneyExact(-after)} more.` }) : null),
      actions: [{ label: "Cancel" }, { label: `Pay ${moneyExact(cents)}`, kind: "primary", onClick: async () => {
        if (after != null && after < 0) throw new Error(`You need ${moneyExact(-after)} more.`);
        const r = await postJson("/api/biz/plans/pass", { plan: c.key, term, expectCents: cents }); toast(r.message); await load(); ctx.reload?.(); } }] });
  }
  async function autorenew(p, on) {
    try { const r = await postJson("/api/biz/plans/autorenew", { plan: p.plan, on }); toast(r.message); await load(); } catch (e) { toast(e.message); await load(); }
  }

  function draw() {
    const ent = data.entitlements, held = new Set((ent.activePlans || []).map((p) => p.key));
    const unlinked = !data.linked;
    const cardFor = (c) => {
      const isCurrent = ent.plan === c.key, active = held.has(c.key) || c.key === "free";
      let cta;
      if (c.key === "free") cta = h("button", { type: "button", class: "btn btn-secondary", disabled: true, text: isCurrent ? "Your plan" : "Included for everyone" });
      else if (c.via === "galaxy") cta = active ? h("button", { type: "button", class: "btn btn-secondary", disabled: true, text: isCurrent ? "Your plan" : "Active" }) : h("a", { class: "btn btn-primary", href: data.storeUrl, target: "_blank", rel: "noopener", text: `Get ${c.galaxyName}` });
      else cta = !c.buyable ? h("button", { type: "button", class: "btn btn-secondary", disabled: true, text: "Not on sale right now" })
        : h("button", { type: "button", class: "btn btn-primary", disabled: unlinked, onclick: () => buy(c), text: `${held.has(c.key) ? "Add" : "Get"} ${term === "year" ? "1 year" : "30 days"}` });
      const price = c.price ? priceOf(c, term) : null;
      return h("article", { class: `pl-card${isCurrent ? " current" : ""}${c.popular ? " popular" : ""}`, "aria-label": c.name },
        c.popular ? h("span", { class: "pl-flag", text: "Most popular" }) : isCurrent ? h("span", { class: "pl-flag now", text: "Your plan" }) : null,
        h("h3", { text: c.name }), h("p", { class: "pl-blurb", text: c.tagline }),
        h("div", { class: "pl-price" },
          price != null ? [h("b", { text: moneyExact(price) }), h("span", { text: term === "year" ? " / year" : " / 30 days" })]
            : c.via === "galaxy" ? [h("b", { text: "Included" }), h("span", { text: ` with ${c.galaxyName}` })] : [h("b", { text: "Free" })],
          term === "year" && c.price ? h("small", { text: `Pay 10 months, get 12. You save ${moneyExact(c.price.yearSaves)}.` }) : null),
        cta,
        h("ul", {}, ...highlights(c).map((t) => h("li", {}, icon("check"), h("span", { text: t })))));
    };

    const trial = data.trial;
    const banner = trial.active
      ? h("div", { class: "pl-banner on" }, h("div", {}, h("b", { text: `Your free trial is on: ${daysLeft(trial.endsAt)} day${daysLeft(trial.endsAt) === 1 ? "" : "s"} left` }), h("span", { text: `You have the BIZ Pro+ features until ${niceDate(trial.endsAt)}. Nothing is charged.` })))
      : trial.available
        ? h("div", { class: "pl-banner" }, h("div", {}, h("b", { text: `Try BIZ Pro+ free for ${trial.days} days` }), h("span", { text: "0% fees, analytics, exports, team chat and more. Free, once per member, never renews." })),
          h("button", { type: "button", class: "btn btn-primary", onclick: startTrial, text: "Start free trial" }))
        : null;

    const passes = data.passes.length ? h("section", { class: "pl-box", "aria-label": "Your passes" }, h("h2", { text: "Your passes" }),
      ...data.passes.map((p) => h("div", { class: "pl-pass" },
        h("div", {}, h("b", { text: p.name }), h("span", { class: "pl-soft", text: ` on until ${niceDate(p.expiresAt)} (${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"})` })),
        h("label", { class: "pl-switch" }, h("input", { type: "checkbox", checked: p.autoRenew, onchange: (e) => autorenew(p, e.target.checked), "aria-label": `Auto-renew ${p.name}` }), h("span", { class: "pl-knob" }), h("span", { text: `Auto-renew (${moneyExact(p.renewCents)})` })),
        h("p", { class: "pl-soft pl-sm", text: p.autoRenew ? "We remind you 3 days before and only take the money if you have it." : "Off. It ends on its date and nothing is taken." })))) : null;

    const table = h("div", { class: "pl-tablewrap", role: "region", "aria-label": "Compare plans", tabindex: "0" },
      h("table", { class: "pl-table" },
        h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "What you get" }), ...data.catalog.map((c) => h("th", { scope: "col", class: c.popular ? "pop" : "", text: c.name })))),
        ...ROWS.map(([title, keys]) => h("tbody", {}, h("tr", { class: "grp" }, h("th", { colspan: String(data.catalog.length + 1), scope: "colgroup", text: title })),
          ...keys.map((k) => h("tr", {}, h("th", { scope: "row", text: data.spec[k].label }), ...data.catalog.map((c) => h("td", { class: c.popular ? "pop" : "" }, show(k, c.limits[k], data.spec))))))),
        h("tbody", {}, h("tr", { class: "grp" }, h("th", { colspan: String(data.catalog.length + 1), scope: "colgroup", text: "Badge" })),
          h("tr", {}, h("th", { scope: "row", text: "Profile badge" }), ...data.catalog.map((c) => h("td", { class: c.popular ? "pop" : "", text: BADGES[c.limits.badge] || "None" }))))));

    const faq = [
      ["Do BIZ+ and BIZ Pro+ cost extra?", "No. They follow your Galaxy plan: Galaxy+ is BIZ+ and Galaxy Pro+ is BIZ Pro+. You get them in the Store."],
      ["How do BIZ Studio and BIZ Creator work?", "You pay with your in-game money. A pass lasts 30 days, or a year if you choose yearly. Buying again adds days to the end."],
      ["Will it renew by itself?", "Only if you switch auto-renew on. We remind you 3 days before, only take money you have, and tell you after. If it can't be paid, the pass simply ends."],
      ["How does the free trial work?", "You get the BIZ Pro+ features for 7 days, once per member. It costs nothing and never turns into a payment."],
      ["What is the Founder badge?", `A thank-you badge for early members, with one extra company slot. Staff can give it, and members who keep Galaxy+ or Galaxy Pro+ without a break for ${data.founder.heldDays} days get it automatically while it lasts.${data.founder.has ? " You have it." : ""}`],
      ["What if I have two plans?", "You get the best of each. Limits never add up between plans, but extras you bought add on top."],
    ];
    root.replaceChildren(...[
      h("header", { class: "pl-head" },
        h("div", {}, h("h1", { text: "Plans" }), h("p", { class: "pl-soft", text: `You are on ${ent.planName}${ent.founder ? " and a Founder" : ""}. Pick what fits your business.` })),
        h("div", { class: "pl-toggle", role: "group", "aria-label": "Billing" },
          ...[["month", "30 days"], ["year", "Yearly"]].map(([k, l]) => h("button", { type: "button", class: term === k ? "on" : "", "aria-pressed": String(term === k), onclick: () => { term = k; draw(); } }, l, k === "year" ? h("i", { text: "2 months free" }) : null)))),
      unlinked ? h("div", { class: "pl-note" }, h("span", { text: "Link your Minecraft account first so we know whose plan this is. You can still look around." })) : null,
      banner, passes,
      h("div", { class: "pl-grid" }, ...data.catalog.map(cardFor)),
      h("section", { class: "pl-box soft" }, h("h2", { text: "Need just a bit more?" }), h("p", { class: "pl-soft", text: "You don't need a new plan for one more company slot or a few more proposals. Extras add to whatever plan you have." }), h("a", { class: "btn btn-secondary", href: "#/more", text: "See extras" })),
      h("section", { "aria-label": "Compare plans" }, h("h2", { class: "pl-h2", text: "Compare plans" }), table),
      h("section", { "aria-label": "Questions" }, h("h2", { class: "pl-h2", text: "Questions" }), h("div", { class: "pl-faq" }, ...faq.map(([q, a]) => h("details", {}, h("summary", { text: q }), h("p", { text: a })))))].filter(Boolean));
  }

  load();
  return () => { gone = true; };
}

// =====================================================================================================================
// Small usage meters. Shows the limits that matter and a calm upgrade line when one is full.
const METERS = [["companies", "Companies"], ["proposalsPerDay", "Proposals today"], ["services", "Services"], ["portfolio", "Portfolio"], ["openProjects", "Open projects"]];
export function mountEntitlementsBar(el, ctx = {}) {
  ensureCss();
  let gone = false;
  const root = h("div", { class: "pl-usage" });
  el.append(root);
  (async () => {
    let d;
    try { d = await getJson("/api/biz/plans/me"); } catch { if (!gone) root.remove(); return; }
    if (gone) return;
    const e = d.entitlements, u = d.usage || {};
    const rows = METERS.filter(([k]) => u[k] != null);
    const full = rows.find(([k]) => e[k] !== -1 && u[k] >= e[k]);
    root.replaceChildren(...[
      h("div", { class: "pl-usage-top" }, h("span", { class: `pl-chip ${e.plan}`, text: e.planName }), e.founder ? h("span", { class: "pl-chip founder", text: "Founder" }) : null,
        h("a", { class: "pl-link", href: "#/plans", onclick: ctx.go ? (ev) => { ev.preventDefault(); ctx.go("#/plans"); } : null, text: "Plans" })),
      rows.length ? h("div", { class: "pl-meters" }, ...rows.map(([k, label]) => {
        const lim = e[k], used = u[k], pct = lim === -1 ? 8 : Math.min(100, Math.round((used / Math.max(1, lim)) * 100));
        return h("div", { class: `pl-meter${lim !== -1 && used >= lim ? " full" : ""}` },
          h("div", { class: "pl-meter-row" }, h("span", { text: label }), h("b", { text: lim === -1 ? `${used} · Unlimited` : `${used}/${lim}` })),
          h("div", { class: "pl-track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(lim === -1 ? used : lim), "aria-valuenow": String(used), "aria-label": label }, h("i", { style: `width:${pct}%` })));
      })) : null,
      full ? upgradeNudge(full[0], { go: ctx.go }) : null].filter(Boolean));
  })();
  return () => { gone = true; };
}

// =====================================================================================================================
// Staff panel (Control Panel permission "manage_economy"): look up a member, grant or revoke, and edit the numbers.
export function mountPlansAdmin(el, ctx = {}) {
  ensureCss();
  const toast = ctx.toast || (() => {});
  const root = h("div", { class: "pl pl-admin" });
  el.append(root);
  let view = null;
  const q = h("input", { class: "input", id: "pl-q", placeholder: "Gamertag or XUID", autocomplete: "off" });
  const out = h("div", {});
  async function look(name) {
    try { view = await getJson(`/api/biz/plans/admin/member?q=${encodeURIComponent(name || q.value)}`); draw(); }
    catch (e) { out.replaceChildren(h("p", { class: "form-error", text: e.message })); }
  }
  function grantDialog() {
    const plan = select("pl-gp", [["studio", "BIZ Studio"], ["creator", "BIZ Creator"], ["pro", "BIZ Pro+"], ["plus", "BIZ+"], ["trial", "7-day trial"], ["founder", "Founder badge (permanent)"]], "studio");
    const days = h("input", { class: "input", id: "pl-gd", type: "number", min: "1", max: "365", value: "30" });
    const why = h("input", { class: "input", id: "pl-gr", maxlength: "200", placeholder: "Reason (kept in the log)" });
    openDialog({ title: `Grant to ${view.member.name}`, body: h("div", { class: "form" }, field("Plan", plan), field("Days", days, "Not used for trial or Founder."), field("Reason", why)),
      actions: [{ label: "Cancel" }, { label: "Grant", kind: "primary", onClick: async () => { view = await postJson("/api/biz/plans/admin/grant", { q: view.member.xuid, plan: plan.value, days: Number(days.value), reason: why.value }); toast(view.message); draw(); } }] });
  }
  function revokeDialog(body, label) {
    const why = h("input", { class: "input", id: "pl-rr", maxlength: "200", placeholder: "Reason (kept in the log)" });
    openDialog({ title: label, body: h("div", { class: "form" }, field("Reason", why)),
      actions: [{ label: "Cancel" }, { label: "Revoke", kind: "primary", onClick: async () => { view = await postJson("/api/biz/plans/admin/revoke", { ...body, reason: why.value }); toast(view.message); draw(); } }] });
  }
  function draw() {
    const e = view.entitlements;
    out.replaceChildren(h("div", { class: "pl-box" },
      h("h2", { text: view.member.name }),
      h("p", { class: "pl-soft", text: `${e.planName}${e.founder ? ", Founder" : ""}. Companies ${e.companies === -1 ? "unlimited" : e.companies}, services ${e.services}, gig fee ${e.gigFeePct}%.${view.plusSince ? ` Plus or Pro since ${niceDate(view.plusSince)}.` : ""}` }),
      h("div", { class: "pl-row" }, h("button", { type: "button", class: "btn btn-primary", onclick: grantDialog, text: "Grant" })),
      h("h3", { text: "Passes" }), ...(view.passes.length ? view.passes.map((p) => h("div", { class: "pl-pass" }, h("span", { text: `${p.name}: ${p.active ? "until" : "ended"} ${niceDate(p.expiresAt)}${p.autoRenew ? ", auto-renew" : ""}` }),
        p.active ? h("button", { type: "button", class: "btn btn-secondary", onclick: () => revokeDialog({ q: view.member.xuid, pass: p.plan }, `End ${p.name}`), text: "End pass" }) : null)) : [h("p", { class: "pl-soft", text: "None." })]),
      h("h3", { text: "Grants" }), ...(view.grants.length ? view.grants.map((g) => h("div", { class: "pl-pass" }, h("span", { text: `${g.kind === "trial" ? "Trial" : g.kind === "founder" ? "Founder" : g.plan}${g.expiresAt ? ` until ${niceDate(g.expiresAt)}` : ""}${g.revoked ? " (revoked)" : ""} · ${g.reason}` }),
        !g.revoked ? h("button", { type: "button", class: "btn btn-secondary", onclick: () => revokeDialog({ id: g.id }, "Revoke grant"), text: "Revoke" }) : null)) : [h("p", { class: "pl-soft", text: "None." })])));
  }
  root.append(h("section", { class: "pl-box" }, h("h2", { text: "Member plans" }), h("div", { class: "pl-row" }, q, h("button", { type: "button", class: "btn btn-secondary", onclick: () => look(), text: "Look up" }))), out);
  q.addEventListener("keydown", (ev) => { if (ev.key === "Enter") look(); });
  return () => {};
}
