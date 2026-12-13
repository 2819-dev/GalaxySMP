// The B2B tab in #Business: a business board, invoices between companies, and partnerships.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";

const ago = (iso) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
const STATUS = { pending: "Unpaid", paid: "Paid", declined: "Declined", cancelled: "Cancelled", paying: "Paying…", escrow: "In escrow" };

export async function mountB2B(view, { toast, openCompany, refresh }) {
  let d;
  let sub = "board";
  let filter = "all";
  const holder = h("div", { class: "sx-view" });
  view.append(holder);

  async function load() {
    try { d = await getJson("/api/b2b"); } catch (e) { holder.replaceChildren(h("p", { class: "sx-empty", text: e.message })); return; }
    draw();
  }
  const act = async (path, body) => { try { const r = await postJson(path, body); toast(r.message || "Done."); await load(); refresh?.(); } catch (e) { toast(e.message || "That didn't work."); } };

  function draw() {
    const waiting = d.inbox.filter((i) => i.status === "pending").length + d.partners.filter((p) => p.status === "pending" && d.companies.some((c) => c.id === p.toId)).length;
    const tabs = [["board", "Board"], ["invoices", `Invoices${waiting ? ` (${waiting})` : ""}`], ["partners", "Partners"]];
    holder.replaceChildren(...[
      h("div", { class: "sx-filters" }, ...tabs.map(([k, l]) => h("button", { type: "button", class: "sx-chip", "aria-pressed": String(sub === k), text: l, onclick: () => { sub = k; draw(); } }))),
      !d.companies.length ? h("p", { class: "sx-prev", text: "You can read the board and partner lists, but you need to run a company to post, invoice or partner. Start one from Mine." }) : null,
      sub === "board" ? board() : sub === "invoices" ? invoices() : partners()].filter(Boolean));
  }

  const pickCompany = () => h("select", { class: "input", "aria-label": "Your company" }, ...d.companies.map((c) => h("option", { value: c.id, text: `${c.emoji ? `${c.emoji} ` : ""}${c.name} (${c.ticker})` })));

  // ---- board ----
  function board() {
    const ind = h("select", { class: "input sx-sort", "aria-label": "Industry" }, h("option", { value: "all", text: "All industries" }), ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
    ind.value = filter;
    const list = h("div", { class: "sx-list" });
    const paint = () => {
      const rows = d.listings.filter((l) => filter === "all" || l.industry === filter);
      list.replaceChildren(...(rows.length ? rows.map(listing) : [h("p", { class: "sx-empty", text: "No listings yet. Post what you offer or need." })]));
    };
    ind.addEventListener("change", () => { filter = ind.value; paint(); });
    paint();
    return h("div", { class: "sx-pane" },
      h("div", { class: "sx-toolbar" }, d.companies.length ? h("button", { type: "button", class: "btn btn-primary", text: "Post a listing", onclick: listingDialog }) : null, ind),
      list);
  }
  function listing(l) {
    return h("div", { class: "sx-listing" },
      h("div", { class: "sx-listing-head" }, h("span", { class: `sx-kind sx-kind-${l.kind}`, text: l.kind === "offer" ? "Offering" : "Looking for" }), h("b", { text: l.title }), l.price ? h("span", { class: "sx-price", text: money(l.price) }) : null),
      l.body ? h("p", { class: "text-2", style: "margin:0", text: l.body }) : null,
      h("div", { class: "sx-listing-foot" },
        h("button", { type: "button", class: "sx-link", text: `${l.emoji ? `${l.emoji} ` : ""}${l.company} (${l.ticker})`, onclick: () => openCompany(l.companyId) }),
        h("span", { class: "text-3 small", text: ago(l.at) }),
        l.mine ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Remove", onclick: () => act("/api/b2b/listings/remove", { id: l.id }) })
          : d.companies.length ? h("button", { type: "button", class: "sx-chip sx-mini", text: l.kind === "offer" ? "Buy / invoice" : "Send invoice", onclick: () => invoiceDialog(l.ticker) }) : null));
  }
  function listingDialog() {
    const co = pickCompany();
    const kind = h("select", { class: "input" }, h("option", { value: "offer", text: "Offering (I sell this)" }), h("option", { value: "request", text: "Looking for (I want this)" }));
    const title = h("input", { class: "input", maxlength: 50, placeholder: "e.g. Iron ingots, 64 for $5" });
    const body = h("textarea", { class: "input", rows: 3, maxlength: 200, placeholder: "Details, where to meet, how many…" });
    const price = h("input", { class: "input", type: "number", min: 0, step: 0.01, inputmode: "decimal", placeholder: "0 = ask me" });
    openDialog({ title: "Post a listing", body: h("div", { class: "form" }, field("Company", co), field("Type", kind), field("Title", title), field("Details", body), field("Price in dollars (optional)", price),
      h("p", { class: "text-3 small", style: "margin:0", text: `Listings stay up for 30 days. Up to ${d.rules.listings} per company. Only public companies can post.` })),
      actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => { const r = await postJson("/api/b2b/listings", { companyId: Number(co.value), kind: kind.value, title: title.value, body: body.value, price: Math.round(Number(price.value || 0) * 100) }); toast(r.message); await load(); } }] });
  }

  // ---- invoices ----
  function invoices() {
    const founderOf = (id) => d.companies.find((c) => c.id === id)?.role === "founder";
    return h("div", { class: "sx-pane" },
      d.companies.length ? h("button", { type: "button", class: "btn btn-primary", text: "Send an invoice", onclick: () => invoiceDialog("") }) : null,
      h("p", { class: "text-3 small", style: "margin:0", text: `Invoices are paid by the other company's Founder from their in-game balance (the game server must be online). The seller receives the amount minus a ${d.rules.feePct}% fee. Up to ${money(d.rules.invoiceMax)} each.` }),
      h("h3", { class: "sx-h", text: "To pay" }),
      d.inbox.length ? h("div", { class: "sx-list" }, d.inbox.map((i) => h("div", { class: "sx-listing" },
        h("div", { class: "sx-listing-head" }, h("b", { text: `${i.from} (${i.fromTicker})` }), h("span", { class: "sx-price", text: money(i.amount) })),
        i.note ? h("p", { class: "text-2", style: "margin:0", text: i.note }) : null,
        h("div", { class: "sx-listing-foot" }, h("span", { class: `sx-status sx-st-${i.status}`, text: `${STATUS[i.status] || i.status} · to ${i.toTicker}` }), h("span", { class: "text-3 small", text: ago(i.at) }),
          i.status === "pending" ? h("span", { class: "sx-mine-actions" },
            founderOf(i.toId) ? h("button", { type: "button", class: "btn btn-primary", text: `Pay ${money(i.amount)}`, onclick: () => act("/api/b2b/invoices/pay", { id: i.id }) }) : h("span", { class: "text-3 small", text: "Only the Founder pays" }),
            h("button", { type: "button", class: "btn btn-secondary", text: "Decline", onclick: () => act("/api/b2b/invoices/decline", { id: i.id }) })) : null)))) : h("p", { class: "sx-empty", text: "No invoices addressed to your companies." }),
      h("h3", { class: "sx-h", text: "Sent" }),
      d.sent.length ? h("div", { class: "sx-list" }, d.sent.map((i) => h("div", { class: "sx-listing" },
        h("div", { class: "sx-listing-head" }, h("b", { text: `${i.to} (${i.toTicker})` }), h("span", { class: "sx-price", text: money(i.amount) })),
        i.note ? h("p", { class: "text-2", style: "margin:0", text: i.note }) : null,
        h("div", { class: "sx-listing-foot" }, h("span", { class: `sx-status sx-st-${i.status}`, text: `${STATUS[i.status] || i.status} · from ${i.fromTicker}${i.status === "paid" ? ` · you got ${money(i.amount - i.fee)}` : ""}` }), h("span", { class: "text-3 small", text: ago(i.at) }),
          i.status === "pending" ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Cancel", onclick: () => act("/api/b2b/invoices/cancel", { id: i.id }) }) : null)))) : h("p", { class: "sx-empty", text: "You haven't sent any invoices." }));
  }
  function invoiceDialog(ticker) {
    const co = pickCompany();
    const to = h("input", { class: "input", maxlength: 5, value: ticker, placeholder: "Ticker, e.g. STAR", autocapitalize: "characters" });
    const amt = h("input", { class: "input", type: "number", min: 1, max: d.rules.invoiceMax / 100, step: 0.01, inputmode: "decimal", placeholder: "Amount in dollars" });
    const note = h("input", { class: "input", maxlength: 100, placeholder: "What is it for?" });
    openDialog({ title: "Send an invoice", body: h("div", { class: "form" }, field("From your company", co), field("To (company ticker)", to), field("Amount", amt), field("For", note)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => { const r = await postJson("/api/b2b/invoices", { fromId: Number(co.value), toTicker: to.value.trim().toUpperCase(), amount: Math.round(Number(amt.value) * 100), note: note.value }); toast(r.message); sub = "invoices"; await load(); } }] });
  }

  // ---- partners ----
  function partners() {
    const mineIds = new Set(d.companies.map((c) => c.id));
    const incoming = d.partners.filter((p) => p.status === "pending" && mineIds.has(p.toId));
    const outgoing = d.partners.filter((p) => p.status === "pending" && mineIds.has(p.fromId) && !mineIds.has(p.toId));
    const active = d.partners.filter((p) => p.status === "active");
    const other = (p) => (mineIds.has(p.fromId) ? { n: p.to, t: p.toTicker, mine: p.from } : { n: p.from, t: p.fromTicker, mine: p.to });
    return h("div", { class: "sx-pane" },
      d.companies.length ? h("button", { type: "button", class: "btn btn-primary", text: "Ask for a partnership", onclick: askDialog }) : null,
      h("p", { class: "text-3 small", style: "margin:0", text: "Partners are listed on each other's company page. Up to 10 per company." }),
      incoming.length ? h("div", { class: "sx-holders" }, h("b", { text: "Requests" }), ...incoming.map((p) => h("div", { class: "sx-app" }, h("span", { text: `${p.from} (${p.fromTicker}) wants to partner with ${p.to}` }),
        h("span", { class: "sx-mine-actions" }, h("button", { type: "button", class: "btn btn-primary", text: "Accept", onclick: () => act("/api/b2b/partners/respond", { id: p.id, accept: true }) }), h("button", { type: "button", class: "btn btn-secondary", text: "Decline", onclick: () => act("/api/b2b/partners/respond", { id: p.id, accept: false }) }))))) : null,
      h("b", { text: "Your partners" }),
      active.length ? h("div", { class: "sx-holders" }, ...active.map((p) => { const o = other(p); return h("div", { class: "sx-person" }, h("span", {}, h("b", { text: `${o.n} (${o.t})` }), h("span", { class: "text-3 small", text: ` · with ${o.mine}` })), h("button", { type: "button", class: "sx-chip sx-mini", text: "End", onclick: () => act("/api/b2b/partners/respond", { id: p.id, accept: false }) })); }))
        : h("p", { class: "sx-empty", text: "No partners yet." }),
      outgoing.length ? h("div", { class: "sx-holders" }, h("b", { text: "Waiting for an answer" }), ...outgoing.map((p) => h("div", { class: "sx-person" }, h("span", { text: `${p.to} (${p.toTicker})` }), h("button", { type: "button", class: "sx-chip sx-mini", text: "Withdraw", onclick: () => act("/api/b2b/partners/respond", { id: p.id, accept: false }) })))) : null);
  }
  function askDialog() {
    const co = pickCompany();
    const to = h("input", { class: "input", maxlength: 5, placeholder: "Ticker, e.g. STAR", autocapitalize: "characters" });
    openDialog({ title: "Ask for a partnership", body: h("div", { class: "form" }, field("Your company", co), field("Partner's ticker", to)),
      actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: async () => { const r = await postJson("/api/b2b/partners", { fromId: Number(co.value), toTicker: to.value.trim().toUpperCase() }); toast(r.message); sub = "partners"; await load(); } }] });
  }

  await load();
}
