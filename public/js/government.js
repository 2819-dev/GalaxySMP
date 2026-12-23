// The government pages of the Government app (public/gov/app.js has the shell, IDs and companies): agencies and their services, laws and votes, petitions,
// your papers, the budget, and the desk where officials run it all. Rules come from /js/gov-math.js, the file the server uses.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { emblem, votedSticker } from "/gov/art.js";
import { seal, steps, requestPaper, lawPaper, lawName } from "/gov/papers.js";
import { READY_LAWS, ALERT_LEVELS, ALERT_HOURS, SIGN_DAYS, AGENCY_KINDS, KIND_KEYS, POWERS, POWER_KEYS, TITLES, LAW_CATEGORIES, VOTE_DAYS, MIN_VOTES, MAX_LAW_FINE, MAX_LAW_JAIL, MAX_SERVICE_FEE, MAX_SALARY, MAX_FUNDING, MAX_JOB_QUESTIONS } from "/js/gov-math.js";

const API = "/api/government";
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : "");
const cents = (v) => Math.round(Number(String(v || 0).replace(/[$,\s]/g, "")) * 100) || 0;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (bp) => `${(bp / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
const STATUS = { passed: ["On the President's desk", "wait"], vetoed: ["Vetoed", "bad"], pending: ["Under review", "wait"], approved: ["Approved", "good"], valid: ["Valid", "good"], denied: ["Denied", "bad"], expired: ["Expired", "off"], revoked: ["Revoked", "bad"], withdrawn: ["Withdrawn", "off"],
  voting: ["Voting now", "wait"], active: ["In force", "good"], rejected: ["Voted down", "off"], repealed: ["Repealed", "off"], open: ["Open", "wait"], accepted: ["Accepted", "good"], declined: ["Declined", "bad"] };

function timeLeft(d) {
  const min = Math.max(0, Math.round((new Date(d) - Date.now()) / 60_000));
  if (min < 60) return `${plural(Math.max(1, min), "minute")} left`;
  if (min < 2880) return `${plural(Math.round(min / 60), "hour")} left`;
  return `${plural(Math.round(min / 1440), "day")} left`;
}

// ctx: { toast, redraw(), go(page) = opens a page of the app, startInto(el, owner) = the page before there is a government }
export function governmentPage({ toast, redraw, go, startInto }) {
  let gov = null, sub = "home", agencyId = null, agency = null, agencyTab = "", nextTab = "", find = "";

  const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind} btn-sm`, text, onclick });
  const acts = (...kids) => { const k = kids.filter(Boolean); return k.length ? h("div", { class: "sx-extra" }, ...k) : null; };
  const section = (title, ...kids) => h("section", { class: "bk-sec" }, h("h3", { class: "sx-h", text: title }), ...kids);
  const empty = (text) => h("p", { class: "gv-empty", text });
  const small = (...parts) => h("span", { class: "gv-sub", text: parts.filter(Boolean).join(" · ") });
  const badge = (status) => { const [t, c] = STATUS[status] || [status, "off"]; return h("span", { class: `gv-badge gv-${c}`, text: t }); };
  const tile = (a, big) => emblem(a.kind, a.color, big ? 76 : 48);
  const input = (id, attrs = {}) => h("input", { class: "input", id, autocomplete: "off", ...attrs });
  const area = (id, attrs = {}) => h("textarea", { class: "input", id, rows: 3, ...attrs });
  const pick = (id, options, value) => { const s = h("select", { class: "input", id }, ...options.map(([k, l]) => h("option", { value: String(k), text: l }))); if (value !== undefined) s.value = String(value); return s; };
  const dollarsField = (id, value) => input(id, { inputmode: "decimal", placeholder: "$0.00", value: value ? String(value / 100) : null });
  const has = (power) => Boolean(gov?.me?.powers?.includes(power));

  async function load() {
    try { gov = await getJson(API); } catch (e) { gov = { error: e.message || "Couldn't load the government." }; }
    if (agencyId && gov.agencies && !gov.agencies.some((a) => a.id === agencyId)) { location.hash = "#/agencies"; return; }   // it closed
    if (agencyId) await loadAgency();
    redraw();
  }
  async function loadAgency() {
    const id = agencyId;
    try { const a = await getJson(`${API}/agencies/${id}`); if (id === agencyId) agency = a; } catch (e) { if (id === agencyId) { toast?.(e.message); location.hash = "#/agencies"; } }
  }
  async function act(path, body) {
    const r = await postJson(`${API}${path}`, body);
    toast?.(r.message || "Done.");
    await load();
    return r;
  }
  // buttons outside a dialog show the server's answer as a toast when it says no
  const tap = (path, body) => act(path, body).catch((e) => toast?.(e.message));
  const openAgency = (id) => { location.hash = `#/agencies/${id}`; };   // every agency has its own address (open() below)
  const ask = (title, text, label, path, body = {}, kind = "primary") => openDialog({ title, body: h("p", { text }), actions: [{ label: "Cancel" }, { label, kind, onClick: () => act(path, body) }] });
  const form = (title, fields, label, onClick) => openDialog({ title, body: h("div", { class: "bk-form" }, ...fields.filter(Boolean)), actions: [{ label: "Cancel" }, { label, kind: "primary", onClick }] });

  // ---------- the page ----------
  function view(el) {
    if (!gov) { el.append(empty("Loading…")); load(); return; }
    if (gov.error) { el.append(empty(gov.error)); return; }
    if (!gov.government) { startInto(el, gov.owner); return; }
    if (agencyId) { agencyView(el); return; }
    if (!gov.linked) el.append(h("p", { class: "sx-warn", text: "Link your Minecraft account to vote, sign petitions and ask for papers." }));
    ({ home, agencies, laws, petitions })[sub](el);
  }

  function home(el) {
    const g = gov.government, open = gov.laws.filter((l) => l.status === "voting"), court = gov.agencies.find((a) => a.kind === "courts");
    const hub = (label, value, about, page) => h("a", { class: "ghub", href: `#/${page}` }, h("span", { text: label }), h("b", { text: value }), h("small", { text: about }));
    const asks = gov.petitions.filter((p) => p.status === "open").length, active = gov.laws.filter((l) => l.status === "active").length;
    el.append(h("section", { class: "gseal", style: `--cc:${g.color}` }, seal(g.name, 104, g.since),
        h("div", { class: "gv-main" }, h("h2", { class: "gv-title", text: g.name }), g.slogan ? h("p", { class: "gv-text", text: g.slogan }) : null, small(`President ${g.president}`, `since ${fmtDate(g.since)}`))),
      h("div", { class: "ghubs" }, hub("Agencies", String(gov.agencies.length), "Papers, offices and jobs", "agencies"), hub("Laws in force", String(active), open.length ? `${plural(open.length, "vote")} open now` : "No votes right now", "laws"),
        hub("Petitions", String(asks), asks ? "Waiting for signatures" : "Start the first one", "petitions"), hub("Budget", money(g.balance), "See every payment", "budget")),
      h("p", { class: "gv-sub", text: `Sales tax: ${gov.taxes.sales ? pct(gov.taxes.sales) : "none"}. Property tax: ${gov.taxes.propertyOn ? `${moneyExact(gov.taxes.propertyRate)} a block a week, after the first ${gov.taxes.propertyFree.toLocaleString("en-US")} blocks` : "none"}.` }));
    if (open.length) el.append(section("Vote now", h("div", { class: "sx-list" }, ...open.map(lawCard))));
    el.append(section("News and public notices", gov.notices.length ? h("div", { class: "sx-list" }, ...gov.notices.slice(0, 5).map(noticeCard)) : empty("No notices yet.")));
    const branch = (title, about, who, page, label) => h("article", { class: "gv-card gbranch" }, h("b", { text: title }), h("p", { class: "gv-text", text: about }), small(who), h("a", { class: "bk-link", href: `#/${page}`, text: label }));
    el.append(section("The three branches", h("div", { class: "gv-grid" }, branch("Legislative", "The players. They vote on every bill.", `${plural(active, "law")} in force`, "laws", "Bills and laws"),
      branch("Executive", "The President signs or vetoes bills. The agencies carry out the laws.", `President ${g.president}`, "agencies", "All agencies"),
      branch("Judicial", "The courts hear cases and decide what the laws mean.", court ? court.name : "No court is open yet", court ? `agencies/${court.id}` : "agencies", court ? "Open the court" : "All agencies"))));
    el.append(section("The President and the cabinet", h("div", { class: "gv-people" }, person(g.president, "President"), ...gov.officials.map((o) => person(o.name, o.title)))));
    el.append(section("Verify a document", h("p", { class: "sx-desc", text: "Every approved paper has a number. Type it to see whose it is and if it's still valid." }), checkForm()));
  }
  const fact = (label, value, title) => h("div", { title }, h("span", { text: label }), h("b", { text: value }));
  const person = (name, title) => h("div", { class: "gv-person" }, h("b", { text: name }), h("span", { class: "gv-sub", text: title }));
  const noticeCard = (n) => h("article", { class: "gv-card gnotice" }, h("span", { class: "gkick", text: n.level ? ALERT_LEVELS[n.level] : "Public notice" }), h("b", { text: n.title }), h("p", { class: "gv-text", text: n.body }),
    h("div", { class: "gv-foot" }, small(n.agency || gov.government.name, n.by, fmtDate(n.at)), has("petitions") ? h("button", { type: "button", class: "bk-link", text: "Remove", onclick: () => ask("Remove this notice?", n.title, "Remove", "/notices", { id: n.id, remove: true }) }) : null));
  function checkForm() {
    const number = input("gv-doc", { placeholder: "DMV-00012", maxlength: 14, "aria-label": "Paper number" }), out = h("div", { role: "status" });
    const check = async (e) => {
      e.preventDefault();
      if (!number.value.trim()) return;
      try {
        const { document: d } = await getJson(`${API}/documents/${encodeURIComponent(number.value.trim().toUpperCase())}`);
        out.replaceChildren(h("div", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: d.service }), badge(d.status)), small(d.name, d.agency, `issued ${d.issued}`, d.expires ? `valid until ${d.expires}` : "doesn't expire")));
      } catch (err) { out.replaceChildren(empty(err.message)); }
    };
    return h("form", { class: "gv-check", onsubmit: check }, number, h("button", { type: "submit", class: "btn btn-secondary btn-sm", text: "Verify" }), out);
  }

  // ---------- agencies ----------
  const agencyCard = (a) => h("button", { type: "button", class: "gv-agency", onclick: () => openAgency(a.id) }, tile(a),
    h("span", { class: "gv-main" }, h("b", { text: a.name }), h("span", { class: "gv-sub", text: a.description || a.kindName }),
      h("span", { class: "gv-sub" }, h("i", { class: `gv-dot${a.open ? " gv-on" : ""}`, "aria-hidden": "true" }), [a.open ? "Open" : "Closed", a.hours, a.services ? plural(a.services, "service") : ""].filter(Boolean).join(" · "))),
    a.waiting ? h("span", { class: "gv-count", title: "Waiting for an answer", text: String(a.waiting) }) : null);
  function agencies(el) {
    const q = input("gv-find", { type: "search", placeholder: 'Search, like "inspection"', "aria-label": "Find a paper or an agency", value: find, maxlength: 40 }), out = h("div", { class: "sx-view" });
    const paint = () => {
      const want = find.trim().toLowerCase(), hit = (...t) => !want || t.join(" ").toLowerCase().includes(want), by = new Map(gov.agencies.map((a) => [a.id, a]));
      const papers = (gov.papers || []).filter((s) => by.has(s.agencyId) && hit(s.name, s.about, by.get(s.agencyId).name)), list = gov.agencies.filter((a) => hit(a.name, a.description, a.kindName));
      out.replaceChildren(...[papers.length ? section("Papers you can get", h("div", { class: "gv-grid" }, ...papers.map((s) => paperCard(s, by.get(s.agencyId))))) : null,
        list.length ? section("Agencies", h("div", { class: "gv-grid" }, ...list.map(agencyCard))) : null, !papers.length && !list.length ? empty(want ? "Nothing matches. Try another word." : "No agencies are open yet.") : null].filter(Boolean));
    };
    q.addEventListener("input", () => { find = q.value; paint(); }); paint();
    el.append(q, out, acts(has("agencies") ? btn("Open an agency", createDialog) : null));
  }
  // one paper: what it is, its price, and Apply (its team also gets Edit and Remove)
  function paperCard(s, a, tools = null) {
    const asked = gov.requests.some((r) => r.agencyId === a.id && r.service === s.name && r.status === "pending");
    return h("article", { class: "gv-card gpaper" }, h("div", { class: "gv-top" }, h("b", { text: s.name }), h("b", { class: "gv-price", text: s.fee ? money(s.fee) : "Free" })), s.about ? h("p", { class: "gv-text", text: s.about }) : null,
      small(tools ? "" : a.name, s.days ? `valid for ${plural(s.days, "day")}` : "doesn't expire"),
      acts(asked ? badge("pending") : !a.open ? h("span", { class: "gv-badge gv-off", text: "Closed right now" }) : gov.linked ? btn("Apply", () => applyDialog(s), "primary") : null, ...(tools || [])));
  }
  function createDialog() {
    const free = KIND_KEYS.filter((k) => k === "custom" || !gov.agencies.some((a) => a.kind === k));
    const kind = pick("gv-kind", free.map((k) => [k, AGENCY_KINDS[k].name]), free[0]);
    const name = input("gv-name", { maxlength: 40 }), about = input("gv-about", { maxlength: 200 }), color = input("gv-color", { type: "color" });
    const starter = h("input", { type: "checkbox", id: "gv-start", checked: true }), info = h("p", { class: "gv-sub" }), offers = h("label", { class: "gv-checkrow", for: "gv-start" }, starter, h("span", {}));
    const paint = () => {
      const K = AGENCY_KINDS[kind.value];
      name.value = kind.value === "custom" ? "" : K.example; name.placeholder = K.example; about.value = K.about; color.value = K.color;
      info.textContent = K.income ? `Collects by itself: ${K.income}.` : "Collects nothing by itself. It earns from its services, or you fund it from the budget.";
      offers.hidden = !K.services.length;
      offers.querySelector("span").textContent = `Start with: ${K.services.map(([n, , fee]) => `${n} (${fee ? money(fee) : "free"})`).join(", ")}`;
    };
    kind.addEventListener("change", paint); paint();
    form("Open an agency", [field("What does it do?", kind), info, field("Name", name), field("About", about), field("Colour", color), offers], "Open it",
      async () => { const r = await act("/agencies", { kind: kind.value, name: name.value, description: about.value, color: color.value, starter: starter.checked }); openAgency(r.id); });
  }

  // An agency's page. Players see its papers, notices and team; the people who work there get tabs.
  function agencyView(el) {
    el.append(h("div", { class: "sx-extra" }, h("a", { class: "btn btn-secondary btn-sm", href: "#/agencies", text: "← Agencies" })));
    if (!agency) { el.append(empty("Loading…")); return; }
    const a = agency.agency, id = a.id, lead = agency.role === "lead", top = agency.me.powers.includes("agencies"), purse = agency.me.powers.includes("budget");
    el.append(h("section", { class: "bk-hero gagency", style: `--cc:${a.color}` },
      h("div", { class: "gv-head" }, tile(a, true), h("div", { class: "gv-main" }, h("h2", { class: "gv-title", text: a.name }), h("span", { class: "gv-sub" }, h("i", { class: `gv-dot${a.open ? " gv-on" : ""}`, "aria-hidden": "true" }), [a.open ? "Open" : "Closed", a.head ? `Director: ${a.head}` : "No director yet"].join(" · ")))),
      a.description ? h("p", { class: "gv-text", text: a.description }) : null,
      agency.role ? small(a.hours, a.place, a.office ? `office at ${a.office.x}, ${a.office.y}, ${a.office.z}` : "") : a.hours || a.place || a.office ? h("div", { class: "gv-facts" }, a.hours ? fact("Hours", a.hours) : null, a.place ? fact("Where", a.place) : null, a.office ? fact("Office", `${a.office.x}, ${a.office.y}, ${a.office.z}`) : null) : null));
    const wait = agency.requests.filter((r) => r.status === "pending"), done = agency.requests.filter((r) => r.status !== "pending");
    const parts = {
      requests: () => { el.append(section("Waiting for your answer", wait.length ? h("div", { class: "sx-list" }, ...wait.map((r) => requestCard(r, true))) : empty("Nothing is waiting.")));
        if (done.length) el.append(section("Answered in the last 30 days", h("div", { class: "sx-list" }, ...done.map((r) => requestCard(r, true))))); },
      papers: () => el.append(section(agency.role ? "Papers it gives out" : "Papers you can get", agency.services.length ? h("div", { class: "gv-grid" }, ...agency.services.map((s) => paperCard(s, a, lead ? [btn("Edit", () => serviceDialog(id, s)),
        btn("Remove", () => ask(`Remove ${s.name}?`, "Papers that were already approved stay valid.", "Remove", `/agencies/${id}/services`, { id: s.id, remove: true }))] : []))) : empty("None yet."), acts(lead ? btn("Add a paper", () => serviceDialog(id, null)) : null))),
      mine: () => { if (agency.mine.length) el.append(section("What I asked for here", h("div", { class: "sx-list" }, ...agency.mine.map((r) => requestCard(r))))); },
      notices: () => { if (agency.notices.length || lead) el.append(section("Notices", agency.notices.length ? h("div", { class: "sx-list" }, ...agency.notices.map((n) => noticeCard({ ...n, agency: a.name }))) : empty("No notices."), acts(lead ? btn("Post a notice", () => noticeDialog(id)) : null))); },
      jobs: () => { if (agency.jobs.length) el.append(section("Work here", h("div", { class: "gv-grid" }, ...agency.jobs.map((j) => jobCard(j))))); },
      team: () => el.append(section("The team", agency.team.length || a.head ? h("div", { class: "gv-people" }, a.head ? person(a.head, "Director") : null, ...agency.team.filter((t) => t.name !== a.head).map((t) => person(t.name, t.title))) : empty("Nobody works here yet."),
        acts(agency.role === "staff" ? btn("Leave this job", () => ask(`Leave ${a.name}?`, "You stop working here. You can apply again later.", "Leave", `/agencies/${id}/team/remove`, { name: gov.me.name })) : null))),
      staff: () => staffInto(el, a, agency.staff, top),
      money: () => el.append(h("div", { class: "gv-facts gid-plain" }, fact("In its account", money(a.balance), moneyExact(a.balance)), fact("From the budget", a.funding ? `${money(a.funding)} a week` : "Nothing"), a.income ? fact("What it collects", a.keepsIncome ? "It keeps it" : "Goes to the government") : null),
        acts(purse ? btn("Fund it or take money back", () => moneyDialog(a), "primary") : null), section("In and out", agency.money?.length ? h("div", { class: "bk-tx" }, ...agency.money.map((t) => h("div", { class: "bk-txrow" }, h("div", { class: "bk-txmain" }, h("b", { text: t.memo }), h("span", { class: "sx-sub", text: fmtDate(t.at) })),
          h("b", { class: t.cents > 0 ? "sx-up" : "", text: `${t.cents > 0 ? "+" : "−"}${money(Math.abs(t.cents))}` })))) : empty("No money has moved yet."))),
      settings: () => el.append(h("div", { class: "gv-tools" },
        tool(a.open ? "Close for now" : "Open", a.open ? "People can't apply while it's closed" : "Take applications again", () => tap(`/agencies/${id}`, { open: !a.open })),
        tool("Edit details", "Hours, place, colour, about", () => editDialog(a, top)),
        top ? tool("Shut it down", "Its money goes back to the government", () => ask(`Shut down ${a.name}?`, "Waiting applications are refunded, the team is let go, and its money goes back to the government. Papers it issued stay valid.", "Shut it down", `/agencies/${id}/close`, {}, "danger")) : null)),
    };
    if (!agency.role) { for (const k of ["papers", "mine", "jobs", "notices", "team"]) parts[k](); return; }
    const tabs = [["requests", wait.length ? `Requests (${wait.length})` : "Requests"], ["papers", "Papers"], ["team", agency.staff?.applications.length ? `Team (${agency.staff.applications.length})` : "Team"], ...(lead ? [["money", "Money"], ["settings", "Settings"]] : [])], on = tabs.some(([k]) => k === agencyTab) ? agencyTab : "requests";
    el.append(h("div", { class: "gdk-tabs", role: "tablist" }, ...tabs.map(([k, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === on), text: l, onclick: () => { agencyTab = k; redraw(); } }))));
    if (on === "team" && lead) parts.staff(); else parts[on]();
    if (on === "papers") parts.mine();
    if (on === "team") parts.notices();
  }
  // ---------- jobs and the team ----------
  const aDay = (wage) => (wage ? `${money(wage)} a day` : "Not paid");
  function jobCard(j, lead = false) {
    const tag = { pending: ["Under review", "wait"], accepted: ["You're hired", "good"], declined: ["Not this time", "off"] }[j.applied];
    return h("article", { class: "gv-card gpaper" }, h("div", { class: "gv-top" }, h("b", { text: j.title }), h("b", { class: "gv-price", text: aDay(j.wage) })), j.about ? h("p", { class: "gv-text", text: j.about }) : null,
      lead && j.questions.length ? small(`asks: ${j.questions.join(" ")}`) : null,
      acts(lead ? btn("Close this job", () => ask(`Close ${j.title}?`, "People who applied are told no.", "Close it", `/agencies/${agencyId}/jobs`, { id: j.id, close: true }))
        : tag ? h("span", { class: `gv-badge gv-${tag[1]}`, text: tag[0] }) : gov.linked ? btn("Apply for this job", () => jobApply(j, agency.agency.name), "primary") : null));
  }
  // The application form for a job. The front page opens it too, for any agency.
  function jobApply(j, where) {
    const why = area("gv-jwhy", { maxlength: 140, rows: 2 }), answers = j.questions.map((_, i) => input(`gv-ja${i}`, { maxlength: 200 }));
    form(`Apply to be ${j.title}`, [h("p", { class: "gv-sub", text: `${where} · ${aDay(j.wage)}` }), ...j.questions.map((q, i) => field(q, answers[i])), field("Why you?", why, "Optional.")], "Send it",
      () => act(`/jobs/${j.id}/apply`, { message: why.value, answers: answers.map((x) => x.value) }));
  }
  // The Team tab for whoever runs the agency: who applied, who works here and what they're paid, payday, and open jobs
  function staffInto(el, a, s, top) {
    const at = `/agencies/${a.id}`, days = s.payday.total ? Math.floor(a.balance / s.payday.total) : 0, boss = s.people.find((p) => p.name === a.head);
    if (s.applications.length) el.append(section("Applied for a job", h("div", { class: "sx-list" }, ...s.applications.map((p) => h("article", { class: "gv-card" },
      h("div", { class: "gv-top" }, h("b", { text: p.name }), small(`${p.job}, ${aDay(p.wage)}`)), p.message ? h("p", { class: "gv-text", text: p.message }) : null,
      ...p.answers.map((x) => h("p", { class: "gv-text" }, h("span", { class: "gv-sub", text: x.q }), h("br"), x.a)),
      acts(btn("Hire", () => tap(`/applications/${p.id}`, { action: "approve" }), "primary"), btn("Say no", () => { const t = input("gv-no", { maxlength: 200 }); form(`Say no to ${p.name}?`, [field("Message to them", t, "Optional.")], "Say no", () => act(`/applications/${p.id}`, { action: "deny", answer: t.value })); })))))));
    el.append(section("The team", h("div", { class: "sx-list" },
      h("article", { class: "gv-card gstaff" }, h("div", { class: "gv-main" }, h("b", { text: a.head || "No director yet" }), h("span", { class: "gv-sub", text: a.head ? `Director${boss ? ` · ${aDay(boss.wage)}` : ""}` : "Someone has to run it" })),
        top && a.head ? btn("Set pay", () => personDialog(a, boss || { name: a.head, title: "Director", wage: 0 })) : null, top ? btn(a.head ? "Change" : "Pick a director", () => headDialog(a), a.head ? "secondary" : "primary") : null),
      ...s.people.filter((p) => p !== boss).map((p) => h("article", { class: "gv-card gstaff" }, h("div", { class: "gv-main" }, h("b", { text: p.name }), h("span", { class: "gv-sub", text: `${p.title} · ${aDay(p.wage)}` })),
        btn("Change", () => personDialog(a, p)), btn("Let go", () => ask(`Let ${p.name} go?`, `They stop working at ${a.name}.`, "Let go", `${at}/team/remove`, { name: p.name }))))),
      acts(btn("Hire someone", () => personDialog(a), "primary"))));
    el.append(section("Payday", h("div", { class: "gv-facts gid-plain" }, fact("Costs a day", money(s.payday.total)), fact("In its account", money(a.balance), moneyExact(a.balance)), fact("Lasts", s.payday.total ? plural(days, "day") : "–"), fact("Next", s.payday.next ? new Date(s.payday.next).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "Ready")),
      s.payday.total && !days ? h("p", { class: "gv-text", text: "There isn't enough for the next payday. Fund it from the budget, or let it keep what it collects (Money)." }) : null,
      !s.payday.total ? h("p", { class: "gv-text", text: "Nobody is paid yet. Give someone a wage and payday shows up here." }) : acts(btn("Pay everyone now", () => tap(`${at}/payday`, {}), "primary"), btn(s.payday.auto ? "Turn off automatic payday" : "Pay automatically every day", () => tap(`${at}/payday`, { auto: !s.payday.auto })))));
    el.append(section("Open jobs", agency.jobs.length ? h("div", { class: "gv-grid" }, ...agency.jobs.map((j) => jobCard(j, true))) : empty("No open jobs. Post one and players can apply, here and in game."), acts(btn("Post a job", () => jobDialog(a)))));
  }
  function personDialog(a, p = null) {
    const name = input("gv-pname", { placeholder: "Gamertag" }), title = input("gv-ptitle", { maxlength: 24, value: p?.title || "", placeholder: "Clerk" }), wage = dollarsField("gv-pwage", p?.wage);
    form(p ? p.name : "Hire someone", [p ? null : field("Who?", name), field("Title", title), field("Pay a day", wage, "From the agency's account. $0 to $5,000.")], p ? "Save" : "Hire",
      () => act(`/agencies/${a.id}/team`, { name: p ? p.name : name.value, title: title.value, wage: cents(wage.value) }));
  }
  function jobDialog(a) {
    const title = input("gv-jt", { maxlength: 24, placeholder: "Clerk" }), wage = dollarsField("gv-jw"), about = input("gv-jd", { maxlength: 120 }), qs = Array.from({ length: MAX_JOB_QUESTIONS }, (_, i) => input(`gv-jq${i}`, { maxlength: 100, placeholder: i ? "Optional" : "Like: When do you usually play?" }));
    form("Post a job", [field("Title", title), field("Pay a day", wage, "From the agency's account. $0 to $5,000."), field("What they do", about), ...qs.map((q, i) => field(`Question ${i + 1}`, q, i ? "" : "Everyone who applies answers these."))], "Post it",
      () => act(`/agencies/${a.id}/jobs`, { title: title.value, wage: cents(wage.value), description: about.value, questions: qs.map((q) => q.value) }));
  }
  const tool = (title, about, onclick) => h("button", { type: "button", class: "gv-tool", onclick }, h("b", { text: title }), h("span", { class: "gv-sub", text: about }));

  function requestCard(r, team = false) {
    const answer = (action, title, label, hint) => () => { const t = input("gv-ans", { maxlength: 200 }); form(title, [field("Message to them", t, hint)], label, () => act(`/requests/${r.id}`, { action, answer: t.value })); };
    return h("article", { class: "gv-card" },
      h("span", { class: "gkick", text: `Application No. ${String(r.id).padStart(5, "0")}` }),
      h("div", { class: "gv-top" }, h("b", { text: r.service }), badge(r.status)),
      !team && r.status === "pending" ? steps(["Received", "Under review", "Decision"], 1) : null,
      r.number && r.status !== "denied" ? h("span", { class: "gv-number", text: r.number }) : null,
      r.note ? h("p", { class: "gv-text", text: `“${r.note}”` }) : null,
      r.answer ? h("p", { class: "gv-text", text: `Answer: ${r.answer}` }) : null,
      small(team ? `from ${r.name}` : r.agency, r.fee ? `${money(r.fee)} ${r.status === "pending" ? "held until it's answered" : r.status === "denied" || r.status === "withdrawn" ? "refunded" : "paid"}` : "free", `asked ${fmtDate(r.at)}`, r.by ? `answered by ${r.by}` : "", r.status === "approved" && r.expiresAt ? `valid until ${fmtDate(r.expiresAt)}` : ""),
      r.status === "pending" ? acts(...(team
        ? [btn("Approve", answer("approve", `Approve ${r.name}'s ${r.service}?`, "Approve", "Optional."), "primary"), btn("Deny", answer("deny", `Deny ${r.name}'s ${r.service}?`, "Deny", "Tell them why. Their fee is refunded."))]
        : [btn("Withdraw", () => ask("Withdraw it?", "Your fee comes back to your checking.", "Withdraw", `/requests/${r.id}`, { action: "withdraw" }))]))
        : r.number && ["approved", "expired", "revoked"].includes(r.status) ? acts(btn("View the document", () => requestPaper(gov.government, r)), !team || r.status !== "approved" ? null : btn("Revoke", answer("revoke", `Revoke ${r.number}?`, "Revoke", "Tell them why. The fee isn't refunded."))) : null);
  }
  function applyDialog(s) {
    const note = area("gv-note", { maxlength: 300, placeholder: "Anything they should know" });
    const a = gov.agencies.find((x) => x.id === s.agencyId) || agency?.agency, sure = h("input", { type: "checkbox", id: "gv-sure" });
    const line = (k, v) => h("div", {}, h("span", { text: k }), h("b", { text: v }));
    form(`Application for ${s.name}`, [h("p", { class: "gkick", text: `Form ${a?.code || "GOV"}-${s.id} · ${a?.name || "Government"}` }),
      h("div", { class: "ent-bill" }, line("Applicant", gov.me.name || "You"), line("Valid for", s.days ? plural(s.days, "day") : "Doesn't expire"), line("Fee", s.fee ? money(s.fee) : "Free")),
      field("Reason for applying", note, "An officer reads it, then approves or denies it."), h("label", { class: "gv-checkrow", for: "gv-sure" }, sure, h("span", { text: "I certify that everything here is true." })),
      s.fee ? h("p", { class: "gv-sub", text: "The fee is held from your checking. You get it back if they say no." }) : null], "Submit",
    () => { if (!sure.checked) throw new Error("Tick the box to certify it."); return act(`/services/${s.id}/apply`, { note: note.value }); });
  }
  function serviceDialog(id, s) {
    const name = input("gv-sname", { maxlength: 40, value: s?.name, placeholder: "Boat license" }), about = input("gv-sabout", { maxlength: 200, value: s?.about }), fee = dollarsField("gv-sfee", s?.fee), days = input("gv-sdays", { type: "number", min: 0, max: 365, value: String(s?.days || 0) });
    form(s ? `Edit ${s.name}` : "Add a service", [field("Name", name), field("What it is", about), field("Fee", fee, `Up to ${money(MAX_SERVICE_FEE)}. Leave empty if it's free.`), field("Valid for (days)", days, "0 means it doesn't expire.")], "Save",
      () => act(`/agencies/${id}/services`, { id: s?.id, name: name.value, about: about.value, fee: cents(fee.value), days: Number(days.value) || 0 }));
  }
  function editDialog(a, top) {
    const name = input("gv-ename", { maxlength: 40, value: a.name, disabled: !top }), about = input("gv-eabout", { maxlength: 200, value: a.description }), hours = input("gv-ehours", { maxlength: 60, value: a.hours, placeholder: "Every day, 4 to 8 PM" }),
      place = input("gv-eplace", { maxlength: 80, value: a.place, placeholder: "Main Street, next to the bank" }), color = input("gv-ecolor", { type: "color", value: a.color });
    form(`Edit ${a.name}`, [field("Name", name), field("About", about), field("Hours", hours), field("Where it is", place, "Set the exact office spot in game: stand there and use /government."), field("Colour", color)], "Save",
      () => act(`/agencies/${a.id}`, { ...(top ? { name: name.value } : {}), description: about.value, hours: hours.value, place: place.value, color: color.value }));
  }
  function headDialog(a) {
    const name = input("gv-hname", { placeholder: "Gamertag", value: a.head || "" });
    form("Director", [field("Who runs it?", name, "They answer applications, edit services, hire people and post notices. Leave it empty for no director.")], "Save", () => act(`/agencies/${a.id}/head`, { name: name.value }));
  }
  function moneyDialog(a) {
    const what = pick("gv-mact", [["fund", "Give it money now"], ["return", "Take money back"], ["weekly", "Weekly funding"], ...(a.income ? [["keeps", "Who keeps what it collects"]] : [])]);
    const amount = dollarsField("gv-mamt"), keeps = pick("gv-mkeep", [["1", "The agency keeps it"], ["0", "It goes to the government"]], a.keepsIncome ? "1" : "0");
    const amountRow = field("Amount", amount), keepRow = field(a.income || "Income", keeps), hint = h("p", { class: "gv-sub" });
    const paint = () => {
      const k = what.value;
      amountRow.hidden = k === "keeps"; keepRow.hidden = k !== "keeps";
      amount.value = k === "weekly" && a.funding ? String(a.funding / 100) : "";
      hint.textContent = { fund: `The government has ${money(gov.government.balance)}. It shows on the public budget.`, return: `${a.name} has ${money(a.balance)}.`, weekly: `Paid by itself every week from the budget, up to ${money(MAX_FUNDING)}. $0 stops it.`, keeps: "Fees for its own services always go to the agency." }[k];
    };
    what.addEventListener("change", paint); paint();
    form(`${a.name}: money`, [field("What to do", what), amountRow, keepRow, hint], "Do it", () => {
      const k = what.value;
      if (k === "keeps") return act(`/agencies/${a.id}`, { keepsIncome: keeps.value === "1" });
      if (k === "weekly") return act(`/agencies/${a.id}`, { funding: cents(amount.value) });
      return act(`/agencies/${a.id}/money`, { action: k, amount: cents(amount.value) });
    });
  }

  // ---------- laws ----------
  function lawCard(l) {
    const penalty = l.fine || l.jail ? `${[l.fine ? `${money(l.fine)} fine` : "", l.jail ? `${plural(l.jail, "minute")} in jail` : ""].filter(Boolean).join(" and ")}` : "";
    const total = l.yes + l.no, share = total ? Math.round((l.yes / total) * 100) : 0, mayRun = has("laws");
    return h("article", { class: "gv-card" }, h("span", { class: "gkick", text: `${lawName(l)} · ${l.categoryName}` }),
      h("div", { class: "gv-top" }, h("b", { text: l.title }), badge(l.status)),
      l.status === "voting" ? steps(["Introduced", "Vote", "President", "Law"], 1) : l.status === "passed" ? steps(["Introduced", "Passed", "President", "Law"], 2) : null,
      h("p", { class: "gv-text", text: l.body }),
      penalty ? h("p", { class: "gv-penalty", text: `Penalty: ${penalty}` }) : null,
      l.status === "vetoed" ? h("p", { class: "gv-answer", text: `Veto message: ${l.note}` }) : null,
      l.status === "passed" ? h("p", { class: "gv-text", text: `Passed ${l.yes} to ${l.no}. The President can sign${l.vetoProof ? " it, but not veto it: two thirds voted yes" : " or veto it"}. With no answer, it becomes law anyway (${timeLeft(l.signBy)}).` }) : null,
      l.status === "voting" ? h("div", { class: "gv-vote" },
        h("div", { class: "gv-votebar", role: "img", "aria-label": `${l.yes} yes, ${l.no} no` }, h("i", { style: `width:${share}%` })),
        h("div", { class: "gv-foot" }, h("span", { class: "gv-sub", text: `${l.yes} yes · ${l.no} no` }), h("span", { class: "gv-sub", text: timeLeft(l.endsAt) })),
        gov.linked ? h("div", { class: "gv-two" }, vote(l, true), vote(l, false)) : null, l.myVote === null ? null : h("div", { class: "gthanks" }, votedSticker(), h("span", { class: "gv-sub", text: "Thank you for voting. You can change your vote until it ends." }))) : null,
      small(`${l.how === "order" ? "Issued" : "Sponsored"} by ${l.by}`, l.status === "active" ? `in force since ${fmtDate(l.enactedAt)}` : "", l.status === "active" && l.how !== "order" ? (l.signedBy ? `signed by President ${l.signedBy}` : "became law without a signature") : ""),
      acts(btn("Read the full text", () => lawPaper(gov.government, l, penalty ? `Whoever breaks it is subject to a ${penalty}.` : "")), ...(mayRun ? [l.status === "passed" && gov.me.leader ? btn("Sign it", () => ask(`Sign ${l.title}?`, "It becomes law right away.", "Sign it", `/laws/${l.id}`, { action: "sign" }), "primary") : null,
        l.status === "passed" && gov.me.leader && !l.vetoProof ? btn("Veto", () => { const why = input("gv-veto", { maxlength: 200 }); form(`Veto ${l.title}?`, [field("Veto message", why, "Everyone can read why.")], "Veto it", () => act(`/laws/${l.id}`, { action: "veto", note: why.value })); }) : null,
        l.status === "voting" ? btn("Call off the vote", () => ask("Call off the vote?", l.title, "Call it off", `/laws/${l.id}`, { action: "withdraw" })) : null,
        l.status === "active" ? btn("Repeal", () => ask(`Repeal ${l.title}?`, "It stops being a law right away.", "Repeal", `/laws/${l.id}`, { action: "repeal" })) : null] : [])));
  }
  const vote = (l, yes) => h("button", { type: "button", class: `btn btn-${l.myVote === yes ? "primary" : "secondary"}`, "aria-pressed": String(l.myVote === yes), text: `${l.myVote === yes ? "✓ " : ""}${yes ? "Yes" : "No"}`, onclick: () => tap(`/laws/${l.id}/vote`, { yes }) });
  function laws(el) {
    const list = (status) => gov.laws.filter((l) => status.includes(l.status)), voting = list(["voting"]), passed = list(["passed"]), active = list(["active"]), old = list(["rejected", "vetoed", "withdrawn", "repealed"]);
    el.append(h("p", { class: "sx-desc", text: `Players vote on every bill. It passes with more yes than no and at least ${MIN_VOTES} votes. Then the President has ${SIGN_DAYS} days to sign or veto it. Police cite these laws when they write a fine.` }),
      acts(has("laws") ? btn("Introduce a bill", lawDialog, "primary") : null));
    if (passed.length) el.append(section("On the President's desk", h("div", { class: "sx-list" }, ...passed.map(lawCard))));
    if (voting.length) el.append(section("Voting now", h("div", { class: "sx-list" }, ...voting.map(lawCard))));
    el.append(section("In force", ...(active.length ? Object.entries(LAW_CATEGORIES).map(([k, name]) => [name, active.filter((l) => l.category === k)]).filter(([, x]) => x.length)
      .map(([name, x]) => h("div", { class: "sx-list" }, h("h4", { class: "gv-cat", text: name }), ...x.map(lawCard))) : [empty("There are no laws yet.")])));
    if (old.length) el.append(h("details", { class: "bk-how" }, h("summary", { text: `Ended in the last 30 days (${old.length})` }), h("div", { class: "sx-list" }, ...old.map(lawCard))));
  }
  function lawDialog() {
    const have = new Set(gov.laws.filter((l) => ["active", "voting", "passed"].includes(l.status)).map((l) => l.title)), ready = READY_LAWS.filter((l) => !have.has(l.title));
    const from = pick("gv-lfrom", [["", "Write my own"], ...ready.map((l) => [l.key, l.title])], "");
    from.addEventListener("change", () => { const l = ready.find((x) => x.key === from.value); title.value = l?.title || ""; body.value = l?.body || ""; cat.value = l?.category || cat.value; fine.value = l?.fine ? String(l.fine / 100) : ""; jail.value = String(l?.jail || 0); });
    const title = input("gv-ltitle", { maxlength: 60, placeholder: "No racing in town" }), body = area("gv-lbody", { maxlength: 800, rows: 4, placeholder: "Say exactly what is and isn't allowed." }), cat = pick("gv-lcat", Object.entries(LAW_CATEGORIES)),
      fine = dollarsField("gv-lfine"), jail = input("gv-ljail", { type: "number", min: 0, max: MAX_LAW_JAIL, value: "0" }),
      mode = pick("gv-lmode", [...VOTE_DAYS.map((d) => [String(d), `Players vote for ${plural(d, "day")}`]), ...(gov.me.leader ? [["sign", "Executive order: in force now, no vote"]] : [])], "2");
    form("Introduce a bill", [ready.length ? field("Start from a ready law", from, "It fills in the form. Change anything you like.") : null, field("Title", title), field("The law", body), field("About", cat), field("Fine", fine, `Up to ${money(MAX_LAW_FINE)}. Leave empty for no fine.`), field("Jail (minutes)", jail, `Up to ${MAX_LAW_JAIL}.`), field("How it passes", mode)], "Submit",
      () => act("/laws", { title: title.value, body: body.value, category: cat.value, fine: cents(fine.value), jail: Number(jail.value) || 0, mode: mode.value === "sign" ? "sign" : "vote", days: Number(mode.value) || 2 }));
  }

  // ---------- petitions ----------
  function petitionCard(p) {
    const answer = (action) => () => { const t = area("gv-pans", { maxlength: 300 }); form(action === "accept" ? "Accept this petition" : "Decline this petition", [field("Your answer", t, "Everyone can read it.")], action === "accept" ? "Accept" : "Decline", () => act(`/petitions/${p.id}`, { action, answer: t.value })); };
    const open = p.status === "open";
    return h("article", { class: "gv-card" },
      h("div", { class: "gv-top" }, h("b", { text: p.title }), open ? h("span", { class: "gv-badge gv-wait", text: plural(p.signs, "signature") }) : badge(p.status)),
      h("p", { class: "gv-text", text: p.body }), p.answer ? h("p", { class: "gv-answer", text: `${p.answeredBy}: ${p.answer}` }) : null,
      small(`by ${p.by}`, fmtDate(p.at), open ? "" : plural(p.signs, "signature")),
      acts(open && gov.linked && !p.mine ? btn(p.signed ? "✓ Signed (undo)" : "Sign it", () => tap(`/petitions/${p.id}`, { action: p.signed ? "unsign" : "sign" }), p.signed ? "secondary" : "primary") : null,
        open && p.mine ? btn("Close it", () => ask("Close your petition?", "It comes off the list.", "Close it", `/petitions/${p.id}`, { action: "close" })) : null,
        open && has("petitions") ? btn("Accept", answer("accept")) : null, open && has("petitions") ? btn("Decline", answer("decline")) : null,
        gov.canModerate && !p.mine ? btn("Delete (staff)", () => ask("Delete this petition?", "For rule-breaking petitions only.", "Delete", `/petitions/${p.id}`, { action: "remove" })) : null));
  }
  function petitions(el) {
    const open = gov.petitions.filter((p) => p.status === "open"), done = gov.petitions.filter((p) => p.status !== "open"), mine = open.some((p) => p.mine);
    el.append(h("p", { class: "sx-desc", text: "The government answers every petition in public. You can have one open at a time." }),
      acts(gov.linked && !mine ? btn("Start a petition", () => {
        const title = input("gv-ptitle", { maxlength: 60, placeholder: "Build a bridge to the harbor" }), body = area("gv-pbody", { maxlength: 500, rows: 4 });
        form("Start a petition", [field("What do you want?", title), field("Why?", body)], "Start it", () => act("/petitions", { title: title.value, body: body.value }));
      }, "primary") : null),
      open.length ? h("div", { class: "sx-list" }, ...open.map(petitionCard)) : empty("No open petitions."));
    if (done.length) el.append(section("Answered", h("div", { class: "sx-list" }, ...done.map(petitionCard))));
  }

  // ---------- parts of the officials' desk (/gov/desk.js) ----------
  const leader = () => Boolean(gov?.me?.leader);
  // what this official can do, as big buttons
  function toolsInto(el) {
    const tools = [has("laws") ? tool("Introduce a bill", "Players vote on it, then it goes to the President", lawDialog) : null, has("petitions") ? tool("Post a notice", "Everyone sees it in the news", () => noticeDialog(null)) : null,
      has("petitions") ? tool("Send an alert", "On top of every page, for storms, events or danger", () => noticeDialog(null, true)) : null,
      has("budget") ? tool("Spend the budget", "Pay people and fund town projects", () => go("budget")) : null, has("taxes") ? tool("Set the taxes", "Sales tax and property tax", taxDialog) : null,
      has("agencies") ? tool("Open an agency", "DMV, police, courts, schools, anything", createDialog) : null, leader() ? tool("Appoint an official", "Give someone a title, powers and a salary", () => officialDialog(null)) : null].filter(Boolean);
    if (tools.length) el.append(section("Do something", h("div", { class: "gv-tools" }, ...tools)));
  }
  // every agency this person works for, with how it's doing when `stats` (GET /overview) is there
  function agenciesInto(el, stats) {
    const mine = gov.agencies.filter((a) => a.role), by = new Map((stats || []).map((x) => [x.id, x]));
    const wait = (hours) => (hours == null ? "–" : hours < 1 ? "under an hour" : hours < 48 ? plural(Math.round(hours), "hour") : plural(Math.round(hours / 24), "day"));
    if (has("agencies")) el.append(acts(btn("Open an agency", createDialog, "primary")));
    if (!mine.length) { el.append(empty("No agencies yet.")); return; }
    el.append(h("div", { class: "sx-list" }, ...[...mine].sort((a, b) => (b.waiting || 0) - (a.waiting || 0)).map((a) => {
      const x = by.get(a.id), missing = x ? [!x.head && "a director", !x.staff && "a team"].filter(Boolean) : [];
      return h("article", { class: "gv-card" }, h("div", { class: "gv-head" }, tile(a), h("div", { class: "gv-main" }, h("b", { text: a.name }), h("span", { class: "gv-sub" }, h("i", { class: `gv-dot${a.open ? " gv-on" : ""}`, "aria-hidden": "true" }), [a.open ? "Open" : "Closed", a.head ? `Director: ${a.head}` : "No director"].join(" · "))),
          a.waiting ? h("span", { class: "gv-count", title: "Waiting for an answer", text: String(a.waiting) }) : null),
        x ? h("div", { class: "gv-facts" }, fact("In its account", money(x.balance), moneyExact(x.balance)), fact("Came in, 30 days", money(x.income)), fact("Answered, 30 days", String(x.answered)), fact("Usual wait", wait(x.hours)), fact("Team", plural(x.staff, "person", "people")),
          x.oldest ? fact("Longest waiting", `since ${fmtDate(x.oldest)}`) : null) : null,
        missing.length ? h("p", { class: "gv-sub", text: `Still needs ${missing.join(" and ")}.` }) : null,
        acts(btn("Open", () => openAgency(a.id), "primary"), missing.includes("a director") && has("agencies") ? btn("Pick a director", () => headDialog(a)) : null, a.role === "lead" ? btn("Hire and pay people", () => { nextTab = "team"; openAgency(a.id); }) : null));
    })));
  }
  function officialsInto(el) {
    if (leader()) el.append(acts(btn("Appoint an official", () => officialDialog(null), "primary")));
    el.append(h("div", { class: "sx-list" }, h("article", { class: "gv-card" }, h("div", { class: "gv-top" }, h("b", { text: gov.government.president }), h("span", { class: "gv-badge gv-good", text: "President" })), h("p", { class: "gv-text", text: "Can do everything." })),
      ...gov.officials.map((o) => h("article", { class: "gv-card" },
        h("div", { class: "gv-top" }, h("b", { text: o.name }), h("span", { class: "gv-badge gv-off", text: o.title })), o.powers.length ? h("ul", { class: "gco-list" }, ...o.powers.map((k) => h("li", { text: POWERS[k] }))) : h("p", { class: "gv-text", text: "No powers, just the title." }),
        small(o.salary ? `${money(o.salary)} a week` : "Not paid", `since ${fmtDate(o.since)}`),
        leader() ? acts(btn("Edit", () => officialDialog(o)), btn("Remove", () => ask(`Remove ${o.name}?`, `They stop being ${o.title}.`, "Remove", "/officials", { name: o.name, remove: true }))) : null))));
  }
  function officialDialog(o) {
    const name = input("gv-oname", { placeholder: "Gamertag", value: o?.name, disabled: Boolean(o) }), title = input("gv-otitle", { maxlength: 32, value: o?.title, list: "gv-titles", placeholder: "Vice President" }), salary = dollarsField("gv-osal", o?.salary);
    const boxes = POWER_KEYS.map((k) => h("label", { class: "gv-checkrow", for: `gv-pw-${k}` }, h("input", { type: "checkbox", id: `gv-pw-${k}`, value: k, checked: Boolean(o?.powers.includes(k)) }), h("span", { text: POWERS[k] })));
    form(o ? `Edit ${o.name}` : "Appoint an official", [field("Player", name), field("Title", title), h("datalist", { id: "gv-titles" }, ...TITLES.map((t) => h("option", { value: t }))), h("fieldset", { class: "gv-set" }, h("legend", { text: "What they can do" }), ...boxes),
      field("Salary a week", salary, `Paid from the budget, up to ${money(MAX_SALARY)}. Leave empty for none.`)], "Save",
      () => act("/officials", { name: name.value, title: title.value, salary: cents(salary.value), powers: boxes.map((b) => b.querySelector("input")).filter((i) => i.checked).map((i) => i.value) }));
  }
  function noticeDialog(agencyFor, alert = false) {
    if (alert) {
      const level = pick("gv-alevel", Object.entries(ALERT_LEVELS), "warning"), hours = pick("gv-ahours", ALERT_HOURS.map((n) => [n, n < 24 ? plural(n, "hour") : plural(n / 24, "day")]), 24), t = input("gv-atitle", { maxlength: 60, placeholder: "The main bridge is closed" }), b = area("gv-abody", { maxlength: 500, rows: 3 });
      form("Send an alert", [field("How serious is it?", level), field("Title", t), field("What should people do?", b), field("Show it for", hours, "You can take it down earlier under News and public notices.")], "Send it", () => act("/notices", { title: t.value, body: b.value, level: level.value, hours: Number(hours.value) }));
      return;
    }
    const title = input("gv-ntitle", { maxlength: 60 }), body = area("gv-nbody", { maxlength: 500, rows: 4 });
    form("Post a notice", [field("Title", title), field("Notice", body)], "Post it", () => act("/notices", { title: title.value, body: body.value, agency: agencyFor || undefined }));
  }
  function taxDialog() {
    const t = gov.taxes, sales = input("gv-tsales", { type: "number", min: 0, max: t.salesMax / 100, step: 0.5, value: String(t.sales / 100) }), rate = input("gv-tprop", { type: "number", min: 0, max: t.propertyMax / 100, step: 0.01, value: String(t.propertyRate / 100) });
    form("Taxes", [field("Sales tax (%)", sales, `0 to ${t.salesMax / 100}%. Taken from every sale a company makes.`), field("Property tax ($ a block a week)", rate, `Usually ${moneyExact(t.propertyDefault)}. The first ${t.propertyFree.toLocaleString("en-US")} blocks are free.${t.propertyOn ? "" : " Property tax is switched off in the Control Panel right now."}`)], "Save",
      () => act("/taxes", { sales: Math.round(Number(sales.value) * 100), propertyRate: Math.round(Number(rate.value) * 100) }));
  }

  const ready = () => Boolean(gov?.government);
  return {
    view, reset() { gov = null; agencyId = null; agency = null; }, open(k, id = "") {
      const next = k === "agencies" ? Number(id) || null : null;
      if (next !== agencyId) { agency = null; agencyTab = nextTab; nextTab = ""; agencyId = next; if (next) loadAgency().then(redraw); }
      sub = k;
    }, load, data: () => gov,
    // parts other pages of the app show: what I asked the agencies for (My ID), and the officials' tools (Desk)
    papersInto(el) { if (ready()) el.append(section("Papers I asked for", ...(gov.requests.length ? [h("div", { class: "sx-list" }, ...gov.requests.map((r) => requestCard(r)))] : [empty("None yet. The agencies offer papers like permits and inspections."), acts(btn("See the agencies", () => go("agencies")))]))); },
toolsInto, agenciesInto, officialsInto, has, leader, emblem: tile, lawDialog, noticeDialog, officialDialog,
  };
}
