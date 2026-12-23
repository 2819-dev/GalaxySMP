// Starting the government (the server owner): its name and look, and the agencies that open with it, on one page.
// Also the President's forms for the government's details and for handing it over.
import { h, postJson, openDialog, field } from "/js/dialog.js";
import { AGENCY_KINDS, KIND_KEYS } from "/js/gov-math.js";
import { section, empty } from "/gov/me.js";

const FIRST = ["dmv", "police", "courts", "licensing", "works"];   // ticked to begin with
const input = (id, attrs = {}) => h("input", { class: "input", id, autocomplete: "off", ...attrs });

export function startPage({ toast, started }) {
  let form = null;
  function build() {
    const name = input("st-name", { maxlength: 28, value: "Galaxy Government" }), code = input("st-code", { maxlength: 5, value: "GOV" }), slogan = input("st-slogan", { maxlength: 60, placeholder: "Optional" }), color = input("st-color", { type: "color", value: "#2457eb" });
    const err = h("p", { class: "form-error", role: "alert" }), go = h("button", { type: "submit", class: "btn btn-primary" });
    const boxes = KIND_KEYS.filter((k) => k !== "custom").map((k) => {
      const K = AGENCY_KINDS[k], box = h("input", { type: "checkbox", id: `st-${k}`, value: k, checked: FIRST.includes(k) });
      return { box, row: h("label", { class: "gst-pick", for: `st-${k}`, style: `--cc:${K.color}` }, box, h("span", { class: "gv-tile", "aria-hidden": "true", text: K.code }),
        h("span", { class: "gv-main" }, h("b", { text: K.example }), h("span", { class: "gv-sub", text: K.about }), h("span", { class: "gv-sub", text: K.income ? `Collects: ${K.income}` : "Paid from the budget" }))) };
    });
    const paint = () => { const n = boxes.filter((b) => b.box.checked).length; go.textContent = n ? `Start it with ${n} ${n === 1 ? "agency" : "agencies"}` : "Start the government"; };
    boxes.forEach((b) => b.box.addEventListener("change", paint)); paint();
    form = h("form", { class: "gst", onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ""; go.disabled = true;
      try {
        const r = await postJson("/api/government/start", { name: name.value, ticker: code.value.trim().toUpperCase(), slogan: slogan.value, color: color.value, agencies: boxes.filter((b) => b.box.checked).map((b) => b.box.value) });
        toast(r.message); form = null; await started();
      } catch (x) { err.textContent = x.message || "Something went wrong."; go.disabled = false; }
    } },
      section("What it's called", h("div", { class: "gst-two" }, field("Name", name), field("Short code", code, "3 to 5 letters")), h("div", { class: "gst-two" }, field("A line under the name", slogan), field("Colour", color))),
      section("Its agencies", h("p", { class: "sx-desc", text: "Each one opens with its papers and prices ready. You can rename, change, add or close them any time." }), h("div", { class: "gv-grid" }, ...boxes.map((b) => b.row))),
      h("div", { class: "gst-go" }, err, go));
  }
  return {
    view(el, owner) {
      if (!owner) { el.append(empty("There's no government yet. When the server owner starts one, its agencies, laws and budget show here. Your ID and companies already work.")); return; }
      if (!form) build();
      el.append(h("section", { class: "bk-hero" }, h("h2", { class: "gv-title", text: "Start the government" }), h("p", { class: "gv-text", text: "You become the President. Taxes, fines and license fees start going into the budget, and you can give officials and directors parts of the work." })), form);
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
