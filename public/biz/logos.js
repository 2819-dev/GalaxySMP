// The logo maker (backend: src/routes/bizlogos.js; drawing: logo-render.js).
//   mountBrand(el, ctx)       a company's Brand tab: its logo, the maker, sign pictures, then the brand kit (trust.js)
//   mountLogos(el, ctx)       #/logos: the same for a player on their own (any design, no company needed)
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { loadCss, safeMount } from "/biz/kit.js";
import { ICON_GROUPS, ICONS } from "/biz/logo-icons.js";
import { DEFAULT, FONTS, LAYOUTS, PALETTES, RATIOS, SHAPES, drawLogo, loadFont, normSpec, toUpload } from "/biz/logo-render.js";

const svgIcon = (id, size = 24) => { const s = h("span", { class: "lm-ico", "aria-hidden": "true" }); s.innerHTML = `<svg viewBox="0 0 256 256" width="${size}" height="${size}" fill="currentColor"><path d="${ICONS[id]}"/></svg>`; return s; };
const BY_INDUSTRY = { mining: ["hammer", "diamond", "cube", "mountains"], farming: ["carrot", "leaf", "cow", "plant"], building: ["house", "buildings", "crane", "ruler"], retail: ["storefront", "shopping-bag", "tag", "basket"],
  food: ["fork-knife", "coffee", "pizza", "cooking-pot"], tech: ["cube", "lightning", "rocket", "gear"], gaming: ["game-controller", "sword", "trophy", "target"], finance: ["bank", "coins", "chart-line-up", "vault"], other: ["star", "planet", "crown", "briefcase"] };

export async function mountBrand(el, ctx) {
  const maker = h("div", {}), kit = h("div", {});
  el.replaceChildren(maker, kit);
  await mountLogos(maker, ctx);
  loadCss("trust");
  return safeMount(kit, "trust", "mountBrandKit", ctx);
}

export async function mountLogos(el, ctx = {}) {
  const company = ctx.company || null;
  const box = h("div", { class: "lm" });
  el.replaceChildren(box);
  let data = null;

  async function load() {
    try { data = await getJson("/api/biz/designs"); home(); }
    catch (e) { box.replaceChildren(h("div", { class: "biz-card" }, h("p", { class: "biz-soft", text: e.message || "Your designs couldn't load. Try again in a moment." }))); }
  }

  // ---------- the overview: the logo now, and every design ----------
  function home() {
    const co = company && data.companies.find((c) => c.id === Number(company.id));
    const current = co ? co.logo : company?.logo || "";
    const mine = company ? data.designs.filter((d) => d.companyId === Number(company.id) || (d.mine && !d.companyId)) : data.designs.filter((d) => d.mine || d.companyId);
    const start = () => editor(null), upload = () => pick();
    box.replaceChildren(
      h("section", { class: "biz-card lm-now" },
        company ? h("div", { class: `lm-current${current ? "" : " empty"}` }, current ? h("img", { src: current, alt: `${company.name}'s logo` }) : h("span", { text: company.emoji || company.name.charAt(0) })) : null,
        h("div", { class: "lm-now-text" }, h("h2", { text: company ? (current ? "Your logo" : "Give your company a logo") : "Logos and sign pictures" }),
          h("p", { class: "text-2", text: company ? "It shows across Galaxy Business, and on Logo Signs, Banners and Hanging Signs in game." : "Make a logo or upload a picture, then put it on a Logo Sign, Banner or Hanging Sign in game." }),
          h("div", { class: "lm-btns" }, h("button", { type: "button", class: "btn btn-primary", onclick: start, text: "Make a logo" }), h("button", { type: "button", class: "btn btn-secondary", onclick: upload, text: "Upload a picture" }),
            company && current ? h("button", { type: "button", class: "btn btn-secondary", onclick: () => ask("Remove the logo?", "Your company shows its icon again. The design stays in your list.", "Remove", async () => { done(await postJson(`/api/biz/logo/${company.id}/remove`)); }) }, "Remove logo") : null))),
      h("section", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Designs" }), h("span", { text: `${data.used} of ${data.max}` })),
        mine.length ? h("div", { class: "lm-list" }, ...mine.map((d) => tile(d, current))) : h("p", { class: "biz-soft", text: "Nothing here yet. Logos you make and pictures you upload are kept here." })));
  }
  function tile(d, current) {
    const using = d.url === current;
    return h("div", { class: "lm-tile" }, h("div", { class: "lm-pic" }, h("img", { src: d.url, alt: d.name, loading: "lazy" })),
      h("div", { class: "lm-tile-head" }, h("b", { text: d.name }), using ? h("span", { class: "lm-using", text: "Your logo" }) : null),
      h("div", { class: "lm-tile-btns" },
        company && !using ? h("button", { type: "button", class: "btn btn-secondary", text: "Use as logo", onclick: (e) => run(e.currentTarget, async () => done(await postJson(`/api/biz/designs/${d.id}/use`, { companyId: company.id }))) }) : null,
        d.kind === "logo" && d.spec ? h("button", { type: "button", class: "btn btn-secondary", text: "Edit", onclick: () => editor(d) }) : null,
        h("button", { type: "button", class: "btn btn-secondary", text: "Delete", onclick: () => ask(`Delete ${d.name}?`, `${using ? "Your company goes back to its icon. " : ""}Signs already up in game keep their picture.`, "Delete", async () => done(await postJson(`/api/biz/designs/${d.id}/delete`))) })));
  }
  const ask = (title, text, label, go) => openDialog({ title, body: h("p", { class: "text-2", text }), actions: [{ label: "Cancel" }, { label, kind: "primary", onClick: go }] });
  const done = (r) => { ctx.toast?.(r.message || "Done."); if (company) ctx.reload?.(); load(); };
  async function run(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { ctx.toast?.(e.message || "That didn't work. Try again."); } finally { btn.disabled = false; } }

  // ---------- upload ----------
  function pick() {
    const input = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      let bmp;
      try { bmp = await createImageBitmap(file); } catch { ctx.toast?.("That picture couldn't be read. Use a PNG, JPEG or WebP."); return; }
      const name = h("input", { class: "input", maxlength: 40, value: file.name.replace(/\.\w+$/, "").slice(0, 40), "aria-label": "Name" });
      const use = h("input", { type: "checkbox", checked: Boolean(company) });
      const cv = h("canvas", { class: "lm-uppic" }); const k = Math.min(1, 640 / Math.max(bmp.width, bmp.height)); cv.width = Math.max(1, bmp.width * k); cv.height = Math.max(1, bmp.height * k); cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      openDialog({ title: "Upload a picture", body: h("div", { class: "lm-up" }, cv, h("label", { class: "lm-f" }, h("span", { text: "Name" }), name), company ? h("label", { class: "lm-check" }, use, h("span", { text: `Use as ${company.name}'s logo` })) : null),
        actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
          const image = await toUpload(bmp, bmp.width, bmp.height);
          done(await postJson("/api/biz/designs", { kind: "image", name: name.value, image, companyId: company?.id, use: company ? use.checked : false }));
        } }] });
    });
    input.click();
  }

  // ---------- the maker ----------
  function editor(design) {
    const industry = BY_INDUSTRY[company?.industry] || BY_INDUSTRY.other;
    let s = normSpec(design?.spec || { ...DEFAULT, name: company?.name || "", tag: "", icon: industry[0] });
    const big = h("canvas", { class: "lm-big", role: "img", "aria-label": "Your logo" }), wall = h("canvas", { class: "lm-wall", width: 720, height: 340, role: "img", "aria-label": "Your logo on a sign in game" });
    const err = h("p", { class: "form-error", role: "alert" });
    let alive = 0;
    const draw = async () => {
      const turn = ++alive;
      await Promise.all([loadFont(s.font), s.font === "script" ? loadFont("modern") : null]);
      if (turn !== alive) return;
      drawLogo(big, s); big.classList.toggle("clear", s.clear); drawWall(wall, big);
    };
    const groups = [];
    const set = (k, v) => { s = normSpec({ ...s, [k]: v }); groups.forEach((g) => g()); draw(); };

    const chips = (key, options) => {
      const row = h("div", { class: "lm-chips" });
      const paint = () => row.replaceChildren(...Object.entries(options).map(([id, o]) => h("button", { type: "button", class: "lm-chip", "aria-pressed": String(s[key] === id), onclick: () => set(key, id), text: Array.isArray(o) ? o[0] : o,
        style: key === "font" ? `font-family:${FONTS[id][1]};font-weight:${FONTS[id][3]}` : "" })));
      groups.push(paint); paint(); return row;
    };
    const text = (key, max, placeholder, label) => { const i = h("input", { class: "input", maxlength: max, placeholder, value: s[key], "aria-label": label }); i.addEventListener("input", () => { s = normSpec({ ...s, [key]: i.value }); draw(); }); groups.push(() => { if (document.activeElement !== i) i.value = s[key]; }); return i; };
    const colour = (key, label) => { const i = h("input", { type: "color", value: s[key] }); i.addEventListener("input", () => { s = normSpec({ ...s, [key]: i.value }); draw(); }); groups.push(() => { i.value = s[key]; }); return h("label", { class: "lm-col" }, i, h("span", { text: label })); };
    const check = (key, label) => { const i = h("input", { type: "checkbox", checked: s[key] }); i.addEventListener("change", () => set(key, i.checked)); groups.push(() => { i.checked = s[key]; }); return h("label", { class: "lm-check" }, i, h("span", { text: label })); };

    const icons = h("div", { class: "lm-icons" });
    const paintIcons = () => icons.replaceChildren(
      h("button", { type: "button", class: "lm-icon letters", "aria-pressed": String(s.mark === "letters"), title: "Initials", onclick: () => set("mark", "letters"), text: "AB" }),
      ...ICON_GROUPS.flatMap(([label, ids]) => [h("small", { text: label }), ...ids.map((id) => h("button", { type: "button", class: "lm-icon", title: id.replace(/-/g, " "), "aria-label": id.replace(/-/g, " "), "aria-pressed": String(s.mark === "icon" && s.icon === id),
        onclick: () => { s = normSpec({ ...s, mark: "icon", icon: id }); groups.forEach((g) => g()); draw(); } }, svgIcon(id)))]));
    let shown = "";
    groups.push(() => { const now = `${s.mark}:${s.icon}`; if (now !== shown) { shown = now; const top = icons.scrollTop; paintIcons(); icons.scrollTop = top; } }); paintIcons();

    const palettes = h("div", { class: "lm-pals" }, ...PALETTES.map(([bg, sc, ic, tc], i) => h("button", { type: "button", class: "lm-pal", "aria-label": `Colours ${i + 1}`, onclick: () => { s = normSpec({ ...s, bg, sc, ic, tc }); groups.forEach((g) => g()); draw(); } }, h("i", { style: `background:${bg}` }), h("i", { style: `background:${sc}` }), h("i", { style: `background:${tc}` }))));

    // ideas: eight different directions from the name; tapping one loads it
    const ideas = h("div", { class: "lm-ideas" });
    const shuffle = async () => {
      const pickOf = (a) => a[Math.floor(Math.random() * a.length)], used = new Set();
      const pals = [...PALETTES].sort(() => Math.random() - 0.5), layouts = ["stack", "side", "badge", "word", "mark", "stack", "side", "badge"], fonts = Object.keys(FONTS).sort(() => Math.random() - 0.5);
      await Promise.all(Object.keys(FONTS).map(loadFont));
      ideas.replaceChildren(...layouts.map((layout, i) => {
        const [bg, sc, ic, tc] = pals[i];
        let icon = pickOf(industry); for (let t = 0; used.has(icon) && t < 6; t++) icon = pickOf(industry); used.add(icon);
        const o = normSpec({ ...s, layout, bg, sc, ic, tc, icon, mark: layout === "mark" && Math.random() < 0.5 ? "letters" : "icon", font: fonts[i], shape: pickOf(["circle", "rounded", "shield", "hexagon", "none", "ring"]), caps: Math.random() < 0.4, clear: false });
        return h("button", { type: "button", class: "lm-idea", "aria-label": `Idea ${i + 1}`, onclick: () => { s = o; groups.forEach((g) => g()); draw(); box.scrollIntoView({ block: "start", behavior: "smooth" }); } }, drawLogo(h("canvas", {}), o));
      }));
    };

    const save = async (asNew) => {
      err.textContent = "";
      const btns = bar.querySelectorAll("button"); btns.forEach((b) => (b.disabled = true));
      try {
        await draw();
        const image = await toUpload(big, big.width, big.height);
        const r = await postJson("/api/biz/designs", { id: asNew ? undefined : design?.id, kind: "logo", name: s.name || company?.name || "Logo", spec: s, image, companyId: company?.id, use: company ? useIt.checked : false });
        done(r); box.scrollIntoView({ block: "start" });
      } catch (e) { err.textContent = e.message || "That didn't save. Try again."; }
      finally { btns.forEach((b) => (b.disabled = false)); }
    };
    const download = () => { const a = h("a", { href: big.toDataURL("image/png"), download: `${(s.name || "logo").replace(/[^\w-]+/g, "-").toLowerCase()}.png` }); a.click(); };
    const useIt = h("input", { type: "checkbox", checked: true });
    const bar = h("div", { class: "lm-btns" }, h("button", { type: "button", class: "btn btn-primary", text: "Save logo", onclick: () => save(false) }),
      design ? h("button", { type: "button", class: "btn btn-secondary", text: "Save as a new one", onclick: () => save(true) }) : null,
      h("button", { type: "button", class: "btn btn-secondary", text: "Download", onclick: download }), h("button", { type: "button", class: "btn btn-secondary", text: "Cancel", onclick: home }));
    const f = (label, ...kids) => h("div", { class: "lm-f" }, h("span", { text: label }), ...kids);

    box.replaceChildren(h("section", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: design ? "Edit your logo" : "Make a logo" })),
      h("div", { class: "lm-edit" },
        h("div", { class: "lm-left" }, h("div", { class: "lm-stage" }, big), h("p", { class: "lm-cap", text: "On a sign in game" }), wall,
          company ? h("label", { class: "lm-check" }, useIt, h("span", { text: `Use as ${company.name}'s logo` })) : null, err, bar),
        h("div", { class: "lm-right" },
          f("Name", text("name", 28, "Your business name", "Name")), f("Tagline (optional)", text("tag", 40, "Fresh bread every day", "Tagline")),
          f("Layout", chips("layout", LAYOUTS)), f("Size", chips("ratio", RATIOS)), f("Colours", palettes, h("div", { class: "lm-cols" }, colour("bg", "Background"), colour("sc", "Shape"), colour("ic", "Icon"), colour("tc", "Text")), check("clear", "See-through background")),
          f("Letters", chips("font", FONTS), check("caps", "All capitals")), f("Shape behind the icon", chips("shape", SHAPES)), f("Icon", icons)))),
      h("section", { class: "biz-card" }, h("header", { class: "biz-card-head" }, h("h2", { text: "Ideas" }), h("button", { type: "button", class: "btn btn-secondary", text: "Show me more", onclick: shuffle })), ideas));
    Object.keys(FONTS).forEach(loadFont);
    draw(); shuffle();
  }

  await load();
  return () => {};
}

// the logo on a Logo Sign against a stone brick wall, one square per block
export function drawWall(cv, logo) {
  const c = cv.getContext("2d"), B = 48;   // pixels per block
  c.fillStyle = "#7d7d7d"; c.fillRect(0, 0, cv.width, cv.height);
  for (let y = 0; y * 24 < cv.height; y++) for (let x = -1; x * 48 < cv.width; x++) {
    const ox = x * 48 + (y % 2 ? 24 : 0), n = (x * 7 + y * 13 + 40) % 5;
    c.fillStyle = ["#7a7a7a", "#757575", "#808080", "#787878", "#727272"][n]; c.fillRect(ox + 1, y * 24 + 1, 46, 22);
    c.fillStyle = "rgba(255,255,255,.10)"; c.fillRect(ox + 1, y * 24 + 1, 46, 3); c.fillStyle = "rgba(0,0,0,.16)"; c.fillRect(ox + 1, y * 24 + 20, 46, 3);
  }
  const ratio = logo.width / logo.height, high = ratio > 2.5 ? 3 : ratio > 1.5 ? 4 : 5, long = Math.min(13, Math.round(high * ratio));
  const w = long * B, hh = high * B, x = Math.round((cv.width - w) / 2), y = Math.round((cv.height - hh) / 2);
  c.fillStyle = "rgba(0,0,0,.28)"; c.fillRect(x + 5, y + 7, w, hh);
  c.fillStyle = "#ffffff"; c.fillRect(x, y, w, hh);
  const k = Math.min(w / logo.width, hh / logo.height); c.imageSmoothingQuality = "high";
  c.drawImage(logo, x + (w - logo.width * k) / 2, y + (hh - logo.height * k) / 2, logo.width * k, logo.height * k);
  c.strokeStyle = "#2b2f38"; c.lineWidth = 4; c.strokeRect(x + 2, y + 2, w - 4, hh - 4);
}
