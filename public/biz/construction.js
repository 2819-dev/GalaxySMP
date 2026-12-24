// Build jobs: hire a construction company, or work as one (the server decides everything: src/routes/construction.js).
//   mountBuilds(el, ctx)         Jobs > Build jobs: my builds, open jobs, post a build; ctx.arg = "<id>" opens one job
//   mountCompanyBuilds(el, ctx)  workspace tab "Build jobs" of a construction company
import { h, getJson, postJson, field, select, openDialog } from "/js/dialog.js";
import { money, moneyExact } from "/js/money.js";
import { splitPrice, stagesProblem, STAGE_IDEAS } from "/js/build-math.js";
import { logoInto, loadCss } from "/biz/kit.js";

const chip = (text, cls = "") => h("span", { class: `tm-chip ${cls}`.trim(), text });
const empty = (text) => h("p", { class: "tm-empty", text });
const fine = (text) => h("p", { class: "tm-fine", text });
const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind}`, text, onclick });
const card = (title, aside, ...kids) => h("section", { class: "bp-card tm-card" }, h("h2", {}, title, aside || null), ...kids.flat().filter(Boolean));
const input = (attrs) => h("input", { class: "input", ...attrs });
const area = (attrs, value = "") => { const t = h("textarea", { class: "input", rows: 4, ...attrs }); t.value = value; return t; };
const date = (iso) => (iso ? new Date(iso).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cents = (el) => Math.round(Number(el.value || 0) * 100);
const dollars = (value = "") => input({ type: "number", min: 0, step: "any", inputmode: "decimal", value: String(value) });
let ids = 0;
const fld = (label, el, hint) => { el.id ||= `bj-f${++ids}`; return field(label, el, hint); };
const pick = (options, value) => select(`bj-f${++ids}`, options, value);
const STATUS = { open: ["Open for plans", "accent"], building: ["Being built", "accent"], done: ["Finished", "ok"], ended: ["Ended early", "bad"], closed: ["Closed", ""] };
const PLAN = { sent: ["Waiting for an answer", ""], changes: ["Changes asked", "accent"], approved: ["Hired", "ok"], declined: ["Not chosen", ""] };
const STAGE = { accepted: ["Working on it", "accent"], next: ["Up next", ""], submitted: ["Ready to check", "accent"], disputed: ["Staff are deciding", "bad"], done: ["Paid", "ok"], cancelled: ["Refunded", ""] };
const css = () => { for (const k of ["team", "construction"]) loadCss(k); };

const where = (j) => (j.plot ? j.plot.label || `Plot ${j.plot.id}` : j.placeNote || j.placeName);
const photos = (list) => (list.length ? h("div", { class: "bj-pics" }, ...list.map((p) => h("a", { href: p.url, target: "_blank", rel: "noopener" }, h("img", { src: p.url, alt: "Picture", loading: "lazy" })))) : null);

// up to 4 pictures for a job or a plan
function photoPicker(start = [], toast) {
  const pics = start.map((p) => ({ id: p.id, url: p.url })), strip = h("div", { class: "bj-pics" });
  const draw = () => strip.replaceChildren(...pics.map((p, i) => h("div", { class: "bj-pic" }, h("img", { src: p.url, alt: "Picture" }), h("button", { type: "button", "aria-label": "Remove picture", text: "×", onclick: () => { pics.splice(i, 1); draw(); } }))));
  const add = btn("Add a picture", async () => {
    if (pics.length >= 4) return toast?.("Up to 4 pictures.");
    try { const p = await (await import("/biz/images.js")).pickImage(); if (p) { pics.push(p); draw(); } } catch (e) { toast?.(e.message || "That picture didn't upload."); }
  });
  draw();
  return { el: h("div", { class: "bj-photos" }, strip, add), ids: () => pics.map((p) => p.id) };
}

// ---------- the dialogs ----------
function postDialog(d, toast, done) {
  const title = input({ maxlength: 80, placeholder: "e.g. A two-floor brick house" });
  const text = area({ maxlength: 1000, placeholder: "Style, size, rooms, materials, and anything it must have" });
  const budget = dollars(); budget.placeholder = "e.g. 1500";
  const days = pick(d.rules.days.map((n) => [String(n), plural(n, "day")]), "14");
  const payer = pick([["0", "Me (my checking account)"], ...d.companies.filter((c) => !c.frozen).map((c) => [String(c.id), `${c.name} (${money(c.balance)} in its account)`])], "0");
  const place = pick([...d.plots.map((p) => [`plot:${p.id}`, p.label]), ["public", "A public place in the city"], ["other", "Somewhere else"]], d.plots.length ? `plot:${d.plots[0].id}` : "other");
  const note = input({ maxlength: 80, placeholder: "e.g. Next to the park on Main St" });
  const noteField = fld("Where exactly", note), hint = fine("");
  const sync = () => {
    noteField.hidden = place.value.startsWith("plot:");
    hint.textContent = place.value.startsWith("plot:") ? "The company you hire can build on this plot until the job ends. They can't open your chests."
      : place.value === "public" ? "A public place needs a Construction permit from the government. You or the company can apply for it." : d.plots.length ? "" : "To pick your plot, stand in it in game and open /business > Build jobs, or try again when the server is online.";
  };
  place.addEventListener("change", sync); sync();
  const pics = photoPicker([], toast);
  openDialog({ title: "Post a build job", body: h("div", { class: "form" }, fld("What do you want built?", title), fld("Details", text), fld("Your budget ($)", budget, "Companies can't ask for more than this. You pay nothing until you approve a plan."),
    fld("Finished within", days), d.companies.length ? fld("Who pays", payer) : null, fld("Where", place), noteField, hint, fld("Pictures (optional)", pics.el)),
  actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => {
    const plot = place.value.startsWith("plot:") ? d.plots.find((p) => `plot:${p.id}` === place.value) : null;
    const r = await postJson("/api/build", { title: title.value, description: text.value, budget: cents(budget), days: Number(days.value), company: Number(payer.value), place: plot ? "plot" : place.value,
      plot: plot ? { id: plot.id, label: plot.label } : null, where: plot ? { dim: plot.dim, x: plot.x, y: 64, z: plot.z } : null, placeNote: note.value, images: pics.ids() });
    toast(r.message); done(r);
  } }] });
}

function planDialog(d, companyId, toast, done) {
  const j = d.job, old = d.plans.find((p) => p.company.id === companyId && p.status !== "declined");
  const text = area({ maxlength: 1500, rows: 6, placeholder: "What you'll build: size, rooms, blocks and style" }, old?.text || "");
  const price = dollars((old?.price ?? j.budget) / 100), days = input({ type: "number", min: 1, max: 60, value: String(old?.days || Math.min(60, j.days)) });
  const rows = h("div", { class: "bj-stages" }), sum = fine("");
  let stages = old ? old.stages.map((s) => ({ ...s })) : splitPrice(j.budget, 3).map((c, i) => ({ name: STAGE_IDEAS[i], cents: c }));
  const check = () => { const why = stagesProblem(stages, cents(price)), t = stages.reduce((a, s) => a + s.cents, 0); sum.textContent = why || `${plural(stages.length, "stage")}, ${moneyExact(t)} in total.`; sum.classList.toggle("bad", Boolean(why)); return why; };
  const draw = () => {
    rows.replaceChildren(...stages.map((s, i) => {
      const name = input({ maxlength: 40, value: s.name, "aria-label": `Stage ${i + 1} name` }), pay = dollars(s.cents / 100); pay.setAttribute("aria-label", `Stage ${i + 1} pay in dollars`);
      name.addEventListener("input", () => { s.name = name.value; check(); }); pay.addEventListener("input", () => { s.cents = cents(pay); check(); });
      return h("div", { class: "bj-stage-edit" }, h("b", { text: String(i + 1) }), name, pay, stages.length > 1 ? h("button", { type: "button", class: "btn btn-ghost", "aria-label": `Remove stage ${i + 1}`, text: "×", onclick: () => { stages.splice(i, 1); split(); } }) : h("span", {}));
    }));
    check();
  };
  const split = () => { splitPrice(cents(price), stages.length).forEach((c, i) => { stages[i].cents = c; }); draw(); };
  price.addEventListener("change", split);
  draw();
  const pics = photoPicker(old?.images || [], toast);
  openDialog({ title: old ? "Send a new version" : "Send your plan", body: h("div", { class: "form" }, old?.note ? h("div", { class: "tm-note" }, h("b", { text: "The client asked" }), h("span", { text: old.note })) : null,
    fld("Your plan", text), fld("Price ($)", price, `Materials included. The budget is ${moneyExact(j.budget)}.`), fld("Days to finish", days),
    h("div", { class: "field" }, h("b", { class: "bj-label", text: "Stages" }), fine("You're paid after each stage, once the client approves it."), rows,
      h("div", { class: "tm-btns" }, btn("Add a stage", () => { if (stages.length >= d.rules.maxStages) return; stages.push({ name: "", cents: 0 }); split(); }), btn("Split evenly", split)), sum),
    fld("Pictures (optional)", pics.el)),
  actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
    const why = check(); if (why) throw new Error(why);
    const r = await postJson(`/api/build/${j.id}/plans`, { company: companyId, text: text.value, price: cents(price), days: Number(days.value), stages, images: pics.ids() });
    toast(r.message); done();
  } }] });
}
function ask(title, label, hint, send, onSend, attrs = {}) {
  const t = area({ rows: 3, maxlength: 300, ...attrs });
  openDialog({ title, body: h("div", { class: "form" }, fld(label, t, hint)), actions: [{ label: "Cancel" }, { label: send, kind: "primary", onClick: () => onSend(t.value) }] });
}
const sure = (title, text, label, onClick, kind = "primary") => openDialog({ title, body: h("p", { class: "text-2", style: "margin:0", text }), actions: [{ label: "Cancel" }, { label, kind, onClick }] });

// ---------- one job ----------
function jobView(d, { toast, reload, back }) {
  const j = d.job, act = async (path, body = {}) => { const r = await postJson(path, body); toast(r.message || "Done."); await reload(); };
  const base = `/api/build/${j.id}`, can = d.can;
  const facts = [["Budget", money(j.budget)], j.price != null ? ["Price", money(j.price)] : ["Time", plural(j.days, "day")], ["Where", where(j)], j.status === "building" ? [d.late ? "Was due" : "Due", date(j.deadlineAt)] : ["Client", j.client.name]];
  const out = [h("button", { type: "button", class: "bp-back", text: "← Build jobs", onclick: back }),
    h("section", { class: "bp-card tm-card" }, h("div", { class: "bj-head" }, h("h2", { class: "bj-title", text: j.title }), chip(...STATUS[j.status])),
      h("div", { class: "bj-facts" }, ...facts.map(([k, v]) => h("div", {}, h("small", { text: k }), h("b", { text: v })))),
      j.description ? h("p", { class: "bj-text", text: j.description }) : null, photos(j.images), j.note && j.status !== "open" ? fine(j.note) : null,
      d.paper && (d.client || d.builder || j.status === "open") ? h("div", { class: `tm-note${d.paper.ok ? "" : " bj-paper"}` }, h("b", { text: d.paper.ok ? "Permit approved" : "A permit is needed" }), h("span", { text: d.paper.text }),
        !d.paper.ok && d.paper.kind === "construction" && d.builder ? h("a", { class: "btn btn-secondary", href: `#/m/${j.builder.id}/licenses`, text: "Apply for the permit" }) : null) : null,
      d.client && j.status === "building" && j.plot ? fine(`${j.builder.name}'s team can build on ${where(j)} until the job ends. They can't open your chests.`) : null,
      d.crew && j.status === "building" && j.plot ? fine(`You're on this crew: you can build on ${where(j)} until the job ends.`) : null,
      can.cancel || can.extend || can.end || can.leave || can.problem ? h("div", { class: "tm-btns" },
        can.end ? btn("End the job", () => sure("End this job?", "The company ran out of time. What isn't paid yet comes back to you.", "End it", () => act(`${base}/end`), "danger"), "primary") : null,
        can.extend ? btn("Give more time", () => { const n = pick([1, 3, 7, 14, 30].map((x) => [String(x), plural(x, "day")]), "3"); openDialog({ title: "Give more time", body: h("div", { class: "form" }, fld("How much longer", n)), actions: [{ label: "Cancel" }, { label: "Give time", kind: "primary", onClick: () => act(`${base}/extend`, { days: Number(n.value) }) }] }); }) : null,
        can.problem ? btn("Report a problem", () => ask("Report a problem", "What's wrong?", "Staff look at it and decide who gets the money for the current stage. If it's refunded, the job ends.", "Report", (reason) => act(`${base}/problem`, { reason }))) : null,
        can.leave ? btn("Leave the job", () => sure("Leave this job?", "You keep what was already paid. The rest goes back to the client.", "Leave", () => act(`${base}/leave`), "danger"), "ghost") : null,
        can.cancel ? btn("Take it down", () => sure("Take this job down?", "Companies can't send plans any more.", "Take it down", () => act(`${base}/cancel`), "danger"), "ghost") : null) : null)];
  if (d.stages.length) {
    const paid = d.stages.filter((s) => s.status === "done").reduce((a, s) => a + s.cents, 0);
    out.push(card("Stages", h("small", { text: `${money(paid)} of ${money(j.price)} paid` }),
      h("div", { class: "bj-bar" }, h("i", { style: `width:${Math.round((paid / j.price) * 100)}%` })),
      h("ol", { class: "bj-stagelist" }, ...d.stages.map((s) => h("li", { class: s.status }, h("div", { class: "bj-stage-top" }, h("b", { text: s.name }), h("span", { text: moneyExact(s.cents) }), chip(...STAGE[s.status])),
        s.note ? fine(`${j.builder.name}: ${s.note}`) : null, s.answer ? fine(s.status === "done" || s.status === "cancelled" ? s.answer : `Client: ${s.answer}`) : null,
        s.status === "accepted" && can.submit ? h("div", { class: "tm-btns" }, btn("Mark finished", () => ask("Mark this stage finished", "Note for the client (optional)", `They have ${d.rules.reviewDays} days to look. If they don't answer, you're paid automatically.`, "Send", (note) => act(`/api/bank/contracts/${s.id}/submit`, { note })), "primary")) : null,
        s.status === "submitted" && can.review ? h("div", { class: "tm-btns" }, btn(`Approve and pay ${moneyExact(s.cents)}`, () => sure("Approve this stage?", `${moneyExact(s.cents)} goes to ${j.builder.name}. This can't be undone.`, "Approve and pay", () => act(`/api/bank/contracts/${s.id}/review`, { approve: true })), "primary"),
          btn("Needs more work", () => ask("Send it back", "What still needs doing?", "After the third time, staff decide.", "Send back", (reason) => act(`/api/bank/contracts/${s.id}/review`, { approve: false, reason })))) : null))),
      d.client && j.status === "building" ? fine(`The bank holds the money. A finished stage pays by itself after ${d.rules.reviewDays} days without an answer.`) : null));
  }
  const planCard = (p) => h("article", { class: `bj-plan ${p.status}` }, h("div", { class: "bj-plan-top" }, h("a", { class: "bj-co", href: `#/c/${p.company.id}` }, logoInto(h("span", { class: "bj-logo", "aria-hidden": "true" }), p.company, p.company.emoji || p.company.name.charAt(0)),
      h("span", {}, h("b", { text: p.company.name }), h("small", { text: [p.stars ? `★ ${p.stars}` : "", p.done ? plural(p.done, "build") + " finished" : "First build here"].filter(Boolean).join(" · ") }))),
    chip(...PLAN[p.status])),
    h("div", { class: "bj-facts" }, h("div", {}, h("small", { text: "Price" }), h("b", { text: money(p.price) })), h("div", {}, h("small", { text: "Ready in" }), h("b", { text: plural(p.days, "day") }))),
    h("p", { class: "bj-text", text: p.text }), photos(p.images),
    h("ol", { class: "bj-mini" }, ...p.stages.map((s) => h("li", {}, h("span", { text: s.name }), h("b", { text: moneyExact(s.cents) })))),
    p.status === "changes" ? fine(`${d.client ? "You" : j.client.name} asked: ${p.note}`) : null,
    j.status === "open" && d.client && ["sent", "changes"].includes(p.status) ? h("div", { class: "tm-btns" },
      p.status === "sent" ? btn("Approve plan", () => sure(`Hire ${p.company.name}?`, `${moneyExact(p.price)} leaves ${j.client.company ? `${j.client.name}'s account` : "your checking account"} now and is held by the bank. Each stage is paid when you approve it.${j.plot ? ` Their team can build on ${where(j)} until the job ends.` : ""}`, "Approve and hire", () => act(`${base}/plans/${p.id}/approve`, { version: p.version })), "primary") : null,
      p.status === "sent" ? btn("Ask for changes", () => ask("Ask for changes", "What should be different?", "", "Send", (note) => act(`${base}/plans/${p.id}/changes`, { note }))) : null,
      btn("Turn down", () => sure("Turn down this plan?", `${p.company.name} can't send another one for this job.`, "Turn down", () => act(`${base}/plans/${p.id}/decline`), "danger"), "ghost")) : null,
    j.status === "open" && !d.client && d.companies.some((c) => c.id === p.company.id) && ["sent", "changes"].includes(p.status) ? h("div", { class: "tm-btns" }, btn("Change my plan", () => planDialog(d, p.company.id, toast, reload), p.status === "changes" ? "primary" : "secondary"),
      btn("Take it back", () => act(`${base}/plans/${p.id}/withdraw`).catch((e) => toast(e.message)), "ghost")) : null);
  if (d.client && j.status === "open") out.push(card("Plans", h("small", { text: d.plans.length ? String(d.plans.length) : "" }), d.plans.length ? h("div", { class: "bj-plans" }, ...d.plans.map(planCard)) : empty("No plans yet. You'll get a notification when a company sends one.")));
  else if (d.plans.length) out.push(card(j.status === "open" ? "Your plan" : "The plan", null, h("div", { class: "bj-plans" }, ...d.plans.filter((p) => j.status === "open" || p.status === "approved" || !d.client).map(planCard))));
  if (can.plan) {
    const free = d.companies.filter((c) => !d.plans.some((p) => p.company.id === c.id));
    if (free.length) out.push(card("Want this job?", null, h("p", { class: "text-2", style: "margin:0", text: "Send a plan with your price and stages. The client picks one." }), h("div", { class: "tm-btns" }, ...free.map((c) => btn(free.length > 1 ? `Send a plan as ${c.name}` : "Send a plan", () => planDialog(d, c.id, toast, reload), "primary")))));
    else if (!d.companies.length) out.push(card("Want this job?", null, h("p", { class: "text-2", style: "margin:0", text: "Only construction companies can send plans. Start a company, or change yours in Settings, with the industry Construction." }), h("div", { class: "tm-btns" }, h("a", { class: "btn btn-secondary", href: "#/companies", text: "My companies" }))));
  }
  return out;
}

const jobRow = (j) => h("a", { class: "bj-row", href: `#/jobs/build/${j.id}` }, h("div", {}, h("b", { text: j.title }),
  h("small", { text: [`Up to ${money(j.budget)}`, where(j), j.builder ? j.builder.name : j.client.name].filter(Boolean).join(" · ") })),
  h("div", { class: "bj-row-side" }, j.waiting ? chip(j.status === "open" ? (j.mine ? plural(j.waiting, "plan") + " to answer" : "Changes asked") : "Stage to check", "accent") : j.planned && j.status === "open" ? chip("Plan sent", "ok") : chip(...STATUS[j.status]), h("span", { "aria-hidden": "true", text: "›" })));

// loads a path, draws it and shows a calm error with Try again
function page(el, path, draw, toast) {
  css();
  const root = h("div", { class: "tm bj" }, empty("Loading…")); el.append(root);
  let gone = false;
  const load = async () => {
    try { const d = await getJson(path); if (!gone) root.replaceChildren(...draw(d, load).flat().filter(Boolean)); }
    catch (e) { if (!gone) root.replaceChildren(h("div", { class: "tm-note bad" }, h("b", { text: "This isn't available right now." }), h("span", { text: e.message || "Try again in a moment." }), btn("Try again", load))); }
  };
  load();
  return () => { gone = true; };
}

export function mountBuilds(el, ctx) {
  const toast = ctx.toast || (() => {}), id = Number(ctx.arg) || 0;
  if (id) return page(el, `/api/build/${id}`, (d, reload) => jobView(d, { toast, reload, back: () => { location.hash = "#/jobs/build"; } }), toast);
  return page(el, "/api/build", (d) => {
    const others = d.open.filter((j) => !j.mine);
    const postBtn = btn("Post a build job", () => postDialog(d, toast, (r) => { location.hash = `#/jobs/build/${r.id}`; }), "primary");
    return [h("section", { class: "bp-card tm-card bj-intro" }, h("div", {}, h("h2", { text: "Need something built?" }), h("p", { class: "text-2", text: "Post it with your budget. Construction companies send you plans, you approve one, and you pay stage by stage as it gets built." })),
        d.linked ? postBtn : fine("Link your Minecraft account on galaxymc.us to post a job.")),
      d.mine.length ? card("My builds", null, h("div", { class: "bj-rows" }, ...d.mine.map(jobRow))) : null,
      d.work.length ? card("My company's builds", null, h("div", { class: "bj-rows" }, ...d.work.map(jobRow))) : null,
      card("Open build jobs", h("small", { text: others.length ? String(others.length) : "" }), others.length ? h("div", { class: "bj-rows" }, ...others.map(jobRow)) : empty("No open build jobs right now."))];
  }, toast);
}

export function mountCompanyBuilds(el, ctx) {
  const cid = Number(ctx.company.id);
  return page(el, "/api/build?lite=1", (d) => {
    const work = d.work.filter((j) => !j.builder || j.builder.id === cid), open = d.open.filter((j) => !j.mine && !j.planned);
    return [card("Your builds", null, work.length ? h("div", { class: "bj-rows" }, ...work.map(jobRow)) : empty("Nothing yet. Send a plan for an open job below.")),
      card("Open build jobs", null, open.length ? h("div", { class: "bj-rows" }, ...open.map(jobRow)) : empty("No new build jobs right now. You'll get a notification when someone posts one."))];
  }, ctx.toast);
}
