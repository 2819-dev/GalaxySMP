// Starting the government (the server owner): its name and look, and the agencies that open with it, on one page.
// Also the President's forms for the government's details and for handing it over.
import { h, postJson, openDialog, field } from "/js/dialog.js";
import { money } from "/js/money.js";
import { AGENCY_KINDS, KIND_KEYS, READY_LAWS } from "/js/gov-math.js";
import { emblem, glyph } from "/gov/art.js";

const FIRST = ["dmv", "police", "courts", "licensing", "works"];   // ticked to begin with
const input = (id, attrs = {}) => h("input", { class: "input", id, autocomplete: "off", ...attrs });

const LINES = [["custom", "You're the President", "Sign bills, appoint officials and pick who runs each agency."], ["licensing", "Money comes in", "Taxes, fines and license fees fill the public budget."], ["courts", "Players take part", "They vote on bills, sign petitions, apply for papers and work for agencies."]];
export function startPage({ toast, started }) {
  let form = null;
  function build() {
    const name = input("st-name", { maxlength: 28, value: "Galaxy Government" }), slogan = input("st-slogan", { maxlength: 60, placeholder: "Optional" }), color = input("st-color", { type: "color", value: "#1a4480" });
    const err = h("p", { class: "form-error", role: "alert" }), go = h("button", { type: "submit", class: "btn btn-primary btn-lg", text: "Start the government" }), sum = h("p", { class: "gv-sub" });
    const boxes = KIND_KEYS.filter((k) => k !== "custom").map((k) => {
      const K = AGENCY_KINDS[k], box = h("input", { type: "checkbox", id: `st-${k}`, value: k, checked: FIRST.includes(k) });
      return { box, row: h("label", { class: "gst-pick", for: `st-${k}` }, box, emblem(k, K.color, 46),
        h("span", { class: "gv-main" }, h("b", { text: K.example }), h("span", { class: "gv-sub", text: K.about }), h("span", { class: "gv-sub", text: K.income ? `Collects: ${K.income}` : "Paid from the budget" }))) };
    });
    const laws = READY_LAWS.map((l) => { const box = h("input", { type: "checkbox", id: `st-l-${l.key}`, value: l.key, checked: true });
      return { box, row: h("label", { class: "gst-pick", for: `st-l-${l.key}` }, box, h("span", { class: "gv-main" }, h("b", { text: l.title }), h("span", { class: "gv-sub", text: l.body }), h("span", { class: "gv-sub", text: `Penalty: ${money(l.fine)}${l.jail ? ` and ${l.jail} minutes in jail` : ""}` }))) }; });
    const picked = (list) => list.filter((b) => b.box.checked).map((b) => b.box.value);
    const paint = () => { const a = picked(boxes).length, l = picked(laws).length; sum.textContent = `Opens with ${a} ${a === 1 ? "agency" : "agencies"} and ${l} ${l === 1 ? "law" : "laws"}. You can change all of it later.`; };
    [...boxes, ...laws].forEach((b) => b.box.addEventListener("change", paint)); paint();
    form = h("form", { class: "gst", onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ""; go.disabled = true;
      try {
        const r = await postJson("/api/government/start", { name: name.value, slogan: slogan.value, color: color.value, agencies: picked(boxes), laws: picked(laws) });
        toast(r.message); form = null; await started();
      } catch (x) { err.textContent = x.message || "Something went wrong."; go.disabled = false; }
    } },
      h("section", { class: "gst-hero" }, h("div", {}, h("h2", { text: "Your government is ready to start" }), h("p", { text: "Everything is set up already. One tap and it's running." }), go, err, sum)),
      h("div", { class: "gst-lines" }, ...LINES.map(([ic, t, about]) => h("div", {}, h("span", { class: "gsvc-ic" }, glyph(ic, 26)), h("b", { text: t }), h("span", { class: "gv-sub", text: about })))),
      h("details", { class: "gst-more" }, h("summary", { text: "Change its name and look" }), field("Name", name), h("div", { class: "gst-two" }, field("A line under the name", slogan), field("Colour", color))),
      h("details", { class: "gst-more" }, h("summary", { text: "Pick its agencies" }), h("div", { class: "gv-grid" }, ...boxes.map((b) => b.row))),
      h("details", { class: "gst-more" }, h("summary", { text: "Pick its first laws" }), h("p", { class: "sx-desc", text: "You sign these as executive orders when you start. You can repeal any of them." }), h("div", { class: "gv-grid" }, ...laws.map((b) => b.row))));
  }
  return {
    view(el, owner) {
      if (!owner) { el.append(h("section", { class: "gst-hero" }, h("div", {}, h("h2", { text: "Coming soon" }), h("p", { text: "The server owner hasn't started the government yet. When it opens, you can vote on laws, apply for papers and work for an agency. Your ID and companies already work." }), h("a", { class: "btn btn-primary", href: "#/home", text: "See what you can do now" })))); return; }
      if (!form) build();
      el.append(form);
    },
  };
}

export function detailsDialog(g, save) {
  const name = input("gd-name", { maxlength: 28, value: g.name }), slogan = input("gd-slogan", { maxlength: 60, value: g.slogan || "" }), color = input("gd-color", { type: "color", value: g.color });
  openDialog({ title: "The government's details", body: h("div", { class: "bk-form" }, field("Name", name), field("A line under the name", slogan), field("Colour", color)),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => save("/api/government/settings", { name: name.value, slogan: slogan.value, color: color.value }) }] });
}
export function handOverDialog(g, save) {
  const to = input("gd-to", { placeholder: "Gamertag", maxlength: 32 });
  openDialog({ title: "Make someone else President", body: h("div", { class: "bk-form" }, h("p", { class: "gv-text", text: `They get ${g.name}, its money and every agency. Only they, or the server owner, can hand it back.` }), field("Player", to)),
    actions: [{ label: "Cancel" }, { label: "Hand it over", kind: "danger", onClick: () => save("/api/government/handover", { to: to.value }) }] });
}
