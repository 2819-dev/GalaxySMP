// Towns, businesses, landmarks and player places on the server map: their cards, and adding or editing a place.
import { h, openDialog, getJson, postJson, field } from "/js/dialog.js";
import { toast } from "/js/site.js";
import { visit } from "/js/map-plot.js";

export const KIND_NAME = { town: "Town", landmark: "Landmark", business: "Business", place: "Player place" };

// A town's card: motto, mayor, members, and a link to the town in Community > #Town Chat.
export function townCard(t) {
  openDialog({
    title: t.name,
    body: h("div", { class: "form" },
      t.motto ? h("p", { class: "text-2", style: "margin:0", text: `“${t.motto}”` }) : null,
      h("p", { class: "text-3 small", style: "margin:0", text: [t.mayor ? `Mayor ${t.mayor}` : "No mayor right now", `${t.members} member${t.members === 1 ? "" : "s"}`, `${t.plots} town plot${t.plots === 1 ? "" : "s"}`, `X ${t.x}, Z ${t.z}`].join(" · ") })),
    actions: [{ label: "Close" }, { label: "Open the town", onClick: () => { location.href = `/community#town-chat/${t.id}`; } },
      { label: "Visit in game", kind: "primary", onClick: () => visit("spot", `${t.x},${t.z}`) }],
  });
}

// A landmark, business or player place.
export function placeCard(p, onChange) {
  const sub = p.kind === "business" && p.company ? `${p.company.emoji ? `${p.company.emoji} ` : ""}${p.company.name}` : KIND_NAME[p.kind];
  const actions = [{ label: "Close" }];
  if (p.canEdit) actions.unshift({ label: "Edit", onClick: () => { editPlace(p, onChange); } });
  if (p.kind === "business" && p.company) actions.push({ label: "See the business", onClick: () => { location.href = `/biz/#/c/${p.company.id}`; } });
  actions.push({ label: "Visit in game", kind: "primary", onClick: () => visit("spot", `${p.x},${p.z}`) });
  openDialog({
    title: p.name,
    body: h("div", { class: "form" },
      h("span", { class: `mpl-kind mpl-${p.kind}`, text: sub }),
      p.about ? h("p", { class: "text-2", style: "margin:0", text: p.about }) : null,
      h("p", { class: "text-3 small", style: "margin:0", text: `${p.kind === "landmark" ? "Official landmark" : `Added by ${p.by}`} · X ${p.x}, Z ${p.z}` })),
    actions,
  });
}

// Add a place at a spot picked on the map.
export async function addPlace(x, z, onChange) {
  let o;
  try { o = await getJson("/api/map/places/options"); } catch (e) { toast(e.message); return; }
  if (!o.linked && !o.staff) { toast("Link your Minecraft account first (Account settings > Link)."); return; }
  const kinds = [];
  if (o.placesLeft > 0 || o.staff) kinds.push(["place", "Place to visit", "A build, a farm, a view, anything worth a visit."]);
  if (o.companies.length) kinds.push(["business", "My business", "Where your company is, so customers can find it."]);
  if (o.staff) kinds.push(["landmark", "Landmark", "An official place, shown with a gold star."]);
  if (!kinds.length) { toast(`You already have ${o.maxPlaces} places on the map. Remove one first.`); return; }
  let kind = kinds[0][0];
  const list = h("div", { class: "mp-vis" });
  const company = h("select", { class: "input", id: "mpl-company" }, ...o.companies.map((c) => h("option", { value: String(c.id), text: `${c.emoji ? `${c.emoji} ` : ""}${c.name}` })));
  const companyField = field("Business", company);
  const draw = () => {
    list.replaceChildren(...kinds.map(([k, name, text]) => {
      const b = h("button", { class: "mp-vis-opt", type: "button", role: "radio", "aria-checked": String(kind === k) }, h("b", { text: name }), h("span", { class: "text-3 small", text }));
      b.addEventListener("click", () => { kind = k; draw(); });
      return b;
    }));
    companyField.hidden = kind !== "business";
  };
  draw();
  const name = h("input", { class: "input", id: "mpl-name", maxlength: 40, placeholder: "e.g. Sky Bridge" });
  const about = h("textarea", { class: "input", id: "mpl-about", rows: 2, maxlength: 200, placeholder: "What's there? (optional)" });
  openDialog({
    title: "Add a place to the map",
    body: h("div", { class: "form" }, kinds.length > 1 ? list : null, companyField, field("Name", name), field("Description", about),
      h("p", { class: "text-3 small", style: "margin:0", text: `At X ${x}, Z ${z}. Everyone who opens the map can see it and visit it.${kind === "place" && !o.staff ? ` You can have ${o.maxPlaces} places.` : ""}` })),
    actions: [{ label: "Cancel" }, { label: "Add to the map", kind: "primary", onClick: async () => {
      const r = await postJson("/api/map/places", { kind, name: name.value, about: about.value, x, z, companyId: kind === "business" ? Number(company.value) : null });
      toast(r.message); onChange?.();
    } }],
  });
  setTimeout(() => name.focus(), 50);
}

function editPlace(p, onChange) {
  const name = h("input", { class: "input", id: "mpl-name", maxlength: 40 });
  name.value = p.name;
  const about = h("textarea", { class: "input", id: "mpl-about", rows: 2, maxlength: 200 });
  about.value = p.about || "";
  openDialog({
    title: `Edit ${p.name}`,
    body: h("div", { class: "form" }, field("Name", name), field("Description", about),
      h("p", { class: "text-3 small", style: "margin:0", text: "To move it, remove it and add it again at the new spot." })),
    actions: [
      { label: "Remove from the map", kind: "danger", onClick: async () => {
        const r = await postJson(`/api/map/places/${p.id}`, { action: "remove" });
        toast(r.message); onChange?.();
      } },
      { label: "Cancel" },
      { label: "Save", kind: "primary", onClick: async () => {
        const r = await postJson(`/api/map/places/${p.id}`, { action: "edit", name: name.value, about: about.value });
        toast(r.message); onChange?.();
      } },
    ],
  });
}
