// Control Panel > Moderation > Plot photos: the newest plot photos, remove the troll ones, and stop a player from
// adding photos for a while. Admins can also pause plot photos for everyone.
import { h, openDialog, postJson, getJson, select, field } from "/js/dialog.js";

const HOURS = [["1", "1 hour"], ["6", "6 hours"], ["24", "1 day"], ["72", "3 days"], ["168", "1 week"], ["720", "30 days"], ["0", "Until I allow it again"]];
const when = (d) => new Date(d).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const until = (d) => (new Date(d).getFullYear() > new Date().getFullYear() + 50 ? "until you allow it again" : `until ${when(d)}`);

export function setupPlotPhotos({ loaders, toast }) {
  const root = document.getElementById("plotphotos-root");
  let canSwitch = false;

  // how long, and why (shared by the form and the "Stop adding photos" button on a photo)
  function pauseDialog(name, onDone, extra = {}, picked = "24") {
    const hours = select("pp-hours-d", HOURS, picked);
    const reason = h("input", { class: "input", id: "pp-reason", maxlength: 140, placeholder: "Optional, e.g. Troll pictures" });
    const removeAll = h("input", { type: "checkbox", id: "pp-removeall", checked: true });
    openDialog({
      title: `Stop ${name} from adding plot photos`,
      body: h("div", { class: "form" }, field("Stop adding photos for", hours), field("Reason (they'll see it)", reason),
        h("label", { style: "display:flex;gap:8px;align-items:center;cursor:pointer" }, removeAll, h("span", { text: "Also remove all photos and descriptions from their plots" }))),
      actions: [{ label: "Cancel" }, { label: "Stop adding photos", kind: "danger", onClick: async () => {
        const r = await postJson("/api/panel/plot-photos", { action: "block", ...extra, hours: Number(hours.value), reason: reason.value, removeAll: removeAll.checked });
        toast(r.message); onDone();
      } }],
    });
  }

  async function load(before = 0, into = null) {
    let d;
    try { d = await getJson(`/api/panel/plot-photos${before ? `?before=${before}` : ""}`); } catch (e) { (into || root).replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
    if (into) { into.append(...d.photos.map(card)); more(d, into); return; }
    canSwitch = d.canSwitch;
    const grid = h("div", { class: "pp-grid" }, ...d.photos.map(card));
    root.replaceChildren(top(d), blocksBox(d.blocks), h("h3", { style: "font-size:1rem;margin:22px 0 8px", text: "Newest photos" }),
      d.photos.length ? grid : h("div", { class: "panel empty", text: "Nobody has added plot photos yet." }));
    more(d, grid);
  }

  const reload = () => load();

  function more(d, grid) {
    grid.parentNode?.querySelector(".pp-more")?.remove();
    if (!d.more || !d.photos.length) return;
    const last = d.photos[d.photos.length - 1].id;
    const btn = h("button", { class: "btn btn-secondary pp-more", type: "button", text: "Show older photos", onclick: async () => { btn.remove(); await load(last, grid); } });
    grid.after(btn);
  }

  function top(d) {
    const name = h("input", { class: "input", id: "pp-name", maxlength: 40, placeholder: "Gamertag or website name", autocomplete: "off" });
    const hours = select("pp-hours", HOURS, "24");
    const form = h("form", { class: "toolbar", style: "margin:0;align-items:flex-end;flex-wrap:wrap" },
      h("div", { style: "flex:1;min-width:180px" }, field("Player", name)), field("For", hours), h("button", { class: "btn btn-primary", type: "submit", text: "Stop adding photos" }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!name.value.trim()) { toast("Type the player's name."); return; }
      pauseDialog(name.value.trim(), reload, { name: name.value.trim() }, hours.value);   // the dialog starts with the length picked here
    });
    const sw = canSwitch ? h("button", { class: `btn btn-sm ${d.enabled ? "btn-secondary" : "btn-primary"}`, type: "button", text: d.enabled ? "Pause for everyone" : "Turn back on", onclick: async () => {
      try { const r = await postJson("/api/panel/plot-photos", { action: "switch", on: !d.enabled }); toast(r.message); reload(); } catch (e) { toast(e.message); }
    } }) : null;
    return h("div", {},
      h("div", { class: "panel", style: "display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap" },
        h("div", {}, h("b", { text: d.enabled ? "Plot photos are on" : "Plot photos are paused for everyone" }),
          h("p", { class: "text-3 small", style: "margin:2px 0 0", text: d.enabled ? "Players can add up to 4 photos to each plot. Remove the ones that break the rules, or stop a player from adding more." : "Nobody can add new photos. Players can still remove their own." })), sw),
      h("h3", { style: "font-size:1rem;margin:18px 0 6px", text: "Stop a player adding plot photos" }), form);
  }

  function blocksBox(blocks) {
    if (!blocks.length) return h("p", { class: "text-3 small", style: "margin:8px 0 0", text: "Nobody is stopped from adding plot photos right now." });
    return h("div", { style: "margin-top:14px" }, h("h3", { style: "font-size:1rem;margin:0 0 6px", text: "Stopped from adding photos" }),
      h("div", { class: "stack", style: "gap:6px" }, ...blocks.map((b) => h("div", { class: "panel", style: "display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 14px" },
        h("div", {}, h("b", { text: b.name }), h("span", { class: "text-3 small", text: ` ${until(b.until)}${b.by ? ` · by ${b.by}` : ""}` }), b.reason ? h("div", { class: "text-3 small", text: `Reason: ${b.reason}` }) : null),
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Allow again", onclick: async () => {
          try { const r = await postJson("/api/panel/plot-photos", { action: "unblock", xuid: b.xuid }); toast(r.message); reload(); } catch (e) { toast(e.message); }
        } })))));
  }

  function card(p) {
    const el = h("figure", { class: "pp-card" });
    const img = h("img", { src: `/api/panel/plot-photos/${p.id}/image`, alt: `Photo of ${p.plot}`, loading: "lazy", width: p.w, height: p.h });
    const run = (fn) => async () => { try { const r = await fn(); toast(r.message); reload(); } catch (e) { toast(e.message); } };
    const remove = h("button", { class: "btn btn-danger btn-sm", type: "button", text: "Remove photo", onclick: () => openDialog({
      title: "Remove this photo?", body: h("p", { class: "text-2", text: `${p.owner} gets a notification that a photo was removed.` }),
      actions: [{ label: "Cancel" }, { label: "Remove", kind: "danger", onClick: run(() => postJson("/api/panel/plot-photos", { action: "remove", id: p.id })) }],
    }) });
    const stop = h("button", { class: "btn btn-secondary btn-sm", type: "button", text: p.blockedUntil ? "Stopped" : "Stop adding photos", disabled: Boolean(p.blockedUntil || !p.ownerXuid),
      onclick: () => pauseDialog(p.owner, reload, { xuid: p.ownerXuid }) });
    const rows = [remove, stop];
    if (p.caption) rows.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove description", onclick: run(() => postJson("/api/panel/plot-photos", { action: "clear-caption", plotId: p.plotId })) }));
    el.append(img, h("figcaption", {}, h("b", { text: p.plot }), h("span", { class: "text-3 small", text: ` ${p.owner} · ${when(p.at)}` }),
      p.caption ? h("div", { class: "text-2 small pp-cap", text: `“${p.caption}”` }) : null,
      p.blockedUntil ? h("div", { class: "text-3 small", text: `Stopped ${until(p.blockedUntil)}` }) : null, h("div", { class: "pp-btns" }, ...rows)));
    return el;
  }

  loaders.plotphotos = reload;
}
