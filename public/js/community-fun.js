// Player events (tickets paid by card), sports leagues and fishing tournaments (tabs of Community > #Events), and
// clubs (a tab of Community > #Town Chat). All player text goes in with textContent, never as HTML.
import { h, openDialog, postJson, getJson, field, select } from "/js/dialog.js";
import { iconEl } from "/js/site.js";
import { faceSvg } from "/js/face.js";

const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const when = (d) => new Date(d).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const timeOnly = (d) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const cents = (v) => Math.round(Number(String(v || "0").replace(/[$,\s]/g, "")) * 100);
function until(d) {
  const s = (new Date(d) - Date.now()) / 1000;
  if (s <= 0) return "now";
  if (s < 3600) return `in ${Math.ceil(s / 60)} min`;
  if (s < 86400) return `in ${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  const days = Math.round(s / 86400);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
function face(name, head, size = 24) {
  const img = h("img", { class: "tw-face", alt: "", width: size, height: size, src: head || faceSvg(name) });
  img.onerror = () => { img.onerror = null; img.src = faceSvg(name); };
  return img;
}
const empty = (text) => h("div", { class: "panel empty", text });
const btn = (label, kind, onclick, icon) => h("button", { class: `btn btn-${kind} btn-sm`, type: "button", onclick }, icon ? iconEl(icon) : null, label);
const confirm = (title, text, label, run, kind = "danger") => openDialog({ title, body: h("p", { class: "text-2", style: "margin:0", text }), actions: [{ label: "Cancel" }, { label, kind, onClick: run }] });

// Tabs inside a channel: [{ key, label, icon, render(el, helpers) }]. `hashFor(key)` is the address of each tab.
// Each tab gets its own timer and clean-up, stopped when another tab opens.
export function mountTabs(p, helpers, tabs, { current, hashFor }) {
  const bar = h("div", { class: "fr-tabs", role: "tablist" });
  const body = h("div");
  let shown = null;
  let timer = null;
  let cleanup = null;
  const stop = () => { clearInterval(timer); timer = null; cleanup?.(); cleanup = null; };
  const sub = { ...helpers, setTimer: (t) => { clearInterval(timer); timer = t; helpers.setTimer?.(t); }, setCleanup: (fn) => { cleanup = fn; helpers.setCleanup?.(() => stop()); } };
  const show = (key, push = false) => {
    if (shown === key) return;
    shown = key;
    stop();
    bar.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === key)));
    body.replaceChildren();
    if (push) history.replaceState(history.state, "", hashFor(key));
    tabs.find((t) => t.key === key)?.render(body, sub);
  };
  for (const t of tabs) bar.append(h("button", { class: "fr-tab", type: "button", role: "tab", "data-tab": t.key, onclick: () => show(t.key, true) }, iconEl(t.icon), t.label));
  p.append(h("div", { class: "cp-wrap fn-tabs-wrap" }, bar), body);
  show(tabs.some((t) => t.key === current) ? current : tabs[0].key);
}

// =====================================================================
// Player events
// =====================================================================
export function renderPlayerEvents(p, { toast, setTimer }) {
  const wrap = h("div", { class: "cp-wrap stack", style: "gap:12px" });
  const list = h("div", { class: "stack", style: "gap:10px" });
  const pastBox = h("div", { class: "stack", style: "gap:6px" });
  const head = h("section", { class: "panel cx-intro" });
  p.append(wrap);
  wrap.append(head, list, h("details", { class: "cx-past" }, h("summary", { text: "Past events" }), pastBox));
  let d = null;
  const focus = Number((location.hash.match(/^#events\/player\/(\d+)/) || [])[1]) || null;

  async function load() {
    try { d = await getJson("/api/player-events"); } catch (e) { list.replaceChildren(empty(e.message)); return; }
    head.replaceChildren(
      h("p", { class: "text-2", style: "margin:0", text: "Concerts, parties, shows and meetups hosted by players and their businesses. Tickets are paid by card, and the host gets the money when the event starts. If it's cancelled, you get it back." }),
      h("div", { class: "cx-row" }, d.me.linked ? btn("Host an event", "primary", () => eventDialog(null), "music") : h("p", { class: "text-3 small", style: "margin:0", text: "Type /link in game to host events or get tickets." })));
    const hosting = d.events.filter((e) => e.mine);
    const going = d.events.filter((e) => !e.mine && e.ticket);
    const rest = d.events.filter((e) => !e.mine && !e.ticket && e.status === "scheduled");
    const block = (title, rows) => (rows.length ? [h("h2", { class: "cx-h", text: title }), ...rows.map(card)] : []);
    const all = [...block("You're hosting", hosting), ...block("Your tickets", going), ...block("Coming up", rest)];
    list.replaceChildren(...(all.length ? all : [empty("No player events coming up. Host the first one!")]));
    pastBox.replaceChildren(...(d.past.length ? d.past.map((e) => h("div", { class: "cx-past-row" }, h("b", { text: e.title }), h("span", { class: "text-3", text: ` · ${e.kindName} by ${e.host} · ${new Date(e.startsAt).toLocaleDateString()} · ${e.sold} went` }))) : [h("p", { class: "text-3 small", text: "None yet." })]));
    if (focus) list.querySelector(`[data-ev="${focus}"]`)?.scrollIntoView({ block: "center" });
  }

  function card(e) {
    const start = new Date(e.startsAt);
    const status = e.status === "cancelled" ? h("span", { class: "sg-status declined", text: "Cancelled" })
      : e.live ? h("span", { class: "sg-status done", text: "Happening now" })
        : e.soldOut ? h("span", { class: "sg-status open", text: "Sold out" }) : null;
    const actions = h("div", { class: "ev-actions" });
    if (e.status === "scheduled" && !e.over) {
      if (e.ticket) actions.append(h("span", { class: "fn-ticket" }, iconEl("check"), `Ticket ${e.ticket.code}${e.ticket.checkedIn ? " · checked in" : ""}`));
      else if (!e.mine && !e.soldOut && d.me.linked) actions.append(btn(e.price ? `Get a ticket · ${money(e.price)}` : "Get a free ticket", "primary", () => buyDialog(e), "card"));
      if (e.canManage) actions.append(btn("Guests", "ghost", () => guestsDialog(e), "users"), btn("Edit", "ghost", () => eventDialog(e)),
        new Date(e.startsAt) > new Date() ? btn("Cancel", "ghost", () => cancelDialog(e)) : null);
    }
    return h("article", { class: "panel ev-cal", "data-ev": e.id },
      h("div", { class: "ev-date", "aria-hidden": "true" }, h("span", { class: "ev-mon", text: start.toLocaleDateString([], { month: "short" }) }), h("span", { class: "ev-day", text: String(start.getDate()) })),
      h("div", { class: "ev-info" },
        h("div", { class: "ev-kind" }, e.kindName, status ? " " : null, status),
        h("h3", { class: "sg-title", text: e.title }),
        h("p", { class: "ev-when" }, `${when(e.startsAt)} – ${timeOnly(e.endsAt)}`, h("span", { class: "ev-until", text: e.live || e.over ? "" : ` · ${until(e.startsAt)}` })),
        h("p", { class: "fn-host" }, face(e.host.name, e.host.head, 20), e.company ? `${e.company.name} (by ${e.host.name})` : `Hosted by ${e.host.name}`),
        e.place ? h("p", { class: "ev-where" }, iconEl("pin"), e.place, e.hasSpot ? " · teleport from /events in game" : "") : null,
        e.about ? h("p", { class: "sg-text", text: e.about }) : null,
        e.cancelNote ? h("p", { class: "text-3 small", text: `Why: ${e.cancelNote}` }) : null,
        h("p", { class: "text-3 small", style: "margin:0", text: `${e.price ? `${money(e.price)} a ticket` : "Free"} · ${e.sold}${e.capacity ? ` of ${e.capacity}` : ""} ticket${e.sold === 1 ? "" : "s"} taken` }),
        h("div", { class: "ev-foot" }, actions)));
  }

  function buyDialog(e) {
    const cards = d.me.cards;
    if (e.price && !cards.length) {
      openDialog({ title: "You need a card", body: h("p", { class: "text-2", style: "margin:0", text: "Tickets are paid by card. Get a debit or credit card in #Bank, then come back." }),
        actions: [{ label: "Close" }, { label: "Open #Bank", kind: "primary", onClick: () => { location.hash = "#bank"; } }] });
      return;
    }
    const pick = e.price ? select("pe-card", cards.map((c) => [c.id, `${c.label} ••${c.last4}${c.frozen ? " (frozen)" : ` · ${money(c.available)} available`}`]), cards[0]?.id) : null;
    openDialog({
      title: e.price ? `Ticket to ${e.title}` : `Free ticket: ${e.title}`,
      body: h("div", { class: "form" },
        h("p", { class: "text-2", style: "margin:0", text: `${when(e.startsAt)}${e.place ? ` · ${e.place}` : ""}. One ticket per person.` }),
        pick ? field("Pay with", pick, `${money(e.price)} goes to the host when the event starts. If it's cancelled before then, it comes back to your checking.`) : null),
      actions: [{ label: "Cancel" }, { label: e.price ? `Pay ${money(e.price)}` : "Get ticket", kind: "primary", onClick: async () => {
        const r = await postJson("/api/player-events", { action: "buy", id: e.id, card: pick ? Number(pick.value) : null });
        toast(r.message); load();
      } }],
    });
  }

  function eventDialog(e) {
    const title = h("input", { class: "input", id: "pe-title", maxlength: 70, value: e?.title || "", placeholder: "e.g. Midnight Concert at the Plaza" });
    const kind = select("pe-kind", Object.entries(d.kinds), e?.kind || "concert");
    const start = h("input", { class: "input", id: "pe-start", type: "datetime-local", value: e ? toLocalInput(e.startsAt) : "", disabled: Boolean(e?.live) });
    const end = h("input", { class: "input", id: "pe-end", type: "datetime-local", value: e ? toLocalInput(e.endsAt) : "" });
    const place = h("input", { class: "input", id: "pe-place", maxlength: 80, value: e?.place || "", placeholder: "e.g. Galaxy Arena, Maple Harbor" });
    const price = h("input", { class: "input", id: "pe-price", inputmode: "decimal", value: e ? String(e.price / 100) : "0", disabled: Boolean(e?.sold), placeholder: "0 = free" });
    const cap = h("input", { class: "input", id: "pe-cap", type: "number", min: 0, max: d.limits.capacity, value: String(e?.capacity ?? 0) });
    const about = h("textarea", { class: "input", id: "pe-about", rows: 4, maxlength: 1000, placeholder: "What's happening, who's playing, what to bring" });
    about.value = e?.about || "";
    const company = !e && d.me.companies.length ? select("pe-co", [["", "Me"], ...d.me.companies.map((c) => [c.id, c.name])], "") : null;
    const tell = !e && d.me.staff ? h("input", { type: "checkbox", id: "pe-tell" }) : null;
    openDialog({
      title: e ? "Edit event" : "Host an event",
      body: h("div", { class: "form" }, field("Name", title), field("Type", kind),
        h("div", { class: "cx-2col" }, field("Starts", start, "In your time zone."), field("Ends", end)),
        field("Where", place, "Then stand at the venue in game and open /events > your event > Set venue here, so ticket holders can teleport."),
        h("div", { class: "cx-2col" }, field("Ticket price ($)", price, e?.sold ? "Tickets are sold, so the price is fixed." : "0 for a free event."), field("Capacity", cap, "0 = no limit.")),
        company ? field("Host as", company, "Ticket money goes to the business account (it needs a bank).") : null,
        field("Details", about),
        tell ? h("label", { class: "check" }, tell, "Tell everyone about it (staff)") : null),
      actions: [{ label: "Cancel" }, { label: e ? "Save" : "Put it on the calendar", kind: "primary", onClick: async () => {
        if (!start.value || !end.value) throw new Error("Choose when it starts and ends.");
        const r = await postJson("/api/player-events", { action: e ? "edit" : "create", id: e?.id, title: title.value, kind: kind.value, place: place.value, about: about.value,
          startsAt: new Date(start.value).toISOString(), endsAt: new Date(end.value).toISOString(), price: cents(price.value), capacity: Number(cap.value) || 0,
          company: company?.value ? Number(company.value) : null, notify: tell?.checked });
        toast(r.message); load();
      } }],
    });
    if (!e) {
      start.addEventListener("change", () => { if (start.value && !end.value) end.value = toLocalInput(new Date(new Date(start.value).getTime() + 2 * 3600e3)); });
    }
  }

  function cancelDialog(e) {
    const note = h("input", { class: "input", id: "pe-note", maxlength: 200, placeholder: "Optional: why" });
    openDialog({ title: `Cancel ${e.title}?`, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: e.sold ? `All ${e.sold} ticket holders get their money back and a notification.` : "Nobody has a ticket yet." }), field("Reason", note)),
      actions: [{ label: "Keep it" }, { label: "Cancel event", kind: "danger", onClick: async () => { const r = await postJson("/api/player-events", { action: "cancel", id: e.id, note: note.value }); toast(r.message); load(); } }] });
  }

  async function guestsDialog(e) {
    let r;
    try { r = await getJson(`/api/player-events/${e.id}`); } catch (err) { toast(err.message); return; }
    const box = h("div", { class: "fn-guests" });
    const draw = () => box.replaceChildren(...(r.guests.length ? r.guests.map((g) => h("div", { class: "fn-guest" },
      h("span", { class: "fn-guest-main" }, h("b", { text: g.name }), h("small", { class: "text-3", text: ` ${g.code}${g.paid ? ` · ${money(g.paid)}` : ""}` })),
      g.checkedIn ? h("span", { class: "sg-status done", text: "In" }) : btn("Check in", "ghost", async () => { try { await postJson("/api/player-events", { action: "checkin", id: e.id, ticket: g.id }); g.checkedIn = true; draw(); } catch (err) { toast(err.message); } }),
      !g.paidOut && g.paid ? btn("Refund", "ghost", () => confirm(`Refund ${g.name}?`, `${money(g.paid)} goes back to their checking and the ticket stops working.`, "Refund", async () => { await postJson("/api/player-events", { action: "refund", id: e.id, ticket: g.id }); r.guests = r.guests.filter((x) => x.id !== g.id); draw(); load(); })) : null))
      : [h("p", { class: "text-3 small", style: "margin:0", text: "No tickets yet." })]));
    draw();
    openDialog({ title: `Guests: ${e.title}`, body: h("div", { class: "form" },
      h("p", { class: "text-2", style: "margin:0", text: `${r.guests.length} ticket${r.guests.length === 1 ? "" : "s"}${r.earned ? ` · ${money(r.earned)} in sales (paid to you when it starts)` : ""}. You can also check people in at the door in game (/events).` }), box),
    actions: [{ label: "Close" }] });
  }

  load();
  setTimer(setInterval(() => { if (!document.querySelector("dialog[open]")) load(); }, 45000));
}

// =====================================================================
// Leagues
// =====================================================================
export function renderLeagues(p, { toast, setTimer }) {
  const wrap = h("div", { class: "cp-wrap stack", style: "gap:12px" });
  const head = h("section", { class: "panel cx-intro" });
  const list = h("div", { class: "stack", style: "gap:14px" });
  p.append(wrap);
  wrap.append(head, list);
  let d = null;
  const open = new Set();
  const focus = Number((location.hash.match(/^#events\/leagues\/(\d+)/) || [])[1]) || null;
  if (focus) open.add(focus);
  const act = async (body) => { try { const r = await postJson("/api/leagues", body); toast(r.message); await load(); } catch (e) { toast(e.message); } };

  async function load() {
    try { d = await getJson("/api/leagues"); } catch (e) { list.replaceChildren(empty(e.message)); return; }
    head.replaceChildren(
      h("p", { class: "text-2", style: "margin:0", text: "Teams play a minigame through a season: every team plays every other team, and the standings show who's on top. A team's organizer or admins sign it up and report results." }),
      h("div", { class: "cx-row" }, d.me.staff ? btn("New league", "primary", () => leagueDialog(null), "trophy") : null,
        d.me.team ? h("span", { class: "text-3 small", text: `Your team: [${d.me.team.tag}] ${d.me.team.name}` }) : h("span", { class: "text-3 small", text: "Make or join a team in Community > Friends > Team to play in leagues." })));
    if (d.leagues.length === 1) open.add(d.leagues[0].id);
    list.replaceChildren(...(d.leagues.length ? d.leagues.map(leagueCard) : [empty(d.me.staff ? "No leagues yet. Start one with New league." : "No leagues yet. Staff will announce the first one.")]));
  }

  const STATUS = { signup: ["Sign-ups open", "planned"], running: ["In season", "done"], done: ["Season over", "open"], closed: ["Closed", "declined"] };

  function leagueCard(l) {
    const isOpen = open.has(l.id);
    const [stText, stCls] = STATUS[l.status] || ["", "open"];
    const myCaptain = d.me.captainOf;
    const inIt = myCaptain.filter((t) => l.teams.some((x) => x.id === t.id));
    const actions = [];
    if (l.status === "signup" && myCaptain.length) {
      if (inIt.length) actions.push(btn(`Take ${inIt[0].name} out`, "ghost", () => act({ action: "leave", id: l.id, team: inIt[0].id })));
      else if (l.teams.length < l.maxTeams) actions.push(btn(`Sign up ${myCaptain[0].name}`, "primary", () => act({ action: "join", id: l.id, team: myCaptain[0].id }), "plus"));
    }
    if (d.me.staff) {
      actions.push(btn("Edit", "ghost", () => leagueDialog(l)));
      if (l.status === "signup") actions.push(btn("Start the season", "secondary", () => confirm(`Start season ${l.season}?`, `${l.teams.length} teams. Matches are made now, one round every ${l.roundDays} days. Teams can't join after this.`, "Start", () => act({ action: "start", id: l.id }), "primary")));
      if (l.status === "done") actions.push(btn(`Open season ${l.season + 1}`, "secondary", () => act({ action: "next", id: l.id })));
      actions.push(l.status === "closed" ? btn("Reopen", "ghost", () => act({ action: "reopen", id: l.id })) : btn("Close", "ghost", () => confirm(`Close ${l.name}?`, "It disappears for players. You can reopen it later.", "Close", () => act({ action: "close", id: l.id }))));
    }
    const body = h("div", { class: "fn-league-body", hidden: !isOpen });
    if (isOpen) fillLeague(body, l);
    const toggle = h("button", { class: "fn-league-head", type: "button", "aria-expanded": String(isOpen), onclick: () => {
      if (open.has(l.id)) open.delete(l.id); else open.add(l.id);
      const now = open.has(l.id);
      toggle.setAttribute("aria-expanded", String(now));
      body.hidden = !now;
      if (now && !body.childElementCount) fillLeague(body, l);
    } },
    h("span", { class: "fn-league-icon" }, iconEl("trophy")),
    h("span", { class: "fn-league-main" }, h("b", { text: l.name }), h("small", { class: "text-3", text: `${l.gameName} · season ${l.season} · ${l.teams.length}/${l.maxTeams} teams${l.prize ? ` · ${money(l.prize)} prize` : ""}` })),
    h("span", { class: `sg-status ${stCls}`, text: stText }), iconEl("arrow"));
    return h("article", { class: "panel fn-league" }, toggle, body, actions.length ? h("div", { class: "ev-actions fn-league-actions" }, ...actions) : null);
  }

  function fillLeague(body, l) {
    if (l.about) body.append(h("p", { class: "text-2", text: l.about }));
    if (l.champions.length) body.append(h("p", { class: "fn-champs" }, iconEl("crown"), l.champions.slice(0, 4).map((c) => `Season ${c.season}: ${c.name || "nobody"}`).join(" · ")));
    if (l.status === "signup") {
      body.append(h("h4", { class: "fn-sub", text: "Teams signed up" }),
        l.teams.length ? h("div", { class: "fn-chips" }, ...l.teams.map((t) => h("span", { class: "fn-chip" }, `[${t.tag}] ${t.name}`,
          d.me.staff ? h("button", { class: "icon-btn", type: "button", "aria-label": `Take ${t.name} out`, onclick: () => act({ action: "kick", id: l.id, team: t.id }) }, iconEl("x")) : null)))
          : h("p", { class: "text-3 small", text: "No teams yet." }));
      return;
    }
    const table = h("table", { class: "fn-table" },
      h("thead", {}, h("tr", {}, ...["#", "Team", "P", "W", "D", "L", "+/-", "Pts"].map((x) => h("th", { text: x, scope: "col" })))),
      h("tbody", {}, ...l.standings.map((r) => h("tr", { class: d.me.team?.id === r.id ? "mine" : "" },
        h("td", { text: String(r.place) }), h("td", {}, h("b", { text: r.name }), r.tag ? h("span", { class: "text-3", text: ` [${r.tag}]` }) : null),
        ...[r.played, r.won, r.drawn, r.lost, (r.diff > 0 ? "+" : "") + r.diff].map((v) => h("td", { text: String(v) })), h("td", {}, h("b", { text: String(r.points) }))))));
    body.append(h("h4", { class: "fn-sub", text: "Standings" }), h("div", { class: "fn-table-wrap" }, table));
    const rounds = [...new Set(l.matches.map((m) => m.round))];
    const myIds = new Set(d.me.captainOf.map((t) => t.id));
    const matches = h("div", { class: "fn-rounds" });
    for (const r of rounds) {
      const ms = l.matches.filter((m) => m.round === r);
      matches.append(h("div", { class: "fn-round" }, h("h5", { text: `Round ${r} · by ${new Date(ms[0].dueAt).toLocaleDateString([], { month: "short", day: "numeric" })}` }),
        ...ms.map((m) => matchRow(l, m, myIds))));
    }
    body.append(h("h4", { class: "fn-sub", text: "Matches" }), matches);
  }

  function matchRow(l, m, myIds) {
    const score = m.homeScore != null ? `${m.homeScore} – ${m.awayScore}` : "vs";
    const mine = myIds.has(m.home.id) || myIds.has(m.away.id);
    const st = m.status === "final" ? null : m.status === "reported" ? h("span", { class: "sg-status progress", text: "Waiting to confirm" }) : m.decidedBy === "disputed" ? h("span", { class: "sg-status declined", text: "Disputed" }) : null;
    const acts = [];
    if (l.status === "running" && m.status !== "final") {
      if (mine) {
        const reportedByMe = m.reportedBy != null && myIds.has(m.reportedBy) && !(myIds.has(m.home.id) && myIds.has(m.away.id));
        if (m.status === "reported" && !reportedByMe) acts.push(btn("Confirm", "primary", () => act({ action: "confirm", match: m.id })), btn("Dispute", "ghost", () => act({ action: "dispute", match: m.id })));
        else acts.push(btn(m.status === "reported" ? "Change score" : "Report score", "ghost", () => scoreDialog(l, m, "report")));
      }
      if (d.me.staff) acts.push(btn("Set result", "ghost", () => scoreDialog(l, m, "set")));
    }
    return h("div", { class: `fn-match${m.status === "final" ? " final" : ""}` },
      h("span", { class: "fn-team home", text: m.home.name }), h("b", { class: "fn-score", text: score }), h("span", { class: "fn-team", text: m.away.name }),
      st, acts.length ? h("span", { class: "fn-match-acts" }, ...acts) : null);
  }

  function scoreDialog(l, m, action) {
    const hs = h("input", { class: "input", id: "lg-h", type: "number", min: 0, max: 999, value: m.homeScore ?? "" });
    const as = h("input", { class: "input", id: "lg-a", type: "number", min: 0, max: 999, value: m.awayScore ?? "" });
    openDialog({ title: action === "set" ? "Set the result" : "Report the score",
      body: h("div", { class: "form" }, h("div", { class: "cx-2col" }, field(m.home.name, hs), field(m.away.name, as)),
        h("p", { class: "text-3 small", style: "margin:0", text: action === "set" ? "This is final right away. For a forfeit, give the team that showed up the win." : "The other team confirms it. If they don't answer in 48 hours, it counts." })),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { const r = await postJson("/api/leagues", { action, match: m.id, home: Number(hs.value), away: Number(as.value) }); toast(r.message); load(); } }] });
  }

  function leagueDialog(l) {
    const name = h("input", { class: "input", id: "lg-name", maxlength: 50, value: l?.name || "", placeholder: "e.g. Bedwars Premier League" });
    const game = select("lg-game", Object.entries(d.games), l?.game || "bedwars");
    const max = h("input", { class: "input", id: "lg-max", type: "number", min: 2, max: d.limits.teams, value: String(l?.maxTeams ?? 8) });
    const legs = select("lg-legs", [[1, "Once"], [2, "Twice (home and away)"]], l?.legs || 1);
    const days = h("input", { class: "input", id: "lg-days", type: "number", min: 1, max: 14, value: String(l?.roundDays ?? 7) });
    const prize = h("input", { class: "input", id: "lg-prize", inputmode: "decimal", value: l ? String(l.prize / 100) : "0" });
    const about = h("textarea", { class: "input", id: "lg-about", rows: 3, maxlength: 600, placeholder: "Rules: e.g. best of 3 games, 4v4, arena" });
    about.value = l?.about || "";
    const tell = l ? null : h("input", { type: "checkbox", id: "lg-tell" });
    openDialog({ title: l ? "Edit league" : "New league",
      body: h("div", { class: "form" }, field("Name", name), field("Game", game),
        h("div", { class: "cx-2col" }, field("Teams (max)", max), field("Teams meet", legs)),
        h("div", { class: "cx-2col" }, field("Days per round", days), field("Champion prize ($)", prize, "Paid by the server, shared by the team.")),
        field("Rules", about), tell ? h("label", { class: "check" }, tell, "Tell everyone sign-ups are open") : null),
      actions: [{ label: "Cancel" }, { label: l ? "Save" : "Open sign-ups", kind: "primary", onClick: async () => {
        const r = await postJson("/api/leagues", { action: l ? "edit" : "create", id: l?.id, name: name.value, game: game.value, maxTeams: Number(max.value), legs: Number(legs.value), roundDays: Number(days.value), prize: cents(prize.value), about: about.value, notify: tell?.checked });
        toast(r.message); load();
      } }] });
  }

  load();
  setTimer(setInterval(() => { if (!document.querySelector("dialog[open]")) load(); }, 60000));
}

// =====================================================================
// Fishing tournaments
// =====================================================================
export function renderFishing(p, { toast, setTimer }) {
  const wrap = h("div", { class: "cp-wrap stack", style: "gap:12px" });
  const head = h("section", { class: "panel cx-intro" });
  const list = h("div", { class: "stack", style: "gap:12px" });
  const pastBox = h("div", { class: "stack", style: "gap:8px" });
  p.append(wrap);
  wrap.append(head, list, h("h2", { class: "cx-h", text: "Past tournaments" }), pastBox);
  let d = null;
  const kg = (g) => `${(g / 1000).toFixed(2)} kg`;

  async function load() {
    try { d = await getJson("/api/fishing"); } catch (e) { list.replaceChildren(empty(e.message)); return; }
    head.replaceChildren(
      h("p", { class: "text-2", style: "margin:0", text: "Timed fishing contests in game. While one runs, every fish you reel in with a fishing rod gets a size and weight, and your heaviest catch is your entry. The biggest catch wins. Fish can't be dropped or handed over during a tournament." }),
      d.me.staff ? h("div", { class: "cx-row" }, btn("Schedule a tournament", "primary", newDialog, "fish")) : null);
    list.replaceChildren(...(d.tournaments.length ? d.tournaments.map(card) : [empty("No fishing tournament is planned right now.")]));
    pastBox.replaceChildren(...(d.past.length ? d.past.map(pastCard) : [h("p", { class: "text-3 small", text: "None yet." })]));
  }

  const board = (rows, meX) => h("ol", { class: "fn-board" }, ...rows.map((r) => h("li", { class: r.xuid === meX ? "mine" : "" },
    h("span", { class: "fn-place", text: String(r.place) }), h("b", { text: r.name }),
    h("span", { class: "text-3", text: `${r.fishName} · ${r.length} cm · ${kg(r.weight)}${r.prize ? ` · won ${money(r.prize)}` : ""}` }))));

  function card(t) {
    const live = t.status === "live";
    return h("article", { class: "panel fn-fish" },
      h("div", { class: "fn-fish-head" }, h("span", { class: "fn-league-icon" }, iconEl("fish")),
        h("div", { class: "fn-league-main" }, h("b", { text: t.title }), h("small", { class: "text-3", text: live ? `Running now · ends ${timeOnly(t.endsAt)}` : `${when(t.startsAt)} – ${timeOnly(t.endsAt)} · ${until(t.startsAt)}` })),
        h("span", { class: `sg-status ${live ? "done" : "planned"}`, text: live ? "Live" : t.status === "ending" ? "Finishing" : "Upcoming" })),
      t.about ? h("p", { class: "text-2", text: t.about }) : null,
      t.prizes.length ? h("p", { class: "fn-prizes" }, iconEl("trophy"), t.prizes.map((c, i) => `${["1st", "2nd", "3rd"][i]} ${money(c)}`).join(" · ")) : null,
      live || t.board?.length ? (t.board.length ? board(t.board, d.me.xuid) : h("p", { class: "text-3 small", text: "No catches yet. Grab a rod!" })) : null,
      t.mine && t.mine.place > 20 ? h("p", { class: "text-3 small", text: `You: place ${t.mine.place}, ${t.mine.fishName} ${kg(t.mine.weight)}` }) : null,
      d.me.staff ? h("div", { class: "ev-actions" }, btn("Cancel", "ghost", () => confirm(`Cancel ${t.title}?`, "Nobody gets a prize, and the server stops it.", "Cancel tournament", async () => { const r = await postJson("/api/fishing", { action: "cancel", id: t.id }); toast(r.message); load(); }))) : null);
  }
  function pastCard(t) {
    return h("details", { class: "panel fn-past" }, h("summary", {}, h("b", { text: t.title }), h("span", { class: "text-3", text: ` · ${new Date(t.startsAt).toLocaleDateString()}${t.results[0] ? ` · won by ${t.results[0].name}` : ""}` })),
      t.results.length ? board(t.results, d.me.xuid) : h("p", { class: "text-3 small", text: "Nobody caught anything." }));
  }

  function newDialog() {
    const title = h("input", { class: "input", id: "fi-title", maxlength: 60, placeholder: "e.g. Saturday Bass Bash" });
    const start = h("input", { class: "input", id: "fi-start", type: "datetime-local" });
    const mins = h("input", { class: "input", id: "fi-mins", type: "number", min: 5, max: 240, value: "30" });
    const prizes = [0, 1, 2].map((i) => h("input", { class: "input", id: `fi-p${i}`, inputmode: "decimal", value: ["1000", "500", "250"][i] }));
    const about = h("textarea", { class: "input", id: "fi-about", rows: 3, maxlength: 400, placeholder: "Where to fish, any rules" });
    const tell = h("input", { type: "checkbox", id: "fi-tell", checked: true });
    openDialog({ title: "Schedule a fishing tournament",
      body: h("div", { class: "form" }, field("Name", title), h("div", { class: "cx-2col" }, field("Starts", start, "In your time zone."), field("Minutes", mins)),
        h("div", { class: "fn-3col" }, field("1st prize ($)", prizes[0]), field("2nd ($)", prizes[1]), field("3rd ($)", prizes[2])),
        field("Details", about), h("label", { class: "check" }, tell, "Tell everyone")),
      actions: [{ label: "Cancel" }, { label: "Schedule", kind: "primary", onClick: async () => {
        if (!start.value) throw new Error("Choose when it starts.");
        const r = await postJson("/api/fishing", { action: "create", title: title.value, about: about.value, startsAt: new Date(start.value).toISOString(), minutes: Number(mins.value), prizes: prizes.map((x) => cents(x.value)), notify: tell.checked });
        toast(r.message); load();
      } }] });
  }

  load();
  setTimer(setInterval(() => { if (!document.querySelector("dialog[open]")) load(); }, 20000));
}

// =====================================================================
// Clubs (a tab of #Town Chat)
// =====================================================================
export function renderClubs(p, { toast, setCleanup }) {
  const wrap = h("div", { class: "cp-wrap tw-wrap" });
  const hero = h("div", { class: "tw-hero" });
  const side = h("aside", { class: "tw-side" });
  const main = h("section", { class: "tw-main" });
  wrap.append(hero, h("div", { class: "tw-grid" }, side, main));
  p.append(wrap);
  const st = { list: null, club: null, id: Number((location.hash.match(/^#town-chat\/clubs\/(\d+)/) || [])[1]) || null, q: "", last: 0 };
  let chatTimer = null;
  let listTimer = null;

  const badge = (c, size = "") => h("span", { class: `fn-badge ${size}`, style: `--fb:${c.color}`, title: c.name }, iconEl(c.badge));
  const act = async (body, after) => {
    try {
      const r = await postJson("/api/clubs", body);
      if (r.message) toast(r.message);
      if (r.clubId) st.id = r.clubId;
      after?.(r);
      await loadList();
      await loadClub();
    } catch (e) { toast(e.message); }
  };

  function drawHero() {
    const d = st.list;
    hero.replaceChildren(h("div", {}, h("h2", { class: "tw-h", text: "Clubs" }),
      h("p", { class: "text-2", text: "Groups for anything you love: building, fishing, music, racing. Each club has a badge, a members-only chat (also /club in game) and a hangout spot members can teleport to." })),
    d.me.linked ? btn("Start a club", "primary", () => clubDialog(null), "plus") : h("p", { class: "text-3 small", style: "margin:0", text: "Type /link in game to start or join a club." }));
  }
  function drawSide() {
    const d = st.list;
    const search = h("input", { class: "input", type: "search", id: "cl-search", placeholder: "Find a club", "aria-label": "Find a club", value: st.q, maxlength: 40 });
    const items = h("div", { class: "tw-items", role: "list" });
    const fill = () => {
      const q = st.q.toLowerCase();
      const shown = d.clubs.filter((c) => !q || c.name.toLowerCase().includes(q));
      items.replaceChildren(...(shown.length ? shown.map((c) => h("button", { type: "button", role: "listitem", class: `tw-item${c.id === st.id ? " on" : ""}`, onclick: () => openClub(c.id) },
        badge(c, "sm"), h("span", { class: "tw-item-main" }, h("b", { text: c.name }), h("small", { class: "text-3", text: `${c.members} member${c.members === 1 ? "" : "s"}${c.joinMode === "ask" ? " · ask to join" : ""}` })),
        c.myRole ? h("span", { class: "tw-badge", text: "Yours" }) : c.myRequest === "invite" ? h("span", { class: "tw-badge vote", text: "Invited" }) : null))
        : [h("p", { class: "text-3 small", style: "margin:8px 4px", text: d.clubs.length ? "No clubs match." : "No clubs yet. Start the first one!" })]));
    };
    search.addEventListener("input", () => { st.q = search.value; fill(); });
    fill();
    side.replaceChildren(search, items);
  }
  function openClub(id) {
    st.id = id; st.club = null; st.last = 0;
    history.replaceState(history.state, "", `#town-chat/clubs/${id}`);
    drawSide();
    loadClub();
  }

  function drawClub() {
    clearInterval(chatTimer);
    if (!st.club) {
      main.replaceChildren(h("div", { class: "tw-empty" }, iconEl("users"), h("p", { class: "text-2", text: "Pick a club to see who's in it, or start your own." })));
      return;
    }
    const d = st.club;
    const c = d.club;
    const listed = st.list.clubs.find((x) => x.id === c.id) || {};
    const actions = [];
    if (d.me.member) {
      if (d.me.lead) actions.push(btn("Edit", "ghost", () => clubDialog(c), "pencil"), btn("Invite", "ghost", () => inviteDialog(c), "userPlus"));
      actions.push(btn("Leave", "ghost", () => confirm(`Leave ${c.name}?`, d.me.owner ? "You own it: the next officer (or longest member) becomes the owner. If you're the last one, the club closes." : "You can join again later.", "Leave", () => act({ action: "leave", clubId: c.id }))));
    } else if (st.list.me.linked) {
      if (listed.myRequest === "invite") actions.push(btn("Accept invite", "primary", () => act({ action: "accept-invite", clubId: c.id })), btn("Decline", "ghost", () => act({ action: "decline-invite", clubId: c.id })));
      else if (listed.myRequest === "ask") actions.push(btn("Cancel request", "ghost", () => act({ action: "cancel", clubId: c.id })));
      else actions.push(btn(c.joinMode === "open" ? "Join" : "Ask to join", "primary", () => act({ action: "join", clubId: c.id }), "plus"));
    }
    const body = h("div", { class: "tw-body" });
    main.replaceChildren(
      h("header", { class: "tw-head", style: `--tw:${c.color}` },
        h("div", { class: "fn-club-head" }, badge(c, "lg"), h("div", { class: "tw-head-main" }, h("h3", { class: "tw-name", text: c.name }),
          h("div", { class: "tw-meta text-3 small", text: `${c.members} member${c.members === 1 ? "" : "s"} · ${c.joinMode === "open" ? "anyone can join" : "ask to join"}${c.owner ? ` · owner ${c.owner}` : ""}` }))),
        actions.length ? h("div", { class: "tw-actions" }, ...actions) : null),
      c.about ? h("p", { class: "tw-about text-2", text: c.about }) : null,
      h("p", { class: "fn-hangout" }, iconEl("pin"), c.hangout ? `Hangout: ${c.hangout.label} (${c.hangout.x}, ${c.hangout.y}, ${c.hangout.z}). Members go there with /club in game.` : (d.me.lead ? "No hangout yet. In game, stand at your spot and open /club > this club > Set hangout here." : "No hangout yet."),
        c.hangout && d.me.lead ? btn("Rename", "ghost", () => labelDialog(c)) : null),
      body);
    if (d.requests.length) {
      body.append(h("h4", { class: "fn-sub", text: "Waiting" }), ...d.requests.map((r) => h("div", { class: "fn-guest" }, face(r.name, r.head), h("span", { class: "fn-guest-main" }, h("b", { text: r.name }), h("small", { class: "text-3", text: r.kind === "invite" ? " invited" : " asked to join" })),
        r.kind === "ask" ? btn("Let in", "primary", () => act({ action: "accept", clubId: c.id, xuid: r.xuid })) : null, r.kind === "ask" ? btn("Decline", "ghost", () => act({ action: "decline", clubId: c.id, xuid: r.xuid })) : null)));
    }
    if (d.me.member || d.me.staff) drawChat(body, c, d);
    else body.append(h("div", { class: "tw-locked" }, iconEl("lock"), h("span", { text: "The club chat is for members only." })));
    body.append(h("h4", { class: "fn-sub", text: "Members" }), h("div", { class: "fn-people" }, ...d.people.map((m) => h("div", { class: "fn-guest" }, face(m.name, m.head),
      h("span", { class: "fn-guest-main" }, h("b", { text: m.name }), m.role !== "member" ? h("span", { class: `tw-role tw-role-${m.role === "owner" ? "mayor" : "official"}`, text: m.roleName }) : null, m.online ? h("small", { class: "fn-online", text: " online" }) : null),
      !m.me && d.me.owner && m.role !== "owner" ? btn(m.role === "officer" ? "Make member" : "Make officer", "ghost", () => act({ action: "officer", clubId: c.id, xuid: m.xuid, on: m.role !== "officer" })) : null,
      !m.me && d.me.owner && m.role !== "owner" ? btn("Make owner", "ghost", () => confirm(`Hand ${c.name} to ${m.name}?`, "They become the owner and you become an officer.", "Hand it over", () => act({ action: "transfer", clubId: c.id, xuid: m.xuid }), "primary")) : null,
      !m.me && d.me.lead && m.role === "member" || (!m.me && d.me.owner && m.role === "officer") ? btn("Remove", "ghost", () => confirm(`Remove ${m.name}?`, "They can ask to join again later.", "Remove", () => act({ action: "kick", clubId: c.id, xuid: m.xuid }))) : null))));
    if (d.me.owner) body.append(h("div", { class: "ev-actions" }, btn("Close the club", "ghost", () => confirm(`Close ${c.name}?`, "The club, its chat and its hangout are deleted for everyone.", "Close club", () => act({ action: "close", clubId: c.id }, () => { st.id = null; })))));
  }

  function drawChat(body, c, d) {
    const list = h("div", { class: "tm-chat-list tw-chat", "aria-live": "polite" }, h("p", { class: "text-3 small", style: "margin:0", text: "Loading…" }));
    body.append(list);
    st.last = 0;
    const line = (m) => (m.system ? h("div", { class: "tm-msg sys", text: m.text }) : h("div", { class: `tm-msg${m.mine ? " mine" : ""}` },
      badge(c, "xs"), h("b", { text: m.name }), m.fromGame ? h("span", { class: "tm-game", text: "in game" }) : null, h("span", { class: "tm-text", text: m.text }),
      h("time", { class: "text-3", title: new Date(m.at).toLocaleString(), text: timeOnly(m.at) })));
    const poll = async () => {
      if (!list.isConnected) return;
      try {
        const r = await getJson(`/api/clubs/${c.id}/chat${st.last > 0 ? `?after=${st.last}` : ""}`);
        if (st.last <= 0) { list.replaceChildren(...(r.messages.length ? r.messages.map(line) : [h("p", { class: "text-3 small", style: "margin:0", text: "No messages yet. Say hi!" })])); list.scrollTop = list.scrollHeight; }
        else if (r.messages.length) { list.querySelector("p.text-3")?.remove(); const near = list.scrollHeight - list.scrollTop - list.clientHeight < 60; list.append(...r.messages.map(line)); if (near || r.messages.some((m) => m.mine)) list.scrollTop = list.scrollHeight; }
        if (r.messages.length) st.last = r.messages.at(-1).id; else if (!st.last) st.last = -1;
      } catch { /* try again */ }
    };
    if (d.me.member) {
      const input = h("input", { class: "input", id: "cl-chat-input", maxlength: 400, placeholder: `Message ${c.name}`, autocomplete: "off" });
      const form = h("form", { class: "tm-chat-form" }, input, h("button", { class: "btn btn-primary", type: "submit", "aria-label": "Send" }, iconEl("send")));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        try { await postJson(`/api/clubs/${c.id}/chat`, { text }); poll(); } catch (err) { toast(err.message); input.value = text; }
      });
      body.append(form, h("p", { class: "text-3 small", style: "margin:6px 0 0", text: "Only members see this chat. In game: /club <message>." }));
    }
    poll();
    chatTimer = setInterval(() => { if (!document.hidden) poll(); }, 4000);
  }

  function clubDialog(c) {
    const name = h("input", { class: "input", id: "cl-name", maxlength: 28, value: c?.name || "", placeholder: "e.g. Night Fishers" });
    const about = h("textarea", { class: "input", id: "cl-about", rows: 3, maxlength: 300, placeholder: "What the club is about" });
    about.value = c?.about || "";
    const mode = select("cl-mode", [["open", "Anyone can join"], ["ask", "People ask, and we let them in"]], c?.joinMode || "open");
    let color = c?.color || st.list.colors[0];
    let pick = c?.badge || st.list.badges[0];
    const preview = h("span");
    const sw = h("div", { class: "tw-colors", role: "radiogroup", "aria-label": "Colour" });
    const bd = h("div", { class: "fn-badges", role: "radiogroup", "aria-label": "Badge" });
    const draw = () => {
      sw.replaceChildren(...st.list.colors.map((x) => h("button", { type: "button", role: "radio", class: "tw-sw", "aria-checked": String(x === color), "aria-label": x, style: `background:${x}`, onclick: () => { color = x; draw(); } })));
      bd.replaceChildren(...st.list.badges.map((b) => h("button", { type: "button", role: "radio", class: "fn-badge-pick", "aria-checked": String(b === pick), "aria-label": b, onclick: () => { pick = b; draw(); } }, badge({ badge: b, color, name: b }, "sm"))));
      preview.replaceChildren(badge({ badge: pick, color, name: "Badge" }, "lg"));
    };
    draw();
    openDialog({ title: c ? "Edit club" : "Start a club",
      body: h("div", { class: "form" }, field("Name", name), field("About", about), field("Who can join", mode),
        h("div", { class: "field" }, h("span", { class: "field-label", text: "Badge" }), h("div", { class: "fn-badge-row" }, preview, bd)), field("Colour", sw)),
      actions: [{ label: "Cancel" }, { label: c ? "Save" : "Start club", kind: "primary", onClick: () => act({ action: c ? "edit" : "create", clubId: c?.id, name: name.value, about: about.value, joinMode: mode.value, badge: pick, color }) }] });
  }
  function inviteDialog(c) {
    const name = h("input", { class: "input", id: "cl-inv", maxlength: 32, placeholder: "Their gamertag" });
    openDialog({ title: `Invite to ${c.name}`, body: h("div", { class: "form" }, field("Gamertag", name)), actions: [{ label: "Cancel" }, { label: "Invite", kind: "primary", onClick: () => act({ action: "invite", clubId: c.id, name: name.value }) }] });
  }
  function labelDialog(c) {
    const label = h("input", { class: "input", id: "cl-label", maxlength: 40, value: c.hangout?.label || "", placeholder: "e.g. The Dock" });
    openDialog({ title: "Name the hangout", body: h("div", { class: "form" }, field("Name", label)), actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act({ action: "hangout-label", clubId: c.id, label: label.value }) }] });
  }

  async function loadList() {
    st.list = await getJson("/api/clubs");
    drawHero();
    drawSide();
  }
  async function loadClub() {
    if (!st.id) { st.club = null; return drawClub(); }
    try { st.club = await getJson(`/api/clubs/${st.id}`); } catch (e) { toast(e.message); st.id = null; st.club = null; }
    drawClub();
  }
  loadList().then(loadClub).catch((e) => main.replaceChildren(empty(e.message)));
  listTimer = setInterval(async () => {
    if (document.hidden || document.querySelector("dialog[open]")) return;
    if (document.activeElement?.id === "cl-chat-input" && document.activeElement.value) return;
    try { st.list = await getJson("/api/clubs"); drawSide(); } catch { /* try again */ }
  }, 30000);
  setCleanup?.(() => { clearInterval(chatTimer); clearInterval(listTimer); });
}
