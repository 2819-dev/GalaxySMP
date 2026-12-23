// The front page: the capitol, a search over everything the government does, the most used services, what I have to do,
// my ID and license, the news and government jobs. It's full before there's a government too.
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { startCompany } from "/js/company-form.js";
import { date, section, empty, btn } from "/gov/me.js";
import { glyph, emblem } from "/gov/art.js";
import { lawName } from "/gov/papers.js";

const NEWS = { notice: ["notice", "Public notice"], order: ["courts", "Executive order"], law: ["courts", "New law"], veto: ["courts", "Vetoed"], bill: ["vote", "New bill"], petition: ["petition", "Petition answered"], agency: ["custom", "New agency"], company: ["company", "New company"] };

export function homePage({ toast, redraw, gov, mine, access }) {
  let d = null, q = "", busy = false;
  const load = async () => { if (busy) return; busy = true; try { d = await getJson("/api/government/home"); } catch { d = { news: [], jobs: [], taxes: [], counts: {} }; } busy = false; redraw(); };
  const steps = (title, about, list, link) => () => openDialog({ title, body: h("div", { class: "form" }, h("p", { class: "gv-text", text: about }), h("ol", { class: "ghow" }, ...list.map((t) => h("li", { text: t })))), actions: [{ label: "Close", kind: link ? "secondary" : "primary" }, ...(link ? [{ label: link[0], kind: "primary", onClick: () => { location.hash = link[1]; } }] : [])] });
  const goto = (hash) => () => { location.hash = hash; };
  const works = () => gov.data()?.agencies?.find((a) => a.kind === "works");
  // what people come here for. [icon, name, what it is, words to find it by, what a tap does, needs a government]
  const services = () => [
    ["id", "Get an ID", "Your GalaxySMP ID card", "identification card dmv", steps("Get an ID", "You need an ID to drive, start a company or get a loan. It costs $25.", ["Go to the DMV in game.", "Talk to the clerk at the desk and pick Get an ID.", "It shows here within a minute or two."])],
    ["dmv", "Get a driver's license", "Pass Driving School first", "car drive license dmv school test", steps("Get a driver's license", "You need one to drive a car.", ["Get an ID at the DMV.", "Pass Driving School in game: use /school.", "Go back to the DMV and ask for your license."])],
    ["company", "Start a company", "Sole proprietorship, LLC or corporation", "business llc corporation register form shop", () => startCompany({ toast, after: async () => { location.hash = "#/companies"; } })],
    ["tax", "File taxes and reports", "For your companies, already filled in", "tax return income report file due", goto("#/companies")],
    ["fine", "Pay or contest a fine", "Tickets from the police", "ticket citation police court contest fine", steps("Pay or contest a fine", "Your open fines are listed on this page.", ["Use /police in game.", "Pick the fine.", "Pay it, or contest it and a judge decides."])],
    ["permit", "Get a permit", "Inspections, permits and certificates", "permit inspection certificate paper apply license", goto("#/agencies"), true],
    ["vote", "Vote on bills", "Every player has a vote", "vote bill law ballot", goto("#/laws"), true],
    ["petition", "Start a petition", "Ask the government for something", "petition ask signature idea", goto("#/petitions"), true],
    ["job", "Find a government job", "Work for an agency", "job work hire career officer", goto("#/agencies"), true],
    ["report", "Report a problem", "Broken roads and missing lights", "report broken road light repair works", () => { location.hash = works() ? `#/agencies/${works().id}` : "#/agencies"; }, true],
    ["verify", "Verify a document", "Check that a paper is real", "verify check document number real", goto("#/government"), true],
    ["search", "Look up a company", "See who runs it and if it's in good standing", "company registry search founder owner", goto("#/companies")],
  ].filter((s) => !s[5] || gov.data()?.government);

  // everything that fits what was typed: services, papers, agencies, laws
  function results(want) {
    const g = gov.data() || {}, hit = (...t) => want.toLowerCase().split(/\s+/).every((w) => t.join(" ").toLowerCase().includes(w)), out = [];
    for (const [ic, name, about, words, go] of services()) if (hit(name, about, words)) out.push([glyph(ic, 22), name, about, go]);
    for (const s of g.papers || []) { const a = g.agencies.find((x) => x.id === s.agencyId); if (a && hit(s.name, s.about, a.name)) out.push([glyph("permit", 22), s.name, `${a.name} · ${s.fee ? money(s.fee) : "free"}`, goto(`#/agencies/${a.id}`)]); }
    for (const a of g.agencies || []) if (hit(a.name, a.description, a.kindName)) out.push([emblem(a.kind, a.color, 28), a.name, a.description, goto(`#/agencies/${a.id}`)]);
    for (const l of (g.laws || []).filter((x) => ["active", "voting", "passed"].includes(x.status))) if (hit(l.title, l.body, lawName(l))) out.push([glyph("courts", 22), l.title, lawName(l), goto("#/laws")]);
    return out.slice(0, 8);
  }
  function searchBox() {
    const input = h("input", { class: "input", type: "search", id: "gh-q", placeholder: "What do you need?", "aria-label": "Search the government", value: q, maxlength: 40, autocomplete: "off" }), list = h("div", { class: "ghits", role: "status", hidden: true });
    const paint = () => {
      const found = q.trim() ? results(q.trim()) : [];
      list.hidden = !q.trim();
      list.replaceChildren(...(found.length ? found.map(([ic, name, about, go]) => h("button", { type: "button", class: "ghit", onclick: () => { q = ""; go(); redraw(); } }, ic, h("span", { class: "gv-main" }, h("b", { text: name }), h("span", { class: "gv-sub", text: about })))) : [h("p", { class: "gv-sub", text: "Nothing matches. Try another word, like license or permit." })]));
    };
    input.addEventListener("input", () => { q = input.value; paint(); }); paint();
    return h("form", { class: "ghero-find", role: "search", onsubmit: (e) => { e.preventDefault(); list.querySelector("button")?.click(); } }, h("div", {}, input, h("button", { type: "submit", class: "btn btn-primary", "aria-label": "Search" }, glyph("search", 20))), list);
  }

  function hero() {
    const g = gov.data(), G = g?.government, name = mine.name(), c = d?.counts || {};
    return h("section", { class: "ghero" }, h("div", { class: "ghero-in" }, h("p", { class: "ghero-hi", text: name ? `Welcome, ${name}` : "Welcome" }), h("h1", { text: G?.name || "Galaxy Government" }), h("p", { class: "ghero-sub", text: G?.slogan || "Government services for every player, in one place." }),
      searchBox(), !G && g?.owner ? h("a", { class: "btn ghero-start", href: "#/government", text: "Start the government" }) : null,
      h("dl", { class: "ghero-nums" }, ...[[G ? "President" : "", G?.president], ["IDs issued", c.ids || null], ["Companies", c.companies || null], [G ? "Laws" : "", g?.laws?.filter((l) => l.status === "active").length], [G ? "Budget" : "", G ? money(G.balance) : null]].filter(([k, v]) => k && v !== undefined && v !== null).map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: String(v) }))))));
  }

  function taxDue() {
    if (!d?.taxes.length) return null;
    const sum = d.taxes.reduce((n, t) => n + t.cents, 0);
    return section(`Property tax to pay (${moneyExact(sum)})`, h("div", { class: "sx-list" }, ...d.taxes.map((t) => h("article", { class: "gv-card gfine" }, h("span", { class: "gkick", text: `Property tax bill No. ${t.id}` }),
      h("div", { class: "gv-top" }, h("b", { text: `${t.area.toLocaleString("en-US")} taxed blocks` }), h("b", { class: "gv-price", text: moneyExact(t.cents) })), h("span", { class: "gv-sub", text: `${t.late ? "Late, was due" : "Due"} ${date(t.due)}` }),
      h("div", { class: "sx-extra" }, btn("Pay it", async () => { try { toast((await postJson(`/api/bank/taxes/${t.id}/pay`, {})).message); } catch (e) { toast(e.message); } await load(); }, "primary"))))));
  }
  const tile = ([ic, name, about, , go]) => h("button", { type: "button", class: "gsvc", onclick: go }, h("span", { class: "gsvc-ic" }, glyph(ic, 26)), h("b", { text: name }), h("span", { class: "gv-sub", text: about }));
  const story = (n) => { const [ic, kind] = NEWS[n.kind] || NEWS.notice, href = { agency: `#/agencies/${n.ref}`, order: "#/laws", law: "#/laws", bill: "#/laws", veto: "#/laws", petition: "#/petitions" }[n.kind];
    return h(href ? "a" : "article", { class: "gnews", ...(href ? { href } : {}) }, h("span", { class: "gnews-ic" }, glyph(ic, 22)), h("span", { class: "gv-main" }, h("span", { class: "gkick", text: `${kind} · ${date(n.at)}` }), h("b", { text: n.title }), n.text ? h("span", { class: "gnews-txt", text: n.text }) : null, n.by && n.kind !== "agency" ? h("span", { class: "gv-sub", text: n.kind === "company" ? `Founder: ${n.by}` : n.by }) : null)); };
  function view(el) {
    if (!d) load();
    mine.todoInto(el);
    mine.cardsInto(el);
    el.append(taxDue(), section("Popular services", h("div", { class: "gsvcs" }, ...services().map(tile))));
    if (d && (d.news.length || d.jobs.length)) {
      const news = section("Latest from the government", d.news.length ? h("div", { class: "gnewsl" }, ...d.news.map(story)) : empty("No news yet."));
      const jobs = d.jobs.length ? section("Government jobs", h("div", { class: "sx-list" }, ...d.jobs.map((j) => h("a", { class: "gjob", href: `#/agencies/${j.agencyId}` }, h("span", { class: "gv-main" }, h("b", { text: j.title }), h("span", { class: "gv-sub", text: j.agency })), h("b", { class: "gv-price", text: j.wage ? `${money(j.wage)} a day` : "Not paid" }))))) : null;
      el.append(jobs ? h("div", { class: "gtwo" }, news, jobs) : news);
    }
    mine.recordsInto(el);
  }
  return { view, hero, services, reset() { d = null; } };
}
