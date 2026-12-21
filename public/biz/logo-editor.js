// The logo maker's editor. openEditor({ box, design, company, home, done, toast }) fills `box`.
// A logo is a small recipe (spec); every control changes one part of it, and logo-render.js draws it.
import { h, postJson } from "/js/dialog.js";
import { ICON_GROUPS, ICONS } from "/biz/logo-icons.js";
import { BACKS, BORDERS, CURSIVE, DEFAULT, EFFECTS, FONTS, LAYOUTS, PALETTES, RATIOS, SHAPES, TRIMS, drawLogo, effectColor, fixColors, loadFonts, normSpec, readable, secondBack, toUpload } from "/biz/logo-render.js";
import { iconsFor, ideasFor, searchIcons } from "/biz/logo-ideas.js";
import { openPixels } from "/biz/logo-pixels.js";

const svgIcon = (id, size = 24) => { const s = h("span", { class: "lm-ico", "aria-hidden": "true" }); s.innerHTML = `<svg viewBox="0 0 256 256" width="${size}" height="${size}" fill="currentColor"><path d="${ICONS[id]}"/></svg>`; return s; };
const TABS = [["ideas", "Ideas"], ["words", "Words"], ["icon", "Icon"], ["layout", "Layout"], ["colors", "Colors"], ["back", "Background"]];
const SCENES = { wall: "On a wall", hang: "Hanging", small: "Small sizes" };

export function openEditor({ box, design, company, home, done, toast }) {
  const first = iconsFor(company?.name, company?.industry);
  let s = normSpec(design?.spec || { ...DEFAULT, name: company?.name || "", icon: first.hits[0] || first.rest[0] });
  let tab = design ? "words" : "ideas", scene = "wall", ideas = null, turn = 0, query = "";
  const keep = { icon: false, colors: false, letters: false };
  const opened = JSON.stringify(s);

  // ---------- changes, undo and redo ----------
  let past = [], next = [], lastKey = "", lastAt = 0;
  const change = (patch, key = "") => {
    const now = Date.now();
    if (!key || key !== lastKey || now - lastAt > 900) { past.push(s); if (past.length > 100) past.shift(); }   // typing or dragging is one step
    lastKey = key; lastAt = now; next = [];
    s = normSpec({ ...s, ...patch }); refresh(key);
  };
  const step = (from, to) => { if (!from.length) return; to.push(s); s = from.pop(); lastKey = ""; refresh(); };

  // ---------- the preview ----------
  const big = h("canvas", { class: "lm-big", role: "img", "aria-label": "Your logo" }), show = h("canvas", { class: "lm-wall", width: 720, height: 340, role: "img" });
  const warn = h("div", { class: "lm-warn", role: "status" }), err = h("p", { class: "form-error", role: "alert" });
  const undoBtn = h("button", { type: "button", class: "btn btn-secondary", text: "Undo", onclick: () => step(past, next) }), redoBtn = h("button", { type: "button", class: "btn btn-secondary", text: "Redo", onclick: () => step(next, past) });
  const scenes = h("div", { class: "lm-chips lm-scenes", role: "group", "aria-label": "Preview" });
  const draw = async () => {
    const mine = ++turn; await loadFonts(s);
    if (mine !== turn) return;
    drawLogo(big, s); big.classList.toggle("clear", s.clear);
    show.setAttribute("aria-label", `Your logo: ${SCENES[scene].toLowerCase()}`); drawScene(show, big, scene);
    const bad = readable(s);
    warn.replaceChildren(...(bad ? [h("span", { text: bad }), h("button", { type: "button", class: "btn btn-secondary", text: "Fix the colors", onclick: () => change(fixColors(s)) })] : []));
  };
  const paintScenes = () => scenes.replaceChildren(...Object.entries(SCENES).map(([id, label]) => h("button", { type: "button", class: "lm-chip", "aria-pressed": String(scene === id), text: label, onclick: () => { scene = id; paintScenes(); draw(); } })));

  // ---------- controls ----------
  let paints = [], later = 0;
  const live = (fn) => { paints.push(fn); fn(); };
  const f = (label, ...kids) => h("div", { class: "lm-f" }, h("span", { text: label }), ...kids);
  const chips = (key, options) => {
    const row = h("div", { class: "lm-chips" });
    const btns = Object.entries(options).map(([id, o]) => { const b = h("button", { type: "button", class: "lm-chip", onclick: () => change({ [key]: id }), text: Array.isArray(o) ? o[0] : o }); if (key === "font") { b.style.fontFamily = `${FONTS[id][1]}, var(--font)`; b.style.fontWeight = FONTS[id][3]; } return [id, b]; });
    row.append(...btns.map(([, b]) => b)); live(() => btns.forEach(([id, b]) => b.setAttribute("aria-pressed", String(s[key] === id)))); return row;
  };
  // the player's own logo drawn small with each choice
  const thumbs = (key, options) => {
    const row = h("div", { class: `lm-thumbs r-${s.ratio}` });
    const items = Object.entries(options).map(([id, label]) => { const cv = h("canvas", { "aria-hidden": "true" }); return [id, cv, h("button", { type: "button", class: "lm-thumb", onclick: () => change({ [key]: id }) }, cv, h("span", { text: label }))]; });
    row.append(...items.map(([, , b]) => b));
    live(() => { row.className = `lm-thumbs r-${s.ratio}`; for (const [id, cv, b] of items) { b.setAttribute("aria-pressed", String(s[key] === id)); drawLogo(cv, { ...s, [key]: id }, 0.28); } });
    return row;
  };
  const text = (key, max, placeholder, label) => { const i = h("input", { class: "input", maxlength: max, placeholder, "aria-label": label }); i.addEventListener("input", () => change({ [key]: i.value }, key)); live(() => { if (document.activeElement !== i || i.value.trim() !== s[key].trim()) i.value = s[key]; }); return i; };
  const slide = (key, lo, hi, label, stepBy = 5) => { const i = h("input", { type: "range", min: lo, max: hi, step: stepBy, "aria-label": label }); i.addEventListener("input", () => change({ [key]: Number(i.value) }, key)); live(() => { i.value = s[key]; }); return h("label", { class: "lm-slide" }, h("span", { text: label }), i); };
  const check = (key, label) => { const i = h("input", { type: "checkbox" }); i.addEventListener("change", () => change({ [key]: i.checked })); live(() => { i.checked = s[key]; }); return h("label", { class: "lm-check" }, i, h("span", { text: label })); };
  const joined = (el) => { live(() => { el.hidden = CURSIVE.has(s.font); }); return el; };   // joined letters have no capitals style or spacing
  const color = (key, label, auto) => {
    const i = h("input", { type: "color" }); i.addEventListener("input", () => change({ [key]: i.value }, key)); live(() => { i.value = s[key] || auto(s); });
    return h("label", { class: "lm-col" }, i, h("span", { text: label }));
  };

  // ---------- the parts ----------
  const views = {
    ideas() {
      const grid = h("div", { class: "lm-ideas" });
      const more = () => { ideas = ideasFor(s, company?.industry, 12, keep); fill(); };
      const fill = () => grid.replaceChildren(...ideas.map((o, i) => h("button", { type: "button", class: `lm-idea r-${o.ratio}`, "aria-label": `Idea ${i + 1}: ${LAYOUTS[o.layout]}`, onclick: () => { change(o); if (matchMedia("(max-width: 860px)").matches) box.scrollIntoView({ block: "start", behavior: "smooth" }); } }, drawLogo(h("canvas"), o, 0.42))));
      const hold = (key, label) => { const i = h("input", { type: "checkbox", checked: keep[key] }); i.addEventListener("change", () => { keep[key] = i.checked; more(); }); return h("label", { class: "lm-check" }, i, h("span", { text: label })); };
      let named = s.name;
      loadFonts().then(() => { if (!ideas) more(); else fill(); });
      paints.push(() => { if (s.name !== named) { named = s.name; ideas = ideasFor(s, company?.industry, 12, keep); fill(); } });
      return [f("Name", text("name", 28, "Your business name", "Name")), h("p", { class: "lm-hint", text: "Tap one to start from it, then change anything you like." }), grid,
        h("div", { class: "lm-btns lm-more" }, h("button", { type: "button", class: "btn btn-primary", text: "Show me more", onclick: more }), h("span", { class: "lm-hint", text: "Keep my:" }), hold("icon", "Icon"), hold("colors", "Colors"), hold("letters", "Letters"))];
    },
    words: () => [(() => { const none = h("div", { class: "lm-warn" }, h("span", { text: "This layout only shows the icon." }), h("button", { type: "button", class: "btn btn-secondary", text: "Add the name", onclick: () => change({ layout: "stack" }) })); live(() => { none.hidden = s.layout !== "mark"; }); return none; })(),
      f("Name", text("name", 28, "Your business name", "Name")), f("Tagline (optional)", text("tag", 40, "Fresh bread every day", "Tagline")), f("Letters", chips("font", FONTS), joined(check("caps", "All capitals"))),
      f("Effect", thumbs("fx", EFFECTS)), f("Size and spacing", slide("tsz", 50, 100, "Letter size"), joined(slide("sp", 0, 30, "Space between letters", 1))), f("Beside the tagline", chips("trim", TRIMS))],
    icon() {
      const grid = h("div", { class: "lm-icons" }), find = h("input", { class: "input", type: "search", placeholder: "Search icons, like bread or car", "aria-label": "Search icons", value: query });
      const btn = (id) => h("button", { type: "button", class: "lm-icon", "data-id": id, title: id.replace(/-/g, " "), "aria-label": id.replace(/-/g, " "), onclick: () => change({ mark: "icon", icon: id }) }, svgIcon(id));
      const mark = () => grid.querySelectorAll("[data-id]").forEach((b) => b.setAttribute("aria-pressed", String(s.mark === "icon" && b.dataset.id === s.icon)));
      const fill = () => {
        const hits = searchIcons(query), { hits: fits } = iconsFor(s.name, company?.industry);
        const parts = hits ? [["", hits]] : [...(fits.length ? [["For your name", fits]] : []), ...ICON_GROUPS];
        grid.replaceChildren(...(hits && !hits.length ? [h("p", { class: "lm-hint", text: "No icon matches that. Try another word, or draw your own." })] : parts.flatMap(([label, ids]) => [label ? h("small", { text: label }) : null, ...ids.map(btn)]).filter(Boolean))); mark();
      };
      find.addEventListener("input", () => { query = find.value; fill(); }); fill(); paints.push(mark);
      const kind = h("div", { class: "lm-chips" }), own = h("canvas", { width: 512, height: 512 });
      const trace = (n) => { const c = own.getContext("2d", { willReadFrequently: true }); c.clearRect(0, 0, 512, 512); c.save(); c.scale(2, 2); c.fill(new Path2D(ICONS[s.icon])); c.restore();
        const d = c.getImageData(0, 0, 512, 512).data, b = 512 / n; let out = "";
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let sum = 0; for (let j = 1; j < 8; j++) for (let i = 1; i < 8; i++) sum += d[(Math.floor((y + j / 8) * b) * 512 + Math.floor((x + i / 8) * b)) * 4 + 3]; out += sum / 49 > 120 ? "#" : "."; } return out; };
      const drawOwn = () => openPixels({ start: s.px, colors: s.layout === "seal" || ((s.shape === "none" || s.shape === "ring") && !["badge", "crest", "split"].includes(s.layout)) ? [s.sc, s.ic, s.tc] : [s.ic, s.sc, s.tc], trace, onDone: (px) => change({ px, mark: "pixels" }) });
      live(() => kind.replaceChildren(...[["icon", "Icon"], ["letters", "Initials"], ["pixels", s.px ? "My drawing" : "Draw your own"]].map(([id, label]) => h("button", { type: "button", class: "lm-chip", "aria-pressed": String(s.mark === id), text: label, onclick: () => (id === "pixels" && !s.px ? drawOwn() : change({ mark: id })) })), s.px ? h("button", { type: "button", class: "lm-chip", text: "Edit my drawing", onclick: drawOwn }) : ""));
      const initials = f("Initials", text("ini", 3, "Leave empty to use the name", "Initials")); live(() => { initials.hidden = s.mark !== "letters"; });
      const none = h("div", { class: "lm-warn" }, h("span", { text: "This layout only shows the name." }), h("button", { type: "button", class: "btn btn-secondary", text: "Add an icon", onclick: () => change({ layout: "stack" }) }));
      const shapes = f("Shape behind it", thumbs("shape", SHAPES)); live(() => { none.hidden = s.layout !== "word"; shapes.hidden = ["word", "badge", "crest"].includes(s.layout); });
      return [none, f("Picture", kind), initials, shapes, slide("isz", 60, 140, "Icon size"), f("Icons", find, grid)];
    },
    layout: () => [f("Size", chips("ratio", RATIOS)), f("Layout", thumbs("layout", LAYOUTS))],
    colors() {
      const pals = h("div", { class: "lm-pals" }, ...PALETTES.map(([bg, sc, ic, tc], i) => h("button", { type: "button", class: "lm-pal", "aria-label": `Colors ${i + 1}`, onclick: () => change({ bg, sc, ic, tc, bg2: "", ec: "" }) }, h("i", { style: `background:${bg}` }), h("i", { style: `background:${sc}` }), h("i", { style: `background:${tc}` }))));
      const effect = color("ec", "Effect", (x) => effectColor(x)), two = color("bg2", "Pattern", (x) => secondBack(x));
      live(() => { effect.hidden = s.fx === "none"; two.hidden = s.bgs === "solid"; });
      return [f("Color sets", pals), f("Your own", h("div", { class: "lm-cols" }, color("bg", "Background"), color("sc", "Shape"), color("ic", "Icon"), color("tc", "Text"), effect, two),
        h("div", { class: "lm-btns" }, h("button", { type: "button", class: "btn btn-secondary", text: "Swap light and dark", onclick: () => change({ bg: s.tc, tc: s.bg, bg2: "", ec: "" }) })))];
    },
    back() { const line = f("Border", thumbs("border", BORDERS)); live(() => { line.hidden = ["badge", "seal", "crest"].includes(s.layout); }); return [f("Background", thumbs("bgs", BACKS)), check("clear", "See-through background"), line]; },
  };
  const tabs = h("div", { class: "lm-tabs", role: "tablist", "aria-label": "Parts of the logo" }), pane = h("div", { class: "lm-pane", role: "tabpanel" });
  const openTab = (id) => {
    tab = id; paints = [];
    tabs.replaceChildren(...TABS.map(([t, label]) => h("button", { type: "button", role: "tab", class: "lm-tab", "aria-selected": String(t === tab), text: label, onclick: () => { openTab(t); tabs.querySelector('[aria-selected="true"]').focus({ preventScroll: true }); } })));
    pane.replaceChildren(...views[id]());
  };
  function refresh(key) {
    undoBtn.disabled = !past.length; redoBtn.disabled = !next.length; draw();
    clearTimeout(later); later = setTimeout(() => paints.forEach((p) => p()), key ? 140 : 0);   // the small previews wait until typing or dragging pauses
  }

  // ---------- saving ----------
  const useIt = h("input", { type: "checkbox", checked: true });
  const save = async (asNew) => {
    err.textContent = "";
    const btns = bar.querySelectorAll("button"); btns.forEach((b) => (b.disabled = true));
    try {
      await draw(); await loadFonts(s); drawLogo(big, s);
      const image = await toUpload(big, big.width, big.height);
      const r = await postJson("/api/biz/designs", { id: asNew ? undefined : design?.id, kind: "logo", name: s.name || company?.name || "Logo", spec: s, image, companyId: company?.id, use: company ? useIt.checked : false });
      done(r); box.scrollIntoView({ block: "start" });
    } catch (e) { err.textContent = e.message || "That didn't save. Try again."; }
    finally { btns.forEach((b) => (b.disabled = false)); }
  };
  const download = () => { h("a", { href: big.toDataURL("image/png"), download: `${(s.name || "logo").replace(/[^\w-]+/g, "-").toLowerCase()}.png` }).click(); toast?.("Saved to your downloads."); };
  let sure = 0;
  const cancel = (e) => { if (JSON.stringify(s) !== opened && Date.now() - sure > 4000) { sure = Date.now(); e.currentTarget.textContent = "Leave without saving?"; const b = e.currentTarget; setTimeout(() => { b.textContent = "Cancel"; }, 4000); } else home(); };
  const bar = h("div", { class: "lm-btns lm-save" }, h("button", { type: "button", class: "btn btn-primary", text: "Save logo", onclick: () => save(false) }),
    design ? h("button", { type: "button", class: "btn btn-secondary", text: "Save as a new one", onclick: () => save(true) }) : null,
    h("button", { type: "button", class: "btn btn-secondary", text: "Download", onclick: download }), h("button", { type: "button", class: "btn btn-secondary", text: "Cancel", onclick: cancel }));

  box.replaceChildren(h("section", { class: "biz-card" },
    h("header", { class: "biz-card-head" }, h("h2", { text: design ? "Edit your logo" : "Make a logo" }), h("div", { class: "lm-btns" }, undoBtn, redoBtn)),
    h("div", { class: "lm-edit" },
      h("div", { class: "lm-left" }, h("div", { class: "lm-stage" }, big), warn, scenes, show, company ? h("label", { class: "lm-check" }, useIt, h("span", { text: `Use as ${company.name}'s logo` })) : null, err, bar),
      h("div", { class: "lm-right" }, tabs, pane))));
  paintScenes(); undoBtn.disabled = redoBtn.disabled = true; draw();
  openTab(tab);
  loadFonts().then(() => paints.forEach((p) => p()));   // the previews again once every font is here
}

// ---------- how it looks in use ----------
function bricks(c, W, H) {
  c.fillStyle = "#7d7d7d"; c.fillRect(0, 0, W, H);
  for (let y = 0; y * 24 < H; y++) for (let x = -1; x * 48 < W; x++) {
    const ox = x * 48 + (y % 2 ? 24 : 0), n = (x * 7 + y * 13 + 40) % 5;
    c.fillStyle = ["#7a7a7a", "#757575", "#808080", "#787878", "#727272"][n]; c.fillRect(ox + 1, y * 24 + 1, 46, 22);
    c.fillStyle = "rgba(255,255,255,.10)"; c.fillRect(ox + 1, y * 24 + 1, 46, 3); c.fillStyle = "rgba(0,0,0,.16)"; c.fillRect(ox + 1, y * 24 + 20, 46, 3);
  }
}
export function drawScene(cv, logo, scene = "wall") {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height, B = 48, ratio = logo.width / logo.height;   // B: pixels per block
  c.imageSmoothingQuality = "high";
  if (scene === "small") {   // light and dark, at the sizes used on lists, receipts and tabs
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, W, H / 2); c.fillStyle = "#181b25"; c.fillRect(0, H / 2, W, H / 2);
    for (const row of [0, 1]) { const mid = H * (0.25 + row * 0.5), sizes = [128, 72, 44, 26]; let x = (W - sizes.reduce((a, t) => a + t * Math.max(1, ratio), 0) - 44 * 3) / 2, k = 1; if (x < 20) { k = (W - 40 - 132) / (W - 2 * x - 132); x = 20; }
      for (const t of sizes) { const w = t * Math.max(1, ratio) * k, hh = w / ratio; c.drawImage(logo, x, mid - hh / 2, w, hh); x += w + 44; } }
    return;
  }
  bricks(c, W, H);
  const hang = scene === "hang", high = (ratio > 2.5 ? 3 : ratio > 1.5 ? 4 : 5) - (hang ? 1 : 0), long = Math.min(13, Math.round(high * ratio));
  const w = long * B, hh = high * B, x = Math.round((W - w) / 2), y = hang ? 74 : Math.round((H - hh) / 2);
  if (hang) {
    c.fillStyle = "#5d4326"; c.fillRect(0, 0, W, 30); for (let i = 0; i * 96 < W; i++) { c.fillStyle = i % 2 ? "#6b4e2d" : "#64482a"; c.fillRect(i * 96, 0, 94, 28); }
    for (const at of [x + 24, x + w - 24]) for (let j = 30; j < y; j += 12) { c.strokeStyle = "#2f3440"; c.lineWidth = 3; c.strokeRect(at - (j % 24 < 12 ? 4 : 1.5), j, j % 24 < 12 ? 8 : 3, 11); }
  }
  c.fillStyle = "rgba(0,0,0,.28)"; c.fillRect(x + (hang ? 16 : 5), y + (hang ? 20 : 7), w, hh);
  c.fillStyle = "#ffffff"; c.fillRect(x, y, w, hh);
  const k = Math.min(w / logo.width, hh / logo.height);
  c.drawImage(logo, x + (w - logo.width * k) / 2, y + (hh - logo.height * k) / 2, logo.width * k, logo.height * k);
  c.strokeStyle = "#2b2f38"; c.lineWidth = 4; c.strokeRect(x + 2, y + 2, w - 4, hh - 4);
}
