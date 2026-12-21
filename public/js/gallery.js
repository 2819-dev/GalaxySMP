// The Gallery (Community > #Builds > Gallery): every photo from around GalaxySMP in one place, in albums.
// Camera (shots from the Camera app on in-game phones), Screenshots (the Screenshots wall), Builds, Plots (plot photos)
// and Shared in chat (pictures posted in public channels). Filter by player; tap a photo to see it large.
import { h, getJson } from "/js/dialog.js";
import { iconEl } from "/js/site.js";
import { openLightbox } from "/js/lightbox.js";

const ALBUM_ICON = { all: "image", camera: "camera", screenshots: "sparkles", builds: "bricks", plots: "homes", chat: "chat" };
const ALBUM_HINT = {
  all: "Every photo from around GalaxySMP, newest first.",
  camera: "Taken with the Camera app on a phone in game (/phone) and shared to a channel.",
  screenshots: "From the Screenshots wall. Share yours with the button on the Screenshots tab.",
  builds: "Photos of builds posted in #Builds.",
  plots: "Photos players added to their plots on the Server Map.",
  chat: "Pictures shared in the community channels.",
};
const day = (d) => new Date(d).toLocaleDateString([], { month: "short", day: "numeric", year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

export function renderGallery(box, { toast } = {}) {
  let album = "all", player = "", next = null, items = [], busy = false;
  const chips = h("div", { class: "gal-albums", role: "group", "aria-label": "Albums" });
  const search = h("input", { class: "input gal-search", type: "search", placeholder: "Filter by player", "aria-label": "Show one player's photos", maxlength: 32 });
  const hint = h("p", { class: "text-3 small gal-hint" });
  const grid = h("div", { class: "gal-grid" });
  const more = h("button", { class: "btn btn-secondary btn-sm gal-more", type: "button", text: "Load more", hidden: true });
  box.replaceChildren(h("div", { class: "panel cx-intro gal-top" },
    h("div", { class: "gal-head" }, h("div", {}, h("h3", { class: "gal-title", text: "Gallery" }), hint), search), chips), grid, more);

  const ALBUMS = [["all", "Everything"], ["camera", "Camera"], ["screenshots", "Screenshots"], ["builds", "Builds"], ["plots", "Plots"], ["chat", "Shared in chat"]];
  const drawChips = () => chips.replaceChildren(...ALBUMS.map(([k, label]) => h("button", { class: "gal-chip", type: "button", "aria-pressed": String(k === album),
    onclick: () => { if (album === k) return; album = k; drawChips(); load(true); } }, iconEl(ALBUM_ICON[k]), label)));
  drawChips();

  let t = null;
  search.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { player = search.value.trim(); load(true); }, 350); });
  more.addEventListener("click", () => load(false));

  async function load(fresh) {
    if (busy) return;
    busy = true;
    hint.textContent = ALBUM_HINT[album];
    if (fresh) { items = []; next = null; grid.replaceChildren(...Array.from({ length: 8 }, () => h("div", { class: "gal-tile skeleton" }))); }
    const q = new URLSearchParams({ album });
    if (player) q.set("player", player);
    if (!fresh && next) q.set("before", next);
    let d;
    try { d = await getJson(`/api/gallery?${q}`); } catch (e) { busy = false; grid.replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
    busy = false;
    const seen = new Set(items.map((x) => x.key));
    items = [...items, ...d.items.filter((x) => !seen.has(x.key))];
    next = d.next;
    more.hidden = !next;
    if (!items.length) {
      grid.replaceChildren(h("div", { class: "panel empty gal-empty", text: player ? `No photos from ${player} here yet.` : album === "camera"
        ? "No Camera photos yet. Buy a phone with /phone in game, open Camera, take a photo and share it to a channel."
        : "No photos here yet." }));
      return;
    }
    grid.replaceChildren(...items.map((it, i) => tile(it, i)));
  }

  function tile(it, i) {
    const img = h("img", { src: it.src, alt: it.caption || `Photo by ${it.by}`, loading: "lazy", decoding: "async", width: it.w, height: it.h });
    img.addEventListener("error", () => b.remove(), { once: true });
    const b = h("button", { class: "gal-tile", type: "button", "aria-label": `${it.caption || "Photo"} by ${it.by}, ${day(it.at)}` }, img,
      h("span", { class: "gal-cap" }, h("b", { text: it.by }), h("span", { text: `${it.where} · ${day(it.at)}` })));
    b.addEventListener("click", () => openLightbox(items.map((x) => ({ src: x.src, alt: [x.caption, `by ${x.by}`, x.where, day(x.at)].filter(Boolean).join(" · ") })), i));
    return b;
  }

  load(true);
  return { reload: () => load(true), toast };
}
