// The logo maker (backend: src/routes/bizlogos.js; editor: logo-editor.js, drawing: logo-render.js).
//   mountBrand(el, ctx)       a company's Brand tab: its logo, the maker, sign pictures, then the brand kit (trust.js)
//   mountLogos(el, ctx)       #/logos: the same for a player on their own (any design, no company needed)
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { loadCss, safeMount } from "/biz/kit.js";
import { toUpload } from "/biz/logo-render.js";
import { cleanPicture } from "/biz/logo-upload.js";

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
      const cut = h("input", { type: "checkbox" }), trim = h("input", { type: "checkbox" }), cv = h("canvas", { class: "lm-uppic" });
      const show = () => cleanPicture(cv, bmp, { cut: cut.checked, trim: trim.checked });
      for (const i of [cut, trim]) i.addEventListener("change", show);
      show();
      openDialog({ title: "Upload a picture", body: h("div", { class: "lm-up" }, cv, h("label", { class: "lm-f" }, h("span", { text: "Name" }), name),
          h("label", { class: "lm-check" }, cut, h("span", { text: "Remove the plain background" })), h("label", { class: "lm-check" }, trim, h("span", { text: "Cut off empty edges" })), company ? h("label", { class: "lm-check" }, use, h("span", { text: `Use as ${company.name}'s logo` })) : null),
        actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
          const image = await toUpload(cv, cv.width, cv.height);
          done(await postJson("/api/biz/designs", { kind: "image", name: name.value, image, companyId: company?.id, use: company ? use.checked : false }));
        } }] });
    });
    input.click();
  }

  // ---------- the maker (its own file, loaded when it's opened) ----------
  async function editor(design) {
    try { (await import("/biz/logo-editor.js")).openEditor({ box, design, company, home, done, toast: ctx.toast }); }
    catch { ctx.toast?.("The logo maker couldn't load. Check your connection and try again."); }
  }

  await load();
  return () => {};
}
