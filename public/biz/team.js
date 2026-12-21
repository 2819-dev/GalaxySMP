// Galaxy Business: the team workspace of one company (people and roles, schedule, pay and reviews, referrals) and
// "My jobs" for a player who works at companies. The server decides what anyone may do; this only shows the right things.
//   mountTeam(el, { company, me, biz, toast, reload })  -> stop function
//   mountMyJobs(el, { me, biz, toast })                  -> stop function
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { JOB_ROLES, ROLE_PERMS, PERMS, CUSTOM_PERMS, COFOUNDER_PERMS, FOUNDER_ONLY, DAYS, MAX_SHIFTS, MAX_BONUS, MAX_REFERRAL_BONUS, REFERRAL_HOLD_DAYS, ACCOUNTANT_INVOICE_CAP } from "/js/biz-roles.js";

function ensureCss() {
  if (document.querySelector('link[data-tm]')) return;
  const l = h("link", { rel: "stylesheet", href: "/biz/team.css", "data-tm": "1" });
  document.head.append(l);
}
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const addDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
const niceDate = (iso) => new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
const range = (a, b) => (a === b ? niceDate(a) : `${niceDate(a)} to ${niceDate(b)}`);
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);
const hoursText = (x) => `${x.toFixed(1).replace(/\.0$/, "")} h`;
const roleName = (k) => JOB_ROLES[k]?.name || "";
const dot = (on) => h("i", { class: `tm-dot${on ? " on" : ""}`, title: on ? "On the clock" : "Off the clock", "aria-label": on ? "On the clock" : "Off the clock" });
const chip = (text, cls = "") => h("span", { class: `tm-chip ${cls}`.trim(), text });
const empty = (text) => h("p", { class: "tm-empty", text });
const card = (title, aside, ...children) => h("section", { class: "bp-card tm-card" }, h("h2", {}, title, aside || null), ...children.flat().filter(Boolean));
const initial = (n) => h("span", { class: "bp-face", "aria-hidden": "true", text: String(n || "?").charAt(0).toUpperCase() });
const list = (rows) => h("div", { class: "tm-list" }, ...rows);

// A confirmation that shows exactly what will happen first.
function confirmDialog({ title, lines, confirm, kind = "primary", onConfirm, extra = null }) {
  openDialog({
    title,
    body: h("div", { class: "form" }, ...lines.map((t) => h("p", { class: "text-2", style: "margin:0", text: t })), extra),
    actions: [{ label: "Cancel" }, { label: confirm, kind, onClick: onConfirm }],
  });
}

export function mountTeam(el, ctx) {
  ensureCss();
  const cid = Number(ctx.company?.id ?? ctx.company?.company?.id);
  const toast = ctx.toast || (() => {});
  let data = null, tab = "people", gone = false, timer = null;
  const root = h("div", { class: "tm" });
  el.append(root);
  root.append(h("p", { class: "tm-empty", text: "Loading the team…" }));

  async function load() {
    try { data = await getJson(`/api/biz/team/${cid}`); }
    catch (e) { if (!gone) root.replaceChildren(h("div", { class: "tm-note bad" }, h("b", { text: "The team isn't available." }), h("span", { text: e.message || "Try again in a moment." }), h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: load }))); return; }
    if (!gone) draw();
  }
  // strict: the caller is a dialog, so a failure is thrown and shown inside the dialog (it stays open); otherwise it's a toast
  async function act(path, body, then, strict = false) {
    try { const r = await postJson(path, body); toast(r.message || "Done."); await load(); then?.(r); return true; }
    catch (e) { if (strict) throw e; toast(e.message || "That didn't work."); return false; }
  }
  const can = (p) => data.me.perms.includes(p);

  function draw() {
    const m = data.me;
    const tabs = data.people ? [["people", "People & roles"], ["schedule", "Schedule"], ...(m.isFounder || can("reviews") ? [["pay", "Pay & reviews"]] : []), ["referrals", "Referrals"]] : [];
    if (tab !== "job" && !tabs.some(([k]) => k === tab)) tab = tabs[0]?.[0] || "job";
    const head = h("div", { class: "tm-head" },
      h("div", {}, h("h2", { class: "tm-title", text: data.people ? "Team" : "My job" }), h("p", { class: "tm-sub", text: `${data.company.emoji ? `${data.company.emoji} ` : ""}${data.company.name}` })),
      chip(m.role === "employee" ? (m.jobRoleName || "Employee") : m.role === "cofounder" ? "Co-Founder" : m.role === "founder" ? "Founder" : "Shareholder", m.role === "founder" ? "accent" : ""));
    const body = h("div", { class: "tm-body" });
    if (data.people) {
      const bar = h("div", { class: "bp-tabs", role: "tablist" }, ...tabs.map(([k, l]) => h("button", { type: "button", class: "bp-tab", role: "tab", "aria-selected": String(k === tab), text: l, onclick: () => { tab = k; draw(); } })));
      root.replaceChildren(head, bar, body);
      ({ people: peopleTab, schedule: scheduleTab, pay: payTab, referrals: referralsTab })[tab](body);
    } else {
      root.replaceChildren(head, body);
      myJobTab(body);
    }
  }

  // ---------- People & roles ----------
  function peopleTab(body) {
    const rows = data.people.map((p) => h("div", { class: "tm-row" },
      h("div", { class: "tm-who" }, initial(p.name), h("div", {}, h("b", { text: p.name }), h("small", { text: `${p.title}${p.wage != null ? ` · ${money(p.wage)} per payday` : ""}` }))),
      h("div", { class: "tm-meta" }, dot(Boolean(p.onClock)), h("span", { class: "tm-hours", text: `${hoursText(p.hoursWeek)} this week` })),
      can("roles") ? (() => {
        const s = select(`tm-role-${p.name}`, [["", "No role"], ...Object.entries(data.roles)], p.jobRole);
        s.classList.add("tm-select"); s.setAttribute("aria-label", `Job role for ${p.name}`);
        s.addEventListener("change", () => act(`/api/biz/team/${cid}/role`, { name: p.name, role: s.value }));
        return s;
      })() : chip(data.roles[p.jobRole] || "No role")));
    body.append(
      card("People", h("small", { text: `${data.people.length} on the team` }), data.people.length ? list(rows) : empty("Nobody works here yet. Post a job under Referrals, or hire from the company's Careers tab.")),
      card("Your own roles", data.me.isFounder && data.customRoles.length < data.maxCustomRoles ? h("button", { type: "button", class: "btn btn-primary", text: "Make a role", onclick: () => roleDialog() }) : null,
        data.customRoles.length ? list(data.customRoles.map((r) => h("div", { class: "tm-row" },
          h("div", { class: "tm-who" }, h("div", {}, h("b", { text: r.name }), h("small", { text: r.perms.map((p) => PERMS[p]).join(" · ") }))),
          data.me.isFounder ? h("div", { class: "tm-btns" }, h("button", { type: "button", class: "btn btn-secondary", text: "Edit", onclick: () => roleDialog(r) }),
            h("button", { type: "button", class: "btn btn-secondary", text: "Remove", onclick: () => confirmDialog({ title: `Remove ${r.name}?`, lines: ["Anyone with this role keeps their job but can't do these things any more."], confirm: "Remove", kind: "danger", onConfirm: () => act(`/api/biz/team/${cid}/roles/remove`, { id: r.id }, null, true) }) })) : null)))
          : empty(data.me.isFounder ? "Need something the built-in roles don't cover? Name a role and tick what it can do." : "The Founder hasn't made any.")),
      card("What each role can do", null, rolesLegend()));
  }
  function roleDialog(r = null) {
    const name = h("input", { class: "input", id: "tm-role-name", maxlength: 24, placeholder: "e.g. Night Manager", value: r?.name || "" });
    const boxes = CUSTOM_PERMS.map((p) => h("input", { type: "checkbox", value: p, checked: r?.perms.includes(p) }));
    openDialog({ title: r ? `Edit ${r.name}` : "Make a role", body: h("div", { class: "form" }, field("Role name", name),
      h("fieldset", { class: "tm-perms" }, h("legend", { class: "field-label", text: "What this role can do" }), ...boxes.map((b) => h("label", {}, b, PERMS[b.value]))),
      h("p", { class: "tm-fine", text: "No role can pay money out of the company or give roles to people." })),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act(`/api/biz/team/${cid}/roles`, { id: r?.id, name: name.value, perms: boxes.filter((b) => b.checked).map((b) => b.value) }, null, true) }] });
  }
  function rolesLegend() {
    const lines = [];
    for (const [k, r] of Object.entries(JOB_ROLES)) lines.push(h("div", { class: "tm-legend" }, h("b", { text: r.name }), h("p", { text: r.blurb }), h("small", { text: ROLE_PERMS[k].map((p) => PERMS[p]).join(" · ") })));
    lines.push(h("div", { class: "tm-legend" }, h("b", { text: "Co-Founder" }), h("small", { text: COFOUNDER_PERMS.map((p) => PERMS[p]).join(" · ") })));
    lines.push(h("div", { class: "tm-legend lock" }, h("b", { text: "Only the Founder" }), h("p", { text: `Money always stays with the Founder. Accountants can send invoices up to ${money(ACCOUNTANT_INVOICE_CAP)} but never move money out.` }), h("small", { text: FOUNDER_ONLY.join(" · ") })));
    return h("div", { class: "tm-legends" }, ...lines);
  }

  // ---------- Schedule ----------
  function scheduleTab(body) {
    const onNow = data.people.filter((p) => p.onClock);
    const live = h("div", { class: "tm-live" }, dot(onNow.length > 0), h("b", { text: onNow.length ? `${onNow.length} on the clock now` : "Nobody is on the clock" }),
      ...onNow.map((p) => chip(`${p.name} · ${ago(p.onClock)}`, "ok")));
    const offDays = (name, iso) => (data.timeoff || []).some((t) => t.name === name && t.status === "approved" && t.from <= iso && t.to >= iso);
    const week = h("div", { class: "tm-week" }, ...DAYS.map((d, i) => {
      const iso = addDays(data.week, i), isToday = iso === data.today;
      const items = [];
      for (const p of data.people) {
        const sh = p.shifts.filter((s) => s.day === i);
        if (offDays(p.name, iso)) items.push(h("div", { class: "tm-shift off" }, h("b", { text: p.name }), h("span", { text: "Off" })));
        else for (const s of sh) items.push(h("div", { class: "tm-shift" }, h("b", { text: p.name }), h("span", { text: `${s.start} to ${s.end}` })));
      }
      return h("div", { class: `tm-day${isToday ? " today" : ""}` }, h("div", { class: "tm-day-h" }, h("b", { text: d }), h("small", { text: niceDate(iso) })), ...(items.length ? items : [h("small", { class: "tm-none", text: "No shifts" })]));
    }));
    const pending = (data.timeoff || []).filter((t) => t.status === "pending");
    body.append(
      card("On the clock", null, live),
      card("This week", can("schedule") ? null : h("small", { text: "Read only" }), week, h("p", { class: "tm-fine", text: "Times are shown as entered (24 hour clock). Hours are for information: payroll works as before." })),
      can("schedule") ? card("Set a schedule", null, list(data.people.map((p) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, initial(p.name), h("div", {}, h("b", { text: p.name }), h("small", { text: p.shifts.length ? `${p.shifts.length} shift${p.shifts.length === 1 ? "" : "s"} a week` : "No shifts yet" }))),
        h("button", { type: "button", class: "btn btn-secondary", text: "Edit shifts", onclick: () => shiftDialog(p) }))))) : null,
      card(`Time off requests${pending.length ? ` · ${pending.length}` : ""}`, null, pending.length ? list(pending.map((t) => h("div", { class: "tm-row" },
        h("div", { class: "tm-who" }, initial(t.name), h("div", {}, h("b", { text: t.name }), h("small", { text: `${range(t.from, t.to)}${t.note ? ` · ${t.note}` : ""}` }))),
        can("timeoff") ? h("div", { class: "tm-btns" }, h("button", { type: "button", class: "btn btn-primary", text: "Approve", onclick: () => act(`/api/biz/team/${cid}/timeoff/decide`, { id: t.id, approve: true }) }),
          h("button", { type: "button", class: "btn btn-secondary", text: "Decline", onclick: () => act(`/api/biz/team/${cid}/timeoff/decide`, { id: t.id, approve: false }) })) : null))) : empty("No requests waiting.")));
  }
  function shiftDialog(p) {
    const rows = h("div", { class: "tm-shiftrows" });
    const addRow = (s = { day: 0, start: "09:00", end: "17:00" }) => {
      const day = select("", DAY_NAMES.map((n, i) => [i, n]), s.day); day.setAttribute("aria-label", "Day");
      const a = h("input", { class: "input", type: "time", value: s.start, "aria-label": "Start" }), b = h("input", { class: "input", type: "time", value: s.end, "aria-label": "End" });
      const row = h("div", { class: "tm-shiftrow" }, day, a, h("span", { class: "tm-to", text: "to" }), b, h("button", { type: "button", class: "btn btn-secondary tm-x", "aria-label": "Remove shift", text: "Remove", onclick: () => { row.remove(); sync(); } }));
      row._get = () => ({ day: Number(day.value), start: a.value, end: b.value });
      rows.append(row); sync();
    };
    const add = h("button", { type: "button", class: "btn btn-secondary", text: "Add a shift", onclick: () => addRow() });
    const sync = () => { add.disabled = rows.children.length >= data.limits.maxShifts; };
    p.shifts.forEach(addRow);
    openDialog({
      title: `Schedule for ${p.name}`,
      body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `Up to ${MAX_SHIFTS} shifts a week. ${p.name} gets a notification when you save.` }), rows, add),
      actions: [{ label: "Cancel" }, { label: "Save schedule", kind: "primary", onClick: async () => { return act(`/api/biz/team/${cid}/schedule`, { name: p.name, shifts: [...rows.children].map((r) => r._get()) }, undefined, true); } }],
    });
  }

  // ---------- Pay & reviews ----------
  function payTab(body) {
    const isF = data.me.isFounder, canRev = can("reviews");
    const rows = data.people.map((p) => {
      const mine = (data.reviews || []).filter((r) => r.name === p.name);
      const avg = mine.length ? mine.reduce((a, r) => a + r.rating, 0) / mine.length : 0;
      return h("div", { class: "tm-row" },
        h("div", { class: "tm-who" }, initial(p.name), h("div", {}, h("b", { text: p.name }), h("small", { text: `${p.title}${p.wage != null ? ` · ${money(p.wage)}` : ""}${mine.length ? ` · ${avg.toFixed(1)} avg` : ""}` }))),
        h("div", { class: "tm-btns" },
          isF ? h("button", { type: "button", class: "btn btn-secondary", text: "Bonus", onclick: () => bonusDialog(p) }) : null,
          isF ? h("button", { type: "button", class: "btn btn-secondary", text: "Raise", onclick: () => raiseDialog(p) }) : null,
          canRev ? h("button", { type: "button", class: "btn btn-secondary", text: "Review", onclick: () => reviewDialog(p) }) : null));
    });
    body.append(
      card("People", isF ? h("small", { text: "Bonuses come out of your balance" }) : null, data.people.length ? list(rows) : empty("Nobody works here yet.")),
      isF ? card("Pay history", null, data.payEvents?.length ? list(data.payEvents.map((v) => h("div", { class: "tm-row" },
        h("div", { class: "tm-who" }, h("div", {}, h("b", { text: v.kind === "bonus" ? `Bonus for ${v.name}` : v.kind === "raise" ? `Raise for ${v.name}` : `Referral bonus to ${v.name}` }), h("small", { text: `${new Date(v.at).toLocaleDateString()}${v.note ? ` · ${v.note}` : ""}` }))),
        h("b", { text: v.kind === "raise" ? `${money(v.from)} to ${money(v.to)}` : money(v.cents) })))) : empty("No bonuses or raises yet.")) : null,
      canRev ? card("Private reviews", h("small", { text: "Only the employee, the Founder and Managers see these" }), data.reviews?.length ? list(data.reviews.map((r) => h("div", { class: "tm-row col" },
        h("div", { class: "tm-who" }, initial(r.name), h("div", {}, h("b", { text: r.name }), h("small", { text: `${r.by} · ${new Date(r.at).toLocaleDateString()}` }))), h("span", { class: "tm-stars", "aria-label": `${r.rating} out of 5`, text: stars(r.rating) }),
        r.note ? h("p", { class: "tm-note-text", text: r.note }) : null))) : empty("No reviews yet.")) : null);
  }
  function bonusDialog(p) {
    const key = crypto.randomUUID?.() || String(Date.now());
    const amount = h("input", { class: "input", id: "tm-bonus-amt", type: "number", min: 1, max: MAX_BONUS / 100, step: "1", inputmode: "decimal", placeholder: "50" });
    const note = h("input", { class: "input", id: "tm-bonus-note", maxlength: 80, placeholder: "Optional, e.g. Great holiday rush" });
    openDialog({
      title: `Bonus for ${p.name}`,
      body: h("div", { class: "form" }, field("Amount in dollars", amount, `Up to ${moneyExact(MAX_BONUS)}.`), field("Note", note)),
      actions: [{ label: "Cancel" }, { label: "Continue", kind: "primary", onClick: () => {
        const cents = Math.round(Number(amount.value) * 100);
        if (!(cents >= 100 && cents <= MAX_BONUS)) throw new Error(`A bonus is between $1 and ${moneyExact(MAX_BONUS)}.`);
        setTimeout(() => confirmDialog({ title: "Send this bonus?", lines: [`${moneyExact(cents)} is taken from your balance now.`, `${p.name} receives it in game (it waits if they are offline).`, "The game server has to be online. If it isn't, nothing is taken."],
          confirm: `Pay ${moneyExact(cents)}`, onConfirm: async () => { return act(`/api/biz/team/${cid}/bonus`, { name: p.name, amount: cents, note: note.value, key }, undefined, true); } }), 0);
      } }],
    });
  }
  function raiseDialog(p) {
    const wage = h("input", { class: "input", id: "tm-raise", type: "number", min: 0, max: data.limits.maxWage / 100, step: "1", inputmode: "decimal", value: String(Math.round((p.wage || 0) / 100) + 10) });
    openDialog({
      title: `Raise for ${p.name}`,
      body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: `Now ${money(p.wage || 0)} per payday.` }), field("New wage per payday, in dollars", wage, `Up to ${moneyExact(data.limits.maxWage)}. Nothing is paid now: your next payroll pays the new wage.`)),
      actions: [{ label: "Cancel" }, { label: "Continue", kind: "primary", onClick: () => {
        const cents = Math.round(Number(wage.value) * 100);
        if (!(cents > (p.wage || 0) && cents <= data.limits.maxWage)) throw new Error(`The new wage must be more than ${money(p.wage || 0)} and at most ${moneyExact(data.limits.maxWage)}.`);
        setTimeout(() => confirmDialog({ title: "Give this raise?", lines: [`${p.name}'s wage goes from ${money(p.wage || 0)} to ${money(cents)} per payday.`, "No money moves now. Each payroll you run will pay the new amount.", `${p.name} gets a notification.`],
          confirm: "Give raise", onConfirm: async () => { return act(`/api/biz/team/${cid}/raise`, { name: p.name, wage: cents }, undefined, true); } }), 0);
      } }],
    });
  }
  function reviewDialog(p) {
    let rating = 4;
    const btns = [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: "tm-star", "aria-pressed": String(n <= rating), "aria-label": `${n} out of 5`, text: "★", onclick: () => { rating = n; btns.forEach((b, i) => b.setAttribute("aria-pressed", String(i < n))); } }));
    const note = h("textarea", { class: "input", id: "tm-rev-note", maxlength: 300, rows: 4, placeholder: "What went well, and what to work on." });
    openDialog({
      title: `Review ${p.name}`,
      body: h("div", { class: "form" }, h("div", { class: "tm-stars-pick", role: "group", "aria-label": "Rating" }, ...btns), field("Note", note, "Private: only they, the Founder and Managers can read it."), ),
      actions: [{ label: "Cancel" }, { label: "Save review", kind: "primary", onClick: async () => { return act(`/api/biz/team/${cid}/review`, { name: p.name, rating, note: note.value }, undefined, true); } }],
    });
  }

  // ---------- Referrals ----------
  let refs = null;
  async function referralsTab(body) {
    body.append(empty("Loading…"));
    try { refs = await getJson(`/api/biz/team/${cid}/referrals`); } catch (e) { body.replaceChildren(h("div", { class: "tm-note bad" }, e.message || "Couldn't load referrals.")); return; }
    body.replaceChildren(...referralCards(refs));
  }
  const statusText = (r) => ({ open: "Waiting for a hire", held: `On hold until ${new Date(r.releaseAt).toLocaleDateString()}`, paid: "Paid", cancelled: "Cancelled", closed: "Hired, no bonus" }[r.status] || r.status);
  const refRow = (r, cancelable) => h("div", { class: "tm-row" },
    h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `${r.referee} for ${r.job || "a job"}` }), h("small", { text: `Referred by ${r.referrer} · ${statusText(r)}` }))),
    h("div", { class: "tm-btns" }, r.bonus ? chip(money(r.bonus), r.status === "paid" ? "ok" : "") : null, cancelable && r.status === "open" ? h("button", { type: "button", class: "btn btn-secondary", text: "Cancel", onclick: () => act(`/api/biz/team/${cid}/referrals/cancel`, { id: r.id }) }) : null));
  function referralCards(d) {
    const out = [];
    out.push(card("Open jobs", can("jobs") ? h("button", { type: "button", class: "btn btn-primary", text: "Post a job", onclick: () => jobDialog() }) : null,
      d.jobs.length ? list(d.jobs.map((j) => h("div", { class: "tm-row" },
        h("div", { class: "tm-who" }, h("div", {}, h("b", { text: j.title }), h("small", { text: `${money(j.wage)} per payday${j.bonus ? ` · ${money(j.bonus)} referral bonus` : ""}` }))),
        h("button", { type: "button", class: "btn btn-secondary", text: "Refer a player", onclick: () => referDialog(j) })))) : empty("No open jobs right now."),
      h("p", { class: "tm-fine", text: `If someone you refer is hired and stays ${d.holdDays} days, you get the job's referral bonus (up to ${money(d.maxBonus)}). The Founder pays it when they hire; it is held, and paid automatically after ${d.holdDays} days.` })));
    if (d.applications) out.push(card(`Applications${d.applications.length ? ` · ${d.applications.length}` : ""}`, null, d.applications.length ? list(d.applications.map((a) => h("div", { class: "tm-row col" },
      h("div", { class: "tm-who" }, initial(a.name), h("div", {}, h("b", { text: a.name }), h("small", { text: `${a.job}${a.message ? ` · ${a.message}` : ""}` }))),
      (a.answers || []).length ? h("dl", { class: "tm-answers" }, ...a.answers.flatMap((x) => [h("dt", { text: x.q }), h("dd", { text: x.a })])) : null,
      a.referredBy ? chip(`Referred by ${a.referredBy}${a.bonus ? ` · ${money(a.bonus)} bonus` : ""}`, a.bonus ? "accent" : "") : null,
      h("div", { class: "tm-btns" },
        h("button", { type: "button", class: "btn btn-primary", text: "Hire", onclick: () => hire(a) }),
        h("button", { type: "button", class: "btn btn-secondary", text: "Decline", onclick: () => declineDialog(a) }))))) : empty("No applications waiting.")));
    out.push(card("Your referrals", null, d.mine.length ? list(d.mine.map((r) => refRow(r, true))) : empty("You haven't referred anyone yet.")));
    if (d.all) out.push(card("All referrals", null, d.all.length ? list(d.all.map((r) => refRow(r, true))) : empty("No referrals yet.")));
    return out;
  }
  function hire(a) {
    const needsFounder = a.bonus > 0 && !data.me.isFounder;
    if (needsFounder) { toast(`${a.name} was referred and the job pays a ${money(a.bonus)} bonus. Only the Founder can hire them.`); return; }
    const lines = [`${a.name} joins as ${a.job} and shows on your team.`];
    if (a.bonus > 0) lines.push(`${moneyExact(a.bonus)} is taken from your balance now for ${a.referredBy}'s referral bonus.`, `It is held for ${REFERRAL_HOLD_DAYS} days and paid to ${a.referredBy} if ${a.name} is still here. If they leave early, you get it back.`, "The game server has to be online. If it isn't, nobody is hired and nothing is taken.");
    confirmDialog({ title: `Hire ${a.name}?`, lines, confirm: "Hire", onConfirm: async () => { return act(`/api/stocks/${cid}/applications/decide`, { id: a.id, accept: true }, () => ctx.reload?.(), true); } });
  }
  function declineDialog(a) {
    const note = h("input", { class: "input", id: "tm-decline-note", maxlength: 200, placeholder: "Optional: a kind word or a reason" });
    openDialog({ title: `Decline ${a.name}?`, body: h("div", { class: "form" }, field("Note for them", note, "They get a notification with it.")),
      actions: [{ label: "Cancel" }, { label: "Decline", kind: "danger", onClick: async () => { return act(`/api/stocks/${cid}/applications/decide`, { id: a.id, accept: false, note: note.value }, undefined, true); } }] });
  }
  function referDialog(j) {
    const name = h("input", { class: "input", id: "tm-ref-name", maxlength: 32, placeholder: "Their Minecraft gamertag" });
    const note = h("input", { class: "input", id: "tm-ref-note", maxlength: 100, placeholder: "Optional: why they'd be great" });
    openDialog({
      title: `Refer a player for ${j.title}`,
      body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text: j.bonus ? `If they are hired and stay ${REFERRAL_HOLD_DAYS} days, you get ${moneyExact(j.bonus)}.` : "This job has no referral bonus, but the Founder will see your name." }), field("Gamertag", name), field("Note", note)),
      actions: [{ label: "Cancel" }, { label: "Send referral", kind: "primary", onClick: async () => { return act(`/api/biz/team/${cid}/referrals`, { jobId: j.id, name: name.value, note: note.value }, undefined, true); } }],
    });
  }
  function jobDialog() {
    const title = h("input", { class: "input", id: "tm-job-title", maxlength: 24, placeholder: "Job title" });
    const wage = h("input", { class: "input", id: "tm-job-wage", type: "number", min: 0, max: data.limits.maxWage / 100, step: "1", value: "50" });
    const bonus = h("input", { class: "input", id: "tm-job-bonus", type: "number", min: 0, max: MAX_REFERRAL_BONUS / 100, step: "1", value: "0" });
    const desc = h("input", { class: "input", id: "tm-job-desc", maxlength: 120, placeholder: "Optional" });
    const qs = [0, 1, 2].map((i) => h("input", { class: "input", id: `tm-job-q${i}`, maxlength: 100, placeholder: ["e.g. How many hours a week can you work?", "e.g. What have you built or sold before?", "Optional third question"][i] }));
    openDialog({
      title: "Post a job",
      body: h("div", { class: "form" }, field("Title", title), field("Wage per payday, in dollars", wage), field("Referral bonus, in dollars", bonus, `0 to ${MAX_REFERRAL_BONUS / 100}. Paid by the Founder when a referred person is hired, and held for ${REFERRAL_HOLD_DAYS} days.`), field("Description", desc),
        h("div", { class: "field", style: "display:grid;gap:8px" }, h("span", { class: "field-label", text: "Application form (optional)" }), ...qs, h("p", { class: "hint", text: "Up to 3 short questions every applicant answers, on the website and in game." }))),
      actions: [{ label: "Cancel" }, { label: "Post job", kind: "primary", onClick: async () => { return act(`/api/stocks/${cid}/jobs`, { title: title.value, wage: Math.round(Number(wage.value) * 100), referralBonus: Math.round(Number(bonus.value) * 100), description: desc.value, questions: qs.map((q) => q.value) }, undefined, true); } }],
    });
  }

  // ---------- My job (employees) ----------
  function myJobTab(body) {
    const j = data.mine;
    if (!j) {
      body.append(card("You're not on this team", null, empty("Only employees have a schedule and a clock here. You can still refer people for open jobs.")), ...[]);
      referralsTab(body); return;
    }
    body.append(...jobCards(j, { cid, name: data.company.name, perms: data.me.perms, today: data.today, week: data.week, reload: ctx.reload, act, toast }));
    const more = h("div", {}); body.append(more); referralsTab(more);
  }

  load();
  timer = setInterval(() => { if (!root.isConnected) { gone = true; clearInterval(timer); } }, 5000);
  return () => { gone = true; clearInterval(timer); };
}

// ----- the cards of one job, shared by "My job" in a company and "My jobs" -----
function jobCards(j, { cid, name, today, week, act, toast, reload }) {
  const clockBtn = h("button", { type: "button", class: `btn ${j.onClock ? "btn-secondary" : "btn-primary"} tm-clock`, text: j.onClock ? "Clock out" : "Clock in",
    onclick: () => act(`/api/biz/team/${cid}/clock`, { action: j.onClock ? "out" : "in" }) });
  const status = h("div", { class: "tm-clockbox" }, dot(Boolean(j.onClock)),
    h("div", {}, h("b", { text: j.onClock ? `On the clock · ${ago(j.onClock)}` : "Off the clock" }), h("small", { text: `${hoursText(j.hoursWeek)} this week` })), clockBtn);
  const todayIdx = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const upcoming = [...j.shifts].sort((a, b) => ((a.day - todayIdx + 7) % 7) - ((b.day - todayIdx + 7) % 7) || a.start.localeCompare(b.start));
  const shiftRows = upcoming.map((s) => { const off = (s.day - todayIdx + 7) % 7; return h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: DAY_NAMES[s.day] }), h("small", { text: off === 0 ? "Today" : off === 1 ? "Tomorrow" : niceDate(addDays(today, off)) }))), h("span", { class: "tm-time", text: `${s.start} to ${s.end}` })); });
  const STAT = { pending: ["Waiting", ""], approved: ["Approved", "ok"], declined: ["Declined", "bad"], cancelled: ["Cancelled", ""] };
  const offRows = j.timeoff.map((t) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: range(t.from, t.to) }), h("small", { text: `${t.note || "Time off"}${t.by ? ` · ${t.by}` : ""}` }))),
    h("div", { class: "tm-btns" }, chip(STAT[t.status]?.[0] || t.status, STAT[t.status]?.[1] || ""), ["pending", "approved"].includes(t.status) ? h("button", { type: "button", class: "btn btn-secondary", text: "Cancel", onclick: () => act(`/api/biz/team/${cid}/timeoff/cancel`, { id: t.id }) }) : null)));
  const pay = j.pay.map((v) => h("div", { class: "tm-row" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: v.kind === "bonus" ? "Bonus" : v.kind === "raise" ? "Raise" : "Referral bonus" }), h("small", { text: `${new Date(v.at).toLocaleDateString()}${v.note ? ` · ${v.note}` : ""}` }))),
    h("b", { text: v.kind === "raise" ? `${money(v.from)} to ${money(v.to)}` : money(v.cents) })));
  const revs = j.reviews.map((r) => h("div", { class: "tm-row col" }, h("div", { class: "tm-who" }, h("div", {}, h("b", { text: `From ${r.by}` }), h("small", { text: new Date(r.at).toLocaleDateString() }))), h("span", { class: "tm-stars", "aria-label": `${r.rating} out of 5`, text: stars(r.rating) }), r.note ? h("p", { class: "tm-note-text", text: r.note }) : null));
  const askOff = h("button", { type: "button", class: "btn btn-secondary", text: "Ask for time off", onclick: () => timeoffDialog() });
  function timeoffDialog() {
    const from = h("input", { class: "input", id: `tm-off-from-${cid}`, type: "date", min: today, value: today }), to = h("input", { class: "input", id: `tm-off-to-${cid}`, type: "date", min: today, value: today });
    const note = h("input", { class: "input", id: `tm-off-note-${cid}`, maxlength: 120, placeholder: "Optional" });
    from.addEventListener("change", () => { if (to.value < from.value) to.value = from.value; });
    openDialog({ title: "Ask for time off", body: h("div", { class: "form" }, field("From", from), field("To", to), field("Note", note)),
      actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: async () => { return act(`/api/biz/team/${cid}/timeoff`, { from: from.value, to: to.value, note: note.value }, undefined, true); } }] });
  }
  const leave = h("button", { type: "button", class: "btn tm-link-danger", text: "Leave this job", onclick: () => confirmDialog({ title: `Leave ${name}?`, lines: ["You stop working here and lose your schedule.", "Your pay history stays with the company. This can't be undone, but you can apply again."], confirm: "Leave job", kind: "danger",
    onConfirm: async () => { return act(`/api/biz/team/${cid}/leave`, {}, () => reload?.(), true); } }) });
  return [
    card("Clock", h("small", { text: `${j.title}${j.jobRole ? ` · ${j.jobRoleName || roleName(j.jobRole)}` : ""}` }), status),
    card("Your shifts", null, shiftRows.length ? list(shiftRows) : empty("No set shifts. Your manager can add some.")),
    card("Time off", askOff, offRows.length ? list(offRows) : empty("No requests yet.")),
    card("Pay and wage", h("small", { text: `${money(j.wage)} per payday` }), pay.length ? list(pay) : empty("Bonuses and raises will show up here.")),
    revs.length ? card("Your reviews", h("small", { text: "Private to you and your managers" }), list(revs)) : null,
    h("div", { class: "tm-foot" }, leave),
  ];
}

// ---------- My jobs: every company the player works at ----------
export function mountMyJobs(el, ctx = {}) {
  ensureCss();
  const toast = ctx.toast || (() => {});
  let gone = false;
  const root = h("div", { class: "tm" });
  el.append(root);
  root.append(empty("Loading your jobs…"));
  async function load() {
    let d;
    try { d = await getJson("/api/biz/my-jobs"); }
    catch (e) { if (!gone) root.replaceChildren(h("div", { class: "tm-note bad" }, h("b", { text: "Your jobs aren't available." }), h("span", { text: e.message || "Link your Minecraft account first." }), h("button", { type: "button", class: "btn btn-secondary", text: "Try again", onclick: load }))); return; }
    if (gone) return;
    if (!d.jobs.length) { root.replaceChildren(h("div", { class: "tm-note" }, h("b", { text: "You don't work anywhere yet" }), h("span", { text: "Open a company's Careers tab to apply. When you're hired, your clock, shifts and pay show up here." }))); return; }
    const on = d.jobs.filter((j) => j.onClock);
    const act = async (path, body, then, strict = false) => { try { const r = await postJson(path, body); toast(r.message || "Done."); await load(); then?.(); return true; } catch (e) { if (strict) throw e; toast(e.message || "That didn't work."); return false; } };
    root.replaceChildren(
      h("div", { class: "tm-live" }, dot(on.length > 0), h("b", { text: on.length ? `On the clock at ${on.map((j) => j.company.name).join(", ")}` : `You work at ${d.jobs.length} ${d.jobs.length === 1 ? "company" : "companies"}` })),
      ...d.jobs.map((j) => h("div", { class: "tm-job" },
        h("div", { class: "tm-head" }, h("div", {}, h("h2", { class: "tm-title", text: `${j.company.emoji ? `${j.company.emoji} ` : ""}${j.company.name}` }), h("p", { class: "tm-sub", text: `${j.title} since ${new Date(j.since).toLocaleDateString()}` })),
          h("a", { class: "btn btn-secondary", href: `#/c/${j.company.id}`, text: "Open company" })),
        ...jobCards(j, { cid: j.company.id, name: j.company.name, today: d.today, week: d.week, act, toast, reload: load }))));
  }
  load();
  return () => { gone = true; };
}
