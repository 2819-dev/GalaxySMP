// Galaxy Business: reputation. Verified badge, trust score, disputes, company themes and a pinned announcement,
// plus the search filters and saved searches for Discover. Backend: src/routes/bizrep.js (/api/biz/...).
//
// Exports
//   verifiedBadge({ label })      the check mark (a small element, or with the word "Verified")
//   trustPill(score)              "Trust 72" with a coloured dot (null when there is no score yet)
//   companyCard(c, onOpen)        one search result card
//   applyTheme(el, theme)         puts a company's cover style / font / density on a profile element ({ id, font, density } from GET /api/biz/:id/rep)
//   pinnedBanner(pinned)          the pinned announcement banner (null when nothing is pinned)
//   mountReputation(el, ctx)      company workspace: trust score, verified, disputes, appearance
//   mountRepAdmin(el, ctx)        staff: verify companies, dispute queue
//   mountSearchFilters(el, ctx)   Discover: filter bar, saved searches and result cards (ctx.onResults optional)
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";
import { logoInto } from "/biz/kit.js";

if (!document.querySelector('link[data-rep-css]')) {
  document.head.append(h("link", { rel: "stylesheet", href: "/biz/rep.css", "data-rep-css": "1" }));
}

// ---------- small helpers ----------
const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="rp-check-bg" d="M12 1.8l2.5 1.7 3-.2 1.2 2.8 2.6 1.6-.5 3 1.1 2.8-2 2.3-.2 3-3 .8-2 2.2-2.7-1.3-2.7 1.3-2-2.2-3-.8-.2-3-2-2.3 1.1-2.8-.5-3 2.6-1.6 1.2-2.8 3 .2z"/><path class="rp-check-tick" d="M8.2 12.4l2.6 2.6 5-5.4"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};
const icon = (name, cls = "") => { const s = h("span", { class: cls, "aria-hidden": "true" }); s.innerHTML = ICONS[name]; return s; };
const levelOf = (s) => (s >= 75 ? "excellent" : s >= 50 ? "trusted" : s >= 25 ? "building" : "new");
const levelName = (s) => ({ excellent: "Excellent", trusted: "Trusted", building: "Building", new: "New" })[levelOf(s)];
const when = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const localInput = (iso) => { if (!iso) return ""; const d = new Date(iso); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const isoInput = (v) => (v ? new Date(v).toISOString() : null);
const msg = (e) => (e && e.message) || "That didn't work. Please try again.";
const skeleton = () => h("div", { class: "rp", "aria-busy": "true", "aria-label": "Loading" }, h("div", { class: "rp-skel" }), h("div", { class: "rp-skel" }));
const errorBox = (e, retry) => h("div", { class: "rp-card" }, h("p", { class: "rp-err", role: "alert", text: msg(e) }), retry ? h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Try again", onclick: retry }) : null);
const upsell = (title, text) => h("div", { class: "rp-lock" }, h("b", { text: title }), h("span", { text }), h("a", { href: "#/plans", text: "Compare plans" }));
const field = (label, control, extra) => h("label", {}, label, control, extra || null);
const area = (max, value = "", rows = 3) => h("textarea", { class: "input", maxlength: String(max), rows: String(rows), value }, value);

// ---------- public helpers ----------
export function verifiedBadge({ label = false } = {}) {
  const b = h("span", { class: `rp-verified${label ? "" : " icon"}`, title: "Verified by the GalaxySMP team", role: "img", "aria-label": "Verified" });
  b.innerHTML = ICONS.check;
  if (label) b.append(h("span", { text: "Verified" }));
  return b;
}
export function trustPill(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return null;
  const s = Math.round(Number(score));
  return h("span", { class: `rp-trust ${levelOf(s)}`, title: `${levelName(s)} · trust score ${s} out of 100`, text: `Trust ${s}` });
}
export function companyCard(c, onOpen) {
  const open = () => (onOpen ? onOpen(c.id) : (location.hash = `#/c/${c.id}`));
  const ind = (INDUSTRIES.find(([k]) => k === c.industry) || [0, "Other"])[1];
  return h("button", { type: "button", class: "rs-card", onclick: open, "aria-label": `${c.name}, ${c.ticker}` },
    h("div", { class: "rs-card-top" },
      logoInto(h("span", { class: "rs-logo" }), c, c.emoji || c.name.charAt(0).toUpperCase()),
      h("span", { class: "rs-name" }, h("b", {}, h("span", { text: c.name }), c.verified ? verifiedBadge() : null), h("small", { text: `${c.ticker} · ${ind}` }))),
    c.tagline ? h("p", { class: "rs-tag", text: c.tagline }) : null,
    h("div", { class: "rs-foot" },
      h("b", { text: money(c.price) }), trustPill(c.trust),
      c.reviewCount ? h("span", {}, h("span", { class: "rs-stars", text: "★ " }), `${c.rating.toFixed(1)} (${c.reviewCount})`) : h("span", { class: "rp-muted", text: "No reviews" }),
      c.tier !== "free" ? h("span", { class: `biz-tier ${c.tier}`, text: c.tier === "pro" ? "BIZ Pro+" : "BIZ+" }) : null,
      c.hiring ? h("span", { class: "rp-chip ok", text: "Hiring" }) : null,
      c.visibility === "private" ? h("span", { class: "rp-chip", text: "Private" }) : null));
}
// puts the company's cover style, font pairing and density on a profile (theme = { id, font, density })
export function applyTheme(el, theme = {}) {
  el.classList.remove(...[...el.classList].filter((c) => /^rp-(font|dens)-/.test(c)));
  if (theme.font && theme.font !== "modern") el.classList.add(`rp-font-${theme.font}`);
  if (theme.density === "compact") el.classList.add("rp-dens-compact");
  const cover = el.querySelector(".bp-cover");
  if (cover) { cover.classList.remove(...[...cover.classList].filter((c) => c.startsWith("rp-cv-"))); if (theme.id) cover.classList.add(`rp-cv-${theme.id}`); }
  return el;
}
export function pinnedBanner(pinned) {
  if (!pinned) return null;
  return h("div", { class: "rp-pin", role: "note" },
    h("div", {}, h("b", { text: pinned.title }), pinned.text ? h("span", { text: pinned.text }) : null),
    pinned.company ? h("a", { href: `#/c/${pinned.company.id}`, text: `Visit ${pinned.company.name}` }) : null);
}

// ---------- the trust score card ----------
function trustCard(rep) {
  const t = rep.trust, lvl = levelOf(t.score), C = 2 * Math.PI * 44;
  const ring = h("div", { class: `rp-ring ${lvl}`, role: "img", "aria-label": `Trust score ${t.score} out of 100, ${t.level}` });
  ring.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="44"/><circle class="arc" cx="50" cy="50" r="44" stroke-dasharray="0 ${C.toFixed(1)}"/></svg>`;
  ring.append(h("b", { text: String(t.score) }));
  requestAnimationFrame(() => requestAnimationFrame(() => ring.querySelector(".arc")?.setAttribute("stroke-dasharray", `${((t.score / 100) * C).toFixed(1)} ${C.toFixed(1)}`)));
  return h("section", { class: "rp-card" },
    h("h2", {}, "Trust score", rep.verified ? verifiedBadge({ label: true }) : null),
    h("div", { class: "rp-trustbox" }, ring,
      h("div", {}, h("p", { class: "rp-level", text: t.level }),
        h("p", { class: "rp-muted", text: rep.verified ? "Checked by the GalaxySMP team, and built from real activity: invoices, reviews, partners and time on the market." : "Built from real activity: invoices, reviews, partners and time on the market. Updated every few minutes." }))),
    h("details", { class: "rp-why" }, h("summary", { text: "Why this score" }),
      h("div", { class: "rp-factors" }, ...t.factors.map((f) => h("div", { class: `rp-factor${f.points < 0 ? " neg" : ""}` },
        h("div", { class: "rp-factor-top" }, h("span", { text: f.label }), h("span", { text: f.max ? `${f.points} / ${f.max}` : f.points ? String(f.points) : "0" })),
        f.max ? h("div", { class: "rp-bar" }, h("i", { style: `width:${Math.max(0, Math.min(100, (f.points / f.max) * 100))}%` })) : null,
        h("p", { text: f.detail }))))));
}

// ---------- a dispute thread (used by companies and by staff) ----------
const OUTCOME_OPTIONS = [["buyer", "In favour of the buyer"], ["seller", "In favour of the seller"], ["dismissed", "Dismissed"]];
export function openCase(id, { staff = false, toast = () => {}, onChange = () => {} } = {}) {
  const body = h("div", { class: "rp-form" }, skeleton());
  const dlg = openDialog({ title: `Dispute #${id}`, body, actions: [{ label: "Close" }] });
  async function load() {
    let v;
    try { v = await getJson(`/api/biz/disputes/${id}`); } catch (e) { body.replaceChildren(h("p", { class: "rp-err", text: msg(e) })); return; }
    const d = v.dispute, parts = [];
    parts.push(h("dl", { class: "rp-case" },
      h("dt", { text: "Between" }), h("dd", { text: `${d.buyer.name} (buyer) and ${d.seller.name} (seller)` }),
      h("dt", { text: d.kind === "invoice" ? `Invoice #${d.refId}` : `Order #${d.refId}` }), h("dd", { text: `Opened by ${d.openedBy} on ${when(d.at)}` }),
      h("dt", { text: "Reason" }), h("dd", { text: d.reason }),
      d.evidence ? h("dt", { text: "Evidence" }) : null, d.evidence ? h("dd", { text: d.evidence }) : null,
      d.status === "resolved" ? h("dt", { text: "Decision" }) : null,
      d.status === "resolved" ? h("dd", {}, h("b", { text: d.outcomeLabel }), h("br"), d.resolutionNote) : null));
    parts.push(v.messages.length ? h("div", { class: "rp-thread", "aria-label": "Messages" }, ...v.messages.map((m) => h("div", { class: `rp-msg${m.staff ? " staff" : ""}` },
      h("header", {}, h("b", { text: m.name }), h("span", { text: when(m.at) })), h("p", { text: m.body }))))
      : h("p", { class: "rp-muted", text: "No replies yet." }));
    if (v.canReply) {
      const text = area(400, "", 3); const count = h("span", { class: "rp-count", text: "0 / 400" });
      text.addEventListener("input", () => { count.textContent = `${text.value.length} / 400`; });
      const send = h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Send reply", onclick: async () => {
        send.disabled = true;
        try { await postJson(`/api/biz/disputes/${id}/reply`, { body: text.value }); toast("Reply sent."); await load(); onChange(); }
        catch (e) { toast(msg(e)); send.disabled = false; }
      } });
      parts.push(field(staff ? "Write to both companies" : "Your reply", text, count), h("div", { class: "rp-row" }, send, h("span", { class: "rp-muted", text: `${v.messages.length} of ${v.cap} messages used` })));
    } else if (d.status === "open") parts.push(h("p", { class: "rp-muted", text: "This thread is full. The team will take it from here." }));
    if (staff && d.status === "open") {
      const outcome = h("select", { class: "input" }, ...OUTCOME_OPTIONS.map(([k, l]) => h("option", { value: k, text: l })));
      const note = area(300, "", 2);
      const what = h("p", { class: "rp-muted" });
      const effect = () => { what.textContent = outcome.value === "dismissed" ? "Closes the dispute. Nobody's trust score changes." : `Closes the dispute and lowers the trust score of the ${outcome.value === "buyer" ? "seller" : "buyer"} company. Both companies are told.`; };
      outcome.addEventListener("change", effect); effect();
      const go = h("button", { type: "button", class: "btn btn-primary rp-btn", text: "Resolve dispute", onclick: async () => {
        if (note.value.trim().length < 3) { toast("Add a short note explaining the decision."); return; }
        go.disabled = true;
        try { const r = await postJson(`/api/biz/disputes/${id}/resolve`, { outcome: outcome.value, note: note.value }); toast(r.message || "Resolved."); onChange(); await load(); }
        catch (e) { toast(msg(e)); go.disabled = false; }
      } });
      parts.push(h("hr", { style: "border:0;border-top:1px solid var(--border);width:100%" }), h("strong", { text: "Decision" }), field("Outcome", outcome), field("Note both companies will see", note), what, go);
    }
    body.replaceChildren(...parts.filter(Boolean));
  }
  load();
  return dlg;
}

// ---------- company workspace: reputation ----------
export function mountReputation(el, ctx) {
  const id = ctx.company.id, toast = ctx.toast || (() => {});
  let rep = null, brand = null, cases = null, draft = null;
  async function load() {
    el.replaceChildren(skeleton());
    try {
      rep = await getJson(`/api/biz/${id}/rep`);
      if (rep.canManage) [brand, cases] = await Promise.all([getJson(`/api/biz/${id}/branding`), getJson(`/api/biz/${id}/rep/disputes`)]);
      draft = brand ? { theme: brand.theme.id, font: brand.theme.font, density: brand.theme.density } : null;
    } catch (e) { el.replaceChildren(errorBox(e, load)); return; }
    draw();
  }
  const reloadSoft = async () => { try { rep = await getJson(`/api/biz/${id}/rep`); if (rep.canManage) { cases = await getJson(`/api/biz/${id}/rep/disputes`); } draw(); } catch (e) { toast(msg(e)); } };

  function draw() {
    const root = h("div", { class: "rp" }, trustCard(rep));
    if (!rep.verified) root.append(h("section", { class: "rp-card" }, h("h2", { text: "Verified" }), h("p", { class: "rp-muted", text: "Established companies can be verified by the GalaxySMP team. A verified company shows a check mark on its card and profile and gains trust points. There is nothing to apply for: keep trading and earning good reviews." })));
    if (rep.canManage) root.append(disputesCard(), appearanceCard());
    el.replaceChildren(root);
  }

  // ----- disputes -----
  function disputesCard() {
    const list = cases.disputes;
    return h("section", { class: "rp-card" },
      h("h2", {}, h("span", {}, "Disputes ", h("small", { text: `${cases.caps.used} of ${cases.caps.open} open` })),
        cases.canOpen ? h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Open a dispute", disabled: cases.caps.used >= cases.caps.open, onclick: openForm }) : null),
      list.length ? h("div", { class: "rp-list" }, ...list.map((d) => h("button", { type: "button", class: "rp-item", onclick: () => openCase(d.id, { toast, onChange: reloadSoft }) },
        h("span", {}, h("b", { text: `${d.kind === "invoice" ? "Invoice" : "Order"} #${d.refId}: ${d.buyer.ticker} and ${d.seller.ticker}` }), h("small", { text: `${d.reason.slice(0, 80)}${d.reason.length > 80 ? "…" : ""}` })),
        h("span", { class: `rp-chip ${d.status === "open" ? "warn" : d.outcome === "dismissed" ? "" : "ok"}`, text: d.status === "open" ? "Open" : d.outcomeLabel }))))
        : h("p", { class: "rp-empty", text: "No disputes. If something goes wrong with an invoice or order, you can open one here and the team will look at it." }),
      !cases.canOpen ? h("p", { class: "rp-muted", text: "Only the Founder can open a dispute. You can read and reply to them." }) : null);
  }
  async function openForm() {
    let targets;
    try { targets = await getJson(`/api/biz/${id}/rep/targets`); } catch (e) { toast(msg(e)); return; }
    const kind = h("select", { class: "input" }, h("option", { value: "invoice", text: "An invoice" }), h("option", { value: "order", text: "An order" }));
    const inv = h("select", { class: "input" }, ...(targets.invoices.length ? targets.invoices.map((i) => h("option", { value: i.id, text: `${i.role === "seller" ? "You invoiced" : "Invoice from"} ${i.other} · ${money(i.amount)} · ${i.status}` })) : [h("option", { value: "", text: "No invoices to dispute" })]));
    const order = h("input", { class: "input", type: "number", min: "1", inputmode: "numeric", placeholder: "Order number" });
    const invF = field("Which invoice", inv), ordF = field("Order number", order); ordF.hidden = true;
    kind.addEventListener("change", () => { invF.hidden = kind.value !== "invoice"; ordF.hidden = kind.value !== "order"; });
    const reason = h("input", { class: "input", maxlength: "120", placeholder: "What went wrong?" });
    const evidence = area(400, "", 3);
    openDialog({ title: "Open a dispute",
      body: h("div", { class: "rp-form" }, field("It's about", kind), invF, ordF, field("Reason", reason), field("Evidence (optional)", evidence),
        h("p", { class: "rp-muted", text: "The other company is told and can reply. The GalaxySMP team reviews it and writes back here. You can have 3 open at a time." })),
      actions: [{ label: "Cancel" }, { label: "Open dispute", kind: "primary", onClick: async () => {
        const r = await postJson("/api/biz/disputes", { companyId: id, kind: kind.value, refId: kind.value === "invoice" ? inv.value : order.value, reason: reason.value, evidence: evidence.value });
        toast(r.message || "Dispute opened."); await reloadSoft();
      } }] });
  }

  // ----- appearance -----
  function appearanceCard() {
    const card = h("section", { class: "rp-card" }, h("h2", {}, "Appearance", h("span", { class: `biz-tier ${brand.tier === "free" ? "" : brand.tier}`, text: brand.tierName })));
    const preview = h("div", { class: "rp-preview" });
    const themeBox = h("div", { class: "rp-themes", role: "group", "aria-label": "Cover style" });
    const fontBox = h("div", { class: "rp-seg", role: "group", "aria-label": "Font pairing" });
    const densBox = h("div", { class: "rp-seg", role: "group", "aria-label": "Layout density" });
    const co = ctx.company;
    function paint() {
      preview.className = `rp-preview${draft.density === "compact" ? " dens-compact" : ""}`;
      preview.style.setProperty("--rp-head", { editorial: '"Iowan Old Style", Palatino, Georgia, serif', technical: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' }[draft.font] || "var(--font)");
      preview.replaceChildren(h("div", { class: `rp-cover${draft.theme ? ` rp-cv-${draft.theme}` : ""}` }),
        h("div", { class: "pv-body" }, h("div", { class: "pv-logo", text: co.emoji || (co.name || "?").charAt(0).toUpperCase() }), h("h4", { text: co.name || "Your company" }), h("p", { text: co.tagline || "How your company page will look." }),
          h("div", { class: "pv-stats" }, h("span", { class: "rp-chip", text: co.ticker || "TICK" }), trustPill(rep.trust.score), rep.verified ? verifiedBadge({ label: true }) : null)));
      themeBox.replaceChildren(
        h("button", { type: "button", class: "rp-theme", "aria-pressed": String(!draft.theme), onclick: () => { draft.theme = ""; paint(); } }, h("span", { class: "sw rp-sw-none" }), "Default"),
        ...brand.themes.map((t) => h("button", { type: "button", class: "rp-theme", "aria-pressed": String(draft.theme === t.id), disabled: !t.allowed, title: t.allowed ? t.name : (brand.tier === "free" ? "Available with BIZ+" : "Available with BIZ Pro+"), onclick: () => { draft.theme = t.id; paint(); } },
          h("span", { class: `sw rp-cv-${t.id}` }), t.name, !t.allowed ? icon("lock", "lk") : null)));
      fontBox.replaceChildren(...[{ id: "", name: "Modern" }, ...brand.fonts.filter((f) => f.id !== "modern")].map((f) => h("button", { type: "button", "aria-pressed": String(draft.font === f.id || (!draft.font && !f.id)), disabled: !brand.canStyle && f.id !== "", onclick: () => { draft.font = f.id; paint(); }, text: f.name })));
      densBox.replaceChildren(...[{ id: "", name: "Comfortable" }, { id: "compact", name: "Compact" }].map((d) => h("button", { type: "button", "aria-pressed": String(draft.density === d.id || (!draft.density && !d.id)), disabled: !brand.canStyle && d.id !== "", onclick: () => { draft.density = d.id; paint(); }, text: d.name })));
    }
    paint();
    const save = h("button", { type: "button", class: "btn btn-primary rp-btn", text: "Save appearance", onclick: async () => {
      save.disabled = true;
      try { const r = await postJson(`/api/biz/${id}/branding`, { theme: draft.theme, font: draft.font, density: draft.density }); brand = r; toast("Appearance saved."); ctx.reload?.(); }
      catch (e) { toast(msg(e)); }
      save.disabled = false;
    } });
    card.append(...[preview,
      brand.canStyle ? null : upsell("Available with BIZ+", "Cover styles, font pairings and layout density come with BIZ+. Your company keeps the default look until then."),
      h("div", { class: "rp-form" }, h("strong", { text: "Cover style" }), themeBox, brand.tier === "plus" ? h("p", { class: "rp-muted", text: "BIZ+ includes four styles. BIZ Pro+ unlocks all eight." }) : null),
      h("div", { class: "rp-grid2" }, h("div", { class: "rp-form" }, h("strong", { text: "Font pairing" }), fontBox), h("div", { class: "rp-form" }, h("strong", { text: "Layout" }), densBox)),
      h("div", { class: "rp-row" }, save, brand.tier !== "free" && !brand.canPin ? h("span", { class: "rp-muted", text: "The plan is the Founder's." }) : null),
      pinCard()].filter(Boolean));
    return card;
  }
  function pinCard() {
    const p = brand.pinned;
    const box = h("div", { class: "rp-form", style: "padding-top:14px;border-top:1px solid var(--border)" }, h("strong", { text: "Pinned announcement" }));
    if (!brand.canPin) { box.append(upsell("Available with BIZ Pro+", "Pin one announcement to the top of your company page, with a start and end date and an optional link to another company.")); return box; }
    const title = h("input", { class: "input", maxlength: "40", value: p?.title || "", placeholder: "Grand opening this weekend" });
    const text = area(160, p?.text || "", 2);
    const link = h("input", { class: "input", maxlength: "5", value: p?.company?.ticker || "", placeholder: "Ticker, e.g. GLXY (optional)", autocapitalize: "characters" });
    const start = h("input", { class: "input", type: "datetime-local", value: localInput(p?.start) });
    const end = h("input", { class: "input", type: "datetime-local", value: localInput(p?.end) });
    const save = h("button", { type: "button", class: "btn btn-primary rp-btn", text: p ? "Update announcement" : "Pin announcement", onclick: async () => {
      save.disabled = true;
      try {
        let companyId = null; const tk = link.value.trim().toUpperCase();
        if (tk) { const s = await getJson(`/api/biz/search?q=${encodeURIComponent(tk)}`); const hit = s.companies.find((c) => c.ticker === tk && c.visibility !== "private"); if (!hit) throw new Error("No public company with that ticker."); companyId = hit.id; }
        const r = await postJson(`/api/biz/${id}/branding`, { pinned: { title: title.value, text: text.value, companyId, start: isoInput(start.value), end: isoInput(end.value) } });
        brand = r; toast("Announcement pinned."); draw();
      } catch (e) { toast(msg(e)); save.disabled = false; }
    } });
    box.append(...[
      p ? h("p", { class: "rp-muted", text: p.active ? "Showing on your company page now." : "Saved, not showing right now (outside its dates)." }) : h("p", { class: "rp-muted", text: "One announcement at a time, shown as a banner on your company page." }),
      field("Title", title), field("Text", text), field("Link to a company page", link),
      h("div", { class: "rp-grid2" }, field("Shows from (optional)", start), field("Until (optional)", end)),
      h("div", { class: "rp-row" }, save, p ? h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Remove", onclick: async () => { try { brand = await postJson(`/api/biz/${id}/branding`, { pinned: null }); toast("Announcement removed."); draw(); } catch (e) { toast(msg(e)); } } }) : null)].filter(Boolean));
    return box;
  }
  load();
  return { reload: load };
}

// ---------- staff: verified + dispute queue ----------
export function mountRepAdmin(el, ctx = {}) {
  const toast = ctx.toast || (() => {});
  let status = "open", queue = null, verified = null;
  async function load() {
    el.replaceChildren(skeleton());
    try { [queue, verified] = await Promise.all([getJson(`/api/biz/admin/disputes?status=${status}`), getJson("/api/biz/admin/verified")]); }
    catch (e) { el.replaceChildren(errorBox(/rank|economy|403/i.test(msg(e)) ? new Error("This area is for staff who can manage the economy.") : e, load)); return; }
    draw();
  }
  const verify = async (ticker, on, note = "") => {
    try { const r = await postJson("/api/biz/admin/verify", { ticker, verified: on, note }); toast(r.message); await load(); } catch (e) { toast(msg(e)); }
  };
  function draw() {
    const ticker = h("input", { class: "input", maxlength: "5", placeholder: "Ticker, e.g. GLXY", autocapitalize: "characters", "aria-label": "Company ticker" });
    const note = h("input", { class: "input", maxlength: "120", placeholder: "Note (optional)", "aria-label": "Note" });
    const seg = h("div", { class: "rp-seg", role: "group", "aria-label": "Show" }, ...[["open", "Open"], ["resolved", "Resolved"], ["all", "All"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(status === k), text: l, onclick: () => { status = k; load(); } })));
    el.replaceChildren(h("div", { class: "rp" },
      h("section", { class: "rp-card" }, h("h2", { text: "Verified companies" }),
        h("div", { class: "rp-row" }, ticker, note,
          h("button", { type: "button", class: "btn btn-primary rp-btn", text: "Verify", onclick: () => ticker.value.trim() && verify(ticker.value.trim(), true, note.value) }),
          h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Remove check", onclick: () => ticker.value.trim() && verify(ticker.value.trim(), false) })),
        verified.companies.length ? h("div", { class: "rp-list" }, ...verified.companies.map((c) => h("div", { class: "rp-item", style: "cursor:default" },
          h("span", {}, h("b", {}, `${c.emoji ? `${c.emoji} ` : ""}${c.name} `, verifiedBadge()), h("small", { text: `${c.ticker}${c.note ? ` · ${c.note}` : ""} · since ${when(c.at)}` })),
          h("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Remove", onclick: () => verify(c.ticker, false) }))))
          : h("p", { class: "rp-empty", text: "No verified companies yet." })),
      h("section", { class: "rp-card" }, h("h2", {}, h("span", {}, "Disputes ", h("small", { text: `${queue.disputes.length} shown` })), seg),
        queue.disputes.length ? h("div", { class: "rp-list" }, ...queue.disputes.map((d) => h("button", { type: "button", class: "rp-item", onclick: () => openCase(d.id, { staff: true, toast, onChange: load }) },
          h("span", {}, h("b", { text: `${d.buyer.ticker} (buyer) and ${d.seller.ticker} (seller)` }), h("small", { text: `${d.kind === "invoice" ? "Invoice" : "Order"} #${d.refId} · ${d.reason.slice(0, 70)}${d.reason.length > 70 ? "…" : ""} · ${d.messages} replies` })),
          h("span", { class: `rp-chip ${d.status === "open" ? "warn" : "ok"}`, text: d.status === "open" ? "Open" : d.outcomeLabel }))))
          : h("p", { class: "rp-empty", text: status === "open" ? "No open disputes. Nice and quiet." : "Nothing here." }))));
  }
  load();
  return { reload: load };
}

// ---------- Discover: filters + saved searches + results ----------
export function mountSearchFilters(el, ctx = {}) {
  const toast = ctx.toast || (() => {});
  const f = { q: "", industry: "", minRating: 0, tier: "", hiring: false, verified: false, sort: "", ...(ctx.initial || {}) };
  let seq = 0, timer = 0, saved = null, savedOpen = false, last = null;
  const resultsBox = h("div", { class: "rs-grid", "aria-live": "polite" });
  const meta = h("div", { class: "rs-meta" });
  const savedBox = h("div", { class: "rs-saved", hidden: true });
  const qs = () => { const p = new URLSearchParams(); if (f.q.trim()) p.set("q", f.q.trim()); if (f.industry) p.set("industry", f.industry); if (f.minRating) p.set("minRating", f.minRating); if (f.tier) p.set("tier", f.tier); if (f.hiring) p.set("hiring", "1"); if (f.verified) p.set("verified", "1"); if (f.sort) p.set("sort", f.sort); return p.toString(); };
  const active = () => Boolean(f.q.trim() || f.industry || f.minRating || f.tier || f.hiring || f.verified || f.sort);

  async function run() {
    const mine = ++seq;
    resultsBox.setAttribute("aria-busy", "true");
    if (!last) resultsBox.replaceChildren(h("div", { class: "rp-skel" }), h("div", { class: "rp-skel" }), h("div", { class: "rp-skel" }));
    try {
      const r = await getJson(`/api/biz/search?${qs()}`);
      if (mine !== seq) return;   // a newer search is already running
      last = r;
      resultsBox.replaceChildren(...(r.companies.length ? r.companies.map((c) => companyCard(c, ctx.onOpen)) : [h("p", { class: "rp-empty", style: "grid-column:1/-1", text: active() ? "No companies match these filters. Try fewer filters." : "No companies yet." })]));
      meta.replaceChildren(...[h("span", { text: r.total > r.companies.length ? `Showing ${r.companies.length} of ${r.total}` : `${r.total} ${r.total === 1 ? "company" : "companies"}` }),
        active() ? h("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Clear filters", onclick: () => { Object.assign(f, { q: "", industry: "", minRating: 0, tier: "", hiring: false, verified: false, sort: "" }); build(); run(); } }) : null].filter(Boolean));
      ctx.onResults?.(r, { ...f });
    } catch (e) {
      if (mine !== seq) return;
      resultsBox.replaceChildren(h("div", { style: "grid-column:1/-1" }, errorBox(e, run)));
    }
    resultsBox.removeAttribute("aria-busy");
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 250); };

  async function loadSaved() {
    try { saved = await getJson("/api/biz/searches"); } catch (e) { savedBox.replaceChildren(h("p", { class: "rp-err", text: msg(e) })); return; }
    build();
  }
  function paintSaved() {
    savedBox.hidden = !savedOpen;
    if (!savedOpen) return;
    const rows = saved?.searches || [];
    savedBox.replaceChildren(...(rows.length ? rows.map((s) => h("div", { class: "rs-saved-row" },
      h("button", { type: "button", text: s.name, title: "Run this search", onclick: () => { Object.assign(f, { q: "", industry: "", minRating: 0, tier: "", hiring: false, verified: false, sort: "" }, s.filters); build(); run(); } }),
      h("button", { type: "button", class: "rp-icon", "aria-pressed": String(s.notify), "aria-label": s.notify ? `Stop alerts for ${s.name}` : `Alert me about new matches for ${s.name}`, title: s.notify ? "Alerts on" : "Alerts off", onclick: async () => {
        try { const r = await postJson(`/api/biz/searches/${s.id}/notify`, { notify: !s.notify }); toast(r.message); await loadSaved(); } catch (e) { toast(msg(e)); } } }, icon("bell")),
      h("button", { type: "button", class: "rp-icon", "aria-label": `Delete ${s.name}`, title: "Delete", onclick: async () => { try { await postJson(`/api/biz/searches/${s.id}/delete`, {}); await loadSaved(); } catch (e) { toast(msg(e)); } } }, icon("trash"))))
      : [h("p", { class: "rp-muted", style: "padding:6px 8px", text: "No saved searches yet. Set some filters and tap Save search." })]));
  }
  function saveDialog() {
    const name = h("input", { class: "input", maxlength: "30", placeholder: "e.g. Hiring in food", value: f.industry ? (INDUSTRIES.find(([k]) => k === f.industry) || [0, ""])[1] : "" });
    const alert = h("input", { type: "checkbox", id: "rs-alert", checked: true, style: "width:20px;height:20px" });
    openDialog({ title: "Save this search",
      body: h("div", { class: "rp-form" }, field("Name", name), h("label", { for: "rs-alert", style: "display:flex;align-items:center;gap:10px;color:var(--text)" }, alert, "Tell me when a new company matches (at most once a day)")),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
        const r = await postJson("/api/biz/searches", { name: name.value, filters: { ...f, minRating: f.minRating || undefined }, notify: alert.checked });
        toast(r.message); savedOpen = true; await loadSaved();
      } }] });
  }

  const bar = h("div", { class: "rs-bar" });
  function build() {
    const search = h("input", { class: "input rs-search", type: "search", placeholder: "Search companies", value: f.q, maxlength: "40", "aria-label": "Search companies", oninput: (e) => { f.q = e.target.value; later(); } });
    const chip = (label, on, fn) => h("button", { type: "button", class: "rs-chip", "aria-pressed": String(on), text: label, onclick: fn });
    const pick = (obj, key, opts, label) => { const s = h("select", { class: "input", "aria-label": label, onchange: (e) => { obj[key] = key === "minRating" ? Number(e.target.value) : e.target.value; run(); } }, ...opts.map(([v, l]) => h("option", { value: v, text: l, selected: String(obj[key]) === String(v) }))); return s; };
    bar.replaceChildren(
      h("div", { class: "rs-top" }, search,
        h("button", { type: "button", class: "btn btn-secondary rp-btn", text: saved?.searches?.length ? `Saved · ${saved.searches.length}` : "Saved", "aria-expanded": String(savedOpen), onclick: async () => { savedOpen = !savedOpen; if (savedOpen && !saved) await loadSaved(); else paintSaved(); build(); } }),
        h("button", { type: "button", class: "btn btn-secondary rp-btn", text: "Save search", disabled: !active(), onclick: saveDialog })),
      savedBox,
      h("div", { class: "rs-chips", role: "group", "aria-label": "Industry" }, chip("All", !f.industry, () => { f.industry = ""; build(); run(); }), ...INDUSTRIES.map(([k, l]) => chip(l, f.industry === k, () => { f.industry = f.industry === k ? "" : k; build(); run(); }))),
      h("div", { class: "rs-more" },
        pick(f, "minRating", [[0, "Any rating"], [3, "3+ stars"], [4, "4+ stars"], [4.5, "4.5+ stars"]], "Minimum rating"),
        pick(f, "tier", [["", "Any plan"], ["plus", "BIZ+ and up"], ["pro", "BIZ Pro+"]], "Plan"),
        chip("Hiring", f.hiring, () => { f.hiring = !f.hiring; build(); run(); }),
        chip("Verified", f.verified, () => { f.verified = !f.verified; build(); run(); }),
        pick(f, "sort", [["", "Biggest first"], ["trust", "Most trusted"], ["rating", "Best rated"], ["new", "Newest"], ["price", "Highest price"], ["name", "A to Z"]], "Sort by")));
    paintSaved();
  }
  el.replaceChildren(h("div", { class: "rs" }, bar, meta, ctx.hideResults ? null : resultsBox));
  build(); run();
  return { run, filters: () => ({ ...f }) };
}
