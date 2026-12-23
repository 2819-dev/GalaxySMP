// Official papers, drawn the way real ones look: the seal, certificates and permits, the text of a bill or law, and the
// steps an application or a bill goes through. Every paper says it's from a Minecraft server, and only in-game details go on it.
import { h, openDialog } from "/js/dialog.js";

const NS = "http://www.w3.org/2000/svg";
let seals = 0;
const longDate = (v) => (v ? new Date(v).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : "");

// A round seal: a ring with the name around it, and the government's shield in the middle
export function seal(name, size = 96, since = "") {
  const id = `seal${(seals += 1)}`, svg = document.createElementNS(NS, "svg");
  const el = (tag, attrs, parent = svg, text = "") => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; parent.append(e); return e; };
  for (const [k, v] of Object.entries({ viewBox: "0 0 200 200", width: size, height: size, class: "gseal-svg", "aria-hidden": "true" })) svg.setAttribute(k, v);
  el("path", { id, d: "M 100 178 A 78 78 0 1 1 100.1 178", fill: "none" });
  el("circle", { cx: 100, cy: 100, r: 98, fill: "#c9a24b" }); el("circle", { cx: 100, cy: 100, r: 94, fill: "#162e51" });
  el("circle", { cx: 100, cy: 100, r: 66, fill: "#fff", stroke: "#c9a24b", "stroke-width": 3 });
  const words = `${name.toUpperCase()} ★ ${since ? `EST. ${new Date(since).getFullYear()}` : "GALAXYSMP"} ★`;
  const t = el("text", { fill: "#fff", "font-size": words.length > 38 ? 15 : 18, "font-weight": 700, "font-family": "Merriweather, Georgia, serif" });
  el("textPath", { href: `#${id}`, startOffset: 4, textLength: 474, lengthAdjust: "spacing" }, t, words);
  el("path", { d: "M100 48 L138 60 V98 C138 126 120 143 100 152 C80 143 62 126 62 98 V60 Z", fill: "#1a4480", stroke: "#162e51", "stroke-width": 3 });
  for (let i = 0; i < 4; i += 1) el("path", { d: `M${70 + i * 18} 104 V${[133, 143, 143, 133][i]}`, stroke: i % 2 ? "#fff" : "#d83933", "stroke-width": 9 });
  el("path", { d: "M62 98 H138", stroke: "#fff", "stroke-width": 4 });
  el("path", { d: "M100 60 l4.7 9.6 10.6 1.5 -7.7 7.4 1.8 10.5 -9.4 -5 -9.4 5 1.8 -10.5 -7.7 -7.4 10.6 -1.5z", fill: "#fff" });
  return svg;
}

// Where something is in its process. `at` = the step it's on now (steps before it are done); at === steps.length means finished.
export const steps = (list, at, bad = false) => h("ol", { class: "gstep" }, ...list.map((t, i) => h("li", { class: i < at ? "is-done" : i === at ? (bad ? "is-bad" : "is-now") : "", "aria-current": i === at ? "step" : null, text: t })));

const print = () => { document.body.classList.add("gprint"); window.print(); document.body.classList.remove("gprint"); };
const show = (title, paper) => { const { dialog } = openDialog({ title, body: paper, actions: [{ label: "Print", onClick: () => { print(); return false; } }, { label: "Close", kind: "primary" }] }); dialog.classList.add("gdoc-dialog"); };
const smallPrint = "Issued on GalaxySMP, a Minecraft server. It has no value outside the game.";

// A certificate, permit or license. d: { office, title, name, number, lines, facts: [[label, value]], by, byTitle, status: "valid" | a word to stamp on it }
export function certificate(g, d) {
  show(d.title, h("article", { class: "gdoc" },
    h("header", {}, seal(g?.name || "Galaxy Government", 84, g?.since), h("div", {}, h("span", { class: "gdoc-gov", text: g?.name || "Galaxy Government" }), h("b", { class: "gdoc-office", text: d.office }))),
    h("h3", { text: d.title }), h("p", { class: "gdoc-to", text: d.to || "This certifies that" }), h("p", { class: "gdoc-name", text: d.name }), h("p", { class: "gdoc-text", text: d.text }),
    h("dl", {}, ...d.facts.filter((f) => f[1]).map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v })))),
    d.by ? h("div", { class: "gdoc-sign" }, h("span", { text: d.by }), h("small", { text: d.byTitle })) : null,
    d.stamp ? h("span", { class: "gdoc-stamp", text: d.stamp }) : null, h("footer", { text: smallPrint })));
}
// An approved paper from an agency
export const requestPaper = (g, r) => certificate(g, { office: r.agency, title: r.service, name: r.name, to: "Issued to", text: `The ${r.agency} approved this application under the laws of GalaxySMP.`, stamp: { expired: "Expired", revoked: "Revoked" }[r.status],
  facts: [["Number", r.number], ["Issued", longDate(r.decidedAt || r.at)], ["Expires", r.expiresAt ? longDate(r.expiresAt) : "Never"], ["Remarks", r.answer]], by: r.by, byTitle: `For the ${r.agency}` });

// The text of a bill, a public law or an executive order
export const lawName = (l) => (l.how === "order" ? `Executive Order ${l.number}` : ["active", "repealed"].includes(l.status) ? `Public Law ${l.number}` : `Bill ${l.number}`);
export function lawPaper(g, l, penalty) {
  const order = l.how === "order", inForce = l.status === "active" || l.status === "repealed", secs = [["Short title", `This ${order ? "order" : "Act"} may be cited as “${l.title}”.`], [order ? "The order" : "The law", l.body], ["Penalty", penalty || "Breaking it has no set penalty."],
    ["Effective date", inForce ? `In force since ${longDate(l.enactedAt)}.` : "It takes effect on the day it becomes law."]];
  show(lawName(l), h("article", { class: "gdoc gdoc-law" }, h("header", {}, seal(g.name, 84, g.since), h("div", {}, h("span", { class: "gdoc-gov", text: g.name }), h("b", { class: "gdoc-office", text: lawName(l) }))),
    h("h3", { text: order ? l.title : `An Act: ${l.title}` }),
    h("p", { class: "gdoc-text", text: order ? "By the authority vested in me as President by the laws of GalaxySMP, it is ordered:" : "Be it enacted by the players of GalaxySMP:" }),
    ...secs.map(([t, x], i) => h("section", {}, h("b", { text: `Section ${i + 1}. ${t}.` }), h("p", { text: x }))),
    h("dl", {}, ...[[order ? "Issued by" : "Sponsor", l.by], ["Vote", order ? "" : `${l.yes} yes, ${l.no} no`], ["Introduced", order ? "" : longDate(l.at)], ["Veto message", l.note]].filter((f) => f[1]).map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v })))),
    inForce && l.signedBy ? h("div", { class: "gdoc-sign" }, h("span", { text: l.signedBy }), h("small", { text: "President" })) : inForce ? h("p", { class: "gdoc-text", text: "Became law without the President's signature." }) : null,
    { repealed: "Repealed", vetoed: "Vetoed", rejected: "Failed" }[l.status] ? h("span", { class: "gdoc-stamp", text: { repealed: "Repealed", vetoed: "Vetoed", rejected: "Failed" }[l.status] }) : null, h("footer", { text: smallPrint })));
}
