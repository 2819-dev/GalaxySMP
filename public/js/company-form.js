// "Start a company": pick a kind (sole proprietorship, LLC, corporation), fill in the details, see what it costs.
// Used by Galaxy Business, #Business and the Government app. Fees and rules: /js/entity-math.js.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { INDUSTRIES, SEED_MIN, SEED_MAX } from "/js/stock-math.js";
import { ENTITIES, ENTITY_KEYS } from "/js/entity-math.js";

// The kinds side by side, as buttons. `pick(key)` when one is chosen.
export function kindPicker(value, pick, { only = ENTITY_KEYS } = {}) {
  const box = h("div", { class: "ent-kinds", role: "radiogroup", "aria-label": "Kind of company" });
  const paint = (v) => box.replaceChildren(...only.map((k) => {
    const E = ENTITIES[k], on = v === k;
    return h("button", { type: "button", class: "ent-kind", role: "radio", "aria-checked": String(on), onclick: () => { paint(k); pick(k); box.querySelector('[aria-checked="true"]')?.focus(); } },
      h("span", { class: "ent-top" }, h("b", { text: E.name }), h("b", { text: money(E.form) })),
      h("small", { text: `${E.who}. ${E.approval ? "The government approves it first." : "Starts right away."}` }),
      on ? h("ul", {}, ...E.can.map((t) => h("li", { text: t })), ...E.cant.map((t) => h("li", { class: "no", text: t })), h("li", { class: "fee", text: `Report every 30 days: ${money(E.report)}` })) : null);
  }));
  paint(value);
  return box;
}

export async function startCompany({ toast, after }) {
  let gov, stocks;
  try { [gov, stocks] = await Promise.all([getJson("/api/government/business"), getJson("/api/stocks")]); } catch (e) { toast?.(e.message); return; }
  if (!gov.linked) { toast?.("Link your Minecraft account first (Account > Link)."); return; }
  const r = stocks.rules || {}, waiting = gov.filings.filter((f) => f.status === "pending" && f.kind === "formation").length;
  if (gov.needsId) {
    openDialog({ title: "You need an ID first", body: h("p", { class: "text-2", style: "margin:0", text: "Go to the DMV in game and ask for an ID. It costs $25 and takes a minute. Then come back here to start your company." }), actions: [{ label: "OK", kind: "primary" }] });
    return;
  }
  if (r.maxCompanies != null && r.companies + waiting >= r.maxCompanies) {
    openDialog({ title: "No company slots left", body: h("div", { class: "form" },
      h("p", { class: "text-2", style: "margin:0", text: `You're using ${r.companies + waiting} of your ${r.maxCompanies} company ${r.maxCompanies === 1 ? "slot" : "slots"}${waiting ? " (applications that are waiting count too)" : ""}.` }),
      h("p", { class: "text-2", style: "margin:0", text: "Free players get 1 company, Galaxy+ gets 3 and Galaxy Pro+ gets 5. You can also buy extra slots in the Store from $1.00, with bundle deals." }),
      h("a", { class: "btn btn-primary", href: "https://galaxymc.us/store", text: "Open the Store" })), actions: [{ label: "Close" }] });
    return;
  }
  const hasSole = gov.companies.some((c) => c.founderMe && c.entity === "sole");
  let entity = hasSole ? "llc" : "sole";
  const input = (id, attrs) => h("input", { class: "input", id, autocomplete: "off", ...attrs });
  const name = input("cf-name", { maxlength: 28, placeholder: "Star Bakery" }), ticker = input("cf-ticker", { maxlength: 5, placeholder: "STAR", autocapitalize: "characters" });
  const kind = h("select", { class: "input", id: "cf-kind" }, h("option", { value: "company", text: "Company" }), h("option", { value: "shop", text: "Shop" }));
  const ind = h("select", { class: "input", id: "cf-ind" }, ...INDUSTRIES.map(([k, l]) => h("option", { value: k, text: l })));
  const vis = h("select", { class: "input", id: "cf-vis" }, h("option", { value: "public", text: "Everyone" }), h("option", { value: "private", text: "Only people I invite" }));
  const desc = input("cf-desc", { maxlength: 200, placeholder: "Fresh bread and cakes at spawn" });
  const seed = input("cf-seed", { type: "number", min: SEED_MIN / 100, max: SEED_MAX / 100, step: 1, value: String(SEED_MIN / 100), inputmode: "numeric" });
  const bill = h("div", { class: "ent-bill" });
  const row = (a, b, cls = "") => h("div", { class: cls }, h("span", { text: a }), h("b", { text: b }));
  const paint = () => {
    const E = ENTITIES[entity], cents = Math.round(Number(seed.value) * 100) || 0;
    bill.replaceChildren(row("Filing fee", moneyExact(E.form)), row("Starting money (stays in the company)", moneyExact(cents)), row("You pay now", moneyExact(E.form + cents), "total"),
      h("p", { class: "hint", text: E.approval ? "The money is held until the government answers. You get all of it back if they say no." : "It opens right away. You can turn it into an LLC later." }));
  };
  seed.addEventListener("input", paint); paint();
  openDialog({
    title: "Start a company",
    body: h("div", { class: "form ent-form" },
      kindPicker(entity, (k) => { entity = k; paint(); }, { only: hasSole ? ENTITY_KEYS.filter((k) => k !== "sole") : ENTITY_KEYS }),
      field("Name", name), field("Short code", ticker, "3 to 5 letters, like STAR."), field("Type", kind), field("Industry", ind), field("Who can see it?", vis), field("What does it do?", desc),
      field("Starting money", seed, `${money(SEED_MIN)} to ${money(SEED_MAX)}.`), bill),
    actions: [{ label: "Cancel" }, { label: "File it", kind: "primary", onClick: async () => {
      const res = await postJson("/api/stocks", { entity, name: name.value.trim(), ticker: ticker.value.trim().toUpperCase(), kind: kind.value, industry: ind.value, visibility: vis.value, description: desc.value.trim(), seed: Math.round(Number(seed.value) * 100) });
      toast?.(res.message || "Filed.");
      await after?.(res);
    } }],
  });
}
