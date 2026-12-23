// My ID and records: the ID card, driver's license, cars, fines and papers. Also the Records page, where the DMV, the
// police and the government look a player up. Only in-game details are ever shown: there are none about the real person.
import { h, getJson, postJson, openDialog, field } from "/js/dialog.js";
import { money } from "/js/money.js";

export const date = (v) => (v ? new Date(typeof v === "number" ? v * 1000 : v).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
export const section = (title, ...kids) => h("section", { class: "bk-sec" }, h("h3", { class: "sx-h", text: title }), ...kids.filter(Boolean));
export const empty = (text) => h("p", { class: "gv-empty", text });
export const badge = (text, kind) => h("span", { class: `gv-badge gv-${kind}`, text });
export const btn = (text, onclick, kind = "secondary") => h("button", { type: "button", class: `btn btn-${kind} btn-sm`, text, onclick });
export const fact = (label, value) => h("div", {}, h("span", { text: label }), h("b", { text: value }));

// The cards look like the plastic ones: numbered fields, a photo and its ghost, a fine pattern and a signature
function cardFace(kind, title, p, number, status, facts) {
  const ok = status === "valid", pic = (cls, size) => (p.head ? h("img", { class: cls, src: p.head, alt: "", width: size, height: size, onerror: (e) => { e.target.hidden = true; } }) : null);
  return h("article", { class: `gid gid-${kind}${ok ? "" : " gid-off"}` },
    h("div", { class: "gid-top" }, h("b", { text: "GALAXYSMP" }), h("span", { text: title })),
    h("div", { class: "gid-row" }, h("div", { class: "gid-left" }, h("span", { class: "gid-photo" }, pic("gid-pic", 84)), h("span", { class: "gid-signed", text: p.name })),
      h("div", { class: "gid-main" }, h("div", {}, h("span", { text: kind === "dl" ? "4d DLN" : "ID NO." }), h("b", { class: "gid-no", text: number })), h("div", {}, h("span", { text: "1 GAMERTAG" }), h("strong", { text: p.name })),
        h("div", { class: "gid-facts" }, ...facts.filter((f) => f && f[1]).map(([a, b]) => h("div", {}, h("span", { text: a }), h("b", { text: b })))))),
    pic("gid-ghost", 54), h("small", { class: "gid-foot", text: "Minecraft server card. Not a real ID." }), ok ? null : h("span", { class: "gdoc-stamp", text: status === "suspended" ? "Suspended" : "Cancelled" }));
}
export const idCard = (p, id) => cardFace("id", "IDENTIFICATION CARD", p, id.number, id.status, [["4a ISS", date(id.issued)], ["4c ISSUED BY", "DMV"]]);
export const licenseCard = (p, l) => cardFace("dl", "DRIVER LICENSE", p, l.number, l.status, [["4a ISS", date(l.issued)], ["9 CLASS", "Cars"], ["12 REST", "None"]]);

export const carRow = (c) => h("article", { class: "gv-card" },
  h("div", { class: "gv-top" }, h("b", { text: c.name }), c.plate ? h("span", { class: "gid-plate", text: c.plate }) : null),
  h("span", { class: "gv-sub", text: [c.insurance ? `Insured: ${c.insurance.plan}${c.insurance.until ? `, paid until ${date(c.insurance.until)}` : ""}` : "Not insured", c.bought ? `bought ${date(c.bought)}` : ""].filter(Boolean).join(" · ") }),
  c.broken || c.atDmv ? h("p", { class: "gv-penalty", text: c.broken ? "It crashed and won't start. Get it fixed at the DMV." : "It's parked at the DMV." }) : null);
export const fineRow = (f) => h("article", { class: "gv-card gfine" }, h("span", { class: "gkick", text: `Citation No. ${f.id}` }),
  h("div", { class: "gv-top" }, h("b", { text: f.reason || "Fine" }), h("b", { class: "gv-price", text: money(f.cents) })),
  h("span", { class: "gv-sub", text: f.due ? `Pay or contest it by ${date(f.due)}` : "Pay or contest it" }));

const row = (title, about, href, label) => h("a", { class: "gme-do", href }, h("span", { class: "gv-main" }, h("b", { text: title }), about ? h("span", { class: "gv-sub", text: about }) : null), h("span", { class: "gme-go", text: label }));
export function mePage({ toast, redraw, gov }) {
  let d = null, biz = null;
  let busy = false;
  const load = async () => {
    if (busy) return;
    busy = true;
    try { [d, biz] = await Promise.all([getJson("/api/government/me"), getJson("/api/government/business").catch(() => null)]); } catch (e) { d = { error: e.message }; }
    busy = false;
    redraw();
  };
  // what this player has to do, or can: filings and votes
  function todo() {
    const g = gov.data(), list = [];
    for (const c of biz?.companies || []) if (["due", "late", "stopped"].includes(c.standing)) list.push(row(`File for ${c.name}`, c.standing === "stopped" ? "It can't sell until you file." : c.standing === "late" ? "It's late. File soon, or its sales stop." : "Its report or tax return is due.", `#/companies/${c.id}`, "File"));
    for (const l of (g?.laws || []).filter((x) => x.status === "voting" && x.myVote === null)) list.push(row(`Vote: ${l.title}`, l.body.length > 90 ? `${l.body.slice(0, 90)}…` : l.body, "#/laws", "Vote"));
    return list;
  }
  const blank = (kind, title, text, label, go) => h("article", { class: `gid gid-${kind} gid-blank` }, h("div", { class: "gid-top" }, h("b", { text: "GALAXYSMP" }), h("span", { text: title })),
    h("div", { class: "gid-row" }, h("div", { class: "gid-left" }, h("span", { class: "gid-photo" }, d.head ? h("img", { class: "gid-pic", src: d.head, alt: "", width: 84, height: 84, onerror: (e) => { e.target.hidden = true; } }) : null)), h("div", { class: "gid-main" }, h("strong", { text: d.name }), h("p", { text }), go ? btn(label, go, "primary") : null)));
  // the front page (/gov/home.js) puts these parts on it
  function todoInto(el) {
    if (!d) { load(); return; }
    if (d.error) { el.append(empty(d.error)); return; }
    if (!d.linked) { el.append(h("p", { class: "sx-warn", text: "Link your Minecraft account first (galaxymc.us > Account > Link) to see your ID and records." })); return; }
    const list = todo(), r = d.record || {};
    if (list.length) el.append(section("For you", h("div", { class: "gme-list" }, ...list)));
    if (r.fines?.length) el.append(section(`Fines to pay (${money(r.fines.reduce((n, f) => n + (f.cents || 0), 0))})`, h("div", { class: "sx-list" }, ...r.fines.map(fineRow)), h("p", { class: "gv-sub", text: "Pay fines in game with /police. You can also contest one there." })));
  }
  function cardsInto(el) {
    if (!d?.linked) return;
    const r = d.record || {}, me = { name: d.name, head: d.head };
    el.append(section("My ID and license", h("div", { class: "gid-grid" },
      d.id ? idCard(me, d.id) : blank("id", "IDENTIFICATION CARD", d.idNeeded ? `Not issued yet. Get it at the DMV in game for ${money(d.idFee)}. You need it to drive, start a company or get a loan.` : "Not issued yet. You'll get it at the DMV in game once its desk is open."),
      r.license ? licenseCard(me, r.license) : blank("dl", "DRIVER LICENSE", "Not issued yet. Pass Driving School in game (/school), then get it at the DMV.")),
      d.id?.status === "cancelled" ? h("p", { class: "sx-warn", text: `Your ID was cancelled${d.id.note ? `: ${d.id.note}` : ""}. Talk to the DMV.` }) : null));
  }
  function recordsInto(el) {
    if (!d?.linked) return;
    const r = d.record || {};
    if (r.cars?.length) el.append(section("My cars", h("div", { class: "gv-grid" }, ...r.cars.map(carRow))));
    if (r.school?.length) el.append(section("Finished courses", h("div", { class: "gid-tags" }, ...r.school.map((s) => badge(s, "good")))));
    if (r.police) el.append(section("My record", r.police.fines || r.police.arrests ? h("div", { class: "gv-facts gid-plain" }, fact("Fines ever", String(r.police.fines)), fact("Arrests", String(r.police.arrests)), fact("Owed now", money(r.police.owed))) : empty("Clean. No fines and no arrests.")));
    if (gov.data()?.requests?.length) gov.papersInto(el);
    if (d.updatedAt) el.append(h("p", { class: "gv-sub", text: `From the game, ${new Date(d.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Changes show here within a minute or two while the server is on.` }));
  }
  return { todoInto, cardsInto, recordsInto, name: () => d?.name || "", reset() { d = null; } };
}

export function recordsPage({ toast, redraw }) {
  let res = null, last = "";
  async function find(name) {
    last = name;
    try { res = await getJson(`/api/government/records?name=${encodeURIComponent(name)}`); } catch (e) { res = { error: e.message }; }
    redraw();
  }
  const act = (title, text, label, path, body, why = true) => () => {
    const reason = h("input", { class: "input", id: "rec-why", maxlength: 160, autocomplete: "off" });
    openDialog({ title, body: h("div", { class: "form" }, h("p", { class: "text-2", style: "margin:0", text }), why ? field("Why?", reason, "They see this.") : null), actions: [{ label: "Cancel" }, { label, kind: "primary", onClick: async () => {
      const r = await postJson(path, { ...body, reason: reason.value }); toast(r.message); await find(last);
    } }] });
  };
  function view(el) {
    const q = h("input", { class: "input", placeholder: "Gamertag (or part of it), ID, license or plate", "aria-label": "Who to look up", maxlength: 32, value: last, autocomplete: "off" });
    el.append(h("form", { class: "gv-check", onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) find(q.value.trim()); } }, q, h("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Look up" })));
    if (!res) { el.append(empty("Look a player up to see their ID, license and cars. What you see depends on where you work.")); return; }
    if (res.error) { el.append(empty(res.error)); return; }
    if (res.matches) {
      el.append(section("Who do you mean?", h("div", { class: "gv-grid" }, ...res.matches.map((m) => h("button", { type: "button", class: "gv-agency", onclick: () => find(m.name) }, m.head ? h("img", { class: "gid-pic", src: m.head, alt: "", width: 46, height: 46, onerror: (e) => { e.target.hidden = true; } }) : null,
        h("span", { class: "gv-main" }, h("b", { text: m.name }), h("span", { class: "gv-sub", text: m.number || "No ID" })))))));
      return;
    }
    const p = res.person, r = p.record, can = res.can.dmv && !res.can.self, L = "/api/government/records/license", I = "/api/government/records/id";
    const who = { name: p.name, head: p.head };
    el.append(h("div", { class: "gid-grid" },
      h("div", { class: "gid-cell" }, p.id ? idCard(who, p.id) : h("article", { class: "gid gid-none" }, h("b", { text: p.name }), h("p", { text: "No ID." })),
        can ? h("div", { class: "sx-extra" }, !p.id ? btn("Give an ID", act(`Give ${p.name} an ID?`, "It's free when you do it here.", "Give it", I, { xuid: p.xuid, action: "issue" }, false), "primary")
          : p.id.status === "valid" ? btn("Cancel the ID", act(`Cancel ${p.name}'s ID?`, "They can't get a license, start a company or borrow until it's valid again.", "Cancel it", I, { xuid: p.xuid, action: "cancel" }))
          : btn("Make it valid again", act(`Give ${p.name} their ID back?`, "It works again right away.", "Do it", I, { xuid: p.xuid, action: "restore" }, false), "primary")) : null),
      h("div", { class: "gid-cell" }, r.license ? licenseCard(who, r.license) : h("article", { class: "gid gid-none" }, h("b", { text: "No driver's license" })),
        can && r.license ? h("div", { class: "sx-extra" }, r.license.status === "valid" ? btn("Suspend", act("Suspend the license?", "They can't drive until you restore it.", "Suspend it", L, { xuid: p.xuid, action: "suspend" })) : btn("Restore", act("Restore the license?", "They can drive again.", "Restore it", L, { xuid: p.xuid, action: "restore" }, false), "primary"),
          btn("Take it away", act("Take the license away?", "They have to get a new one at the DMV.", "Take it away", L, { xuid: p.xuid, action: "revoke" }))) : null)));
    if (p.waiting.length) el.append(h("p", { class: "gv-sub", text: "A change is on its way to the game." }));
    if (r.police) el.append(section("Police record", h("div", { class: "gv-facts gid-plain" }, fact("Fines ever", String(r.police.fines)), fact("Arrests", String(r.police.arrests)), fact("Owes", money(r.police.owed)), fact("Wanted", r.police.wanted ? "Yes" : "No"))));
    if (r.fines?.length) el.append(section("Open fines", h("div", { class: "sx-list" }, ...r.fines.map(fineRow))));
    el.append(section("Cars", r.cars.length ? h("div", { class: "gv-grid" }, ...r.cars.map(carRow)) : empty("No cars.")));
    if (r.school?.length) el.append(section("Finished courses", h("div", { class: "gid-tags" }, ...r.school.map((s) => badge(s, "good")))));
  }
  return { view, find };
}
