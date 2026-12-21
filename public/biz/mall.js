// Galaxy Business malls (the server decides everything: src/routes/mall.js).
//   mountMall(el, ctx)         workspace tab "Mall": stores, rent, applications, requests, announcements, details
//   mountMallStores(el, ctx)   workspace tab "Locations": the mall stores this company rents, offers, and malls with free stores
//   mountMallDirectory(el, ctx) company page: the store directory, and Apply on free stores
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { floorName, levelsOf, storeNumbers, unusedRent } from "/js/mall-math.js";
import { licenseGate } from "/biz/industry.js";
import { logoInto } from "/biz/kit.js";

function css() {
  for (const k of ["team", "industry", "mall"]) {
    if (document.querySelector(`link[data-mallcss="${k}"]`)) continue;
    const l = h("link", { rel: "stylesheet", href: `/biz/${k}.css` }); l.dataset.mallcss = k; document.head.append(l);
  }
}
const chip = (text, cls = "") => h("span", { class: `tm-chip ${cls}`.trim(), text });
const empty = (text) => h("p", { class: "tm-empty", text });
const fine = (text) => h("p", { class: "tm-fine", text });
const card = (title, aside, ...kids) => h("section", { class: "bp-card tm-card" }, h("h2", {}, title, aside || null), ...kids.flat().filter(Boolean));
const list = (rows) => h("div", { class: "tm-list" }, ...rows);
const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind}`, text, onclick });
const link = (text, href, kind = "secondary") => h("a", { class: `btn btn-${kind}`, href, text });
const row = (title, sub, ...right) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: title }), sub ? h("small", { text: sub }) : null)), right.some(Boolean) ? h("div", { class: "tm-btns" }, ...right.filter(Boolean)) : null);
const date = (iso) => (iso ? new Date(iso).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "");
const week = (cents) => (cents ? `${money(cents)} a week` : "Free");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cents = (el) => Math.round(Number(el.value || 0) * 100);
let ids = 0;
// a labelled field whose label is tied to its input
const fld = (label, el, hint) => { el.id ||= `mall-f${++ids}`; return field(label, el, hint); };
const input = (attrs) => h("input", { class: "input", ...attrs });
const area = (attrs, value = "") => { const t = h("textarea", { class: "input", rows: 3, ...attrs }); t.value = value; return t; };
const pickOf = (options, value) => select(`mall-f${++ids}`, Object.entries(options), value);
const dollarsIn = (c, max) => input({ type: "number", min: 0, max: max / 100, step: "1", inputmode: "decimal", value: String((c || 0) / 100) });
const face = (c) => logoInto(h("span", { class: "mall-face", "aria-hidden": "true" }), c, c.emoji || String(c.name || "?").charAt(0));
const sure = (title, text, label, onClick, kind = "danger") => openDialog({ title, body: h("p", { class: "text-2", style: "margin:0", text }), actions: [{ label: "Cancel" }, { label, kind, onClick }] });

// Loads `path`, draws it, and redraws after every action.
function live(el, ctx, path, draw) {
  css();
  const toast = ctx.toast || (() => {});
  const root = h("div", { class: "tm mall" }, empty("Loading…"));
  el.append(root);
  let gone = false;
  const api = {
    data: null, toast,
    async load() {
      try { api.data = await getJson(path); }
      catch (e) { if (!gone) root.replaceChildren(h("div", { class: "tm-note bad" }, h("b", { text: "This isn't available right now." }), h("span", { text: e.message || "Try again in a moment." }), btn("Try again", api.load))); return; }
      api.draw();
    },
    draw() {
      if (gone) return;
      root.replaceChildren(...draw(api).flat().filter(Boolean));
      // on phones the tabs scroll sideways: keep the open one in view
      const on = root.querySelector('.bp-tab[aria-selected="true"]');
      if (on) on.parentElement.scrollLeft = on.offsetLeft - on.parentElement.offsetLeft - (on.parentElement.clientWidth - on.offsetWidth) / 2;
    },
    // strict: called from a dialog, so an error stays in the dialog
    async act(p, body = {}, strict = false) {
      try { const r = await postJson(p, body); toast(r.message || "Done."); await api.load(); return r; }
      catch (e) { if (strict) throw e; toast(e.message || "That didn't work."); return null; }
    },
  };
  api.load();
  return () => { gone = true; };
}

// ======================= the mall =======================
export function mountMall(el, ctx) {
  const cid = Number(ctx.company.id), base = `/api/biz/mall/${cid}`;
  let tab = "stores", show = "all", at = 0, find = "";
  const closed = new Set();   // levels folded up
  return live(el, ctx, base, (api) => {
    const d = api.data;
    if (!d.on) return d.industry !== "mall" ? [h("div", { class: "tm-note" }, h("b", { text: "This company isn't a mall" }), h("span", { text: "Mall management opens when the company's industry is Mall." }), link("Open Settings", `#/m/${cid}/settings`))]
      : [licenseGate({ cid, act: api.act }, "mall", d.license, d.can.lead)];
    const N = d.numbers, apps = d.units.flatMap((u) => u.applications.map((l) => ({ u, l }))), rented = d.units.filter((u) => u.lease), open = d.requests.filter((r) => r.status !== "done");
    const kpi = (l, v, s) => h("div", { class: "biz-kpi" }, h("span", { text: l }), h("b", { text: v }), h("small", { text: s }));
    const out = [h("div", { class: "biz-kpis" },
      kpi("Stores", `${N.taken} of ${N.units}`, N.units ? `${plural(N.free, "store")} for rent` : "Add your first store"),
      kpi("Rent", money(N.weekly), "every week"),
      kpi("Collected", money(N.collected30), "last 30 days"),
      kpi("Owed to you", money(N.owed), N.owed ? "late rent" : "Nobody is late"))];

    // what stops the mall from working, with the way to fix it
    const fix = (title, text, action) => out.push(h("div", { class: "tm-note" }, h("b", { text: title }), h("span", { text }), action));
    if (!d.licensed) fix("Your Mall license ran out", "Stores you already have carry on, but you can't add or change stores or sign new ones until it's renewed.", link("Open Licenses", `#/m/${cid}/licenses`, "primary"));
    if (!d.banked) fix("Open a bank account to collect rent", "Rent goes straight into the mall's bank account. Pick a bank in #Bank > Business.", h("a", { class: "btn btn-primary", href: "https://galaxymc.us/community#bank", target: "_blank", rel: "noopener", text: "Open the Bank" }));
    if (d.visibility === "private" && d.details.leasing && N.free > 0) fix("Your mall is private, so companies can't find it", "You can still offer a store to a company by name. To let companies find you and apply, make the company public in Settings.", link("Open Settings", `#/m/${cid}/settings`));

    const tabs = [["stores", "Stores"], ["rent", "Rent"], ["apps", `Applications${apps.length ? ` (${apps.length})` : ""}`], ["requests", `Requests${open.length ? ` (${open.length})` : ""}`], ["news", "Announcements"], ["details", "Details"]];
    out.push(h("div", { class: "bp-tabs", role: "tablist", "aria-label": "Mall" }, ...tabs.map(([k, l]) => h("button", { type: "button", class: "bp-tab", role: "tab", "aria-selected": String(k === tab), text: l, onclick: () => { tab = k; api.draw(); } }))));

    if (tab === "stores") {
      const state = (u) => (u.lease || u.use === "own" || u.use === "guest" ? "taken" : u.use === "closed" ? "closed" : "free");
      const who = (u) => (u.lease ? u.lease.tenant.name : u.store || "");
      const can = d.can.leasing && d.licensed;
      const B = d.buildings.find((x) => x.id === at) || d.buildings[0];
      const count = (list) => `${list.filter((u) => state(u) === "taken").length} of ${plural(list.length, "store")} taken`;
      const lead = d.can.lead && d.licensed;
      if (!B) out.push(card("Buildings", null, empty("Start with your buildings and how many levels each one has. Then add the stores."), lead ? h("div", { class: "tm-btns" }, btn("Add a building", () => buildingDialog(api, base), "primary")) : null));
      else {
        const mine = d.units.filter((u) => u.building === B.id);
        const box = h("div", { class: "mall-levels" });
        const paint = () => {
          const word = find.trim().toLowerCase();
          const ok = (u) => (show === "all" || state(u) === show) && (!word || `${u.label} ${who(u)}`.toLowerCase().includes(word));
          // searching looks through every building
          if (word) { const found = d.units.filter(ok); box.replaceChildren(found.length ? h("div", { class: "mall-grid" }, ...found.map((u) => tile(u, d, () => unitSheet(api, base, u)))) : empty("No stores like that.")); return; }
          box.replaceChildren(...levelsOf(B).map((f) => {
            const all = mine.filter((u) => u.floor === f), seen = all.filter(ok), key = `${B.id}:${f}`;
            const el = h("details", { class: "mall-level" }, h("summary", {}, h("b", { text: floorName(f) }), h("small", { text: all.length ? count(all) : "No stores yet" })),
              seen.length ? h("div", { class: "mall-grid" }, ...seen.map((u) => tile(u, d, () => unitSheet(api, base, u)))) : all.length ? empty("No stores like that on this level.") : null,
              can ? h("div", { class: "tm-btns" }, btn("Add stores here", () => unitDialog(api, base, null, B, f)), all.some((u) => !u.lease && ["lease", "closed"].includes(u.use)) ? btn("Change free stores", () => bulkDialog(api, base, B, f)) : null) : null);
            el.open = !closed.has(key);
            el.addEventListener("toggle", () => { if (el.open) closed.delete(key); else closed.add(key); });
            return el;
          }));
        };
        const search = input({ type: "search", placeholder: "Find a store or company", "aria-label": "Find a store or company", value: find });
        search.addEventListener("input", () => { find = search.value; paint(); });
        out.push(card("Buildings and stores", can ? btn("Add stores", () => unitDialog(api, base, null, B), "primary") : null,
          h("div", { class: "mall-buildings", role: "group", "aria-label": "Building" }, ...d.buildings.map((x) => h("button", { type: "button", class: "mall-building", "aria-pressed": String(x === B), onclick: () => { at = x.id; api.draw(); } },
            h("b", { text: x.name }), h("small", { text: `${plural(x.levels, "level")}${x.basements ? `, ${plural(x.basements, "basement")}` : ""}` }), h("small", { text: count(d.units.filter((u) => u.building === x.id)) }))),
            lead ? h("button", { type: "button", class: "mall-building add", onclick: () => buildingDialog(api, base) }, h("b", { text: "+ Building" })) : null),
          h("div", { class: "mall-bar" }, h("span", {}, h("b", { text: B.name }), B.note ? h("small", { text: B.note }) : null), lead ? btn("Edit building", () => buildingDialog(api, base, B)) : null),
          d.units.length > 6 ? search : null,
          d.units.length > 6 ? h("div", { class: "mall-filter", role: "group", "aria-label": "Show" }, ...[["all", "All"], ["free", "For rent"], ["taken", "Taken"], ["closed", "Closed"]].map(([k, l]) =>
            h("button", { type: "button", class: "sx-chip", "aria-pressed": String(show === k), text: l, onclick: () => { show = k; api.draw(); } }))) : null,
          box));
        paint();
      }
    }
    if (tab === "rent") {
      const late = (u) => u.lease.owed > 0;
      out.push(card("Rent", null, rented.length ? list([...rented].sort((a, b) => b.lease.owed - a.lease.owed).map((u) => row(`${u.label}: ${u.lease.tenant.name}`,
        [week(u.lease.rent), late(u) ? `missed ${plural(u.lease.missed, "payment")}` : `next payment ${date(u.lease.nextDue)}`, u.lease.newRent != null ? `${week(u.lease.newRent)} from ${date(u.lease.newRentFrom)}` : ""].filter(Boolean).join(" · "),
        late(u) ? chip(`Owes ${money(u.lease.owed)}`, "bad") : chip("Paid", "ok"),
        late(u) && d.can.leasing ? btn("Collect now", () => api.act(`${base}/leases/${u.lease.id}/remind`), "primary") : null,
        btn("Manage", () => unitSheet(api, base, u))))) : empty("No company rents from you yet. Offer a store to one, or wait for applications."),
        fine("Rent is taken from each store's bank account once a week, in advance. If an account is short, the rent stays owed and is tried again the next week. Collect now tries right away, and sends a reminder if there still isn't enough.")));
    }
    if (tab === "apps") {
      const offers = d.units.flatMap((u) => u.offers.map((l) => ({ u, l })));
      out.push(card("Applications", null, apps.length ? list(apps.map(({ u, l }) => row(`${l.tenant.name} for ${u.label}`, [week(l.rent), `Founder: ${l.tenant.owner}`, l.message ? `“${l.message}”` : "", date(l.at)].filter(Boolean).join(" · "),
        link("Page", `#/c/${l.tenant.id}`), d.can.leasing ? btn("Decline", () => api.act(`${base}/leases/${l.id}/decide`, { accept: false })) : null,
        d.can.leasing ? btn("Accept", () => api.act(`${base}/leases/${l.id}/decide`, { accept: true }), "primary") : null))) : empty("Nobody is waiting for an answer."),
        fine("When you accept, the first week of rent is taken from their bank account and the store is theirs.")));
      if (offers.length) out.push(card("Offers you sent", null, list(offers.map(({ u, l }) => row(`${u.label} to ${l.tenant.name}`, `${week(l.rent)} · sent ${date(l.at)}`, d.can.leasing ? btn("Take back", () => api.act(`${base}/leases/${l.id}/decide`, { accept: false })) : null)))));
    }
    if (tab === "requests") {
      const set = (r, status) => api.act(`${base}/requests/${r.id}`, { status });
      out.push(card("Requests from stores", null, d.requests.length ? list(d.requests.map((r) => h("div", { class: "tm-row col" },
        h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `${r.store}: ${d.rules.requests[r.kind] || r.kind}` }), h("small", { text: `${r.tenant} · ${r.by} · ${date(r.at)}` }), h("p", { class: "mall-text", text: r.body }), r.reply ? h("small", { text: `Your answer: ${r.reply}` }) : null)),
        h("div", { class: "tm-btns" }, chip({ open: "New", working: "Working on it", done: "Done" }[r.status], r.status === "done" ? "ok" : r.status === "open" ? "accent" : ""),
          d.can.mallops && r.status !== "done" ? btn("Answer", () => answerDialog(api, base, r)) : null,
          d.can.mallops && r.status === "open" ? btn("Working on it", () => set(r, "working")) : null,
          d.can.mallops && r.status !== "done" ? btn("Done", () => set(r, "done"), "primary") : null)))) : empty("No requests. Stores can ask you for repairs, cleaning, security or changes.")));
    }
    if (tab === "news") out.push(card("Announcements", d.can.mallops ? btn("New announcement", () => announceDialog(api, base), "primary") : null,
      d.posts.length ? list(d.posts.map((p) => row(p.title, `${p.body} · ${p.by} · ${date(p.at)}`))) : empty("Tell every store at once: new hours, an event, a sale day."),
      fine("Everyone who runs a company in your mall gets a notification.")));
    if (tab === "details") out.push(card("Mall details", d.can.lead && d.licensed ? btn("Edit", () => detailsDialog(api, base, d.details)) : null, list([
      row("Where", d.details.place || "Not set"), row("Opening hours", d.details.hours || "Not set"), row("About", d.details.about || "Not set"),
      row("New stores", d.details.leasing ? "Companies can apply" : "Not taking applications")]),
      fine("This and your store directory are on your company page. To let someone help, give them the Mall Manager, Leasing Agent or Mall Operations role under Team."), h("div", { class: "tm-btns" }, link("Open company page", `#/c/${cid}`), link("Open Team", `#/m/${cid}/team`))));
    return out;
  });
}

function tile(u, d, onclick) {
  const l = u.lease, who = l ? l.tenant.name : u.store || (u.use === "closed" ? "Closed" : "For rent");
  const state = l ? (l.owed ? ["Late rent", "bad"] : ["Rented", "ok"]) : u.use === "own" ? ["Yours", "accent"] : u.use === "guest" ? ["Player", "accent"] : u.use === "closed" ? ["Closed", ""]
    : u.applications.length ? [plural(u.applications.length, "application"), "accent"] : u.offers.length ? ["Offered", ""] : ["Free", ""];
  return h("button", { type: "button", class: `mall-tile ${l || u.store ? "taken" : u.use === "closed" ? "closed" : "free"}`, onclick },
    h("span", { class: "mall-tile-top" }, h("span", { class: "mall-no", text: u.label }), chip(...state)),
    h("b", { text: who }), h("small", { text: [d.rules.categories[u.category], u.use === "lease" ? week(l ? l.rent : u.rent) : u.contact].filter(Boolean).join(" · ") }));
}

// Everything about one store, with what you can do.
function unitSheet(api, base, u) {
  const d = api.data, l = u.lease, R = d.rules;
  let dlg;
  const go = (fn) => () => { dlg.close(); fn(); };
  const facts = [["Where", `${d.buildings.find((b) => b.id === u.building)?.name || ""}, ${floorName(u.floor)}`], ["Size", R.sizes[u.size]], ["Kind", R.categories[u.category]], ["Rent", u.use === "lease" ? week(l ? l.rent : u.rent) : "None collected here"]];
  if (l) facts.push(["Rented by", l.tenant.name], ["Since", date(l.since)], ["Next payment", date(l.nextDue)], ...(l.owed ? [["Owes", moneyExact(l.owed)]] : []), ...(l.newRent != null ? [["New rent", `${week(l.newRent)} from ${date(l.newRentFrom)}`]] : []));
  else if (u.store) facts.push(["Store", u.store], ...(u.contact ? [["Run by", u.contact]] : []));
  if (u.note) facts.push(["Your note", u.note]);
  const acts = [];
  if (l) {
    acts.push(link("Company page", `#/c/${l.tenant.id}`));
    if (d.can.leasing) acts.push(btn("Change rent", go(() => rentDialog(api, base, u))));
    if (l.owed && d.can.leasing) acts.push(btn("Collect now", go(() => api.act(`${base}/leases/${l.id}/remind`)), "primary"));
    if (l.owed && d.can.lead) acts.push(btn("Forgive late rent", go(() => sure(`Forgive ${moneyExact(l.owed)}?`, `${l.tenant.name} won't have to pay it. This can't be undone.`, "Forgive", () => api.act(`${base}/leases/${l.id}/forgive`, {}, true)))));
    if (d.can.lead) acts.push(btn("End lease", go(() => endDialog(api, base, u))));
  } else if (u.use === "lease" && d.can.leasing && d.licensed) acts.push(btn("Offer to a company", go(() => offerDialog(api, base, u)), "primary"));
  if (d.can.leasing && d.licensed) acts.push(btn("Edit store", go(() => unitDialog(api, base, u))));
  if (d.can.lead && !l) acts.push(btn("Remove", go(() => sure(`Remove ${u.label}?`, "The store leaves your mall's list. Applications and offers for it are cancelled.", "Remove", () => api.act(`${base}/units/${u.id}/remove`, {}, true)))));
  dlg = openDialog({ title: `Store ${u.label}`, body: h("div", { class: "form" }, h("dl", { class: "tm-answers" }, ...facts.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])), h("div", { class: "tm-btns" }, ...acts)), actions: [{ label: "Close" }] });
  dlg.dialog.addEventListener("click", (e) => { if (e.target.closest("a")) dlg.close(); });
}

function buildingDialog(api, base, b = null) {
  const R = api.data.rules;
  const name = input({ maxlength: 16, placeholder: "e.g. B1", value: b?.name || `B${api.data.buildings.length + 1}` });
  const levels = input({ type: "number", min: 1, max: R.maxLevels, inputmode: "numeric", value: String(b?.levels || 1) }), basements = input({ type: "number", min: 0, max: R.maxBasements, inputmode: "numeric", value: String(b?.basements || 0) });
  const note = input({ maxlength: 120, placeholder: "e.g. The big one by the parking lot (optional)", value: b?.note || "" });
  const empty = b && !api.data.units.some((u) => u.building === b.id);
  const dlg = openDialog({ title: b ? `Edit ${b.name}` : "Add a building", body: h("div", { class: "form" }, fld("Name", name, b ? "Store numbers you already have stay the same." : ""), fld("Levels", levels), fld("Basements", basements), fld("Note", note),
    empty ? h("div", { class: "tm-btns" }, btn("Remove this building", () => { dlg.close(); api.act(`${base}/buildings/${b.id}/remove`); })) : null),
    actions: [{ label: "Cancel" }, { label: b ? "Save" : "Add", kind: "primary", onClick: () => api.act(`${base}/buildings`, { id: b?.id, name: name.value, levels: Number(levels.value), basements: Number(basements.value), note: note.value }, true) }] });
}
// Changes every free store of a level (or the whole building) at once.
function bulkDialog(api, base, b, level) {
  const R = api.data.rules, keep = (o) => ({ "": "Keep as it is", ...o });
  const where = select(`mall-f${++ids}`, [[String(level), `${floorName(level)} of ${b.name}`], ["all", `All of ${b.name}`]], String(level));
  const rent = input({ type: "number", min: 0, max: R.maxRent / 100, step: "1", inputmode: "decimal", placeholder: "Keep as it is" });
  const size = pickOf(keep(R.sizes), ""), category = pickOf(keep(R.categories), ""), use = pickOf(keep({ lease: "Open for rent", closed: "Closed" }), "");
  openDialog({ title: "Change free stores", body: h("div", { class: "form" }, fld("Which stores", where), fld("Rent a week, in dollars", rent), fld("Size", size), fld("Kind of store", category), fld("Open or closed", use), fine("Stores that are rented, or run by you, don't change.")),
    actions: [{ label: "Cancel" }, { label: "Change them", kind: "primary", onClick: () => api.act(`${base}/units/bulk`, { building: b.id, floor: where.value === "all" ? "all" : Number(where.value), rent: rent.value === "" ? null : cents(rent), size: size.value, category: category.value, use: use.value }, true) }] });
}
function unitDialog(api, base, u = null, at = null, level = null) {
  const d = api.data, R = d.rules, busy = Boolean(u?.lease);
  const byId = (id) => d.buildings.find((b) => b.id === Number(id));
  const building = select(`mall-f${++ids}`, d.buildings.map((b) => [String(b.id), b.name]), String(u?.building || at?.id || d.buildings[0].id));
  const last = d.units.filter((x) => x.building === Number(building.value)).at(-1);
  const floor = h("select", { class: "input" });
  const label = input({ maxlength: 24, value: u?.label || "" });
  const count = input({ type: "number", min: 1, max: R.maxBulk, value: "1", inputmode: "numeric" });
  const size = pickOf(R.sizes, u?.size || last?.size || "small"), category = pickOf(R.categories, u?.category || "other"), use = pickOf(R.uses, u?.use || "lease");
  const rent = dollarsIn(u ? u.rent : last?.use === "lease" ? last.rent : 10_000, R.maxRent);
  const store = input({ maxlength: 40, placeholder: "e.g. Galaxy Mall Food Court", value: u?.store || "" }), contact = input({ maxlength: 32, placeholder: "Gamertag (optional)", value: u?.contact || "" });
  const note = input({ maxlength: 200, placeholder: "Only your team sees this (optional)", value: u?.note || "" });
  const preview = h("p", { class: "tm-fine", "aria-live": "polite" });
  const fUse = fld("Used for", use, busy ? "A company rents this store. End its lease to change this." : ""), fCount = fld("How many on each level", count), fLabel = fld("Store number", label);
  const fRent = fld("Rent a week, in dollars", rent, busy ? "For the next company. Use Change rent for the one that's here." : `Up to ${money(R.maxRent)}.`), fStore = fld("Store name", store), fContact = fld("Who runs it", contact, "The website doesn't collect rent for this store.");
  if (busy) use.disabled = true;
  const named = () => use.value === "own" || use.value === "guest";
  const levels = () => {
    const b = byId(building.value), was = floor.value || String(u?.floor ?? level ?? "1"), all = !u && !named();
    floor.replaceChildren(...(all ? [h("option", { value: "all", text: "Every level" })] : []), ...levelsOf(b).map((f) => h("option", { value: String(f), text: floorName(f) })));
    floor.value = [...floor.options].some((o) => o.value === was) ? was : "1";
  };
  const show = () => {
    const b = byId(building.value), all = floor.value === "all", n = named() ? 1 : Math.max(1, Math.min(R.maxBulk, Math.floor(Number(count.value) || 1)));
    fStore.hidden = fContact.hidden = !named(); fRent.hidden = use.value !== "lease"; fCount.hidden = Boolean(u) || named();
    const one = Boolean(u) || (!all && n === 1);
    fLabel.hidden = !one;
    const nums = (all ? levelsOf(b) : [Number(floor.value)]).flatMap((f) => storeNumbers(b.name, f, n, d.units.map((x) => x.label)));
    label.placeholder = nums[0];
    preview.hidden = Boolean(u);
    preview.textContent = nums.length === 1 ? `Leave the number empty to use ${nums[0]}.` : `Adds ${nums.length} stores: ${nums[0]} to ${nums.at(-1)}.`;
  };
  levels(); show();
  building.addEventListener("change", () => { levels(); show(); });
  use.addEventListener("change", () => { levels(); show(); });
  floor.addEventListener("change", show); count.addEventListener("input", show);
  openDialog({ title: u ? `Edit ${u.label}` : "Add stores", body: h("div", { class: "form" }, fld("Building", building), fld("Level", floor), fUse, fCount, fLabel, preview, fStore, fContact, fRent, fld("Size", size), fld("Kind of store", category), fld("Note", note)),
    actions: [{ label: "Cancel" }, { label: u ? "Save" : "Add", kind: "primary", onClick: () => api.act(`${base}/units`, { id: u?.id, building: Number(building.value), floor: floor.value === "all" ? "all" : Number(floor.value), label: fLabel.hidden ? "" : label.value, size: size.value, category: category.value, use: use.value, rent: cents(rent), store: store.value, contact: contact.value, note: note.value, count: Number(count.value) }, true) }] });
}
function offerDialog(api, base, u) {
  const co = input({ maxlength: 40, placeholder: "Company name or ticker", autocapitalize: "characters" }), rent = dollarsIn(u.rent, api.data.rules.maxRent), msg = area({ maxlength: 200, placeholder: "Why they should move in (optional)" });
  openDialog({ title: `Offer ${u.label}`, body: h("div", { class: "form" }, fld("Company", co), fld("Rent a week, in dollars", rent), fld("Message", msg), fine("Its Founder gets a notification and can accept or decline. The first week is paid when they accept.")),
    actions: [{ label: "Cancel" }, { label: "Send offer", kind: "primary", onClick: () => api.act(`${base}/units/${u.id}/offer`, { company: co.value, rent: cents(rent), message: msg.value }, true) }] });
}
function rentDialog(api, base, u) {
  const rent = dollarsIn(u.lease.rent, api.data.rules.maxRent);
  openDialog({ title: `Rent for ${u.label}`, body: h("div", { class: "form" }, fld("New rent a week, in dollars", rent, `Now ${week(u.lease.rent)}.`), fine(`${u.lease.tenant.name} is told now. The new rent starts with the first payment at least ${api.data.rules.noticeDays} days from today.`)),
    actions: [{ label: "Cancel" }, { label: "Change rent", kind: "primary", onClick: () => api.act(`${base}/leases/${u.lease.id}/rent`, { rent: cents(rent) }, true) }] });
}
function endDialog(api, base, u) {
  const l = u.lease, back = unusedRent(l.rent, l.paidUntil), why = input({ maxlength: 200, placeholder: "They see this (optional)" });
  openDialog({ title: `End ${l.tenant.name}'s lease?`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `${u.label} is free again right away.${back ? ` They already paid for this week, so about ${money(back)} goes back to them from the mall's account.` : ""}${l.owed ? ` The ${money(l.owed)} they owe won't be collected.` : ""}` }), fld("Reason", why)),
    actions: [{ label: "Cancel" }, { label: "End lease", kind: "danger", onClick: () => api.act(`${base}/leases/${l.id}/end`, { reason: why.value }, true) }] });
}
function answerDialog(api, base, r) {
  const reply = area({ maxlength: 200, placeholder: "e.g. We'll fix the light tonight" }, r.reply);
  openDialog({ title: `Answer ${r.store}`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: r.body }), fld("Your answer", reply)),
    actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: () => api.act(`${base}/requests/${r.id}`, { status: "working", reply: reply.value }, true) }] });
}
function announceDialog(api, base) {
  const title = input({ maxlength: 60, placeholder: "e.g. Sale day on Saturday" }), body = area({ maxlength: 400, rows: 4 });
  openDialog({ title: "Announcement to your stores", body: h("div", { class: "form" }, fld("Title", title), fld("Message", body)), actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: () => api.act(`${base}/announce`, { title: title.value, body: body.value }, true) }] });
}
function detailsDialog(api, base, m = null) {
  const place = input({ maxlength: 80, placeholder: "e.g. Spawn, north side", value: m?.place || "" }), hours = input({ maxlength: 80, placeholder: "e.g. Every day, 3 PM to 9 PM", value: m?.hours || "" }), about = area({ maxlength: 300 }, m?.about || "");
  const open = pickOf({ yes: "Companies can apply for a store", no: "Not taking applications" }, m && !m.leasing ? "no" : "yes");
  openDialog({ title: "Mall details", body: h("div", { class: "form" }, fld("Where it is", place), fld("Opening hours", hours), fld("About", about), fld("New stores", open)),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => api.act(`${base}/setup`, { place: place.value, hours: hours.value, about: about.value, leasing: open.value === "yes" }, true) }] });
}

// ======================= a company that rents =======================
export function mountMallStores(el, ctx) {
  const cid = Number(ctx.company.id), base = `/api/biz/mall/renting/${cid}`;
  return live(el, ctx, base, (api) => {
    const d = api.data, active = d.leases.filter((l) => l.status === "active"), waiting = d.leases.filter((l) => l.status !== "active"), out = [];
    if (waiting.length) out.push(card("Offers and applications", null, list(waiting.map((l) => row(`${l.label} at ${l.mall.name}`, [l.floor, l.size, week(l.rent), l.message ? `“${l.message}”` : "", l.status === "applied" ? "Waiting for the mall" : ""].filter(Boolean).join(" · "),
      l.status === "applied" ? btn("Take back", () => api.act(`${base}/answer`, { lease: l.id, accept: false })) : btn("Decline", () => api.act(`${base}/answer`, { lease: l.id, accept: false })),
      l.status === "offered" && d.isFounder ? btn("Accept", () => sure(`Rent ${l.label} at ${l.mall.name}?`, `${week(l.rent)}, taken from ${ctx.company.name}'s bank account every week by itself. The first week is paid now. You can move out any time.`, "Accept", () => api.act(`${base}/answer`, { lease: l.id, accept: true }, true), "primary"), "primary") : null)))));
    out.push(card("Mall stores you rent", null, active.length ? list(active.map((l) => h("div", { class: "tm-row col" },
      h("div", { class: "tm-who" }, face(l.mall), h("div", {}, h("b", { text: `${l.label} at ${l.mall.name}` }), h("small", { text: [l.floor, week(l.rent), l.owed ? "" : `next payment ${date(l.nextDue)}`, l.newRent != null ? `${week(l.newRent)} from ${date(l.newRentFrom)}` : "", l.mall.hours].filter(Boolean).join(" · ") }),
        ...l.requests.slice(0, 3).map((r) => h("small", { text: `${r.kind}: ${r.body} (${{ open: "sent", working: "being worked on", done: "done" }[r.status]})${r.reply ? ` · ${r.reply}` : ""}` })))),
      h("div", { class: "tm-btns" }, l.owed ? btn(`Pay ${money(l.owed)} now`, () => api.act(`${base}/pay`, { lease: l.id }), "primary") : null, btn("Ask the mall", () => requestDialog(api, base, l)),
        d.isFounder ? btn("Move out", () => sure(`Move out of ${l.label}?`, "The lease ends now. You don't get back the rest of the week you paid.", "Move out", () => api.act(`${base}/leave`, { lease: l.id }, true))) : null))))
      : empty("You don't rent a store in a mall."),
      d.malls.length ? h("div", {}, h("h3", { class: "biz-h3", text: "Malls with free stores" }), list(d.malls.map((m) => row(m.name, `${plural(m.free, "free store")} · from ${week(m.from)}`, link("See stores", `#/c/${m.id}`))))) : null));
    if (d.posts.length) out.push(card("From your mall", null, list(d.posts.map((p) => row(p.title, `${p.mall} · ${p.body} · ${date(p.at)}`)))));
    return out;
  });
}
function requestDialog(api, base, l) {
  const kind = pickOf(api.data.kinds, "repair"), body = area({ maxlength: 300, placeholder: "What do you need?" });
  openDialog({ title: `Ask ${l.mall.name}`, body: h("div", { class: "form" }, fld("About", kind), fld("Message", body)), actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: () => api.act(`${base}/request`, { lease: l.id, kind: kind.value, body: body.value }, true) }] });
}

// ======================= company page =======================
export async function mountMallDirectory(el, ctx) {
  let d; try { d = await getJson(`/api/biz/mall/${ctx.id}/public`); } catch { return; }
  if (!d.on || (!d.units.length && !d.about && !d.place)) return;
  css();
  const free = d.units.filter((u) => u.free).length;
  const store = (u) => h("div", { class: `mall-tile static ${u.free ? "free" : "taken"}` },
    h("span", { class: "mall-tile-top" }, h("span", { class: "mall-no", text: u.label }), u.free ? chip("For rent", "accent") : null),
    u.free ? h("b", { text: week(u.rent) }) : u.store.id ? h("a", { href: `#/c/${u.store.id}`, text: u.store.name }) : h("b", { text: u.store.name }),
    h("small", { text: u.free ? u.size : u.category }), u.free && d.mine.length ? btn("Apply", () => apply(u), "primary") : null);
  const apply = (u) => {
    const co = select(`mall-f${++ids}`, d.mine.map((c) => [c.id, `${c.name} (${c.ticker})`]), d.mine[0].id), msg = area({ maxlength: 200, placeholder: "What will you sell? (optional)" });
    openDialog({ title: `Rent ${u.label}`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `${d.buildings.find((b) => b.id === u.building)?.name || ""}, ${floorName(u.floor)}. ${u.size}. ${week(u.rent)}, taken from your company's bank account every week by itself. The first week is paid when the mall accepts.` }), fld("With your company", co), fld("Message", msg)),
      actions: [{ label: "Cancel" }, { label: "Apply", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/mall/renting/${co.value}/apply`, { unit: u.id, rent: u.rent, message: msg.value }); ctx.toast?.(r.message); } }] });
  };
  el.append(h("div", { class: "bp-card mall" }, h("h2", {}, "Store directory", free ? chip(`${free} for rent`) : null), d.about ? h("p", { class: "text-2", style: "margin:0", text: d.about }) : null,
    d.place || d.hours ? h("p", { class: "tm-fine", text: [d.place, d.hours].filter(Boolean).join(" · ") }) : null,
    ...d.buildings.map((b) => { const mine = d.units.filter((u) => u.building === b.id); return mine.length ? h("section", { class: "mall-floor" }, h("h3", { class: "mall-bname", text: b.name }),
      ...levelsOf(b).filter((f) => mine.some((u) => u.floor === f)).map((f) => h("div", { class: "mall-floor" }, h("h4", { text: floorName(f) }), h("div", { class: "mall-grid" }, ...mine.filter((u) => u.floor === f).map(store))))) : null; })));
}
